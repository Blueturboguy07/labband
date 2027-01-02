//! Studio core: many tracks of sound, notes and drums with effects, recording, live playing and export. Shared by the iPhone and the Android app.
pub mod apart;
pub mod audio;
pub mod bits;
pub mod bring;
mod calibrate;
pub mod clip;
mod control;
pub mod disk;
pub mod encode;
mod ffi;
pub mod flac;
pub mod fx;
mod howl;
pub mod lab;
pub mod loops;
pub mod notes;
pub mod pack;
pub mod pitch;
mod print;
pub mod resample;
pub mod sampler;
pub mod song;
pub mod split;
pub mod synth;
pub mod unet;
pub mod wav;

pub use control::Engine;

pub const SR: i64 = 48_000;
