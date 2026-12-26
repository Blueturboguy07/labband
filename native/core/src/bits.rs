//! Small sound tools that the effects and the instruments share.
use std::f64::consts::{PI, TAU};
pub const FS: f32 = 48_000.0;
pub const CHUNK: usize = 128;

/// dB to factor. Fast: error under 0.02 %.
#[inline]
pub fn db(v: f32) -> f32 {
    let x = (v * 0.166_096_4).clamp(-100.0, 100.0);
    let i = x.floor();
    let f = x - i;
    f32::from_bits(((i as i32 + 127) as u32) << 23) * (1.0 + f * (0.693_04 + f * (0.241_29 + f * (0.052_33 + f * 0.013_34))))
}
/// Factor to dB. Fast: error under 0.05 dB.
#[inline]
pub fn to_db(v: f32) -> f32 {
    let b = v.max(1e-7).to_bits();
    let (e, m) = ((b >> 23) as i32 - 127, f32::from_bits(b & 0x7f_ffff | 0x3f80_0000));
    6.0206 * (e as f32 + (m - 1.0) * (1.425_3 + (m - 1.0) * (-0.604_6 + (m - 1.0) * 0.179_3)))
}
/// Factor of a one-pole that reaches 63 % in `s` seconds.
pub fn slow(s: f32) -> f32 { if s <= 0.0 { 1.0 } else { 1.0 - (-1.0 / (s * FS)).exp() } }
pub fn toward(value: &mut f32, target: f32, step: f32) -> f32 {
    *value = if *value < target { (*value + step).min(target) } else { (*value - step).max(target) };
    *value
}
/// A ramp 0..1 without corners.
#[inline]
pub fn soft(w: f32) -> f32 { w * w * (3.0 - 2.0 * w) }
/// Ramp step of 10 ms from 0 to 1.
pub const RAMP: f32 = 1.0 / 480.0;

#[derive(Clone, Copy, PartialEq)]
pub enum Shape { Low, High, Band, Notch, Peak, LowShelf, HighShelf, All }

/// Stereo biquad.
#[derive(Clone, Copy, Default)]
pub struct Bq { b: [f64; 3], a: [f64; 2], z: [[f64; 2]; 2], /** 0 dB: the sound stays as it is. */ flat: bool }
impl Bq {
    pub fn new(shape: Shape, hz: f32, q: f32, gain: f32) -> Self { let mut b = Self::default(); b.set(shape, hz, q, gain); b }
    pub fn set(&mut self, shape: Shape, hz: f32, q: f32, gain: f32) {
        let w = TAU * (hz as f64).clamp(10.0, 23_000.0) / FS as f64;
        let (sn, cs) = w.sin_cos();
        let al = sn / (2.0 * (q as f64).max(0.05));
        let g = 10f64.powf(gain as f64 / 40.0);
        let k = 2.0 * g.sqrt() * al;
        let (b0, b1, b2, a0, a1, a2) = match shape {
            Shape::Low => ((1.0 - cs) / 2.0, 1.0 - cs, (1.0 - cs) / 2.0, 1.0 + al, -2.0 * cs, 1.0 - al),
            Shape::High => ((1.0 + cs) / 2.0, -1.0 - cs, (1.0 + cs) / 2.0, 1.0 + al, -2.0 * cs, 1.0 - al),
            Shape::Band => (al, 0.0, -al, 1.0 + al, -2.0 * cs, 1.0 - al),
            Shape::Notch => (1.0, -2.0 * cs, 1.0, 1.0 + al, -2.0 * cs, 1.0 - al),
            Shape::All => (1.0 - al, -2.0 * cs, 1.0 + al, 1.0 + al, -2.0 * cs, 1.0 - al),
            Shape::Peak => (1.0 + al * g, -2.0 * cs, 1.0 - al * g, 1.0 + al / g, -2.0 * cs, 1.0 - al / g),
            Shape::LowShelf => (g * ((g + 1.0) - (g - 1.0) * cs + k), 2.0 * g * ((g - 1.0) - (g + 1.0) * cs), g * ((g + 1.0) - (g - 1.0) * cs - k),
                (g + 1.0) + (g - 1.0) * cs + k, -2.0 * ((g - 1.0) + (g + 1.0) * cs), (g + 1.0) + (g - 1.0) * cs - k),
            Shape::HighShelf => (g * ((g + 1.0) + (g - 1.0) * cs + k), -2.0 * g * ((g - 1.0) + (g + 1.0) * cs), g * ((g + 1.0) + (g - 1.0) * cs - k),
                (g + 1.0) - (g - 1.0) * cs + k, 2.0 * ((g - 1.0) - (g + 1.0) * cs), (g + 1.0) - (g - 1.0) * cs - k),
        };
        self.b = [b0 / a0, b1 / a0, b2 / a0];
        self.a = [a1 / a0, a2 / a0];
        self.flat = g == 1.0 && matches!(shape, Shape::Peak | Shape::LowShelf | Shape::HighShelf);
    }
    #[inline]
    pub fn run(&mut self, ch: usize, x: f32) -> f32 {
        let (x, z) = (x as f64, &mut self.z[ch]);
        let y = self.b[0] * x + z[0];
        z[0] = self.b[1] * x - self.a[0] * y + z[1];
        z[1] = self.b[2] * x - self.a[1] * y;
        y as f32
    }
    /// True = the sound goes through without a change.
    pub fn idle(&mut self) -> bool {
        let idle = self.flat && self.z.iter().flatten().all(|z| z.abs() < 1e-9);
        if idle { self.z = [[0.0; 2]; 2] }
        idle
    }
    pub fn stereo(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.idle() { return }
        // Both sides in one step: a small processor does not wait for the last number.
        for (a, b) in l.iter_mut().zip(r.iter_mut()) { *a = self.run(0, *a); *b = self.run(1, *b) }
    }
}

/// Delay memory of a power of two, with reads between the samples.
pub struct Line { buf: Vec<f32>, now: usize }
impl Line {
    pub fn new(seconds: f32) -> Self { Self { buf: vec![0.0; ((seconds * FS) as usize + 8).next_power_of_two()], now: 0 } }
    #[inline]
    pub fn push(&mut self, x: f32) { self.now = (self.now + 1) & (self.buf.len() - 1); self.buf[self.now] = if x.abs() < 1e-18 { 0.0 } else { x } }
    /// `d` samples ago; 0 = the newest one.
    #[inline]
    pub fn read(&self, d: f32) -> f32 { self.at(self.place(d)) }
    /// A place that stays the same for many samples: `at` reads there.
    #[inline]
    pub fn place(&self, d: f32) -> (usize, f32) {
        let d = d.clamp(0.0, (self.buf.len() - 3) as f32);
        (d as usize, d - d as usize as f32)
    }
    #[inline]
    pub fn at(&self, (i, f): (usize, f32)) -> f32 {
        let m = self.buf.len() - 1;
        self.buf[(self.now + m + 1 - i) & m] * (1.0 - f) + self.buf[(self.now + m - i) & m] * f
    }
    pub fn max(&self) -> f32 { (self.buf.len() - 4) as f32 }
}

#[derive(Clone, Copy, Default)]
pub struct Lfo { pub at: f32 }
impl Lfo {
    #[inline]
    pub fn next(&mut self, hz: f32) -> f32 { self.at += hz / FS; if self.at >= 1.0 { self.at -= self.at.floor() } self.at }
}
/// Sine of a phase 0..1 (also outside). Error under 0.2 %.
#[inline]
pub fn sine(p: f32) -> f32 {
    let x = (p - p.floor()) * 2.0 - 1.0; // -1..1
    let y = -4.0 * x * (1.0 - x.abs());
    y * (0.775 + 0.225 * y.abs())
}
pub fn window(x: f32) -> f32 { (0.5 - 0.5 * (x as f64 * PI * 2.0).cos()) as f32 }

/// Repeatable random numbers.
#[derive(Clone, Copy)]
pub struct Rng(pub u32);
impl Rng {
    pub fn named(s: &str) -> Self { Self(s.bytes().fold(2_166_136_261u32, |h, b| (h ^ b as u32).wrapping_mul(16_777_619)) | 1) }
    #[inline]
    pub fn bits(&mut self) -> u32 { let mut x = self.0; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.0 = x; x }
    /// 0..1
    #[inline]
    pub fn unit(&mut self) -> f32 { (self.bits() >> 8) as f32 / 16_777_216.0 }
    /// -1..1
    #[inline]
    pub fn noise(&mut self) -> f32 { self.unit() * 2.0 - 1.0 }
    pub fn below(&mut self, n: usize) -> usize { (self.unit() * n as f32) as usize % n.max(1) }
}
