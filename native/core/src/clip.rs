//! Work on whole sounds that runs before the sound plays: loudness curve, stretch, noise removal, key.
use crate::bits::*;
use crate::disk::{free, Samples};
use crate::print::LEAVE;
use crate::synth::Clip;
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::io;

/// `rate` values each second, 0..255.
pub fn peaks(c: &Clip, rate: usize) -> Vec<u8> {
    let step = FS as usize / rate * if c.stereo { 2 } else { 1 };
    c.audio.chunks(step).map(|p| (p.iter().fold(0.0f32, |a, s| a.max(s.abs())).min(1.0) * 255.0) as u8).collect()
}

const PIECE: usize = 2048; const HOP: usize = PIECE / 2; const SEEK: i64 = 600;
/// In silence, and in a tone that dies away, all places of a piece fit equally well. Then the one wins that has the middle of the piece at its right time: a hit after silence is at most half a piece times the change of the speed beside its time, and at 1.00 x nothing moves.
/// Another place must be better by this factor.
const SURE: f32 = 1.001;
fn right(ratio: f64) -> i64 { (((ratio - 1.0) * HOP as f64) as i64).clamp(-SEEK, SEEK) }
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

/// So many samples of the line `fit` needs: all tries with the half piece behind them.
const LINE: usize = HOP + SEEK as usize * 2 + 16;
/// The place in `line` where the last piece (`old`, its next half) goes on best. `SEEK + 5` in the line is the right time.
/// Compares with every 8th sample first, then looks closer. Many tries run side by side, and each one adds the same numbers in the same order as alone: a song keeps its sound.
fn fit(old: &[f32], line: &[f32], ratio: f64) -> usize {
    const TRIES: usize = SEEK as usize / 3 + 1; const SIDE: usize = 16; const NEAR: usize = 11;
    let score = |s: usize, step: usize| { let (mut dot, mut e) = (0.0f32, 1e-6f32); for (a, b) in old[..HOP].iter().step_by(step).zip(line[s..].iter().step_by(step)) { dot += a * b; e += b * b } dot / e.sqrt() };
    let mut best = (SEEK + 5 + right(ratio)) as usize;
    let mut top = score(best, 8) * SURE;
    // The tries are 6 samples apart. With every 6th sample in a row of its own, tries side by side read numbers side by side.
    let mut rows = [[0.0f32; TRIES + HOP / 6 + SIDE]; 3];
    for (k, row) in rows.iter_mut().enumerate() { for (x, y) in row.iter_mut().zip(line[5 + k * 2..].iter().step_by(6)) { *x = *y } }
    for first in (0..TRIES).step_by(SIDE) {
        let (mut dot, mut e) = ([0.0f32; SIDE], [1e-6f32; SIDE]);
        for i in (0..HOP).step_by(8) { let (a, x) = (old[i], &rows[i % 6 / 2][i / 6 + first..][..SIDE]); for k in 0..SIDE { dot[k] += a * x[k]; e[k] += x[k] * x[k] } }
        for k in 0..SIDE.min(TRIES - first) { let v = dot[k] / e[k].sqrt(); if v > top { top = v * SURE; best = 5 + (first + k) * 6 } }
    }
    let around = best - 5; top = score(best, 4) * SURE;
    let (mut dot, mut e) = ([0.0f32; NEAR], [1e-6f32; NEAR]);
    for i in (0..HOP).step_by(4) { let (a, x) = (old[i], &line[around + i..][..NEAR]); for k in 0..NEAR { dot[k] += a * x[k]; e[k] += x[k] * x[k] } }
    for k in 0..NEAR { let v = dot[k] / e[k].sqrt(); if v > top { top = v * SURE; best = around + k } }
    best
}

/// The pitch by a new rate. This also changes the length. `put` gets the new sound part by part.
fn pitched(c: &Clip, rate: f64, put: &mut dyn FnMut(&[f32]) -> io::Result<()>) -> io::Result<()> {
    const PART: usize = 1 << 15;
    let (ch, n) = (if c.stereo { 2 } else { 1 }, (c.frames() as f64 / rate) as usize);
    let mut low = [Bq::default(); 2];
    if rate > 1.0 { for b in &mut low { b.set(Shape::Low, (21_000.0 / rate) as f32, 0.6, 0.0) } }
    // The old sound that this part needs, behind the filter. It begins at the frame `first`.
    let (mut near, mut first) = (Vec::<f32>::new(), 0usize);
    let mut out = Vec::with_capacity(PART * ch);
    for from in (0..n).step_by(PART) {
        let to = (from + PART).min(n);
        let gone = (((from as f64 * rate) as usize).saturating_sub(1) - first).min(near.len() / ch);
        near.drain(..gone * ch); first += gone;
        let (old, end) = (near.len(), (((to - 1) as f64 * rate) as usize + 3).min(c.frames()));
        near.extend_from_slice(&c.audio[first * ch + old..end * ch]);
        if rate > 1.0 { for f in near[old..].chunks_mut(ch) { for (k, s) in f.iter_mut().enumerate() { for b in &mut low { *s = b.run(k, *s) } } } }
        let at = |i: i64, k: usize| if i < 0 { 0.0 } else { near.get((i as usize - first) * ch + k).copied().unwrap_or(0.0) };
        out.clear();
        for i in from..to {
            let x = i as f64 * rate; let b = x.floor(); let f = (x - b) as f32; let b = b as i64;
            for k in 0..ch { let (p, q, r, s) = (at(b - 1, k), at(b, k), at(b + 1, k), at(b + 2, k)); out.push(q + 0.5 * f * (r - p + f * (2.0 * p - 5.0 * q + 4.0 * r - s + f * (3.0 * (q - r) + s - p)))) }
        }
        put(&out)?;
    }
    Ok(())
}
/// Where each piece begins in the old sound. `ratio` = input step for each output step. Gives also the length of the new sound.
fn places(src: &[f32], ch: usize, ratio: f64) -> (Vec<i64>, usize) {
    let frames = src.len() / ch;
    let total = (frames as f64 / ratio).round() as usize;
    // Both sides together, from one place on. Before the sound and behind it there is silence.
    let mono = |from: i64, to: &mut [f32]| {
        let (a, b) = (from.clamp(0, frames as i64) as usize, (from + to.len() as i64).clamp(0, frames as i64) as usize);
        to.fill(0.0);
        if a < b { for (t, f) in to[(a as i64 - from) as usize..].iter_mut().zip(src[a * ch..b * ch].chunks_exact(ch)) { *t = if ch == 2 { f[0] + f[1] } else { f[0] } } }
    };
    let (mut old, mut line) = ([0.0f32; HOP], [0.0f32; LINE]);
    let mut from: Vec<i64> = Vec::with_capacity(total.div_ceil(HOP));
    for at in (0..total).step_by(HOP) {
        let mut best = (at as f64 * ratio) as i64;
        if let Some(last) = from.last() {
            mono(last + HOP as i64, &mut old);
            mono(best - SEEK - 5, &mut line);
            best += fit(&old, &line, ratio) as i64 - SEEK - 5;
        }
        from.push(best);
    }
    (from, total)
}
fn fade() -> &'static [f32; PIECE] { static FADE: OnceLock<[f32; PIECE]> = OnceLock::new(); FADE.get_or_init(|| std::array::from_fn(|i| window((i as f32 + 0.5) / PIECE as f32))) }
fn in_memory(c: &Clip, rate: f64) -> Vec<f32> { let mut v = Vec::with_capacity((c.audio.len() as f64 / rate) as usize + 2); let _ = pitched(c, rate, &mut |p| { v.extend_from_slice(p); Ok(()) }); v }

/// `speed` 2 = half as long. `semis` moves the pitch. Overlapping pieces, each placed where it fits the last one best.
pub fn stretch(c: &Clip, speed: f64, semis: f64) -> Clip {
    let ch = if c.stereo { 2 } else { 1 };
    // First the pitch by a new rate, then the length.
    let rate = (semis / 12.0).exp2();
    let src: std::borrow::Cow<[f32]> = if semis.abs() < 0.005 { c.audio[..].into() } else { in_memory(c, rate).into() };
    let ratio = speed / rate;
    let frames = src.len() / ch;
    if (ratio - 1.0).abs() < 1e-4 { return Clip { audio: src.into_owned().into(), stereo: c.stereo } }
    let (from, total) = places(&src, ch, ratio);
    let (mut out, fade) = (vec![0.0f32; (total + PIECE) * ch], fade());
    for (n, best) in from.into_iter().enumerate() {
        for i in (-best).clamp(0, PIECE as i64) as usize..(frames as i64 - best).clamp(0, PIECE as i64) as usize {
            let (j, g) = ((best + i as i64) as usize * ch, if n == 0 && i < HOP { 1.0 } else { fade[i] });
            for k in 0..ch { out[(n * HOP + i) * ch + k] += src[j + k] * g }
        }
    }
    out.truncate(total * ch);
    Clip { audio: out.into(), stereo: c.stereo }
}

/// A stretched sound that is not written anywhere: it has only the place of each piece, and mixes the two pieces of a sample when somebody reads it.
pub struct Moved { src: Arc<Clip>, /** Nobody else has `src`. */ own: bool, from: Vec<i64>, ratio: f64, total: usize, fade: &'static [f32; PIECE] }
impl Moved {
    pub fn frames(&self) -> usize { self.total }
    #[inline]
    pub fn at(&self, i: i64) -> [f32; 2] {
        if i < 0 || i as usize >= self.total { return [0.0; 2] }
        let (n, i) = (i as usize / HOP, i as usize % HOP);
        let new = self.src.written(self.from[n] + i as i64);
        if n == 0 { return new }
        let (old, a, b) = (self.src.written(self.from[n - 1] + (HOP + i) as i64), self.fade[HOP + i], self.fade[i]);
        [old[0] * a + new[0] * b, old[1] * a + new[1] * b]
    }
    /// The old sound with the new pitch, for another speed. None = it has the old pitch.
    pub fn pitched(&self) -> Option<Arc<Clip>> { self.own.then(|| self.src.clone()) }
    pub fn on_disk(&self) -> bool { self.src.audio.on_disk() }
    pub fn room(&self) -> usize { self.from.len() * 8 + if self.own { self.src.audio.room() } else { 0 } }
    pub fn touch(&self, from: usize, to: usize) { self.src.audio.touch(((from as f64 * self.ratio) as usize).saturating_sub(8192), (to as f64 * self.ratio) as usize + 8192) }
}
/// The same sound as `stretch` makes, number by number, for a song. It needs almost no memory: a stereo sound of 3 minutes is 69 MB.
/// Only another pitch needs a new sound. A long one goes to the disk (`dir`). `same` = this new sound, when it is there already.
pub fn moved(c: &Arc<Clip>, speed: f64, semis: f64, same: Option<Arc<Clip>>, dir: &Path) -> Arc<Clip> {
    /// 10 s of stereo.
    const LONG: usize = 4 << 20;
    let (rate, own) = ((semis / 12.0).exp2(), semis.abs() >= 0.005);
    let src = if !own { c.clone() } else { same.unwrap_or_else(|| {
        let size = (c.audio.len() as f64 / rate) as usize * 4;
        let there = if size > LONG && free(dir).is_some_and(|f| f > LEAVE + size as u64) { Samples::nameless(dir, c.stereo, |put| pitched(c, rate, put)) } else { None };
        Arc::new(Clip { audio: there.unwrap_or_else(|| in_memory(c, rate).into()), stereo: c.stereo })
    }) };
    let ratio = speed / rate;
    if (ratio - 1.0).abs() < 1e-4 { return src }
    let (from, total) = places(&src.audio, if c.stereo { 2 } else { 1 }, ratio);
    Arc::new(Clip { audio: Samples::moved(Moved { src, own, from, ratio, total, fade: fade() }), stereo: c.stereo })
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
    /// The next sample while a finger rests at the place `x` of the file: each piece begins where it fits the last one best, so a tone goes on.
    pub fn hold(&mut self, c: &Clip, x: f64) -> [f32; 2] { self.two[0].hold(c, x) }
}
impl Stretch {
    fn new(speed: f64, semis: f64) -> Self {
        let mut f = Self { speed, rate: 1.0, next: i64::MIN, n: 0, last: None, out: vec![[0.0; 2]; PIECE], src: vec![[0.0; 2]; PIECE * 4 + 160], line: vec![0.0; LINE + HOP], fade: (0..PIECE).map(|i| window((i as f32 + 0.5) / PIECE as f32)).collect(), low: [Bq::default(); 2] };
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
        if self.n == HOP { self.piece(c, x as f64 * self.speed); self.n = 0 }
        self.n += 1; self.next += 1;
        self.out[self.n - 1]
    }
    fn hold(&mut self, c: &Clip, want: f64) -> [f32; 2] {
        if self.n == HOP || self.last.is_none() { self.piece(c, want); self.n = 0 }
        self.n += 1;
        self.out[self.n - 1]
    }
    fn piece(&mut self, c: &Clip, want: f64) {
        self.out.copy_within(HOP.., 0);
        self.out[HOP..].fill([0.0; 2]);
        let start = match self.last { None => want, Some(last) => {
            // All tries lie on one line of samples from the place where the last piece goes on.
            let go_on = last + HOP as f64 * self.rate;
            let mid = ((want - go_on) / self.rate).round();
            let near = |x: f64| -> f32 { let y = c.at(x.round() as i64); y[0] + y[1] };
            let low = mid as i64 - SEEK - 5;
            let (line, old) = self.line.split_at_mut(LINE);
            for (i, s) in line.iter_mut().enumerate() { *s = near(go_on + (low + i as i64) as f64 * self.rate) }
            for i in (0..HOP).step_by(4) { old[i] = near(go_on + i as f64 * self.rate) }
            let best = fit(old, line, self.speed / self.rate) as i64;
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

/// Loudness in dB of the 73 notes from C1 to C7 around one place (samples) of a sound that plays `semis` higher, for the keyboard of AudioStretch. A full sine is 0 dB.
pub fn tones(c: &Clip, at: f64, semis: f64) -> Vec<f32> {
    // The notes end at 2.1 kHz, so every fourth sample is enough.
    const FEW: f64 = FS as f64 / 4.0; const LONG: usize = 3600;
    let mut low = [0.541, 1.307].map(|q| Bq::new(Shape::Low, 4600.0, q, 0.0));
    let from = at as i64 - LONG as i64 * 2 - 400;
    let x: Vec<f32> = (0..LONG as i64 * 4 + 400).filter_map(|i| { let y = c.at(from + i); let y = low[0].run(0, (y[0] + y[1]) * 0.5); let y = low[1].run(0, y); (i >= 400 && i % 4 == 0).then_some(y) }).collect();
    (24..=96).map(|note| {
        let hz = 440.0 * ((note as f64 - 69.0 - semis) / 12.0).exp2();
        // So long that the next note is just outside, but at most 0.3 s: the low notes run into each other.
        let n = ((33.6 / hz * FEW) as usize).min(LONG);
        let (s, d) = (hz / FEW * std::f64::consts::TAU).sin_cos();
        let (mut re, mut im, mut a, mut b) = (0.0, 0.0, 1.0, 0.0);
        for (i, y) in x[(LONG - n) / 2..][..n].iter().enumerate() {
            let y = *y as f64 * window((i as f32 + 0.5) / n as f32) as f64;
            re += y * a; im += y * b;
            (a, b) = (a * d - b * s, a * s + b * d);
        }
        // The window takes half of the sum away, and a sine is half in the other direction.
        (20.0 * ((re * re + im * im).sqrt() * 4.0 / n as f64).max(1e-6).log10()) as f32
    }).collect()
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

/// Finds the key: the tones that stand out in each moment, put on the twelve notes and compared with the use of the notes in real music. None = no clear notes.
pub fn key(x: &[f32]) -> Option<(i32, bool)> {
    const N: usize = 4096; const BIN: f32 = FS / 4.0 / N as f32;
    // The tones up to 3 kHz are enough, so every fourth sample is enough.
    let mut low = [0.541, 1.307].map(|q| Bq::new(Shape::Low, 4600.0, q, 0.0));
    let x: Vec<f32> = x.iter().enumerate().filter_map(|(i, s)| { let y = low[0].run(0, *s); let y = low[1].run(0, y); (i % 4 == 0).then_some(y) }).collect();
    let power = |p: &[f32]| p.iter().map(|s| s * s).sum::<f32>() / p.len() as f32;
    // A quiet take counts as much as a loud one: only what is 40 dB below its loudest part is silence.
    let quiet = (x.chunks(N).map(power).fold(0.0, f32::max) * 1e-4).max(1e-12);
    let mut fft: Box<dsp::rfft::FftTables<{ N / 2 + 1 }>> = unsafe { Box::<dsp::rfft::FftTables<{ N / 2 + 1 }>>::new_zeroed().assume_init() };
    fft.init(N);
    let fade: Vec<f32> = (0..N).map(|i| window(i as f32 / N as f32)).collect();
    let [mut a, mut s1, mut s2] = [(); 3].map(|_| vec![0.0f32; N]);
    let [mut re, mut im, mut near] = [(); 3].map(|_| vec![0.0f32; N / 2 + 1]);
    // The tones of each moment: note number and weight.
    let mut heard: Vec<Vec<(f32, f32)>> = vec![];
    for p in x.windows(N).step_by((x.len() / 1500).max(N / 4)) {
        if power(p) < quiet { continue }
        for i in 0..N { a[i] = p[i] * fade[i] }
        fft.forward(&a, &mut re, &mut im, &mut s1, &mut s2);
        for i in 0..re.len() { re[i] = re[i].hypot(im[i]) }
        let (from, to) = ((65.0 / BIN) as usize, (3000.0 / BIN) as usize);
        let top = re[from..to].iter().copied().fold(0.0, f32::max);
        let mut tones = vec![];
        for i in from..to {
            if re[i] < top * 0.01 || re[i] <= re[i - 1] || re[i] < re[i + 1] { continue }
            // Drums, breath and the noise of a room fill the space between the tones: they are the floor.
            let wide = 24.max(i / 6); let near = &mut near[..wide + i.min(wide)]; near.copy_from_slice(&re[i - i.min(wide)..i + wide]);
            let mid = near.len() / 2;
            let over = re[i] - 8.0 * *near.select_nth_unstable_by(mid, f32::total_cmp).1;
            if over <= 0.0 { continue }
            let [l, m, r] = [re[i - 1], re[i], re[i + 1]].map(|v| v.max(1e-12).ln());
            let at = i as f32 + (0.5 * (l - r) / (l - 2.0 * m + r).min(-1e-6)).clamp(-0.5, 0.5);
            tones.push((69.0 + 12.0 * (at * BIN / 440.0).log2(), over));
        }
        let top = tones.iter().map(|t| t.1).fold(0.0, f32::max);
        for t in &mut tones { t.1 = (t.1 / top).powf(0.4) }
        if !tones.is_empty() { heard.push(tones) }
    }
    // How far the whole sound is beside the tuning of a piano (-0.5..0.5 notes).
    let (c, s) = heard.iter().flatten().fold((0.0, 0.0), |(c, s), (n, w)| { let a = n * std::f32::consts::TAU; (c + a.cos() * w, s + a.sin() * w) });
    let off = f32::atan2(s, c) / std::f32::consts::TAU;
    let mut chroma = [0.0f32; 12];
    for tones in &heard {
        let mut one = [0.0f32; 12];
        // A tone can be a note, or one of the first five harmonics of a lower note.
        for (n, w) in tones { let mut w = *w; for step in [0.0, 12.0, 19.02, 24.0, 27.86] { let n = n - off - step; one[n.round().rem_euclid(12.0) as usize % 12] += w * (1.0 - 2.0 * (n - n.round()).abs()); w *= 0.5 } }
        let sum: f32 = one.iter().sum();
        for i in 0..12 { chroma[i] += one[i] / sum.max(1e-9) }
    }
    // How often each step is used in major and in minor (Albrecht and Shanahan 2013, counted in about 1000 pieces).
    const MAJ: [f32; 12] = [0.238, 0.006, 0.111, 0.006, 0.137, 0.094, 0.016, 0.214, 0.009, 0.080, 0.008, 0.081];
    const MIN: [f32; 12] = [0.220, 0.006, 0.104, 0.123, 0.019, 0.103, 0.012, 0.214, 0.062, 0.022, 0.061, 0.052];
    let mean = chroma.iter().sum::<f32>() / 12.0;
    let mut best = (f32::MIN, 0, false);
    for root in 0..12 { for (minor, shape) in [(false, MAJ), (true, MIN)] {
        let m = shape.iter().sum::<f32>() / 12.0;
        let (mut dot, mut x, mut y) = (0.0, 0.0, 0.0);
        for i in 0..12 { let (a, b) = (chroma[(i + root) % 12] - mean, shape[i] - m); dot += a * b; x += a * a; y += b * b }
        let score = dot / (x * y).sqrt().max(1e-12);
        if score > best.0 { best = (score, root as i32, minor) }
    } }
    (best.0 > 0.35).then_some((best.1, best.2))
}

/// Writes a sung or played line as notes: start and length in seconds, note number, force 0..1.
pub fn notes(x: &[f32]) -> Vec<(f64, f64, i32, f32)> { sung(x).into_iter().map(|n| (n.0, n.1, n.2, n.3)).collect() }
/// The same, and behind each note the pitch that was really sung, with its part of a semitone (Retune).
pub fn sung(x: &[f32]) -> Vec<(f64, f64, i32, f32, f64)> {
    const STEP: usize = 480;
    let mut ear = crate::pitch::Ear::new();
    // The detector answers late by about this many steps.
    const LATE: usize = 2;
    let list: Vec<Option<(f32, f32)>> = x.chunks(STEP).map(|p| {
        let loud = (p.iter().map(|s| s * s).sum::<f32>() / p.len() as f32).sqrt();
        let (sung, _, voiced) = ear.hear(p);
        (voiced && loud > 0.006 && (20.0..110.0).contains(&sung)).then_some((sung, loud))
    }).collect();
    // Without the slide into the note and out of it, and without the ends of a vibrato.
    let real = |a: usize, b: usize| { let cut = if b - a > 12 { 4 } else { 1 }; let mut p: Vec<f32> = list[a + cut..b - cut].iter().flatten().map(|s| s.0).collect(); p.sort_by(f32::total_cmp); let k = p.len() / 5; let p = &p[k..p.len() - k]; p.iter().map(|x| *x as f64).sum::<f64>() / p.len().max(1) as f64 };
    let mut out: Vec<(f64, f64, i32, f32, f64)> = vec![];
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
                Some(p) if p.2 == note && at - (p.0 + p.1) < 0.03 => { p.4 = (p.4 * p.1 + real(i, end) * len) / (p.1 + len); p.1 = at + len - p.0 }
                _ => out.push((at, len, note, (0.35 + top * 2.5).min(1.0), real(i, end))),
            }
        }
        i = end.max(i + 1);
    }
    out
}
