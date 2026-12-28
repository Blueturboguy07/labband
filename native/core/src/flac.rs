//! A FLAC writer: 48 kHz, stereo, 24 bits, no loss. One block of 4096 frames is in the memory at a time.
use crate::{encode::Tags, wav::pcm24, SR};
use std::fs::File;
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::path::Path;

const BLOCK: usize = 4096;
const ORDER: usize = 8;
/// Bits of a coefficient.
const FINE: u32 = 14;

pub struct Writer { file: BufWriter<File>, held: [Vec<i64>; 2], frames: u32, total: u64, small: u32, large: u32, md5: Md5, bits: Bits }

impl Writer {
    pub fn create(path: &Path, tags: &Tags) -> io::Result<Self> {
        let mut file = BufWriter::new(File::create(path)?);
        let mut notes = vec![];
        let mut text = |s: &str| { notes.extend_from_slice(&(s.len() as u32).to_le_bytes()); notes.extend_from_slice(s.as_bytes()) };
        let list: Vec<String> = [("TITLE", tags.title), ("ARTIST", tags.artist)].iter().filter(|t| !t.1.is_empty()).map(|t| format!("{}={}", t.0, t.1)).collect();
        text("LabBand");
        let count = (list.len() as u32).to_le_bytes();
        let mut rest = vec![];
        for s in &list { rest.extend_from_slice(&(s.len() as u32).to_le_bytes()); rest.extend_from_slice(s.as_bytes()) }
        file.write_all(b"fLaC\x00\x00\x00\x22")?;
        file.write_all(&[0; 34])?;
        let n = notes.len() + 4 + rest.len();
        file.write_all(&[0x84, (n >> 16) as u8, (n >> 8) as u8, n as u8])?;
        file.write_all(&notes)?; file.write_all(&count)?; file.write_all(&rest)?;
        Ok(Self { file, held: [Vec::with_capacity(BLOCK), Vec::with_capacity(BLOCK)], frames: 0, total: 0, small: u32::MAX, large: 0, md5: Md5::new(), bits: Bits::default() })
    }
    pub fn write(&mut self, l: &[f32], r: &[f32]) -> io::Result<()> {
        for (l, r) in l.iter().zip(r) {
            let (l, r) = (pcm24(*l), pcm24(*r));
            self.md5.push(&l.to_le_bytes()[..3]); self.md5.push(&r.to_le_bytes()[..3]);
            self.held[0].push(l as i64); self.held[1].push(r as i64);
            if self.held[0].len() == BLOCK { self.block()? }
        }
        Ok(())
    }
    fn block(&mut self) -> io::Result<()> {
        let [l, r] = &self.held;
        let n = l.len();
        let mid: Vec<i64> = l.iter().zip(r).map(|(l, r)| (l + r) >> 1).collect();
        let side: Vec<i64> = l.iter().zip(r).map(|(l, r)| l - r).collect();
        let (a, b, m, s) = (rough(l), rough(r), rough(&mid), rough(&side));
        // The pair that costs least. The side channel has one bit more.
        let (code, x, y) = [(1, a + b), (8, a + s), (9, s + b), (10, m + s)].into_iter().min_by_key(|c| c.1).map(|c| match c.0 { 1 => (1, (l, 24), (r, 24)), 8 => (8, (l, 24), (&side, 25)), 9 => (9, (&side, 25), (r, 24)), _ => (10, (&mid, 24), (&side, 25)) }).unwrap();
        let w = &mut self.bits;
        w.out.clear();
        w.put(0xfff8, 16); w.put(if n == BLOCK { 12 } else { 7 }, 4); w.put(10, 4); w.put(code, 4); w.put(6 << 1, 4);
        utf8(self.frames, w);
        if n != BLOCK { w.put(n as u64 - 1, 16) }
        let crc = w.out.iter().fold(0u8, |c, b| (0..8).fold(c ^ b, |c, _| if c & 128 != 0 { c << 1 ^ 7 } else { c << 1 }));
        w.put(crc as u64, 8);
        for (x, bps) in [x, y] { channel(x, bps, w) }
        w.pad();
        let crc = w.out.iter().fold(0u16, |c, b| (0..8).fold(c ^ (*b as u16) << 8, |c, _| if c & 0x8000 != 0 { c << 1 ^ 0x8005 } else { c << 1 }));
        w.put(crc as u64, 16);
        self.file.write_all(&w.out)?;
        self.small = self.small.min(w.out.len() as u32); self.large = self.large.max(w.out.len() as u32);
        self.frames += 1; self.total += n as u64;
        for h in &mut self.held { h.clear() }
        Ok(())
    }
    pub fn finish(mut self) -> io::Result<()> {
        if !self.held[0].is_empty() { self.block()? }
        let mut w = Bits::default();
        w.put(BLOCK as u64, 16); w.put(BLOCK as u64, 16); w.put(if self.large == 0 { 0 } else { self.small } as u64, 24); w.put(self.large as u64, 24);
        w.put(SR as u64, 20); w.put(1, 3); w.put(23, 5); w.put(self.total >> 32 & 15, 4); w.put(self.total & 0xffff_ffff, 32);
        w.out.extend_from_slice(&self.md5.end());
        self.file.seek(SeekFrom::Start(8))?;
        self.file.write_all(&w.out)?;
        self.file.flush()?;
        self.file.get_mut().sync_all()
    }
}

#[derive(Default)]
struct Bits { out: Vec<u8>, held: u64, n: u32 }
impl Bits {
    /// At most 32 bits at once.
    fn put(&mut self, v: u64, n: u32) {
        self.held = self.held << n | v & ((1 << n) - 1); self.n += n;
        while self.n >= 8 { self.n -= 8; self.out.push((self.held >> self.n) as u8) }
    }
    fn pad(&mut self) { if self.n > 0 { self.put(0, 8 - self.n) } }
    fn rice(&mut self, v: i64, k: u32) {
        let u = (v << 1 ^ v >> 63) as u64;
        let mut q = u >> k;
        while q >= 32 { self.put(0, 32); q -= 32 }
        self.put(1, q as u32 + 1);
        if k > 0 { self.put(u, k) }
    }
}
fn utf8(v: u32, w: &mut Bits) {
    if v < 128 { return w.put(v as u64, 8) }
    let more = (2..7).find(|n| v < 1 << (5 * n + 1)).unwrap_or(6);
    w.put((0xff00 >> more & 0xff | v >> (6 * (more - 1))) as u64, 8);
    for i in (0..more - 1).rev() { w.put((0x80 | v >> (6 * i) & 63) as u64, 8) }
}

/// The size of a channel after a simple guess of the next sample.
fn rough(x: &[i64]) -> u64 { x.windows(3).map(|w| (w[2] - 2 * w[1] + w[0]).unsigned_abs()).sum() }

/// The rest that a guess leaves goes out as Rice codes, in parts with their own size.
struct Plan { bits: u64, parts: u32, k: Vec<u32> }
fn plan(rest: &[i64], order: usize) -> Plan {
    let n = rest.len() + order;
    let most = (0..=6).rev().find(|p| n % (1 << p) == 0 && n >> p > order).unwrap_or(0);
    // The sums of the smallest parts, then pairs of them.
    let size = n >> most;
    let mut sums: Vec<u64> = (0..1usize << most).map(|i| rest[(i * size).saturating_sub(order)..(i + 1) * size - order].iter().map(|v| (v << 1 ^ v >> 63) as u64).sum()).collect();
    let mut best = Plan { bits: u64::MAX, parts: 0, k: vec![] };
    for p in (0..=most).rev() {
        let size = n >> p;
        let (mut bits, mut ks) = (0, Vec::with_capacity(sums.len()));
        for (i, sum) in sums.iter().enumerate() {
            let len = (size - if i == 0 { order } else { 0 }) as u64;
            let k = (sum / len.max(1)).checked_ilog2().unwrap_or(0).min(30);
            let cost = |k: u32| len * (k as u64 + 1) + (sum >> k);
            let k = [k.saturating_sub(1), k, k + 1].into_iter().filter(|k| *k < 31).min_by_key(|k| cost(*k)).unwrap();
            bits += 5 + cost(k); ks.push(k);
        }
        if bits < best.bits { best = Plan { bits, parts: p as u32, k: ks } }
        sums = sums.chunks(2).map(|c| c.iter().sum()).collect();
    }
    best
}
fn rest(rest: &[i64], order: usize, plan: &Plan, w: &mut Bits) {
    w.put(1, 2); w.put(plan.parts as u64, 4);
    let size = (rest.len() + order) >> plan.parts;
    for (i, k) in plan.k.iter().enumerate() { w.put(*k as u64, 5); for v in &rest[(i * size).saturating_sub(order)..(i + 1) * size - order] { w.rice(*v, *k) } }
}

fn channel(x: &[i64], bps: u32, w: &mut Bits) {
    let n = x.len();
    if x.iter().all(|v| *v == x[0]) { w.put(0, 8); return w.put(x[0] as u64, bps) }
    let raw = n as u64 * bps as u64;
    // The simple guesses: the differences of the differences.
    let mut fixed: Option<(usize, Vec<i64>, Plan)> = None;
    let mut d = x.to_vec();
    for order in 0..=4.min(n - 1) {
        if order > 0 { d = d.windows(2).map(|w| w[1] - w[0]).collect() }
        let p = plan(&d, order);
        let cost = |p: &Plan, order: usize| p.bits + order as u64 * bps as u64;
        if fixed.as_ref().map_or(true, |f| cost(&p, order) < cost(&f.2, f.0)) { fixed = Some((order, d.clone(), p)) }
    }
    let (order, d, p) = fixed.unwrap();
    let cost = p.bits + (order as u64) * bps as u64;
    if n > ORDER * 4 {
        if let Some((c, shift)) = guess(x) {
            let e: Vec<i64> = (ORDER..n).map(|i| x[i] - (c.iter().enumerate().map(|(j, c)| c * x[i - 1 - j]).sum::<i64>() >> shift)).collect();
            let q = plan(&e, ORDER);
            let more = q.bits + ORDER as u64 * (bps + FINE) as u64 + 9;
            if more < cost && more < raw && e.iter().all(|v| v.unsigned_abs() < 1 << 30) {
                w.put((32 + ORDER as u64 - 1) << 1, 8);
                for v in &x[..ORDER] { w.put(*v as u64, bps) }
                w.put(FINE as u64 - 1, 4); w.put(shift as u64, 5);
                for c in c { w.put(c as u64, FINE) }
                return rest(&e, ORDER, &q, w);
            }
        }
    }
    if cost >= raw { w.put(2, 8); for v in x { w.put(*v as u64, bps) } return }
    w.put((8 + order as u64) << 1, 8);
    for v in &x[..order] { w.put(*v as u64, bps) }
    rest(&d, order, &p, w);
}

/// The best linear guess from the last samples (Levinson and Durbin), as whole numbers with a shift.
fn guess(x: &[i64]) -> Option<([i64; ORDER], u32)> {
    let n = x.len();
    let y: Vec<f64> = x.iter().enumerate().map(|(i, v)| { let t = (2 * i + 1) as f64 / n as f64 - 1.0; *v as f64 * (1.0 - t * t) }).collect();
    let mut r = [0.0; ORDER + 1];
    for (k, r) in r.iter_mut().enumerate() { *r = y[k..].iter().zip(&y).map(|(a, b)| a * b).sum() }
    if r[0] <= 0.0 { return None }
    let (mut a, mut e) = ([0.0f64; ORDER], r[0] * (1.0 + 1e-9));
    for i in 0..ORDER {
        let k = (r[i + 1] - (0..i).map(|j| a[j] * r[i - j]).sum::<f64>()) / e;
        let old = a;
        for j in 0..i { a[j] = old[j] - k * old[i - 1 - j] }
        a[i] = k;
        e *= 1.0 - k * k;
        if e <= 0.0 { return None }
    }
    let top = a.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if !top.is_finite() || top == 0.0 { return None }
    let limit = (1i64 << (FINE - 1)) - 1;
    let shift = ((limit as f64 / top).log2().floor() as i32).clamp(0, 15) as u32;
    let mut left = 0.0;
    let c = a.map(|v| { let want = v * (1u32 << shift) as f64 + left; let c = (want.round() as i64).clamp(-limit, limit); left = want - c as f64; c });
    Some((c, shift))
}

/// MD5 of the sound: a player can prove that nothing is lost.
struct Md5 { s: [u32; 4], held: Vec<u8>, n: u64 }
impl Md5 {
    fn new() -> Self { Self { s: [0x6745_2301, 0xefcd_ab89, 0x98ba_dcfe, 0x1032_5476], held: Vec::with_capacity(64), n: 0 } }
    fn push(&mut self, b: &[u8]) { for b in b { self.held.push(*b); if self.held.len() == 64 { self.round() } } self.n += b.len() as u64 }
    fn round(&mut self) {
        const TURN: [u32; 16] = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
        static K: std::sync::OnceLock<[u32; 64]> = std::sync::OnceLock::new();
        let k = K.get_or_init(|| std::array::from_fn(|i| ((i as f64 + 1.0).sin().abs() * 4_294_967_296.0) as u32));
        let m: [u32; 16] = std::array::from_fn(|i| u32::from_le_bytes(self.held[i * 4..i * 4 + 4].try_into().unwrap()));
        let [mut a, mut b, mut c, mut d] = self.s;
        for i in 0..64 {
            let (f, g) = match i / 16 { 0 => (b & c | !b & d, i), 1 => (d & b | !d & c, (5 * i + 1) % 16), 2 => (b ^ c ^ d, (3 * i + 5) % 16), _ => (c ^ (b | !d), 7 * i % 16) };
            let t = a.wrapping_add(f).wrapping_add(k[i]).wrapping_add(m[g]);
            (a, d, c, b) = (d, c, b, b.wrapping_add(t.rotate_left(TURN[i / 16 * 4 + i % 4])));
        }
        for (s, v) in self.s.iter_mut().zip([a, b, c, d]) { *s = s.wrapping_add(v) }
        self.held.clear();
    }
    fn end(mut self) -> [u8; 16] {
        let bits = self.n * 8;
        self.push(&[128]);
        while self.held.len() != 56 { self.push(&[0]) }
        self.push(&bits.to_le_bytes());
        let mut out = [0; 16];
        for (o, s) in out.chunks_mut(4).zip(self.s) { o.copy_from_slice(&s.to_le_bytes()) }
        out
    }
}
