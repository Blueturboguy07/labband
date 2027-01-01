//! The trained nets of the Splitter, in plain Rust without a library. Each one hears a part of a song as a picture (windows x tones) and says how much of each tone is the voice, the drums, the bass or the rest.
//! They are the "4 stems" model of Spleeter by Deezer (MIT, see NOTICE.md), made smaller by scripts/sounds/make-nets.py: native/sounds/split-*.net.
use crate::sampler::Source;
use std::fs::File;
use std::os::unix::fs::FileExt;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};

/// Tones of one window.
pub const TONES: usize = 1024;
/// The nets make the picture smaller 6 times by 2, so the windows of a part are a multiple of this.
pub const GRID: usize = 64;

/// Rows (outputs) and columns (places) that the inner loop makes at the same time: as many as the registers of this kind of phone hold.
const MR: usize = if cfg!(target_arch = "aarch64") { 8 } else { 4 };
const NR: usize = if cfg!(target_arch = "aarch64") { 12 } else if cfg!(target_arch = "x86_64") { 8 } else { 4 };
/// So much of the depth stays in the fastest memory.
const DEEP: usize = 256;

/// Who works, and the sign to stop: a stopped net gives back numbers without a meaning.
pub struct Hands<'a> { pub threads: usize, pub stop: &'a AtomicBool, /** For a test: the loop of the phones without NEON. */ pub plain: bool }
impl Hands<'_> {
    /// `work` for 0..n, shared between the threads.
    pub fn each(&self, n: usize, work: impl Fn(usize) + Sync) {
        let at = AtomicUsize::new(0);
        let go = || loop { let i = at.fetch_add(1, Relaxed); if i >= n || self.stop.load(Relaxed) { break } work(i) };
        // A phone that gives no more threads works with this one.
        std::thread::scope(|s| { for _ in 1..self.threads.min(n) { let _ = std::thread::Builder::new().spawn_scoped(s, go); } go() })
    }
}

/// A layer: its place in the numbers of the net. Weights: [output][input][y][x], 8 bits, one scale for each output.
struct Layer { inp: usize, out: usize, side: usize, scale: Vec<f32>, at: usize, bias: Vec<f32> }
pub struct Net { raw: Vec<u8>, down: Vec<Layer>, up: Vec<Layer>, last: Layer, /** Factor and sum of each channel: after the first five layers, and after each layer of the way up. */ norms: Vec<(Vec<f32>, Vec<f32>)> }
/// Channels x windows x tones.
struct Map { c: usize, h: usize, w: usize, v: Vec<f32> }
#[derive(Clone, Copy)]
struct Out(*mut f32);
// SAFETY: each thread writes to its own places.
unsafe impl Send for Out {}
unsafe impl Sync for Out {}

const SIZES: [[usize; 3]; 13] = [[16, 2, 5], [32, 16, 5], [64, 32, 5], [128, 64, 5], [256, 128, 5], [512, 256, 5], [2, 1, 4], [256, 512, 5], [128, 512, 5], [64, 256, 5], [32, 128, 5], [16, 64, 5], [1, 32, 5]];
impl Net {
    /// None = the file is not there, or it is damaged.
    pub fn open(from: &Source) -> Option<Self> {
        let size = usize::try_from(from.size).ok().filter(|s| (9..1 << 25).contains(s))?;
        let mut file = vec![0u8; size];
        File::open(&from.path).ok()?.read_exact_at(&mut file, from.at).ok()?;
        // The stream has a check number of its own at its end.
        let raw = miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(file.strip_prefix(b"LBNET001")?, 1 << 25).ok()?;
        Self::read(raw)
    }
    fn read(raw: Vec<u8>) -> Option<Self> {
        let mut at = 0;
        let nums = |at: &mut usize, n: usize| -> Option<Vec<f32>> { let v = raw.get(*at..*at + n * 4)?.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect::<Vec<_>>(); *at += n * 4; v.iter().all(|x| x.is_finite()).then_some(v) };
        let mut layers = vec![];
        for [out, inp, side] in SIZES {
            for n in [out, inp, side] { if raw.get(at..at + 4)? != (n as u32).to_le_bytes() { return None } at += 4 }
            let (scale, n) = (nums(&mut at, out)?, out * inp * side * side);
            let weights = at;
            at += n;
            layers.push(Layer { inp, out, side, scale, at: weights, bias: nums(&mut at, out)? });
        }
        let mut norms = vec![];
        for n in [16, 32, 64, 128, 256, 256, 128, 64, 32, 16, 1] { norms.push((nums(&mut at, n)?, nums(&mut at, n)?)) }
        if at != raw.len() { return None }
        let up = layers.split_off(7);
        let last = layers.pop()?;
        Some(Self { raw, down: layers, up, last, norms })
    }

    /// `x`: the strength of the tones, [left, right][window][tone]. Gives a picture of the same size with 0 to 1.
    pub fn run(&self, x: &[f32], hands: &Hands) -> Vec<f32> {
        let h = x.len() / (2 * TONES);
        assert!(h > 0 && h % GRID == 0 && x.len() == h * 2 * TONES);
        let (mut keep, mut a) = (vec![], self.shrink(x, h, TONES, &self.down[0], hands));
        for i in 1..6 {
            let (s, b) = &self.norms[i - 1];
            let mut n = Map { v: a.v.clone(), ..a };
            layer(&mut n, hands, |c, v| for q in v { *q = elu(*q * s[c] + b[c]) });
            keep.push(a);
            a = self.shrink(&n.v, n.h, n.w, &self.down[i], hands);
        }
        for i in 0..6 {
            let mut o = self.grow(a, &self.up[i], hands);
            let (s, b) = &self.norms[5 + i];
            layer(&mut o, hands, |c, v| for q in v { *q = elu(*q) * s[c] + b[c] });
            // The way up also sees the picture of the same size from the way down.
            a = match keep.pop() { Some(k) => { let mut v = k.v; v.extend_from_slice(&o.v); Map { c: k.c + o.c, v, ..o } } None => o };
        }
        let (l, w) = (&self.last, a.w);
        let p = border(&a.v, 1, h, w, 3, 3);
        let mut o = vec![0.0f32; 2 * h * w];
        let to = Out(o.as_mut_ptr());
        hands.each(2 * h, |i| {
            let to = to;
            let (c, y) = (i / h, i % h);
            // SAFETY: row i belongs to this call.
            let row = unsafe { std::slice::from_raw_parts_mut(to.0.add(i * w), w) };
            row.fill(l.bias[c]);
            for (k, g) in self.raw[l.at + c * 16..][..16].iter().enumerate() {
                let (g, from) = (*g as i8 as f32 * l.scale[c], &p.v[(y + k / 4 * 2) * p.w + k % 4 * 2..][..w]);
                for (r, f) in row.iter_mut().zip(from) { *r += g * f }
            }
            for r in row { *r = 1.0 / (1.0 + exp(-*r)) }
        });
        o
    }
    /// The weights for these places of the side, MR outputs side by side.
    fn pack(&self, l: &Layer, taps: &[usize]) -> Vec<f32> {
        let (n, all) = (taps.len(), l.side * l.side);
        let (k, weights) = (l.inp * n, &self.raw[l.at..][..l.out * l.inp * all]);
        let mut o = vec![0.0f32; l.out.div_ceil(MR) * MR * k];
        for (g, o) in o.chunks_exact_mut(MR * k).enumerate() { for r in 0..MR.min(l.out - g * MR) {
            let (from, s) = (&weights[(g * MR + r) * l.inp * all..][..l.inp * all], l.scale[g * MR + r]);
            for (o, w) in o.chunks_exact_mut(MR * n).zip(from.chunks_exact(all)) { for (o, t) in o.chunks_exact_mut(MR).zip(taps) { o[r] = w[*t] as i8 as f32 * s } }
        } }
        o
    }
    /// 5 x 5 with steps of 2: the picture gets half as high and half as wide.
    fn shrink(&self, x: &[f32], h: usize, w: usize, l: &Layer, hands: &Hands) -> Map {
        let p = border(x, l.inp, h, w, 1, 2);
        let mut o = Map { c: l.out, h: h / 2, w: w / 2, v: vec![0.0; l.out * h * w / 4] };
        let taps: Vec<usize> = (0..25).collect();
        grid(&p, &self.pack(l, &taps), l, &taps.iter().map(|t| (t / 5, t % 5)).collect::<Vec<_>>(), 2, [h / 2, w / 2], Steps { by: 1, y: 0, x: 0 }, &mut o, hands);
        o
    }
    /// The way back: twice as high and twice as wide. An output at an even place meets other weights than one at an odd place, so these are four small layers.
    fn grow(&self, x: Map, l: &Layer, hands: &Hands) -> Map {
        let (h, w) = (x.h, x.w);
        let p = border(&x.v, l.inp, h, w, 1, 1);
        drop(x);
        let mut o = Map { c: l.out, h: h * 2, w: w * 2, v: vec![0.0; l.out * h * w * 4] };
        let meets: [&[(usize, usize)]; 2] = [&[(1, 1), (3, 0)], &[(0, 2), (2, 1), (4, 0)]]; // the place in the weights, and in the picture
        for y in 0..2 { for x in 0..2 {
            let both = || meets[y].iter().flat_map(move |a| meets[x].iter().map(move |b| (*a, *b)));
            let (taps, places): (Vec<_>, Vec<_>) = (both().map(|(a, b)| a.0 * 5 + b.0).collect(), both().map(|(a, b)| (a.1, b.1)).collect());
            grid(&p, &self.pack(l, &taps), l, &places, 1, [h, w], Steps { by: 2, y, x }, &mut o, hands);
        } }
        o
    }
}
/// `a` rows and columns of zeros before the picture and `z` after it.
fn border(x: &[f32], c: usize, h: usize, w: usize, a: usize, z: usize) -> Map {
    let (oh, ow) = (h + a + z, w + a + z);
    let mut v = vec![0.0; c * oh * ow];
    for i in 0..c * h { let t = (i / h * oh + i % h + a) * ow + a; v[t..t + w].copy_from_slice(&x[i * w..][..w]) }
    Map { c, h: oh, w: ow, v }
}
/// Where the results go: place y of the grid goes to row y * by + y0.
#[derive(Clone, Copy)]
struct Steps { by: usize, y: usize, x: usize }
/// One grid of outputs. `places` = what each weight meets in the picture, `step` = how far the picture moves from one output to the next.
#[allow(clippy::too_many_arguments)]
fn grid(p: &Map, weights: &[f32], l: &Layer, places: &[(usize, usize)], step: usize, [rows, cols]: [usize; 2], to: Steps, o: &mut Map, hands: &Hands) {
    let (k, n, groups) = (l.inp * places.len(), places.len(), l.out.div_ceil(MR));
    let (oh, ow, out) = (o.h, o.w, Out(o.v.as_mut_ptr()));
    hands.each(rows, |y| {
        let out = out;
        let (mut b, mut acc) = (vec![0.0f32; k * NR], vec![[[0.0f32; NR]; MR]; groups]);
        for x in (0..cols).step_by(NR) {
            let many = NR.min(cols - x);
            for i in 0..l.inp { for (t, (ty, tx)) in places.iter().enumerate() {
                let row = &p.v[(i * p.h + y * step + ty) * p.w + x * step + tx..];
                let b = &mut b[(i * n + t) * NR..][..NR];
                // A whole group has a fixed length: then this is a few loads and no call.
                if many < NR { for j in 0..many { b[j] = row[j * step] } }
                else if step == 1 { let row = &row[..NR]; for j in 0..NR { b[j] = row[j] } }
                else { let row = &row[..NR * 2 - 1]; for j in 0..NR { b[j] = row[j * 2] } }
            } }
            for (g, a) in acc.iter_mut().enumerate() { for (r, a) in a.iter_mut().enumerate() { *a = [l.bias.get(g * MR + r).copied().unwrap_or(0.0); NR] } }
            for d in (0..k).step_by(DEEP) { let e = DEEP.min(k - d); for (g, a) in acc.iter_mut().enumerate() {
                let (w, b) = (&weights[(g * k + d) * MR..][..e * MR], &b[d * NR..][..e * NR]);
                #[cfg(target_arch = "aarch64")]
                if !hands.plain { neon(w, b, a); continue }
                plain(w, b, a);
            } }
            for c in 0..l.out { let line = &acc[c / MR][c % MR]; for (j, v) in line[..many].iter().enumerate() {
                // SAFETY: inside of `o`, and no other call writes to row y of this grid.
                unsafe { *out.0.add((c * oh + y * to.by + to.y) * ow + (x + j) * to.by + to.x) = *v }
            } }
        }
    });
}
/// acc += weights (MR rows) x picture (NR columns), for the whole depth.
#[inline]
fn plain(w: &[f32], b: &[f32], acc: &mut [[f32; NR]; MR]) {
    let mut sum = *acc;
    for (w, b) in w.chunks_exact(MR).zip(b.chunks_exact(NR)) { for r in 0..MR { let w = w[r]; for j in 0..NR { sum[r][j] += w * b[j] } } }
    *acc = sum;
}
#[cfg(target_arch = "aarch64")]
#[inline]
fn neon(w: &[f32], b: &[f32], acc: &mut [[f32; NR]; MR]) {
    use std::arch::aarch64::*;
    // SAFETY: each 64 bit phone has NEON. The pointers stay inside of the slices: `chunks_exact` gives whole rows.
    unsafe {
        let mut r: [[float32x4_t; 3]; MR] = std::array::from_fn(|i| std::array::from_fn(|j| vld1q_f32(acc[i].as_ptr().add(j * 4))));
        for (w, b) in w.chunks_exact(MR).zip(b.chunks_exact(NR)) {
            let (b0, b1, b2) = (vld1q_f32(b.as_ptr()), vld1q_f32(b.as_ptr().add(4)), vld1q_f32(b.as_ptr().add(8)));
            let (p, q) = (vld1q_f32(w.as_ptr()), vld1q_f32(w.as_ptr().add(4)));
            macro_rules! row { ($n:literal, $v:ident, $l:literal) => { r[$n][0] = vfmaq_laneq_f32::<$l>(r[$n][0], b0, $v); r[$n][1] = vfmaq_laneq_f32::<$l>(r[$n][1], b1, $v); r[$n][2] = vfmaq_laneq_f32::<$l>(r[$n][2], b2, $v); } }
            row!(0, p, 0); row!(1, p, 1); row!(2, p, 2); row!(3, p, 3); row!(4, q, 0); row!(5, q, 1); row!(6, q, 2); row!(7, q, 3);
        }
        for i in 0..MR { for j in 0..3 { vst1q_f32(acc[i].as_mut_ptr().add(j * 4), r[i][j]) } }
    }
}
/// `f` for each channel.
fn layer(x: &mut Map, hands: &Hands, f: impl Fn(usize, &mut [f32]) + Sync) {
    let (n, p) = (x.h * x.w, Out(x.v.as_mut_ptr()));
    // SAFETY: each channel belongs to one call.
    hands.each(x.c, |c| { let p = p; f(c, unsafe { std::slice::from_raw_parts_mut(p.0.add(c * n), n) }) })
}
/// Good to 5 digits, and the compiler can do four at the same time.
#[inline(always)]
fn exp(x: f32) -> f32 {
    let t = x.clamp(-30.0, 30.0) * std::f32::consts::LOG2_E;
    let n = t.floor();
    let f = (t - n) * std::f32::consts::LN_2;
    let p = 1.0 + f * (1.0 + f * (0.5 + f * (0.166_666_67 + f * (0.041_666_67 + f * (0.008_333_33 + f * 0.001_4)))));
    p * f32::from_bits((((n as i32) + 127) << 23) as u32)
}
#[inline(always)]
fn elu(x: f32) -> f32 { let e = exp(x.min(0.0)) - 1.0; if x > 0.0 { x } else { e } }

/// Windows of 4096 samples and back: 6 rounds of 4, real and imaginary numbers apart.
pub struct Waves { turn: Vec<[f32; 6]>, pub fade: Vec<f32> }
impl Waves {
    pub const N: usize = 4096;
    pub fn new() -> Self {
        let n = Self::N as f64;
        let w = |k: usize| { let a = -std::f64::consts::TAU * k as f64 / n; [a.cos() as f32, a.sin() as f32] };
        Self { turn: (0..Self::N / 4).map(|k| { let ([a, b], [c, d], [e, f]) = (w(k), w(2 * k), w(3 * k)); [a, b, c, d, e, f] }).collect(), fade: (0..Self::N).map(|i| (0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / n).cos()) as f32).collect() }
    }
    /// `tr`, `ti`: room for the work, as long as `re`.
    pub fn tones(&self, re: &mut [f32], im: &mut [f32], tr: &mut [f32], ti: &mut [f32]) {
        let (mut xr, mut xi, mut yr, mut yi) = (&mut re[..Self::N], &mut im[..Self::N], &mut tr[..Self::N], &mut ti[..Self::N]);
        let (mut m, mut s) = (Self::N / 4, 1);
        while m > 0 {
            let third = 2 * m * s;
            for p in 0..m {
                let [a1, b1, a2, b2, a3, b3] = self.turn[p * s];
                let at = |q: usize| s * p + q * m * s;
                let (ar, br, cr, dr) = (&xr[at(0)..][..s], &xr[at(1)..][..s], &xr[third + s * p..][..s], &xr[at(3)..][..s]);
                let (ai, bi, ci, di) = (&xi[at(0)..][..s], &xi[at(1)..][..s], &xi[third + s * p..][..s], &xi[at(3)..][..s]);
                let (r0, r) = yr[4 * s * p..][..4 * s].split_at_mut(s); let (r1, r) = r.split_at_mut(s); let (r2, r3) = r.split_at_mut(s);
                let (i0, i) = yi[4 * s * p..][..4 * s].split_at_mut(s); let (i1, i) = i.split_at_mut(s); let (i2, i3) = i.split_at_mut(s);
                for q in 0..s {
                    let (pr, pi, mr, mi) = (ar[q] + cr[q], ai[q] + ci[q], ar[q] - cr[q], ai[q] - ci[q]);
                    let (qr, qi, nr, ni) = (br[q] + dr[q], bi[q] + di[q], bi[q] - di[q], dr[q] - br[q]); // n = -i (b - d)
                    (r0[q], i0[q]) = (pr + qr, pi + qi);
                    let (x, y) = (mr + nr, mi + ni); (r1[q], i1[q]) = (x * a1 - y * b1, x * b1 + y * a1);
                    let (x, y) = (pr - qr, pi - qi); (r2[q], i2[q]) = (x * a2 - y * b2, x * b2 + y * a2);
                    let (x, y) = (mr - nr, mi - ni); (r3[q], i3[q]) = (x * a3 - y * b3, x * b3 + y * a3);
                }
            }
            std::mem::swap(&mut xr, &mut yr); std::mem::swap(&mut xi, &mut yi);
            m /= 4; s *= 4;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_waves_are_right_and_come_back() {
        let w = Waves::new(); const N: usize = Waves::N;
        let x: Vec<f32> = (0..N).map(|i| ((i * 7919) % 997) as f32 / 500.0 - 1.0).collect(); let z: Vec<f32> = (0..N).map(|i| ((i * 104_729) % 991) as f32 / 500.0 - 1.0).collect();
        let (mut re, mut im, mut a, mut b) = (x.clone(), z.clone(), vec![0.0; N], vec![0.0; N]);
        w.tones(&mut re, &mut im, &mut a, &mut b);
        for k in [0, 1, 5, 1000, 2048, 4095] {
            let (mut r, mut i) = (0.0f64, 0.0f64);
            for n in 0..N { let (s, c) = (-std::f64::consts::TAU * ((n * k) % N) as f64 / N as f64).sin_cos(); r += x[n] as f64 * c - z[n] as f64 * s; i += x[n] as f64 * s + z[n] as f64 * c }
            assert!((re[k] as f64 - r).abs() < 0.02 && (im[k] as f64 - i).abs() < 0.02, "{k}: {} {r}, {} {i}", re[k], im[k]);
        }
        w.tones(&mut im, &mut re, &mut a, &mut b);
        for n in 0..N { assert!((re[n] / N as f32 - x[n]).abs() < 1e-5 && (im[n] / N as f32 - z[n]).abs() < 1e-5) }
    }
}
