//! Feedback Killer: finds the tones that howl and cuts out each one alone.
//! A howl is one thin tone that stays exactly where it is. A voice or an instrument has partials at 1/2, 2/3, 3/2 or 2 times its tone, and a voice moves.
use crate::{bits::*, fx::{Fx, Vals}, lab::{Lab, HALF, N}};

/// It hears each second sample: a look sees the last 85 ms and splits tones that are 12 Hz apart. The next look comes after 21 ms.
const RATE: f32 = FS / 2.0;
const BIN: f32 = RATE / N as f32;
const STEP: usize = N / 4;
/// Looks without the tone until its cut opens again: 3 s. Between two words of a singer the loudspeaker must not start again.
const HOLD: u32 = 140;
/// Softer tones are no loud feedback.
const LOUD: f32 = -46.0;

/// A tone that may be a howl. Each look with it counts 2, a look without it takes 1 away. `pure`: no other partial within 40 dB, sure after 5 looks.
/// `firm`: another sound can be there, but the tone stands still within a cent; sure after 8 looks.
#[derive(Clone, Copy, Default)]
struct Seen { hz: f32, level: f32, /** The look before. */ last: f32, /** Looks one after the other in which it got softer. */ falls: u32, pure: i32, firm: i32, now: bool }
#[derive(Clone, Copy, Default)]
struct Cut { hz: f32, b: [Bq; 2], on: bool, away: u32, wet: f32 }
impl Cut { fn aim(&mut self, hz: f32) { self.hz = hz; for b in &mut self.b { b.set(Shape::Notch, hz, 12.0, 0.0) } } }
pub struct Howl { lab: Lab, low: [Bq; 2], odd: bool, ring: [f32; N], at: usize, re: Vec<f32>, im: Vec<f32>, level: Vec<f32>, seen: [Seen; 8], cuts: [Cut; 6], /** How much of the tone goes away in each of the two filters. */ deep: f32 }

impl Howl {
    pub fn new() -> Self { Self { lab: Lab::new(), low: [Bq::new(Shape::Low, 9000.0, 0.54, 0.0), Bq::new(Shape::Low, 9000.0, 1.31, 0.0)], odd: false, ring: [0.0; N], at: 0, re: vec![0.0; N], im: vec![0.0; N], level: vec![-200.0; HALF + 1], seen: Default::default(), cuts: Default::default(), deep: 0.0 } }
    /// The top at this place of the picture, when it is louder than `from`: its frequency.
    fn top(&self, k: usize, from: f32) -> Option<f32> {
        let (a, b, c) = (self.level[k - 1], self.level[k], self.level[k + 1]);
        (b >= from && a <= b && c < b).then(|| (k as f32 + 0.5 * (a - c) / (a - 2.0 * b + c)) * BIN)
    }
    /// A thin tone at this place of the picture: its frequency.
    fn tone(&self, k: usize) -> Option<f32> {
        let hz = self.top(k, LOUD)?;
        // A partial of a voice may stand close to it on one side.
        let beside = [k - 4, k + 4, k - 6, k + 6].map(|j| self.level[k] - self.level[j]);
        (beside.iter().all(|d| *d >= 10.0) && beside.iter().filter(|d| **d < 20.0).count() < 2).then_some(hz)
    }
    /// `r` times this tone: the place in the picture. A howl that is cut already does not count: its own overtone must go too.
    fn place(&self, hz: f32, r: f32) -> Option<usize> {
        let j = (hz * r / BIN).round() as usize;
        ((7..HALF - 7).contains(&j) && !self.cuts.iter().any(|c| c.on && (c.hz - hz * r).abs() < 4.0 * BIN)).then_some(j)
    }
    /// Another partial stands exactly where a voice or an instrument with this tone has one. A synthesizer stands as still as a howl.
    /// It can be 45 dB softer ("oo", a flute). The picture tells a place within 1.4 Hz, and the partials of a string are a little too high.
    fn family(&self, k: usize, hz: f32) -> bool {
        [1.0 / 3.0, 0.5, 2.0 / 3.0, 0.75, 0.8, 5.0 / 6.0, 6.0 / 7.0, 0.875, 1.25, 4.0 / 3.0, 1.5, 2.0].iter().any(|r| self.place(hz, *r).is_some_and(|j| (j - 1..=j + 1).filter_map(|i| self.top(i, self.level[k] - 45.0)).any(|x| (x - hz * r).abs() < (hz * 0.004).max(1.4))))
    }
    /// Nearly nothing else sounds at these places.
    fn alone(&self, k: usize, hz: f32) -> bool {
        [1.0 / 3.0, 0.5, 2.0 / 3.0, 4.0 / 3.0, 1.5, 2.0, 3.0].iter().all(|r| self.place(hz, *r).is_none_or(|j| self.level[j - 1..=j + 1].iter().all(|x| *x < self.level[k] - 40.0)))
    }
    fn look(&mut self) {
        for i in 0..N { let w = self.lab.fade[i]; self.re[i] = self.ring[(self.at + i) % N] * w * w; self.im[i] = 0.0 }
        self.lab.fft(&mut self.re, &mut self.im);
        for k in 0..=HALF { self.level[k] = 10.0 * ((self.re[k] * self.re[k] + self.im[k] * self.im[k]) / (HALF * HALF / 4) as f32).max(1e-20).log10() }
        for s in &mut self.seen { s.now = false }
        for c in &mut self.cuts { c.away += 1 }
        for k in 10..HALF * 3 / 4 {
            let Some(hz) = self.tone(k) else { continue };
            if let Some(c) = self.cuts.iter_mut().find(|c| c.on && (c.hz - hz).abs() < hz * 0.01) { c.away = 0; c.aim(c.hz + (hz - c.hz) * 0.3); continue }
            if self.family(k, hz) { continue }
            let (alone, level) = (self.alone(k, hz), self.level[k]);
            let place = self.seen.iter().position(|s| s.pure + s.firm > 0 && !s.now && (s.hz - hz).abs() < hz * 0.0025).or_else(|| self.seen.iter().position(|s| s.pure + s.firm <= 0));
            let Some(s) = place.map(|i| &mut self.seen[i]) else { continue };
            if s.pure + s.firm <= 0 { *s = Seen { hz, level, last: level, ..Seen::default() } }
            s.now = true;
            // A string or a bell dies away, a howl does not. A howl that shakes gets softer for one or two looks.
            s.falls = if level < s.last - 0.004 { s.falls + 1 } else { 0 };
            s.last = level;
            let (stays, off) = (level > s.level - 0.3 && s.falls < 3, (s.hz - hz).abs() / hz);
            s.pure += if !alone || !stays || off >= 0.0009 { -1 } else if s.falls > 0 { 0 } else { 2 };
            s.firm = if off >= 0.0006 { 2 } else if stays { s.firm + 2 } else { s.firm - 1 };
            s.hz += (hz - s.hz) * 0.5;
            s.level = level.max(s.level + (level - s.level) * 0.2);
        }
        for s in &mut self.seen {
            if !s.now { s.pure -= 1; s.firm -= 1 }
            // A tone that is still there keeps its place, so its level of before is known.
            (s.pure, s.firm) = (s.pure.max(0), s.firm.max(s.now as i32));
            if s.pure < 10 && s.firm < 16 { continue }
            let Some(c) = self.cuts.iter_mut().find(|c| !c.on && c.wet == 0.0) else { continue };
            *c = Cut { on: true, ..Cut::default() };
            c.aim(s.hz);
            *s = Seen::default();
        }
        for c in &mut self.cuts { if c.away > HOLD { c.on = false } }
    }
}
impl Fx for Howl {
    fn set(&mut self, v: &Vals) { self.deep = 1.0 - db(-3.0 * v[0]) }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let x = (*a + *b) * 0.5;
            let x = self.low[0].run(0, x);
            let x = self.low[1].run(0, x);
            self.odd = !self.odd;
            if self.odd {
                self.ring[self.at] = x;
                self.at = (self.at + 1) % N;
                if self.at % STEP == 0 { self.look() }
            }
            for c in &mut self.cuts {
                if !c.on && c.wet == 0.0 { continue }
                let w = toward(&mut c.wet, if c.on { 1.0 } else { 0.0 }, RAMP) * self.deep;
                for f in &mut c.b { *a += (f.run(0, *a) - *a) * w; *b += (f.run(1, *b) - *b) * w }
            }
        }
    }
}
