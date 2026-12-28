//! A real-time streaming TD-PSOLA (Time-Domain Pitch-Synchronous Overlap-Add) pitch shifter. Unlike a
//! granular/doppler resampling shifter (a swept delay line, which sounds like the tape speeding
//! up / down whenever the ratio moves), PSOLA copies whole WAVEFORM PERIODS
//! and overlap-adds them at a new spacing: pitch changes, duration and formants do not, and a moving ratio
//! produces no doppler. This is the quality path for the autotune device.
//!
//! It needs the input's PERIOD (fed from the pitch detector) to place analysis marks, plus the shift ratio.
//! Zero-allocation: all state is fixed arrays. A fixed lookahead latency of `2 * MAX_PERIOD` samples lets
//! every synthesis grain see its full extent before the output is read.

const MAX_PERIOD: i64 = 640; // longest input period handled (~75 Hz at 48k); grains span up to 2x this
const MIN_PERIOD: f64 = 40.0; // shortest (~1200 Hz)
const RING_SIZE: usize = 4096;
const RING_MASK: i64 = (RING_SIZE - 1) as i64;
const LATENCY: i64 = 2 * MAX_PERIOD; // output lags input so a grain's full ±P extent is buffered
pub const LATENCY_FRAMES: u32 = LATENCY as u32;
const MARKS: usize = 64; // recent analysis marks kept for nearest-mark lookup
const MIN_RATIO: f64 = 0.5; // clamp: below this, 2P grains leave gaps in the overlap-add
const MAX_RATIO: f64 = 2.0;
const WINDOW_CACHE: usize = 2 * MAX_PERIOD as usize + 1; // one Hann window over ±MAX_PERIOD

/// LabBand: one voice (mono). All voices of a track hear the same sound, so only the first one looks for the marks
/// (`process`), and the others use them (`follow`).
pub struct Psola {
    ear: Ear,
    output: [f32; RING_SIZE],
    window_sum: [f32; RING_SIZE], // running Σ of grain windows, for amplitude normalisation
    window_cache: [f32; WINDOW_CACHE], // the grain window for `window_half`, rebuilt only when the period changes
    window_half: i64,
    next_synth: f64,
    ratio: f64,
    // LabBand: `bend` reads each grain faster (> 1) or slower, so the formants move too.
    bend: f64,
    // LabBand: nothing to tune (a consonant, a breath, a voice without a clear pitch): the sound goes straight through.
    through: bool,
    join: bool, // the last grain went straight through
    slip: f64, // how far the last grain lay from its place in the input
    piece: [f32; PIECE], // the sound that the present grain reads, and the grain
    grain: [f32; WINDOW_CACHE],
}
struct Ear {
    input: [f32; RING_SIZE],
    marks: [i64; MARKS],
    fine: [f32; MARKS], // the part of a sample between the mark and its true place, -0.5 to 0.5
    born: [i64; MARKS], // the place of the input at which each mark came: a voice that follows may not see it before
    mark_head: usize,
    mark_count: usize,
    write_pos: i64,
    next_analysis: f64,
    period: f64,
    /// Nothing here has a period, so the marks need no search.
    plain: bool,
    // LabBand: the longest half of a grain of this voice; the output lags the input by 2 * reach.
    reach: i64,
}

impl Psola {
    /// Initialise in place (the state is a ~80KB engine-allocated block; a by-value constructor would put
    /// it on the device's small stack).
    pub fn prepare(&mut self, sample_rate: f32) {
        self.ear.period = sample_rate as f64 / 220.0;
        self.ratio = 1.0;
        self.bend = 1.0;
        self.ear.reach = MAX_PERIOD;
        self.reset();
    }

    /// The input's fundamental period in samples (from the detector). Analysis grains are spaced by it.
    pub fn set_period(&mut self, period_samples: f32) {
        self.ear.period = math::clamp(period_samples as f64, MIN_PERIOD, MAX_PERIOD as f64);
    }

    pub fn set_ratio_semitones(&mut self, semitones: f32) {
        self.ratio = math::clamp(libm::exp2(semitones as f64 / 12.0), MIN_RATIO, MAX_RATIO);
    }

    pub fn set_bend(&mut self, bend: f64) { self.bend = math::clamp(bend, MIN_RATIO, MAX_RATIO) }
    /// `true`: the sound goes through as it is, only late. The ratio waits.
    pub fn set_through(&mut self, through: bool) { self.through = through }
    /// `true`: no period in this sound, so nobody has to look for one.
    pub fn set_plain(&mut self, plain: bool) {
        if self.ear.plain && !plain {self.ear.look_back();}
        self.ear.plain = plain;
    }
    /// Call it before the first sound. `period` is the longest half of a grain, at most the default one.
    pub fn set_reach(&mut self, period: u32) { self.ear.reach = (period as i64).clamp(160, MAX_PERIOD); self.reset() }

    pub fn reset(&mut self) {
        self.ear.input.fill(0.0);
        self.output.fill(0.0);
        self.window_sum.fill(0.0);
        self.window_half = 0;
        self.through = false;
        self.slip = 0.0;
        self.join = false;
        self.ear.plain = false;
        self.ear.marks.fill(0);
        self.ear.fine.fill(0.0);
        self.ear.mark_head = 0;
        self.ear.mark_count = 0;
        self.ear.write_pos = 0;
        self.ear.next_analysis = self.ear.reach as f64;
        self.next_synth = self.ear.reach as f64;
    }

    pub fn process(&mut self, input: &[f32], out: &mut [f32], from: usize, to: usize) {
        for index in from..to { self.ear.hear(input[index]) }
        let Self { ear, output, window_sum, window_cache, window_half, next_synth, ratio, bend, through, join, slip, piece, grain } = self;
        let mut voice = Voice { output, window_sum, window_cache, window_half, next_synth, join, slip, piece, grain, ratio: *ratio, bend: *bend, through: *through };
        for index in from..to { out[index] = voice.speak(ear, ear.write_pos - (to - index) as i64 + 1) }
    }

    /// One more voice for the sound that `lead` just heard with the same `from` and `to`.
    pub fn follow(&mut self, lead: &Psola, out: &mut [f32], from: usize, to: usize) {
        let ear = &lead.ear;
        let Self { output, window_sum, window_cache, window_half, next_synth, ratio, bend, through, join, slip, piece, grain, .. } = self;
        let mut voice = Voice { output, window_sum, window_cache, window_half, next_synth, join, slip, piece, grain, ratio: *ratio, bend: *bend, through: *through };
        for index in from..to { out[index] = voice.speak(ear, ear.write_pos - (to - index) as i64 + 1) }
    }
}

impl Ear {
    fn hear(&mut self, sample: f32) {
        self.input[(self.write_pos & RING_MASK) as usize] = sample;
        self.write_pos += 1;
        // Place analysis marks — PITCH-SYNCHRONOUS: advance one period from the PREVIOUS mark, then
        // refine the position by cross-correlation with the previous grain so successive marks sit at
        // the SAME phase of the waveform every period. (The old "loudest sample" anchoring drifted in
        // phase on real vocals → the warble; correlation keeps grains in phase and self-corrects the
        // period estimate.)
        let corr_len = libm::round(self.period) as i64;
        let search = (self.period * 0.25) as i64;
        while self.next_analysis + (corr_len + search) as f64 <= self.write_pos as f64 {
            let expected = libm::round(self.next_analysis) as i64;
            let (mark, fine) = if self.mark_count > 0 && !self.plain {
                let last = (self.mark_head + MARKS - 1) % MARKS;
                let (best, part) = self.refine_by_correlation(self.marks[last], expected, corr_len, search);
                // LabBand: whole samples alone make the voice rough over 1 kHz, because each period jumps by up to half a sample.
                let place = self.fine[last] as f64 + part;
                let whole = libm::round(place);
                (best + whole as i64, (place - whole) as f32)
            } else {
                (expected, 0.0)
            };
            self.marks[self.mark_head] = mark;
            self.fine[self.mark_head] = fine;
            self.born[self.mark_head] = self.write_pos;
            self.mark_head = (self.mark_head + 1) % MARKS;
            if self.mark_count < MARKS {self.mark_count += 1;}
            self.next_analysis = mark as f64 + fine as f64 + self.period;
        }
    }

    /// A note starts. The marks of the sound that waits for a grain came without a search and with a guess for the period. The newest
    /// one stays, and the search goes back from there. Without this the first grains of a word do not fit to each other.
    fn look_back(&mut self) {
        if self.mark_count == 0 {return;}
        let last = self.marks[(self.mark_head + MARKS - 1) % MARKS];
        let period = libm::round(self.period) as i64;
        let search = (self.period * 0.25) as i64;
        let (mut mark, mut count) = (last, 0);
        while mark > self.write_pos - self.reach - period && mark - period - search > 0 && count < MARKS - 1 {
            // The sound after the newest mark can be shorter than a period.
            mark = self.refine_by_correlation(mark, mark - period, period.min(self.write_pos - mark - 1), search).0;
            self.marks[count] = mark;
            count += 1;
        }
        self.marks[count] = last;
        self.fine[..=count].fill(0.0);
        self.born[..=count].fill(self.write_pos);
        self.mark_count = count + 1;
        self.mark_head = (count + 1) % MARKS;
        self.next_analysis = last as f64 + self.period;
    }

    /// `to.len()` samples from place `from` on, in one piece.
    fn copy(&self, from: i64, to: &mut [f32]) {
        let start = (from & RING_MASK) as usize;
        let first = to.len().min(RING_SIZE - start);
        let (a, b) = to.split_at_mut(first);
        a.copy_from_slice(&self.input[start..start + first]);
        b.copy_from_slice(&self.input[..b.len()]);
    }

    /// Refine a mark near `expected` (within ±search) to the lag whose `corr_len`-long segment best
    /// matches the previous grain in waveform SHAPE (correlation normalised by the candidate's energy).
    /// This locks successive marks to the same phase of the pitch period and self-corrects the period
    /// estimate, which is what keeps the overlap-add clean.
    ///
    /// LabBand: this is the largest part of the whole tuner. A quick look at all lags comes first (f32, several samples
    /// at a time), then the exact numbers of the few lags that can win. The result is the same lag, and the part of a
    /// sample between it and the top of the curve.
    fn refine_by_correlation(&self, prev: i64, expected: i64, corr_len: i64, search: i64) -> (i64, f64) {
        let first = (expected - search).max(0);
        let lags = (expected + search - first + 1).max(0) as usize;
        let len = corr_len as usize;
        if lags == 0 {return (expected, 0.0);}
        let (mut reference, mut heard) = ([0.0f32; MAX_PERIOD as usize + 1], [0.0f32; 3 * MAX_PERIOD as usize]);
        let (reference, heard) = (&mut reference[..len], &mut heard[..len + lags]);
        self.copy(prev, reference);
        self.copy(first, heard);
        let mut quick = [0.0f64; MAX_PERIOD as usize];
        let mut energy: f64 = heard[..len].iter().map(|x| *x as f64 * *x as f64).sum();
        let mut top = f64::NEG_INFINITY;
        for lag in 0..lags {
            // 0 = silence. A sum that is almost silence is not sure, so it gets the exact look.
            quick[lag] = if energy > 1.1e-9 {dot(reference, &heard[lag..lag + len]) as f64 / libm::sqrt(energy)} else if energy < 0.9e-9 {0.0} else {f64::INFINITY};
            if quick[lag].is_finite() {top = top.max(quick[lag]);}
            let (gone, new) = (heard[lag] as f64, heard[lag + len] as f64);
            energy += new * new - gone * gone;
        }
        let size = libm::sqrt(reference.iter().map(|x| *x as f64 * *x as f64).sum());
        let limit = top - size * 2.0e-5;
        let (mut best, mut best_score) = (expected, f64::NEG_INFINITY);
        for lag in (0..lags).filter(|lag| quick[*lag] >= limit) {
            let (mut product, mut energy) = (0.0f64, 0.0f64);
            if quick[lag] != 0.0 {for (a, b) in reference.iter().zip(&heard[lag..lag + len]) {
                product += *a as f64 * *b as f64;
                energy += *b as f64 * *b as f64;
            }}
            let score = if energy > 1.0e-9 {product / libm::sqrt(energy)} else {0.0};
            if score > best_score {
                best_score = score;
                best = first + lag as i64;
            }
        }
        let at = (best - first) as usize;
        if at == 0 || at + 1 >= lags {return (best, 0.0);}
        let (a, b, c) = (quick[at - 1], quick[at], quick[at + 1]);
        let curve = a - 2.0 * b + c;
        (best, if curve < 0.0 && curve.is_finite() {math::clamp(0.5 * (a - c) / curve, -0.5, 0.5)} else {0.0})
    }

    /// Silence, or a sound without a start in it: no 2 ms are much louder than the average.
    fn is_even(&self, from: i64, to: i64) -> bool {
        let (mut top, mut sum, mut count) = (0.0f32, 0.0f32, 0.0f32);
        for start in (from..to - 95).step_by(96) {
            let energy: f32 = (start..start + 96).map(|place| self.input[(place & RING_MASK) as usize]).map(|x| x * x).sum();
            top = top.max(energy);
            sum += energy;
            count += 1.0;
        }
        top < 96.0 * 4.0e-6 || top * count < 2.5 * sum
    }

    /// Half of the length of a grain.
    fn half(&self) -> i64 { (libm::round(self.period) as i64).min(self.reach) }

    /// The mark next to `center`, as it was when the input was at `now`.
    fn nearest_mark(&self, center: i64, bend: f64, now: i64) -> f64 {
        let mut best = center as f64;
        let half = self.half() as f64;
        let mut best_distance = i64::MAX;
        for index in 0..self.mark_count {
            let mark = self.marks[index];
            if self.born[index] > now {continue;}
            // A grain that is read faster needs more sound after its mark.
            if mark as f64 + half * bend + 3.0 > now as f64 {continue;}
            let distance = (mark - center).abs();
            if distance < best_distance {
                best_distance = distance;
                best = mark as f64 + self.fine[index] as f64;
            }
        }
        best
    }
}

/// The sum of the products, in parts so that the processor can work on several at a time.
#[inline]
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut sum = [0.0f32; 16];
    let (x, y) = (a.chunks_exact(16), b.chunks_exact(16));
    let rest: f32 = x.remainder().iter().zip(y.remainder()).map(|(p, q)| p * q).sum();
    for (p, q) in x.zip(y) {
        for k in 0..16 {sum[k] = crate::fused(p[k], q[k], sum[k]);}
    }
    sum.iter().sum::<f32>() + rest
}

struct Voice<'a> {
    output: &'a mut [f32; RING_SIZE],
    window_sum: &'a mut [f32; RING_SIZE],
    window_cache: &'a mut [f32; WINDOW_CACHE],
    window_half: &'a mut i64,
    next_synth: &'a mut f64,
    join: &'a mut bool,
    slip: &'a mut f64,
    piece: &'a mut [f32; PIECE],
    grain: &'a mut [f32; WINDOW_CACHE],
    ratio: f64,
    bend: f64,
    through: bool,
}
/// The longest piece of sound that one grain can read.
const PIECE: usize = 2 * (2 * MAX_PERIOD as usize) + 8;
impl Voice<'_> {
    /// The next sample. `now` = so many samples went into the ear.
    #[inline]
    fn speak(&mut self, ear: &Ear, now: i64) -> f32 {
        // Place synthesis grains up to where their full extent is available.
        while *self.next_synth <= (now - ear.reach) as f64 {
            let center = *self.next_synth;
            if self.through {
                *self.join = true;
                // All grains have the same distance from the input, so together they are the input itself.
                *self.slip = libm::round(*self.slip);
                // Back to the exact place, or a deep voice has its consonants up to 14 ms late. The grain before fades out while this one
                // fades in, so there is no click. The sound between the two places gets lost: a "t" in there keeps its shift.
                let (place, slip) = (libm::round(center) as i64, *self.slip as i64);
                if slip != 0 && ear.is_even(place + slip.min(0) - ear.half(), place + slip.max(0) + ear.half()) {*self.slip = 0.0;}
                self.overlap_add(ear, libm::round(center) + *self.slip, libm::round(center), 1.0);
                *self.next_synth += ear.period;
                continue;
            }
            let analysis = ear.nearest_mark(libm::round(center) as i64, self.bend, now);
            // The first tuned grain goes to the place where its mark sounds already. A jump to the mark is a crack at the start of a word.
            if core::mem::take(self.join) {
                let ahead = analysis - center - *self.slip;
                let ahead = if ahead < -1.0 {ahead + ear.period} else {ahead};
                if ahead > 1.0 {
                    self.overlap_add(ear, center + *self.slip, center, 1.0);
                    *self.next_synth += ahead;
                    continue;
                }
            }
            *self.slip = analysis - center;
            self.overlap_add(ear, analysis, center, self.bend);
            *self.next_synth += ear.period / self.ratio;
        }
        // Read (and clear) the finalised output `LATENCY` samples behind the input.
        let read_pos = now - 2 * ear.reach;
        if read_pos < 0 {return 0.0;}
        let read_slot = (read_pos & RING_MASK) as usize;
        let sum = self.window_sum[read_slot];
        let gain = if sum > 1.0e-6 {1.0 / sum} else {0.0};
        let sample = self.output[read_slot] * gain;
        self.output[read_slot] = 0.0;
        self.window_sum[read_slot] = 0.0;
        sample
    }

    /// Overlap-add a Hann-windowed grain (2*period long, centred on the analysis mark) into the output at
    /// `center`, accumulating the window into `window_sum` for later normalisation. Both places can lie between two samples.
    fn overlap_add(&mut self, ear: &Ear, analysis: f64, center: f64, bend: f64) {
        let half = ear.half();
        if *self.window_half != half {
            // LabBand: each cosine comes out of the two before it. The pitch of a voice moves all the time, so this runs for almost every grain.
            let step = libm::cos(core::f64::consts::PI / half as f64);
            let (mut last, mut now) = (step, 1.0);
            for offset in 0..=half {
                let window = (0.5 + 0.5 * now) as f32;
                self.window_cache[(half + offset) as usize] = window;
                self.window_cache[(half - offset) as usize] = window;
                (last, now) = (now, 2.0 * step * now - last);
            }
            *self.window_half = half;
        }
        let bend = if libm::fabs(bend - 1.0) > 0.002 {bend} else {1.0};
        let middle = libm::round(center);
        let size = 2 * half as usize + 1;
        // The place in the input of the first sample of the grain.
        let start = analysis + (middle - half as f64 - center) * bend;
        let whole = libm::floor(start);
        let part = (start - whole) as f32;
        let grain = &mut self.grain[..size];
        if bend == 1.0 && part == 0.0 {
            ear.copy(whole as i64, grain);
        } else {
            let need = (libm::ceil((size - 1) as f64 * bend) as usize + 5).min(PIECE);
            let piece = &mut self.piece[..need];
            ear.copy(whole as i64 - 1, piece);
            read(grain, piece, part, bend as f32);
        }
        // The grain and its window go into the rings in one or two parts.
        let slot = ((middle as i64 - half) & RING_MASK) as usize;
        let first = size.min(RING_SIZE - slot);
        let window = &self.window_cache[..size];
        for (from, to, at) in [(0, first, slot), (first, size, 0)] {
            let len = to - from;
            for ((o, x), w) in self.output[at..at + len].iter_mut().zip(&grain[from..to]).zip(&window[from..to]) {*o += x * w;}
            for (o, w) in self.window_sum[at..at + len].iter_mut().zip(&window[from..to]) {*o += w;}
        }
    }
}

/// Fills `out` from the places `part`, `part + step`, `part + 2 * step`... of `from`, one sample late, with the curve through
/// four samples (Catmull-Rom). A straight line between two samples would make the voice dull.
fn read(out: &mut [f32], from: &[f32], part: f32, step: f32) {
    let curve = |p: [f32; 4], t: f32| p[1] + 0.5 * t * (p[2] - p[0] + t * (2.0 * p[0] - 5.0 * p[1] + 4.0 * p[2] - p[3] + t * (3.0 * (p[1] - p[2]) + p[3] - p[0])));
    let drift = step - 1.0;
    if drift.abs() > 0.2 {
        for (index, out) in out.iter_mut().enumerate() {
            let place = part + index as f32 * step;
            let at = place as u32;
            *out = curve(from[at as usize..][..4].try_into().expect("four samples"), place - at as f32);
        }
        return;
    }
    // Close to 1 the next place is almost always one sample further. Such a run needs no table look, so it is several samples at a time.
    let mut index = 0;
    while index < out.len() {
        let place = part + index as f32 * drift;
        let extra = libm::floorf(place);
        let start = place - extra;
        let run = if drift == 0.0 {usize::MAX} else if drift > 0.0 {libm::ceilf((1.0 - start) / drift) as usize} else {libm::floorf(start / -drift) as usize + 1};
        let len = run.clamp(1, out.len() - index);
        let at = (index as i32 + extra as i32) as usize;
        let (a, b, c, d) = (&from[at..][..len], &from[at + 1..][..len], &from[at + 2..][..len], &from[at + 3..][..len]);
        let out = &mut out[index..index + len];
        for k in 0..len {out[k] = curve([a[k], b[k], c[k], d[k]], start + k as i32 as f32 * drift);}
        index += len;
    }
}

#[cfg(test)]
mod tests {
    extern crate alloc;
    use super::*;
    use math::PI;
    use alloc::boxed::Box;
    use alloc::vec;

    fn make(sample_rate: f32) -> Box<Psola> {
        let mut psola: Box<Psola> = unsafe { Box::new(core::mem::zeroed()) };
        psola.prepare(sample_rate);
        psola
    }

    // Zero-crossing frequency estimate on a steady tone.
    fn frequency(samples: &[f32], sample_rate: f32) -> f32 {
        let mut crossings = vec![];
        for index in 1..samples.len() {
            if samples[index - 1] <= 0.0 && samples[index] > 0.0 {crossings.push(index);}
        }
        assert!(crossings.len() > 8, "not enough crossings ({})", crossings.len());
        let spans: f32 = crossings.windows(2).map(|pair| (pair[1] - pair[0]) as f32).sum();
        let period = spans / (crossings.len() - 1) as f32;
        sample_rate / period
    }

    // A harmonic-rich (sawtooth-ish) tone — like real audio, and unlike a pure sine it does not
    // self-cancel under large PSOLA upshifts.
    fn rich(frequency_hz: f32, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        let mut phase = 0.0f32;
        (0..frames).map(|_| {
            phase += 2.0 * PI * frequency_hz / sample_rate;
            let mut sample = 0.0f32;
            for harmonic in 1..=6 {
                sample += libm::sinf(harmonic as f32 * phase) / harmonic as f32;
            }
            sample * 0.3
        }).collect()
    }

    fn run_input(psola: &mut Psola, input: &[f32]) -> alloc::vec::Vec<f32> {
        let frames = input.len();
        let mut left = vec![0.0f32; frames];
        let mut offset = 0usize;
        while offset < frames {
            let end = core::cmp::min(offset + 128, frames);
            psola.process(input, &mut left, offset, end);
            offset = end;
        }
        left
    }

    fn run(psola: &mut Psola, frequency_hz: f32, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        let input: alloc::vec::Vec<f32> =
            (0..frames).map(|index| 0.5 * libm::sinf(2.0 * PI * frequency_hz * index as f32 / sample_rate)).collect();
        run_input(psola, &input)
    }

    #[test]
    fn a_voice_that_follows_is_the_same_as_one_that_listens() {
        let input: alloc::vec::Vec<f32> = rich(180.0, 48_000.0, 24_000).iter().enumerate().map(|(i, x)| if i % 9000 < 7000 {x + ((i * 7919) % 101) as f32 * 0.0004} else {0.0}).collect();
        let (mut lead, mut follower, mut alone) = (make(48_000.0), make(48_000.0), make(48_000.0));
        for (index, start) in (0..input.len()).step_by(64).enumerate() {
            let period = 266.0 + (index % 40) as f32;
            lead.set_period(period);
            alone.set_period(period);
            for voice in [&mut follower, &mut alone] {voice.set_ratio_semitones(4.0); voice.set_bend(1.2);}
            let (mut a, mut b, mut c) = ([0.0f32; 64], [0.0f32; 64], [0.0f32; 64]);
            lead.process(&input[start..start + 64], &mut a, 0, 64);
            follower.follow(&lead, &mut b, 0, 64);
            alone.process(&input[start..start + 64], &mut c, 0, 64);
            assert_eq!(b, c, "block {index}");
        }
    }

    #[test]
    fn the_quick_look_finds_the_same_lag_as_the_long_one() {
        let mut psola = make(48_000.0);
        let mut random = 1u32;
        for index in 0..RING_SIZE {
            random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (random >> 16) as f32 / 65_536.0 - 0.5;
            // A tone, noise, a sound under the hearing, and silence.
            psola.ear.input[index] = match index / 1024 {0 => libm::sinf(index as f32 * 0.03) * 0.5 + noise * 0.05, 1 => noise, 2 => noise * 2.0e-5, _ => 0.0};
        }
        for (prev, expected) in (0..220).map(|k| (k * 14, k * 14 + 300)) {
            let ear = &psola.ear;
            let at = |place: i64| ear.input[(place & RING_MASK) as usize] as f64;
            let (mut best, mut best_score) = (expected, f64::NEG_INFINITY);
            for cand in (expected - 75).max(0)..=expected + 75 {
                let (dot, energy) = (0..300).fold((0.0, 0.0), |(dot, energy), k| (dot + at(prev + k) * at(cand + k), energy + at(cand + k) * at(cand + k)));
                let score = if energy > 1.0e-9 {dot / libm::sqrt(energy)} else {0.0};
                if score > best_score {(best, best_score) = (cand, score);}
            }
            assert_eq!(ear.refine_by_correlation(prev, expected, 300, 75).0, best, "place {expected}");
        }
    }

    #[test]
    fn octave_up_doubles_the_frequency_without_doppler() {
        let sample_rate = 48_000.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 220.0);
        psola.set_ratio_semitones(12.0);
        let input = rich(220.0, sample_rate, 48_000);
        let out = run_input(&mut psola, &input);
        let measured = frequency(&out[24_000..], sample_rate);
        assert!((measured - 440.0).abs() < 12.0, "expected ~440Hz steady, measured {measured}");
    }

    #[test]
    fn fifth_up_raises_by_the_right_ratio() {
        let sample_rate = 48_000.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 330.0);
        psola.set_ratio_semitones(7.0); // +7 st => x1.4983
        let out = run(&mut psola, 330.0, sample_rate, 48_000);
        let measured = frequency(&out[24_000..], sample_rate);
        let expected = 330.0 * libm::powf(2.0, 7.0 / 12.0);
        assert!((measured - expected).abs() < 15.0, "expected ~{expected}Hz, measured {measured}");
    }

    #[test]
    fn unity_ratio_preserves_the_pitch() {
        let sample_rate = 48_000.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 220.0);
        psola.set_ratio_semitones(0.0);
        let out = run(&mut psola, 220.0, sample_rate, 24_000);
        let measured = frequency(&out[12_000..], sample_rate);
        assert!((measured - 220.0).abs() < 6.0, "ratio 1 must keep 220Hz, measured {measured}");
    }

    #[test]
    fn output_stays_finite_and_bounded() {
        let sample_rate = 44_100.0;
        let mut psola = make(sample_rate);
        psola.set_period(sample_rate / 200.0);
        psola.set_ratio_semitones(-5.0);
        let out = run(&mut psola, 200.0, sample_rate, 22_050);
        for sample in &out {
            assert!(sample.is_finite() && sample.abs() < 2.0, "sample out of range: {sample}");
        }
    }
}
