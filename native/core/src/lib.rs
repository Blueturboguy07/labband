//! Studio core: many tracks of sound, notes and drums with effects, recording, live playing and export. Shared by the iPhone and the Android app.
pub mod audio;
pub mod bits;
mod calibrate;
pub mod clip;
mod control;
mod ffi;
pub mod fx;
pub mod lab;
pub mod loops;
pub mod pitch;
mod resample;
pub mod song;
pub mod split;
pub mod synth;
pub mod wav;

pub use control::Engine;

pub const SR: i64 = 48_000;
