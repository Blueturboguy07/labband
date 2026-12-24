//! The audio thread. No allocation, no lock, no file access in here.
use crate::render::{toward, Master, Mix, Renderer, Take, Tune, Tuner, CHUNK};
use rtrb::{Consumer, Producer};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering::*};
use std::sync::Arc;

#[derive(Default)]
pub struct Shared {
    pub position: AtomicI64,
    pub playing: AtomicBool,
    pub recording: AtomicBool,
    pub monitor: AtomicBool,
    pub xruns: AtomicU32,
    pub callbacks: AtomicU64,
    pub frames_max: AtomicU32,
    pub input_peak: AtomicU32,
    pub output_peak: AtomicU32,
    pub sung: AtomicU32,
    pub target: AtomicU32,
    pub voiced: AtomicBool,
    pub panicked: AtomicBool,
    pub progress: AtomicU32,
}
impl Shared {
    fn raise(cell: &AtomicU32, value: f32) {
        // The audio thread is the only writer of larger values; `poll` swaps in 0. A lost race costs one meter frame.
        if value > f32::from_bits(cell.load(Relaxed)) { cell.store(value.to_bits(), Relaxed) }
    }
}

/// One recording. The writer thread owns the other end of `sink`.
pub struct Recording { pub sink: Producer<f32>, pub flags: Arc<RecFlags> }
#[derive(Default)]
pub struct RecFlags { pub done: AtomicBool, pub dropped: AtomicU64 }

pub struct Calibration { pub probe: Vec<f32>, pub every: usize, pub capture: Vec<f32>, pub at: usize }

pub enum Msg {
    Play { pos: i64, tuner: Box<Tuner> },
    Record { pos: i64, recording: Box<Recording> },
    Stop,
    Beat(Option<Arc<Vec<f32>>>),
    Take(Option<Arc<Take>>, Box<Tuner>),
    Tune(Tune),
    Mix(Mix),
    Monitor(bool),
    Calibrate(Box<Calibration>),
}

/// Memory that the audio thread gives back, so that it does not free it.
pub enum Trash {
    Tuner(#[allow(dead_code)] Box<Tuner>),
    Beat(#[allow(dead_code)] Arc<Vec<f32>>),
    Take(#[allow(dead_code)] Arc<Take>),
    Recording(#[allow(dead_code)] Box<Recording>),
    Calibration(Box<Calibration>),
}

pub struct Audio {
    pub inbox: Consumer<Msg>,
    pub trash: Producer<Trash>,
    pub shared: Arc<Shared>,
    pub renderer: Renderer,
    pub monitor_tuner: Box<Tuner>,
    pub master: Master,
    pub recording: Option<Box<Recording>>,
    pub calibration: Option<Box<Calibration>>,
    pub playing: bool,
    pub monitor: bool,
    pub monitor_gain: f32,
    pub wet: f32,
    pub pos: i64,
}

impl Audio {
    fn discard(&mut self, item: Trash) {
        // A full queue leaks the item. That is safer than a free on this thread.
        if let Err(rtrb::PushError::Full(item)) = self.trash.push(item) { std::mem::forget(item) }
    }
    fn end_recording(&mut self) {
        if let Some(r) = self.recording.take() {
            r.flags.done.store(true, Release);
            self.discard(Trash::Recording(r));
        }
        self.renderer.take_muted = false;
        self.shared.recording.store(false, Relaxed);
    }
    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Play { pos, tuner } => {
                self.end_recording();
                let old = std::mem::replace(&mut self.renderer.tuner, tuner);
                self.discard(Trash::Tuner(old));
                self.pos = pos;
                self.playing = true;
            }
            Msg::Record { pos, recording } => {
                self.end_recording();
                self.recording = Some(recording);
                self.renderer.take_muted = true;
                self.pos = pos;
                self.playing = true;
                self.shared.recording.store(true, Relaxed);
            }
            Msg::Stop => { self.end_recording(); self.playing = false; }
            Msg::Beat(beat) => {
                if let Some(old) = std::mem::replace(&mut self.renderer.beat, beat) { self.discard(Trash::Beat(old)) }
            }
            Msg::Take(take, tuner) => {
                if let Some(old) = std::mem::replace(&mut self.renderer.take, take) { self.discard(Trash::Take(old)) }
                let old = std::mem::replace(&mut self.renderer.tuner, tuner);
                self.discard(Trash::Tuner(old));
            }
            Msg::Tune(tune) => {
                self.renderer.tune = tune;
                self.renderer.tuner.set(&tune);
                self.monitor_tuner.set(&tune);
            }
            Msg::Mix(mix) => self.renderer.mix = mix,
            Msg::Monitor(on) => { self.monitor = on; self.shared.monitor.store(on, Relaxed); }
            Msg::Calibrate(c) => {
                self.end_recording();
                self.playing = false;
                if let Some(old) = self.calibration.replace(c) { self.discard(Trash::Calibration(old)) }
            }
        }
    }

    pub fn process(&mut self, input: Option<&[f32]>, output: &mut [f32]) {
        while let Ok(msg) = self.inbox.pop() { self.handle(msg) }
        self.shared.frames_max.fetch_max((output.len() / 2) as u32, Relaxed);
        let mut offset = 0;
        for out in output.chunks_mut(CHUNK * 2) {
            let n = out.len() / 2;
            let mut mic = [0.0f32; CHUNK];
            if let Some(input) = input {
                for (d, s) in mic[..n].iter_mut().zip(&input[offset..offset + n]) { *d = if s.is_finite() { *s } else { 0.0 } }
            }
            offset += n;
            self.chunk(&mic[..n], out);
        }
        self.shared.position.store(self.pos, Relaxed);
        self.shared.playing.store(self.playing, Relaxed);
        self.shared.callbacks.fetch_add(1, Relaxed);
    }

    fn chunk(&mut self, mic: &[f32], out: &mut [f32]) {
        let n = mic.len();
        Shared::raise(&self.shared.input_peak, mic.iter().fold(0.0, |p, s| p.max(s.abs())));
        if self.calibration.is_some() { return self.calibrate(mic, out) }

        let (mut left, mut right) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let (left, right) = (&mut left[..n], &mut right[..n]);
        if let Some(r) = self.recording.as_mut() {
            for (i, s) in mic.iter().enumerate() {
                // The queue holds 10 s. If it still fills up, the take is damaged, and the app tells the user.
                if r.sink.push(*s).is_err() { r.flags.dropped.fetch_add((n - i) as u64, Relaxed); break; }
            }
        }
        if self.playing {
            self.renderer.render(self.pos, left, right);
            self.pos += n as i64;
            if self.recording.is_none() && self.pos >= self.renderer.end() { self.playing = false }
        }
        // Monitor. The tuner hears the mic all the time, so the note display works while the monitor is off.
        let mut tuned = [0.0f32; CHUNK];
        if self.monitor || self.monitor_gain > 0.0 || self.recording.is_some() {
            self.monitor_tuner.run(mic, &mut tuned[..n]);
            let (sung, target, voiced) = self.monitor_tuner.reading();
            self.shared.sung.store(sung.to_bits(), Relaxed);
            self.shared.target.store(target.to_bits(), Relaxed);
            self.shared.voiced.store(voiced, Relaxed);
            for i in 0..n {
                let g = toward(&mut self.monitor_gain, if self.monitor { 1.0 } else { 0.0 }) * self.renderer.mix.voice;
                let wet = toward(&mut self.wet, if self.renderer.tune.on { 1.0 } else { 0.0 });
                let voice = (mic[i] * (1.0 - wet) + tuned[i] * wet) * g;
                left[i] += voice;
                right[i] += voice;
            }
        } else {
            self.shared.voiced.store(false, Relaxed);
        }
        self.master.run(left, right);
        let mut peak = 0.0f32;
        for i in 0..n {
            out[i * 2] = left[i];
            out[i * 2 + 1] = right[i];
            peak = peak.max(left[i].abs()).max(right[i].abs());
        }
        Shared::raise(&self.shared.output_peak, peak);
    }

    fn calibrate(&mut self, mic: &[f32], out: &mut [f32]) {
        let Some(c) = self.calibration.as_mut() else { return };
        for (i, s) in mic.iter().enumerate() {
            let phase = c.at % c.every;
            let probe = if phase < c.probe.len() && c.at + c.every <= c.capture.len() { c.probe[phase] } else { 0.0 };
            out[i * 2] = probe;
            out[i * 2 + 1] = probe;
            if c.at < c.capture.len() { c.capture[c.at] = *s; c.at += 1; }
        }
        if c.at >= c.capture.len() {
            if let Some(c) = self.calibration.take() { self.discard(Trash::Calibration(c)) }
        }
    }
}
