//! Work on whole sounds that runs before the sound plays: loudness curve, stretch, noise removal, key.
use crate::bits::*;
use crate::synth::Clip;

/// `rate` values each second, 0..255.
pub fn peaks(c: &Clip, rate: usize) -> Vec<u8> {
    let step = FS as usize / rate * if c.stereo { 2 } else { 1 };
    c.audio.chunks(step).map(|p| (p.iter().fold(0.0f32, |a, s| a.max(s.abs())).min(1.0) * 255.0) as u8).collect()
}

const PIECE: usize = 2048; const HOP: usize = PIECE / 2; const SEEK: i64 = 600;
/// The real top and bottom of `count` equal parts from `from` to `to` (samples): two bytes for each part, 128 = silence.
pub fn ends(c: &Clip, from: f64, to: f64, count: usize) -> Vec<u8> {
    let ch = if c.stereo { 2 } else { 1 };
    let step = (to - from) / count.max(1) as f64;
    (0..count).flat_map(|i| {
        let a = (from + i as f64 * step).floor().max(0.0) as usize;
        let b = ((from + (i + 1) as f64 * step).ceil().max(0.0) as usize).max(a + 1).min(c.frames());
        end_bytes(c.audio.get(a * ch..b * ch).unwrap_or(&[]))
    }).collect()
}
pub fn end_bytes(x: &[f32]) -> [u8; 2] {
    let (top, low) = x.iter().fold((f32::MIN, f32::MAX), |(t, l), s| (t.max(*s), l.min(*s)));
    if x.is_empty() { [128; 2] } else { [top, low].map(|v| (128.0 + v.clamp(-1.0, 1.0) * 127.0).round() as u8) }
}

/// `speed` 2 = half as long. `semis` moves the pitch. Overlapping pieces, each placed where it fits the last one best.
pub fn stretch(c: &Clip, speed: f64, semis: f64) -> Clip {
    let ch = if c.stereo { 2 } else { 1 };
    // First the pitch by a new rate (this also changes the length), then the length.
    let rate = (semis / 12.0).exp2();
    let src: Vec<f32> = if semis.abs() < 0.005 { c.audio.to_vec() } else {
        let n = (c.frames() as f64 / rate) as usize;
        let mut low = [Bq::default(); 2];
        let mut from = std::borrow::Cow::Borrowed(&c.audio[..]);
        if rate > 1.0 { for b in &mut low { b.set(Shape::Low, (21_000.0 / rate) as f32, 0.6, 0.0) } let v = from.to_mut(); for f in v.chunks_mut(ch) { for (k, s) in f.iter_mut().enumerate() { for b in &mut low { *s = b.run(k, *s) } } } }
        let at = |i: i64, k: usize| if i < 0 { 0.0 } else { from.get(i as usize * ch + k).copied().unwrap_or(0.0) };
        let mut out = Vec::with_capacity(n * ch);
        for i in 0..n {
            let x = i as f64 * rate; let b = x.floor(); let f = (x - b) as f32; let b = b as i64;
            for k in 0..ch { let (p, q, r, s) = (at(b - 1, k), at(b, k), at(b + 1, k), at(b + 2, k)); out.push(q + 0.5 * f * (r - p + f * (2.0 * p - 5.0 * q + 4.0 * r - s + f * (3.0 * (q - r) + s - p)))) }
        }
        out
    };
    let ratio = speed / rate; // input step for each output step
    let frames = src.len() / ch;
    if (ratio - 1.0).abs() < 1e-4 { return Clip { audio: src.into(), stereo: c.stereo } }
    let total = (frames as f64 / ratio).round() as usize;
    let mut out = vec![0.0f32; (total + PIECE) * ch];
    let mono = |i: i64| -> f32 { if i < 0 || i as usize >= frames { 0.0 } else { let i = i as usize * ch; if ch == 2 { src[i] + src[i + 1] } else { src[i] } } };
    let fade: Vec<f32> = (0..PIECE).map(|i| window((i as f32 + 0.5) / PIECE as f32)).collect();
    let (mut at, mut last) = (0usize, 0i64);
    while at < total {
        let want = (at as f64 * ratio) as i64;
        let mut best = want;
        if at > 0 {
            let go_on = last + HOP as i64;
            // Compare with every 4th sample first, then look closer.
            let score = |s: i64, step: usize| { let (mut dot, mut e) = (0.0f32, 1e-6f32); let mut i = 0; while i < HOP { let (a, b) = (mono(go_on + i as i64), mono(s + i as i64)); dot += a * b; e += b * b; i += step } dot / e.sqrt() };
            let mut top = f32::MIN;
            let mut s = want - SEEK;
            while s <= want + SEEK { let v = score(s, 8); if v > top { top = v; best = s } s += 6 }
            let near = best; top = f32::MIN;
            for s in near - 5..=near + 5 { let v = score(s, 4); if v > top { top = v; best = s } }
        }
        for i in 0..PIECE {
            let j = best + i as i64;
            if j < 0 || j as usize >= frames { continue }
            let g = if at == 0 && i < HOP { 1.0 } else { fade[i] };
            for k in 0..ch { out[(at + i) * ch + k] += src[j as usize * ch + k] * g }
        }
        last = best; at += HOP;
    }
    out.truncate(total * ch);
    Clip { audio: out.into(), stereo: c.stereo }
}

/// The same work while the sound plays, for the tools: a new speed or pitch needs no waiting and sounds with the next piece (21 ms).
/// It takes no memory on the audio thread.
struct Stretch { speed: f64, rate: f64, /** The next sample of the output, and its place in the finished half of `out`. */ next: i64, n: usize, /** Where the last piece began in the file. */ last: Option<f64>, out: Vec<[f32; 2]>, src: Vec<[f32; 2]>, line: Vec<f32>, fade: Vec<f32>, low: [Bq; 2] }
/// Two of them: after a jump the old place fades out while the new one already sounds.
pub struct Flow { two: [Stretch; 2], on: usize }
impl Flow {
    pub fn new(speed: f64, semis: f64) -> Self { Self { two: [Stretch::new(speed, semis), Stretch::new(speed, semis)], on: 0 } }
    pub fn speed(&self) -> f64 { self.two[0].speed }
    /// Goes on where another one is. Its last piece fades into the first one with the new settings. `from` and `to`: the place in the old and in the new time.
    pub fn follow(&mut self, old: &mut Self, from: i64, to: i64) { self.two[self.on].follow(&mut old.two[old.on], from, to) }
    #[inline]
    pub fn at(&mut self, c: &Clip, x: i64) -> [f32; 2] {
        if self.two[self.on].next != x {
            if self.two[1 - self.on].next == x { return self.two[1 - self.on].at(c, x) }
            self.on = 1 - self.on;
        }
        self.two[self.on].at(c, x)
    }
}
impl Stretch {
    fn new(speed: f64, semis: f64) -> Self {
        let mut f = Self { speed, rate: 1.0, next: i64::MIN, n: 0, last: None, out: vec![[0.0; 2]; PIECE], src: vec![[0.0; 2]; PIECE * 4 + 160], line: vec![0.0; HOP * 2 + SEEK as usize * 2 + 16], fade: (0..PIECE).map(|i| window((i as f32 + 0.5) / PIECE as f32)).collect(), low: [Bq::default(); 2] };
        f.rate = (semis.clamp(-24.0, 24.0) / 12.0).exp2();
        for b in &mut f.low { b.set(Shape::Low, (21_000.0 / f.rate) as f32, 0.6, 0.0) }
        f
    }
    fn follow(&mut self, old: &mut Self, from: i64, to: i64) {
        if old.next != from { return }
        std::mem::swap(&mut self.out, &mut old.out);
        (self.n, self.last, self.next, old.next) = (old.n, old.last, to, i64::MIN);
    }
    #[inline]
    fn at(&mut self, c: &Clip, x: i64) -> [f32; 2] {
        if x != self.next { self.next = x; self.n = HOP; self.last = None; self.out.fill([0.0; 2]) }
        if self.n == HOP { self.piece(c, x); self.n = 0 }
        self.n += 1; self.next += 1;
        self.out[self.n - 1]
    }
    fn piece(&mut self, c: &Clip, x: i64) {
        self.out.copy_within(HOP.., 0);
        self.out[HOP..].fill([0.0; 2]);
        let want = x as f64 * self.speed;
        let start = match self.last { None => want, Some(last) => {
            // All tries lie on one line of samples from the place where the last piece goes on.
            let go_on = last + HOP as f64 * self.rate;
            let mid = ((want - go_on) / self.rate).round();
            let near = |x: f64| -> f32 { let y = c.at(x.round() as i64); y[0] + y[1] };
            let low = mid as i64 - SEEK - 5;
            let (line, old) = self.line.split_at_mut(HOP + SEEK as usize * 2 + 16);
            for (i, s) in line.iter_mut().enumerate() { *s = near(go_on + (low + i as i64) as f64 * self.rate) }
            for i in (0..HOP).step_by(4) { old[i] = near(go_on + i as f64 * self.rate) }
            let score = |s: i64, step: usize| { let (mut dot, mut e) = (0.0f32, 1e-6f32); for (a, b) in old.iter().step_by(step).zip(line[s as usize..].iter().step_by(step)) { dot += a * b; e += b * b } dot / e.sqrt() };
            let (mut top, mut best) = (f32::MIN, SEEK + 5);
            for s in (5..=5 + SEEK * 2).step_by(6) { let v = score(s, 8); if v > top { top = v; best = s } }
            let around = best; top = f32::MIN;
            for s in around - 5..=around + 5 { let v = score(s, 4); if v > top { top = v; best = s } }
            go_on + (low + best) as f64 * self.rate
        } };
        // The filter needs a few samples before the piece. It takes the tones away that a higher pitch cannot hold.
        let first = start.floor() as i64 - 65;
        let n = ((PIECE as f64 * self.rate) as usize + 70).min(self.src.len());
        for (i, s) in self.src[..n].iter_mut().enumerate() { *s = c.at(first + i as i64) }
        if self.rate > 1.0 { for b in &mut self.low { let mut b = *b; for s in &mut self.src[..n] { *s = [b.run(0, s[0]), b.run(1, s[1])] } } }
        for i in 0..PIECE {
            let x = start - first as f64 + i as f64 * self.rate; let b = x.floor(); let f = (x - b) as f32; let b = b as usize;
            let g = if self.last.is_none() && i < HOP { 1.0 } else { self.fade[i] };
            let [p, q, r, s] = [0, 1, 2, 3].map(|k| self.src[(b + k - 1).min(n - 1)]);
            for k in 0..2 { self.out[i][k] += g * (q[k] + 0.5 * f * (r[k] - p[k] + f * (2.0 * p[k] - 5.0 * q[k] + 4.0 * r[k] - s[k] + f * (3.0 * (q[k] - r[k]) + s[k] - p[k])))) }
        }
        self.last = Some(start);
    }
}

/// Takes steady background noise away: it learns the quiet level of 24 bands and turns each band down when only noise is there.
pub fn denoise(c: &Clip) -> Clip {
    let ch = if c.stereo { 2 } else { 1 };
    const N: usize = 24;
    let mut low = [Bq::default(); N];
    let hz = |k: usize| 90.0 * (14_000.0f32 / 90.0).powf(k as f32 / (N - 1) as f32);
    for k in 0..N - 1 { low[k].set(Shape::Low, (hz(k) * hz(k + 1)).sqrt(), 0.5, 0.0) }
    let split = |low: &mut [Bq; N], ch: usize, x: f32| -> [f32; N] { let mut out = [0.0; N]; let mut rest = x; for k in 0..N - 1 { let y = low[k].run(ch, rest); out[k] = y; rest -= y } out[N - 1] = rest; out };
    // Loudness of each band in pieces of 40 ms; the quietest tenth is the noise.
    let piece = 1920;
    let mut table = vec![vec![]; N];
    let mut l2 = low;
    let mut sum = [0.0f32; N];
    for (i, f) in c.audio.chunks(ch).enumerate() { let b = split(&mut l2, 0, f[0]); for k in 0..N { sum[k] += b[k] * b[k] } if i % piece == piece - 1 { for k in 0..N { table[k].push((sum[k] / piece as f32).sqrt()); sum[k] = 0.0 } } }
    let floor: Vec<f32> = table.iter_mut().map(|t| { t.retain(|v| *v > 1e-6); if t.len() < 5 { return 0.0 } t.sort_by(f32::total_cmp); t[t.len() / 10] }).collect();
    let mut env = [[0.0f32; N]; 2]; let mut gain = [[1.0f32; N]; 2];
    let mut out = c.audio.to_vec();
    for f in out.chunks_mut(ch) { for (n, s) in f.iter_mut().enumerate() {
        let b = split(&mut low, n, *s); let mut y = 0.0;
        for k in 0..N { let e = &mut env[n][k]; *e += (b[k] * b[k] - *e) * 0.002; let want = if floor[k] <= 0.0 { 1.0 } else { ((e.sqrt() / (floor[k] * 1.8)).powi(2) - 0.3).clamp(0.06, 1.0) }; let g = &mut gain[n][k]; *g += (want - *g) * if want > *g { 0.02 } else { 0.0008 }; y += b[k] * *g }
        *s = y;
    } }
    Clip { audio: out.into(), stereo: c.stereo }
}

/// Finds the key from the strength of the twelve notes. None = no clear notes.
pub fn key(pieces: &[f32]) -> Option<(i32, bool)> {
    const LOW: usize = 40; const COUNT: usize = 48; const LEN: usize = 8192;
    let mut chroma = [0.0f64; 12];
    let waves: Vec<f64> = (0..COUNT).map(|k| std::f64::consts::TAU * 440.0 * (((LOW + k) as f64 - 69.0) / 12.0).exp2() / FS as f64).collect();
    let fade: Vec<f32> = (0..LEN).map(|i| window(i as f32 / LEN as f32)).collect();
    // At most 240 windows, spread over the whole sound.
    let step = (pieces.len() / 240).max(LEN);
    let mut heard = 0;
    for start in (0..pieces.len().saturating_sub(LEN)).step_by(step) {
        let w = &pieces[start..start + LEN];
        let loud = (w.iter().map(|s| s * s).sum::<f32>() / LEN as f32).sqrt();
        if loud < 0.004 { continue }
        heard += 1;
        let mut power = [0.0f64; COUNT];
        for (k, wave) in waves.iter().enumerate() {
            let turn = 2.0 * (wave * 2.0).cos(); // every second sample
            let (mut a, mut b) = (0.0f64, 0.0f64);
            for (i, s) in w.iter().enumerate().step_by(2) { let y = (*s * fade[i]) as f64 + turn * a - b; b = a; a = y }
            power[k] = (a * a + b * b - turn * a * b).max(0.0).sqrt();
        }
        let sum: f64 = power.iter().sum::<f64>().max(1e-9);
        for (k, p) in power.iter().enumerate() { chroma[(LOW + k) % 12] += (p / sum).powi(2) }
    }
    if heard == 0 { return None }
    const MAJ: [f64; 12] = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const MIN: [f64; 12] = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    let mean = chroma.iter().sum::<f64>() / 12.0;
    let mut best = (f64::MIN, 0, false);
    for root in 0..12 { for (minor, shape) in [(false, MAJ), (true, MIN)] {
        let m = shape.iter().sum::<f64>() / 12.0;
        let (mut dot, mut x, mut y) = (0.0, 0.0, 0.0);
        for i in 0..12 { let (a, b) = (chroma[(i + root) % 12] - mean, shape[i] - m); dot += a * b; x += a * a; y += b * b }
        let score = dot / (x * y).sqrt().max(1e-12);
        if score > best.0 { best = (score, root as i32, minor) }
    } }
    (best.0 > 0.35).then_some((best.1, best.2))
}

/// Writes a sung or played line as notes: start and length in seconds, note number, force 0..1.
pub fn notes(x: &[f32]) -> Vec<(f64, f64, i32, f32)> {
    const STEP: usize = 480;
    let mut ear = crate::pitch::Ear::new();
    // The detector answers late by about this many steps.
    const LATE: usize = 2;
    let list: Vec<Option<(f32, f32)>> = x.chunks(STEP).map(|p| {
        let loud = (p.iter().map(|s| s * s).sum::<f32>() / p.len() as f32).sqrt();
        let (sung, _, voiced) = ear.hear(p);
        (voiced && loud > 0.006 && (20.0..110.0).contains(&sung)).then_some((sung, loud))
    }).collect();
    let mut out: Vec<(f64, f64, i32, f32)> = vec![];
    let mut i = 0;
    while i < list.len() {
        let Some((first, _)) = list[i] else { i += 1; continue };
        // A note goes on while the voice stays near its middle; a new tone must last 50 ms.
        let (mut end, mut away, mut mid, mut n, mut top) = (i + 1, 0, first, 1.0f32, 0.0f32);
        while let Some(Some((s, l))) = list.get(end) {
            top = top.max(*l);
            if (s - mid).abs() > 0.65 { away += 1; if away >= 5 { end -= 4; break } } else { away = 0; n = (n + 1.0).min(30.0); mid += (s - mid) / n }
            end += 1;
        }
        if end - i >= 6 {
            let at = i.saturating_sub(LATE) as f64 * 0.01;
            let len = (end - i) as f64 * 0.01;
            let note = mid.round() as i32;
            match out.last_mut() {
                Some(p) if p.2 == note && at - (p.0 + p.1) < 0.03 => p.1 = at + len - p.0,
                _ => out.push((at, len, note, (0.35 + top * 2.5).min(1.0))),
            }
        }
        i = end.max(i + 1);
    }
    out
}
