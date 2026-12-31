/// `find` looks no further than a dip under this.
pub const DEEP: f64 = 0.03;
/// A dip at the period of the note that goes on may be less deep than a new one: a breath or a consonant hides it for a moment.
pub const KEEP: f64 = 0.3;
/// A dip further away counts only when it is under this part of the first one.
const TRUER: f64 = 0.25;
/// Periods with less difference than this belong to the same note (one semitone).
pub const SAME: f64 = 0.06;
/// In a creaky voice each second period is louder, so two periods fit better than one. One period then fits as well with its high tones and
/// with its low ones. When only one strong partial fits, one of them does not: `edges` is more than this times the dip.
const CREAK: f64 = 1.4;
/// So much a new frame counts for it.
const CREAK_STEP: f64 = 0.3;
/// `stay`: a dip at most this far from the last period (three semitones) ...
const NEAR: f64 = 0.84;
/// ... and under this can hold the note, for so many frames (160 ms).
const HOLD: f64 = 0.6;
const HOLD_FRAMES: usize = 30;
/// It has to be deeper than this times the dip of a shorter period, because the double period of a real higher note fits as well as the note.
const HIGHER: f64 = 0.4;
/// For a longer period it can be less deep.
const LOWER: f64 = 2.0;

pub struct Yin<const LAGS: usize> {
    difference: [f64; LAGS],
    lag: usize,
    index: usize,
    accumulated: f64,
    running: f64,
    creak: f64,
    stayed: usize,
}

impl<const LAGS: usize> Yin<LAGS> {
    /// Starts a new fixed-storage analysis without allocating.
    pub fn reset(&mut self) {
        self.difference[0] = 1.0;
        self.lag = 1;
        self.index = 0;
        self.accumulated = 0.0;
        self.running = 0.0;
    }

    /// LabBand: `reset` for a new voice.
    pub fn forget(&mut self) {
        self.reset();
        self.creak = 0.0;
        self.stayed = 0;
    }

    /// Evaluates at most `budget` sample pairs; returns the number evaluated.
    pub fn advance(
        &mut self,
        samples: &[f32],
        window: usize,
        max_lag: usize,
        budget: usize,
    ) -> usize {
        let mut work = 0;
        while work < budget && self.lag <= max_lag {
            let delta = samples[self.index] as f64 - samples[self.index + self.lag] as f64;
            self.accumulated += delta * delta;
            self.index += 1;
            work += 1;
            if self.index == window {
                self.running += self.accumulated;
                self.difference[self.lag] = if self.running > 0.0 {
                    self.accumulated * self.lag as f64 / self.running
                } else {
                    1.0
                };
                self.lag += 1;
                self.index = 0;
                self.accumulated = 0.0;
            }
        }
        work
    }

    /// The same as `advance` over all lags and `estimate` up to `max_lag - 1`, but it stops at the first dip that is deep,
    /// or takes the deepest one up to half a period after a dip that is not. `known` = the period of a note that goes on, 0 = none,
    /// and `sure` = it was very clear once. `last` = the period of the frame before, 0 = none.
    pub fn find(&mut self, samples: &[f32], window: usize, min: usize, max_lag: usize, threshold: f64, known: f64, sure: bool, mut last: f64) -> (f64, f64) {
        self.reset();
        for lag in 1..=max_lag {
            let sum = distance(&samples[..window], &samples[lag..lag + window]);
            self.running += sum;
            self.difference[lag] = if self.running > 0.0 { sum * lag as f64 / self.running } else { 1.0 };
            let d = &self.difference;
            let old = libm::fabs(lag as f64 - 1.0 - known) < known * SAME;
            if lag > min && d[lag - 1] < if old {KEEP} else {threshold} && d[lag - 1] <= d[lag - 2] && d[lag - 1] <= d[lag] {
                // LabBand: a strong high partial makes small dips beside the deep one, up to a whole tone away from the note. So a dip that
                // is not deep is no answer yet: the deepest one before the next octave is the note.
                // In a room or through a phone one strong partial alone makes such a dip a half or a third of the period away. The dip of the
                // note is then many times deeper, so further away only a dip like that counts. Not when a clear note goes on: beside a short
                // consonant three periods can fit better than one.
                let mut best = lag - 1;
                let (half, mut end) = (best + best * 2 / 3, if d[best] < DEEP {lag} else {max_lag});
                let mut lag = lag + 1;
                while lag <= end {
                    let sum = distance(&samples[..window], &samples[lag..lag + window]);
                    self.running += sum;
                    self.difference[lag] = sum * lag as f64 / self.running;
                    let (d, at) = (&self.difference, lag - 1);
                    if d[at] < if at < half {d[best]} else {bottom(d, best) * TRUER} && d[at] <= d[at - 1] && d[at] <= d[lag] {
                        if at >= half {
                            self.creak += ((edges(samples, window, best) / d[best]).min(4.0) - self.creak) * CREAK_STEP;
                            if self.creak < CREAK {last = 0.0; break;}
                        }
                        best = at;
                        if at >= half {end = (at + at / 4).min(max_lag);}
                    }
                    if lag == half && (old && sure || bottom(d, best) < DEEP) {break;}
                    lag += 1;
                }
                let best = self.stay(samples, window, min, max_lag, best, lag.min(end), last);
                return self.exact(samples, window, best);
            }
        }
        let best = self.pick(min, max_lag - 1, threshold);
        let best = self.stay(samples, window, min, max_lag, best, max_lag, last);
        self.exact(samples, window, best)
    }

    /// LabBand: in a room with an echo the end of the last syllable sounds into the next one. Then a half, a third or two of the periods fit
    /// better for a moment, and the ear jumped by an octave and more, once in a second. A voice does not: so the dip near the `last` period wins,
    /// when it is good enough. `done` = the last lag that `find` looked at.
    fn stay(&mut self, samples: &[f32], window: usize, min: usize, max_lag: usize, best: usize, done: usize, last: f64) -> usize {
        let (from, to) = (((last * NEAR) as usize).max(min + 1), ((last / NEAR) as usize + 1).min(max_lag - 1));
        if last <= 0.0 || (from..=to).contains(&best) || self.stayed >= HOLD_FRAMES {
            self.stayed = 0;
            return best;
        }
        for lag in done + 1..=to + 1 {
            let sum = distance(&samples[..window], &samples[lag..lag + window]);
            self.running += sum;
            self.difference[lag] = if self.running > 0.0 { sum * lag as f64 / self.running } else { 1.0 };
        }
        let d = &self.difference;
        let mut near = 0;
        for at in from..=to {
            if d[at] < HOLD && d[at] <= d[at - 1] && d[at] <= d[at + 1] && (near == 0 || d[at] < d[near]) {near = at;}
        }
        if near == 0 || bottom(d, near) > bottom(d, best) * if best < near {HIGHER} else {LOWER} {
            self.stayed = 0;
            return best;
        }
        self.stayed += 1;
        near
    }

    /// LabBand: `find` looks at all lags with short numbers. The place between the lags needs the long ones.
    fn exact(&mut self, samples: &[f32], window: usize, best: usize) -> (f64, f64) {
        for lag in (best - 1)..=(best + 1) {
            let quick = distance(&samples[..window], &samples[lag..lag + window]);
            if quick > 0.0 {self.difference[lag] *= exact_distance(&samples[..window], &samples[lag..lag + window]) / quick;}
        }
        self.place(best)
    }

    /// Reports whether every requested lag has been normalized.
    pub fn complete(&self, max_lag: usize) -> bool {
        self.lag > max_lag
    }

    /// Selects the first local dip, or the global minimum when no dip passes the threshold.
    pub fn estimate(&self, min: usize, max: usize, threshold: f64) -> (f64, f64) {
        self.place(self.pick(min, max, threshold))
    }

    fn pick(&self, min: usize, max: usize, threshold: f64) -> usize {
        let mut best = 0;
        for lag in min..=max {
            if self.difference[lag] < threshold
                && self.difference[lag] <= self.difference[lag - 1]
                && self.difference[lag] <= self.difference[lag + 1]
            {
                best = lag;
                break;
            }
        }
        if best == 0 {
            let mut minimum = f64::INFINITY;
            for lag in min..=max {
                if self.difference[lag] < minimum {
                    minimum = self.difference[lag];
                    best = lag;
                }
            }
        }
        best
    }

    fn place(&self, best: usize) -> (f64, f64) {
        let clarity = self.difference[best];
        let below = self.difference[best - 1];
        let above = self.difference[best + 1];
        let denominator = below - 2.0 * clarity + above;
        let offset = if libm::fabs(denominator) > 1.0e-12 {
            math::clamp(0.5 * (below - above) / denominator, -0.5, 0.5)
        } else {
            0.0
        };
        (best as f64 + offset, clarity)
    }
}

/// How much the sound differs from itself one `lag` later, 0 = the same, 1 = nothing in common: once with the high tones louder and once with
/// the low ones, the larger number of the two.
fn edges(samples: &[f32], window: usize, lag: usize) -> f64 {
    let (mut high, mut highs, mut low, mut lows) = (0.0f32, 1.0e-20f32, 0.0f32, 1.0e-20f32);
    let (mut slow_a, mut slow_b) = (0.0f32, 0.0f32);
    for (a, b) in samples[..window + 1].windows(2).zip(samples[lag..lag + window + 1].windows(2)) {
        slow_a = slow_a * 0.95 + a[0];
        slow_b = slow_b * 0.95 + b[0];
        low += (slow_a - slow_b) * (slow_a - slow_b);
        lows += slow_a * slow_a + slow_b * slow_b;
        let (a, b) = (a[0] - a[1], b[0] - b[1]);
        high += (a - b) * (a - b);
        highs += a * a + b * b;
    }
    (high / highs).max(low / lows) as f64
}

/// How deep a dip is between the lags. The period of a high note is short, and half a lag beside it the dip looks much less deep.
fn bottom(d: &[f64], at: usize) -> f64 {
    let (below, above) = (d[at - 1], d[at + 1]);
    d[at] - (below - above) * (below - above) / (8.0 * (below - 2.0 * d[at] + above)).max(1.0e-12)
}

/// Sum of the squared differences, in parts so that the processor can work on several at a time.
fn distance(a: &[f32], b: &[f32]) -> f64 {
    let mut sum = [0.0f32; 16];
    let (x, y) = (a.chunks_exact(16), b.chunks_exact(16));
    let rest: f32 = x.remainder().iter().zip(y.remainder()).map(|(p, q)| (p - q) * (p - q)).sum();
    for (p, q) in x.zip(y) {
        for k in 0..16 {
            let delta = p[k] - q[k];
            sum[k] = crate::fused(delta, delta, sum[k]);
        }
    }
    (sum.iter().sum::<f32>() + rest) as f64
}
fn exact_distance(a: &[f32], b: &[f32]) -> f64 {
    a.iter().zip(b).map(|(p, q)| *p as f64 - *q as f64).map(|delta| delta * delta).sum()
}

#[cfg(test)]
mod tests {
    use super::Yin;

    #[test]
    fn find_gives_the_same_result_as_the_full_analysis() {
        for step in 0..200 {
            let rate = 0.02 + step as f32 * 0.004;
            let samples: [f32; 200] = core::array::from_fn(|i| (i as f32 * rate).sin() + 0.3 * (i as f32 * rate * 2.0 + 1.0).sin() + ((i * 7919 + step) % 13) as f32 * 0.004 * (step % 5) as f32);
            let mut full: Yin<131> = unsafe { core::mem::zeroed() };
            let mut quick: Yin<131> = unsafe { core::mem::zeroed() };
            full.reset();
            full.advance(&samples, 70, 130, usize::MAX);
            let (a, b) = (full.estimate(6, 129, 0.15), quick.find(&samples, 70, 6, 130, 0.15, 0.0, false, 0.0));
            assert!((a.0 - b.0).abs() < 1e-5 && (a.1 - b.1).abs() < 1e-5, "{step}: {a:?} {b:?}");
        }
    }

    #[test]
    fn chunked_analysis_is_identical_and_respects_its_budget() {
        let samples: [f32; 128] = core::array::from_fn(|index| (index as f32 * 0.4).sin());
        let mut full: Yin<65> = unsafe { core::mem::zeroed() };
        let mut chunked: Yin<65> = unsafe { core::mem::zeroed() };
        full.reset();
        chunked.reset();
        assert_eq!(full.advance(&samples, 64, 64, usize::MAX), 4096);
        let mut work = 0;
        while !chunked.complete(64) {
            let used = chunked.advance(&samples, 64, 64, 19);
            assert!(used <= 19);
            work += used;
        }
        assert_eq!(work, 4096);
        assert_eq!(full.difference, chunked.difference);
        assert_eq!(full.estimate(2, 63, 0.15), chunked.estimate(2, 63, 0.15));
    }
}
