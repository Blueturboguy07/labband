//! AutoPitch: one detector, a tuned lead voice and up to three more voices. It updates on its own
//! 64-sample grid, so the result does not depend on the phone's buffer size.
use crate::bits::*;
use crate::fx::{make, Fx, VALS};
use dsp::{autotune::{Autotune, SCALE_MASKS}, pitch_detector::Detector, psola::{Psola, LATENCY_FRAMES}};

pub const DELAY: i64 = LATENCY_FRAMES as i64;
/// Low-Latency hears less sound ahead: 20 ms and not 27 ms. Its deepest note is 100 Hz.
const NEAR: i64 = 480;
/// Algorithms: 0 = Original (fast, the voice gets smaller or bigger with the pitch), 1 = Low-Latency, 2 = Formant-Preserving.
pub fn algo(name: &str) -> usize { match name { "Low-Latency" => 1, "Formant-Preserving (Beta)" => 2, _ => 0 } }
/// This much sound before the start gives the detector time to find the note.
pub const WARMUP: i64 = 4096;
const GRID: usize = 64;

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Tune { pub key: i32, pub mask: u32, pub amount: f32, pub style: usize, pub harmony: f32, pub algo: usize }

#[derive(Clone, Copy)]
enum Step { Semis(f32), Degree(i32), Note(f32) } // Note = one fixed tone, so many semitones over the key root
struct Style { name: &'static str, retune: f32, smooth: f32, lead: Step, more: &'static [(Step, f32, f32)], color: &'static [(&'static str, &'static [f32])] }
use Step::*;
const fn st(name: &'static str, retune: f32, smooth: f32, lead: Step, more: &'static [(Step, f32, f32)], color: &'static [(&'static str, &'static [f32])]) -> Style { Style { name, retune, smooth, lead, more, color } }
/// " 1" = the reverb of version 0.1.8: these sounds are our own and stay as they are.
/// More voices: (tone, level, place -1..1). The harmonies come from the help page of the reference app ("AutoPitch FAQ").
static STYLES: [Style; 24] = [
    st("Classic", 1.0, 0.0, Semis(0.0), &[], &[]),
    st("Duet", 0.95, 0.05, Semis(0.0), &[(Degree(2), 0.6, 0.35)], &[]),
    st("Big Harmony", 0.95, 0.05, Semis(0.0), &[(Degree(2), 0.55, -0.6), (Degree(4), 0.45, 0.6), (Semis(-12.0), 0.5, 0.0)], &[]),
    st("Natural", 0.45, 0.35, Semis(0.0), &[], &[]),
    st("Third", 0.9, 0.05, Semis(0.0), &[(Degree(-2), 0.8, 0.0)], &[]),
    st("Chip", 1.0, 0.0, Semis(12.0), &[], &[("Bitcrusher", &[7.0, 55.0, 70.0])]),
    st("Modern Rap", 1.0, 0.0, Semis(0.0), &[(Semis(-12.0), 0.5, 0.0)], &[("Brighter", &[0.35])]),
    st("Stone", 0.95, 0.05, Semis(0.0), &[(Semis(5.0), 0.65, 0.0)], &[("Brighter", &[0.2])]),
    st("Yummy", 1.0, 0.0, Semis(0.0), &[(Semis(-7.0), 0.55, 0.0)], &[("ST Chorus", &[20.0, 35.0])]),
    st("Play Card", 1.0, 0.0, Semis(0.0), &[(Semis(12.0), 0.3, 0.35), (Semis(-5.0), 0.5, -0.35)], &[("Leveller 1", &[0.9])]),
    st("Ocean", 0.8, 0.2, Semis(0.0), &[(Degree(-2), 0.4, 0.3)], &[("ST Chorus", &[15.0, 90.0]), ("Studio Reverb 1", &[22.0, 55.0, 60.0])]),
    st("Telephone", 1.0, 0.0, Semis(0.0), &[], &[("EZ EQ", &[450.0, 1600.0, 6.0, 2.0, 3400.0]), ("Distortion++", &[1.6, 5.0])]),
    st("Simulacrum", 1.0, 0.0, Semis(0.0), &[(Degree(2), 0.45, 0.6), (Degree(4), 0.5, -0.6), (Semis(12.0), 0.35, 0.0)], &[]),
    st("Ultrashift", 1.0, 0.0, Semis(0.0), &[(Semis(7.0), 0.65, 0.4), (Semis(-5.0), 0.6, -0.4)], &[("Brighter", &[0.3])]),
    st("Hyper", 1.0, 0.0, Semis(0.0), &[(Degree(2), 0.6, 0.35)], &[("Distortion++", &[2.2, 6.0]), ("Brighter", &[0.4])]),
    st("Bitz", 1.0, 0.0, Semis(0.0), &[], &[("Bitcrusher", &[6.0, 45.0, 65.0])]),
    st("Amped", 1.0, 0.0, Semis(0.0), &[], &[("Distortion++", &[2.4, 6.0]), ("ST Chorus", &[25.0, 35.0])]),
    st("AppleX", 1.0, 0.0, Semis(0.0), &[(Degree(-2), 0.35, 0.0)], &[("EQ3-M", &[3.0, 1.0, 1.0, 900.0]), ("Vocal Doubler", &[45.0, 100.0])]),
    st("Robot", 1.0, 0.0, Note(0.0), &[], &[]),
    st("Futurescape", 1.0, 0.0, Semis(0.0), &[(Degree(2), 0.55, -0.6), (Degree(4), 0.5, 0.6)], &[("ST Chorus", &[30.0, 100.0]), ("Phase 72", &[2.5])]),
    st("Krafty", 1.0, 0.0, Note(0.0), &[(Note(7.0), 0.5, 0.0)], &[("Auto Filter", &[900.0, 3.0, 2.0, 0.5]), ("Auto Wah", &[45.0, 50.0, 0.0, 400.0])]),
    st("Gorgon", 0.9, 0.0, Semis(-12.0), &[(Semis(-7.0), 0.4, 0.0)], &[("BL Driver", &[2.6, 5.0, 4000.0])]),
    st("Halo", 0.8, 0.2, Semis(0.0), &[(Note(0.0), 0.4, -0.5), (Note(7.0), 0.4, 0.5), (Note(12.0), 0.35, 0.0)], &[("Shimmer 1", &[30.0, 40.0, 50.0, 70.0])]),
    st("Drone", 1.0, 0.3, Semis(0.0), &[(Note(0.0), 0.7, -0.3), (Note(-12.0), 0.6, 0.3)], &[]),
];
/// "Classic 1" = the law of the Intensity up to version 0.1.24, for older songs: these numbers come after all the styles. "Natural 2" = Natural
/// as it was from 0.1.25 to 0.1.30, the same as Classic.
pub fn style(name: &str) -> usize {
    let (name, old) = [" 1", " 2"].iter().zip(1..).find_map(|(end, k)| Some((name.strip_suffix(end)?, k))).unwrap_or((name, 0));
    STYLES.iter().position(|s| s.name == name).unwrap_or(0) + old * STYLES.len()
}
fn plan(style: usize) -> &'static Style { &STYLES[style % STYLES.len()] }
/// The slowest correction, in s. BandLab 11.39.2: the Intensity is only the speed, and each note gets all of its correction.
const SLOWEST: f32 = 0.09;
/// `Custom:101011010101` = the notes from C to B that are free to use.
pub fn mask(scale: &str) -> u32 {
    if let Some(own) = scale.strip_prefix("Custom:") { let m = own.bytes().take(12).enumerate().filter(|(_, b)| *b == b'1').fold(0, |m, (i, _)| m | 1 << i); return if m == 0 { SCALE_MASKS[0] } else { m } }
    SCALE_MASKS[match scale { "Major" => 1, "Minor" => 2, "Major Pentatonic" => 3, "Minor Pentatonic" => 4, _ => 0 }]
}

/// `wet` = how much of the harmonies and the color sounds. It comes up to 1 at a strength of 20 %, and `now` glides to it.
pub struct Voicer { core: Autotune, sh: [Psola; 4], phase: usize, set: Tune, wet: f32, now: f32 }
/// The colors need their own memory, so they stay outside of the zeroed block.
pub struct Pitch { v: Box<Voicer>, color: Vec<Box<dyn Fx>>, dry: Line, pub plain: bool }

/// So many steps of the scale up or down, in semitones.
fn degree(target: f32, key: i32, mask: u32, steps: i32) -> f32 {
    // Scales with other than 7 notes get a plain third or fifth.
    if mask.count_ones() != 7 { return match steps { 3.. => 7.0, 0..=2 => 4.0, -2..=-1 => -3.0, _ => -7.0 } }
    let (mut n, mut left) = (0, steps.abs());
    let base = (target.round() as i32 - key).rem_euclid(12);
    while left > 0 && n < 24 { n += 1; if mask >> (base + n * steps.signum()).rem_euclid(12) & 1 == 1 { left -= 1 } }
    (n * steps.signum()) as f32
}
impl Pitch {
    pub fn new(set: &Tune) -> Self {
        // SAFETY: the block holds only numbers, bools and arrays of them. Zero is valid. `prepare` sets the rest.
        let mut v: Box<Voicer> = unsafe { Box::<Voicer>::new_zeroed().assume_init() };
        v.core.prepare(FS);
        for s in &mut v.sh { s.prepare(FS); if set.algo == 1 { s.set_reach(NEAR as u32) } }
        let color = plan(set.style).color.iter().filter_map(|(n, p)| { let mut f = make(n)?; let mut w = [0.0; VALS]; w[..p.len()].copy_from_slice(p); f.set(&w); Some(f) }).collect();
        let mut p = Self { v, color, dry: Line::new(0.2), plain: false };
        p.set(set);
        p.v.now = p.v.wet;
        p
    }
    pub fn set(&mut self, t: &Tune) {
        let s = plan(t.style);
        let v = &mut self.v;
        v.set = *t;
        v.wet = (t.amount * 5.0).clamp(0.0, 1.0);
        v.core.set_key(t.key); v.core.set_mask(t.mask);
        let (old, natural) = (t.style / STYLES.len() == 1, t.style < STYLES.len() && s.name == "Natural");
        // The older law: a low Intensity corrects less, and nearly as fast. Under 20 % the tuning itself gets smaller, down to nothing. A mix
        // with the dry voice is no way to do this: the two are almost the same tone with another phase, so they take each other away (10 %
        // was up to 17 dB too quiet, and it came and went). At 100 % both laws are the same.
        let a = if old { t.amount } else { 1.0 };
        // BandLab tunes the style Natural like Classic (measured at 23, 48 and 100 %). Ours was slow, also at 100 %.
        let (retune, smooth) = if s.name == "Natural" && !old { (1.0, 0.0) } else { (s.retune, s.smooth) };
        v.core.set_amount(if old { (0.35 + 0.65 * a) * v.wet.sqrt() } else { 1.0 });
        v.core.set_retune(retune * [1.0, 1.0, 0.85][t.algo.min(2)] * (0.45 + 0.55 * a));
        v.core.set_smooth((smooth * [1.0, 0.5, 1.0][t.algo.min(2)] + [0.0, 0.0, 0.12][t.algo.min(2)] + 0.25 * (1.0 - a)).min(1.0));
        // Formant-Preserving takes the vibrato away at each Intensity, also in BandLab.
        let slow = if old { 0.0 } else { SLOWEST * (1.0 - t.amount) };
        v.core.set_ease(if t.algo == 2 { 0.0 } else { slow });
        if t.algo == 2 { v.core.slow_down(slow) }
        v.core.set_natural(if natural { t.amount } else { 0.0 });
        v.core.set_shift(0.0);
    }
    pub fn delay(&self) -> i64 { if self.v.set.algo == 1 { 2 * NEAR } else { DELAY } }
    /// `x` is one voice. The result is `delay()` samples late.
    pub fn run(&mut self, x: &[f32], l: &mut [f32], r: &mut [f32]) {
        let n = x.len();
        let v = &mut *self.v;
        let s = plan(v.set.style);
        let voices = 1 + s.more.len();
        let mut out = [[0.0f32; CHUNK]; 4];
        let mut from = 0;
        while from < n {
            let to = n.min(from + GRID - v.phase);
            v.core.feed(x, x, from, to);
            // The first voice finds the periods of the sound, and the others use them.
            let (lead, others) = v.sh.split_first_mut().expect("four voices");
            lead.process(x, &mut out[0][..n], from, to);
            for (s, o) in others[..voices - 1].iter_mut().zip(&mut out[1..]) { s.follow(lead, &mut o[..n], from, to) }
            v.phase += to - from;
            if v.phase == GRID {
                v.phase = 0;
                let (period, tune) = (v.core.current_period_samples(), v.core.current_semitones());
                let (sung, target) = (v.core.detected_midi(), v.core.target_note());
                v.sh[0].set_period(period);
                v.sh[0].set_plain(v.core.is_lost());
                // A consonant or a breath has no note. The lead voice lets it through as it is, if the style leaves the note alone.
                v.sh[0].set_through(matches!(s.lead, Semis(0.0)) && !v.core.is_tuning());
                for k in 0..voices {
                    let semis = match if k == 0 { s.lead } else { s.more[k - 1].0 } {
                        Semis(x) => tune + x,
                        Degree(d) => tune + degree(target, v.set.key, v.set.mask, d),
                        Note(n) => { let want = 48.0 + v.set.key as f32 + n; let d = want - sung; if sung > 10.0 { d - 12.0 * (d / 12.0).round() } else { 0.0 } }
                    };
                    let semis = semis.clamp(-12.0, 12.0);
                    v.sh[k].set_ratio_semitones(semis);
                    // How far the formants go with the pitch. A child voice or a monster voice needs all of it.
                    let far = if v.set.algo == 2 { 0.0 } else if s.name == "Chip" || s.name == "Gorgon" { 1.0 } else { 0.45 };
                    v.sh[k].set_bend((semis as f64 * far / 12.0).exp2());
                }
            }
            from = to;
        }
        let sum = s.more.iter().map(|m| m.1).sum::<f32>() * 0.35;
        let mut wet = [1.0f32; CHUNK];
        for w in &mut wet[..n] { *w = toward(&mut v.now, v.wet, RAMP) }
        for i in 0..n {
            let (mut a, mut b) = (out[0][i], out[0][i]);
            for (k, (_, level, place)) in s.more.iter().enumerate() {
                let y = out[k + 1][i] * level * v.set.harmony * wet[i];
                a += y * (1.0 - place.max(0.0)); b += y * (1.0 + place.min(0.0));
            }
            let g = 1.0 / (1.0 + sum * wet[i]);
            l[i] = a * g; r[i] = b * g;
        }
        let (mut cl, mut cr) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        cl[..n].copy_from_slice(&l[..n]); cr[..n].copy_from_slice(&r[..n]);
        if !self.plain { for c in &mut self.color { c.run(&mut l[..n], &mut r[..n]) } }
        // A style that sings another note (an octave, a robot) fades with the dry voice. These are two different tones: equal power.
        let (far, late) = (!matches!(s.lead, Semis(0.0)), if v.set.algo == 1 { 2 * NEAR } else { DELAY } as f32);
        for i in 0..n {
            self.dry.push(x[i]);
            let w = wet[i];
            if w == 1.0 { continue }
            let (w, u) = if far { (cl[i], cr[i]) = (self.dry.read(late), self.dry.read(late)); (w.sqrt(), (1.0 - w).sqrt()) } else { (w, 1.0 - w) };
            l[i] = l[i] * w + cl[i] * u; r[i] = r[i] * w + cr[i] * u;
        }
    }
    /// (sung note, target note, voiced). Notes are MIDI numbers.
    pub fn reading(&self) -> (f32, f32, bool) { (self.v.core.detected_midi(), self.v.core.target_note(), self.v.core.is_voiced()) }
}

/// The note display while no AutoPitch runs.
pub struct Ear { core: Autotune }
impl Ear {
    pub fn new() -> Box<Self> {
        // SAFETY: as above.
        let mut e: Box<Self> = unsafe { Box::<Self>::new_zeroed().assume_init() };
        e.core.prepare(FS);
        e.core.set_mask(0xFFF);
        e
    }
    pub fn hear(&mut self, x: &[f32]) -> (f32, f32, bool) { self.core.feed(x, x, 0, x.len()); (self.core.detected_midi(), self.core.target_note(), self.core.is_voiced()) }
}

/// 0.1 s.
const HOLD: usize = 4800;
/// The ear of the tuner and of the Voice Trainer. The detector of AutoPitch is the quick one, but it knows only 80 to 1100 Hz: a deeper tone gave
/// its own edge or a high partial, a higher one came an octave low. A slower detector hears these tones.
/// `low` = the last note under the range of the quick one, for `left` samples more.
pub struct WideEar { ear: Ear, wide: Detector, low: f32, left: usize }
impl WideEar {
    pub fn new() -> Box<Self> {
        // SAFETY: as above.
        let mut e: Box<Self> = unsafe { Box::<Self>::new_zeroed().assume_init() };
        e.ear.core.prepare(FS);
        e.ear.core.set_mask(0xFFF);
        e.wide.prepare(FS);
        e
    }
    pub fn hear(&mut self, x: &[f32]) -> (f32, f32, bool) {
        let quick = self.ear.hear(x);
        for &v in x { self.wide.feed(v, v, 1, -55.0) }
        let (hz, sure) = (self.wide.frequency, self.wide.confidence);
        let note = 69.0 + 12.0 * (hz.max(1.0) / 440.0).log2();
        // A strong second partial looks like the next octave, so there the tone must be clear.
        if hz > 1080.0 && sure > 0.9 { return (note, note.round(), true) }
        // A breath hides a deep tone for a moment. Then the quick detector would guess again.
        self.left = self.left.saturating_sub(x.len());
        if hz > 0.0 && hz < 81.0 { (self.low, self.left) = (note, HOLD) }
        if self.left > 0 && (!self.ear.core.is_tuning() || quick.0 < 40.1) { return (self.low, self.low.round(), true) }
        quick
    }
}
