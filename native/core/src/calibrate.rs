//! Round-trip test: play short sweeps, record them, and find the delay of each one.
use crate::{audio::Calibration, SR};

const EVERY: usize = SR as usize / 2;
const COUNT: usize = 5;
const PROBE: usize = 480; // 10 ms
const MAX_LAG: usize = SR as usize * 4 / 10;

pub fn new() -> Calibration {
    let probe = (0..PROBE).map(|i| {
        let t = i as f64 / SR as f64;
        let len = PROBE as f64 / SR as f64;
        let phase = std::f64::consts::TAU * (1000.0 * t + (6000.0 - 1000.0) * t * t / (2.0 * len));
        let window = (std::f64::consts::PI * i as f64 / PROBE as f64).sin();
        (phase.sin() * window * 0.5) as f32
    }).collect();
    Calibration { probe, every: EVERY, capture: vec![0.0; EVERY * COUNT], at: 0, out: 0, skip: 0 }
}

/// Delay of each sweep in samples. An error means that the mic did not hear the sweeps clearly.
pub fn analyse(c: &Calibration) -> Result<Vec<usize>, &'static str> {
    let probe_energy: f64 = c.probe.iter().map(|s| (*s as f64).powi(2)).sum();
    let mut lags = Vec::new();
    for index in 0..COUNT {
        let at = index * c.every;
        let (mut best, mut best_lag) = (0.0f64, 0);
        for lag in 0..MAX_LAG {
            let seg = &c.capture[at + lag..at + lag + PROBE];
            let (mut dot, mut energy) = (0.0f64, 1e-7f64);
            for (a, b) in seg.iter().zip(&c.probe) { dot += *a as f64 * *b as f64; energy += (*a as f64).powi(2); }
            let score = dot.abs() / (energy * probe_energy).sqrt();
            if score > best { best = score; best_lag = lag; }
        }
        // Noise alone scores about 0.2 here.
        if best >= 0.45 { lags.push(best_lag) }
    }
    if lags.len() < 3 { return Err("not_heard") }
    Ok(lags)
}
