//! Instruments and drums. All sounds are made here. Only the real instruments have recordings (sampler.rs).
use crate::bits::*;
use crate::fx::Svf;
use crate::disk::Samples;
use crate::sampler::{between, Inst, Notes, HATS, MACHINE};
use std::sync::{atomic::Ordering::Relaxed, Arc, OnceLock};

pub struct Clip { pub audio: Samples, pub stereo: bool }
impl Clip {
    pub fn frames(&self) -> usize { if let Some(m) = self.audio.as_moved() { return m.frames() } self.audio.len() / if self.stereo { 2 } else { 1 } }
    #[inline]
    pub fn at(&self, i: i64) -> [f32; 2] {
        if let Some(m) = self.audio.as_moved() { m.at(i) } else { self.written(i) }
    }
    /// As `at`, for a sound that is written in memory or on the disk.
    #[inline]
    pub fn written(&self, i: i64) -> [f32; 2] {
        if i < 0 || i as usize >= self.audio.len() / if self.stereo { 2 } else { 1 } { return [0.0; 2] }
        let i = i as usize;
        if self.stereo { [self.audio[i * 2], self.audio[i * 2 + 1]] } else { [self.audio[i]; 2] }
    }
    #[inline]
    pub fn between(&self, x: f64) -> [f32; 2] {
        let i = x.floor();
        let f = (x - i) as f32;
        let (a, b) = (self.at(i as i64), self.at(i as i64 + 1));
        [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    }
}

// ---- instruments ----
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Body { /** Sine partials that fall. */ Bars, /** Plucked string. */ String, /** Saw, square or pulse through a filter. */ Waves, /** Two sines, one moves the other. */ Fm, /** Low sine with a drop. */ Boom, /** One plain wave from a table without harmonics that the sample rate cannot hold. */ Plain(Form), /** A recording of a real instrument. */ Real }
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Form { Sine, Triangle, Square, Saw }
/// The plain waves have five dials (0..1): Cutoff, Resonance, Attack, Release, Detune. web/packs/beats/song.ts `DIALS` starts with the same numbers.
pub const PLAIN: [f32; 5] = [1.0, 0.0, 0.0, 0.2, 0.0];
/// One round of each wave, for each of 36 groups of three notes. Its harmonics end under 20 kHz, also with full Detune.
static ROUNDS: OnceLock<[Vec<Vec<f32>>; 4]> = OnceLock::new();
const LOWEST: i32 = 21;
fn rounds() -> [Vec<Vec<f32>>; 4] {
    use std::f64::consts::{PI, TAU};
    // One sample before the start and two after the end: the curve between the samples needs them.
    let ready = |w: &[f64]| (0..w.len() + 3).map(|k| w[(k + w.len() - 1) % w.len()] as f32).collect::<Vec<f32>>();
    let mut all = [vec![ready(&(0..256).map(|j| (j as f64 / 256.0 * TAU).sin()).collect::<Vec<_>>())], vec![], vec![], vec![]];
    let (mut done, mut sum, mut round) = (0, [vec![], vec![], vec![]], vec![]);
    // From the highest notes down, so every group only adds its harmonics.
    for i in (0..36).rev() {
        let top = 440.0 * ((LOWEST + 3 * i + 2 - 69) as f64 / 12.0 + 0.05).exp2();
        let most = ((20_000.0 / top) as usize).max(1);
        let size = (most * 16).next_power_of_two().clamp(256, 4096);
        if round.len() != size { round = (0..size).map(|j| (j as f64 / size as f64 * TAU).sin()).collect::<Vec<f64>>(); sum = [0; 3].map(|_| vec![0.0; size]); done = 0 }
        for k in done + 1..=most {
            let n = k as f64;
            // Triangle, square, saw. Each begins at 0 and goes up.
            let part = if k % 2 == 1 { [if k % 4 == 1 { 8.0 } else { -8.0 } / (PI * PI * n * n), 4.0 / (PI * n), 2.0 / (PI * n)] } else { [0.0, 0.0, -2.0 / (PI * n)] };
            for (w, g) in sum.iter_mut().zip(part).filter(|x| x.1 != 0.0) { for (j, y) in w.iter_mut().enumerate() { *y += round[j * k & (size - 1)] * g } }
        }
        done = most;
        for (list, w) in all[1..].iter_mut().zip(&sum) { list.insert(0, ready(w)) }
    }
    all
}
/// `a d s r` in seconds (`s` = level). `cut` = filter in octaves over the note, `sweep` = its movement.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Patch { pub body: Body, a: f32, d: f32, s: f32, r: f32, cut: f32, sweep: f32, q: f32, detune: f32, square: f32, sub: f32, noise: f32, vib: f32, ratio: f32, index: f32, bright: f32, ring: f32, drive: f32, gain: f32, pub mono: bool, glide: f32, crush: f32, /** Breath over the note. */ air: f32, /** Slow wave on the filter, in octaves and Hz. */ wave: f32, pace: f32 }
const BASE: Patch = Patch { body: Body::Waves, a: 0.004, d: 0.3, s: 0.7, r: 0.15, cut: 3.0, sweep: 0.0, q: 0.8, detune: 0.0, square: 0.0, sub: 0.0, noise: 0.0, vib: 0.0, ratio: 1.0, index: 0.0, bright: 0.5, ring: 1.0, drive: 0.0, gain: 1.0, mono: false, glide: 0.0, crush: 0.0, air: 0.0, wave: 0.0, pace: 1.0 };
pub fn patch(name: &str) -> Patch {
    use Body::*;
    let p = BASE;
    match name {
        "Studio Grand" => Patch { body: Bars, bright: 0.5, ring: 1.0, r: 0.12, ..p },
        "Grand Piano" => Patch { body: Bars, bright: 0.62, ring: 1.25, r: 0.14, ..p },
        "Dark Grand" => Patch { body: Bars, bright: 0.28, ring: 1.4, r: 0.2, gain: 1.15, ..p },
        "Bright Piano" => Patch { body: Bars, bright: 0.85, ring: 0.9, r: 0.1, gain: 0.9, ..p },
        "Electric Keys" => Patch { body: Fm, ratio: 1.0, index: 1.6, d: 1.6, s: 0.12, r: 0.2, bright: 0.4, ..p },
        "Glass 808" => Patch { body: Boom, d: 2.0, ring: 1.6, drive: 0.35, mono: true, glide: 0.11, r: 0.5, air: 0.06, ..p },
        "Glass Sim" => Patch { body: Fm, ratio: 3.5, index: 2.2, d: 1.8, s: 0.05, r: 0.8, ..p },
        "Radio Code" => Patch { square: 1.0, cut: 2.0, d: 0.18, s: 0.25, r: 0.08, crush: 14.0, gain: 0.7, ..p },
        "Suspended 5th" => Patch { detune: 0.12, cut: 2.2, sweep: 1.4, a: 0.02, d: 0.9, s: 0.6, r: 0.5, ratio: 1.498, sub: 0.3, gain: 0.65, ..p },
        "Rewind Bass" => Patch { body: Boom, d: 1.4, ring: 1.1, drive: 0.6, mono: true, glide: 0.06, r: 0.1, ..p },
        "Acid Bass" => Patch { cut: 1.0, sweep: 3.4, q: 5.5, d: 0.22, s: 0.35, r: 0.06, mono: true, glide: 0.05, drive: 0.5, ..p },
        "Round Bass" => Patch { cut: 1.4, sweep: 0.8, sub: 0.7, d: 0.4, s: 0.7, r: 0.08, square: 0.6, mono: true, ..p },
        "Grit Bass" => Patch { cut: 2.4, sweep: 1.2, detune: 0.18, sub: 0.5, drive: 1.4, s: 0.8, r: 0.08, mono: true, gain: 0.7, ..p },
        "Sub Drop" => Patch { body: Boom, d: 2.6, ring: 1.8, drive: 0.15, mono: true, glide: 0.09, r: 0.2, ..p },
        "Neon Saw" => Patch { detune: 0.22, cut: 5.0, a: 0.005, s: 0.85, r: 0.22, gain: 0.6, ..p },
        "Soft Square" => Patch { square: 1.0, cut: 2.4, s: 0.8, r: 0.18, vib: 0.12, gain: 0.75, ..p },
        "Night Lead" => Patch { detune: 0.1, cut: 3.0, sweep: 1.2, q: 1.6, a: 0.015, s: 0.8, r: 0.35, vib: 0.18, gain: 0.7, ..p },
        "Glide Lead" => Patch { detune: 0.06, square: 0.4, cut: 4.0, s: 0.9, r: 0.12, mono: true, glide: 0.09, vib: 0.2, gain: 0.7, ..p },
        "Warm Section" => Patch { detune: 0.2, cut: 2.6, a: 0.16, s: 0.95, r: 0.45, vib: 0.14, gain: 0.55, ..p },
        "Solo Violin" => Patch { detune: 0.02, cut: 3.6, a: 0.07, s: 0.95, r: 0.14, vib: 0.32, noise: 0.02, gain: 0.7, ..p },
        "Pizzicato" => Patch { body: String, ring: 0.16, bright: 0.45, r: 0.1, gain: 1.2, ..p },
        "Cello Bed" => Patch { detune: 0.14, cut: 2.2, a: 0.28, s: 1.0, r: 0.7, vib: 0.16, sub: 0.2, gain: 0.6, ..p },
        "Horn Stack" => Patch { detune: 0.12, cut: 1.6, sweep: 1.8, a: 0.035, d: 0.35, s: 0.75, r: 0.16, gain: 0.7, ..p },
        "Muted Trumpet" => Patch { square: 0.5, cut: 3.2, q: 2.4, a: 0.025, s: 0.85, r: 0.1, vib: 0.16, gain: 0.65, ..p },
        "Low Brass" => Patch { detune: 0.1, cut: 1.4, sweep: 1.4, a: 0.05, d: 0.4, s: 0.8, r: 0.2, sub: 0.4, gain: 0.7, ..p },
        "Sax Lead" => Patch { square: 0.55, cut: 2.6, sweep: 0.8, a: 0.03, s: 0.85, r: 0.12, vib: 0.24, noise: 0.05, gain: 0.7, ..p },
        "Sine" | "Triangle" | "Square" | "Saw" => dialed(name, &PLAIN),
        // Sounds that only our own loops use.
        "pluck" => Patch { body: String, ring: 0.7, bright: 0.6, r: 0.2, gain: 1.1, ..p },
        "guitar" => Patch { body: String, ring: 1.0, bright: 0.4, r: 0.25, gain: 1.1, ..p },
        "bell" => Patch { body: Fm, ratio: 3.01, index: 1.4, d: 1.2, s: 0.0, r: 0.6, ..p },
        "pad" => Patch { detune: 0.2, cut: 2.0, a: 0.3, s: 1.0, r: 0.8, vib: 0.08, gain: 0.45, ..p },
        "vox" => Patch { square: 0.3, detune: 0.1, cut: 1.8, q: 2.6, a: 0.05, s: 0.9, r: 0.25, vib: 0.25, noise: 0.03, gain: 0.6, ..p },
        "sub" => Patch { body: Boom, d: 1.0, ring: 0.9, drive: 0.25, mono: true, r: 0.06, ..p },
        "house bass" => Patch { cut: 1.6, sweep: 1.6, square: 0.7, sub: 0.6, d: 0.16, s: 0.45, r: 0.05, mono: true, ..p },
        "stab" => Patch { detune: 0.16, cut: 2.6, sweep: 1.8, d: 0.22, s: 0.2, r: 0.18, gain: 0.6, ..p },
        "lead" => Patch { square: 0.8, cut: 3.2, d: 0.25, s: 0.6, r: 0.18, vib: 0.1, gain: 0.55, ..p },
        _ if name.contains("Piano") || name.contains("Grand") => Patch { body: Bars, ..p },
        _ if name.contains("Bass") => patch("Round Bass"),
        _ => patch("Electric Keys"),
    }
}

/// The instruments with knobs (0..1), in the order of the screen.
pub fn dialed(name: &str, v: &[f32]) -> Patch {
    let v: [f32; 5] = std::array::from_fn(|i| v.get(i).copied().unwrap_or(0.5).clamp(0.0, 1.0));
    let plain = |form: Form, gain: f32| {
        ROUNDS.get_or_init(rounds);
        // 60 Hz to 20 kHz; at the end the filter is out. A high peak makes the rest quieter, so chords stay clean.
        let (open, q) = (v[0] >= 0.999, std::f32::consts::FRAC_1_SQRT_2 * 12f32.powf(v[1]));
        let calm = if open { 1.0 } else { (std::f32::consts::FRAC_1_SQRT_2 / q).powf(0.35 * ((1.0 - v[0]) * 8.0).min(1.0)) };
        Patch { body: Body::Plain(form), cut: if open { 0.0 } else { 60.0 * (20_000.0f32 / 60.0).powf(v[0]) }, q, a: 0.005 + v[2] * v[2] * 2.0, s: 1.0, r: 0.03 + v[3] * v[3] * 3.0, detune: v[4] * v[4] * 0.5, gain: gain * calm, ..BASE }
    };
    match name { "Sine" => return plain(Form::Sine, 0.44), "Triangle" => return plain(Form::Triangle, 0.5), "Square" => return plain(Form::Square, 0.32), "Saw" => return plain(Form::Saw, 0.48), _ => {} }
    let p = patch(name);
    let glide = |x: f32| x * x * 0.6;
    match name {
        // Air, Attack, Release, Glide
        "Glass 808" => Patch { air: v[0] * v[0] * 0.5, a: 0.002 + v[1] * v[1] * 1.2, r: 0.04 + v[2] * v[2] * 3.0, glide: glide(v[3]), ..p },
        // Noise, Tone, Release, Glide
        "Radio Code" => Patch { noise: v[0] * v[0] * 0.05, crush: v[0] * 14.0, cut: 2.0 + (v[1] - 0.83) * 4.5, r: 0.05 + v[2] * v[2] * 3.0, mono: v[3] > 0.01, glide: glide(v[3]), ..p },
        // Tone, Swell, Mod Amount, Mod Speed
        "Suspended 5th" => Patch { cut: 0.6 + v[0] * 2.4, sweep: 0.8, a: 0.003 + v[1] * v[1] * 1.6, wave: v[2] * 1.3, pace: 0.25 * (v[3] * 5.0).exp2(), ..p },
        // Tone, Dirt, Speed, Glide. The filter opens while the note sounds.
        "Rewind Bass" => Patch { body: Body::Waves, square: 0.35, detune: 0.05, sub: 0.7, cut: 1.0 + v[0] * 4.0, sweep: -2.4, d: 1.6 * (-v[2] * 4.0).exp2(), s: 1.0, drive: v[1] * 2.0, r: 0.08, gain: 0.8 - v[1] * 0.25, glide: glide(v[3]), ..p },
        _ => p,
    }
}

/// The dials of a real instrument (0..1): Tone, Attack, Release. In the middle of Release it ends as the recording says. web/packs/beats/song.ts `REAL_DIALS` starts with the same numbers.
pub const REAL_DIALS: [f32; 3] = [1.0, 0.0, 0.5];
/// Here `r` is a factor for the end of each recording.
pub fn real(v: &[f32]) -> Patch {
    let v: [f32; 3] = std::array::from_fn(|i| v.get(i).copied().unwrap_or(REAL_DIALS[i]).clamp(0.0, 1.0));
    Patch { body: Body::Real, a: 0.001 + v[1] * v[1] * 2.0, r: ((v[2] - 0.5) * 8.0).exp2(), cut: if v[0] >= 0.999 { 0.0 } else { 60.0 * (20_000.0f32 / 60.0).powf(v[0]) }, q: std::f32::consts::FRAC_1_SQRT_2, ..BASE }
}
/// All packs have the same level. With these, a real instrument is as loud as our own ones, and a real kit as our kits.
const LEVEL: f32 = 0.7;
const KIT_LEVEL: f32 = 1.6;

const PARTIALS: usize = 12;
const LINE: usize = 2048;
/// One sounding note.
struct Tone { on: bool, /** It sounded at the last change of the sound. */ was: bool, note: i32, vel: f32, wait: usize, left: i64, freed: bool, live: bool, age: u32, env: f32, stage: u8, hz: f32, from: f32,
    ph: [f32; 4], osc: [[f32; 2]; PARTIALS], turn: [[f32; 2]; PARTIALS], place: [f32; 2], f: Svf, lfo: Lfo, rng: Rng, line: Vec<f32>, at: usize, len: f32, lp: f32, damp: f32, held: f32, count: f32, /** Plain waves: the last sample. */ last: [f32; 2], /** What a note had when a new one took its voice. It goes to zero under the new one, so nothing jumps. */ rest: [f32; 2], /** The wheels: this times faster. */ bend: f32, /** A bent string: the part of the way between its last two samples, and the samples. */ slip: [f32; 3], real: Reel, /** So many samples until a note that goes on after a jump has its full level. */ come: usize }
/// A real instrument: the recording, its key, the place in it, and how far the note came up. `whole` = it plays to its end, and `cut` = not this time.
#[derive(Clone, Copy, Default)]
struct Reel { zone: usize, key: i32, x: f64, rise: f32, whole: bool, cut: bool }
impl Tone {
    fn new() -> Self { Self { on: false, was: false, note: 0, vel: 0.0, wait: 0, left: 0, freed: false, live: false, age: 0, env: 0.0, stage: 0, hz: 0.0, from: 0.0, ph: [0.0; 4], osc: [[0.0; 2]; PARTIALS], turn: [[0.0; 2]; PARTIALS], place: [1.0; 2], f: Svf::default(), lfo: Lfo::default(), rng: Rng(77), line: vec![0.0; LINE], at: 0, len: 100.0, lp: 0.0, damp: 0.5, held: 0.0, count: 0.0, last: [0.0; 2], rest: [0.0; 2], bend: 1.0, slip: [0.0; 3], real: Reel::default(), come: 0 } }
    /// The next samples, and the note is as before.
    fn ahead(&mut self, p: &Patch, notes: Option<&Notes>, l: &mut [f32], r: &mut [f32]) {
        let mut line = [0.0f32; LINE];
        line.copy_from_slice(&self.line);
        // `vec![]` takes no memory, and at the end the empty one goes away.
        let mut now = Tone { line: vec![], ..*self };
        for (l, r) in l.chunks_mut(CHUNK).zip(r.chunks_mut(CHUNK)) { if self.on { self.run(p, notes, l, r) } }
        std::mem::swap(&mut now.line, &mut self.line);
        now.line.copy_from_slice(&line);
        *self = now;
    }
    fn start(&mut self, p: &Patch, note: i32, vel: f32, wait: usize, left: i64, live: bool, from: Option<f32>) {
        let hz = 440.0 * ((note as f32 - 69.0) / 12.0).exp2();
        self.rest = if self.on { self.last } else { [0.0; 2] };
        self.on = true; self.note = note; self.vel = vel; self.wait = wait; self.left = left; self.live = live; self.freed = false; self.age = 0; self.stage = 0; self.hz = hz; self.from = from.unwrap_or(hz); self.slip = [0.0; 3]; self.come = 0;
        if from.is_none() { self.was = false; self.env = 0.0; self.ph = [0.0, 0.33, 0.71, 0.0]; self.f = Svf::default(); }
        let pan = ((note - 60) as f32 / 90.0).clamp(-0.35, 0.35);
        self.place = [1.0 - pan.max(0.0), 1.0 + pan.min(0.0)];
        match p.body {
            Body::Bars => {
                // Real strings are a bit sharp in the high partials; hammers give fewer of them for soft notes.
                let stiff = 0.0002 + 0.0006 * ((note as f32 - 40.0) / 48.0).max(0.0);
                let bright = (p.bright * 0.6 + vel * 0.5 - (note as f32 - 60.0) * 0.004).clamp(0.05, 1.2);
                let mut sum = 0.0;
                for k in 0..PARTIALS {
                    let n = (k + 1) as f32;
                    let f = hz * n * (1.0 + stiff * n * n).sqrt();
                    let hit = (std::f32::consts::PI * n * 0.122).sin().abs();
                    let a = if f > 15_000.0 { 0.0 } else { hit * (-(n - 1.0) * (0.75 - 0.5 * bright).max(0.08)).exp() + if k == 0 { 0.35 } else { 0.0 } };
                    sum += a;
                    let life = p.ring * 6.5 * (-(note as f32 - 40.0) * 0.035).exp().clamp(0.05, 1.3) / (1.0 + 0.35 * (n - 1.0));
                    let d = (-1.0 / (life * FS)).exp();
                    let w = std::f32::consts::TAU * f / FS;
                    self.turn[k] = [w.cos() * d, w.sin() * d];
                    self.osc[k] = [0.0, a];
                }
                for o in &mut self.osc { o[1] *= 0.55 / sum.max(0.3) }
            }
            Body::String => {
                // The soft filter in the string adds a delay of its own, so the string is shorter by that.
                let soft = 0.35 + 0.6 * p.bright;
                self.len = (FS / hz - (1.0 - soft) / soft).clamp(4.0, 2040.0);
                let n = self.len.ceil() as usize;
                let mut y = 0.0;
                let k = (0.15 + p.bright * 0.5 + vel * 0.35).min(1.0);
                for s in self.line[..n].iter_mut() { y += (self.rng.noise() - y) * k; *s = y }
                let mean = self.line[..n].iter().sum::<f32>() / n as f32;
                for s in self.line[..n].iter_mut() { *s -= mean }
                let t = p.ring * 3.0 * (-(note as f32 - 45.0) * 0.03).exp().clamp(0.1, 2.0);
                self.damp = 0.001f32.powf(1.0 / (t * hz)).min(0.9995);
                self.at = 0; self.lp = 0.0; self.count = n as f32;
            }
            _ => {}
        }
    }
    fn free(&mut self) { self.freed = true; self.left = i64::MAX }
    /// One sample of the string.
    #[inline]
    fn pluck(&mut self, p: &Patch) -> f32 {
        let m = self.count as usize;
        let j = (self.at + 1) % m;
        let f = self.count - self.len;
        let x = self.line[self.at] * (1.0 - f) + self.line[j] * f;
        self.lp += (x - self.lp) * (0.35 + 0.6 * p.bright);
        let y = self.line[self.at];
        self.line[self.at] = self.lp * self.damp;
        self.at = j;
        self.slip[2] = y;
        y
    }
    /// The string runs faster or slower.
    fn slide(&mut self, p: &Patch) -> f32 {
        self.slip[0] += self.bend;
        while self.slip[0] >= 1.0 { self.slip[0] -= 1.0; self.slip[1] = self.slip[2]; self.pluck(p); }
        self.slip[1] + (self.slip[2] - self.slip[1]) * self.slip[0]
    }
    /// `run` for `n` samples that nobody hears. The waves stay where they are: after a silence, only the level and the time count.
    fn skip(&mut self, p: &Patch, notes: Option<&Notes>, n: usize) {
        let late = n.min(self.wait);
        self.wait -= late;
        let n = n - late;
        if n == 0 { return }
        (self.last, self.rest) = ([0.0; 2], [0.0; 2]);
        if p.body == Body::Real { return self.wind(p, notes, n) }
        let own = matches!(p.body, Body::Bars | Body::String);
        let hold = if self.freed { 0 } else { (n as i64).min((self.left - 1).max(0)) as usize };
        if !self.freed { self.left -= hold as i64; if hold < n { self.free() } }
        let mut held = hold as f32;
        if self.stage == 0 {
            let attack = 1.0 / (p.a.max(0.001) * FS);
            let up = (1.0 - self.env) / attack;
            self.env = (self.env + attack * held).min(1.0);
            if self.env >= 1.0 { self.stage = 1 }
            held = (held - up).max(0.0);
        }
        if self.stage == 1 && !own { self.env = p.s + (self.env - p.s) * (1.0 - slow(p.d)).powf(held) }
        self.env *= (1.0 - slow(p.r.max(0.01) * 0.35)).powi((n - hold) as i32);
        if self.env < 0.0004 && (self.freed || self.stage == 1) { self.on = false; return }
        self.age += n as u32;
        if self.from != self.hz { self.from = self.hz + (self.from - self.hz) * (1.0 - slow(p.glide.max(0.005) * 0.4)).powi(n as i32); if (self.from - self.hz).abs() < 0.01 { self.from = self.hz } }
        self.lfo.next(5.4 * n as f32);
        match p.body {
            Body::Bars => for (t, o) in self.turn.iter().zip(&mut self.osc) { let d = (t[0] as f64).hypot(t[1] as f64).powi(n as i32) as f32; *o = o.map(|x| x * d) },
            Body::String => {
                // This runs on the audio thread too, so it may not take long. After half a second the string has almost only its lowest tone, and that one loses only `damp` in each round.
                let all = n.min(24_000);
                for _ in 0..all { self.pluck(p); }
                if n > all { let k = self.damp.powf((n - all) as f32 / self.count); self.lp *= k; for s in &mut self.line[..self.count as usize] { *s *= k } }
            }
            _ => {}
        }
    }
    /// A plain wave. The level has no corners, so the start and the end of a note make no click.
    fn plain(&mut self, form: Form, p: &Patch, l: &mut [f32], r: &mut [f32]) {
        let Some(wave) = ROUNDS.get().map(|r| &r[form as usize]).and_then(|r| r.get(((self.note - LOWEST) / 3).clamp(0, r.len() as i32 - 1) as usize)) else { self.on = false; return };
        let size = (wave.len() - 3) as f32;
        let read = |x: f32| {
            let x = x * size;
            let i = x as usize;
            let Some(&[a, b, c, d]) = wave.get(i..i + 4) else { return 0.0 };
            let f = x - i as f32;
            // A curve of the third degree through four samples.
            let (e, g) = (c - b, (a + c) * 0.5 - b);
            let h = ((d - a) - 3.0 * e) / 6.0;
            b + f * (e - g - h + f * (g + f * h))
        };
        let (attack, release) = (1.0 / (p.a * FS), slow(p.r * 0.35));
        let strength = (0.25 + 0.75 * self.vel * self.vel) * p.gain * 0.34;
        let step = [0.0, 1.0, -1.0].map(|d: f32| self.hz * self.bend * (d * p.detune / 12.0).exp2() / FS);
        // Two more waves, one at each side. All together are about as loud as one alone, and a chord stays under the limiter.
        let (wide, side) = (p.detune > 0.0, soft((p.detune * 50.0).min(1.0)));
        let all = if wide { 1.0 / (1.0 + 1.8 * side * side).sqrt() } else { 1.0 };
        let knobs = (p.cut > 0.0).then(|| Svf::knobs(p.cut, p.q));
        // From here the two sides move away, so a small Detune does not cancel the wave.
        if self.age == 0 || !wide { self.ph[1] = (self.ph[0] + 0.2).fract(); self.ph[2] = (self.ph[0] + 0.8).fract() }
        let next = |x: &mut f32, t: f32| { let y = read(*x); *x += t; *x -= x.floor(); y };
        for (l, r) in l.iter_mut().zip(r.iter_mut()) {
            self.rest = self.rest.map(|x| if x.abs() < 1e-6 { 0.0 } else { x * 0.99 });
            self.last = self.rest;
            *l += self.rest[0]; *r += self.rest[1];
            if self.wait > 0 { self.wait -= 1; continue }
            if !self.freed { self.left -= 1; if self.left <= 0 { self.free() } }
            self.age += 1;
            if self.freed { self.env -= self.env * release; if self.env < 0.004 { self.on = false; return } }
            else if self.env < 1.0 { self.env = (self.env + attack).min(1.0) }
            let y = next(&mut self.ph[0], step[0]);
            let mut out = [y; 2];
            if wide { let (a, b) = (next(&mut self.ph[1], step[1]) * side, next(&mut self.ph[2], step[2]) * side); out = [(y + a * 0.3 + b) * all, (y + a + b * 0.3) * all] }
            if let Some(k) = knobs { out = [self.f.run(0, out[0], k)[0], self.f.run(1, out[1], k)[0]] }
            let g = soft(self.env) * strength;
            out = [out[0] * g * self.place[0], out[1] * g * self.place[1]];
            *l += out[0]; *r += out[1];
            self.last = [self.last[0] + out[0], self.last[1] + out[1]];
        }
    }
    /// This tone plays the recording `zone` for this key.
    fn reel(&mut self, z: usize, key: i32, notes: &Notes) {
        let zone = &notes.zones[z];
        self.real = Reel { zone: z, key, whole: zone.release == 0.0, ..Reel::default() };
        self.env = 1.0;
        self.hz = zone.pace(key); self.from = self.hz;
        zone.busy.store(true, Relaxed);
    }
    /// The end of a recording: each sample takes this part of the level away. 0 = the key does not end it.
    fn fall(&self, p: &Patch, release: f32) -> f32 { if self.real.cut { slow(0.006) } else if self.real.whole { 0.0 } else { slow((release * p.r).min(4.0)) } }
    /// `skip` for a recording.
    fn wind(&mut self, p: &Patch, notes: Option<&Notes>, n: usize) {
        let Some(z) = notes.and_then(|b| b.zones.get(self.real.zone)) else { self.on = false; return };
        let hold = if self.freed { 0 } else { (n as i64).min((self.left - 1).max(0)) as usize };
        if !self.freed { self.left -= hold as i64; if hold < n { self.free() } }
        self.age += n as u32;
        self.real.rise = (self.real.rise + n as f32 / (p.a * FS)).min(1.0);
        self.env *= (1.0 - self.fall(p, z.release)).powi((n - hold) as i32);
        self.real.x += (self.hz * self.bend) as f64 * n as f64;
        let len = z.len as f64;
        if self.real.x >= len && z.round > 0 { self.real.x = len - z.round as f64 + (self.real.x - len) % z.round as f64 }
        if self.env < 0.0005 || self.real.x >= len { self.on = false }
    }
    /// A recorded note. It goes through its recording faster or slower, so it has the pitch of its key. A held note goes round in the loop.
    fn recorded(&mut self, p: &Patch, notes: Option<&Notes>, l: &mut [f32], r: &mut [f32]) {
        let Some((notes, z)) = notes.and_then(|b| Some((b, b.zones.get(self.real.zone)?))) else { self.on = false; return };
        z.busy.store(true, Relaxed);
        let (step, len, round) = ((self.hz * self.bend) as f64, z.len as f64, z.round as f64);
        let numbers = notes.numbers(z, (self.real.x + step * l.len() as f64) as usize);
        let (attack, release) = (1.0 / (p.a * FS), self.fall(p, z.release));
        let strength = (0.25 + 0.75 * self.vel * self.vel) * if self.real.whole { KIT_LEVEL } else { LEVEL } * z.gain / 32_768.0;
        let knobs = (p.cut > 0.0).then(|| Svf::knobs(p.cut, p.q));
        for (l, r) in l.iter_mut().zip(r.iter_mut()) {
            self.rest = self.rest.map(|x| if x.abs() < 1e-6 { 0.0 } else { x * 0.99 });
            self.last = self.rest;
            *l += self.rest[0]; *r += self.rest[1];
            if self.wait > 0 { self.wait -= 1; continue }
            if !self.freed { self.left -= 1; if self.left <= 0 { self.free() } }
            self.age += 1;
            if self.freed { self.env -= self.env * release; if self.env < 0.0005 { self.on = false; return } }
            if self.real.rise < 1.0 { self.real.rise = (self.real.rise + attack).min(1.0) }
            if self.real.x >= len { if round > 0.0 { self.real.x = len - round + (self.real.x - len) % round } else { self.on = false; return } }
            let mut y = between(numbers, z.sides, self.real.x);
            self.real.x += step;
            if let Some(k) = knobs { y = [self.f.run(0, y[0], k)[0], self.f.run(1, y[1], k)[0]] }
            let g = self.env * soft(self.real.rise) * strength;
            *l += y[0] * g; *r += y[1] * g;
            self.last = [self.last[0] + y[0] * g, self.last[1] + y[1] * g];
        }
    }
    fn run(&mut self, p: &Patch, notes: Option<&Notes>, l: &mut [f32], r: &mut [f32]) {
        if let Body::Plain(form) = p.body { self.plain(form, p, l, r); return }
        if p.body == Body::Real { self.recorded(p, notes, l, r); return }
        let n = l.len();
        let (attack, decay, release) = (1.0 / (p.a.max(0.001) * FS), slow(p.d), slow(p.r.max(0.01) * 0.35));
        let own = matches!(p.body, Body::Bars | Body::String); // these fall by themselves
        let vib = p.vib / 12.0;
        let strength = (0.25 + 0.75 * self.vel * self.vel) * p.gain * 0.34;
        let (mut wide, mut cut) = ([0.0f32; 2], None);
        let bend = [0.0, 1.0, -1.0].map(|d: f32| (d * p.detune / 12.0).exp2());
        let mut turn = self.turn;
        if self.bend != 1.0 && p.body == Body::Bars { turn = turn.map(|[c, s]| { let (d, w) = (c.hypot(s), s.atan2(c) * self.bend); [w.cos() * d, w.sin() * d] }) }
        for i in 0..n {
            if self.wait > 0 { self.wait -= 1; continue }
            if !self.freed { self.left -= 1; if self.left <= 0 { self.free() } }
            self.age += 1;
            if self.freed { self.env -= self.env * release; if self.env < 0.0004 { self.on = false; return } }
            else if self.stage == 0 { self.env += attack; if self.env >= 1.0 { self.env = 1.0; self.stage = 1 } }
            else if !own { self.env += (p.s - self.env) * decay; if self.env < 0.0004 { self.on = false; return } }
            let sec = self.age as f32 / FS;
            if self.from != self.hz { self.from += (self.hz - self.from) * slow(p.glide.max(0.005) * 0.4); if (self.from - self.hz).abs() < 0.01 { self.from = self.hz } }
            let w = self.lfo.next(5.4);
            let mut hz = self.from * self.bend;
            if vib > 0.0 { hz *= 1.0 + sine(w) * vib * 0.0578 * 12.0 * (sec * 2.5).min(1.0) * 0.5 }
            let env = self.env;
            let out: [f32; 2] = match p.body {
                Body::Bars => {
                    let (mut y, mut loud) = (0.0, 0.0);
                    for k in 0..PARTIALS { let ([c, s], [a, b]) = (turn[k], self.osc[k]); let v = [a * c + b * s, b * c - a * s]; self.osc[k] = v; y += v[0]; loud += v[0].abs() + v[1].abs() }
                    if loud < 0.0002 { self.on = false; return }
                    // The knock of the hammer.
                    if sec < 0.03 { y += self.rng.noise() * 0.12 * (1.0 - sec / 0.03) * self.vel * p.bright }
                    [y; 2]
                }
                Body::String => {
                    let y = if self.bend == 1.0 && self.slip[0] == 0.0 { self.pluck(p) } else { self.slide(p) };
                    if self.age > 4800 && self.age % 4800 == 0 && self.line[..self.count as usize].iter().all(|v| v.abs() < 0.0005) { self.on = false; return }
                    [y * 1.6; 2]
                }
                Body::Fm => {
                    let index = p.index * (0.4 + 0.8 * self.vel) * (-sec / (p.d * 0.45)).exp() + p.index * 0.12;
                    self.ph[0] = (self.ph[0] + hz / FS).fract(); self.ph[1] = (self.ph[1] + hz * p.ratio / FS).fract();
                    self.ph[2] = (self.ph[2] + hz * 1.003 / FS).fract();
                    let m = sine(self.ph[1]) * index * 0.32;
                    [sine(self.ph[0] + m), sine(self.ph[2] + m)]
                }
                Body::Plain(_) | Body::Real => [0.0; 2], // `plain` and `recorded` make them.
                Body::Boom => {
                    let f = hz * (1.0 + 2.2 * (-sec / 0.018).exp());
                    self.ph[0] = (self.ph[0] + f / FS).fract();
                    let y = sine(self.ph[0]) * (-sec / (p.ring * 0.9)).exp() * 1.5;
                    if sec > 0.4 && (-sec / (p.ring * 0.9)).exp() < 0.0006 { self.on = false; return }
                    let k = 1.0 + p.drive * 4.0;
                    [(y * k).tanh() / k.sqrt(); 2]
                }
                Body::Waves => {
                    let mut y = [0.0f32; 2];
                    let count = if p.detune > 0.0 { 3 } else { 1 };
                    for k in 0..count {
                        let f = hz * bend[k] * if k == 2 && p.ratio != 1.0 { p.ratio } else { 1.0 };
                        let t = f / FS;
                        self.ph[k] += t; if self.ph[k] >= 1.0 { self.ph[k] -= 1.0 }
                        let x = self.ph[k];
                        let saw = 2.0 * x - 1.0 - blep(x, t);
                        let v = if p.square > 0.0 { let z = (x + 0.5).fract(); let sq = saw - (2.0 * z - 1.0 - blep(z, t)); saw * (1.0 - p.square) + sq * p.square } else { saw };
                        let side = [0.0, 0.7, -0.7][k];
                        y[0] += v * (1.0 - side) * 0.6; y[1] += v * (1.0 + side) * 0.6;
                    }
                    if p.sub > 0.0 { self.ph[3] = (self.ph[3] + hz * 0.5 / FS).fract(); let s = sine(self.ph[3]) * p.sub * 1.4; y[0] += s; y[1] += s }
                    if p.noise > 0.0 { let x = self.rng.noise() * p.noise * 4.0; y[0] += x; y[1] += x }
                    if i % 16 == 0 { cut = None }
                    let knobs = *cut.get_or_insert_with(|| Svf::knobs((hz * (p.cut + p.wave * sine((sec * p.pace).fract()) + p.sweep * (-sec / (p.d * 0.6)).exp() * (0.5 + 0.5 * self.vel) + self.vel * 0.6).exp2()).clamp(60.0, 17_000.0), p.q));
                    [self.f.run(0, y[0], knobs)[0], self.f.run(1, y[1], knobs)[0]]
                }
            };
            wide = out;
            if p.air > 0.0 { let x = self.rng.noise(); self.lp += (x - self.lp) * 0.45; let y = (x - self.lp) * p.air * (-sec / 1.5).exp(); wide[0] += y; wide[1] += y }
            if p.drive > 0.0 && p.body == Body::Waves { let k = 1.0 + p.drive * 3.0; wide = wide.map(|v| (v * k).tanh() / k.sqrt()) }
            if p.crush > 0.0 { self.count += 1.0; if self.count >= p.crush { self.count = 0.0; self.held = wide[0] } wide = [self.held; 2] }
            l[i] += wide[0] * env * strength * self.place[0];
            r[i] += wide[1] * env * strength * self.place[1];
        }
        let _ = wide;
    }
}
/// Takes the hard corner out of a saw.
#[inline]
fn blep(x: f32, t: f32) -> f32 { if x < t { let y = x / t; y + y - y * y - 1.0 } else if x > 1.0 - t { let y = (x - 1.0) / t; y * y + y + y + 1.0 } else { 0.0 } }

// ---- drums ----
/// tune in octaves, decay, bright, dirt, natural
struct Kit { tune: f32, decay: f32, bright: f32, dirt: f32, natural: f32, crush: f32 }
fn kit(name: &str) -> Kit {
    let k = |tune, decay, bright, dirt, natural, crush| Kit { tune, decay, bright, dirt, natural, crush };
    match name {
        "808" => k(0.0, 1.7, 0.5, 0.1, 0.0, 0.0), "909" => k(0.25, 0.9, 0.8, 0.25, 0.0, 0.0), "606" => k(0.45, 0.6, 0.9, 0.0, 0.0, 0.0), "8 Bit Arcade" => k(0.6, 0.55, 0.7, 0.2, 0.0, 12.0),
        "Abstract Hip Hop" => k(-0.1, 0.8, 0.35, 0.5, 0.4, 4.0), "Afro Latin Percussion" => k(0.4, 0.7, 0.6, 0.0, 0.8, 0.0), "Memphis Hip Hop" => k(0.1, 1.2, 0.45, 0.6, 0.0, 3.0), "Ballad" => k(-0.1, 1.2, 0.5, 0.0, 1.0, 0.0),
        "Bedroom" => k(0.1, 0.7, 0.3, 0.2, 0.6, 2.0), "Blues" => k(0.0, 0.9, 0.5, 0.05, 1.0, 0.0), "Boom Bap" => k(0.0, 0.8, 0.4, 0.45, 0.7, 2.0), "Brush Jazz" => k(0.2, 0.7, 0.35, 0.0, 1.2, 0.0),
        "Chicago House" => k(0.2, 0.9, 0.75, 0.2, 0.0, 0.0), "Garage" => k(0.25, 0.7, 0.7, 0.15, 0.3, 0.0), "Trap" => k(-0.1, 2.0, 0.75, 0.25, 0.0, 0.0), "Drill" => k(-0.2, 1.8, 0.7, 0.35, 0.0, 0.0), "Lofi" => k(0.0, 0.7, 0.2, 0.4, 0.7, 3.0),
        _ => { let mut r = Rng::named(name); k(r.unit() * 0.6 - 0.2, 0.7 + r.unit(), 0.3 + r.unit() * 0.5, r.unit() * 0.4, if r.unit() > 0.6 { 0.7 } else { 0.0 }, 0.0) }
    }
}
pub const DRUMS: usize = 12;
/// Kick, Rim, Snare, Clap, Snare 2, Low Tom, Closed Hat, Mid Tom, Open Hat, Percussion, Cymbal, Cowbell.
pub fn drum(name: &str, which: usize) -> Clip {
    let k = kit(name);
    let mut rng = Rng::named(name);
    rng.0 ^= which as u32 * 7919 | 1;
    let len = [0.5 * k.decay + 0.15, 0.12, 0.35, 0.4, 0.3, 0.55, 0.12, 0.45, 0.7 * k.decay.min(1.2) + 0.1, 0.3, 1.9, 0.4][which];
    let n = (len * FS) as usize;
    let mut out = vec![0.0f32; n];
    let t = |i: usize| i as f32 / FS;
    let up = k.tune.exp2();
    let mut hp = Bq::default(); let mut bp = Bq::default(); let mut lp = Bq::default();
    let mut ph = [0.0f32; 6];
    let body = |out: &mut [f32], hz: f32, drop: f32, fast: f32, fall: f32, level: f32| {
        let mut p = 0.0f32;
        for (i, s) in out.iter_mut().enumerate() { let x = t(i); p += hz * (1.0 + drop * (-x / fast).exp()) / FS; *s += sine(p) * (-x / fall).exp() * level * (x / 0.0008).min(1.0) }
    };
    match which {
        0 => { body(&mut out, 48.0 * up, 3.4 + k.natural * 1.5, 0.022, 0.16 * k.decay, 1.0);
            hp.set(Shape::Band, 3200.0, 0.8, 0.0);
            for (i, s) in out.iter_mut().enumerate().take(600) { *s += hp.run(0, rng.noise()) * (-t(i) / 0.0025).exp() * (0.3 + 0.7 * k.bright) } }
        5 | 7 => { let hz = if which == 5 { 88.0 } else { 140.0 } * up; body(&mut out, hz, 0.6, 0.05, 0.15 * k.decay.min(1.4), 0.85); lp.set(Shape::Low, 1800.0, 0.7, 0.0); for (i, s) in out.iter_mut().enumerate() { *s += lp.run(0, rng.noise()) * (-t(i) / 0.02).exp() * 0.25 } }
        2 | 4 => { let hz = if which == 2 { 185.0 } else { 235.0 } * up;
            body(&mut out, hz, 0.9, 0.012, 0.07, 0.55); body(&mut out, hz * 1.62, 0.5, 0.01, 0.045, 0.3);
            hp.set(Shape::High, 1100.0 + 900.0 * k.bright, 0.7, 0.0); lp.set(Shape::Low, 5000.0 + 9000.0 * k.bright, 0.7, 0.0); bp.set(Shape::Peak, 3300.0, 0.8, 5.0 * k.natural);
            let fall = if which == 2 { 0.085 } else { 0.05 } * (0.7 + 0.4 * k.decay.min(1.5));
            for (i, s) in out.iter_mut().enumerate() { let x = bp.run(0, lp.run(0, hp.run(0, rng.noise()))); let soft = if name == "Brush Jazz" { (t(i) / 0.03).min(1.0) } else { 1.0 }; *s += x * (-t(i) / fall).exp() * 0.75 * soft } }
        3 => { bp.set(Shape::Band, 1250.0 * up.sqrt(), 1.3, 0.0); hp.set(Shape::High, 700.0, 0.7, 0.0);
            for (i, s) in out.iter_mut().enumerate() { let x = t(i); let e: f32 = [0.0, 0.011, 0.023].iter().map(|o| if x >= *o { (-(x - o) / 0.006).exp() } else { 0.0 }).sum::<f32>() + if x > 0.03 { (-(x - 0.03) / (0.07 * (0.6 + 0.4 * k.decay))).exp() * 0.8 } else { 0.0 }; *s = hp.run(0, bp.run(0, rng.noise())) * e * 1.6 } }
        1 => { body(&mut out, 520.0 * up, 0.3, 0.004, 0.018, 0.8); body(&mut out, 1710.0 * up, 0.0, 0.01, 0.01, 0.5); }
        6 | 8 | 10 => {
            let fall = match which { 6 => 0.026 + 0.012 * k.decay, 8 => 0.17 * k.decay.min(1.3), _ => 0.55 };
            hp.set(Shape::High, if which == 10 { 4200.0 } else { 6800.0 + 1500.0 * k.bright }, 0.8, 0.0); bp.set(Shape::Peak, 9500.0, 0.7, 4.0 * k.bright);
            let mix = if k.natural > 0.0 || which == 10 { 0.7 } else { 0.35 };
            for (i, s) in out.iter_mut().enumerate() {
                let mut x = 0.0f32;
                for (j, f) in [2.0f32, 3.0, 4.16, 5.43, 6.79, 8.21].into_iter().enumerate() { ph[j] = (ph[j] + 205.3 * f * up.sqrt() * if which == 10 { 0.83 } else { 1.0 } / FS * 1.35).fract(); x += if ph[j] < 0.5 { 0.17 } else { -0.17 } }
                let y = x * (1.0 - mix) * 1.4 + rng.noise() * mix;
                *s = bp.run(0, hp.run(0, y)) * (-t(i) / fall).exp() * (t(i) / 0.0006).min(1.0) * 0.75;
            }
        }
        9 => { if k.natural > 0.5 { body(&mut out, 330.0 * up, 0.35, 0.012, 0.09, 0.9); body(&mut out, 690.0 * up, 0.1, 0.01, 0.03, 0.25) } else { hp.set(Shape::Band, 5200.0, 1.4, 0.0); for (i, s) in out.iter_mut().enumerate() { let x = t(i); *s = hp.run(0, rng.noise()) * ((x / 0.02).min(1.0)) * (-(x - 0.02).max(0.0) / 0.03).exp() * 1.6 } } }
        _ => { bp.set(Shape::Band, 860.0 * up, 1.1, 0.0); for (i, s) in out.iter_mut().enumerate() { let mut x = 0.0; for (j, f) in [562.0, 845.0].into_iter().enumerate() { ph[j] = (ph[j] + f * up / FS).fract(); x += if ph[j] < 0.5 { 0.5 } else { -0.5 } } *s = bp.run(0, x) * ((-t(i) / 0.02).exp() * 0.6 + (-t(i) / 0.12).exp() * 0.6) } }
    }
    if k.dirt > 0.0 { let d = 1.0 + k.dirt * 4.0; for s in &mut out { *s = (*s * d).tanh() / d.powf(0.4) } }
    if k.crush > 0.0 { let mut held = 0.0; for (i, s) in out.iter_mut().enumerate() { if i % k.crush as usize == 0 { held = (*s * 40.0).round() / 40.0 } *s = held } }
    let fade = 480.min(n);
    for i in 0..fade { out[n - fade + i] *= 1.0 - i as f32 / fade as f32 }
    let top = out.iter().fold(0.0f32, |a, s| a.max(s.abs())).max(0.01);
    let level = [0.95, 0.5, 0.8, 0.7, 0.7, 0.75, 0.4, 0.7, 0.42, 0.45, 0.45, 0.4][which] / top;
    for s in &mut out { *s *= level }
    Clip { audio: out.into(), stereo: false }
}

// ---- what a track plays ----
pub struct Pad { pub clip: Arc<Clip>, pub from: f64, pub to: f64, pub trig: u8, pub group: u8, pub gain: f32, /** Left and right. */ pub pan: [f32; 2], pub rate: f64, pub attack: f32, pub release: f32, pub tone: Tint, pub back: bool }
/// The dial Tone of a pad. `Old` = the low pass with 6 dB for each octave, for songs from before 0.1.19.
#[derive(Clone, Copy)]
pub enum Tint { Off, Old(f32), Low([f32; 3]), High([f32; 3]) }
impl Tint {
    /// The dial goes from 0 to 1 and 0.5 changes nothing. The laws are fits of BandLab: 24 kHz to 100 Hz on the left, 20 Hz to 8 kHz on the right, 12 dB for each octave. web/packs/beats/dials.ts shows the same numbers.
    pub fn new(v: f32, old: bool) -> Self {
        let x = (v * 2.0 - 1.0).abs().min(1.0);
        match (old, v < 0.5) {
            (true, true) => Tint::Old(slow(1.0 / (std::f32::consts::TAU * 200.0 * 80f32.powf(v * 2.0)))),
            (true, false) => Tint::Off,
            _ if x < 0.006 => Tint::Off,
            (_, true) => Tint::Low(Svf::knobs(100.0 + 23_900.0 * (1.0 - x) * (1.0 - x), std::f32::consts::FRAC_1_SQRT_2)),
            _ => Tint::High(Svf::knobs(20.0 + 7980.0 * x * x, std::f32::consts::FRAC_1_SQRT_2)),
        }
    }
}
pub enum Sound { None, Keys(Patch), /** A real instrument. `machine`: its kit plays in the drum machine, notes 0..11. */ Real { inst: Arc<Inst>, patch: Patch, machine: bool }, /** Notes 0..11. */ Drums(Vec<Arc<Clip>>), /** Notes 36..51. */ Pads(Vec<Option<Pad>>), /** Notes 36..59: loops that follow the song position. */ Loops(Vec<Arc<Clip>>) }
impl Sound {
    /// What a key plays, with the recordings of a real instrument when they are there. None = this sound has no keys.
    #[inline]
    fn keys(&self) -> Option<(&Patch, Option<&Notes>)> { match self { Sound::Keys(p) => Some((p, None)), Sound::Real { inst, patch, .. } => Some((patch, inst.notes())), _ => None } }
    /// Two notes of one group do not sound together.
    fn group(&self, n: i32) -> i32 { match self { Sound::Pads(p) => p.get((n - 36) as usize).and_then(|p| p.as_ref()).map_or(0, |p| p.group as i32), Sound::Drums(_) => if n == 6 || n == 8 { 1 } else { 0 }, _ => 0 } }
    /// Its notes are tones, not samples: `Voices::new` wants to know it.
    pub fn toned(&self) -> bool { matches!(self, Sound::Keys(_) | Sound::Real { .. }) }
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Hit { pub at: i64, pub len: i64, pub note: i32, pub vel: f32 }

/// A sample that sounds.
#[derive(Clone, Copy)]
struct Shot { on: bool, was: bool, note: i32, vel: f32, wait: usize, left: i64, freed: bool, live: bool, x: f64, env: f32, lp: [f32; 2], f: Svf }
impl Shot {
    /// `run` for `n` samples that nobody hears.
    fn skip(&mut self, sound: &Sound, n: usize) {
        let late = n.min(self.wait);
        self.wait -= late;
        let n = (n - late) as i64;
        // Speed in the sample, its length, the fades, and what the note does at its end: 0 = it stops, 1 = the sample plays on, 2 = the sample begins again.
        let (rate, len, up, down, trig) = match sound {
            Sound::Drums(d) => (1.0, d.get(self.note as usize).map_or(0, |c| c.audio.len()) as f64, 1.0, 1.0 / 480.0, 1),
            Sound::Pads(p) => { let Some(Some(p)) = p.get((self.note - 36) as usize) else { self.on = false; return }; (p.rate, (p.to - p.from) * p.clip.frames() as f64, 1.0 / (p.attack.max(0.001) * FS), 1.0 / (p.release.max(0.004) * FS), p.trig) }
            Sound::Loops(l) => (if self.note == 59 { 1.0 } else { 0.0 }, l.get((self.note - 36) as usize).map_or(0, |c| c.frames()) as f64, 1.0 / 240.0, 1.0 / 960.0, 0),
            _ => { self.on = false; return }
        };
        // A pad that plays to its end stops only when the song stops.
        let on = trig == 1 && (!self.freed || matches!(sound, Sound::Pads(_)) && self.left >= 0);
        let hold = if on || !self.freed && self.live { n } else if self.freed { 0 } else { n.min((self.left - 1).max(0)) };
        if !on && !self.live { self.left = self.left.saturating_sub(n) }
        if hold < n { self.freed = true }
        self.env = (self.env + up * hold as f32).min(1.0) - down * (n - hold) as f32;
        self.x += rate * hold as f64;
        if trig == 2 && self.x >= len && len > 0.0 { self.x %= len }
        self.x += rate * (n - hold) as f64;
        if hold < n && self.env <= 0.0 || self.x >= len { self.on = false }
    }
}
const TONES: usize = 20;
const SHOTS: usize = 24;
/// The old sound plays on for 5 ms after a change.
const FADE: usize = 240;
/// `Voices::due` after an edit.
const EDITED: i64 = i64::MIN + 1;
/// Two notes below all keys are the wheels of a keyboard. Their `vel` is the place of the wheel + 2: -1..1 = two semitones down or up, 0..1 = vibrato of half a semitone.
const WHEELS: [i32; 2] = [-1, -2];
#[derive(Clone, Copy, Default)]
struct Wheels { /** The keyboard that plays now. */ hand: [f32; 2], /** The song. */ tape: [f32; 2], /** Where they are: they need some ms to follow. */ at: [f32; 2], sway: f32 }
impl Wheels {
    /// So many times faster is the sound of the next `n` samples.
    fn turn(&mut self, n: usize) -> f32 {
        for i in 0..2 { let off = (self.hand[i] + self.tape[i]).clamp(-1.0, 1.0) - self.at[i]; self.at[i] += if off.abs() < 1e-3 { off } else { off * (1.0 - (-(n as f32) / 240.0).exp()) } }
        if self.at == [0.0; 2] { self.sway = 0.0; return 1.0 }
        self.sway = (self.sway + 5.4 * n as f32 / FS).fract();
        ((self.at[0] * 2.0 + self.at[1] * 0.5 * sine(self.sway)) / 12.0).exp2()
    }
}
pub struct Voices { tones: Vec<Tone>, wheels: Wheels, bend: f32, /** The next place whose notes start. Another one is a jump: then the wheels of the song and the long notes come from the notes before it. */ due: i64, /** A note of the song began before its instrument was there. */ missed: bool, shots: [Shot; SHOTS], next: usize, last: Option<f32>, /** The place in the song after the last block. */ song: i64, /** What the old sound plays after a change, and how much of it is left. */ tail: [[f32; FADE]; 2], fade: usize }
impl Voices {
    pub fn new(keys: bool) -> Self { Self { tones: if keys { (0..TONES).map(|_| Tone::new()).collect() } else { vec![] }, wheels: Wheels::default(), bend: 1.0, due: i64::MIN, missed: false, shots: [Shot { on: false, was: false, note: 0, vel: 0.0, wait: 0, left: 0, freed: false, live: false, x: 0.0, env: 0.0, lp: [0.0; 2], f: Svf::default() }; SHOTS], next: 0, last: None, song: 0, tail: [[0.0; FADE]; 2], fade: 0 } }
    pub fn busy(&self) -> bool { self.fade > 0 || self.tones.iter().any(|t| t.on) || self.shots.iter().any(|s| s.on) }
    /// The newest sound of a pad: the part 0..1 of its cut that is over, and how much of it one second takes. An older sound of the same pad is always further on.
    pub fn place(&self, sound: &Sound, note: i32) -> Option<[f32; 2]> {
        let Sound::Pads(pads) = sound else { return None };
        let p = pads.get((note - 36) as usize)?.as_ref()?;
        let len = (p.to - p.from) * p.clip.frames() as f64;
        let x = self.shots.iter().filter(|s| s.on && s.wait == 0 && s.note == note).map(|s| s.x).reduce(f64::min)?;
        (len > 0.0).then(|| [(x / len).min(1.0) as f32, (p.rate * FS as f64 / len) as f32])
    }
    /// A free voice, else the oldest one.
    fn spare(&self) -> usize { self.tones.iter().position(|t| !t.on).unwrap_or_else(|| (0..self.tones.len()).max_by_key(|i| self.tones[*i].age + if self.tones[*i].freed { 1 << 28 } else { 0 }).unwrap_or(0)) }
    /// `left` = length in samples. `live` notes stay until `off`.
    pub fn on(&mut self, sound: &Sound, note: i32, vel: f32, wait: usize, left: i64, live: bool) {
        if let Some(i) = WHEELS.iter().position(|w| *w == note) { (if live { &mut self.wheels.hand } else { &mut self.wheels.tape })[i] = vel - 2.0; return }
        match sound {
            // Until its notes are there, the instrument is silent.
            Sound::Real { inst, patch, machine } => if let Some(notes) = inst.notes() {
                let key = if *machine { MACHINE.get(note as usize).copied().unwrap_or(note) } else { note };
                let zone = notes.zone(key, vel);
                if HATS.contains(&key) { for t in self.tones.iter_mut().filter(|t| t.on && t.real.whole && HATS.contains(&t.real.key)) { t.real.cut = true; t.free() } }
                let i = self.spare();
                if let Some(t) = self.tones.get_mut(i) { t.start(patch, note, vel, wait, left, live, None); t.reel(zone, key, notes) }
            } else if !live { self.missed = true }
            Sound::Keys(p) => {
                let playing = self.tones.iter().position(|t| t.on && !t.freed);
                if p.mono { if let Some(i) = playing { let from = self.tones[i].from; self.tones[i].start(p, note, vel, wait, left, live, Some(from)); return } }
                let i = self.spare();
                if let Some(t) = self.tones.get_mut(i) { t.start(p, note, vel, wait, left, live, None) }
                self.last = Some(note as f32);
            }
            Sound::None => {}
            _ => {
                let g = sound.group(note);
                // One sample per group can be heard; a pad also stops its own last hit. `left` below 0 also stops a One-Shot pad, which plays on after its note.
                for s in self.shots.iter_mut().filter(|s| s.on && (s.note == note && !matches!(sound, Sound::Drums(_)) || g > 0 && sound.group(s.note) == g)) { s.freed = true; s.live = false; s.left = -1; s.env = s.env.min(0.6) }
                self.next = (self.next + 1) % SHOTS;
                let i = self.shots.iter().position(|s| !s.on).unwrap_or(self.next);
                self.shots[i] = Shot { on: true, was: false, note, vel, wait, left, freed: false, live, x: 0.0, env: 0.0, lp: [0.0; 2], f: Svf::default() };
            }
        }
    }
    pub fn off(&mut self, note: i32) {
        if let Some(i) = WHEELS.iter().position(|w| *w == note) { self.wheels.hand[i] = 0.0 }
        for t in self.tones.iter_mut().filter(|t| t.on && t.live && t.note == note) { t.free(); t.live = false }
        for s in self.shots.iter_mut().filter(|s| s.on && s.live && s.note == note) { s.freed = true; s.live = false }
    }
    /// Other notes, and the song goes on: the wheels can have another place now. A note that sounds goes on as it began.
    pub fn edited(&mut self) { if self.due != i64::MIN { self.due = EDITED } }
    /// The song plays `n` samples from the place `p` on, and the notes before it are these. `wait` samples go by first. `live`: a person hears it. A file begins with its first note.
    pub fn follow(&mut self, sound: &Sound, before: &[Hit], p: i64, n: i64, wait: usize, live: bool) {
        let (jump, edit) = (self.due != p, self.due == EDITED);
        self.due = p + n;
        if jump { self.chase(before) }
        if live && (jump && !edit || self.missed && matches!(sound.keys(), Some((_, Some(_))))) { self.hold(sound, before, p, wait) }
    }
    /// The notes that began before the place `p` and have not ended there go on, as if the song had played from its start. Drums and One-Shot pads do not: they are hits.
    fn hold(&mut self, sound: &Sound, before: &[Hit], p: i64, wait: usize) {
        self.missed = false;
        // An instrument with one voice plays only its last note.
        let first = if matches!(sound, Sound::Keys(k) if k.mono) { before.iter().rposition(|h| h.note >= 0).unwrap_or(0) } else { 0 };
        for (i, h) in before.iter().enumerate().skip(first).filter(|(_, h)| h.note >= 0 && h.at >= 0 && h.at + h.len > p) {
            let (gone, left) = ((p - h.at) as usize, h.at + h.len - p);
            if let Some((patch, notes)) = sound.keys() {
                // In a cycle, a note can be longer than the cycle.
                if let Some(t) = self.tones.iter_mut().find(|t| t.on && !t.live && !t.freed && t.note == h.note) { t.left = left; continue }
                match sound { Sound::Real { machine: true, .. } => return, Sound::Real { .. } => match notes { Some(b) if b.zones[b.zone(h.note, h.vel)].release == 0.0 => continue, Some(_) => {} None => { self.missed = true; return } }, _ => {} }
                self.on(sound, h.note, h.vel, 0, h.len, false);
                if let Some(t) = self.tones.iter_mut().find(|t| t.on && !t.live && t.age == 0 && t.note == h.note) { t.skip(patch, notes, gone); (t.wait, t.come) = (wait, FADE) }
                continue;
            }
            match sound { Sound::Loops(_) => {} Sound::Pads(l) if l.get((h.note - 36) as usize).is_some_and(|q| q.as_ref().is_some_and(|q| q.trig != 1)) => {} _ => continue }
            let g = sound.group(h.note);
            if before[i + 1..].iter().any(|k| k.note == h.note || g > 0 && sound.group(k.note) == g) { continue }
            if let Some(s) = self.shots.iter_mut().find(|s| s.on && !s.live && !s.freed && s.note == h.note) { s.left = left; continue }
            self.on(sound, h.note, h.vel, 0, h.len, false);
            // It comes up with the attack of the pad.
            if let Some(s) = self.shots.iter_mut().find(|s| s.on && !s.live && !s.freed && s.note == h.note) { s.skip(sound, gone); (s.wait, s.env) = (wait, 0.0) }
        }
    }
    /// The places of the wheels after these notes of the song.
    fn chase(&mut self, before: &[Hit]) { for (w, x) in WHEELS.iter().zip(&mut self.wheels.tape) { *x = before.iter().rev().find(|h| h.note == *w).map_or(0.0, |h| h.vel - 2.0) } }
    /// All notes fade out (stop, jump).
    pub fn quiet(&mut self) { self.due = i64::MIN; self.wheels.tape = [0.0; 2]; for t in self.tones.iter_mut().filter(|t| t.on && !t.live) { t.free(); t.real.cut = t.real.whole } for s in self.shots.iter_mut().filter(|s| s.on && !s.live) { s.freed = true; s.left = -1 } }
    /// The song has another tempo: the notes that sound now end where they end in the new time.
    pub fn pace(&mut self, k: f64) {
        let left = self.tones.iter_mut().filter(|t| t.on && !t.live && !t.freed).map(|t| &mut t.left).chain(self.shots.iter_mut().filter(|s| s.on && !s.live && !s.freed).map(|s| &mut s.left));
        for x in left { *x = (*x as f64 * k).round() as i64 }
    }
    /// The track gets another sound. The notes go on in it, but a note of another body ends: a string cannot go on with the numbers of a piano.
    /// The old sound plays on for 5 ms and goes down while the new one comes up. So nothing jumps, and a sample that did not change stays as it is.
    pub fn change(&mut self, old: &Sound, new: &Sound) {
        if !self.busy() { return }
        // What would sound now: the voices from before the last change (it can be shorter ago than 5 ms), and the others.
        let mut next = [[[0.0f32; FADE]; 2]; 2];
        if let Some((p, notes)) = old.keys() {
            let ends = match (old, new) { (Sound::Real { inst: a, .. }, Sound::Real { inst: b, .. }) => !Arc::ptr_eq(a, b), _ => new.keys().is_some_and(|b| b.0.body != p.body) };
            for t in self.tones.iter_mut().filter(|t| t.on) {
                let [l, r] = &mut next[t.was as usize];
                t.ahead(p, notes, l, r);
                if ends { t.on = false }
            }
        }
        let shots = self.shots;
        for (was, [l, r]) in next.iter_mut().enumerate() {
            for (k, (l, r)) in l.chunks_mut(CHUNK).zip(r.chunks_mut(CHUNK)).enumerate() { self.samples(old, self.song + (k * CHUNK) as i64, Some(was == 1), l, r) }
        }
        self.shots = shots;
        let [fresh, was] = next;
        for i in 0..FADE {
            let w = soft(self.fade as f32 / FADE as f32);
            for c in 0..2 { self.tail[c][i] = fresh[c][i] + was[c][i] * (1.0 - w) + if self.fade > 0 { self.tail[c][FADE - self.fade] * w } else { 0.0 } }
            self.fade = self.fade.saturating_sub(1);
        }
        self.fade = FADE;
        for t in &mut self.tones { t.was = true }
        for s in &mut self.shots { s.was = true }
    }
    /// The voices of a new strip: the notes of the old one end.
    pub fn after(&mut self, old: &Voices) { (self.tail, self.fade, self.song, self.wheels) = (old.tail, old.fade, old.song, old.wheels) }
    /// `n` samples are left out. After them, all voices are where they would be.
    pub fn skip(&mut self, sound: &Sound, n: usize) {
        // After this, the whole song comes up from silence.
        (self.fade, self.song) = (0, self.song + n as i64);
        self.wheels.turn(n);
        if let Some((p, notes)) = sound.keys() { for t in self.tones.iter_mut().filter(|t| t.on) { t.skip(p, notes, n) } }
        for s in self.shots.iter_mut().filter(|s| s.on) { s.skip(sound, n) }
    }
    /// `song` = sample position for the loops.
    pub fn run(&mut self, sound: &Sound, song: i64, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        self.song = song + n as i64;
        self.bend = self.wheels.turn(n);
        for t in &mut self.tones { t.bend = self.bend }
        if self.fade == 0 { self.sing(sound, song, None, l, r); return }
        let (mut a, mut b) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        self.sing(sound, song, Some(true), &mut a[..n], &mut b[..n]);
        // A note that starts now has its full attack.
        self.sing(sound, song, Some(false), l, r);
        for i in 0..n {
            let w = soft(self.fade as f32 / FADE as f32);
            l[i] += a[i] * (1.0 - w); r[i] += b[i] * (1.0 - w);
            if self.fade > 0 { let at = FADE - self.fade; l[i] += self.tail[0][at] * w; r[i] += self.tail[1][at] * w; self.fade -= 1 }
        }
    }
    /// `was`: only the voices from before the last change, or only the others.
    fn sing(&mut self, sound: &Sound, song: i64, was: Option<bool>, l: &mut [f32], r: &mut [f32]) {
        if let Some((p, notes)) = sound.keys() { for t in self.tones.iter_mut().filter(|t| t.on && was.is_none_or(|w| w == t.was)) {
            if t.come == 0 { t.run(p, notes, l, r); continue }
            let (n, from, mut a, mut b) = (l.len(), t.wait.min(l.len()), [0.0f32; CHUNK], [0.0f32; CHUNK]);
            t.run(p, notes, &mut a[..n], &mut b[..n]);
            for i in from..n { let w = 1.0 - soft(t.come as f32 / FADE as f32); l[i] += a[i] * w; r[i] += b[i] * w; t.come = t.come.saturating_sub(1) }
        } }
        self.samples(sound, song, was, l, r)
    }
    fn samples(&mut self, sound: &Sound, song: i64, was: Option<bool>, l: &mut [f32], r: &mut [f32]) {
        let (n, bend) = (l.len(), self.bend as f64);
        for s in self.shots.iter_mut().filter(|s| s.on && was.is_none_or(|w| w == s.was)) {
            match sound {
                Sound::Drums(d) => {
                    let Some(c) = d.get(s.note as usize) else { s.on = false; continue };
                    let pan: f32 = [0.0, 0.15, 0.0, -0.1, 0.05, -0.35, 0.25, 0.3, 0.25, -0.3, -0.2, -0.4][s.note as usize % DRUMS];
                    let g = s.vel * 1.3 * (0.4 + 0.6 * s.vel);
                    for i in 0..n {
                        if s.wait > 0 { s.wait -= 1; continue }
                        if s.freed { s.env -= 1.0 / 480.0; if s.env <= 0.0 { s.on = false; break } } else { s.env = 1.0 }
                        if s.x as usize >= c.audio.len() { s.on = false; break }
                        let y = c.audio[s.x as usize] * g * s.env; s.x += 1.0;
                        l[i] += y * (1.0 - pan.max(0.0)); r[i] += y * (1.0 + pan.min(0.0));
                    }
                }
                Sound::Pads(pads) => {
                    let Some(Some(p)) = pads.get((s.note - 36) as usize) else { s.on = false; continue };
                    let size = p.clip.frames() as f64;
                    let (a, len) = (p.from * size, (p.to - p.from) * size);
                    let up = 1.0 / (p.attack.max(0.001) * FS);
                    let down = 1.0 / (p.release.max(0.004) * FS);
                    let g = s.vel * 1.2 * p.gain;
                    for i in 0..n {
                        if s.wait > 0 { s.wait -= 1; continue }
                        if p.trig != 1 && !s.live { s.left -= 1; if s.left <= 0 { s.freed = true } }
                        if s.freed && p.trig != 1 || s.freed && s.left < 0 { s.env -= down; if s.env <= 0.0 { s.on = false; break } } else if s.env < 1.0 { s.env = (s.env + up).min(1.0) }
                        // After a change, the place can be many rounds behind the end of the new cut.
                        if s.x >= len { if p.trig == 2 && !s.freed && len > 0.0 { s.x %= len } else { s.on = false; break } }
                        let y = p.clip.between(if p.back { a + len - 1.0 - s.x } else { a + s.x });
                        // Short fades at the ends of the cut.
                        let e = ((len - s.x) / 96.0).min(1.0) as f32 * s.env * g;
                        s.x += p.rate * bend;
                        for c in 0..2 { s.lp[c] = match p.tone { Tint::Off => y[c], Tint::Old(k) => s.lp[c] + (y[c] - s.lp[c]) * k, Tint::Low(k) => s.f.run(c, y[c], k)[0], Tint::High(k) => s.f.run(c, y[c], k)[2] } }
                        l[i] += s.lp[0] * e * p.pan[0]; r[i] += s.lp[1] * e * p.pan[1];
                    }
                }
                Sound::Loops(list) => {
                    let Some(c) = list.get((s.note - 36) as usize) else { s.on = false; continue };
                    let size = c.frames() as i64;
                    let once = s.note == 59;
                    for i in 0..n {
                        if s.wait > 0 { s.wait -= 1; continue }
                        if !s.live && !s.freed { s.left -= 1; if s.left <= 0 { s.freed = true } }
                        if s.freed { s.env -= 1.0 / 960.0; if s.env <= 0.0 { s.on = false; break } } else { s.env = (s.env + 1.0 / 240.0).min(1.0) }
                        let at = if once { s.x += 1.0; s.x as i64 } else { (song + i as i64).rem_euclid(size) };
                        if once && at >= size { s.on = false; break }
                        let y = c.at(at);
                        l[i] += y[0] * s.env; r[i] += y[1] * s.env;
                    }
                }
                _ => s.on = false,
            }
        }
    }
}
/// Plays notes into a new stereo sound, for loops and pads.
pub fn play(sound: &Sound, hits: &[Hit], frames: usize) -> Vec<f32> {
    let mut v = Voices::new(sound.toned());
    let mut out = Vec::with_capacity(frames * 2);
    let mut at = 0usize;
    while at < frames {
        let n = CHUNK.min(frames - at);
        let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        for h in hits.iter().filter(|h| h.at >= at as i64 && h.at < (at + n) as i64) { v.on(sound, h.note, h.vel, (h.at - at as i64) as usize, h.len, false) }
        v.run(sound, at as i64, &mut l[..n], &mut r[..n]);
        for i in 0..n { out.push(l[i]); out.push(r[i]) }
        at += n;
    }
    out
}
