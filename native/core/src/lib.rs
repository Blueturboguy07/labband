//! Studio core: one beat, one voice take, live tuning, export. Shared by the iPhone and the Android app.
pub mod audio;
mod calibrate;
mod control;
mod ffi;
pub mod render;
mod resample;
pub mod wav;

pub use control::Engine;
pub use render::TUNER_DELAY;

pub const SR: i64 = 48_000;
