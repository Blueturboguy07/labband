/// `find` looks no further than a dip under this.
pub const DEEP: f64 = 0.03;
/// A dip at the period of the note that goes on may be less deep than a new one: a breath or a consonant hides it for a moment.
pub const KEEP: f64 = 0.3;
/// A dip further away counts only when it is under this part of the first one.
const TRUER: f64 = 0.25;
/// Periods with less difference than this belong to the same note (one semitone).
pub const SAME: f64 = 0.06;

pub struct Yin<const LAGS: usize> {
    difference: [f64; LAGS],
    lag: usize,
    index: usize,
    accumulated: f64,
    running: f64,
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
    /// and `sure` = it was very clear once.
    pub fn find(&mut self, samples: &[f32], window: usize, min: usize, max_lag: usize, threshold: f64, known: f64, sure: bool) -> (f64, f64) {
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
                        best = at;
                        if at >= half {end = (at + at / 4).min(max_lag);}
                    }
                    if lag == half && (old && sure || bottom(d, best) < DEEP) {break;}
                    lag += 1;
                }
                return self.exact(samples, window, best);
            }
        }
        let best = self.pick(min, max_lag - 1, threshold);
        self.exact(samples, window, best)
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
            let (a, b) = (full.estimate(6, 129, 0.15), quick.find(&samples, 70, 6, 130, 0.15, 0.0, false));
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
