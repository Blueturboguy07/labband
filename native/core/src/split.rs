//! Takes a song apart: voice, drums, bass and instruments. It runs on the phone and needs no trained model.
//! Since the trained nets are in the app (unet.rs, apart.rs), this engine makes the small parts inside of their stems. It makes all parts when the nets cannot work.
//! It listens for what repeats (the band), what holds a tone, what hits, what stands in the middle, and follows the melody of the singer.
//! All stems together are the song again, sample by sample.
use crate::lab::{scale, Lab, BIN, HALF, HOP, N};
use crate::synth::Clip;
use std::sync::Arc;

const BINS: usize = HALF + 1;
/// Windows of one step (16 s) and what it hears before and after them.
const STEP: usize = 1536;
const NEAR: usize = 96;

/// The smallest parts that the masks know. A stem is a group of them.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(usize)]
pub enum Part { Lead, Back, Kick, Snare, Toms, Cymbals, Hits, Bass, Guitar, Piano, Strings, Rest }
use Part::*;
const PARTS: usize = 12;
/// The parts of each named stem. Whatever no stem takes goes to the last one.
pub fn stems(names: &[&str]) -> Vec<Vec<Part>> {
    let has = |n: &str| names.contains(&n);
    let mut out: Vec<Vec<Part>> = names.iter().map(|n| match *n {
        "Vocals" => vec![Lead, Back], "Lead Vocals" => vec![Lead], "Backing Vocals" => vec![Back],
        "Drums" => vec![Kick, Snare, Toms, Cymbals, Hits], "Kick" => vec![Kick], "Snare" => vec![Snare], "Toms" => vec![Toms], "Cymbals" => vec![Cymbals], "Other Drums" => vec![Hits],
        "Bass" => vec![Bass],
        "Guitar" => if has("Piano") { vec![Guitar] } else { vec![Guitar, Piano] },
        "Piano" => if has("Guitar") { vec![Piano] } else { vec![Piano, Guitar] },
        "Strings" => vec![Strings],
        _ => vec![Rest],
    }).collect();
    let taken: Vec<Part> = out.iter().flatten().copied().collect();
    if let Some(last) = out.last_mut() { for p in [Lead, Back, Kick, Snare, Toms, Cymbals, Hits, Bass, Guitar, Piano, Strings, Rest] { if !taken.contains(&p) { last.push(p) } } }
    out
}

/// The middle one of nine rows, for every bin.
fn middle(rows: [&[f32]; 9], out: &mut [f32]) {
    const SWAPS: [(usize, usize); 19] = [(1, 2), (4, 5), (7, 8), (0, 1), (3, 4), (6, 7), (1, 2), (4, 5), (7, 8), (0, 3), (5, 8), (4, 7), (3, 6), (1, 4), (2, 5), (4, 7), (4, 2), (6, 4), (4, 2)];
    const W: usize = 16;
    let n = out.len();
    let mut at = 0;
    while at < n {
        let w = W.min(n - at);
        let mut v = [[0.0f32; W]; 9];
        for (v, r) in v.iter_mut().zip(&rows) { v[..w].copy_from_slice(&r[at..at + w]) }
        for (a, b) in SWAPS { for i in 0..W { let (x, y) = (v[a][i], v[b][i]); v[a][i] = x.min(y); v[b][i] = x.max(y) } }
        out[at..at + w].copy_from_slice(&v[4][..w]);
        at += w;
    }
}
fn hz(k: usize) -> f32 { k as f32 * BIN }
/// 1 far below the edge, 0 far above it.
fn below(f: f32, edge: f32, steep: i32) -> f32 { 1.0 / (1.0 + (f / edge).powi(steep)) }

/// Settings of the masks. Found with a search on test songs.
#[derive(Clone, Copy, Debug)]
pub struct Tune(pub [f32; 16]);
impl Default for Tune { fn default() -> Self { Self([0.48, 0.19, 0.66, 0.87, 0.3, 0.1, 0.73, 1.73, 0.47, 0.71, 1.82, 216.0, 310.0, 0.44, 1.0, 0.27]) } }
pub struct Splitter { pub tune: Tune, /** The sound has only instruments that play tones: no voice, no drums and no bass. */ pub played: bool, lab: Lab, c: Arc<Clip>, /** The part of the sound that it takes apart: first sample and length. */ from: i64, frames: usize, stems: Vec<Vec<Part>>, tails: Vec<Vec<f32>>, at: usize, count: usize, sent: usize, mono: bool, sung: Vec<f32> }
impl Splitter {
    pub fn new(c: Clip, stems: Vec<Vec<Part>>) -> Self { let n = c.frames(); Self::part_of(c.into(), 0, n, stems) }
    pub fn part_of(c: Arc<Clip>, from: i64, frames: usize, stems: Vec<Vec<Part>>) -> Self {
        let count = Lab::windows(frames);
        // A stereo file with the same sound on both sides says nothing about the middle.
        let (mut s, mut m) = (0.0f64, 1e-9f64);
        if c.stereo { for i in (0..frames).step_by(7) { let f = c.at(from + i as i64); s += ((f[0] - f[1]) as f64).powi(2); m += ((f[0] + f[1]) as f64).powi(2) } }
        let tails = vec![vec![]; stems.len()];
        Self { tune: Tune::default(), played: false, lab: Lab::new(), mono: s / m < 0.002, count, stems, tails, at: 0, sent: 0, c, from, frames,
            sung: (0..BINS).map(|k| (1.0 - below(hz(k), 130.0, 8)) * below(hz(k), 13_000.0, 6)).collect() }
    }
    fn sound(&self, i: i64) -> [f32; 2] { if (0..self.frames as i64).contains(&i) { self.c.at(self.from + i) } else { [0.0; 2] } }
    pub fn part(&self) -> f32 { self.at as f32 / self.count.max(1) as f32 }
    pub fn done(&self) -> bool { self.at >= self.count }
    /// Works on the next 16 s. Gives the new samples of every stem.
    pub fn step(&mut self) -> Vec<Vec<f32>> {
        let ch = if self.c.stereo { 2 } else { 1 };
        let (from, to) = (self.at, (self.at + STEP).min(self.count));
        let (a, z) = (from.saturating_sub(NEAR), (to + NEAR).min(self.count));
        let n = z - a;
        let (mut re, mut im) = (vec![0.0f32; n * N], vec![0.0f32; n * N]);
        let mut m = vec![0.0f32; n * BINS];
        let mut mid = vec![1.0f32; if self.mono { 0 } else { n * BINS }];
        for f in 0..n {
            let (r, i) = (&mut re[f * N..][..N], &mut im[f * N..][..N]);
            self.lab.hear(self.c.stereo, |k| self.sound(k), a + f, r, i);
            Lab::power(r, i, &mut m[f * BINS..][..BINS]);
            if !self.mono { for k in 0..BINS {
                let j = (N - k) % N;
                let (lr, li, rr, ri) = (r[k] + r[j], i[k] - i[j], i[k] + i[j], r[j] - r[k]);
                mid[f * BINS + k] = (2.0 * (lr * rr + li * ri) / (lr * lr + li * li + rr * rr + ri * ri + 1e-9)).clamp(0.0, 1.0);
            } }
            for x in &mut m[f * BINS..][..BINS] { *x = x.sqrt() }
        }
        let masks = self.masks(&m, &mid, n);
        // Every stem but the last is made from its mask. The last one is what is left.
        let last = self.stems.len() - 1;
        let room = (to - from) * HOP + N;
        let mut out = vec![vec![0.0f32; room * ch]; last];
        let (mut x, mut y, mut g) = (vec![0.0f32; N], vec![0.0f32; N], vec![0.0f32; BINS]);
        for (s, buf) in out.iter_mut().enumerate() {
            buf[..self.tails[s].len()].copy_from_slice(&self.tails[s]);
            for t in from..to {
                let f = t - a;
                g.fill(0.0);
                for p in &self.stems[s] { for (g, v) in g.iter_mut().zip(&masks[*p as usize][f * BINS..][..BINS]) { *g += v } }
                x.copy_from_slice(&re[f * N..][..N]); y.copy_from_slice(&im[f * N..][..N]);
                scale(&mut x, &mut y, &g);
                self.lab.back(&mut x, &mut y);
                let at = (t - from) * HOP;
                for k in 0..N { let w = self.lab.fade[k] / (2 * N) as f32; buf[(at + k) * ch] += x[k] * w; if ch == 2 { buf[(at + k) * 2 + 1] += y[k] * w } }
            }
        }
        // Window t starts at t * HOP - (N - HOP), so a step has finished this many samples of the song.
        let skip = if from == 0 { N - HOP } else { 0 };
        let whole = (to - from) * HOP;
        let end = if to == self.count { self.frames - self.sent } else { whole - skip };
        let mut song = vec![];
        for i in 0..end { let s = self.sound((self.sent + i) as i64); song.push(s[0]); if ch == 2 { song.push(s[1]) } }
        for (s, buf) in out.iter_mut().enumerate() {
            self.tails[s] = buf[whole * ch..].to_vec();
            let part = buf[skip * ch..(skip + end) * ch].to_vec();
            for (o, v) in song.iter_mut().zip(&part) { *o -= v }
            *buf = part;
        }
        out.push(song);
        self.sent += end;
        self.at = to;
        out
    }

    /// How much of every tone belongs to every part. The parts of one tone add up to 1.
    fn masks(&self, m: &[f32], mid: &[f32], n: usize) -> Vec<Vec<f32>> {
        let p = self.tune.0;
        let low: Vec<f32> = (0..BINS).map(|k| below(hz(k), p[11], 6)).collect();
        let row = |f: i64| &m[f.clamp(0, n as i64 - 1) as usize * BINS..][..BINS];
        let center = |f: usize, k: usize| if self.mono { 1.0 } else { mid[f * BINS + k] };
        // What holds a tone is smooth in time, what hits is smooth in pitch.
        let (mut hit, mut hold, mut long) = (vec![0.0f32; n * BINS], vec![0.0f32; BINS], vec![0.0f32; n * BINS]);
        let mut wide = vec![0.0f32; BINS + 32];
        let mut flat = vec![0.0f32; BINS];
        for f in 0..n {
            let i = f as i64;
            middle([row(i - 8), row(i - 6), row(i - 4), row(i - 2), row(i), row(i + 2), row(i + 4), row(i + 6), row(i + 8)], &mut hold);
            middle([row(i - 36), row(i - 27), row(i - 18), row(i - 9), row(i), row(i + 9), row(i + 18), row(i + 27), row(i + 36)], &mut long[f * BINS..][..BINS]);
            let r = row(i);
            for (k, w) in wide.iter_mut().enumerate() { let j = k.abs_diff(16); *w = r[if j > HALF { 2 * HALF - j } else { j }] }
            middle([&wide[0..], &wide[4..], &wide[8..], &wide[12..], &wide[16..], &wide[20..], &wide[24..], &wide[28..], &wide[32..]].map(|s: &[f32]| &s[..BINS]), &mut flat);
            for k in 0..BINS {
                let (h, w) = (hold[k] * hold[k], flat[k] * flat[k] * p[15]);
                let sharp = w / (h + w + 1e-12);
                // A deep drum rings on, so in the low tones only a longer look tells it from a bass note.
                let deep = below(hz(k), p[12], 6);
                let l = long[f * BINS + k].min(r[k]);
                let ring = { let d = r[k] - l; d * d / (d * d + p[13] * l * l + 1e-12) };
                hit[f * BINS + k] = sharp * (1.0 - deep) + ring * deep;
            }
        }
        let again = self.repeats(m, n);
        let (tune, sure) = self.melody(m, mid, &hit, n);
        let mut out = vec![vec![0.0f32; n * BINS]; PARTS];
        let mut comb = vec![0.0f32; BINS];
        for f in 0..n {
            comb.fill(0.0);
            if sure[f] > 0.0 { for h in 1.. {
                let x = tune[f] * h as f32;
                if x > 9000.0 { break }
                let (at, w) = (x / BIN, (p[14] + 0.012 * x / BIN).min(5.0));
                for k in (at - 2.5 * w).max(1.0) as usize..=((at + 2.5 * w) as usize).min(HALF) { let d = (k as f32 - at) / w; comb[k] = comb[k].max((-d * d).exp()) }
            } }
            let r = &m[f * BINS..][..BINS];
            // What kind of hit is this? The strength of its deep, middle and high tones.
            let sum = |a: f32, b: f32| ((a / BIN) as usize..(b / BIN) as usize).map(|k| { let x = r[k] * hit[f * BINS + k]; x * x }).sum::<f32>();
            let (deep, body, snap, air) = (sum(30.0, 130.0), sum(150.0, 900.0), sum(1500.0, 6000.0), sum(7000.0, 16_000.0));
            let snare = ((body + snap) / (deep * 0.3 + body + snap + air * 1.4 + 1e-9)).clamp(0.0, 1.0).powi(2);
            let tom = (1.0 - (snap + air) * 6.0 / (deep + body + 1e-9)).clamp(0.0, 1.0);
            for k in 0..BINS {
                let i = f * BINS + k;
                let (x, c) = (r[k].max(1e-9), center(f, k));
                let new = { let b = again[i].min(x); let d = x - b; d * d / (d * d + b * b + 1e-12) };
                let c2 = c * c;
                let tone = comb[k] * (p[2] + (1.0 - p[2]) * new) * (1.0 - p[3] * hit[i]);
                let hiss = new * (1.0 - comb[k]) * if hz(k) > 4500.0 { p[4] } else { p[5] } * (1.0 - p[6] * hit[i]);
                let voice = (p[10] * self.sung[k] * c2 * sure[f] * tone.max(hiss)).clamp(0.0, 1.0);
                let voice = voice.powf(p[7]);
                let (voice, hit, low) = if self.played { (0.0, 0.0, 0.0) } else { (voice, hit[i], low[k]) };
                let lead = if self.mono { comb[k] * 0.7 + 0.3 } else { ((c - 0.55) / 0.35).clamp(0.0, 1.0) };
                out[Lead as usize][i] = voice * lead;
                out[Back as usize][i] = voice * (1.0 - lead);
                let rest = 1.0 - voice;
                let d = rest * hit;
                let (kick, cym) = (below(hz(k), 125.0, 6), 1.0 - below(hz(k), 5500.0 + 3500.0 * snare, 6));
                let toms = (1.0 - kick - cym).max(0.0) * tom * below(hz(k), 420.0, 6);
                let left = (1.0 - kick - cym - toms).max(0.0);
                out[Kick as usize][i] = d * kick;
                out[Cymbals as usize][i] = d * cym.min(1.0 - kick);
                out[Toms as usize][i] = d * toms;
                out[Snare as usize][i] = d * left * snare;
                out[Hits as usize][i] = d * left * (1.0 - snare);
                let t = rest - d;
                out[Bass as usize][i] = t * low;
                let t = t * (1.0 - low);
                let held = { let s = (long[i] / x).min(1.0); s * s };
                let side = if self.mono { 0.5 } else { ((1.0 - c) * 2.2).clamp(0.0, 1.0) };
                out[Strings as usize][i] = t * held * 0.85;
                out[Guitar as usize][i] = t * (1.0 - held) * 0.85 * side;
                out[Piano as usize][i] = t * (1.0 - held) * 0.85 * (1.0 - side);
                out[Rest as usize][i] = t * 0.15;
            }
        }
        out
    }

    /// The band plays the same bars again and again. For every window: the middle of the nine windows that sound most alike.
    fn repeats(&self, m: &[f32], n: usize) -> Vec<f32> {
        const BANDS: usize = 40;
        let edge = |b: usize| ((90.0 * 100f32.powf(b as f32 / BANDS as f32)) / BIN) as usize;
        let mut look = vec![0.0f32; n * BANDS];
        for f in 0..n {
            let l = &mut look[f * BANDS..][..BANDS];
            for (b, l) in l.iter_mut().enumerate() { let (x, y) = (edge(b), edge(b + 1).max(edge(b) + 1).min(BINS)); *l = (m[f * BINS + x..f * BINS + y].iter().sum::<f32>() / (y - x) as f32 + 1e-3).ln() }
            let mean = l.iter().sum::<f32>() / BANDS as f32;
            let size = l.iter().map(|x| (x - mean) * (x - mean)).sum::<f32>().sqrt().max(1e-6);
            for x in l.iter_mut() { *x = (*x - mean) / size }
        }
        let mut out = vec![0.0f32; n * BINS];
        let mut like = vec![0.0f32; n];
        for f in 0..n {
            let me = &look[f * BANDS..][..BANDS];
            for (g, l) in like.iter_mut().enumerate() { *l = if g.abs_diff(f) < 24 { -1.0 } else { look[g * BANDS..][..BANDS].iter().zip(me).map(|(a, b)| a * b).sum() } }
            let mut best = [f; 9];
            for b in best.iter_mut().skip(1) {
                let (at, v) = like.iter().enumerate().fold((f, 0.3), |a, (i, v)| if *v > a.1 { (i, *v) } else { a });
                if v <= 0.3 { break }
                *b = at;
                like[at.saturating_sub(8)..(at + 9).min(n)].fill(-1.0);
            }
            middle(best.map(|g| &m[g * BINS..][..BINS]), &mut out[f * BINS..][..BINS]);
        }
        out
    }

    /// The melody of the singer (Hz) and how sure it is (0..1), for every window.
    fn melody(&self, m: &[f32], mid: &[f32], hit: &[f32], n: usize) -> (Vec<f32>, Vec<f32>) {
        let p = self.tune.0;
        const NOTES: usize = 156; // quarter semitones from 90 Hz to 850 Hz
        let pitch = |s: usize| 90.0 * 2f32.powf(s as f32 / 48.0);
        let mut pull = vec![0.0f32; n * NOTES];
        let mut s = vec![0.0f32; BINS + 1];
        for f in 0..n {
            let mut all = 1e-6;
            for k in 3..BINS { let i = f * BINS + k; let c = if self.mono { 1.0 } else { mid[i] * mid[i] }; s[k] = (m[i] * c * (1.0 - hit[i])).sqrt() * (1.0 - below(hz(k), 170.0, 4)); if k < 220 { all += s[k] } }
            let at = |x: f32| { let at = x / BIN; let k = at as usize; if k >= HALF { return 0.0 } let t = at - k as f32; s[k] * (1.0 - t) + s[k + 1] * t };
            for q in 0..NOTES {
                let base = pitch(q);
                let (mut v, mut g) = (0.0, 1.0);
                for h in 1..=12 { let x = base * h as f32; if x > 5000.0 { break } v += g * (at(x) - 0.62 * at(x - base * 0.5)); g *= 0.9 }
                pull[f * NOTES + q] = v / all * 10.0;
            }
        }
        // The best way through all windows: a voice moves in small steps.
        let mut cost = vec![0.0f32; n * NOTES];
        let mut from = vec![0u8; n * NOTES];
        for q in 0..NOTES { cost[q] = pull[q] }
        for f in 1..n {
            let (old, new) = cost.split_at_mut(f * NOTES);
            let old = &old[(f - 1) * NOTES..];
            let (jump, top) = old.iter().enumerate().fold((0, f32::MIN), |a, (i, v)| if *v > a.1 { (i, *v) } else { a });
            for q in 0..NOTES {
                let (mut b, mut v) = (jump, top - 1.6);
                for g in q.saturating_sub(5)..(q + 6).min(NOTES) { let x = old[g] - 0.05 * g.abs_diff(q) as f32; if x > v { v = x; b = g } }
                new[q] = v + pull[f * NOTES + q];
                from[f * NOTES + q] = b as u8;
            }
        }
        let mut q = cost[(n - 1) * NOTES..].iter().enumerate().fold((0, f32::MIN), |a, (i, v)| if *v > a.1 { (i, *v) } else { a }).0;
        let (mut tune, mut raw) = (vec![0.0f32; n], vec![0.0f32; n]);
        for f in (0..n).rev() { tune[f] = pitch(q); raw[f] = pull[f * NOTES + q]; q = from[f * NOTES + q] as usize }
        // Loudness of the melody against the loudest part of this step: a pause between words is no voice.
        let loud: Vec<f32> = (0..n).map(|f| (1..=6).map(|h| { let k = (tune[f] * h as f32 / BIN) as usize; m[f * BINS + k.min(HALF)] }).sum::<f32>()).collect();
        let mut order = loud.clone();
        let top = *order.select_nth_unstable_by(n * 9 / 10, f32::total_cmp).1;
        let one: Vec<f32> = (0..n).map(|f| ((raw[f] - p[0]) / p[1]).clamp(0.0, 1.0) * ((loud[f] / top.max(1e-6) - p[8] * 0.5) / (p[8] * 0.7)).clamp(0.0, 1.0)).collect();
        // Consonants stand next to vowels: the sureness spreads over 90 ms.
        let sure = (0..n).map(|f| { let r = &one[f.saturating_sub(8)..(f + 9).min(n)]; (r.iter().copied().fold(0.0, f32::max) * p[9] + one[f] * (1.0 - p[9])).min(1.0) }).collect();
        (tune, sure)
    }
}
