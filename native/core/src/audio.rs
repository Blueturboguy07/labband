//! The audio thread. No allocation, no lock, no file access in here.
use crate::bits::{soft, toward, CHUNK, RAMP};
use crate::clip::Flow;
use crate::lab::{Lab, N};
use crate::pitch::{WideEar, WARMUP};
use crate::song::{Master, Now, Plan, Strip, Swap};
use crate::synth::{Clip, Hit};
use rtrb::{Consumer, Producer};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering::*};
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Default)]
pub struct Shared {
    pub fingers: Fingers,
    /// The place in a file (samples, f64) where a finger holds the sound: see `Example::hand`.
    pub hand: AtomicU64,
    pub scope: Scope,
    pub head: Head,
    /// Nobody looks at the note of the microphone, so its detector rests.
    pub deaf: AtomicBool,
    pub position: AtomicI64,
    pub playing: AtomicBool,
    /// The song plays on behind its last sound. Only a cycle brings it back.
    pub over: AtomicBool,
    pub recording: AtomicBool,
    pub counting: AtomicBool,
    pub monitor: AtomicBool,
    /// The audio thread has no strip for a track: the control side must send all strips again.
    pub lost: AtomicBool,
    /// How often the song went around in the cycle.
    pub rounds: AtomicU32,
    /// So many times a frozen track got no finished sound: the frozen tracks take too much, or the phone is full (`tight`). The app says it.
    pub refused: AtomicU32,
    pub tight: AtomicBool,
    /// So many real instruments load now (sampler.rs), and so many times one has no sound: its pack is not good, or the phone is `full`. The app says it.
    pub loading: AtomicU32,
    pub missing: AtomicU32,
    pub full: AtomicBool,
    /// The packs of the real instruments in the open song. Their files stay on the phone.
    pub kept: Mutex<Vec<&'static str>>,
    pub xruns: AtomicU32,
    /// The microphone gives two sides now (`Audio::right`), and the next take gets both.
    pub wide: AtomicBool,
    /// So many frames of the next input are silence that makes the delay of the phone larger. A take leaves them out.
    pub padded: AtomicU32,
    /// The clock of the phone in ns when the microphone heard the first frame of the next input. 0 = not known.
    pub clock: AtomicI64,
    pub callbacks: AtomicU64,
    pub frames_max: AtomicU32,
    pub input_peak: AtomicU32,
    pub left: AtomicU32,
    pub right: AtomicU32,
    /// `poll` read the three levels. They stay until the next sound is ready: some phones ask only each 85 ms.
    pub read: AtomicBool,
    pub sung: AtomicU32,
    pub target: AtomicU32,
    pub voiced: AtomicBool,
    pub panicked: AtomicBool,
    /// So many times the audio part started again after a panic.
    pub revived: AtomicU32,
    pub progress: AtomicU32,
    /// How much of the time the sound needs: 1 = all of it. The mean of about 1 s.
    pub load: AtomicU32,
    /// Blocks that needed more time than they have, lately. Each good second takes one away.
    late: AtomicU32,
    /// The phone is too slow for this song.
    pub heavy: AtomicBool,
}
impl Shared {
    /// The sound of `frames` took this long. Over half of the time is too much: the other programs of the phone need some too.
    pub fn worked(&self, took: std::time::Duration, frames: usize) {
        if !self.playing.load(Relaxed) || frames == 0 { return }
        let part = frames as f32 / crate::SR as f32;
        let x = took.as_secs_f32() / part;
        let load = f32::from_bits(self.load.load(Relaxed));
        let load = load + (x.min(4.0) - load) * part.min(1.0);
        self.load.store(load.to_bits(), Relaxed);
        let late = (f32::from_bits(self.late.load(Relaxed)) + if x > 1.0 { 1.0 } else { -part }).clamp(0.0, 8.0);
        self.late.store(late.to_bits(), Relaxed);
        if load > 0.5 || late > 3.0 { self.heavy.store(true, Relaxed) }
    }
    /// The loudest place since the last `poll`. A lost race costs one meter frame.
    fn level(&self, peak: [f32; 3]) {
        let new = self.read.swap(false, Relaxed);
        for (cell, x) in [&self.input_peak, &self.left, &self.right].into_iter().zip(peak) { if new || x > f32::from_bits(cell.load(Relaxed)) { cell.store(x.to_bits(), Relaxed) } }
    }
}

/// Touches of pads and keys on their short way. They wait for no command: a new song can hold the control side for a second.
#[derive(Default)]
pub struct Fingers { gate: std::sync::Mutex<()>, slots: [(AtomicU64, AtomicU64); 32], head: AtomicU64, tail: AtomicU64 }
impl Fingers {
    /// False = no space, because no sound runs.
    pub fn push(&self, track: u64, note: i32, vel: f32) -> bool {
        // Only other fingers use this lock, never the audio thread.
        let _one = self.gate.lock().unwrap_or_else(|p| p.into_inner());
        let h = self.head.load(Relaxed);
        if h - self.tail.load(Acquire) >= self.slots.len() as u64 { return false }
        let slot = &self.slots[h as usize % self.slots.len()];
        slot.0.store(track, Relaxed); slot.1.store((note as u32 as u64) << 32 | vel.to_bits() as u64, Relaxed);
        self.head.store(h + 1, Release);
        true
    }
    pub(crate) fn pop(&self) -> Option<Msg> {
        let t = self.tail.load(Relaxed);
        if t == self.head.load(Acquire) { return None }
        let slot = &self.slots[t as usize % self.slots.len()];
        let (track, x) = (slot.0.load(Relaxed), slot.1.load(Relaxed));
        self.tail.store(t + 1, Release);
        Some(Msg::Touch { track, note: (x >> 32) as u32 as i32, vel: f32::from_bits(x as u32) })
    }
}

/// The sound at one effect of one track, for its picture: before it (left, right) and behind it. While nobody looks, nothing is kept.
#[derive(Default)]
pub struct Scope { /** 0 = nobody looks. */ track: AtomicU64, slot: AtomicU32, at: AtomicU32, tape: OnceLock<Box<[AtomicU32]>>, cut: [AtomicU32; 4], lab: OnceLock<Lab> }
/// What the picture shows: the loudness in dB of 121 tones behind the effect (`Lab::tones`), the loudness in dB of its four sounds, and how far its bands are held down in dB.
pub struct Seen { pub tones: Vec<f64>, pub bars: [f64; 4], pub cut: [f32; 4] }
impl Scope {
    pub fn look(&self, to: Option<(u64, u32)>) {
        self.track.store(0, Release);
        for x in self.tape.get_or_init(|| (0..4 * N).map(|_| AtomicU32::new(0)).collect()).iter() { x.store(0, Relaxed) }
        if let Some((track, slot)) = to { self.slot.store(slot, Relaxed); self.track.store(track, Release) }
    }
    fn slot(&self, track: u64) -> Option<usize> { (self.track.load(Acquire) == track).then(|| self.slot.load(Relaxed) as usize) }
    fn put(&self, x: &[[f32; CHUNK]; 4], n: usize, cut: &[f32; 4]) {
        let Some(tape) = self.tape.get() else { return };
        let at = self.at.load(Relaxed) as usize;
        for (x, tape) in x.iter().zip(tape.chunks(N)) { for (i, s) in x[..n].iter().enumerate() { tape[(at + i) % N].store(s.to_bits(), Relaxed) } }
        for (to, c) in self.cut.iter().zip(cut) { to.store(c.to_bits(), Relaxed) }
        self.at.store(((at + n) % N) as u32, Release);
    }
    /// The newest 43 ms. Not for the audio thread.
    pub fn seen(&self) -> Option<Seen> {
        if self.track.load(Acquire) == 0 { return None }
        let (tape, at) = (self.tape.get()?, self.at.load(Acquire) as usize);
        let x = |k: usize, i: usize| f32::from_bits(tape[k * N + (at + i) % N].load(Relaxed));
        let behind: Vec<f32> = (0..N).map(|i| (x(2, i) + x(3, i)) * 0.5).collect();
        let bars = std::array::from_fn(|k| 10.0 * ((0..N).map(|i| (x(k, i) as f64).powi(2)).sum::<f64>() / N as f64).max(1e-10).log10());
        Some(Seen { tones: self.lab.get_or_init(Lab::new).tones(&behind), bars, cut: std::array::from_fn(|k| f32::from_bits(self.cut[k].load(Relaxed))) })
    }
}

/// The place of the sound of one pad, for the white line in its wave. While nobody looks, nothing is kept.
#[derive(Default)]
pub struct Head { /** 0 = nobody looks. */ track: AtomicU64, note: AtomicU32, /** Two f32: the part 0..1 that is over, and how much of it one second takes. 0 = silent. */ at: AtomicU64, /** Counts the starts of the sound. */ starts: AtomicU32 }
impl Head {
    pub fn look(&self, to: Option<(u64, u32)>) {
        self.track.store(0, Release);
        self.at.store(0, Relaxed);
        if let Some((track, note)) = to { self.note.store(note, Relaxed); self.track.store(track, Release) }
    }
    fn note(&self, track: u64) -> Option<i32> { (self.track.load(Acquire) == track).then(|| self.note.load(Relaxed) as i32) }
    fn put(&self, x: Option<[f32; 2]>) {
        let was = self.at.load(Relaxed);
        // One sound only goes on. A place before the last one is a new start, or the next round.
        if x.is_some_and(|[at, _]| was == 0 || at < f32::from_bits((was >> 32) as u32)) { self.starts.fetch_add(1, Relaxed); }
        self.at.store(x.map_or(0, |[at, pace]| (at.to_bits() as u64) << 32 | pace.to_bits() as u64), Relaxed)
    }
    /// The note, the place, the pace and the number of the start.
    pub fn seen(&self) -> Option<(u32, f32, f32, u32)> {
        let (track, x) = (self.track.load(Acquire), self.at.load(Relaxed));
        (track > 0 && x > 0).then(|| (self.note.load(Relaxed), f32::from_bits((x >> 32) as u32), f32::from_bits(x as u32), self.starts.load(Relaxed)))
    }
}

fn nanos(frames: usize) -> i64 { frames as i64 * 1_000_000_000 / crate::SR }
/// One recording. The writer thread owns the other end of `sink`.
pub struct Recording { pub sink: Producer<f32>, /** Left and right by turns. */ pub stereo: bool, pub flags: Arc<RecFlags>, /** Samples to drop: count-in and round-trip delay. */ pub skip: i64 }
#[derive(Default)]
pub struct RecFlags { pub done: AtomicBool, pub dropped: AtomicU64, pub written: AtomicI64, /** The clock in ns when the microphone heard the first sample of the file. 0 = no sample yet, -1 = not known. */ pub first: AtomicI64, /** Top and bottom of each 5 ms of the take, for the screen. The audio thread does not touch it. */ pub wave: std::sync::Mutex<Vec<u8>> }

pub struct Calibration { pub probe: Vec<f32>, pub every: usize, pub capture: Vec<f32>, pub at: usize, /** Samples that went out, and samples of silence to drop: the phone puts them in when its microphone is late. */ pub out: usize, pub skip: usize }
/// One pattern that goes round without the song.
pub struct Jam { pub track: u64, pub len: i64, pub hits: Vec<Hit>, pub pos: i64 }

pub enum Msg {
    Play { pos: i64 },
    Seek { pos: i64 },
    Record { pos: i64, from: i64, track: u64, /** None = the track takes notes, no sound. */ recording: Option<Box<Recording>>, quiet: bool },
    Stop,
    Plan(Box<Plan>),
    /// This track hears the microphone when the monitor is on.
    Arm(u64),
    Monitor(bool),
    Touch { track: u64, note: i32, vel: f32 },
    Jam(Option<Box<Jam>>),
    Live { track: u64, which: u8, at: Option<(f32, f32)> },
    /// The second value: round and round. The third: the sound stands at `Shared::hand`.
    Preview(Option<Arc<Clip>>, bool, Option<Box<Flow>>),
    Calibrate(Box<Calibration>),
}
/// Memory that the audio thread gives back, so that it does not free it.
#[allow(dead_code)]
pub enum Trash { Plan(Box<Plan>), Swap(Box<Swap>), Strip(Box<Strip>), Recording(Box<Recording>), Jam(Box<Jam>), Example(Example), Calibration(Box<Calibration>) }

/// A sound of the lists that plays without the song.
pub struct Example { pub clip: Arc<Clip>, pub at: i64, pub again: bool, /** The sound does not go on by itself: it stays at the place of the finger (`Shared::hand`). */ pub hand: Option<Box<Flow>>, pub gain: f32, pub end: bool }

/// The largest input at one time (iPhone).
pub const SIDE: usize = 4096;

pub struct Audio {
    /// The right side of the next input, and how many frames it has. 0 = the microphone has one side.
    pub right: Box<[f32; SIDE]>, pub given: usize,
    pub inbox: Consumer<Msg>,
    pub trash: Producer<Trash>,
    pub shared: Arc<Shared>,
    pub plan: Box<Plan>,
    pub ear: Box<WideEar>,
    pub master: Master,
    pub recording: Option<Box<Recording>>,
    pub calibration: Option<Box<Calibration>>,
    pub jam: Option<Box<Jam>>,
    pub preview: Option<Example>,
    pub playing: bool,
    /// The song starts here after a count-in.
    pub from: i64,
    pub counting: i64,
    /// This track records now.
    pub taking: Option<u64>,
    pub monitor: bool,
    pub monitor_gain: f32,
    pub armed: u64,
    pub pos: i64,
    pub free: i64,
    /// The sound comes back after a left-out part: 0..1.
    pub back: f32,
    /// `Shared::clock` of this piece.
    pub clock: i64,
    /// Peak of the microphone, left and right in this callback.
    pub peak: [f32; 3],
}

impl Audio {
    pub fn new(inbox: Consumer<Msg>, trash: Producer<Trash>, shared: Arc<Shared>) -> Self {
        Self { right: Box::new([0.0; SIDE]), given: 0, inbox, trash, shared, plan: Box::new(Plan::empty()), ear: WideEar::new(), master: Master::new(), recording: None, calibration: None, jam: None, preview: None,
            playing: false, from: 0, counting: 0, taking: None, monitor: false, monitor_gain: 0.0, armed: 0, pos: 0, free: 0, back: 1.0, clock: 0, peak: [0.0; 3] }
    }
    fn discard(&mut self, item: Trash) {
        // A full queue leaks the item. That is safer than a free on this thread.
        if let Err(rtrb::PushError::Full(item)) = self.trash.push(item) { std::mem::forget(item) }
    }
    fn end_recording(&mut self) {
        if let Some(r) = self.recording.take() { r.flags.done.store(true, Release); self.discard(Trash::Recording(r)) }
        self.taking = None;
        self.counting = 0;
    }
    fn end_jam(&mut self) { if let Some(j) = self.jam.take() { self.hush(); self.discard(Trash::Jam(j)) } }
    fn hush(&mut self) {
        for t in &mut self.plan.tracks {
            if let Some(s) = &mut t.strip { s.voices.quiet() }
            // The song jumps, so the echoes of a hidden track are not needed any more.
            if let Some(w) = &mut t.swap { w.wait = 0; if let Some(s) = &mut w.old.strip { s.voices.quiet() } }
        }
    }
    fn jump(&mut self, pos: i64) {
        self.hush(); self.pos = pos;
        // The old sound of the track that records is off.
        let (taking, cycle) = (self.taking, self.plan.cycle);
        if self.playing { for t in self.plan.tracks.iter_mut().filter(|t| taking != Some(t.id)) { t.warm(pos, cycle) } }
    }
    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Play { pos } => { self.end_recording(); self.end_jam(); self.playing = true; self.jump(pos) }
            Msg::Seek { pos } => if self.recording.is_none() && self.taking.is_none() { self.jump(pos) },
            Msg::Record { pos, from, track, recording, quiet } => {
                self.end_recording(); self.end_jam();
                self.shared.rounds.store(0, Relaxed);
                self.recording = recording; self.taking = Some(track);
                // A sampler pad records while the song stands still.
                if quiet { self.playing = false; self.hush(); return }
                self.playing = true; self.from = from; self.counting = from - pos;
                // The tuners hear the song at the end of the count-in (see `render`).
                if self.counting > 0 { self.hush(); self.pos = pos } else { self.jump(from) }
            }
            Msg::Stop => { self.end_recording(); self.playing = false; self.hush() }
            Msg::Plan(mut plan) => {
                let was = self.pos;
                self.pos = (was as f64 * plan.scale).round() as i64;
                // A stretched sound goes on with its new speed and pitch, without a gap.
                for t in &mut plan.tracks { if let Some(old) = self.plan.tracks.iter_mut().find(|o| o.id == t.id) {
                    for q in &mut t.pieces { if let Some(f) = &mut q.flow { if let Some(o) = old.pieces.iter_mut().find(|o| o.flow.is_some() && Arc::ptr_eq(&o.clip, &q.clip)) {
                        if let Some(g) = &mut o.flow { f.follow(g, was - o.at + o.from, self.pos - q.at + q.from) }
                    } } }
                } }
                // A track comes from its finished sound or goes to it: the old track stays until the new one is heard.
                for t in &mut plan.tracks {
                    let Some(o) = self.plan.tracks.iter_mut().find(|o| o.id == t.id) else { continue };
                    if let Some(w) = &mut t.swap {
                        std::mem::swap(&mut w.old, o);
                        (w.on, w.wait) = (0.0, if self.playing && !t.print && w.old.print && w.old.key == t.key { Swap::HIDE } else { 0 });
                    } else {
                        t.swap = o.swap.take();
                        if let Some(w) = &mut t.swap { if t.key != o.key || t.volume != o.volume || t.pans != o.pans { w.wait = 0 } }
                    }
                    if let Some(w) = &mut t.swap { (w.old.vol, w.old.pan, w.old.silent) = (t.vol, t.pan, t.silent) }
                }
                for t in plan.tracks.iter_mut().chain(std::iter::once(&mut plan.master)) {
                    let mut old = self.plan.tracks.iter_mut().chain(std::iter::once(&mut self.plan.master)).find(|o| o.id == t.id);
                    if let Some(o) = old.as_mut().filter(|o| !Arc::ptr_eq(&o.sound, &t.sound) || t.strip.is_some() && o.base != t.base) { if let Some(s) = &mut o.strip { s.voices.change(&o.sound, &t.sound) } }
                    if t.strip.is_none() {
                        match old { Some(o) if o.shape == t.shape => t.strip = o.strip.take(), _ => self.shared.lost.store(true, Relaxed) }
                        if let Some(mut s) = t.strip.take() { s.follow(t); t.strip = Some(s) }
                    } else if let Some(o) = old.filter(|o| o.base == t.base && o.strip.is_some()) {
                        if let (Some(mut s), Some(was)) = (t.strip.take(), o.strip.take()) {
                            if let Some(gone) = s.replace(was) { if let Err(rtrb::PushError::Full(x)) = self.trash.push(Trash::Strip(gone)) { std::mem::forget(x) } }
                            s.follow(t); t.strip = Some(s);
                        }
                    } else {
                      if let (Some(s), Some(o)) = (&mut t.strip, self.plan.tracks.iter().find(|o| o.id == t.id).and_then(|o| o.strip.as_ref())) { s.after(o); s.voices.after(&o.voices) }
                      if self.playing && self.counting < WARMUP && self.taking != Some(t.id) { t.warm(self.pos, plan.cycle) } }
                }
                for t in &mut plan.tracks { if let Some(s) = &mut t.strip { if t.pieces.iter().any(|q| q.flow.is_some()) { s.moved(self.pos - was) } else if plan.scale != 1.0 { s.anew(plan.scale) } } }
                let old = std::mem::replace(&mut self.plan, plan);
                self.discard(Trash::Plan(old));
            }
            Msg::Arm(id) => self.armed = id,
            Msg::Monitor(on) => { self.monitor = on; self.shared.monitor.store(on, Relaxed) }
            Msg::Touch { track, note, vel } => if let Some(t) = self.plan.tracks.iter_mut().find(|t| t.id == track) { if let Some(s) = &mut t.strip { if vel > 0.0 { s.voices.on(&t.sound, note, vel, 0, i64::MAX, true) } else { s.voices.off(note) } } },
            Msg::Jam(mut jam) => {
                // An edit of the running pattern goes on at the same place.
                if let (Some(new), Some(old)) = (&mut jam, &self.jam) { if new.track == old.track && new.len == old.len { new.pos = old.pos } }
                self.end_jam(); if !self.playing { self.jam = jam } else if let Some(j) = jam { self.discard(Trash::Jam(j)) }
            }
            Msg::Live { track, which, at } => {
                let beat = self.plan.beat;
                if let Some(l) = self.plan.tracks.iter_mut().find(|t| t.id == track).and_then(|t| t.strip.as_mut()).and_then(|s| s.live.as_mut()) {
                    match which { 0 => l.filter = at, 1 => l.gater = at, 2 => l.again(at.map(|a| (beat / a.0.max(0.25) as f64) as usize)), _ => l.stop(at.map(|_| beat as usize)) }
                }
            }
            Msg::Preview(None, ..) => if let Some(e) = &mut self.preview { e.end = true },
            Msg::Preview(Some(clip), again, hand) => if let Some(old) = self.preview.replace(Example { clip, at: 0, again, hand, gain: 0.0, end: false }) { self.discard(Trash::Example(old)) },
            Msg::Calibrate(c) => { self.end_recording(); self.playing = false; self.hush(); if let Some(old) = self.calibration.replace(c) { self.discard(Trash::Calibration(old)) } }
        }
    }

    /// The phone is too slow for this part of the song: a take gets its sound and the song goes on, but nobody hears it.
    pub fn hear(&mut self, input: &[f32]) { self.work(Some(input), None, input.len()) }
    pub fn process(&mut self, input: Option<&[f32]>, output: &mut [f32]) { let n = output.len() / 2; self.work(input, Some(output), n) }
    fn work(&mut self, input: Option<&[f32]>, mut output: Option<&mut [f32]>, total: usize) {
        while let Ok(msg) = self.inbox.pop() { self.handle(msg) }
        while let Some(msg) = self.shared.fingers.pop() { self.handle(msg) }
        let padded = self.shared.padded.swap(0, Relaxed);
        if let Some(r) = self.recording.as_mut() { r.skip += padded as i64 }
        if let Some(c) = self.calibration.as_mut() { c.skip += padded as usize }
        let two = std::mem::take(&mut self.given) == total && input.is_some();
        if input.is_some() { self.shared.wide.store(two, Relaxed) }
        let clock = self.shared.clock.swap(0, Relaxed);
        self.shared.frames_max.fetch_max(total as u32, Relaxed);
        let mut at = 0;
        while at < total {
            let mut n = CHUNK.min(total - at);
            if self.playing {
                // A block ends exactly at the end of the count-in and of the cycle.
                if self.counting > 0 { n = n.min(self.counting as usize) }
                else if let Some((_, b)) = self.plan.cycle { if self.pos < b { n = n.min((b - self.pos) as usize) } }
            }
            self.clock = if clock == 0 { 0 } else { clock + nanos(at) };
            let mut mic = [0.0f32; CHUNK];
            if let Some(input) = input { for (d, s) in mic[..n].iter_mut().zip(&input[at..at + n]) { *d = if s.is_finite() { *s } else { 0.0 } } }
            let mut side = mic;
            if two { for (d, s) in side[..n].iter_mut().zip(&self.right[at..at + n]) { *d = if s.is_finite() { *s } else { 0.0 } } }
            self.chunk(&mic[..n], &side[..n], output.as_mut().map(|o| &mut o[at * 2..(at + n) * 2]));
            at += n;
        }
        let s = &self.shared;
        s.level(std::mem::take(&mut self.peak));
        s.position.store(self.pos, Relaxed);
        s.playing.store(self.playing, Relaxed);
        s.over.store(self.playing && self.pos >= self.plan.end && self.plan.cycle.is_none_or(|(_, b)| self.pos >= b), Relaxed);
        s.recording.store(self.taking.is_some(), Relaxed);
        s.counting.store(self.counting > 0, Relaxed);
        s.callbacks.fetch_add(1, Relaxed);
    }

    /// The song goes on by one block.
    fn step(&mut self, n: usize) {
        if !self.playing { return }
        self.pos += n as i64;
        if self.counting > 0 { self.counting -= n as i64 }
        else if let Some((a, b)) = self.plan.cycle { if self.pos == b { self.pos = a; self.shared.rounds.fetch_add(1, Relaxed); } }
    }

    /// `mic` and `side` are the left and the right side of the microphone. They are the same when it has only one.
    fn chunk(&mut self, mic: &[f32], side: &[f32], out: Option<&mut [f32]>) {
        let n = mic.len();
        self.peak[0] = mic.iter().chain(side).fold(self.peak[0], |p, s| p.max(s.abs()));
        if self.calibration.is_some() { return self.calibrate(mic, out) }
        if let Some(r) = self.recording.as_mut() {
            let skip = r.skip.min(n as i64).max(0) as usize;
            r.skip -= skip as i64;
            if skip < n && r.flags.first.load(Relaxed) == 0 { r.flags.first.store(if self.clock == 0 { -1 } else { self.clock + nanos(skip) }, Relaxed) }
            for (i, (s, t)) in mic[skip..].iter().zip(&side[skip..]).enumerate() {
                // The queue holds 10 s. If it still fills up, the take is damaged, and the app tells the user.
                if r.stereo && r.sink.slots() < 2 || r.sink.push(*s).is_err() || r.stereo && r.sink.push(*t).is_err() { r.flags.dropped.fetch_add((n - skip - i) as u64, Relaxed); break; }
            }
        }
        let count_in = self.playing && self.counting > 0;
        let now = Now { pos: self.pos, play: self.playing && !count_in, cycle: self.plan.cycle, free: self.free, lead: if count_in { self.counting } else { 0 }, live: true };
        if let Some(j) = &mut self.jam {
            if let Some(t) = self.plan.tracks.iter_mut().find(|t| t.id == j.track) { if let Some(s) = &mut t.strip {
                for h in &j.hits { let mut d = h.at - j.pos; if d < 0 { d += j.len } if d < n as i64 { s.voices.on(&t.sound, h.note, h.vel, d as usize, h.len, false) } }
            } }
            j.pos += n as i64;
            if j.pos >= j.len { j.pos -= j.len }
        }
        let Some(out) = out else { return self.skip(now, n) };
        let (mut left, mut right) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let (left, right) = (&mut left[..n], &mut right[..n]);
        // The detector of the tuner page. It was 5/6 of the load of a page with pads.
        let (sung, target, voiced) = if self.shared.deaf.load(Relaxed) { (0.0, 0.0, false) } else { self.ear.hear(mic) };
        self.shared.sung.store(sung.to_bits(), Relaxed); self.shared.target.store(target.to_bits(), Relaxed); self.shared.voiced.store(voiced, Relaxed);

        let (mut wet, mut far) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
        let want = if self.monitor { 1.0 } else { 0.0 };
        let hear = self.monitor || self.monitor_gain > 0.0;
        if hear { for i in 0..n { let g = toward(&mut self.monitor_gain, want, RAMP); wet[i] = mic[i] * g; far[i] = side[i] * g } }
        let mut busy = false;
        for t in &mut self.plan.tracks {
            let mine = t.id == self.armed;
            let look = self.shared.scope.slot(t.id);
            if let Some(s) = &mut t.strip { s.tap = look; if look.is_some() { (s.heard, s.cut) = ([[0.0; CHUNK]; 4], [0.0; 4]) } }
            t.sound(now, self.taking == Some(t.id) && !t.pieces.is_empty(), (hear && mine).then_some([&wet[..n], &far[..n]]), self.plan.beat, left, right);
            if let Some(s) = t.strip.as_ref().filter(|_| look.is_some()) { self.shared.scope.put(&s.heard, n, &s.cut) }
            if let Some(note) = self.shared.head.note(t.id) { self.shared.head.put(t.strip.as_ref().and_then(|s| s.voices.place(&t.sound, note))) }
            busy |= t.strip.as_ref().is_some_and(|s| s.voices.busy());
        }
        for t in self.plan.tracks.iter_mut().chain(std::iter::once(&mut self.plan.master)) {
            if let Some(o) = t.strip.as_mut().and_then(|s| s.over()) { if let Err(rtrb::PushError::Full(x)) = self.trash.push(Trash::Strip(o)) { std::mem::forget(x) } }
        }
        for t in &mut self.plan.tracks { if let Some(w) = t.swap.take_if(|w| w.on >= 1.0) { if let Err(rtrb::PushError::Full(x)) = self.trash.push(Trash::Swap(w)) { std::mem::forget(x) } } }
        // Loops that a finger starts first begin at their start; the next ones join in time.
        self.free = if busy { self.free + n as i64 } else { 0 };
        self.plan.bus(now, left, right);
        if let Some(e) = &mut self.preview {
            let place = f64::from_bits(self.shared.hand.load(Relaxed));
            for i in 0..n {
                let g = toward(&mut e.gain, if e.end { 0.0 } else if e.hand.is_some() { 1.0 } else { 0.8 }, RAMP);
                let y = if let Some(f) = &mut e.hand { f.hold(&e.clip, place) } else { e.clip.at(e.at) };
                left[i] += y[0] * g; right[i] += y[1] * g;
                if e.hand.is_none() { e.at += 1 }
                if e.again && e.at >= e.clip.frames() as i64 { e.at = 0 }
            }
            if e.end && e.gain <= 0.0 || e.at > e.clip.frames() as i64 { if let Some(e) = self.preview.take() { self.discard(Trash::Example(e)) } }
        }
        self.clicks(count_in, left, right);
        self.step(n);
        self.master.run(left, right);
        if self.back < 1.0 { for i in 0..n { let w = soft(toward(&mut self.back, 1.0, RAMP * 2.0)); left[i] *= w; right[i] *= w } }
        for i in 0..n {
            out[i * 2] = left[i]; out[i * 2 + 1] = right[i];
            self.peak = [self.peak[0], self.peak[1].max(left[i].abs()), self.peak[2].max(right[i].abs())];
        }
    }

    fn clicks(&mut self, count_in: bool, left: &mut [f32], right: &mut [f32]) {
        if count_in { self.master.clicks(&self.plan, self.pos, self.from, left, right) }
        else if self.playing && self.plan.click { self.master.clicks(&self.plan, self.pos, 0, left, right) }
    }
    /// This block is left out. The notes, the loops and the metronome go on, so the next block is in its right place and comes up in 5 ms.
    fn skip(&mut self, now: Now, n: usize) {
        let mut busy = false;
        for t in &mut self.plan.tracks {
            t.skip(now, self.taking == Some(t.id) && !t.pieces.is_empty(), self.plan.beat, n);
            busy |= t.strip.as_ref().is_some_and(|s| s.voices.busy());
        }
        self.free = if busy { self.free + n as i64 } else { 0 };
        let [mut left, mut right] = [[0.0f32; CHUNK]; 2];
        self.clicks(now.lead > 0, &mut left[..n], &mut right[..n]);
        self.back = 0.0;
        self.step(n);
    }

    fn calibrate(&mut self, mic: &[f32], mut out: Option<&mut [f32]>) {
        let Some(c) = self.calibration.as_mut() else { return };
        for (i, s) in mic.iter().enumerate() {
            let phase = c.out % c.every;
            let probe = if phase < c.probe.len() && c.out + c.every <= c.capture.len() { c.probe[phase] } else { 0.0 };
            if let Some(out) = &mut out { out[i * 2] = probe; out[i * 2 + 1] = probe }
            c.out += 1;
            if c.skip > 0 { c.skip -= 1 } else if c.at < c.capture.len() { c.capture[c.at] = *s; c.at += 1 }
        }
        // A microphone that never gets ready must not hold the song back.
        if c.at >= c.capture.len() || c.out >= c.capture.len() * 2 { if let Some(c) = self.calibration.take() { self.discard(Trash::Calibration(c)) } }
    }
}
