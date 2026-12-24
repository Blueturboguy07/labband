//! The mix. Live playback and export use this same code, so they match.
use dsp::{autotune::Autotune, psola::{Psola, LATENCY_FRAMES}, simple_limiter::SimpleLimiter};
use std::sync::Arc;

pub const CHUNK: usize = 128;
pub const TUNER_DELAY: i64 = LATENCY_FRAMES as i64;
const WARMUP: i64 = 8192;
const RAMP: f32 = 1.0 / 480.0; // 10 ms

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Tune { pub on: bool, pub key: i32, pub scale: i32, pub amount: f32, pub retune: f32, pub smooth: f32, pub shift: f32 }
impl Default for Tune {
    fn default() -> Self { Self { on: true, key: 0, scale: 0, amount: 1.0, retune: 0.8, smooth: 0.1, shift: 0.0 } }
}

/// Linear gains. Mute is gain 0.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Mix { pub beat: f32, pub voice: f32 }

pub struct Take { pub audio: Vec<f32>, pub start: i64 }
impl Take {
    fn at(&self, pos: i64) -> f32 {
        let i = pos - self.start;
        if i >= 0 && (i as usize) < self.audio.len() { self.audio[i as usize] } else { 0.0 }
    }
    pub fn end(&self) -> i64 { self.start + self.audio.len() as i64 }
}

/// It updates on its own 64-sample grid, so the result does not depend on the phone's buffer size.
pub struct Tuner { core: Autotune, shifter: Psola, phase: usize }
const GRID: usize = 64;
impl Tuner {
    pub fn boxed(tune: &Tune) -> Box<Self> {
        // SAFETY: both types hold only numbers, bools and arrays of them. Zero is valid. `prepare` sets the rest.
        let mut t: Box<Self> = unsafe { Box::<Self>::new_zeroed().assume_init() };
        t.core.prepare(crate::SR as f32);
        t.shifter.prepare(crate::SR as f32);
        t.set(tune);
        t
    }
    pub fn set(&mut self, t: &Tune) {
        self.core.set_key(t.key);
        self.core.set_scale(t.scale);
        self.core.set_amount(t.amount);
        self.core.set_retune(t.retune);
        self.core.set_smooth(t.smooth);
        self.core.set_shift(t.shift);
    }
    pub fn run(&mut self, input: &[f32], output: &mut [f32]) {
        let n = input.len();
        let mut spare = [0.0f32; CHUNK];
        let mut from = 0;
        while from < n {
            let to = n.min(from + GRID - self.phase);
            self.core.feed(input, input, from, to);
            self.shifter.process(input, input, output, &mut spare[..n], from, to);
            self.phase += to - from;
            if self.phase == GRID {
                self.phase = 0;
                self.shifter.set_period(self.core.current_period_samples());
                self.shifter.set_ratio_semitones(self.core.current_semitones());
            }
            from = to;
        }
    }
    /// (sung note, target note, voiced). Notes are MIDI numbers.
    pub fn reading(&self) -> (f32, f32, bool) {
        (self.core.detected_midi(), self.core.target_note(), self.core.is_voiced())
    }
}

/// A tuner that has already heard the part of the take before `pos`. The control thread builds it,
/// so the audio thread does not pay for the warm-up.
pub fn warm_tuner(tune: &Tune, take: Option<&Take>, pos: i64) -> Box<Tuner> {
    let mut tuner = Tuner::boxed(tune);
    if let Some(take) = take {
        let (mut input, mut output) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let end = pos + TUNER_DELAY;
        let mut at = end - WARMUP;
        while at < end {
            for (i, s) in input.iter_mut().enumerate() { *s = take.at(at + i as i64); }
            tuner.run(&input, &mut output);
            at += CHUNK as i64;
        }
    }
    tuner
}

pub fn toward(value: &mut f32, target: f32) -> f32 {
    if *value < target { *value = (*value + RAMP).min(target) } else if *value > target { *value = (*value - RAMP).max(target) }
    *value
}

pub struct Renderer {
    pub beat: Option<Arc<Vec<f32>>>, // interleaved stereo
    pub take: Option<Arc<Take>>,
    pub tuner: Box<Tuner>,
    pub tune: Tune,
    pub mix: Mix,
    pub take_muted: bool,
    beat_gain: f32,
    voice_gain: f32,
    wet: f32,
}

impl Renderer {
    pub fn new(beat: Option<Arc<Vec<f32>>>, take: Option<Arc<Take>>, tune: Tune, mix: Mix, pos: i64) -> Self {
        let tuner = warm_tuner(&tune, take.as_deref(), pos);
        Self { beat, take, tuner, tune, mix, take_muted: false,
               beat_gain: mix.beat, voice_gain: mix.voice, wet: if tune.on { 1.0 } else { 0.0 } }
    }
    pub fn end(&self) -> i64 {
        let beat = self.beat.as_ref().map_or(0, |b| b.len() as i64 / 2);
        beat.max(if self.take_muted { 0 } else { self.take.as_ref().map_or(0, |t| t.end()) })
    }
    /// Adds the beat and the take at `pos`. `left.len()` is CHUNK or less.
    pub fn render(&mut self, pos: i64, left: &mut [f32], right: &mut [f32]) {
        let n = left.len();
        let mut ahead = [0.0f32; CHUNK];
        let mut tuned = [0.0f32; CHUNK];
        let take = if self.take_muted { None } else { self.take.as_deref() };
        if let Some(take) = take {
            for (i, s) in ahead[..n].iter_mut().enumerate() { *s = take.at(pos + TUNER_DELAY + i as i64); }
            self.tuner.run(&ahead[..n], &mut tuned[..n]);
        }
        for i in 0..n {
            let at = pos + i as i64;
            let bg = toward(&mut self.beat_gain, self.mix.beat);
            let vg = toward(&mut self.voice_gain, self.mix.voice);
            let wet = toward(&mut self.wet, if self.tune.on { 1.0 } else { 0.0 });
            if let Some(beat) = self.beat.as_deref() {
                if at >= 0 && (at as usize) < beat.len() / 2 {
                    left[i] += beat[at as usize * 2] * bg;
                    right[i] += beat[at as usize * 2 + 1] * bg;
                }
            }
            if let Some(take) = take {
                let voice = (take.at(at) * (1.0 - wet) + tuned[i] * wet) * vg;
                left[i] += voice;
                right[i] += voice;
            }
        }
    }
}

pub struct Master { limiter: SimpleLimiter }
impl Master {
    pub fn new() -> Self { Self { limiter: SimpleLimiter::new(crate::SR as f32) } }
    pub fn clear(&mut self) { self.limiter.clear() }
    pub fn run(&mut self, left: &mut [f32], right: &mut [f32]) {
        let n = left.len();
        self.limiter.replace(left, right, 0, n);
        for s in left.iter_mut().chain(right.iter_mut()) { *s = if s.is_finite() { s.clamp(-1.0, 1.0) } else { 0.0 }; }
    }
}
