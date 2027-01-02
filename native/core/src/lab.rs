//! Slow work on a whole sound, away from the audio thread: voice cleaner, other voices, measures for the mix and the master, and the hits in a sound.
use crate::bits::*;
use crate::clip::stretch;
use crate::synth::Clip;
use std::f32::consts::TAU;
use std::io;

pub(crate) const N: usize = 2048;
pub(crate) const HOP: usize = N / 4;
pub(crate) const HALF: usize = N / 2;
pub(crate) const BIN: f32 = FS / N as f32;

/// Works on the sound in windows of 43 ms. The left channel is the real part and the right channel the imaginary part.
pub(crate) struct Lab { turn: Vec<[f32; 2]>, order: Vec<usize>, pub(crate) fade: Vec<f32> }
impl Lab {
    pub(crate) fn new() -> Self {
        let bits = N.trailing_zeros();
        Self { turn: (0..HALF).map(|i| { let a = -TAU * i as f32 / N as f32; [a.cos(), a.sin()] }).collect(), order: (0..N).map(|i| i.reverse_bits() >> (usize::BITS - bits)).collect(), fade: (0..N).map(|i| window((i as f32 + 0.5) / N as f32).sqrt()).collect() }
    }
    pub(crate) fn fft(&self, re: &mut [f32], im: &mut [f32]) {
        for i in 0..N { let j = self.order[i]; if i < j { re.swap(i, j); im.swap(i, j) } }
        let mut size = 1;
        while size < N {
            let skip = HALF / size;
            for start in (0..N).step_by(size * 2) { for k in 0..size {
                let [c, s] = self.turn[k * skip];
                let (a, b) = (start + k, start + k + size);
                let (x, y) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
            } }
            size *= 2;
        }
    }
    /// Loudness in dB of 121 tones from 20 Hz to 20 kHz, 40 in each decade. `x` has N samples. A full sine is 0 dB.
    pub(crate) fn tones(&self, x: &[f32]) -> Vec<f64> {
        let (mut re, mut im) = (x.iter().zip(&self.fade).map(|(x, f)| x * f).collect::<Vec<f32>>(), vec![0.0f32; N]);
        self.fft(&mut re, &mut im);
        let full = self.fade.iter().sum::<f32>() * 0.5;
        let p: Vec<f32> = (0..=HALF).map(|k| (re[k] * re[k] + im[k] * im[k]).sqrt() / full).collect();
        let at = |i: f32| 20.0 * 10.0f32.powf(i / 40.0) / BIN;
        (0..=120).map(|i| {
            let (i, k) = (i as f32, at(i as f32) as usize);
            let mid = p[k] + (p[k + 1] - p[k]) * (at(i) - k as f32);
            let top = (at(i - 0.5).ceil() as usize..=at(i + 0.5) as usize).fold(mid, |m, k| m.max(p[k]));
            (200.0 * top.max(1e-6).log10()).round() as f64 / 10.0
        }).collect()
    }
    pub(crate) fn back(&self, re: &mut [f32], im: &mut [f32]) { self.fft(im, re) }
    pub(crate) fn count(c: &Clip) -> usize { Self::windows(c.frames()) }
    pub(crate) fn windows(frames: usize) -> usize { (frames + N - HOP).div_ceil(HOP) }
    fn load(&self, c: &Clip, i: usize, re: &mut [f32], im: &mut [f32]) { self.hear(c.stereo, |k| c.at(k), i, re, im) }
    /// Window `i` of the sound that `at` gives.
    pub(crate) fn hear(&self, stereo: bool, at: impl Fn(i64) -> [f32; 2], i: usize, re: &mut [f32], im: &mut [f32]) {
        let from = i as i64 * HOP as i64 - (N - HOP) as i64;
        for k in 0..N { let s = at(from + k as i64); re[k] = s[0] * self.fade[k]; im[k] = if stereo { s[1] * self.fade[k] } else { 0.0 } }
        self.fft(re, im);
    }
    /// Strength of every tone, both channels together.
    pub(crate) fn power(re: &[f32], im: &[f32], p: &mut [f32]) { for k in 0..=HALF { let j = (N - k) % N; p[k] = 0.5 * (re[k] * re[k] + im[k] * im[k] + re[j] * re[j] + im[j] * im[j]) } }
    /// `work` changes the tones of each window.
    fn walk(&self, c: &Clip, tell: &dyn Fn(f32), mut work: impl FnMut(&mut [f32], &mut [f32])) -> Clip {
        let mut out = Vec::with_capacity(c.audio.len());
        let _ = self.flow(c, tell, |_, re, im| work(re, im), |part| { out.extend_from_slice(part); Ok(()) });
        Clip { audio: out.into(), stereo: c.stereo }
    }
    /// The same, but the finished sound goes to `put` in parts of one step, so a long sound needs no second place in the memory. `work` also gets the number of the window.
    fn flow(&self, c: &Clip, tell: &dyn Fn(f32), mut work: impl FnMut(usize, &mut [f32], &mut [f32]), mut put: impl FnMut(&[f32]) -> io::Result<()>) -> io::Result<()> {
        let (ch, frames) = (if c.stereo { 2 } else { 1 }, c.frames());
        // The windows overlap: the first step of `open` is finished after each window.
        let mut open = vec![0.0f32; N * ch];
        let (mut re, mut im) = (vec![0.0f32; N], vec![0.0f32; N]);
        let count = Self::count(c);
        for i in 0..count {
            self.load(c, i, &mut re, &mut im);
            work(i, &mut re, &mut im);
            self.back(&mut re, &mut im);
            for k in 0..N {
                let g = self.fade[k] / (2 * N) as f32;
                open[k * ch] += re[k] * g;
                if ch == 2 { open[k * 2 + 1] += im[k] * g }
            }
            // The first three windows begin before the sound.
            if i >= N / HOP - 1 { let at = (i + 1 - N / HOP) * HOP; put(&open[..HOP.min(frames - at) * ch])? }
            open.copy_within(HOP * ch.., 0);
            open[(N - HOP) * ch..].fill(0.0);
            if i % 32 == 0 { tell(i as f32 / count as f32) }
        }
        Ok(())
    }
}
/// The same factor for a tone and its mirror, so the result stays a sound.
pub(crate) fn scale(re: &mut [f32], im: &mut [f32], g: &[f32]) { for k in 0..=HALF { re[k] *= g[k]; im[k] *= g[k]; if k > 0 && k < HALF { re[N - k] *= g[k]; im[N - k] *= g[k] } } }

// ---- noise ----
/// Windows (10.7 ms) that are heard together, and windows in one row: a quarter of a second.
const TOGETHER: usize = 8;
const ROW: usize = 24;
/// What is always there in a sound: its noise, for each tone and each quarter of a second.
/// The whole sound is known, so it looks before and behind each place. It follows a noise that changes, and it needs no pause of the voice.
struct Noise { ring: Vec<Vec<f32>>, seen: usize, /** Windows with sound before each window. */ place: Vec<u32>, low: Vec<f32>, /** The quietest moment of each row. */ rows: Vec<Vec<f32>>, /** The strength of each window. */ all: Vec<f32>, near: Vec<f32>, both: [Vec<f32>; 2] }
impl Noise {
    fn new() -> Self { let v = || vec![0.0f32; HALF + 1]; Self { ring: (0..TOGETHER).map(|_| v()).collect(), seen: 0, place: vec![], low: vec![f32::MAX; HALF + 1], rows: vec![], all: vec![], near: vec![], both: [v(), v()] } }
    /// Exact zeros say nothing about the noise: a gate, a gap, the time before the sound. Single zeros are normal in a quiet recording.
    fn blank(c: &Clip, i: usize) -> bool {
        let from = i as i64 * HOP as i64 - (N - HOP) as i64;
        let (mut run, mut sum) = (0, 0);
        for k in 0..N as i64 { if c.at(from + k) == [0.0; 2] { run += 1 } else { if run > 48 { sum += run } run = 0 } }
        sum + if run > 48 { run } else { 0 } > N / 8
    }
    /// The windows come in their order.
    fn hear(&mut self, p: &[f32], blank: bool) {
        self.place.push(self.seen as u32);
        if blank { return }
        self.all.push(p[..=HALF].iter().sum());
        self.ring[self.seen % TOGETHER].copy_from_slice(&p[..=HALF]);
        self.seen += 1;
        if self.seen < TOGETHER { return }
        for k in 0..=HALF { let sum: f32 = self.ring.iter().map(|r| r[k]).sum(); self.low[k] = self.low[k].min(sum / TOGETHER as f32) }
        if self.seen % ROW == 0 { self.end() }
    }
    fn end(&mut self) { if self.low[0] < f32::MAX { self.rows.push(std::mem::replace(&mut self.low, vec![f32::MAX; HALF + 1])) } }
    /// The quietest moment in the `reach` rows before row `b` and in those after it: the louder one of the two, so a step of the noise stays a step.
    /// At both ends of the sound the rows of the other side help.
    fn least(&mut self, b: usize, reach: usize, out: &mut [f32]) {
        let last = self.rows.len() - 1;
        let sides = [(b.saturating_sub(reach), b.max(reach.min(last))), (b.min(last.saturating_sub(reach)), (b + reach).min(last))];
        for (low, (from, to)) in self.both.iter_mut().zip(sides) { low.fill(f32::MAX); for r in &self.rows[from..=to] { for (a, x) in low.iter_mut().zip(r) { *a = a.min(*x) } } }
        for (k, o) in out.iter_mut().enumerate() { *o = self.both[0][k].max(self.both[1][k]) }
    }
    /// The noise around row `b`. A quiet moment is under the middle strength of a noise: the factors bring it back there.
    fn row(&mut self, b: usize, loud: f32, out: &mut [f32]) {
        let (mut quiet, mut hum) = (vec![0.0f32; HALF + 1], vec![0.0f32; HALF + 1]);
        // 1.5 s: a voice leaves each tone free for a moment in this time. 8 s: also the longest sung tone ends, but not a hum.
        self.least(b, 6, &mut quiet);
        self.least(b, 32, &mut hum);
        for k in 0..=HALF {
            // Noise is even over the tones that lie together, a voice stands out.
            let w = 6 + (k / 12).min(24);
            self.near.clear(); self.near.extend_from_slice(&quiet[k.saturating_sub(w)..=(k + w).min(HALF)]);
            let at = (self.near.len() - 1) * 2 / 5;
            out[k] = self.near.select_nth_unstable_by(at, f32::total_cmp).1.min(quiet[k] * 1.5) * 1.9;
        }
        // A hum stands out too, but it does not stop. A steady tone that is a large part of the whole sound is an organ, no hum.
        if hum.iter().zip(out.iter()).map(|(h, o)| (h - o).max(0.0)).sum::<f32>() < 0.2 * loud { for (o, h) in out.iter_mut().zip(&hum) { if h > o { *o = h * 2.0 } } }
    }
}
/// How much of each tone stays, window by window. `least`: more than this never goes away.
struct Calm { noise: Noise, least: f32, /** The strength of the loud places. */ loud: f32, /** The noise of two rows, for the places between them. */ two: [(usize, Vec<f32>); 2], sure: Vec<f32>, over: Vec<f32>, near: Vec<f32> }
impl Calm {
    fn new(mut noise: Noise, least: f32) -> Self {
        noise.end();
        // Under 1 s there may be no quiet moment, and a single word or a drum hit looks like noise. So it stays as it is.
        if noise.all.len() * HOP < FS as usize { noise.rows.clear() }
        let n = noise.all.len(); let loud = if n == 0 { 0.0 } else { *noise.all.select_nth_unstable_by(n * 9 / 10, f32::total_cmp).1 };
        let v = || vec![1.0f32; HALF + 1];
        Self { noise, least, loud, two: [(usize::MAX, v()), (usize::MAX, v())], sure: v(), over: v(), near: v() }
    }
    fn gains(&mut self, i: usize, p: &[f32], g: &mut [f32]) {
        let Some(last) = self.noise.rows.len().checked_sub(1) else { return g.fill(1.0) };
        let x = (self.noise.place[i] as f32 / ROW as f32 - 0.5).clamp(0.0, last as f32);
        let row = x as usize;
        if self.two[1].0 == row { self.two.swap(0, 1) }
        for (b, (is, v)) in [row, (row + 1).min(last)].into_iter().zip(&mut self.two) { if *is != b { self.noise.row(b, self.loud, v); *is = b } }
        let f = x - row as f32;
        for k in 0..=HALF {
            let over = p[k] / (self.two[0].1[k] * (1.0 - f) + self.two[1].1[k] * f).max(1e-12);
            // How far this tone is over the noise: the window before and this one together, so chance tones of the noise do not blink.
            let real = 0.94 * self.sure[k] + 0.06 * (over - 1.0).max(0.0);
            let gain = real / (1.0 + real);
            let real = (gain * gain * over).min(1e5);
            self.sure[k] = real;
            // The window before knows nothing about a word that starts now. The second look repairs that.
            g[k] = real / (1.0 + real);
            self.over[k] = over.min(1000.0);
        }
        // A tone that is alone over the noise is noise. A voice has more of them near together.
        const W: usize = 30;
        let (mut sum, mut n) = (self.over[..W].iter().sum::<f32>(), W as f32);
        for k in 0..=HALF {
            if k + W <= HALF { sum += self.over[k + W]; n += 1.0 }
            if k > W { sum -= self.over[k - W - 1]; n -= 1.0 }
            self.near[k] = (sum / n).max(0.5 * (self.near[k] + sum / n));
            g[k] = (g[k] * ((self.near[k] - 2.5) / 2.5).clamp(0.0, 1.0)).max(self.least);
        }
    }
}
/// Another number when Denoise sounds different: then a file from before is not the answer.
pub const SOFT: u32 = 1;
/// Denoise of a region: steady noise gets 12 dB quieter, everything else stays. The finished sound goes to `put` part by part.
pub fn denoise(c: &Clip, tell: &dyn Fn(f32), put: impl FnMut(&[f32]) -> io::Result<()>) -> io::Result<()> {
    let lab = Lab::new();
    let count = Lab::count(c);
    let (mut re, mut im, mut p) = (vec![0.0f32; N], vec![0.0f32; N], vec![0.0f32; HALF + 1]);
    let mut noise = Noise::new();
    for i in 0..count {
        lab.load(c, i, &mut re, &mut im);
        Lab::power(&re, &im, &mut p);
        noise.hear(&p, Noise::blank(c, i));
        if i % 32 == 0 { tell(0.45 * i as f32 / count as f32) }
    }
    let mut calm = Calm::new(noise, db(-12.0));
    let mut g = vec![1.0f32; HALF + 1];
    lab.flow(c, &|x| tell(0.45 + 0.55 * x), |i, re, im| { Lab::power(re, im, &mut p); calm.gains(i, &p, &mut g); scale(re, im, &g) }, put)
}

// ---- voice cleaner ----
#[derive(Clone, Copy, Default, Debug)]
pub struct Clean { pub noise: bool, pub echo: bool, pub tone: bool }
/// Strength of a well mixed voice in thirds of an octave from 80 Hz to 12.5 kHz, in dB.
const VOICE: [f32; 23] = [-14.0, -11.0, -7.0, -3.5, -1.0, 0.0, 0.0, 0.0, 0.0, -1.0, -2.5, -4.0, -5.5, -6.5, -7.5, -8.0, -8.5, -9.5, -10.5, -11.5, -12.5, -14.5, -17.5];
const THIRD: f32 = 1.259_921;
fn third(k: usize) -> f32 { 80.0 * THIRD.powi(k as i32) }

/// Noise Remover, DeReverb and AutoEQ in one pass.
pub fn clean(c: &Clip, what: Clean, tell: &dyn Fn(f32)) -> Clip {
    let lab = Lab::new();
    let count = Lab::count(c);
    let (mut re, mut im, mut p) = (vec![0.0f32; N], vec![0.0f32; N], vec![0.0f32; HALF + 1]);
    // First listen: the noise, how fast the room falls silent and the color of the voice.
    let every = (count / 1200).max(1);
    let (mut noise, mut heard) = (Noise::new(), false);
    let mut color = vec![0.0f64; HALF + 1];
    let mut falls: [Vec<f32>; 5] = Default::default();
    const EDGES: [f32; 6] = [180.0, 400.0, 900.0, 2000.0, 4500.0, 9000.0];
    for i in 0..count {
        lab.load(c, i, &mut re, &mut im);
        Lab::power(&re, &im, &mut p);
        if what.noise { noise.hear(&p, Noise::blank(c, i)) }
        let all: f32 = p.iter().sum();
        for (b, list) in falls.iter_mut().enumerate() { list.push(10.0 * (p[(EDGES[b] / BIN) as usize..(EDGES[b + 1] / BIN) as usize].iter().sum::<f32>() + 1e-9).log10()) }
        if all < 1e-7 { continue }
        for (s, x) in color.iter_mut().zip(&p) { *s += *x as f64 }
        heard |= i % every == 0;
        if i % 32 == 0 { tell(0.35 * i as f32 / count as f32) }
    }
    if !heard { return Clip { audio: c.audio.to_vec().into(), stereo: c.stereo } }
    let mut calm = what.noise.then(|| Calm::new(noise, db(-26.0)));
    // The room is a store: it fills from the voice of 32 ms ago and empties at its own speed. A long tone fills it to 0.6 of its strength.
    const LATE: usize = 3;
    let slow: Vec<f32> = falls.iter().map(|l| 10f32.powf(-6.0 * HOP as f32 / FS / room(l))).collect();
    let slow: Vec<f32> = (0..=HALF).map(|k| { let hz = k as f32 * BIN; slow[EDGES[1..5].iter().filter(|e| hz >= **e).count()] }).collect();
    let mut store = vec![0.0f32; HALF + 1];
    let tone = if what.tone { balance(&color) } else { vec![1.0; HALF + 1] };
    let mut g = vec![1.0f32; HALF + 1];
    let mut held = vec![1.0f32; HALF + 1];
    let mut still = vec![1.0f32; HALF + 1];
    let mut past = vec![vec![0.0f32; HALF + 1]; LATE];
    let mut turn = 0;
    let mut q = vec![0.0f32; HALF + 1];
    let mut out = Vec::with_capacity(c.audio.len());
    let _ = lab.flow(c, &|x| tell(0.35 + 0.65 * x), |i, re, im| {
        Lab::power(re, im, &mut p);
        if let Some(calm) = &mut calm { calm.gains(i, &p, &mut still) }
        // The room blurs the tones, so its share is read from neighbours together.
        for k in 0..=HALF { let (a, z) = (k.saturating_sub(2), (k + 2).min(HALF)); q[k] = p[a..=z].iter().sum::<f32>() / (z - a + 1) as f32 }
        for k in 0..=HALF {
            let mut want = 1.0f32;
            if what.echo {
                store[k] = slow[k] * store[k] + (1.0 - slow[k]) * 0.6 * past[turn][k];
                want *= (1.0 - store[k] / q[k].max(1e-12)).max(0.003).powf(0.75);
            }
            g[k] = want;
        }
        // Neighbours move together: single tones that blink sound like water.
        let mut sum = g[0] + g[1];
        let mut n = 2.0;
        for k in 0..=HALF {
            if k + 2 <= HALF { sum += g[k + 2]; n += 1.0 }
            if k > 2 { sum -= g[k - 3]; n -= 1.0 }
            let mid = sum / n;
            held[k] = if mid > held[k] { mid } else { held[k] * 0.4 + mid * 0.6 };
        }
        for k in 0..=HALF { past[turn][k] = q[k]; }
        turn = (turn + 1) % LATE;
        for k in 0..=HALF { g[k] = held[k] * tone[k] * still[k] }
        scale(re, im, &g);
    }, |part| { out.extend_from_slice(part); Ok(()) });
    let out = Clip { audio: out.into(), stereo: c.stereo };
    // The voice stays as loud as it was. The noise and the room are quieter.
    let (was, is) = (loudness(c), loudness(&out));
    if was < -70.0 || is < -70.0 { return out }
    let up = db((was - is).clamp(-6.0, 6.0));
    let top = out.audio.iter().fold(0.0f32, |a, s| a.max(s.abs()));
    let up = up.min(if top > 0.0 { 0.98 / top } else { 1.0 });
    Clip { audio: out.audio.iter().map(|s| s * up).collect::<Vec<_>>().into(), stereo: out.stereo }
}
/// Seconds in which the sound of the room falls by 60 dB, from the parts where a band gets quieter without a stop.
fn room(level: &[f32]) -> f32 {
    let top = level.iter().copied().fold(f32::MIN, f32::max);
    let mut times: Vec<f32> = vec![];
    let mut i = 0;
    while i + 1 < level.len() {
        let mut j = i;
        while j + 1 < level.len() && level[j + 1] < level[j] + 0.4 && level[j + 1] > top - 45.0 { j += 1 }
        let drop = level[i] - level[j];
        if j - i >= 8 && drop > 10.0 { times.push((60.0 * (j - i) as f32 * HOP as f32 / FS / drop).clamp(0.12, 1.4)) }
        i = j + 1;
    }
    if times.len() < 3 { return 0.3 }
    times.sort_by(f32::total_cmp);
    times[times.len() * 7 / 10].min(1.0)
}
/// The curve that brings the color of a voice nearer to a well mixed one: at most 6 dB, and no rumble.
fn balance(color: &[f64]) -> Vec<f32> {
    let is: Vec<f32> = (0..VOICE.len()).map(|b| {
        let (lo, hi) = (third(b) / THIRD.sqrt(), third(b) * THIRD.sqrt());
        let (a, z) = ((lo / BIN) as usize, ((hi / BIN) as usize).max((lo / BIN) as usize + 1).min(HALF));
        10.0 * ((color[a..=z].iter().sum::<f64>() / (z - a + 1) as f64 * ((hi - lo) / BIN) as f64) as f32 + 1e-9).log10()
    }).collect();
    let off = (3..18).map(|b| is[b] - VOICE[b]).sum::<f32>() / 15.0;
    let top = is.iter().copied().fold(f32::MIN, f32::max);
    // A band with nothing in it (an old phone recording) stays as it is.
    let raw: Vec<f32> = is.iter().zip(VOICE).map(|(x, v)| if *x < top - 55.0 { 0.0 } else { ((v - (x - off)) * 0.65).clamp(-6.0, 5.0) }).collect();
    let fix: Vec<f32> = (0..raw.len()).map(|b| { let (a, z) = (b.saturating_sub(1), (b + 1).min(raw.len() - 1)); 0.5 * raw[b] + 0.25 * (raw[a] + raw[z]) }).collect();
    (0..=HALF).map(|k| {
        let hz = (k as f32 * BIN).max(1.0);
        let x = ((hz / 80.0).ln() / THIRD.ln()).clamp(0.0, (fix.len() - 1) as f32);
        let i = (x as usize).min(fix.len() - 2);
        let rumble = (hz / 75.0).powi(4).min(1.0);
        db(fix[i] + (fix[i + 1] - fix[i]) * (x - i as f32)) * rumble
    }).collect()
}

// ---- other voices ----
/// `semis` moves the melody, `throat` the size of the singer (semitones, over 0 = smaller), `air` adds breath, `grit` roughness, `bright` dB of light, `double` a second singer.
#[derive(Clone, Copy, Default, Debug)]
pub struct Voice { pub semis: f32, pub throat: f32, pub air: f32, pub grit: f32, pub bright: f32, pub double: f32 }
/// Sings the same part with another voice. The result has one channel.
pub fn voice(c: &Clip, v: Voice, tell: &dyn Fn(f32)) -> Clip {
    let mono = Clip { audio: ((0..c.frames()).map(|i| { let s = c.at(i as i64); if c.stereo { (s[0] + s[1]) * 0.5 } else { s[0] } }).collect::<Vec<_>>()).into(), stereo: false };
    let was = loudness(&mono);
    let moved = if v.semis.abs() < 0.005 { mono } else { stretch(&mono, 1.0, v.semis as f64) };
    tell(0.3);
    let lab = Lab::new();
    // The new pitch also moved the shape of the mouth. Read the shape at another place to put it where this singer has it.
    let ratio = ((v.semis - v.throat) / 12.0).exp2();
    let (mut a, mut b) = (vec![0.0f32; N], vec![0.0f32; N]);
    let mut rng = Rng::named("breath");
    let lit: Vec<f32> = (0..=HALF).map(|k| { let x = ((k as f32 * BIN / 1200.0).max(0.05).log2() / 2.5).clamp(-1.0, 1.0); db(v.bright * x) }).collect();
    let mut out = lab.walk(&moved, &|x| tell(0.3 + 0.7 * x), |re, im| {
        for k in 0..=HALF { let m = 0.5 * (re[k] * re[k] + im[k] * im[k] + 1e-9).ln(); a[k] = m; if k > 0 && k < HALF { a[N - k] = m } }
        let flat: f32 = a[..=HALF].iter().sum::<f32>() / (HALF + 1) as f32;
        if flat < -8.5 { return }
        // Three rounds pull the curve up to the tops of the tones, so the holes between them do not count.
        let tones = a[..=HALF].to_vec();
        for _ in 0..3 {
            b.fill(0.0);
            lab.fft(&mut a, &mut b);
            const KEEP: usize = 84;
            for q in 0..N { let d = q.min(N - q); let w = if d < KEEP { 0.5 + 0.5 * (std::f32::consts::PI * d as f32 / KEEP as f32).cos() } else { 0.0 }; a[q] *= w / N as f32; b[q] *= w / N as f32 }
            lab.back(&mut a, &mut b);
            for k in 0..=HALF { a[k] = a[k].max(tones[k] - 0.35); if k > 0 && k < HALF { a[N - k] = a[k] } }
        }
        let shape = |x: f32| -> f32 { let x = x.min((HALF - 1) as f32); let i = x as usize; a[i] + (a[i + 1] - a[i]) * (x - i as f32) };
        for k in 0..=HALF {
            let want = shape(k as f32 * ratio);
            let g = (want - a[k]).clamp(-3.2, 2.6).exp() * lit[k];
            re[k] *= g; im[k] *= g;
            if v.air > 0.0 {
                let hz = k as f32 * BIN;
                let m = want.min(6.0).exp() * v.air * 0.5 * (hz / 2500.0).clamp(0.0, 1.2) * lit[k];
                re[k] += rng.noise() * m; im[k] += rng.noise() * m;
            }
            if k == 0 || k == HALF { im[k] = 0.0 } else { re[N - k] = re[k]; im[N - k] = -im[k] }
        }
    });
    if v.grit > 0.0 {
        let top = db(was + 9.0).max(1e-4);
        let push = 1.0 + 7.0 * v.grit;
        let mut low = Bq::new(Shape::High, 60.0, 0.7, 0.0);
        for s in out.audio.edit() { let x = *s / top; *s = low.run(0, (x * push + 0.12 * v.grit).tanh() / push.powf(0.6)) * top }
    }
    if v.double > 0.0 {
        let one = out.audio.to_vec();
        let read = |x: f64| { let i = x.floor(); let f = (x - i) as f32; let at = |i: i64| if i < 0 { 0.0 } else { one.get(i as usize).copied().unwrap_or(0.0) }; at(i as i64) * (1.0 - f) + at(i as i64 + 1) * f };
        for (i, s) in out.audio.edit().iter_mut().enumerate() { let t = i as f32 / FS; *s = (*s + v.double * (read(i as f64 - 900.0 - 110.0 * (TAU * 0.31 * t).sin() as f64) + read(i as f64 - 1450.0 - 130.0 * (TAU * 0.23 * t + 1.7).sin() as f64))) / (1.0 + v.double) }
    }
    let is = loudness(&out);
    let top = out.audio.iter().fold(0.0f32, |a, s| a.max(s.abs()));
    if was > -70.0 && is > -70.0 && top > 0.0 { let up = db((was - is).clamp(-18.0, 18.0)).min(0.98 / top); for s in out.audio.edit() { *s *= up } }
    out
}

// ---- measures ----
/// Loudness in dB like an ear hears it: quiet parts do not count.
pub fn loudness(c: &Clip) -> f32 {
    let mut shelf = Bq::new(Shape::HighShelf, 1500.0, 0.7, 4.0);
    let mut high = Bq::new(Shape::High, 40.0, 0.5, 0.0);
    let ch = if c.stereo { 2 } else { 1 };
    let blocks: Vec<f32> = c.audio.chunks(9600 * ch).map(|b| { let mut sum = 0.0f32; for f in b.chunks(ch) { for (k, s) in f.iter().enumerate() { let y = high.run(k, shelf.run(k, *s)); sum += y * y } } sum / b.len() as f32 }).collect();
    let mean = |over: f32| { let (mut s, mut n) = (0.0f32, 0); for b in blocks.iter().filter(|b| **b > over) { s += b; n += 1 } if n == 0 { 0.0 } else { s / n as f32 } };
    let first = mean(1e-7);
    if first <= 0.0 { return -99.0 }
    10.0 * mean(first * 0.1).max(1e-10).log10()
}
/// Loudness, the strength of low, middle and high tones, the distance from the middle to the peaks (all dB), the width 0..1 and the highest peak (dB).
#[derive(Clone, Copy, Debug)]
pub struct Look { pub loud: f32, pub low: f32, pub mid: f32, pub high: f32, pub punch: f32, pub wide: f32, pub peak: f32 }
pub fn measure(c: &Clip) -> Look {
    let ch = if c.stereo { 2 } else { 1 };
    let (mut lo, mut hi) = ([Bq::new(Shape::Low, 220.0, 0.6, 0.0); 2], [Bq::new(Shape::High, 4200.0, 0.6, 0.0); 2]);
    let mut e = [0.0f64; 5];
    let mut peaks = vec![];
    for b in c.audio.chunks(2400 * ch) {
        let mut top = 0.0f32;
        for f in b.chunks(ch) {
            let (l, r) = (f[0], f[ch - 1]);
            let m = (l + r) * 0.5; let s = (l - r) * 0.5;
            top = top.max(l.abs()).max(r.abs());
            let (a, z) = (lo[0].run(0, m), hi[0].run(0, m)); let (a, z) = (lo[1].run(0, a), hi[1].run(0, z));
            e[0] += (a * a) as f64; e[2] += (z * z) as f64; let w = m - a - z; e[1] += (w * w) as f64; e[3] += (s * s) as f64; e[4] += (m * m) as f64;
        }
        peaks.push(top);
    }
    let n = c.frames().max(1) as f64;
    let d = |x: f64| 10.0 * ((x / n).max(1e-10) as f32).log10();
    let highest = peaks.iter().copied().fold(1e-6, f32::max);
    peaks.retain(|p| *p > 0.002);
    peaks.sort_by(f32::total_cmp);
    let loud = loudness(c);
    let top = peaks.get(peaks.len() * 95 / 100).copied().unwrap_or(0.001);
    Look { loud, low: d(e[0]), mid: d(e[1]), high: d(e[2]), punch: 20.0 * top.log10() - loud, wide: (e[3] / (e[3] + e[4]).max(1e-12)) as f32, peak: 20.0 * highest.log10() }
}

// ---- hits ----
/// The moments (samples) where something new starts, and how strong each one is.
pub fn hits(c: &Clip) -> Vec<(usize, f32)> {
    let lab = Lab::new();
    let count = Lab::count(c);
    let (mut re, mut im, mut p) = (vec![0.0f32; N], vec![0.0f32; N], vec![0.0f32; HALF + 1]);
    const BANDS: usize = 40;
    let edge = |b: usize| ((40.0 * (400.0f32).powf(b as f32 / BANDS as f32) / BIN) as usize).clamp(1, HALF);
    let (mut last, mut flux) = ([0.0f32; BANDS], Vec::with_capacity(count));
    for i in 0..count {
        lab.load(c, i, &mut re, &mut im);
        Lab::power(&re, &im, &mut p);
        let mut up = 0.0;
        for (b, was) in last.iter_mut().enumerate() { let (a, z) = (edge(b), edge(b + 1).max(edge(b) + 1).min(HALF + 1)); let e = (1.0 + 3.0 * (p[a..z].iter().sum::<f32>()).sqrt()).ln(); up += (e - *was).max(0.0); *was = e }
        flux.push(up);
    }
    let top = flux.iter().copied().fold(0.0f32, f32::max);
    let mut out: Vec<(usize, f32)> = vec![];
    for i in 0..count {
        let (a, z) = (i.saturating_sub(3), (i + 3).min(count - 1));
        if flux[a..=z].iter().any(|x| *x > flux[i]) { continue }
        let near = &flux[i.saturating_sub(12)..(i + 12).min(count)];
        let mean = near.iter().sum::<f32>() / near.len() as f32;
        if flux[i] < 0.05 * top || flux[i] < 0.6 || flux[i] < 1.7 * mean { continue }
        // The window hears the hit first at its end. Then look for the exact place: the largest jump of the level.
        let guess = (i * HOP + HOP) as i64 - HOP as i64 * 2;
        let level = |at: i64| (0..96).map(|k| { let s = c.at(at + k); s[0].abs().max(s[1].abs()) }).fold(0.0f32, f32::max);
        let (mut best, mut at) = (0.0f32, guess.max(0));
        let mut before = level(guess - 1536 - 96);
        for x in (guess - 1536..guess + 1536).step_by(48) { let l = level(x); let jump = l - before * 1.05; if jump > best { best = jump; at = x } before = before * 0.7 + l * 0.3 }
        let at = at.max(0) as usize;
        match out.last_mut() { Some(o) if at < o.0 + 3360 => if flux[i] > o.1 { *o = (at, flux[i]) }, _ => out.push((at, flux[i])) }
    }
    for o in &mut out { o.1 /= top.max(1e-6) }
    out
}
/// A drum recording as notes of our kits: start, length (s), drum 0..11, force. And how many of the hits have noise (0..1): the notes of a bass have none.
pub fn drums(c: &Clip) -> (Vec<(f64, f64, i32, f32)>, f32) {
    // The click where a sound is cut off is no hit.
    let list: Vec<(usize, f32)> = hits(c).into_iter().filter(|h| h.0 + 960 < c.frames()).collect();
    // What is new in each hit: the power below 130 Hz, from 300 to 3000 Hz and above 5500 Hz. The end of an old kick is not new.
    // And if it still sounds after 90 ms, the place where the sound above 300 Hz starts, and the power above 5500 Hz without the first 5 ms: the click of a kick is no hat.
    let parts: Vec<([f32; 3], bool, usize, f32)> = list.iter().enumerate().map(|(n, (at, _))| {
        let len = (list.get(n + 1).map_or(c.frames(), |h| h.0) - at).min(9600) as i64;
        let mut f = [(Shape::Low, 130.0), (Shape::High, 300.0), (Shape::Low, 3000.0), (Shape::High, 5500.0)].map(|(s, hz)| [0.541, 1.307].map(|q| Bq::new(s, hz, q, 0.0)));
        let (mut old, mut new, mut early, mut late, mut hiss) = ([0.0f32; 3], [0.0f32; 3], 0.0f32, 0.0f32, 0.0f32);
        let (mut level, mut before, mut best, mut place) = (0.0f32, 0.0f32, 0.0f32, *at as i64);
        // 25 ms before and 75 ms after the hit.
        for i in -6000..len.max(3600) {
            let s = c.at(*at as i64 + i); let s = (s[0] + s[1]) * 0.5;
            let mut run = |k: usize, s: f32| f[k].iter_mut().fold(s, |s, f| f.run(0, s));
            let (low, high) = (run(0, s), run(1, s));
            let e = [low, run(2, high), run(3, s)].map(|s| s * s);
            level = level.max(high.abs());
            if i.rem_euclid(48) == 47 { let jump = level - before * 1.05; if jump > best && i.abs() < 2640 { best = jump; place = *at as i64 + i - 47 } before = before * 0.7 + level * 0.3; level = 0.0 }
            for (k, e) in e.into_iter().enumerate() { if (-1200..-48).contains(&i) { old[k] += e / 1152.0 } else if i >= 0 && i < len.min(3600) { new[k] += e / len.min(3600) as f32 } }
            if (240..len.min(3600)).contains(&i) { hiss += e[2] / (len.min(3600) - 240) as f32 }
            if (0..1440).contains(&i) { early += e[2] / 1440.0 } else if (4320..7200).contains(&i) && i < len { late += e[2] / (len.min(7200) - 4320) as f32 }
        }
        (std::array::from_fn(|k| (new[k] - old[k]).max(0.0)), late - old[2] > 0.1 * (early - old[2]).max(0.0), place.max(0) as usize, (hiss - old[2]).max(0.0))
    }).collect();
    let top: [f32; 3] = std::array::from_fn(|k| parts.iter().map(|p| p.0[k]).fold(1e-9, f32::max));
    let hat = |p: &[f32; 3]| p[2] > 2.5 * p[1] && p[2] > p[0];
    let old = |p: &[f32; 3]| (0..3).all(|k| p[k] < 0.004 * top[k]);
    let mut hats: Vec<f32> = parts.iter().filter(|p| hat(&p.0) && !old(&p.0)).map(|p| p.3).collect();
    hats.sort_by(f32::total_cmp);
    let usual = hats.get(hats.len() / 2).copied().unwrap_or(f32::MAX);
    let mut out = vec![];
    for (n, (p, rings, place, hiss)) in parts.iter().enumerate() {
        // Only the end of an older hit.
        if old(p) { continue }
        let mut put = |at: usize, drum: i32, k: usize, most: f32| out.push((at as f64 / FS as f64, 0.1, drum, most * (0.35 + 0.65 * (p[k] / top[k]).sqrt().min(1.0))));
        let cymbal = if *rings { 8 } else { 6 };
        if p[0] > 0.03 * top[0] && p[0] > 0.5 * p[1] {
            put(list[n].0, 0, 0, 1.0);
            if p[2] > 0.05 * p[0] && p[1] > 0.05 * p[0] { put(list[n].0, 2, 1, 1.0) } else if *hiss > 0.25 * usual { put(list[n].0, cymbal, 2, 0.7) }
        } else if hat(p) { put(*place, cymbal, 2, 0.7) } else { put(*place, 2, 1, 1.0) }
    }
    (out, parts.iter().filter(|p| p.0[2] > 0.02 * (p.0[0] + p.0[1])).count() as f32 / parts.len().max(1) as f32)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tone(hz: f32, n: usize) -> Clip { Clip { audio: ((0..n).map(|i| (TAU * hz * i as f32 / FS).sin() * 0.3).collect::<Vec<_>>()).into(), stereo: false } }
    #[test]
    fn a_walk_without_work_gives_the_same_sound() {
        let mut c = tone(440.0, 20_000);
        c.audio = c.audio.iter().flat_map(|s| [*s, -0.5 * *s]).collect::<Vec<_>>().into(); c.stereo = true;
        let d = Lab::new().walk(&c, &|_| {}, |_, _| {});
        let worst = c.audio.iter().zip(d.audio.iter()).fold(0.0f32, |a, (x, y)| a.max((x - y).abs()));
        assert!(worst < 1e-4, "{worst}");
    }
}
