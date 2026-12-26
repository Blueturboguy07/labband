//! The song as the audio thread sees it: a finished plan (what sounds when) and one strip of effects for each track.
//! Live sound and export use this same code, so they match.
use crate::bits::*;
use crate::clip::Flow;
use crate::fx::{numbers, Fx, Svf, Vals, VALS};
use crate::pitch::{Pitch, Tune, WARMUP};
use crate::synth::{Clip, Hit, Sound, Voices};
use dsp::simple_limiter::SimpleLimiter;
use std::sync::Arc;

pub struct Piece { pub clip: Arc<Clip>, pub at: i64, pub len: i64, pub from: i64, pub gain: f32, pub rise: i64, pub fall: i64, pub back: bool, /** The tools stretch while the sound plays. */ pub flow: Option<Box<Flow>> }
pub struct Track {
    pub id: u64, pub shape: u64, /** The same for tracks that differ only in their effects. */ pub base: u64, pub sound: Arc<Sound>, pub pieces: Vec<Piece>, pub hits: Vec<Hit>,
    pub tune: Option<Tune>, pub fx: Vec<(Vals, bool)>, pub blend: f32,
    /// Fader place 0..1 and pan 0..1; `volume` and `pan` can move along points.
    pub vol: f32, pub pan: f32, pub silent: bool, pub volume: Vec<(i64, f32)>, pub pans: Vec<(i64, f32)>,
    /// None = the audio thread keeps the strip that it has.
    pub strip: Option<Box<Strip>>,
}
pub struct Plan { pub tracks: Vec<Track>, pub master: Track, pub beat: f64, pub beats: i64, pub click: bool, pub click_gain: f32, pub cycle: Option<(i64, i64)>, pub end: i64, /** A new speed of a tool: the place in the song times this. */ pub scale: f64 }

pub fn fader(t: f32) -> f32 { if t <= 0.0005 { 0.0 } else { 1.995_262_3 * t * t } }
fn along(points: &[(i64, f32)], pos: i64, else_: f32) -> f32 {
    if points.is_empty() { return else_ }
    let i = points.partition_point(|p| p.0 <= pos);
    if i == 0 { return points[0].1 }
    if i == points.len() { return points[i - 1].1 }
    let (a, b) = (points[i - 1], points[i]);
    a.1 + (b.1 - a.1) * ((pos - a.0) as f32 / (b.0 - a.0).max(1) as f32)
}

/// One effect. Every change is soft: a number glides, a choice changes while only the dry sound is heard.
pub struct Slot { fx: Box<dyn Fx>, want: bool, /** How much of the effect is heard and how much sound goes into it. */ on: f32, feed: f32, /** Samples since the effect hears nothing. */ rest: u32, now: Vals, goal: Vals, step: Vals, left: usize, numbers: usize, eq: bool }
impl Slot {
    const STEP: usize = 4;
    const STEPS: usize = 512;
    pub fn new(name: &str, mut fx: Box<dyn Fx>, v: &Vals, on: bool) -> Self {
        fx.set(v);
        let x = if on { 1.0 } else { 0.0 };
        Self { fx, want: on, on: x, feed: x, rest: if on { 0 } else { u32::MAX }, now: *v, goal: *v, step: [0.0; VALS], left: 0, numbers: numbers(name), eq: name == "Visual EQ" }
    }
    fn follow(&mut self, v: &Vals, on: bool) {
        self.want = on;
        if self.goal == *v { return }
        self.goal = *v;
        if self.rest > QUIET { self.jump(); return }
        for i in 0..VALS { self.step[i] = (self.goal[i] - self.now[i]) / Self::STEPS as f32 }
        self.left = Self::STEPS;
    }
    fn jump(&mut self) { self.now = self.goal; self.left = 0; self.fx.set(&self.now) }
    fn work(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.left == 0 { return self.fx.run(l, r) }
        let other = (0..VALS).any(|i| self.now[i] != self.goal[i] && (i >= self.numbers || self.eq && i % 4 == 3 && i < 12));
        if other { if self.on == 0.0 { self.jump() } return self.fx.run(l, r) }
        for (l, r) in l.chunks_mut(Self::STEP).zip(r.chunks_mut(Self::STEP)) {
            if self.left == 1 { self.jump() } else if self.left > 0 { self.left -= 1; for i in 0..VALS { self.now[i] += self.step[i] } self.fx.set(&self.now) }
            self.fx.run(l, r);
        }
    }
    pub fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        let other = self.left > 0 && (0..VALS).any(|i| self.now[i] != self.goal[i] && (i >= self.numbers || self.eq && i % 4 == 3 && i < 12));
        let want = if self.want && !other { 1.0 } else { 0.0 };
        if want == 1.0 && self.on == 1.0 && self.feed == 1.0 { return self.work(l, r) }
        if !self.want && self.on == 0.0 { if self.rest > QUIET { return } if self.feed == 0.0 { self.rest += n as u32 } } else { self.rest = 0 }
        let (mut a, mut b) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let feed = if self.want || self.on > 0.0 { 1.0 } else { 0.0 };
        for i in 0..n { let w = soft(toward(&mut self.feed, feed, RAMP * 4.0)); a[i] = l[i] * w; b[i] = r[i] * w }
        self.work(&mut a[..n], &mut b[..n]);
        for i in 0..n { let w = soft(toward(&mut self.on, want, RAMP)); l[i] += (a[i] - l[i]) * w; r[i] += (b[i] - r[i]) * w }
    }
}
/// Nothing went in for 10 s: also the last echo is over.
const QUIET: u32 = 480_000;

/// Live effects of the looper.
pub struct Live { pub filter: Option<(f32, f32)>, pub gater: Option<(f32, f32)>, pub repeat: Option<usize>, f: Svf, mix: f32, at: (f32, f32), clock: f32, gate: f32, buf: Vec<[f32; 2]>, n: usize, len: usize, /** The tape that slows down: length, samples so far, place, part of the output. */ tape: Vec<[f32; 2]>, slow: Option<usize>, fed: usize, x: f32, halt: f32 }
impl Live {
    pub fn new() -> Self { Self { filter: None, gater: None, repeat: None, f: Svf::default(), mix: 0.0, at: (1.0, 0.0), clock: 0.0, gate: 1.0, buf: vec![[0.0; 2]; 96_000], n: 0, len: 0, tape: vec![[0.0; 2]; 72_000], slow: None, fed: 0, x: 0.0, halt: 0.0 } }
    pub fn again(&mut self, len: Option<usize>) { self.repeat = len.map(|l| l.clamp(480, self.buf.len())); self.n = 0; self.len = self.repeat.unwrap_or(0) }
    /// The sound slows down to silence in `len` samples, like a tape that stops. `None` = it goes on.
    pub fn stop(&mut self, len: Option<usize>) { self.slow = len.map(|l| l.clamp(12_000, self.tape.len())); if len.is_some() { self.fed = 0; self.x = 0.0 } }
    /// `n` samples are left out: the beat of the gater and of the repeat goes on.
    fn skip(&mut self, n: usize, beat: f64) {
        if self.repeat.is_some() { for k in self.n..self.len.min(self.n + n) { self.buf[k] = [0.0; 2] } self.n += n }
        if let Some((_, rate)) = self.gater { self.clock = (self.clock + Self::pace(rate, beat) * n as f32).fract() }
    }
    /// Steps of the gater for one sample.
    #[inline]
    fn pace(rate: f32, beat: f64) -> f32 { [1.0, 2.0, 4.0, 8.0, 16.0][(rate * 4.99) as usize % 5] / beat as f32 }
    fn run(&mut self, l: &mut [f32], r: &mut [f32], beat: f64) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            if self.repeat.is_some() {
                let k = self.n % self.len;
                if self.n < self.len { self.buf[k] = [*a, *b] } else { let e = (k.min(self.len - k) as f32 / 48.0).min(1.0); *a = self.buf[k][0] * e; *b = self.buf[k][1] * e }
                self.n += 1;
            }
            if let Some(to) = self.filter { self.at.0 += (to.0 - self.at.0) * 0.002; self.at.1 += (to.1 - self.at.1) * 0.002 }
            toward(&mut self.mix, if self.filter.is_some() { 1.0 } else { 0.0 }, RAMP);
            if self.mix > 0.0 {
                let (hz, q) = (60.0 * 270f32.powf(self.at.0), 0.7 + self.at.1 * 7.0);
                let knobs = Svf::knobs(hz, q);
                let (x, y) = (self.f.run(0, *a, knobs)[0], self.f.run(1, *b, knobs)[0]);
                *a += (x - *a) * self.mix; *b += (y - *b) * self.mix;
            }
            let want = if let Some((depth, rate)) = self.gater { self.clock = (self.clock + Self::pace(rate, beat)).fract(); if self.clock < 0.5 { 1.0 } else { 1.0 - depth } } else { 1.0 };
            self.gate += (want - self.gate) * 0.02;
            *a *= self.gate; *b *= self.gate;
            toward(&mut self.halt, if self.slow.is_some() { 1.0 } else { 0.0 }, RAMP);
            if self.halt > 0.0 {
                let mut y = [0.0f32; 2];
                if let Some(len) = self.slow { if self.fed < len {
                    self.tape[self.fed] = [*a, *b];
                    let i = self.x as usize; let f = self.x - i as f32; let (p, q) = (self.tape[i.min(self.fed)], self.tape[(i + 1).min(self.fed)]);
                    self.fed += 1;
                    let rate = 1.0 - self.fed as f32 / len as f32;
                    self.x += rate;
                    y = [0, 1].map(|c| (p[c] + (q[c] - p[c]) * f) * (rate * 6.0).min(1.0));
                } }
                *a += (y[0] - *a) * self.halt; *b += (y[1] - *b) * self.halt;
            }
        }
    }
}

/// What the clips do around one place: the loudest sample in the 20 ms before it and in the 5 ms after it, the largest steps there,
/// and whether the sound still goes on 5 ms later.
#[derive(Clone, Copy, Default)]
struct Near { before: f32, after: f32, calm: f32, step: f32, lasts: bool }
impl Near {
    /// A new sound can begin here. A wrong "yes" costs almost nothing, a wrong "no" makes a hit soft or plays one that does not belong here.
    fn hit(&self) -> bool { self.after > self.before * 1.25 + 0.002 || self.step > self.calm * 1.5 + 0.002 && self.after > self.before * 0.25 }
}
/// Hides the step of a jump. A hit stays as it is, and the rest of the old level goes away under it in 1 ms.
/// An even sound comes up in 2.5 ms, out of the level and the direction that the old sound had.
#[derive(Clone, Copy)]
struct Seam { last: [f32; 2], next: [f32; 2], /** The loudest sample of the last 20 ms. */ top: f32, hit: bool, hold: [f32; 2], lean: [f32; 2], w: f32, age: f32 }
impl Default for Seam { fn default() -> Self { Self { last: [0.0; 2], next: [0.0; 2], top: 0.0, hit: false, hold: [0.0; 2], lean: [0.0; 2], w: 0.0, age: 0.0 } } }
impl Seam {
    /// How far the new sound is from the place where the old one was going.
    fn far(&self, l: &[f32], r: &[f32]) -> f32 { (self.next[0] - l[0]).abs().max((self.next[1] - r[0]).abs()) }
    fn jump(&mut self, new: Near, l: &[f32], r: &[f32]) {
        (self.hit, self.w, self.age) = (new.hit(), 1.0, 0.0);
        // The new sound has steps of this size itself, or it goes on where the old one ends.
        if self.far(l, r) <= new.step * if self.hit { 1.5 } else { 0.5 } { self.w = 0.0 }
        (self.hold, self.lean) = if self.hit { ([self.next[0] - l[0], self.next[1] - r[0]], [0.0; 2]) } else { (self.next, [self.next[0] - self.last[0], self.next[1] - self.last[1]].map(|x| x.clamp(-self.top / 32.0, self.top / 32.0))) };
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.w > 0.0 {
            let (pace, keep) = if self.hit { (RAMP * 10.0, 0.0) } else { (RAMP * 4.0, 1.0) };
            for (a, b) in l.iter_mut().zip(r.iter_mut()) {
                let (w, turn) = (soft(self.w), self.age * soft((1.0 - self.age / 32.0).max(0.0)));
                *a = *a * (1.0 - w * keep) + self.hold[0] * w + self.lean[0] * turn;
                *b = *b * (1.0 - w * keep) + self.hold[1] * w + self.lean[1] * turn;
                self.age += 1.0;
                toward(&mut self.w, 0.0, pace);
            }
        }
        // In a bright sound, two samples say little about the next one. So nothing goes past the level that the sound had.
        self.top = l.iter().chain(r.iter()).fold(self.top * (1.0 - l.len() as f32 / 960.0).max(0.0), |a, x| a.max(x.abs()));
        for (c, x) in [&*l, &*r].into_iter().enumerate() {
            let n = x.len();
            let was = if n > 1 { x[n - 2] } else { self.last[c] };
            (self.last[c], self.next[c]) = (x[n - 1], (2.0 * x[n - 1] - was).clamp(-self.top, self.top));
        }
    }
}
/// The cycle goes round for all that starts before its end. Gives the real place of `p` in a song that runs from `pos` on, and the samples up to the next jump.
fn turn(pos: i64, p: i64, cycle: Option<(i64, i64)>) -> (i64, i64) {
    match cycle { Some((a, b)) if pos < b => { let p = if p >= b { a + (p - b) % (b - a).max(1) } else { p }; (p, b - p) } _ => (p, i64::MAX) }
}

pub struct Strip { pub voices: Voices, pub pitch: Option<Box<Pitch>>, pub slots: Vec<Slot>, pub live: Option<Box<Live>>, tune: Option<Tune>, g: [f32; 2], blend: f32, idle: u32, fresh: bool,
    /** Sound that goes into the effects: 0 while the track is silent. */ feed: f32,
    /** Where the clips go on, and where they went on before a jump. */ next: Option<i64>, ghost: Option<i64>, out: f32,
    /** The jumps of the clips, and those of the tuner. */ seam: Seam, tuned: Seam,
    /** The tuner heard the clips before the start. So its own sound jumps in the next block. */ skips: bool,
    /** Samples in the tuner that nobody may hear, because the count-in still runs or stopped. */ deaf: i64,
    haste: u32, /** The effects from before a change ring out. */ old: Option<Box<Strip>>, leave: u32, enter: f32 }
/// The old effects ring out in 1 s.
const LEAVE: u32 = 48_000;
/// Position of the song for one block.
#[derive(Clone, Copy)]
pub struct Now { pub pos: i64, pub play: bool, pub cycle: Option<(i64, i64)>, pub free: i64,
    /** Samples that are left of a count-in. */ pub lead: i64,
    /** A person hears this. In a file, the first sound starts as it is. */ pub live: bool }
impl Now {
    /// One block of a file.
    pub fn file(pos: i64) -> Self { Self { pos, play: true, cycle: None, free: 0, lead: 0, live: false } }
}
impl Strip {
    pub fn new(keys: bool, pitch: Option<Tune>, slots: Vec<Slot>, live: bool) -> Self {
        Self { voices: Voices::new(keys), pitch: pitch.map(|t| Box::new(Pitch::new(&t))), slots, live: live.then(|| Box::new(Live::new())), tune: pitch, g: [0.0; 2], blend: 1.0, idle: u32::MAX, fresh: true, feed: 1.0, next: None, ghost: None, out: 0.0, seam: Seam::default(), tuned: Seam::default(), skips: false, deaf: 0, haste: 0, old: None, leave: 0, enter: 1.0 }
    }
    /// The time of the song has a new scale (a stretched sound with a new speed): this is no jump.
    pub fn moved(&mut self, by: i64) { if let Some(p) = &mut self.next { *p += by } }
    pub fn delay(&self) -> i64 { self.pitch.as_ref().map_or(0, |p| p.delay()) }
    /// Takes over the settings of the plan.
    pub fn follow(&mut self, t: &Track) {
        if let (Some(p), Some(set)) = (&mut self.pitch, &t.tune) { if self.tune != t.tune { p.set(set); self.tune = t.tune } }
        for (s, (v, on)) in self.slots.iter_mut().zip(&t.fx) { s.follow(v, *on) }
    }
    /// Other effects on the same track: the instrument and the tuner go on, the old effects ring out. Gives back what is not needed any more.
    pub fn replace(&mut self, mut old: Box<Strip>) -> Option<Box<Strip>> {
        std::mem::swap(&mut self.voices, &mut old.voices); std::mem::swap(&mut self.pitch, &mut old.pitch); std::mem::swap(&mut self.live, &mut old.live);
        (self.tune, self.g, self.blend, self.idle, self.fresh, self.feed) = (old.tune, old.g, old.blend, old.idle, old.fresh, old.feed);
        (self.next, self.ghost, self.out, self.seam, self.tuned, self.skips, self.deaf) = (old.next, old.ghost, old.out, old.seam, old.tuned, old.skips, old.deaf);
        if old.fresh || old.idle > QUIET { return Some(old) }
        // Quick changes: four chains can ring at the same time.
        let gone = old.oldest(2);
        old.leave = LEAVE; self.enter = 0.0; self.old = Some(old);
        gone
    }
    /// Another tuner or instrument on the same track: the first sound comes out of the level that the old one had.
    pub fn after(&mut self, old: &Strip) {
        if old.fresh || old.idle > QUIET { return }
        let last = Seam { w: 0.0, ..if old.pitch.is_some() { old.tuned } else { old.seam } };
        if self.pitch.is_some() { self.tuned = last } else { self.seam = last }
        (self.g, self.feed, self.fresh) = (old.g, old.feed, false);
    }
    /// Nobody hears the next sounds: the tuner gets ready with the clips from `at` on.
    fn begin(&mut self, at: i64) { (self.next, self.ghost, self.seam, self.skips, self.idle) = (Some(at), None, Seam::default(), true, 0) }
    fn tune(&mut self, l: &mut [f32], r: &mut [f32]) {
        let (n, mut x) = (l.len(), [0.0f32; CHUNK]);
        for i in 0..n { x[i] = (l[i] + r[i]) * 0.5 }
        if let Some(p) = &mut self.pitch { p.run(&x[..n], l, r) }
    }
    fn oldest(&mut self, deep: u32) -> Option<Box<Strip>> { if deep == 0 { self.old.take() } else { self.old.as_mut().and_then(|o| o.oldest(deep - 1)) } }
    /// The effects of before, when they are silent.
    pub fn over(&mut self) -> Option<Box<Strip>> { if self.old.as_ref().is_some_and(|o| o.leave == 0) { self.old.take() } else { None } }
    fn effects(&mut self, l: &mut [f32], r: &mut [f32], blend: f32) {
        let n = l.len();
        let (mut ol, mut or) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let old = self.old.as_mut().filter(|o| o.leave > 0);
        let ringing = old.is_some();
        if let Some(o) = old {
            for i in 0..n { let w = soft(toward(&mut self.enter, 1.0, RAMP)); ol[i] = l[i] * (1.0 - w); or[i] = r[i] * (1.0 - w); l[i] *= w; r[i] *= w }
            let blend = o.blend;
            o.effects(&mut ol[..n], &mut or[..n], blend);
            for i in 0..n { let w = soft(o.leave as f32 / LEAVE as f32); ol[i] *= w; or[i] *= w; o.leave = o.leave.saturating_sub(1) }
        }
        if !self.slots.is_empty() {
            let (mut dl, mut dr) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
            dl[..n].copy_from_slice(l); dr[..n].copy_from_slice(r);
            for slot in &mut self.slots { slot.run(l, r) }
            for i in 0..n { let w = toward(&mut self.blend, blend, RAMP); l[i] = l[i] * w + dl[i] * (1.0 - w); r[i] = r[i] * w + dr[i] * (1.0 - w) }
        }
        if ringing { for i in 0..n { l[i] += ol[i]; r[i] += or[i] } }
    }
}
impl Track {
    fn pieces(&mut self, p: i64, l: &mut [f32], r: &mut [f32]) {
        let n = l.len() as i64;
        for q in &mut self.pieces {
            if q.at >= p + n || q.at + q.len <= p { continue }
            let (a, b) = ((q.at - p).max(0), (q.at + q.len - p).min(n));
            for i in a..b {
                let x = p + i - q.at;
                let mut g = q.gain;
                if x < q.rise { g *= x as f32 / q.rise as f32 }
                if q.len - x <= q.fall { g *= (q.len - x) as f32 / q.fall as f32 }
                let y = if let Some(f) = &mut q.flow { f.at(&q.clip, q.from + x) } else { q.clip.at(if q.back { q.from + q.len - 1 - x } else { q.from + x }) };
                l[i as usize] += y[0] * g; r[i as usize] += y[1] * g;
            }
        }
    }
    /// The clips from place `p` on, round the cycle, for a song that starts at `pos`.
    fn along(&mut self, s: &mut Strip, pos: i64, mut p: i64, cycle: Option<(i64, i64)>, live: bool, l: &mut [f32], r: &mut [f32]) {
        let mut i = 0;
        while i < l.len() {
            let (at, left) = turn(pos, p, cycle);
            let m = (l.len() - i).min(left.min(l.len() as i64) as usize);
            self.play(s, Some(at), live, &mut l[i..i + m], &mut r[i..i + m]);
            i += m; p = at + m as i64;
        }
    }
    /// Nothing moves on here: a clip that the tools stretch is read as it is in its file.
    fn near(&self, p: i64) -> Near {
        let mut x = [[0.0f32; 2]; 1200];
        for q in &self.pieces {
            for i in (q.at - p).max(-960)..(q.at + q.len - p).min(240) {
                let k = p + i - q.at;
                let mut g = q.gain;
                if k < q.rise { g *= k as f32 / q.rise as f32 }
                if q.len - k <= q.fall { g *= (q.len - k) as f32 / q.fall as f32 }
                let at = if let Some(f) = &q.flow { ((q.from + k) as f64 * f.speed()) as i64 } else if q.back { q.from + q.len - 1 - k } else { q.from + k };
                let y = q.clip.at(at);
                let x = &mut x[(i + 960) as usize];
                *x = [x[0] + y[0] * g, x[1] + y[1] * g];
            }
        }
        let top = |x: &[[f32; 2]]| x.iter().fold(0.0f32, |a, y| a.max(y[0].abs()).max(y[1].abs()));
        let step = |x: &[[f32; 2]]| x.windows(2).fold(0.0f32, |a, w| a.max((w[1][0] - w[0][0]).abs()).max((w[1][1] - w[0][1]).abs()));
        let before = top(&x[..960]);
        Near { before, after: top(&x[960..]), calm: step(&x[..960]), step: step(&x[959..]), lasts: top(&x[1080..]) > before * 0.1 }
    }
    /// The clips from `here` on. After a jump (start, stop, seek, cycle) nothing may click, but a hit that begins at the new place keeps its attack,
    /// and the old place may not play a hit that comes there next. So the old sound fades into the new one only when both go on evenly.
    fn play(&mut self, s: &mut Strip, here: Option<i64>, live: bool, l: &mut [f32], r: &mut [f32]) {
        if let Some(p) = here { self.pieces(p, l, r) }
        if s.next != here && (live || !s.fresh) {
            let (new, old) = (here.map_or(Near::default(), |p| self.near(p)), s.next.map(|p| self.near(p)));
            if live && new.hit() { s.haste = 48 }
            let even = old.is_some_and(|o| o.lasts && !o.hit()) && !new.hit() && s.ghost.is_none() && s.seam.w == 0.0;
            // A loop that ends where it begins needs no fade.
            if even && s.seam.far(l, r) > new.step * 0.5 { (s.ghost, s.out) = (s.next, 1.0) } else { s.ghost = None; s.seam.jump(new, l, r) }
        }
        s.next = here.map(|p| p + l.len() as i64);
        if let Some(p) = s.ghost {
            let n = l.len();
            let (mut a, mut b) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
            self.pieces(p, &mut a[..n], &mut b[..n]);
            for i in 0..n { let w = soft(toward(&mut s.out, 0.0, RAMP * 4.0)); l[i] = l[i] * (1.0 - w) + a[i] * w; r[i] = r[i] * (1.0 - w) + b[i] * w }
            s.ghost = (s.out > 0.0).then_some(p + n as i64);
        }
        s.seam.run(l, r);
    }
    /// The detector hears the sound before the start, so that the first word is in tune.
    pub fn warm(&mut self, pos: i64, cycle: Option<(i64, i64)>) {
        let Some(mut strip) = self.strip.take() else { return };
        let s = &mut *strip;
        if self.silent && s.deaf <= 0 { self.strip = Some(strip); return }
        let end = pos + s.delay();
        // After a stop in a count-in, the tuner still holds sound that nobody may hear.
        if s.pitch.is_some() && (s.deaf > 0 || self.sounds(pos, end, cycle)) {
            let mut at = end - WARMUP;
            s.begin(turn(pos, at, cycle).0);
            while at < end {
                let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
                self.along(s, pos, at, cycle, true, &mut l, &mut r);
                s.tune(&mut l, &mut r);
                at += CHUNK as i64;
            }
        }
        self.strip = Some(strip);
    }
    /// A clip sounds in the last part before `end`.
    fn sounds(&self, pos: i64, end: i64, cycle: Option<(i64, i64)>) -> bool {
        let (last, _) = turn(pos, end, cycle);
        self.pieces.iter().any(|q| q.at < end && q.at + q.len > end - WARMUP || last < end && q.at < last && q.at + q.len > last - WARMUP)
    }
    /// The notes of `m` samples from the place `p` on start, `i` samples into this block.
    fn start(&self, v: &mut Voices, i: usize, p: i64, m: usize) {
        let first = self.hits.partition_point(|h| h.at < p);
        for h in self.hits[first..].iter().take_while(|h| h.at < p + m as i64) { v.on(&self.sound, h.note, h.vel, i + (h.at - p) as usize, h.len, false) }
    }
    /// `render` for a block that is left out: its notes start, and all notes go on. This makes no sound, so it costs almost nothing.
    pub fn skip(&mut self, now: Now, mute: bool, beat: f64, n: usize) {
        let Some(mut s) = self.strip.take() else { return };
        let (mut i, mut p) = (0, now.pos + s.delay());
        while now.play && !mute && i < n {
            let (at, left) = turn(now.pos, p, now.cycle);
            let m = left.min((n - i) as i64) as usize;
            self.start(&mut s.voices, i, at, m);
            i += m; p = at + m as i64;
        }
        s.voices.skip(&self.sound, n);
        if let Some(live) = &mut s.live { live.skip(n, beat) }
        self.strip = Some(s);
    }
    /// Adds this track to the mix. `mic` goes through the strip like a clip. `mute` = this track records, so its old sound is off.
    pub fn render(&mut self, now: Now, mute: bool, mic: Option<&[f32]>, beat: f64, out_l: &mut [f32], out_r: &mut [f32]) {
        let n = out_l.len();
        let Some(mut strip) = self.strip.take() else { return };
        let s = &mut *strip;
        let g = if self.silent { 0.0 } else { 1.0 };
        let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let (l, r) = (&mut l[..n], &mut r[..n]);
        let late = s.delay();
        // The end of a count-in: the tuner hears the sound before the start, block by block, and nobody hears the tuner.
        let from = now.pos + now.lead;
        let ahead = now.lead > 0 && now.lead < WARMUP + n as i64 && !mute && mic.is_none() && g > 0.0 && s.pitch.is_some() && !s.voices.busy() && self.sounds(from, from + late, now.cycle);
        if ahead {
            if !s.skips { s.begin(turn(from, now.pos + late, now.cycle).0); s.tuned.jump(Near::default(), l, r) }
            self.along(s, from, now.pos + late, now.cycle, now.live, l, r);
            // The tuner lays pieces of sound over each other, so the last one ends after the delay.
            s.deaf = WARMUP;
        } else if now.play && !mute {
            let (mut i, mut p) = (0usize, now.pos + late);
            while i < n {
                let mut m = n - i;
                let (at, left) = turn(now.pos, p, now.cycle);
                (p, m) = (at, m.min(left.min(n as i64) as usize));
                let here = (g > 0.0 || s.feed > 0.0).then_some(p);
                self.play(s, here, now.live, &mut l[i..i + m], &mut r[i..i + m]);
                self.start(&mut s.voices, i, p, m);
                i += m; p += m as i64;
            }
        } else {
            if s.skips { if !now.play { s.deaf = WARMUP } (s.next, s.ghost, s.seam, s.skips) = (None, None, Seam::default(), false) }
            self.play(s, None, now.live, l, r);
        }
        if now.play { s.deaf = 0 }
        s.voices.run(&self.sound, if now.play { now.pos + late } else { now.free }, l, r);
        if let Some(mic) = mic { for i in 0..n { l[i] += mic[i]; r[i] += mic[i] } }
        if s.fresh { s.feed = g }
        // The effects of a silent track hear nothing, so they are clean when the track comes back.
        if s.feed != 1.0 || g != 1.0 { for i in 0..n { let w = soft(toward(&mut s.feed, g, RAMP)); l[i] *= w; r[i] *= w } }
        if l.iter().chain(r.iter()).all(|x| *x == 0.0) { s.idle = s.idle.saturating_add(n as u32) } else { s.idle = 0 }
        let (v, pn) = (fader(along(&self.volume, now.pos, self.vol)) * g, along(&self.pans, now.pos, self.pan));
        let want = [v * (2.0 - 2.0 * pn).min(1.0), v * (2.0 * pn).min(1.0)];
        if s.idle > QUIET { s.g = want; self.strip = Some(strip); return }
        if s.pitch.is_some() {
            if let Some(p) = &mut s.pitch { p.plain = s.deaf > 0 }
            s.tune(l, r);
            if s.deaf > 0 { s.deaf -= n as i64; l.fill(0.0); r.fill(0.0) }
            // The tuner is late by its delay, so what comes out now is the sound of `now.pos`.
            else if std::mem::take(&mut s.skips) { s.tuned.jump(self.near(now.pos), l, r) }
            s.tuned.run(l, r);
        }
        s.effects(l, r, self.blend);
        if let Some(live) = &mut s.live { live.run(l, r, beat) }
        if s.fresh { s.g = want; s.fresh = false; s.blend = self.blend }
        for i in 0..n {
            let k = if s.haste > 0 { s.haste -= 1; 0.1 } else { 0.004 };
            for c in 0..2 { s.g[c] += (want[c] - s.g[c]) * k; if (want[c] - s.g[c]).abs() < 1e-5 { s.g[c] = want[c] } }
            let (x, y) = (l[i] * s.g[0], r[i] * s.g[1]);
            if x.is_finite() && y.is_finite() { out_l[i] += x; out_r[i] += y }
        }
        self.strip = Some(strip);
    }
}

pub struct Master { limiter: SimpleLimiter, click: (f32, f32, f32) }
impl Master {
    pub fn new() -> Self { Self { limiter: SimpleLimiter::new(FS), click: (0.0, 0.0, 0.0) } }
    /// Metronome. `from` = where the beats are counted from.
    pub fn clicks(&mut self, plan: &Plan, pos: i64, from: i64, l: &mut [f32], r: &mut [f32]) {
        for i in 0..l.len() {
            let x = (pos + i as i64 - from) as f64;
            let k = (x / plan.beat).round();
            if (k * plan.beat).round() == x { self.click = (0.0, if (k as i64).rem_euclid(plan.beats.max(1)) == 0 { 1760.0 } else { 1320.0 }, 1.0) }
            if self.click.2 > 0.0005 {
                self.click.0 += self.click.1 / FS; self.click.2 *= 0.9975;
                let y = (sine(self.click.0) + 0.4 * sine(self.click.0 * 2.5)) * self.click.2 * plan.click_gain * 0.6;
                l[i] += y; r[i] += y;
            }
        }
    }
    pub fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        self.limiter.replace(l, r, 0, n);
        for s in l.iter_mut().chain(r.iter_mut()) { *s = if s.is_finite() { s.clamp(-1.0, 1.0) } else { 0.0 } }
    }
}
impl Plan {
    pub fn empty() -> Self { Self { tracks: vec![], master: Track::bus(), beat: 24_000.0, beats: 4, click: false, click_gain: 0.5, scale: 1.0, cycle: None, end: 0 } }
    /// Track mix and the master effects, without the click.
    pub fn mix(&mut self, now: Now, l: &mut [f32], r: &mut [f32]) { for t in &mut self.tracks { t.render(now, false, None, self.beat, l, r) } self.bus(now, l, r) }
    pub fn bus(&mut self, now: Now, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        let mut mix = [[0.0f32; CHUNK]; 2];
        self.master.through(now, l, r, &mut mix, n);
        l.copy_from_slice(&mix[0][..n]); r.copy_from_slice(&mix[1][..n]);
    }
}
impl Track {
    pub fn bus() -> Self { Self { id: 1, shape: 0, base: 0, sound: Arc::new(Sound::None), pieces: vec![], hits: vec![], tune: None, fx: vec![], blend: 1.0, vol: 0.707_945_8, pan: 0.5, silent: false, volume: vec![], pans: vec![], strip: Some(Box::new(Strip::new(false, None, vec![], false))) } }
    fn through(&mut self, _: Now, l: &[f32], r: &[f32], out: &mut [[f32; CHUNK]; 2], n: usize) {
        let Some(s) = &mut self.strip else { out[0][..n].copy_from_slice(l); out[1][..n].copy_from_slice(r); return };
        let [a, b] = out;
        a[..n].copy_from_slice(l); b[..n].copy_from_slice(r);
        s.idle = 0;
        s.effects(&mut a[..n], &mut b[..n], 1.0);
        let v = fader(self.vol);
        if s.fresh { s.g = [v; 2]; s.fresh = false }
        for i in 0..n { s.g[0] += (v - s.g[0]) * 0.004; a[i] *= s.g[0]; b[i] *= s.g[0] }
    }
}
