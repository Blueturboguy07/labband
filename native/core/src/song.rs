//! The song as the audio thread sees it: a finished plan (what sounds when) and one strip of effects for each track.
//! Live sound and export use this same code, so they match.
use crate::bits::*;
use crate::clip::Flow;
use crate::fx::{Fx, Svf, Vals};
use crate::pitch::{Pitch, Tune, WARMUP};
use crate::synth::{Clip, Hit, Sound, Voices};
use dsp::simple_limiter::SimpleLimiter;
use std::sync::Arc;

pub struct Piece { pub clip: Arc<Clip>, pub at: i64, pub len: i64, pub from: i64, pub gain: f32, pub rise: i64, pub fall: i64, pub back: bool, /** The tools stretch while the sound plays. */ pub flow: Option<Box<Flow>> }
pub struct Track {
    pub id: u64, pub shape: u64, pub sound: Arc<Sound>, pub pieces: Vec<Piece>, pub hits: Vec<Hit>,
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

pub struct Slot { pub fx: Box<dyn Fx>, pub on: f32, last: Vals }
impl Slot { pub fn new(mut fx: Box<dyn Fx>, v: &Vals, on: bool) -> Self { fx.set(v); Self { fx, on: if on { 1.0 } else { 0.0 }, last: *v } } }

/// Live effects of the looper.
pub struct Live { pub filter: Option<(f32, f32)>, pub gater: Option<(f32, f32)>, pub repeat: Option<usize>, f: Svf, mix: f32, at: (f32, f32), clock: f32, gate: f32, buf: Vec<[f32; 2]>, n: usize, len: usize, /** The tape that slows down: length, samples so far, place, part of the output. */ tape: Vec<[f32; 2]>, slow: Option<usize>, fed: usize, x: f32, halt: f32 }
impl Live {
    pub fn new() -> Self { Self { filter: None, gater: None, repeat: None, f: Svf::default(), mix: 0.0, at: (1.0, 0.0), clock: 0.0, gate: 1.0, buf: vec![[0.0; 2]; 96_000], n: 0, len: 0, tape: vec![[0.0; 2]; 72_000], slow: None, fed: 0, x: 0.0, halt: 0.0 } }
    pub fn again(&mut self, len: Option<usize>) { self.repeat = len.map(|l| l.clamp(480, self.buf.len())); self.n = 0; self.len = self.repeat.unwrap_or(0) }
    /// The sound slows down to silence in `len` samples, like a tape that stops. `None` = it goes on.
    pub fn stop(&mut self, len: Option<usize>) { self.slow = len.map(|l| l.clamp(12_000, self.tape.len())); if len.is_some() { self.fed = 0; self.x = 0.0 } }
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
                let (x, y) = (self.f.run(0, *a, hz, q)[0], self.f.run(1, *b, hz, q)[0]);
                *a += (x - *a) * self.mix; *b += (y - *b) * self.mix;
            }
            let want = if let Some((depth, rate)) = self.gater { self.clock = (self.clock + [1.0, 2.0, 4.0, 8.0, 16.0][(rate * 4.99) as usize % 5] / beat as f32).fract(); if self.clock < 0.5 { 1.0 } else { 1.0 - depth } } else { 1.0 };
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

pub struct Strip { pub voices: Voices, pub pitch: Option<Box<Pitch>>, pub slots: Vec<Slot>, pub live: Option<Box<Live>>, tune: Option<Tune>, g: [f32; 2], blend: f32, idle: u32, fresh: bool }
/// Position of the song for one block.
#[derive(Clone, Copy)]
pub struct Now { pub pos: i64, pub play: bool, pub cycle: Option<(i64, i64)>, pub free: i64 }
impl Strip {
    pub fn new(keys: bool, pitch: Option<Tune>, slots: Vec<Slot>, live: bool) -> Self {
        Self { voices: Voices::new(keys), pitch: pitch.map(|t| Box::new(Pitch::new(&t))), slots, live: live.then(|| Box::new(Live::new())), tune: pitch, g: [0.0; 2], blend: 1.0, idle: 0, fresh: true }
    }
    pub fn delay(&self) -> i64 { self.pitch.as_ref().map_or(0, |p| p.delay()) }
    /// Takes over the settings of the plan.
    pub fn follow(&mut self, t: &Track) {
        if let (Some(p), Some(set)) = (&mut self.pitch, &t.tune) { if self.tune != t.tune { p.set(set); self.tune = t.tune } }
        for (s, (v, _)) in self.slots.iter_mut().zip(&t.fx) { if s.last != *v { s.fx.set(v); s.last = *v } }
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
    /// The detector hears the sound before the start, so that the first word is in tune.
    pub fn warm(&mut self, pos: i64) {
        let Some(mut strip) = self.strip.take() else { return };
        if let Some(p) = &mut strip.pitch {
            let end = pos + p.delay();
            if self.pieces.iter().any(|q| q.at < end && q.at + q.len > end - WARMUP) {
                let mut at = end - WARMUP;
                while at < end {
                    let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
                    self.pieces(at, &mut l, &mut r);
                    for i in 0..CHUNK { l[i] = (l[i] + r[i]) * 0.5 }
                    let (mut a, mut b) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
                    p.run(&l, &mut a, &mut b);
                    at += CHUNK as i64;
                }
            }
        }
        self.strip = Some(strip);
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
        if now.play && !mute {
            let (mut i, mut p) = (0usize, now.pos + late);
            while i < n {
                let mut m = n - i;
                if let Some((a, b)) = now.cycle { if now.pos < b { if p >= b { p = a + (p - b) % (b - a).max(1) } m = m.min((b - p) as usize) } }
                self.pieces(p, &mut l[i..i + m], &mut r[i..i + m]);
                let first = self.hits.partition_point(|h| h.at < p);
                for h in self.hits[first..].iter().take_while(|h| h.at < p + m as i64) { s.voices.on(&self.sound, h.note, h.vel, i + (h.at - p) as usize, h.len, false) }
                i += m; p += m as i64;
            }
        }
        s.voices.run(&self.sound, if now.play { now.pos + late } else { now.free }, l, r);
        if let Some(mic) = mic { for i in 0..n { l[i] += mic[i]; r[i] += mic[i] } }
        if l.iter().chain(r.iter()).all(|x| *x == 0.0) { s.idle = s.idle.saturating_add(n as u32) } else { s.idle = 0 }
        // Nothing to hear for 10 s: also the last echo is over.
        if s.idle > 480_000 || g == 0.0 && s.g == [0.0; 2] { self.strip = Some(strip); return }
        if let Some(p) = &mut s.pitch {
            let mut x = [0.0f32; CHUNK];
            for i in 0..n { x[i] = (l[i] + r[i]) * 0.5 }
            p.run(&x[..n], l, r);
        }
        if !s.slots.is_empty() {
            let (mut dl, mut dr) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
            dl[..n].copy_from_slice(l); dr[..n].copy_from_slice(r);
            for (slot, (_, on)) in s.slots.iter_mut().zip(&self.fx) {
                let want = if *on { 1.0 } else { 0.0 };
                if want == 0.0 && slot.on == 0.0 { continue }
                if want == slot.on { slot.fx.run(l, r); continue }
                let (mut a, mut b) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
                a[..n].copy_from_slice(l); b[..n].copy_from_slice(r);
                slot.fx.run(l, r);
                for i in 0..n { let w = toward(&mut slot.on, want, RAMP); l[i] = l[i] * w + a[i] * (1.0 - w); r[i] = r[i] * w + b[i] * (1.0 - w) }
            }
            for i in 0..n { let w = toward(&mut s.blend, self.blend, RAMP); l[i] = l[i] * w + dl[i] * (1.0 - w); r[i] = r[i] * w + dr[i] * (1.0 - w) }
        }
        if let Some(live) = &mut s.live { live.run(l, r, beat) }
        let (v, p) = (fader(along(&self.volume, now.pos, self.vol)) * g, along(&self.pans, now.pos, self.pan));
        let want = [v * (2.0 - 2.0 * p).min(1.0), v * (2.0 * p).min(1.0)];
        if s.fresh { s.g = want; s.fresh = false; s.blend = self.blend }
        for i in 0..n {
            for c in 0..2 { s.g[c] += (want[c] - s.g[c]) * 0.004; if (want[c] - s.g[c]).abs() < 1e-5 { s.g[c] = want[c] } }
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
    pub fn bus() -> Self { Self { id: 1, shape: 0, sound: Arc::new(Sound::None), pieces: vec![], hits: vec![], tune: None, fx: vec![], blend: 1.0, vol: 0.707_945_8, pan: 0.5, silent: false, volume: vec![], pans: vec![], strip: Some(Box::new(Strip::new(false, None, vec![], false))) } }
    fn through(&mut self, _: Now, l: &[f32], r: &[f32], out: &mut [[f32; CHUNK]; 2], n: usize) {
        let Some(s) = &mut self.strip else { out[0][..n].copy_from_slice(l); out[1][..n].copy_from_slice(r); return };
        let [a, b] = out;
        a[..n].copy_from_slice(l); b[..n].copy_from_slice(r);
        for (slot, (_, on)) in s.slots.iter_mut().zip(&self.fx) { if *on { slot.fx.run(&mut a[..n], &mut b[..n]) } }
        let v = fader(self.vol);
        if s.fresh { s.g = [v; 2]; s.fresh = false }
        for i in 0..n { s.g[0] += (v - s.g[0]) * 0.004; a[i] *= s.g[0]; b[i] *= s.g[0] }
    }
}
