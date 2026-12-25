//! Offline windowed-sinc resampler. It runs once, at import.
//! Every usual rate has an exact row of taps for each place between two samples, so a song keeps its sound: errors stay under -100 dB up to 20 kHz.
use std::f64::consts::PI;

const HALF: usize = 96;
pub struct Resampler { up: u64, down: u64, taps: usize, table: Vec<f32> }

fn gcd(a: u64, b: u64) -> u64 { if b == 0 { a } else { gcd(b, a % b) } }
/// Bessel function for the Kaiser window.
fn bessel(x: f64) -> f64 { let (mut sum, mut t, mut k) = (1.0, 1.0, 1.0); while t > sum * 1e-14 { t *= (x / 2.0 / k).powi(2); sum += t; k += 1.0 } sum }

impl Resampler {
    /// None = the sound already has 48 kHz.
    pub fn new(rate: u32) -> Option<Self> {
        let (from, to) = (rate as u64, crate::SR as u64);
        if from == to { return None }
        let g = gcd(from, to);
        let (up, down) = (to / g, from / g);
        // Places of the filter are counted in input samples. Going down needs a longer filter.
        let cutoff = (to as f64 / from as f64).min(1.0) * 0.98;
        let reach = (HALF as f64 / cutoff).ceil() as i64;
        let taps = 2 * reach as usize;
        let beta = 12.0; let top = bessel(beta);
        let mut table = vec![0.0f32; up as usize * taps];
        for (phase, row) in table.chunks_mut(taps).enumerate() {
            let frac = phase as f64 / up as f64;
            let line: Vec<f64> = (0..taps).map(|k| {
                let x = (k as i64 - reach + 1) as f64 - frac;
                let px = PI * x * cutoff;
                let w = x / reach as f64;
                if w.abs() >= 1.0 { 0.0 } else { (if px.abs() < 1e-9 { 1.0 } else { px.sin() / px }) * bessel(beta * (1.0 - w * w).sqrt()) / top }
            }).collect();
            let sum: f64 = line.iter().sum();
            for (slot, v) in row.iter_mut().zip(line) { *slot = (v / sum) as f32 }
        }
        Some(Self { up, down, taps, table })
    }
    /// Input samples that the filter needs before and after a place.
    pub fn reach(&self) -> usize { self.taps / 2 }
    /// Number of output samples for `n` input samples.
    pub fn out(&self, n: u64) -> u64 { (n * self.up + self.down / 2) / self.down }
    /// First input sample that output `i` needs (can be before the start).
    pub fn first(&self, i: u64) -> i64 { (i * self.down / self.up) as i64 - self.taps as i64 / 2 + 1 }
    /// Output samples from number `from`. `x` begins at input sample `base`; outside of `x` there is silence.
    pub fn run(&self, x: &[f32], base: i64, from: u64, out: &mut [f32]) {
        let mut held = vec![0.0f32; self.taps];
        for (n, slot) in out.iter_mut().enumerate() {
            let i = from + n as u64;
            let row = &self.table[(i * self.down % self.up) as usize * self.taps..][..self.taps];
            let at = self.first(i) - base;
            let part = if at >= 0 && at as usize + self.taps <= x.len() { &x[at as usize..][..self.taps] } else {
                for (k, h) in held.iter_mut().enumerate() { let j = at + k as i64; *h = if j < 0 { 0.0 } else { x.get(j as usize).copied().unwrap_or(0.0) } }
                &held[..]
            };
            *slot = dot(part, row);
        }
    }
}
/// Eight sums side by side, so the processor works on eight numbers at a time.
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut s = [0.0f32; 8];
    let (x, y) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f32 = x.remainder().iter().zip(y.remainder()).map(|(p, q)| p * q).sum();
    for (p, q) in x.zip(y) { for k in 0..8 { s[k] += p[k] * q[k] } }
    s.iter().sum::<f32>() + rest
}
/// One channel, the work shared by the cores of the phone.
pub fn channel(r: &Resampler, x: &[f32], base: i64, from: u64, count: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; count];
    if count == 0 || x.iter().all(|s| *s == 0.0) { return out }
    let step = count.div_ceil(std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 6)).max(4096);
    std::thread::scope(|s| for (k, part) in out.chunks_mut(step).enumerate() { s.spawn(move || r.run(x, base, from + (k * step) as u64, part)); });
    out
}

/// Interleaved input at `rate` to interleaved stereo at 48 kHz.
pub fn to_stereo_48k(input: &[f32], channels: usize, rate: u32) -> Vec<f32> {
    let frames = input.len() / channels;
    let right = if channels > 1 { 1 } else { 0 };
    let Some(r) = Resampler::new(rate) else { return (0..frames).flat_map(|i| [input[i * channels], input[i * channels + right]]).collect() };
    let n = r.out(frames as u64) as usize;
    let one = |c: usize| { let x: Vec<f32> = input.chunks_exact(channels).map(|f| f[c]).collect(); channel(&r, &x, 0, 0, n) };
    let l = one(0);
    let same = right == 0 || input.chunks_exact(channels).all(|f| f[0] == f[1]);
    if same { return l.into_iter().flat_map(|s| [s, s]).collect() }
    l.into_iter().zip(one(1)).flat_map(|(a, b)| [a, b]).collect()
}
