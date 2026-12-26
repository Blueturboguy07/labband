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

    /// The same as `advance` over all lags and `estimate` up to `max_lag - 1`, but it stops at the first dip.
    pub fn find(&mut self, samples: &[f32], window: usize, min: usize, max_lag: usize, threshold: f64) -> (f64, f64) {
        self.reset();
        for lag in 1..=max_lag {
            let sum = distance(&samples[..window], &samples[lag..lag + window]);
            self.running += sum;
            self.difference[lag] = if self.running > 0.0 { sum * lag as f64 / self.running } else { 1.0 };
            let d = &self.difference;
            if lag > min && d[lag - 1] < threshold && d[lag - 1] <= d[lag - 2] && d[lag - 1] <= d[lag] {
                return self.estimate(lag - 1, lag - 1, threshold);
            }
        }
        self.estimate(min, max_lag - 1, threshold)
    }

    /// Reports whether every requested lag has been normalized.
    pub fn complete(&self, max_lag: usize) -> bool {
        self.lag > max_lag
    }

    /// Selects the first local dip, or the global minimum when no dip passes the threshold.
    pub fn estimate(&self, min: usize, max: usize, threshold: f64) -> (f64, f64) {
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

/// Sum of the squared differences, in eight parts so that the processor can work on several at a time.
fn distance(a: &[f32], b: &[f32]) -> f64 {
    let mut sum = [0.0f64; 8];
    let (x, y) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f64 = x.remainder().iter().zip(y.remainder()).map(|(p, q)| *p as f64 - *q as f64).map(|delta| delta * delta).sum();
    for (p, q) in x.zip(y) {
        for k in 0..8 {
            let delta = p[k] as f64 - q[k] as f64;
            sum[k] += delta * delta;
        }
    }
    sum.iter().sum::<f64>() + rest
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
            let (a, b) = (full.estimate(6, 129, 0.15), quick.find(&samples, 70, 6, 130, 0.15));
            assert!((a.0 - b.0).abs() < 1e-9 && (a.1 - b.1).abs() < 1e-9, "{step}: {a:?} {b:?}");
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
