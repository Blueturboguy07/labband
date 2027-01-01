//! The Splitter at work, on a thread of its own: the trained nets (unet.rs) say what is voice, drums and bass, and the engine without a model (split.rs) finds the small parts inside of these.
//! The song stays on the disk and the work goes part by part, so 15 minutes need as much memory as one.
//! All stems together are the song again: the last one is what the others leave.
use crate::audio::Shared;
use crate::disk::{self, Samples};
#[cfg(not(target_vendor = "apple"))]
use crate::print::step_back;
use crate::sampler::Source;
use crate::split::{stems, Splitter};
use crate::synth::Clip;
use crate::unet::{Hands, Net, Waves, TONES};
use crate::wav::{FloatWriter, Pcm16Writer};
use crate::SR;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU8, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::Instant;

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }

/// The files of the nets in the app, in the order of the model: voice, drums, bass, the rest.
pub const NETS: [&str; 4] = ["split-voice", "split-drums", "split-bass", "split-other"];
const VOICE: usize = 0;
const DRUMS: usize = 1;
const REST: usize = 3;

const N: usize = Waves::N;
const HOP: usize = N / 4;
const HALF: usize = N / 2;
/// Windows that a net hears at once: 5.5 s.
const PART: usize = 256;
/// Parts that one net does before the next net comes into the memory.
const BLOCK: usize = 4;
/// The nets know the tones up to 12 kHz. Over that, a stem gets as much as of its highest tones here.
const HIGH: usize = 200;
/// The nets learned with finished songs. This loudness gave the best stems of real songs.
const LOUD: f32 = 0.126; // -18 dB
/// The voice wins a little more than the nets say: less of it stays in the music.
const VOICE_FIRST: f32 = 1.4;
/// Bytes that stay free on the phone.
const SPARE: u64 = 50_000_000;

/// What the thread tells, and the sign to stop.
#[derive(Default)]
struct Desk { stop: AtomicBool, /** How much is done, 0 to 1. */ part: AtomicU32, /** Seconds that are left. */ left: AtomicU32, engine: AtomicU8, end: Mutex<Option<Res<()>>> }
/// Which engine works: the page does not show it, the tests print it.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum Engine { /** The phone is measured. */ Unknown, /** All four nets. */ Nets, /** Only the net of the voice: four times faster. */ Voice, /** The engine without a model. */ Plain }

/// A song, and the stems that it becomes.
pub struct Order { pub clip: Arc<Clip>, /** First sample and length. */ pub from: i64, pub frames: usize, pub names: Vec<String>, /** One file for each name. */ pub files: Vec<PathBuf>, /** A folder for a sound between the two engines. */ pub room: PathBuf, pub nets: Option<[Source; 4]>, /** For a test. Else the phone decides. */ pub engine: Option<Engine>, pub threads: Option<usize>, pub plain: bool }
/// The work goes on until this goes away.
pub struct Job { desk: Arc<Desk>, pub clips: Vec<String>, pub seconds: f64, pub id: u64 }
impl Drop for Job { fn drop(&mut self) { self.desk.stop.store(true, Relaxed) } }
impl Job {
    pub fn start(order: Order, clips: Vec<String>, id: u64, shared: Arc<Shared>) -> Res<Self> {
        let ch = if order.clip.stereo { 2 } else { 1 };
        // 16 bits for each stem, and floats for the sound between the engines.
        let bytes = order.frames * ch * (2 * order.names.len() + if open(&order.names).is_some() { 4 } else { 0 });
        if order.files.first().and_then(|f| disk::free(f.parent()?)).is_some_and(|free| free < bytes as u64 + SPARE) { return Err("disk_full".into()) }
        let (desk, seconds) = (Arc::new(Desk::default()), order.frames as f64 / SR as f64);
        let mine = desk.clone();
        std::thread::Builder::new().name("splitter".into()).spawn(move || {
            #[cfg(not(target_vendor = "apple"))]
            step_back();
            let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(&order, &mine, &shared))).unwrap_or(Err("split_failed".into()));
            if done.is_err() || mine.stop.load(Relaxed) { for f in &order.files { let _ = fs::remove_file(half(f)); let _ = fs::remove_file(f); } }
            *mine.end.lock().unwrap_or_else(|p| p.into_inner()) = Some(done);
        }).map_err(err)?;
        Ok(Self { desk, clips, seconds, id })
    }
    /// How much is done, and the seconds that are left (None = not known yet).
    pub fn now(&self) -> (f32, Option<f32>) { let left = f32::from_bits(self.desk.left.load(Relaxed)); (f32::from_bits(self.desk.part.load(Relaxed)), (left > 0.0).then_some(left)) }
    pub fn engine(&self) -> &'static str { ["", "nets", "voice", "plain"][self.desk.engine.load(Relaxed) as usize & 3] }
    /// The result, one time.
    pub fn end(&self) -> Option<Res<()>> { self.desk.end.lock().unwrap_or_else(|p| p.into_inner()).take() }
}
/// A file gets its name when it is complete. The cleaner of old sounds takes a half one.
fn half(f: &Path) -> PathBuf { f.with_extension("half") }
/// The stem that the second engine opens: its net, the names of its parts (the last one takes what is left), or None.
fn open(names: &[String]) -> Option<(usize, Vec<&str>)> {
    let some = |of: &[&'static str]| -> Vec<&str> { of.iter().copied().filter(|n| names.iter().any(|m| m == n)).collect() };
    if !some(&["Lead Vocals", "Backing Vocals"]).is_empty() { return Some((VOICE, some(&["Backing Vocals", "Lead Vocals"]))) }
    if !some(&["Kick", "Snare"]).is_empty() { return Some((DRUMS, some(&["Kick", "Snare", "Cymbals", "Toms", "Other Drums", "Others"]))) }
    if !some(&["Guitar", "Piano", "Strings"]).is_empty() { return Some((REST, some(&["Guitar", "Piano", "Strings", "Others"]))) }
    None
}

/// 16 bits end at the full level. The stems of a song that goes over it are floats, or they lose its highest peaks.
enum Stem { Short(Pcm16Writer), Float(FloatWriter) }
impl Stem {
    fn write(&mut self, x: &[f32]) -> std::io::Result<()> { match self { Stem::Short(w) => w.write(x), Stem::Float(w) => w.write(x) } }
    fn commit(&mut self) -> std::io::Result<()> { match self { Stem::Short(w) => w.commit(), Stem::Float(w) => w.commit() } }
}
struct Files { all: Vec<Stem> }
impl Files {
    fn new(o: &Order) -> Res<Self> {
        let ch = if o.clip.stereo { 2 } else { 1 };
        // `Job::start` counted two bytes for each number of a stem. These have four: a full phone gets 16 bits.
        let room = || o.files.first().and_then(|f| disk::free(f.parent()?)).is_none_or(|free| free > (o.frames * ch * (4 * o.names.len() + 4)) as u64 + SPARE);
        let float = (o.from..o.from + o.frames as i64).any(|i| { let s = o.clip.at(i); s[0].abs().max(s[1].abs()) > 1.0 }) && room();
        let one = |f: &PathBuf| Ok(if float { Stem::Float(FloatWriter::create(&half(f), ch as u16)?) } else { Stem::Short(Pcm16Writer::create(&half(f), ch as u16)?) });
        Ok(Self { all: o.files.iter().map(one).collect::<std::io::Result<_>>().map_err(err)? })
    }
    fn finish(mut self, o: &Order) -> Res<()> { for w in &mut self.all { w.commit().map_err(err)? } drop(self); for f in &o.files { fs::rename(half(f), f).map_err(err)? } Ok(()) }
}
/// The steps of the work and their time: this makes the progress bar and "About 2 minutes remaining".
struct Clock<'a> { desk: &'a Desk, last: Instant, run: f32, done: f32, all: f32, /** Seconds for one step, from the first measurement. */ guess: f32 }
impl Clock<'_> {
    fn step(&mut self, n: f32) {
        // The first steps say little: the measurement counts like 8 steps. A phone that stopped the app in the background says nothing about the next steps.
        let one = (self.run + self.guess * 8.0) / (self.done + 8.0);
        self.run += std::mem::replace(&mut self.last, Instant::now()).elapsed().as_secs_f32().min(one * n * 8.0);
        self.done += n;
        let (part, one) = (self.done / self.all, (self.run + self.guess * 8.0) / (self.done + 8.0));
        self.desk.part.store(part.min(0.999).to_bits(), Relaxed);
        self.desk.left.store(((self.all - self.done).max(0.0) * one).max(0.1).to_bits(), Relaxed);
    }
}
fn work(o: &Order, desk: &Desk, shared: &Shared) -> Res<()> {
    let tell = |e: Engine| desk.engine.store(e as u8, Relaxed);
    // When a net does not open, the other engine begins from the start of the song.
    if let Some(from) = o.nets.as_ref().filter(|_| o.engine != Some(Engine::Plain)) {
        if let Some((engine, guess)) = choose(o, from, desk, shared).filter(|e| e.0 != Engine::Plain) {
            tell(engine);
            if with_nets(o, from, engine, guess, desk, shared)?.is_some() { return Ok(()) }
        }
    }
    tell(Engine::Plain);
    let mut files = Files::new(o)?;
    let mut s = Splitter::part_of(o.clip.clone(), o.from, o.frames, stems(&o.names.iter().map(String::as_str).collect::<Vec<_>>()));
    let begin = Instant::now();
    while !s.done() {
        if desk.stop.load(Relaxed) { return Ok(()) }
        for (new, w) in s.step().iter().zip(&mut files.all) { w.write(new).map_err(err)? }
        desk.part.store(s.part().min(0.999).to_bits(), Relaxed);
        desk.left.store((begin.elapsed().as_secs_f32() * (1.0 - s.part()) / s.part().max(0.01)).max(0.1).to_bits(), Relaxed);
    }
    files.finish(o)
}

/// The threads for the next part. A song that plays and a take come first.
fn threads(o: &Order, shared: &Shared) -> usize {
    let all = std::thread::available_parallelism().map_or(1, |n| n.get());
    if shared.recording.load(Relaxed) || shared.counting.load(Relaxed) { return 1 }
    o.threads.unwrap_or(if shared.playing.load(Relaxed) { all / 4 } else { all - 1 }.clamp(1, 4))
}
/// Parts of a song with so many windows: where a net begins to hear, and the windows that count. The last one begins earlier, so it is a whole one too.
fn parts(windows: usize) -> Vec<(usize, usize, usize)> { (0..windows.div_ceil(PART)).map(|i| (i * PART, ((i + 1) * PART).min(windows))).map(|(a, z)| (if z - a < PART { windows.saturating_sub(PART) } else { a }, a, z)).collect() }
fn windows(frames: usize) -> usize { (frames + N - HOP).div_ceil(HOP) }

/// Measures the phone with 2.7 s of the song, and takes the best engine that is ready in time. Gives it with the seconds for one part in one net.
fn choose(o: &Order, from: &[Source; 4], desk: &Desk, shared: &Shared) -> Option<(Engine, f32)> {
    let net = Net::open(&from[VOICE])?;
    let hands = Hands { threads: threads(o, shared), stop: &desk.stop, plain: o.plain };
    let (x, many) = (Ear::new(o).picture(windows(o.frames) / 2, PART / 2, PART / 2, &hands), parts(windows(o.frames)).len() as f32);
    // The first run wakes the phone up.
    net.run(&x, &hands);
    let begin = Instant::now();
    net.run(&x, &hands);
    let one = begin.elapsed().as_secs_f32() * 2.0;
    let (seconds, full) = (o.frames as f32 / SR as f32, one * many * 4.0);
    if let Some(e) = o.engine { return Some((e, one)) }
    // Nobody waits longer than the song lasts, and not over 10 minutes: then the engine without a model is the better one.
    let patience = seconds.clamp(60.0, 600.0);
    // Only the net of the voice is nearly as good (4.7 and not 4.9 dB) and four times faster.
    let voice = match open(&o.names) { None => o.names.len() == 2, Some((stem, _)) => stem == VOICE };
    Some((if full < if voice { (seconds / 4.0).max(30.0) } else { patience } { Engine::Nets } else if voice && full / 4.0 < patience { Engine::Voice } else { Engine::Plain }, one))
}

/// Reads the song in windows of 85 ms.
struct Ear<'a> { o: &'a Order, waves: Waves, gain: f32 }
impl<'a> Ear<'a> {
    fn new(o: &'a Order) -> Self {
        // The loudness of the parts that sound: a long silence says nothing about it.
        let power: Vec<f32> = (0..o.frames).step_by(HOP).map(|a| (a..(a + HOP).min(o.frames)).step_by(4).map(|i| { let s = o.clip.at(o.from + i as i64); s[0] * s[0] + s[1] * s[1] }).sum::<f32>() / (HOP / 2) as f32).collect();
        let mean = |x: &mut dyn Iterator<Item = f32>| { let (s, n) = x.fold((0.0f64, 0.0f64), |a, v| (a.0 + v as f64, a.1 + 1.0)); (s / n.max(1.0)) as f32 };
        let all = mean(&mut power.iter().copied());
        let loud = mean(&mut power.iter().copied().filter(|p| *p > all * 0.001)).sqrt();
        Self { o, waves: Waves::new(), gain: if loud > 1e-6 { LOUD / loud } else { 1.0 } }
    }
    /// The tones of window `t`. The left side is the real part, the right side the imaginary part.
    fn hear(&self, t: usize, re: &mut [f32], im: &mut [f32], room: &mut [Vec<f32>; 2]) {
        let from = t as i64 * HOP as i64 - (N - HOP) as i64;
        for k in 0..N { let i = from + k as i64; let s = if (0..self.o.frames as i64).contains(&i) { self.o.clip.at(self.o.from + i) } else { [0.0; 2] }; re[k] = s[0] * self.waves.fade[k]; im[k] = s[1] * self.waves.fade[k] }
        let [a, b] = room;
        self.waves.tones(re, im, a, b);
    }
    /// What the nets hear of `many` windows from `first`: the strength of the tones, [left, right][window][tone]. After the end of the song it is silent.
    fn picture(&self, first: usize, many: usize, wanted: usize, hands: &Hands) -> Vec<f32> {
        let (all, each) = (windows(self.o.frames), many * TONES);
        let out = Mutex::new(vec![0.0f32; 2 * each]);
        hands.each(many.min(wanted).min(all.saturating_sub(first)).div_ceil(16), |job| {
            let (mut re, mut im, mut room) = (vec![0.0f32; N], vec![0.0f32; N], [vec![0.0f32; N], vec![0.0f32; N]]);
            let (a0, z) = (job * 16, ((job + 1) * 16).min(many).min(all - first));
            let (mut left, mut right) = (vec![0.0f32; (z - a0) * TONES], vec![0.0f32; (z - a0) * TONES]);
            for t in a0..z {
                self.hear(first + t, &mut re, &mut im, &mut room);
                for k in 0..TONES { let ([a, b], [c, d]) = sides(&re, &im, k); left[(t - a0) * TONES + k] = (a * a + b * b).sqrt() * self.gain; right[(t - a0) * TONES + k] = (c * c + d * d).sqrt() * self.gain }
            }
            let mut out = out.lock().unwrap_or_else(|p| p.into_inner());
            out[a0 * TONES..][..left.len()].copy_from_slice(&left);
            out[each + a0 * TONES..][..right.len()].copy_from_slice(&right);
        });
        out.into_inner().unwrap_or_else(|p| p.into_inner())
    }
}
/// Tone `k` of the left and of the right side, out of the two sides in one.
#[inline(always)]
fn sides(re: &[f32], im: &[f32], k: usize) -> ([f32; 2], [f32; 2]) { let j = (N - k) % N; ([(re[k] + re[j]) * 0.5, (im[k] - im[j]) * 0.5], [(im[k] + im[j]) * 0.5, (re[j] - re[k]) * 0.5]) }

/// The way with the nets. None = a net does not open.
fn with_nets(o: &Order, from: &[Source; 4], engine: Engine, guess: f32, desk: &Desk, shared: &Shared) -> Res<Option<()>> {
    let mut files = Files::new(o)?;
    let (all, hands) = (windows(o.frames), threads(o, shared) as f32);
    let (list, used) = (parts(all), if engine == Engine::Voice { 1 } else { 4 });
    let inside = open(&o.names);
    // The stems that come from a mask: a net, and its file (None = the second engine opens it).
    let file = |name: &str| o.names.iter().position(|n| n == name);
    let made: Vec<(usize, Option<usize>)> = match &inside {
        Some((net, _)) if *net != REST => vec![(*net, None)],
        _ => ["Vocals", "Drums", "Bass"].iter().enumerate().filter_map(|(net, name)| Some((net, Some(file(name)?)))).collect(),
    };
    let stem = inside.as_ref().map(|i| i.0);
    let others = file("Others").ok_or("no_split")?;
    // The second engine needs for a part as long as one net on one thread.
    let mut clock = Clock { desk, last: Instant::now(), run: 0.0, done: 0.0, all: list.len() as f32 * (used as f32 + 0.3 + if inside.is_some() { hands.powf(0.8) * 0.8 } else { 0.0 }), guess };
    let (ear, ch) = (Ear::new(o), if o.clip.stereo { 2 } else { 1 });
    let mut lost = false; // a net did not open
    let mut nets = |put: &mut dyn FnMut(&[f32]) -> std::io::Result<()>| -> std::io::Result<()> {
        let end = || std::io::Error::other("");
        let mut tails = vec![vec![0.0f32; (N - HOP) * ch]; made.len()];
        let mut sent = 0;
        for block in list.chunks(BLOCK) {
            let hands = Hands { threads: threads(o, shared), stop: &desk.stop, plain: o.plain };
            let (low, first, last) = (block.iter().map(|p| p.0).min().unwrap_or(0), block[0].1, block[block.len() - 1].2);
            // One more part than needed is there when the last one begins earlier.
            let long = (last - low).max(PART);
            let x = ear.picture(low, long, long, &hands);
            // How sure each net is, for each side, window and tone. 16 bits.
            let (size, mut sure) = ((last - first) * TONES, vec![]);
            for from in &from[..used] {
                let Some(net) = Net::open(from) else { lost = true; return Err(end()) };
                let mut mine = vec![0u16; 2 * size];
                for (at, a, z) in block {
                    if desk.stop.load(Relaxed) { return Err(end()) }
                    let mut part = Vec::with_capacity(2 * PART * TONES);
                    for side in 0..2 { part.extend_from_slice(&x[(side * long + at - low) * TONES..][..PART * TONES]) }
                    let y = net.run(&part, &hands);
                    for side in 0..2 { for (to, v) in mine[side * size + (a - first) * TONES..][..(z - a) * TONES].iter_mut().zip(&y[(side * PART + a - at) * TONES..]) { *to = (v * 65_535.0) as u16 } }
                    clock.step(1.0);
                }
                sure.push(mine);
            }
            drop(x);
            if desk.stop.load(Relaxed) { return Err(end()) }
            let mut sound = blend(&ear, &sure, &made, first, last, ch, &hands);
            for (s, tail) in sound.iter_mut().zip(&mut tails) { for (a, b) in s.iter_mut().zip(tail.iter()) { *a += b } let n = s.len() - tail.len(); tail.copy_from_slice(&s[n..]) }
            if desk.stop.load(Relaxed) { return Err(end()) }
            // Window t begins N - HOP samples before t * HOP, so these samples of the song are complete now.
            let skip = if first == 0 { N - HOP } else { 0 };
            let many = if last == all { o.frames - sent } else { (last - first) * HOP - skip };
            let mut song = vec![0.0f32; many * ch];
            for (i, to) in song.chunks_exact_mut(ch).enumerate() { to.copy_from_slice(&o.clip.at(o.from + (sent + i) as i64)[..ch]) }
            let mut write = |w: Option<usize>, x: &[f32]| match w { Some(f) => files.all[f].write(x), None => put(x) };
            for (s, (_, to)) in sound.iter().zip(&made) { let s = &s[skip * ch..][..many * ch]; for (a, b) in song.iter_mut().zip(s) { *a -= b } write(*to, s)? }
            // What is left: the last stem, or the sound for the second engine. With single drums it is not complete yet.
            if stem != Some(DRUMS) { write((stem != Some(REST)).then_some(others), &song)? }
            sent += many;
            clock.step(0.3 * block.len() as f32);
        }
        Ok(())
    };
    let between = if inside.is_none() { nets(&mut |_| Ok(())).map(|_| None) } else {
        let mut why = Ok(());
        let sound = Samples::nameless(&o.room, o.clip.stereo, |put| { why = nets(put); if why.is_ok() { Ok(()) } else { Err(std::io::Error::other("")) } });
        // No sound and no reason: the disk did not take the end of the file.
        why.and_then(|_| sound.ok_or(std::io::ErrorKind::StorageFull.into())).map(Some)
    };
    if desk.stop.load(Relaxed) { return Ok(Some(())) }
    let between = match between { Ok(b) => b, Err(_) if lost => return Ok(None), Err(e) => return Err(err(e)) };
    if let (Some(audio), Some((net, names))) = (between, inside) {
        let to: Vec<usize> = names.iter().filter_map(|n| file(n)).collect();
        let mut s = Splitter::part_of(Arc::new(Clip { audio, stereo: o.clip.stereo }), 0, o.frames, stems(&names));
        s.played = net == REST;
        let (start, mut before, mut sent) = (clock.all - clock.done, 0.0, 0);
        while !s.done() {
            if desk.stop.load(Relaxed) { return Ok(Some(())) }
            let mut new = s.step();
            // What the drums do not take goes back to the other instruments.
            if let (DRUMS, Some((left, drums))) = (net, new.split_last_mut()) {
                for (i, to) in left.chunks_exact_mut(ch).enumerate() { to.copy_from_slice(&o.clip.at(o.from + (sent + i) as i64)[..ch]) }
                for d in drums { for (a, b) in left.iter_mut().zip(d.iter()) { *a -= b } }
                sent += left.len() / ch;
            }
            for (new, f) in new.iter().zip(&to) { files.all[*f].write(new).map_err(err)? }
            clock.step((s.part() - before) * start);
            before = s.part();
        }
    }
    files.finish(o).map(Some)
}

/// The sound of each stem for the windows first..last, with the ends that the next block needs.
fn blend(ear: &Ear, sure: &[Vec<u16>], made: &[(usize, Option<usize>)], first: usize, last: usize, ch: usize, hands: &Hands) -> Vec<Vec<f32>> {
    const JOB: usize = 32;
    let size = (last - first) * TONES;
    let out = Mutex::new(vec![vec![0.0f32; ((last - first) * HOP + N - HOP) * ch]; made.len()]);
    hands.each((last - first).div_ceil(JOB), |job| {
        let (a, z) = (job * JOB, ((job + 1) * JOB).min(last - first));
        let (mut re, mut im, mut room) = (vec![0.0f32; N], vec![0.0f32; N], [vec![0.0f32; N], vec![0.0f32; N]]);
        let (mut yr, mut yi) = (vec![0.0f32; N], vec![0.0f32; N]);
        let mut mine = vec![vec![0.0f32; ((z - a) * HOP + N - HOP) * ch]; made.len()];
        let mut mask = vec![[vec![0.0f32; HALF + 1], vec![0.0f32; HALF + 1]]; made.len()];
        for t in a..z {
            ear.hear(first + t, &mut re, &mut im, &mut room);
            for side in 0..2 {
                let row = |n: usize| &sure[n][side * size + t * TONES..][..TONES];
                for f in 0..TONES {
                    let v = |n: usize| { let v = row(n)[f] as f32 / 65_535.0; let v = if n == VOICE { v * VOICE_FIRST } else { v }; v * v };
                    if sure.len() == 1 { mask[0][side][f] = row(VOICE)[f] as f32 / 65_535.0; continue }
                    let p = [v(0), v(1), v(2), v(3)];
                    let all = p.iter().sum::<f32>() + 1e-10;
                    for (m, (n, _)) in mask.iter_mut().zip(made) { m[side][f] = p[*n] / all }
                }
                for m in &mut mask { let (low, high) = m[side].split_at_mut(TONES); high.fill(low[TONES - HIGH..].iter().sum::<f32>() / HIGH as f32) }
            }
            if ch == 1 { for m in &mut mask { let [l, r] = m; for (l, r) in l.iter_mut().zip(r) { *l = (*l + *r) * 0.5; *r = *l } } }
            for (m, to) in mask.iter().zip(&mut mine) {
                for k in 0..=HALF {
                    let (([a, b], [c, d]), l, r) = (sides(&re, &im, k), m[0][k], m[1][k]);
                    let (a, b, c, d) = (a * l, b * l, c * r, d * r);
                    yr[k] = a - d; yi[k] = b + c;
                    if k > 0 && k < HALF { yr[N - k] = a + d; yi[N - k] = c - b }
                }
                let [p, q] = &mut room;
                ear.waves.tones(&mut yi, &mut yr, p, q);
                let at = (t - a) * HOP;
                for k in 0..N { let w = ear.waves.fade[k] * (2.0 / 3.0) / N as f32; to[(at + k) * ch] += yr[k] * w; if ch == 2 { to[(at + k) * 2 + 1] += yi[k] * w } }
            }
        }
        let mut out = out.lock().unwrap_or_else(|p| p.into_inner());
        for (out, mine) in out.iter_mut().zip(&mine) { for (o, m) in out[a * HOP * ch..].iter_mut().zip(mine) { *o += m } }
    });
    out.into_inner().unwrap_or_else(|p| p.into_inner())
}
