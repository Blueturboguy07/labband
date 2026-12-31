//! Feedback Killer: takes away the highs, where a loudspeaker and a microphone howl.
//! Measured in BandLab 11.39.2 on Dec 30 2026: it does not look for a howl. It is one low pass of 48 dB in an octave, and Amount only moves it:
//! 8 kHz at 0, 2 kHz at 5, 500 Hz at 10. A howl loses the same if it is loud or soft, clean or clipped, and from the first moment.
use crate::{bits::*, fx::{Fx, Vals}};
use std::f32::consts::FRAC_1_SQRT_2;

#[derive(Default)]
pub struct Howl([Bq; 4]);
impl Howl { pub fn new() -> Self { Self::default() } }
impl Fx for Howl {
    fn set(&mut self, v: &Vals) { let hz = 8000.0 * 2f32.powf(-v[0] / 2.5); for b in &mut self.0 { b.set(Shape::Low, hz, FRAC_1_SQRT_2, 0.0) } }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) { for b in &mut self.0 { b.stereo(l, r) } }
}
