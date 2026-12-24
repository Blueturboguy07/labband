//! Offline windowed-sinc resampler. It runs once, at import.
const HALF: i64 = 32;
const PHASES: usize = 512;

/// Interleaved input at `rate` to interleaved stereo at 48 kHz.
pub fn to_stereo_48k(input: &[f32], channels: usize, rate: u32) -> Vec<f32> {
    let frames = input.len() / channels;
    let right = if channels > 1 { 1 } else { 0 };
    if rate == crate::SR as u32 {
        return (0..frames).flat_map(|i| [input[i * channels], input[i * channels + right]]).collect();
    }
    let step = rate as f64 / crate::SR as f64;
    let cutoff = (1.0 / step).min(1.0) * 0.96;
    let reach = (HALF as f64 / cutoff).ceil() as i64;
    let taps = (2 * reach) as usize;
    // One row of taps per phase, normalized to unity gain.
    let mut table = vec![0.0f32; (PHASES + 1) * taps];
    for phase in 0..=PHASES {
        let frac = phase as f64 / PHASES as f64;
        let row = &mut table[phase * taps..(phase + 1) * taps];
        let mut sum = 0.0;
        for (k, slot) in row.iter_mut().enumerate() {
            let x = (k as i64 - reach + 1) as f64 - frac;
            let px = std::f64::consts::PI * x * cutoff;
            let sinc = if px.abs() < 1e-9 { 1.0 } else { px.sin() / px };
            let w = x / reach as f64;
            let win = if w.abs() >= 1.0 { 0.0 } else {
                let a = std::f64::consts::PI * w;
                0.42 + 0.5 * a.cos() + 0.08 * (2.0 * a).cos()
            };
            *slot = (sinc * win) as f32;
            sum += sinc * win;
        }
        for slot in row.iter_mut() { *slot = (*slot as f64 / sum) as f32; }
    }
    let out_frames = (frames as f64 / step).round() as usize;
    let mut out = Vec::with_capacity(out_frames * 2);
    for i in 0..out_frames {
        let at = i as f64 * step;
        let base = at.floor() as i64;
        let row = ((at - base as f64) * PHASES as f64).round() as usize * taps;
        let (mut l, mut r) = (0.0f32, 0.0f32);
        for k in 0..taps {
            let index = base + k as i64 - reach + 1;
            if index < 0 || index >= frames as i64 { continue; }
            let g = table[row + k];
            l += input[index as usize * channels] * g;
            r += input[index as usize * channels + right] * g;
        }
        out.push(l);
        out.push(r);
    }
    out
}
