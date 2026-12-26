//! Round-trip test: play short sweeps, record them, and find the delay of each one.
use crate::{audio::Calibration, SR};

const EVERY: usize = SR as usize * 8 / 10;
const COUNT: usize = 5;
const PROBE: usize = 1920; // 40 ms
/// Wireless headphones and slow phones need up to half a second.
const MAX_LAG: usize = SR as usize * 72 / 100;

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

/// The delay in one row of scores, and how far its top is above the rest. An echo from the table or the wall can be louder than the
/// direct sound, so the first top near the highest one counts.
fn pick(row: &[f32]) -> (usize, f32) {
    let (high, top) = row.iter().enumerate().fold((0, 0.0f32), |b, (i, x)| if *x > b.1 { (i, *x) } else { b });
    let usual = (row.iter().map(|x| (*x as f64).powi(2)).sum::<f64>() / row.len() as f64).sqrt() as f32;
    if usual <= 0.0 { return (0, 0.0) }
    let mut at = high.saturating_sub(480);
    while row[at] < top * 0.7 { at += 1 }
    // One sweep gives a few tops next to each other, the highest is the right one.
    let best = (at..(at + 48).min(row.len())).fold(at, |b, i| if row[i] > row[b] { i } else { b });
    (best, top / usual)
}

/// Delay of each sweep in samples. An error means that the mic did not hear the sweeps clearly.
pub fn analyse(c: &Calibration) -> Result<Vec<usize>, &'static str> {
    let own = c.probe.iter().map(|s| s * s).sum::<f32>().sqrt();
    let (mut all, mut lags) = (vec![0.0f32; MAX_LAG], Vec::new());
    for index in 0..COUNT {
        let seg = &c.capture[index * c.every..index * c.every + MAX_LAG + PROBE];
        let mut energy: f64 = seg[..PROBE].iter().map(|a| (*a as f64).powi(2)).sum();
        let row: Vec<f32> = (0..MAX_LAG).map(|lag| {
            // Eight sums side by side: the compiler makes fast code from them.
            let mut sums = [0.0f32; 8];
            for (a, b) in seg[lag..lag + PROBE].chunks_exact(8).zip(c.probe.chunks_exact(8)) { for k in 0..8 { sums[k] += a[k] * b[k] } }
            let score = sums.iter().sum::<f32>().abs() / ((energy.max(0.0) + 1e-7).sqrt() as f32 * own);
            energy += (seg[lag + PROBE] as f64).powi(2) - (seg[lag] as f64).powi(2);
            score
        }).collect();
        for (a, b) in all.iter_mut().zip(&row) { *a += b }
        // Noise, voices and music alone reach about 4.3 here.
        let (at, clear) = pick(&row);
        if clear >= 6.0 { lags.push(at) }
    }
    if lags.len() >= 3 { return Ok(lags) }
    // Weak sweeps: the five answers together are clear long before one of them is. Without sweeps they reach about 3.
    let (at, clear) = pick(&all);
    if clear >= 5.0 { Ok(vec![at; COUNT]) } else { Err("not_heard") }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a microphone hears: the sweeps after `delay` samples with echoes from a table, and noise that is `under` dB weaker (or stronger).
    fn heard(delay: usize, echoes: &[(usize, f32)], under: f32, voice: bool) -> Calibration {
        let mut c = new();
        let (probe, len) = (c.probe.clone(), c.capture.len());
        for k in 0..COUNT { for (more, gain) in std::iter::once(&(0, 1.0)).chain(echoes) { for (i, s) in probe.iter().enumerate() {
            let at = k * EVERY + delay + more + i;
            if at < len { c.capture[at] += s * gain * 0.02 }
        } } }
        let level = 0.02 * (probe.iter().map(|s| s * s).sum::<f32>() / PROBE as f32).sqrt() * 10f32.powf(-under / 20.0);
        let mut seed = 7u32;
        for (i, x) in c.capture.iter_mut().enumerate() {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let t = i as f32 / SR as f32;
            *x += level * if voice { (1..20).map(|h| (h as f32 * std::f32::consts::TAU * (180.0 * t + 1.3 * (4.4 * t).sin())).sin() / h as f32).sum::<f32>() } else { (seed as f32 / u32::MAX as f32 - 0.5) * 3.46 };
        }
        c
    }
    fn delay(c: &Calibration) -> Result<usize, &'static str> { analyse(c).map(|mut l| { l.sort(); assert!(l[l.len() - 1] - l[0] < 240); l[l.len() / 2] }) }

    #[test]
    fn weak_sweeps_in_a_room_are_found() {
        let room = [(20, 0.7), (53, -0.6), (110, 0.9), (197, 0.4), (370, 0.3)];
        for under in [20.0, 3.0, 0.0, -6.0, -9.0] { for lag in [960, 5760, 20_160, 33_600] {
            let found = delay(&heard(lag, &room, under, false)).unwrap_or_else(|e| panic!("{e}: noise {under} dB, delay {lag}"));
            assert!(found.abs_diff(lag) < 60, "noise {under} dB: {found} for {lag}");
        } }
        assert!(delay(&heard(5760, &room, 0.0, true)).unwrap().abs_diff(5760) < 60, "somebody talks");
    }
    #[test]
    fn no_sweeps_no_answer() {
        for voice in [false, true] {
            let mut c = heard(0, &[], -20.0, voice);
            let probe = c.probe.clone();
            for k in 0..COUNT { for (i, s) in probe.iter().enumerate() { c.capture[k * EVERY + i] -= s * 0.02 } }
            assert_eq!(analyse(&c), Err("not_heard"));
        }
        assert_eq!(analyse(&new()), Err("not_heard"));
    }
}
