//! Real-time monophonic pitch CORRECTION control core: detects the input's fundamental (YIN on a
//! 2:1-decimated mono mix), snaps it to the nearest allowed note of a key/scale mask,
//! stabilises the decision (a new note has to collect evidence first, see `decide`), scales the correction by
//! `amount`, glides it through a one-pole whose time constant comes from `retune`, and composes the manual
//! `shift` on top. The result (`current_semitones`) drives the PSOLA shifter (`Psola`); this core
//! produces CONTROL only, it never touches the audio path. Zero-allocation by
//! design (devices own no heap): all state is fixed arrays sized for the 44.1/48k design point.
//!
//! DETERMINISM: every DECISION (which note to snap to) is computed in f64 with pinned rounding
//! points and deterministic tie-breaks, so the note sequence for a given input is reproducible —
//! the golden-fixture test below pins it against regressions.

use crate::yin::{Yin, DEEP, KEEP, SAME};

const DECIMATION: usize = 2; // box-average pairs: detection runs at sample_rate / 2
const RING_SIZE: usize = 2048;
const RING_MASK: u32 = (RING_SIZE - 1) as u32;
// Window/hop are kept SMALL to minimise detection latency — the correction is feedforward, so any lag
// between the true pitch and the detected pitch leaves residual wobble that `smooth` cannot cancel. 640
// gives ~13ms centre latency (vs 21ms at 1024) and still spans ~2 periods at the 80 Hz floor.
const WINDOW: usize = 640; // YIN analysis window (decimated samples)
const TAU_MAX: usize = 300; // max lag: f0 floor = detect_rate / 300 (80 Hz at 48k native)
const SPAN: usize = WINDOW + TAU_MAX;
const HOP: usize = 128; // decimated samples per detection frame (~5.3ms at 48k native) — fast correction updates
const YIN_THRESHOLD: f64 = 0.15;
const CLARITY_MAX: f64 = 0.15; // voiced requires the chosen dip's CMNDF below this
const SURE_FRAMES: usize = 8; // LabBand: ~43ms on one pitch are a note
const TUNER_CLARITY_MAX: f64 = 0.5; // looser gate for the TUNER display: show a pitch even when correction won't engage
const RMS_FLOOR: f64 = 1.7782794e-3; // -55 dBFS
const F0_MIN_HZ: f64 = 80.0;
const F0_MAX_HZ: f64 = 1100.0;
const NOTE_TAU_SECONDS: f64 = 0.120; // pitch-centre smoothing: averages out ~5 Hz vibrato (the reference of the flatten term)
const OCTAVE_CLAMP_SEMITONES: f64 = 6.0; // the correction never moves the pitch more than a half-octave: stays in the current octave
const TAU_SLOW_SECONDS: f64 = 0.500; // retune = 0: slow, gentle glide to a new note
const TAU_FAST_SECONDS: f64 = 0.002; // retune = 1: near-instant note changes
// `smooth` is an EXTRA one-pole low-pass on the NOTE path only: cascaded after the retune glide it rounds
// note changes into an S-curve (smooth retune) and damps detection jitter. It does NOT touch the
// vibrato-flatten path — that is applied after the filters, so flattening works at any smooth setting.
const SMOOTH_MAX_TAU_SECONDS: f64 = 0.300; // smooth = 1: heavily damped, rock-steady note transitions
// DECLICK floor on the smooth stage: even at smooth = 0 the correction ramps over ~4ms instead of
// stepping. A raw step (the one-frame note lock / engage at hard retune) renders as adjacent PSOLA
// grains at discontinuous spacing — an audible click on the attack. ~4ms reaches ~74% in one control
// frame and ~93% in two, well inside the ~20ms window in which an onset cannot sound late, so the
// zero-onset feel is unchanged. The vibrato-flatten path sits OUTSIDE this filter and is unaffected.
const DECLICK_MIN_TAU_SECONDS: f64 = 0.004;
// The vibrato-flatten term is applied OUTSIDE the retune/smooth one-poles (they would low-pass the ~5Hz
// anti-vibrato modulation away). LabBand: no delay, because the detector hears the newest sound now. Measured
// on eight sung voices: 2.0 / 2.4 / 4.0 / 5.7 cents off the note for 0 / 1 / 2 / 3 frames.
const FLATTEN_DELAY_FRAMES: usize = 0;
const DEVIATION_RING: usize = 8;
// The flatten term only cancels VIBRATO, so bound the deviation it acts on to a vibrato-sized range. Note
// changes and detector octave-wobble make `folded - m_slow` swing up to the ±6 octave-fold limit; without
// this cap, at hardness 1 that drives the shift ratio ±6 st with ~octave frame-to-frame jumps, and BOTH
// shifters render those spikes as period-doubled/octave-collapse bursts. Large moves belong to the note
// path (target − m_slow), which glides smoothly; the flatten must not chase them.
const FLATTEN_MAX_DEVIATION: f64 = 1.5;
const VOICED_DEBOUNCE: usize = 2; // consecutive voiced frames to engage
const HANGOVER_FRAMES: usize = 8; // frames the target survives a momentary clarity loss (~85ms)
// NOTE CHANGE (LabBand): each frame that is nearer to another note adds the difference of the two squared
// distances, each frame that is nearer to the held note takes it away. The sum decides. So a clear step
// changes the note in 10 to 25 ms, an unclear one takes longer, and one bad frame changes nothing.
const EVIDENCE: f64 = 4.0;
const SETTLED_SEMITONES: f64 = 0.3; // a frame counts only when the pitch does not race: no steps inside a quick glide
// A note that comes back at once was vibrato and not a melody. Then the next change needs more evidence for a while.
const RETURN_FRAMES: u32 = 32; // ~170ms
const RETURN_EVIDENCE: f64 = 10.0;
const RETURN_FADE: f64 = 0.995; // per frame, ~1s
const OCTAVE_FRAMES: usize = 12; // ~64ms: slips of the detector are shorter, a real jump over half an octave stays
// At full-hard retune (hardness >= HARD_ONSET_HARDNESS) the voiced debounce drops to a single frame.
const HARD_ONSET_HARDNESS: f64 = 0.95;
const A4_HZ: f64 = 440.0;
const MIDI_REF: f64 = 69.0;
const SEARCH_SEMITONES: i32 = 7; // snap search radius; every mask has bit 0, so ±7 always hits
const LEFT_SEMITONES: f64 = 0.5; // LabBand: so much nearer to another note, 25 cents after the middle, the held note is over. BandLab: 23 to 31 cents
const JUMP_SEMITONES: f64 = 1.0; // LabBand: no voice glides so far in one frame: a jump, or a slip of the detector
// LabBand: the law of the style Natural (`set_natural`), a planned difference from BandLab.
const CENTRE_TAU_SECONDS: f64 = 0.080; // the sung centre: slow beside a vibrato, so the vibrato stays
const GLIDE_TAU_SECONDS: f64 = 0.035; // each of the two halves of the glide at full strength; a trained singer takes about 100ms from note to note
const EASY_TAU_SECONDS: f64 = 0.040; // so much longer without strength
const QUICK_TAU_SECONDS: f64 = 0.010; // while the voice itself jumps to another note, and at the start of a word: nobody hears the correction move then
const QUICK_FADE_SECONDS: f64 = 0.100;
const SMOOTHED_SNAP_EPSILON: f64 = 1.0e-4; // pull the one-pole residual to exactly 0 for a bit-exact dry

// Root-relative 12-bit pitch-class masks, indexed EXACTLY like the adapter's scale list:
// 0 Chrom, 1 Major, 2 Minor, 3 MajPent, 4 MinPent, 5 Blues, 6 Dorian, 7 Mixo. Bit 0 (the root) is
// always set, so a nearest allowed note always exists.
pub const SCALE_MASKS: [u32; 8] = [0xFFF, 0xAB5, 0x5AD, 0x295, 0x4A9, 0x4E9, 0x6AD, 0x6B5];

pub struct Autotune {
    ring: [f32; RING_SIZE],
    scratch: [f32; SPAN],
    detector: Yin<{TAU_MAX + 1}>,
    write: u32,
    filled: bool,
    hop_count: usize,
    pending: f32,
    has_pending: bool,
    detect_rate: f64,
    frame_seconds: f64,
    note_alpha: f64,
    tau_min: usize,
    key: i32,
    mask: u32,
    amount: f64,
    retune_tau: f64,
    hardness: f64,
    smooth: f64,
    ease: f64,
    shift: f64,
    m_slow: f64,
    prev_target: i32,
    last_pitch: f64,
    rival: i32,
    evidence: f64,
    wobble: f64,
    left_note: i32,
    held: u32,
    far_run: usize,
    voiced_run: usize,
    hangover: usize,
    engaged: bool,
    frame_voiced: bool,
    note_target: f64,
    note_glide: f64,
    correction: f64,
    last_f0: f64,
    inst_period: f64,
    deviation_ring: [f64; DEVIATION_RING],
    deviation_head: usize,
    flatten_delay: usize,
    flatten: f64,
    heard: f64,
    gone: bool,
    // LabBand: the period of the note that goes on (0 = none yet), the last period, and for how many frames it was the same.
    known: f64,
    sure: bool, // it was very clear once
    last_period: f64,
    same: usize,
    off_note: f64,
    eased: f64,
    // LabBand: the law of the style Natural. 0 = off.
    natural: f64,
    centre: f64,
    pull: f64,
    quick: f64,
    room: f64,
    glide: [f64; 2],
}

impl Autotune {
    /// Initialise in place (the state lives in an engine-allocated block; a by-value constructor
    /// would put the ~17KB of arrays on the device's small stack).
    pub fn prepare(&mut self, sample_rate: f32) {
        self.detect_rate = sample_rate as f64 / DECIMATION as f64;
        self.frame_seconds = (HOP * DECIMATION) as f64 / sample_rate as f64;
        self.note_alpha = 1.0 - libm::exp(-self.frame_seconds / NOTE_TAU_SECONDS);
        let tau_min = libm::floor(self.detect_rate / F0_MAX_HZ) as usize;
        self.tau_min = math::clamp(tau_min, 2, TAU_MAX - 2);
        self.key = 0;
        self.mask = SCALE_MASKS[1];
        self.amount = 1.0;
        self.retune_tau = Self::retune_to_tau(0.50);
        self.hardness = 0.50;
        self.flatten_delay = FLATTEN_DELAY_FRAMES;
        self.smooth = 0.60;
        self.ease = 0.0;
        self.natural = 0.0;
        self.shift = 0.0;
        self.reset();
    }

    pub fn set_key(&mut self, key: i32) {self.key = math::clamp(key, 0, 11)}

    pub fn set_scale(&mut self, scale: i32) {self.mask = SCALE_MASKS[math::clamp(scale, 0, 7) as usize]}

    pub fn set_mask(&mut self, mask: u32) {self.mask = if mask & 0xFFF == 0 {SCALE_MASKS[0]} else {mask & 0xFFF}}

    /// Correction depth. The knob is SQUARE-LAW tapered — the stored depth is `knob²` — so the lower half
    /// of the travel gives fine, gradual control over light correction (where an in-tune voice actually
    /// sits), while 100% still reaches full strength. 0 and 1 are unchanged fixed points.
    pub fn set_amount(&mut self, amount: f32) {
        let knob = math::clamp(amount as f64, 0.0, 1.0);
        self.amount = knob * knob;
    }

    /// Retune spans natural → hard-tune. Low = a slow, gentle glide that keeps the sung vibrato; high =
    /// a near-instant glide that also flattens the vibrato onto the grid note (the robotic auto-tune
    /// sound). One knob controls both the glide speed (`retune_tau`) and the flatten depth (`hardness`).
    pub fn set_retune(&mut self, retune: f32) {
        let retune = math::clamp(retune as f64, 0.0, 1.0);
        self.retune_tau = Self::retune_to_tau(retune);
        self.hardness = retune;
    }

    /// How steady the correction is held: 0 = responsive, 1 = heavily damped so the pitch-shift ratio
    /// barely moves (no audible speeding up / down). Does NOT remove sung vibrato — it only smooths the
    /// CORRECTION. Independent of retune (which sets the note-change glide speed).
    pub fn set_smooth(&mut self, smooth: f32) {self.smooth = math::clamp(smooth as f64, 0.0, 1.0)}

    /// LabBand: the law of BandLab for a soft tuning (measured on Dec 29 2026). The correction goes to the note that is sung now with
    /// this time constant, always all of the way, and the sound never passes the note: so about half of a vibrato stays. `amount`
    /// counts no more, and the style's own `retune` and `smooth` are the fastest that it can be. 0 = the law of `retune` and `smooth`.
    pub fn set_ease(&mut self, seconds: f32) {self.ease = math::clamp(seconds as f64, 0.0, 1.0)}

    /// LabBand: the law of the style Natural, for a voice that sounds sung and not tuned. The sung centre goes to the note in a soft curve, and the
    /// vibrato stays. `strength` is the part of the way: 1 = all of it, 0.5 = half of it. The lower it is, the less a pitch near the middle between two
    /// notes gets, and from 0.5 down nothing in the middle itself: then a small change of the sung pitch never makes a jump. 0 = off.
    pub fn set_natural(&mut self, strength: f32) {self.natural = math::clamp(strength as f64, 0.0, 1.0)}

    /// LabBand: a note change takes at least this time constant. The vibrato goes as `retune` says. Comes after `set_retune`.
    pub fn slow_down(&mut self, seconds: f32) {self.retune_tau = self.retune_tau.max(seconds as f64)}

    pub fn set_shift(&mut self, shift: f32) {self.shift = shift as f64}

    /// The semitone offset the shifter should apply right now: the smoothed note correction minus the
    /// vibrato-flatten term (octave-bounded), scaled by `amount`, plus the manual `shift`.
    pub fn current_semitones(&self) -> f32 {
        if self.natural > 0.0 {return (self.glide[1] + self.shift) as f32;}
        if self.ease > 0.0 {return (self.eased + self.shift) as f32;}
        let corrected = math::clamp(self.correction - self.flatten, -OCTAVE_CLAMP_SEMITONES, OCTAVE_CLAMP_SEMITONES);
        (self.amount * corrected + self.shift) as f32
    }

    /// The input's current fundamental period in NATIVE samples, from the INSTANTANEOUS detected pitch
    /// (octave-folded toward the centre to reject detector slips). PSOLA must place its analysis grains on
    /// the input's ACTUAL periods — feeding the smoothed centre here misplaces the grains whenever the
    /// pitch moves (vibrato/slides), which smears the overlap-add (warble). Falls back to 220 Hz before
    /// the first detection.
    pub fn current_period_samples(&self) -> f32 {
        let sample_rate = self.detect_rate * DECIMATION as f64;
        if self.engaged && self.inst_period > 0.0 {self.inst_period as f32} else {(sample_rate / 220.0) as f32}
    }

    /// LabBand: a voice with a pitch sounds now, so there is something to tune. A clear consonant ends it at once.
    pub fn is_tuning(&self) -> bool {self.engaged && self.frame_voiced}

    /// LabBand: no voice for a while. Then `current_period_samples` is only a guess.
    pub fn is_lost(&self) -> bool {!self.engaged}

    /// Tuner telemetry — the detected pitch as a fractional MIDI note (0 before the first detection).
    pub fn detected_midi(&self) -> f32 {
        if self.last_f0 > 0.0 {(MIDI_REF + 12.0 * libm::log2(self.last_f0 / A4_HZ)) as f32} else {0.0}
    }

    /// Tuner telemetry — the note the pitch is being corrected TO (−1 before the first detection).
    pub fn target_note(&self) -> f32 {self.prev_target as f32}

    /// Tuner telemetry — whether a pitch is currently being tracked (a note is sounding). Uses the
    /// looser per-frame gate so the tuner shows the sung note even when the CORRECTION won't engage.
    pub fn is_voiced(&self) -> bool {self.frame_voiced}

    pub fn reset(&mut self) {
        self.ring.fill(0.0);
        self.scratch.fill(0.0);
        self.detector.forget();
        self.write = 0;
        self.filled = false;
        self.hop_count = 0;
        self.pending = 0.0;
        self.has_pending = false;
        self.m_slow = 0.0;
        self.prev_target = -1;
        self.last_pitch = 0.0;
        self.rival = -1;
        self.evidence = 0.0;
        self.wobble = 0.0;
        self.left_note = -1;
        self.held = 0;
        self.far_run = 0;
        self.voiced_run = 0;
        self.hangover = 0;
        self.engaged = false;
        self.frame_voiced = false;
        self.note_target = 0.0;
        self.note_glide = 0.0;
        self.correction = 0.0;
        self.last_f0 = 0.0;
        self.inst_period = 0.0;
        self.deviation_ring.fill(0.0);
        self.deviation_head = 0;
        self.flatten = 0.0;
        self.heard = 0.0;
        self.gone = false;
        self.known = 0.0;
        self.sure = false;
        self.last_period = 0.0;
        self.same = 0;
        self.off_note = 0.0;
        self.eased = 0.0;
        self.centre = 0.0;
        self.pull = 0.0;
        self.quick = 0.0;
        self.room = 0.0;
        self.glide = [0.0; 2];
    }

    /// Test-only window into the last detection frame: (detected f0, chosen target note, engaged).
    #[cfg(test)]
    pub fn probe(&self) -> (f64, i32, bool) {(self.last_f0, self.prev_target, self.engaged)}

    /// Ingest one block of the (pre-shift) input and run any due detection frames. Rounding points
    /// are pinned for parity: mono and the decimated pair are computed in f64 and stored as f32.
    pub fn feed(&mut self, in_left: &[f32], in_right: &[f32], from: usize, to: usize) {
        for index in from..to {
            let mono = ((in_left[index] as f64 + in_right[index] as f64) * 0.5) as f32;
            if self.has_pending {
                let decimated = ((self.pending as f64 + mono as f64) * 0.5) as f32;
                self.has_pending = false;
                self.push(decimated);
            } else {
                self.pending = mono;
                self.has_pending = true;
            }
        }
    }

    /// The stabilised note decision for one detected pitch `m` (fractional MIDI): the held note stays until
    /// another allowed note has collected enough evidence. The octave FOLD pulls short octave slips of the
    /// detector back; a jump that stays moves the centre and the note by whole octaves, so the correction
    /// does not move with it. Public so the golden fixture can drive it.
    pub fn decide(&mut self, m: f64) -> i32 {
        if self.prev_target < 0 {return self.take(m);}
        // LabBand: a new key or scale can forbid the held note.
        if !self.allowed(self.prev_target) {return self.take(self.fold(m));}
        let mut folded = self.fold(m);
        self.far_run = if folded == m {0} else {self.far_run + 1};
        if self.far_run >= OCTAVE_FRAMES {
            let octaves = libm::round(m - folded);
            self.m_slow += octaves;
            self.last_pitch += octaves;
            self.prev_target += octaves as i32;
            self.rival = -1;
            self.left_note = -1;
            self.far_run = 0;
            folded = m;
        }
        self.m_slow += (folded - self.m_slow) * self.note_alpha;
        self.wobble *= RETURN_FADE;
        self.held = self.held.saturating_add(1);
        let raw = self.nearest_allowed(folded);
        if raw != self.prev_target {self.rival = raw;}
        if self.rival >= 0 && libm::fabs(folded - self.last_pitch) < SETTLED_SEMITONES {
            let (stay, go) = (folded - self.prev_target as f64, folded - self.rival as f64);
            self.evidence = (self.evidence + stay * stay - go * go).max(0.0);
        }
        self.last_pitch = folded;
        if raw != self.prev_target && self.evidence >= EVIDENCE + self.wobble {
            if raw == self.left_note && self.held < RETURN_FRAMES {self.wobble = RETURN_EVIDENCE;}
            self.left_note = self.prev_target;
            return self.take(folded);
        }
        self.prev_target
    }

    /// Takes the nearest note and starts to count again.
    fn take(&mut self, m: f64) -> i32 {
        self.m_slow = m;
        self.last_pitch = m;
        self.rival = -1;
        self.evidence = 0.0;
        self.held = 0;
        self.far_run = 0;
        self.prev_target = self.nearest_allowed(m);
        self.prev_target
    }

    /// Whole octaves up or down, until the pitch is at most half an octave away from the sung centre.
    fn fold(&self, m: f64) -> f64 {
        let mut folded = m;
        while folded - self.m_slow > 6.0 {folded -= 12.0;}
        while folded - self.m_slow < -6.0 {folded += 12.0;}
        folded
    }

    fn retune_to_tau(retune: f64) -> f64 {
        TAU_SLOW_SECONDS * libm::pow(TAU_FAST_SECONDS / TAU_SLOW_SECONDS, retune)
    }

    fn allowed(&self, note: i32) -> bool {
        let pitch_class = ((note % 12) + 12) % 12;
        let relative = ((pitch_class - self.key) % 12 + 12) % 12;
        (self.mask >> relative) & 1 == 1
    }

    fn nearest_allowed(&self, m: f64) -> i32 {
        let base = libm::round(m) as i32;
        let mut best = i32::MIN;
        let mut best_distance = f64::INFINITY;
        for candidate in (base - SEARCH_SEMITONES)..=(base + SEARCH_SEMITONES) {
            if !self.allowed(candidate) {continue}
            let distance = libm::fabs(m - candidate as f64);
            if distance < best_distance - 1.0e-6 {
                best = candidate;
                best_distance = distance;
            } else if libm::fabs(distance - best_distance) <= 1.0e-6 && candidate == self.prev_target {
                best = candidate;
                best_distance = distance;
            }
        }
        best
    }

    /// How far the correction should go now for the law of `set_natural`.
    fn natural_pull(&self, target: i32) -> f64 {
        let off = target as f64 - self.centre;
        let side = if off > 0.0 {-1} else {1};
        // Half of the way to the next note that is free, on the side of the voice.
        let half = 0.5 * (1..12).find(|step| self.allowed(target + side * step)).unwrap_or(12) as f64;
        let far = libm::fabs(off) / half;
        // Right after a leap the note is not sure: a pitch near the middle waits for a moment, also at full strength.
        let sure = self.natural * (1.0 - 0.5 * self.quick);
        let start = 0.5 + 0.5 * sure;
        let near_middle = math::clamp((far - start) / (1.0 - start).max(0.01), 0.0, 1.0);
        let fade = near_middle * near_middle * (3.0 - 2.0 * near_middle) * (2.0 - 2.0 * sure).min(1.0);
        self.natural * math::clamp(off, -half, half) * (1.0 - fade)
    }

    fn push(&mut self, decimated: f32) {
        self.ring[(self.write & RING_MASK) as usize] = decimated;
        self.write = self.write.wrapping_add(1);
        if !self.filled && self.write as usize >= SPAN {self.filled = true}
        self.hop_count += 1;
        if self.hop_count >= HOP {
            self.hop_count -= HOP;
            if self.filled {self.frame()}
        }
    }

    fn frame(&mut self) {
        // LabBand: the newest sample comes first. YIN compares its first WINDOW samples with older ones, so it hears
        // the note that is sung now, up to 10ms earlier than with the oldest sample first.
        for index in 0..SPAN {
            self.scratch[index] = self.ring[(self.write.wrapping_sub(index as u32 + 1) & RING_MASK) as usize];
        }
        let mut energy = 0.0f64;
        for index in 0..SPAN {
            let sample = self.scratch[index] as f64;
            energy += sample * sample;
        }
        let rms = libm::sqrt(energy / SPAN as f64);
        // below the floor the frame is unvoiced whatever YIN would find: skip the O(WINDOW × TAU_MAX) pass
        let mut period = 0.0;
        let (in_band, clarity, f0) = if rms > RMS_FLOOR {
            let (found, clarity) = self.detector.find(&self.scratch, WINDOW, self.tau_min, TAU_MAX, YIN_THRESHOLD, self.known, self.sure, if self.engaged {self.last_period} else {0.0});
            period = found;
            let f0 = self.detect_rate / period;
            self.last_f0 = f0;
            (f0.is_finite() && f0 >= F0_MIN_HZ && f0 <= F0_MAX_HZ, clarity, f0)
        } else {
            (false, 1.0, 0.0)
        };
        self.frame_voiced = in_band && clarity < TUNER_CLARITY_MAX;
        // LabBand: a note that goes on needs less. A soft or noisy voice lost its tuning in the middle of a note.
        let old = libm::fabs(period - self.known) < self.known * SAME;
        let voiced = in_band && clarity < if old {KEEP} else {CLARITY_MAX};
        if voiced {
            self.same = if libm::fabs(period - self.last_period) < self.last_period * SAME {self.same + 1} else {0};
            self.last_period = period;
            self.sure = clarity < DEEP || old && self.sure;
            if old || self.sure || self.same >= SURE_FRAMES {self.known = period;}
        }
        // LabBand: an unclear frame inside of a voice (a consonant, a quick glide, the end of a word) keeps all of the correction. Without its
        // vibrato part the sound fell back to the sung pitch for a moment, by up to 1.6 semitones, once in a second.
        let mut deviation_now = self.deviation_ring[(self.deviation_head + DEVIATION_RING - 1) % DEVIATION_RING];
        if voiced {
            self.voiced_run += 1;
            let gap = core::mem::take(&mut self.hangover) > 0;
            let debounce = if self.hardness >= HARD_ONSET_HARDNESS && self.ease == 0.0 {1} else {VOICED_DEBOUNCE};
            if !self.engaged && self.voiced_run >= debounce {
                self.engaged = true;
                self.prev_target = -1; // decide() re-seeds m_slow from the first engaged pitch
            }
            if self.engaged {
                let fresh = self.prev_target < 0;
                let m = MIDI_REF + 12.0 * libm::log2(f0 / A4_HZ);
                let folded = if fresh {m} else {self.fold(m)};
                // How much nearer the pitch is to another note.
                let away = |target: i32| libm::fabs(folded - target as f64) - libm::fabs(folded - self.nearest_allowed(folded) as f64);
                // LabBand: the voice went on to another note while its pitch was not clear. The old note pulls it back no more (it did, by up to
                // 2 semitones for 10 to 20 ms), and the new one comes as soon as the pitch stands. So it is too when the voice glides a whole
                // semitone past the old note: in a room with an echo a new syllable begins with such a glide and not with a jump.
                self.gone = !fresh && away(self.prev_target) > LEFT_SEMITONES && (self.gone || away(self.prev_target) > JUMP_SEMITONES || libm::fabs(folded - self.heard) > if gap {LEFT_SEMITONES} else {JUMP_SEMITONES});
                let target = if self.gone && libm::fabs(folded - self.last_pitch) < SETTLED_SEMITONES {self.gone = false; self.take(folded)} else {self.decide(m)};
                let folded = self.fold(m);
                // The note path carries ONLY the note offset (target vs the sung centre); it is glided by
                // retune and rounded by smooth below — their cascade makes note changes S-curved, not
                // stepped. The vibrato deviation is handled on a SEPARATE path (ring + flatten, after the
                // filters) so neither knob can low-pass the anti-vibrato modulation away.
                if !self.gone {
                    deviation_now = math::clamp(folded - self.m_slow, -FLATTEN_MAX_DEVIATION, FLATTEN_MAX_DEVIATION);
                    self.note_target = target as f64 - self.m_slow;
                }
                // `set_ease` hears the pitch one frame late, as BandLab does: then as much of a vibrato stays. A step is no vibrato.
                let pitch = if fresh || libm::fabs(folded - self.heard) > SETTLED_SEMITONES {folded} else {self.heard};
                // While the voice is on its way to another note, the old note pulls no more: in 15 ms it pulled the sound up to 20 cents away.
                let away = libm::fabs(folded - target as f64) - libm::fabs(folded - self.nearest_allowed(folded) as f64);
                if self.natural > 0.0 {
                    // The more the voice is on its way to another note, the less the old note pulls.
                    let leaves = math::clamp(away / LEFT_SEMITONES - 1.0, 0.0, 1.0);
                    // A new word, or an octave up or down: the centre starts there.
                    let anew = fresh || libm::fabs(folded - self.centre) > OCTAVE_CLAMP_SEMITONES;
                    self.quick = if anew {1.0} else {(self.quick * libm::exp(-self.frame_seconds / QUICK_FADE_SECONDS)).max(leaves)};
                    let tau = CENTRE_TAU_SECONDS * (1.0 - self.quick) + 1.0e-4;
                    self.centre += (folded - self.centre) * (1.0 - libm::exp(-self.frame_seconds / tau));
                    self.pull = self.natural_pull(target) * (1.0 - leaves);
                    self.room = target as f64 - folded;
                }
                if away <= LEFT_SEMITONES {self.off_note = math::clamp(target as f64 - pitch, -OCTAVE_CLAMP_SEMITONES, OCTAVE_CLAMP_SEMITONES);}
                self.heard = folded;
                // The shifter's analysis period tracks the INSTANTANEOUS pitch (folded into the centre's
                // octave to drop detector slips), so grains sit on the real waveform periods even under
                // vibrato/slides — the smoothed centre would misplace them and smear the overlap-add.
                // LabBand: after a jump down of more than half an octave the fold is an octave too high for OCTAVE_FRAMES.
                // Grains of half a period make a croak, grains of two periods do not: so the longer period counts.
                let hz = A4_HZ * libm::exp2((folded.min(m) - MIDI_REF) / 12.0);
                self.inst_period = self.detect_rate * DECIMATION as f64 / hz;
            }
        } else {
            self.voiced_run = 0;
            if self.engaged {
                self.hangover += 1;
                if self.hangover > HANGOVER_FRAMES {self.engaged = false;}
            }
            if !self.engaged {self.note_target = 0.0; self.off_note = 0.0; self.pull = 0.0; deviation_now = 0.0; self.known = 0.0;}
        }
        // Retune glides the note offset on note changes; smooth then damps the whole correction so the
        // ratio stays steady; finally clamp to keep the pitch inside the current octave.
        let retune_alpha = math::clamp(1.0 - libm::exp(-self.frame_seconds / self.retune_tau), 0.0, 1.0);
        self.note_glide += (self.note_target - self.note_glide) * retune_alpha;
        let smooth_tau = (self.smooth * self.smooth * SMOOTH_MAX_TAU_SECONDS).max(DECLICK_MIN_TAU_SECONDS);
        let smooth_alpha = math::clamp(1.0 - libm::exp(-self.frame_seconds / smooth_tau), 0.0, 1.0);
        self.correction += (self.note_glide - self.correction) * smooth_alpha;
        self.correction = math::clamp(self.correction, -OCTAVE_CLAMP_SEMITONES, OCTAVE_CLAMP_SEMITONES);
        if self.note_target == 0.0 && libm::fabs(self.correction) < SMOOTHED_SNAP_EPSILON {
            self.note_glide = 0.0;
            self.correction = 0.0;
        }
        // Vibrato-flatten path: scaled by hardness, delayed to meet the shifter's output timing, applied
        // outside the one-poles (see FLATTEN_DELAY_FRAMES).
        self.deviation_ring[self.deviation_head] = deviation_now;
        self.deviation_head = (self.deviation_head + 1) % DEVIATION_RING;
        let delayed = self.deviation_ring[(self.deviation_head + DEVIATION_RING - 1 - self.flatten_delay) % DEVIATION_RING];
        // The flatten cancels VIBRATO only: while the glide is still travelling to a new note the
        // deviation is transition, not vibrato, and chasing it fights the retune (measured: step settle
        // WORSENED with higher retune). Fade the flatten in with glide settledness instead.
        let settle = 1.0 - math::clamp(libm::fabs(self.note_target - self.note_glide) / 0.5, 0.0, 1.0);
        self.flatten = self.hardness * delayed * settle;
        // The law of `set_ease`. After a silence it starts at 0 again: a phrase starts on the sung pitch and goes to the note.
        let tau = if self.engaged {self.ease.max(self.retune_tau + smooth_tau)} else {DECLICK_MIN_TAU_SECONDS};
        self.eased += (self.off_note - self.eased) * (1.0 - libm::exp(-self.frame_seconds / tau));
        if self.eased * self.off_note > 0.0 && libm::fabs(self.eased) > libm::fabs(self.off_note) {self.eased = self.off_note;}
        if self.natural > 0.0 {
            // Two halves make a soft curve: it starts and ends slowly.
            let slow = GLIDE_TAU_SECONDS + EASY_TAU_SECONDS * (1.0 - self.natural);
            let tau = if self.engaged {slow + (QUICK_TAU_SECONDS - slow) * self.quick} else {DECLICK_MIN_TAU_SECONDS};
            let alpha = 1.0 - libm::exp(-self.frame_seconds / tau);
            self.glide[0] += (self.pull - self.glide[0]) * alpha;
            self.glide[1] += (self.glide[0] - self.glide[1]) * alpha;
            // The voice comes to the new note by itself: the correction does not push it past.
            for part in &mut self.glide {
                if self.quick > 0.2 && *part * self.room > 0.0 && libm::fabs(*part) > libm::fabs(self.room) {*part = self.room;}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    extern crate alloc;
    use super::*;
    use math::PI;
    use alloc::boxed::Box;
    use alloc::vec;
    use alloc::vec::Vec;

    fn make(sample_rate: f32) -> Box<Autotune> {
        let mut core: Box<Autotune> = unsafe { Box::new(core::mem::zeroed()) };
        core.prepare(sample_rate);
        core
    }

    fn feed_sine(core: &mut Autotune, frequency: f32, sample_rate: f32, frames: usize) {
        let samples: Vec<f32> = (0..frames)
            .map(|index| 0.5 * libm::sinf(2.0 * PI * frequency * index as f32 / sample_rate))
            .collect();
        core.feed(&samples, &samples, 0, frames);
    }

    #[test]
    fn masks_match_their_interval_lists() {
        let intervals: [&[i32]; 8] = [
            &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
            &[0, 2, 4, 5, 7, 9, 11],
            &[0, 2, 3, 5, 7, 8, 10],
            &[0, 2, 4, 7, 9],
            &[0, 3, 5, 7, 10],
            &[0, 3, 5, 6, 7, 10],
            &[0, 2, 3, 5, 7, 9, 10],
            &[0, 2, 4, 5, 7, 9, 10],
        ];
        for (scale, list) in intervals.iter().enumerate() {
            for pitch_class in 0..12 {
                let expected = list.contains(&pitch_class);
                let actual = (SCALE_MASKS[scale] >> pitch_class) & 1 == 1;
                assert_eq!(actual, expected, "scale {scale} pc {pitch_class}");
            }
        }
    }

    #[test]
    fn golden_decision_sequence() {
        // Golden fixture pinning the note-decision behavior against regressions.
        // (1) NOTE STABILITY: a vibrato whose instantaneous pitch crosses the C/C# boundary (60.5) must
        // NOT flip the note — the sung centre (60.3) sits below the boundary, so the target holds at C(60).
        let mut core = make(48_000.0);
        core.set_key(0);
        core.set_scale(0); // chromatic: every semitone allowed, so the boundary is purely the 0.5 mark
        let vibrato = [60.3, 60.8, 59.9, 60.8, 59.9, 60.8, 59.9, 60.8, 59.9, 60.8, 59.9, 60.8];
        for m in vibrato {
            assert_eq!(core.decide(m), 60, "vibrato must not flip the note (m {m})");
        }
        // (2) REAL NOTE CHANGE: a sustained move to 64 eventually re-targets (the smoothing tracks it).
        let mut moved = 60;
        for _ in 0..200 {moved = core.decide(64.0);}
        assert_eq!(moved, 64, "a sustained pitch move re-targets");
        // (3) EXACT TIE breaks to the lower note (deterministic across engines).
        let mut tie = make(48_000.0);
        tie.set_key(0);
        tie.set_scale(1);
        assert_eq!(tie.decide(61.0), 60, "exact tie breaks to the lower note");
    }

    #[test]
    fn a_clear_note_change_takes_two_frames() {
        // Frame 1 still holds (it may be a blip of the detector), frame 2 decides (~11ms).
        let mut core = make(48_000.0);
        core.set_key(0);
        core.set_scale(0);
        for _ in 0..50 {core.decide(60.0);}
        assert_eq!(core.decide(64.0), 60, "first frame of a move holds the old note");
        assert_eq!(core.decide(64.0), 64, "second frame re-targets");
    }

    #[test]
    fn a_step_of_a_semitone_is_quick_and_vibrato_does_not_flip() {
        for scale in [0, 1] {
            // E to F, 30 cents too low: the old centre needed ~230ms.
            let mut step = make(48_000.0);
            step.set_scale(scale);
            for _ in 0..100 {step.decide(64.0);}
            let frames = (1..100).find(|_| step.decide(64.7) == 65).unwrap();
            assert!(frames <= 12, "scale {scale}: {frames} frames for a semitone");
            // One second to settle, then vibrato of +-75 cents around E.
            let mut wide = make(48_000.0);
            wide.set_scale(scale);
            let notes: Vec<i32> = (0..750).map(|k| wide.decide(64.0 + 0.75 * libm::sin(2.0 * core::f64::consts::PI * 5.5 * k as f64 * 256.0 / 48_000.0))).collect();
            let changes = notes[190..].windows(2).filter(|w| w[0] != w[1]).count();
            assert!(changes <= 2, "scale {scale}: {changes} note changes in 3 s of vibrato");
        }
    }

    #[test]
    fn a_long_jump_ends_in_its_own_octave_and_a_slip_does_not() {
        let mut core = make(48_000.0);
        core.set_scale(1);
        for _ in 0..100 {core.decide(48.0);}
        for _ in 0..9 {assert_eq!(core.decide(60.0), 48, "a slip of the detector");}
        assert_eq!(core.decide(48.0), 48);
        let mut note = 48;
        for _ in 0..30 {note = core.decide(57.0);}
        assert_eq!(note, 57, "nine semitones up");
    }

    #[test]
    fn small_moves_change_the_note_late() {
        // Drifts inside the vibrato-sized band must NOT count at once, so vibrato/embellishments
        // cannot flip the target early.
        let mut core = make(48_000.0);
        core.set_key(0);
        core.set_scale(0);
        for _ in 0..50 {core.decide(60.0);}
        let mut early = 60;
        for _ in 0..5 {early = core.decide(60.65);}
        assert_eq!(early, 60, "a small move must not change the note at once");
        let mut settled = 60;
        for _ in 0..200 {settled = core.decide(60.65);}
        assert_eq!(settled, 61, "a sustained drift still changes the note");
    }

    #[test]
    fn a_note_change_visits_no_other_note() {
        // Across the whole transition only the old and the new note may ever appear.
        let mut core = make(48_000.0);
        core.set_key(0);
        core.set_scale(0);
        for _ in 0..50 {core.decide(60.0);}
        for _ in 0..20 {
            let target = core.decide(64.02);
            assert!(target == 60 || target == 64, "transition visited a wrong note: {target}");
        }
        assert_eq!(core.decide(64.02), 64, "the transition settles on the sung note");
    }

    #[test]
    fn smooth_zero_declicks_the_correction_step() {
        // The declick floor: even at smooth 0 / retune 1 no single control frame may carry most of a
        // correction step — a raw step renders as discontinuous PSOLA grain spacing (harsh attack).
        // 233Hz (~58.03) in C major-pentatonic targets A(57): a ~1 st correction engages from zero.
        let sample_rate = 48_000.0;
        let mut core = make(sample_rate);
        core.set_key(0);
        core.set_scale(3);
        core.set_retune(1.0);
        core.set_smooth(0.0);
        let frames = 24_000usize;
        let samples: Vec<f32> = (0..frames)
            .map(|index| 0.5 * libm::sinf(2.0 * PI * 233.0 * index as f32 / sample_rate))
            .collect();
        let mut previous = 0.0f32;
        let mut max_delta = 0.0f32;
        let mut offset = 0usize;
        while offset < frames {
            let end = core::cmp::min(offset + 128, frames);
            core.feed(&samples, &samples, offset, end);
            let now = core.current_semitones();
            let delta = libm::fabsf(now - previous);
            if delta > max_delta {max_delta = delta;}
            previous = now;
            offset = end;
        }
        let settled = libm::fabsf(core.current_semitones());
        assert!(settled > 0.8, "sanity: a ~1 st correction engaged (got {settled})");
        assert!(max_delta < 0.8 * settled,
            "no single frame may step most of the correction (max {max_delta}, settled {settled})");
    }

    /// The notes `steps` of `seconds` each, sung by a voice of pulses with the formants `vowel`. `creak` = how much louder each second pulse is,
    /// `room` = how loud the echo is. Gives how often the ear jumps, and the part of the time in percent in which it is far beside the voice.
    fn ear(base: f32, steps: &[i32], seconds: f32, vowel: [f32; 3], creak: f32, room: f32) -> (i32, f32) {
        let (mut dry, mut sung) = (vec![], vec![]);
        let (mut phase, mut pulse, mut state) = (0.0f32, 1.0f32, [[0.0f32; 2]; 3]);
        let frames = (seconds * 48_000.0) as usize;
        for &step in steps {
            for at in 0..frames + 480 {
                let hertz = base * libm::powf(2.0, step as f32 / 12.0) * (0.985 + 0.035 * at as f32 / frames as f32);
                phase += hertz / 48_000.0;
                let mut x = 0.0;
                if phase >= 1.0 {
                    phase -= 1.0;
                    pulse = -pulse;
                    x = if at < frames {1.0 + pulse * creak} else {0.0};
                }
                let mut sum = 0.0;
                for (last, (hz, wide, loud)) in state.iter_mut().zip([(vowel[0], 90.0, 1.0), (vowel[1], 110.0, 0.7), (vowel[2], 160.0, 0.4)]) {
                    let r = libm::expf(-PI * wide / 48_000.0);
                    *last = [x * loud + 2.0 * r * libm::cosf(2.0 * PI * hz / 48_000.0) * last[0] - r * r * last[1], last[0]];
                    sum += last[0];
                }
                dry.push(sum * 0.05);
                sung.push(if at < frames {hertz} else {0.0});
            }
        }
        // Four echoes that run round, and two filters that make them dense.
        let mut late = vec![0.0f32; dry.len()];
        for delay in [1687, 1601, 2053, 2251] {
            let mut ring = dry.clone();
            for at in 0..dry.len() {
                if at >= delay {ring[at] += ring[at - delay] * 0.8;}
                late[at] += ring[at] * 0.25;
            }
        }
        for delay in [347, 113] {
            let mut ring = vec![0.0f32; dry.len()];
            for at in 0..dry.len() {
                let back = if at < delay {0.0} else {ring[at - delay]};
                ring[at] = late[at] + back * 0.7;
                late[at] = back - ring[at] * 0.7;
            }
        }
        let wet: Vec<f32> = dry.iter().zip(&late).map(|(dry, late)| dry + late * room).collect();
        let mut core = make(48_000.0);
        let (mut jumps, mut all, mut wrong, mut before) = (0, 0, 0, 0.0f32);
        for at in (0..wet.len() - 64).step_by(64) {
            core.feed(&wet[at..], &wet[at..], 0, 64);
            // The ear hears the middle of its window, 10 ms ago.
            let hertz = sung[at.saturating_sub(480)];
            if at < 9600 || hertz == 0.0 || !core.is_tuning() {before = 0.0; continue;}
            let period = core.current_period_samples();
            all += 1;
            wrong += (libm::fabsf(libm::log2f(48_000.0 / period / hertz)) > 0.25) as i32;
            jumps += (before > 0.0 && libm::fabsf(libm::log2f(period / before)) > 0.4) as i32;
            before = period;
        }
        assert!(all > 1000, "the ear finds a voice");
        (jumps, 100.0 * wrong as f32 / all as f32)
    }

    #[test]
    fn a_creaky_voice_and_a_high_voice_keep_their_octave() {
        for (base, creak) in [(135.0, 0.1), (170.0, 0.1), (210.0, 0.1), (260.0, 0.1), (210.0, 0.0), (260.0, 0.0)] {
            let (_, wrong) = ear(base, &[0, 2, 4, 5, 7, 5, 4, 2], 0.4, [650.0, 1100.0, 2600.0], creak, 0.0);
            assert!(wrong < 4.0, "{base} Hz with creak {creak}: an octave beside the voice for {wrong} % of the time");
        }
    }

    #[test]
    fn the_ear_does_not_jump_in_a_room() {
        let mut all = 0;
        for room in [0.6, 0.8] {
            for base in 0..14 {
                all += ear(80.0 * libm::powf(2.0, base as f32 / 6.0), &[0, 2, 4, 5, 7, 9, 11, 12, 7, 3], 0.2, [480.0, 850.0, 2500.0], 0.0, room).0;
            }
        }
        assert!(all < 80, "{all} jumps");
    }

    #[test]
    fn hard_retune_engages_after_a_single_voiced_frame() {
        // Hard mode halves the engage debounce: after exactly one detection frame the hard core is
        // engaged while the default core still waits for its second frame. The first frame fires at
        // decimated push 1024 (first HOP multiple past SPAN) = native sample 2048.
        let sample_rate = 48_000.0;
        let mut hard = make(sample_rate);
        hard.set_retune(1.0);
        let mut natural = make(sample_rate);
        natural.set_retune(0.5);
        feed_sine(&mut hard, 220.0, sample_rate, 2100);
        feed_sine(&mut natural, 220.0, sample_rate, 2100);
        assert!(hard.probe().2, "hard retune engages on the first voiced frame");
        assert!(!natural.probe().2, "default debounce still waits for the second frame");
        let mut natural = make(sample_rate);
        natural.set_retune(0.5);
        feed_sine(&mut natural, 220.0, sample_rate, 2400);
        assert!(natural.probe().2, "default engages on the second frame");
    }

    #[test]
    fn every_scale_snaps_to_the_nearest_allowed_note() {
        // Property check over ALL 8 scales x 12 keys x a pitch sweep: a fresh decision (no held note,
        // so no hysteresis) must land on a note of the scale, and no other allowed note may be nearer.
        for scale in 0..8i32 {
            for key in 0..12i32 {
                let mask = SCALE_MASKS[scale as usize];
                let allowed = |note: i32| {
                    let pitch_class = ((note % 12) + 12) % 12;
                    let relative = ((pitch_class - key) % 12 + 12) % 12;
                    (mask >> relative) & 1 == 1
                };
                let mut m = 55.0f64;
                while m <= 67.0 {
                    let mut core = make(48_000.0);
                    core.set_key(key);
                    core.set_scale(scale);
                    let target = core.decide(m);
                    assert!(allowed(target), "scale {scale} key {key} m {m:.2}: target {target} not in scale");
                    let distance = libm::fabs(m - target as f64);
                    for candidate in (target - 12)..=(target + 12) {
                        if allowed(candidate) {
                            assert!(distance <= libm::fabs(m - candidate as f64) + 1.0e-9,
                                "scale {scale} key {key} m {m:.2}: chose {target} (d {distance:.3}) but {candidate} is nearer");
                        }
                    }
                    m += 0.13;
                }
            }
        }
    }

    #[test]
    fn chromatic_snaps_to_the_nearest_semitone() {
        // Once the sung pitch stays past the 50-cent midpoint the target must be the nearest semitone.
        let mut chromatic = make(48_000.0);
        chromatic.set_key(0);
        chromatic.set_scale(0);
        for _ in 0..50 {chromatic.decide(60.2);}
        let mut target = 60;
        for _ in 0..200 {target = chromatic.decide(60.6);}
        assert_eq!(target, 61, "chromatic must re-target the nearest semitone past the midpoint");
        // The same in a scale: E(64)/F(65) in C major are also 100 cents apart.
        let mut major = make(48_000.0);
        major.set_key(0);
        major.set_scale(1);
        for _ in 0..50 {major.decide(64.2);}
        let mut held = 64;
        for _ in 0..200 {held = major.decide(64.6);}
        assert_eq!(held, 65, "diatonic goes to the nearest note too");
    }

    #[test]
    fn flat_tone_is_pulled_up_to_the_scale_note() {
        let sample_rate = 48_000.0;
        let mut core = make(sample_rate);
        core.set_key(9);
        core.set_scale(1);
        core.set_retune(1.0);
        feed_sine(&mut core, 430.0, sample_rate, 48_000);
        let correction = core.current_semitones();
        assert!((0.3..=0.5).contains(&correction), "expected ~+0.4 st, got {correction}");
    }

    #[test]
    fn off_scale_note_snaps_to_the_nearest_degree() {
        let sample_rate = 48_000.0;
        let mut core = make(sample_rate);
        core.set_key(0);
        core.set_scale(1);
        core.set_retune(1.0);
        feed_sine(&mut core, 550.0, sample_rate, 48_000);
        let correction = core.current_semitones();
        assert!((-1.05..=-0.65).contains(&correction), "expected ~-0.86 st, got {correction}");
    }

    #[test]
    fn unvoiced_input_leaves_only_the_shift() {
        let sample_rate = 48_000.0;
        let mut core = make(sample_rate);
        let mut state = 0x12345678u32;
        let noise: Vec<f32> = (0..48_000)
            .map(|_| {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                (state >> 8) as f32 / 8388608.0 * 0.3 - 0.3
            })
            .collect();
        core.feed(&noise, &noise, 0, noise.len());
        assert_eq!(core.current_semitones(), 0.0, "noise must not produce a correction");
        core.set_shift(3.0);
        assert_eq!(core.current_semitones(), 3.0, "shift passes through on unvoiced input");
    }

    #[test]
    fn amount_zero_is_exactly_transparent() {
        let sample_rate = 48_000.0;
        let mut core = make(sample_rate);
        core.set_amount(0.0);
        feed_sine(&mut core, 430.0, sample_rate, 24_000);
        assert_eq!(core.current_semitones(), 0.0, "amount 0 must yield exactly 0 semitones");
    }

    #[test]
    fn amount_is_square_law_tapered() {
        let sample_rate = 48_000.0;
        let correction_at = |amount: f32| -> f64 {
            let mut core = make(sample_rate);
            core.set_key(0);
            core.set_scale(1);
            core.set_retune(1.0);
            core.set_amount(amount);
            feed_sine(&mut core, 550.0, sample_rate, 48_000);
            core.current_semitones() as f64
        };
        let full = correction_at(1.0);
        let ratio = correction_at(0.5) / full;
        assert!((ratio - 0.25).abs() < 0.03, "amount 0.5 must apply ~1/4 the correction (square law), got {ratio:.3} (full {full:.3})");
    }

    // Run with: cargo test -p dsp diagnose_quality -- --ignored --nocapture
    #[test]
    #[ignore]
    fn diagnose_quality() {
        let sample_rate = 48_000.0f32;
        let seconds = 1.0f32;
        let frames = (sample_rate * seconds) as usize;
        // A harmonic-rich (sawtooth-ish) tone ~32 cents flat of A3 (220 Hz), with 5.5 Hz / ±34 cent vibrato.
        let mut phase = 0.0f64;
        let mut input = vec![0.0f32; frames];
        for index in 0..frames {
            let t = index as f64 / sample_rate as f64;
            let f0 = 216.0 * (1.0 + 0.02 * libm::sin(2.0 * core::f64::consts::PI * 5.5 * t));
            phase += 2.0 * core::f64::consts::PI * f0 / sample_rate as f64;
            let mut sample = 0.0f64;
            for harmonic in 1..=8 {
                sample += libm::sin(harmonic as f64 * phase) / harmonic as f64;
            }
            input[index] = (sample * 0.35) as f32;
        }
        std::eprintln!("--- AUTOTUNE DIAGNOSIS (216Hz sawtooth ±34c vibrato @5.5Hz, A major, amount=1, retune=0.5) ---");
        std::eprintln!("SPEED-WOBBLE = RMS frame-to-frame change of the shift ratio (cents/frame). Higher = more");
        std::eprintln!("audible 'speeding up and down'. It should DROP as smooth rises, and max |correction| stays <=6.\n");
        for smooth in [0.0f32, 0.3, 0.6, 1.0] {
            let mut core: Box<Autotune> = unsafe { Box::new(core::mem::zeroed()) };
            core.prepare(sample_rate);
            core.set_key(9);
            core.set_scale(1);
            core.set_amount(1.0);
            core.set_retune(0.5);
            core.set_smooth(smooth);
            let mut semis_trace: Vec<f64> = Vec::new();
            let mut flips = 0usize;
            let mut prev_target = -1i32;
            let mut offset = 0usize;
            while offset < frames {
                let end = core::cmp::min(offset + 128, frames);
                core.feed(&input, &input, offset, end);
                let (_f0, target, engaged) = core.probe();
                if engaged && offset >= frames / 4 {
                    semis_trace.push(core.current_semitones() as f64);
                    if target != prev_target && prev_target >= 0 {flips += 1;}
                    prev_target = target;
                }
                offset = end;
            }
            let deltas: Vec<f64> = semis_trace.windows(2).map(|pair| 100.0 * (pair[1] - pair[0])).collect();
            let speed_rms = libm::sqrt(deltas.iter().map(|d| d * d).sum::<f64>() / deltas.len().max(1) as f64);
            let max_abs = semis_trace.iter().fold(0.0f64, |acc, v| acc.max(libm::fabs(*v)));
            std::eprintln!("smooth={smooth:.1}: speed-wobble {speed_rms:>5.2} cents/frame, max |correction| {max_abs:.2} st, note-flips {flips}");
        }
    }

    #[test]
    fn hard_retune_flattens_vibrato_soft_keeps_it() {
        // A vibrato tone: at hardness≈1 (retune 1) the correction chases the wobble to pin the pitch onto
        // the grid, so current_semitones swings with it; at hardness 0 (retune 0) the correction is steady
        // and the vibrato passes through untouched. Measure the swing (std of the commanded semitones).
        let sample_rate = 48_000.0f32;
        let frames = 48_000usize;
        let mut phase = 0.0f64;
        let mut input = vec![0.0f32; frames];
        for index in 0..frames {
            let t = index as f64 / sample_rate as f64;
            let f0 = 220.0 * libm::pow(2.0, 0.025 * libm::sin(2.0 * core::f64::consts::PI * 5.5 * t)); // ±30 cents
            phase += 2.0 * core::f64::consts::PI * f0 / sample_rate as f64;
            let sample: f64 = (1..=6).map(|harmonic| libm::sin(harmonic as f64 * phase) / harmonic as f64).sum();
            input[index] = (sample * 0.3) as f32;
        }
        let swing = |retune: f32| -> f64 {
            let mut core = make(sample_rate);
            core.set_key(0);
            core.set_scale(0);
            core.set_amount(1.0);
            core.set_retune(retune);
            core.set_smooth(0.0);
            let mut trace: Vec<f64> = Vec::new();
            let mut offset = 0usize;
            while offset < frames {
                let end = core::cmp::min(offset + 128, frames);
                core.feed(&input, &input, offset, end);
                if offset >= frames / 2 {trace.push(core.current_semitones() as f64);}
                offset = end;
            }
            let mean = trace.iter().sum::<f64>() / trace.len() as f64;
            libm::sqrt(trace.iter().map(|value| (value - mean) * (value - mean)).sum::<f64>() / trace.len() as f64)
        };
        let soft = swing(0.0);
        let hard = swing(1.0);
        assert!(hard > soft * 3.0 + 0.02, "hard retune must chase the vibrato far more than soft (hard {hard:.3}, soft {soft:.3})");
    }

    #[test]
    fn flatten_survives_the_smooth_filter() {
        // The vibrato-flatten path must bypass the smooth one-pole: at retune 1.0 the anti-vibrato swing
        // with smooth 0.6 must stay close to the swing with smooth 0.0. (Before the split, smooth 0.6
        // low-passed the ~5.5Hz modulation to ~28% — vibrato reduction silently stopped working.)
        let sample_rate = 48_000.0f32;
        let frames = 48_000usize;
        let mut phase = 0.0f64;
        let mut input = vec![0.0f32; frames];
        for index in 0..frames {
            let t = index as f64 / sample_rate as f64;
            let f0 = 220.0 * libm::pow(2.0, 0.025 * libm::sin(2.0 * core::f64::consts::PI * 5.5 * t));
            phase += 2.0 * core::f64::consts::PI * f0 / sample_rate as f64;
            let sample: f64 = (1..=6).map(|harmonic| libm::sin(harmonic as f64 * phase) / harmonic as f64).sum();
            input[index] = (sample * 0.3) as f32;
        }
        let swing = |smooth: f32| -> f64 {
            let mut core = make(sample_rate);
            core.set_key(0);
            core.set_scale(0);
            core.set_amount(1.0);
            core.set_retune(1.0);
            core.set_smooth(smooth);
            let mut trace: Vec<f64> = Vec::new();
            let mut offset = 0usize;
            while offset < frames {
                let end = core::cmp::min(offset + 128, frames);
                core.feed(&input, &input, offset, end);
                if offset >= frames / 2 {trace.push(core.current_semitones() as f64);}
                offset = end;
            }
            let mean = trace.iter().sum::<f64>() / trace.len() as f64;
            libm::sqrt(trace.iter().map(|value| (value - mean) * (value - mean)).sum::<f64>() / trace.len() as f64)
        };
        let open = swing(0.0);
        let damped = swing(0.6);
        assert!(damped > open * 0.7, "smooth must not strangle the flatten (open {open:.3}, damped {damped:.3})");
    }

    #[test]
    fn retune_controls_the_glide_speed() {
        let sample_rate = 48_000.0;
        let frames = 12_000;
        let mut fast = make(sample_rate);
        fast.set_key(9);
        fast.set_retune(1.0);
        feed_sine(&mut fast, 430.0, sample_rate, frames);
        let mut slow = make(sample_rate);
        slow.set_key(9);
        slow.set_retune(0.0);
        feed_sine(&mut slow, 430.0, sample_rate, frames);
        assert!(fast.current_semitones() > 0.3, "fast retune should have converged, got {}", fast.current_semitones());
        assert!(slow.current_semitones() < 0.3, "slow retune should lag, got {}", slow.current_semitones());
        assert!(slow.current_semitones() > 0.0, "slow retune still moves toward the target");
    }
}
