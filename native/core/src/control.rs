//! The control side: commands, sound files, takes, the plan of the song and export. The interface owns the song itself.
use crate::audio::{Audio, Jam, Msg, RecFlags, Recording, Shared, Trash};
use crate::bits::CHUNK;
use crate::fx::{make, Vals, VALS};
use crate::pitch::{algo, mask, style, Tune};
use crate::print::{self, Print};
use crate::song::{Auto, CUT, Master, Now, Piece, Plan, Slot, Strip, Swap, Track};
use crate::sampler::{self, Inst, Source, State, REAL};
use crate::synth::{dialed, drum, patch, real, Clip, Hit, Pad, Sound, Tint, DRUMS};
use crate::apart::{Job, Order, NETS};
use crate::disk::Samples;
use crate::{bring, calibrate, clip, encode, lab, loops, pack, wav, SR};
use rtrb::{Consumer, Producer, RingBuffer};
use serde_json::{json, Value};
use std::cell::UnsafeCell;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering::*};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }
/// Sounds that nothing uses now stay in memory up to this size.
const KEEP: usize = 160 << 20;

/// Brings the sound of the next seconds from the disk into memory, so the audio thread never waits for it.
#[derive(Default)]
struct Warm { pieces: Mutex<Vec<(i64, i64, i64, bool, f64, Arc<Clip>)>>, cycle: Mutex<Option<i64>>, /** The real instruments: a recording that plays comes from the disk too. */ insts: Mutex<Vec<Weak<Inst>>>, on: AtomicBool, off: AtomicBool }
impl Warm {
    fn start(self: &Arc<Self>, shared: &Arc<Shared>) { if !self.on.swap(true, Relaxed) { let (warm, shared) = (self.clone(), shared.clone()); std::thread::spawn(move || warm.run(&shared)); } }
    fn reach(&self, from: i64, len: i64) {
        let (from, len) = (from - 1000, len + 1000); // a jump looks at the 20 ms before its place
        for (at, dur, first, back, speed, c) in self.pieces.lock().unwrap_or_else(|p| p.into_inner()).iter() {
            let (a, b) = ((from - at).max(0), (from + len - at).min(*dur));
            if b <= a { continue }
            let (a, b) = if *back { (first + dur - b, first + dur - a) } else { (first + a, first + b) };
            // A tool stretches while it plays: another part of the file, and a bit more around it.
            let (a, b) = if *speed > 0.0 { ((a as f64 * speed) as i64 - 4096, (b as f64 * speed) as i64 + 12_288) } else { (a, b) };
            let ch = if c.stereo { 2 } else { 1 };
            c.audio.touch(a.max(0) as usize * ch, b.max(0) as usize * ch);
        }
    }
    fn run(&self, shared: &Shared) {
        while !self.off.load(Relaxed) {
            if shared.playing.load(Relaxed) || shared.counting.load(Relaxed) {
                self.reach(shared.position.load(Relaxed), SR * 3);
                if let Some(a) = *self.cycle.lock().unwrap_or_else(|p| p.into_inner()) { self.reach(a, SR) }
            }
            self.insts.lock().unwrap_or_else(|p| p.into_inner()).retain(|i| i.upgrade().inspect(|i| if let Some(n) = i.notes() { n.touch() }).is_some());
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}

struct Writer { thread: JoinHandle<Result<(), String>>, flags: Arc<RecFlags>, clip: String }
struct Cached { clip: Arc<Clip>, used: u64 }

/// A track that waits for its finished sound (print.rs).
struct Want { key: u64, id: u64, frozen: bool, weight: u32, since: Instant }
#[derive(Default)]
struct Prints {
    /// Those of the open song, and the names of all on the disk.
    used: HashMap<u64, Arc<Print>>, ready: HashSet<u64>,
    /// The tracks that play their finished sound now.
    on: HashSet<u64>,
    wants: Vec<Want>,
    /// The names that the open song can use. true = the person froze the track.
    song: HashMap<u64, bool>,
    /// No room for these. false = as an automatic sound: a frozen track can still take the room of the others.
    refused: HashMap<u64, bool>,
    /// The phone could not load these. A second time it is `refused`.
    lost: HashSet<u64>,
    /// The limit in a test (print::ROOM).
    room: Option<u64>,
    /// The phone is too slow for this song.
    heavy: bool,
    /// The thread that makes them runs.
    busy: bool,
}
/// An edit is over after this time.
const CALM: Duration = Duration::from_millis(1500);

struct Control {
    /// The song that the Splitter takes apart now.
    split: Option<Job>,
    warm: Arc<Warm>, shared: Arc<Shared>,
    /// Small copies of the files that come from another app, for the check against the mix.
    sketches: Vec<Option<bring::Sketch>>,
    dir: PathBuf,
    outbox: Producer<Msg>,
    returns: Consumer<Trash>,
    calibration: Option<Box<crate::audio::Calibration>>,
    /// The audio thread missed a message or lost a strip: send everything again.
    stale: bool,
    song: Value,
    /// Which strips the audio thread has.
    shapes: HashMap<u64, u64>,
    clips: HashMap<String, Cached>,
    /// Sounds that `ahead` will stretch: name, old sound, speed, pitch and the sound with this pitch. None = it does not collect.
    todo: Option<Vec<(String, Arc<Clip>, f64, f64, Option<Arc<Clip>>)>>,
    sounds: HashMap<u64, (Arc<Sound>, u64)>,
    /// The packs of the real instruments and the nets of the Splitter that came with the app, by their names, and the folder for the plain numbers of the packs.
    packs: HashMap<String, Source>,
    cache: PathBuf,
    insts: HashMap<&'static str, Arc<Inst>>,
    turn: u64,
    /// The turn of the newest song.
    song_turn: u64,
    writer: Option<Writer>,
    monitor: bool,
    headphones: bool, bluetooth: bool, route: String,
    /// The phone says that this Bluetooth device is a loudspeaker.
    speaker: bool,
    /// Names the one device that plays. It stays in the memory.
    port: String,
    reported_ms: f64,
    /// The part of it from the core to the loudspeaker.
    out_ms: Option<f64>,
    measured_ms: Option<f64>,
    /// What the phone reported when the delay was measured. The app can change the way of the sound or its buffers by itself.
    measured_at: Option<f64>,
    /// The part of the delay that the app makes itself with its buffers, now and when the delay was measured. Android tells it for its plain mixer and for Bluetooth.
    own_ms: Option<f64>,
    own_at: Option<f64>,
    /// The measured delay of each `key`: a headset that comes back has its own number again.
    delays: serde_json::Map<String, Value>,
    /// How the sound goes through Android: the way, and how much the plain mixer takes at once. Empty = no such thing (iPhone, Bluetooth), or the microphone is off.
    path: String,
    /// The measured delay is from this path. If not, LabBand asks one time for a new test (`asked`).
    fits: bool,
    asked: Vec<String>,
    /// The microphone is on, so the report is the whole way round. Without it the report has only the output.
    round: bool,
    measured_key: String,
    offset_ms: f64,
    notice: Option<String>,
    serial: u64,
    prints: Prints,
    me: Weak<Mutex<Control>>,
}

pub struct Engine { audio: UnsafeCell<Audio>, control: Arc<Mutex<Control>>, pub shared: Arc<Shared> }
// SAFETY: only the audio callback touches `audio` (one thread at a time, see the C header). The rest is Sync.
unsafe impl Sync for Engine {}
unsafe impl Send for Engine {}

impl Engine {
    pub fn open(dir: &Path) -> Res<Self> {
        for sub in ["clips", "files", "prints"] { fs::create_dir_all(dir.join(sub)).map_err(err)? }
        let (outbox, inbox) = RingBuffer::new(512);
        let (trash, returns) = RingBuffer::new(1024);
        let shared = Arc::new(Shared::default());
        let mut control = Control {
            dir: dir.into(), outbox, returns, calibration: None, split: None, warm: Arc::new(Warm::default()), shared: shared.clone(), sketches: vec![], stale: false, song: Value::Null, shapes: HashMap::new(), clips: HashMap::new(), todo: None, sounds: HashMap::new(), packs: HashMap::new(), cache: dir.join("sounds"), insts: HashMap::new(), turn: 0, song_turn: 0, writer: None,
            monitor: false, headphones: false, bluetooth: false, route: "unknown".into(), speaker: false, port: String::new(), reported_ms: 0.0, out_ms: None, measured_ms: None, measured_at: None, own_ms: None, own_at: None, delays: Default::default(), path: String::new(), fits: true, asked: vec![], round: true, measured_key: String::new(), offset_ms: 0.0, notice: None, serial: 0, prints: Prints::default(), me: Weak::new(),
        };
        control.load();
        control.prints.ready = print::list(&dir.join("prints")).into_iter().collect();
        let audio = Audio::new(inbox, trash, shared.clone());
        let control = Arc::new(Mutex::new(control));
        hold(&control).me = Arc::downgrade(&control);
        Ok(Self { audio: UnsafeCell::new(audio), control, shared })
    }

    /// The audio callback. The caller keeps to one thread at a time.
    pub fn process(&self, input: Option<&[f32]>, output: &mut [f32]) {
        let (begin, frames) = (Instant::now(), output.len() / 2);
        // SAFETY: see `Sync` above.
        unsafe { (*self.audio.get()).process(input, output) }
        self.shared.worked(begin.elapsed(), frames);
    }
    /// The right side of the input of the next `process` or `hear`, for a microphone with two sides.
    pub fn right(&self, side: &[f32]) {
        // SAFETY: as above.
        let audio = unsafe { &mut *self.audio.get() };
        if let Some(to) = audio.right.get_mut(..side.len()) { to.copy_from_slice(side); audio.given = side.len() }
    }
    /// In place of `process`, when the phone is too late for this part of the song.
    pub fn hear(&self, input: &[f32]) {
        // SAFETY: as above.
        unsafe { (*self.audio.get()).hear(input) }
        self.shared.worked(Duration::from_secs(1), input.len());
    }

    pub fn command(&self, text: &str) -> String {
        let reply = serde_json::from_str::<Value>(text).map_err(err).and_then(|v| {
            // A song needs seconds on a slow phone. The other commands do not wait for it, when the connector gives it a thread of its own.
            if matches!(v["cmd"].as_str(), Some("clip.import" | "bring.sound")) { return self.bring(&v) }
            if matches!(v["cmd"].as_str(), Some("project.pack" | "project.open")) { return self.project(v) }
            if v["cmd"] == "clip.hits" { return self.hits(&v) }
            let mut c = hold(&self.control);
            if self.shared.panicked.load(Acquire) { self.revive(&mut c) }
            c.collect();
            if self.shared.lost.swap(false, Relaxed) { c.stale = true }
            if c.stale { c.resend() }
            let extra = c.run(v, &self.shared)?;
            Ok((extra, c.state()))
        });
        match reply {
            Ok((result, state)) => json!({"ok": true, "result": result, "state": state}),
            Err(e) => json!({"ok": false, "error": e}),
        }.to_string()
    }

    /// A sound file comes in. Only the names and the answer need the lock of the commands.
    fn bring(&self, v: &Value) -> Res<(Value, Value)> {
        let lock = || hold(&self.control);
        let one = v["cmd"] == "clip.import";
        // `fd`: a WAV file of another app that the connector has open. It stays the connector's: the core reads it through its own copy of the number.
        let fd = v["fd"].as_i64();
        let (dir, first, path) = { let mut c = lock(); (c.dir.join("clips"), c.fresh("file"), if one && fd.is_some() { PathBuf::new() } else if one { PathBuf::from(text(v, "path")?) } else { c.incoming(v)? }) };
        // A sound file as regions. WAV files are read here. The connector decodes other files first and gives `rate` and `channels`, and `bits` 16 when the file has whole numbers and not floats.
        let mut pcm = if let Some(fd) = fd {
            bring::Pcm::straight(borrowed(fd)?)?.ok_or("not_wav")?
        } else if if one { v["wav"] != true } else { v["rate"].is_number() } {
            let (rate, channels) = (num(v, "rate")? as u32, num(v, "channels")? as usize);
            if !(8_000..=192_000).contains(&rate) || !(1..=8).contains(&channels) { return Err("bad_format".into()) }
            bring::Pcm::raw(&path, rate, channels, or(v, "bits", 32.0) as usize)?
        } else { bring::Pcm::wav(&path)?.ok_or("not_wav")? };
        if !(8_000..=192_000).contains(&pcm.rate) { return Err("bad_format".into()) }
        self.shared.progress.store(0, Relaxed);
        let mut n = 0;
        let mut name = || { n += 1; let id = format!("{first}-{n}"); let path = dir.join(format!("{id}.wav")); (id, path) };
        let made = bring::stem(&mut pcm, one || v["whole"] == true, &mut name, &mut |x| self.shared.progress.store((x * 100.0) as u32, Relaxed));
        self.shared.progress.store(100, Relaxed);
        let made = made?;
        if one { return Ok((json!({"clip": made.parts[0].0, "name": v["name"].as_str().unwrap_or("Audio"), "seconds": made.parts[0].2}), lock().state())) }
        let _ = fs::remove_file(path);
        let mut c = lock();
        // Only the page with many files looks for the finished mix.
        let n = (v["whole"] != true).then(|| { c.sketches.push(Some(made.sketch)); c.sketches.len() - 1 });
        Ok((json!({"n": n, "seconds": made.seconds, "stereo": made.stereo, "peak": made.peak, "rate": pcm.rate, "tempo": pcm.tempo,
            "parts": made.parts.iter().map(|(c, at, s)| json!({"clip": c, "at": at, "seconds": s})).collect::<Vec<_>>()}), c.state()))
    }

    /// The hits in a part of a sound, in seconds of the sound file. An import looks for its tempo with them: only the sound itself needs the lock.
    fn hits(&self, v: &Value) -> Res<(Value, Value)> {
        let c = hold(&self.control).clip(text(v, "clip")?)?;
        let (from, to) = (samples(or(v, "from", 0.0)).clamp(0, c.frames() as i64) as usize, samples(or(v, "to", 1e6)).clamp(0, c.frames() as i64) as usize);
        let ch = if c.stereo { 2 } else { 1 };
        let part = Clip { audio: c.audio[from * ch..to.max(from) * ch].to_vec().into(), stereo: c.stereo };
        let all = lab::hits(&part).iter().map(|h| ((h.0 + from) as f64 / SR as f64, h.1)).collect::<Vec<_>>();
        drop(c);
        Ok((json!(all), hold(&self.control).state()))
    }

    /// "Export Project" and its way back (pack.rs). Large sounds need seconds, so the other commands do not wait here either.
    fn project(&self, v: Value) -> Res<(Value, Value)> {
        let lock = || hold(&self.control);
        let tell = &mut |x: f32| self.shared.progress.store((x * 100.0) as u32, Relaxed);
        tell(0.0);
        let dir = lock().dir.clone();
        let out = if v["cmd"] == "project.pack" {
            let name = safe(text(&v, "name")?)?.replace('/', "-");
            let path = pack::pack(&dir.join("clips"), &dir.join("files/export"), &name, text(&v, "text")?, &list(&v["clips"]).iter().filter_map(Value::as_str).collect::<Vec<_>>(), tell);
            path.map(|p| json!({"path": p.to_string_lossy()}))
        } else {
            let path = lock().incoming(&v)?;
            pack::open(&path, &dir.join("clips"), &mut || lock().fresh("file"), tell).map(|(text, names)| json!({"text": text, "sounds": names.into_iter().collect::<std::collections::BTreeMap<_, _>>()}))
        };
        self.shared.progress.store(100, Relaxed);
        Ok((out?, lock().state()))
    }

    /// A fault stopped the audio part. Before, the phone stayed silent until the user closed the app. Now a new part takes the same song.
    fn revive(&self, c: &mut Control) {
        let ((outbox, inbox), (trash, returns)) = (RingBuffer::new(512), RingBuffer::new(1024));
        (c.outbox, c.returns, c.stale) = (outbox, returns, true);
        self.shared.playing.store(false, Relaxed);
        self.shared.revived.fetch_add(1, Relaxed);
        // SAFETY: the callback does not touch `audio` between the end of its panic and this last line.
        let old = unsafe { std::mem::replace(&mut *self.audio.get(), Audio::new(inbox, trash, self.shared.clone())) };
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| drop(old)));
        // A key that went down before the fault: its up comes with a command now and would pass it.
        while self.shared.fingers.pop().is_some() {}
        self.shared.panicked.store(false, Release);
    }

    /// A finger on a pad or key, past the queue of the commands. The track must be in the song that the core has. False = use `live.touch`.
    /// After a fault nobody takes the touch here, but the command starts the audio part again.
    pub fn touch(&self, track: &str, note: i32, vel: f32) -> bool { !self.shared.panicked.load(Acquire) && self.shared.fingers.push(hash(track), note, vel) }

    pub fn poll(&self) -> String {
        let s = &self.shared;
        // The page asks many times a second, so it does not wait for a command that runs.
        if s.heavy.load(Relaxed) { if let Ok(mut c) = self.control.try_lock() { s.heavy.store(false, Relaxed); if !c.prints.heavy { c.prints.heavy = true; c.again() } } }
        let level = |cell: &std::sync::atomic::AtomicU32| f32::from_bits(cell.load(Relaxed));
        let mut live = json!({
            "position": s.position.load(Relaxed) as f64 / SR as f64,
            "playing": s.playing.load(Relaxed), "over": s.over.load(Relaxed), "recording": s.recording.load(Relaxed), "counting": s.counting.load(Relaxed), "monitor": s.monitor.load(Relaxed), "rounds": s.rounds.load(Relaxed),
            "input": level(&s.input_peak), "left": level(&s.left), "right": level(&s.right),
            "tuner": {"voiced": s.voiced.load(Relaxed), "sung": f32::from_bits(s.sung.load(Relaxed)), "target": f32::from_bits(s.target.load(Relaxed))},
            "xruns": s.xruns.load(Relaxed), "callbacks": s.callbacks.load(Relaxed), "bufferFrames": s.frames_max.load(Relaxed),
            "fault": s.panicked.load(Relaxed), "revived": s.revived.load(Relaxed), "progress": s.progress.load(Relaxed), "refused": s.refused.load(Relaxed), "tight": s.tight.load(Relaxed),
            "loading": s.loading.load(Relaxed), "missing": s.missing.load(Relaxed), "full": s.full.load(Relaxed),
        });
        s.read.store(true, Relaxed);
        if let Some(x) = s.scope.seen() { (live["tones"], live["bars"], live["cut"]) = (json!(x.tones), json!(x.bars), json!(x.cut)) }
        if let Some(x) = s.head.seen() { live["pad"] = json!(x) }
        live.to_string()
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let mut c = hold(&self.control);
        if c.writer.is_some() { let _ = c.finish_recording(); }
        c.warm.off.store(true, Relaxed);
    }
}

/// A second number for a file that another part of the app has open.
#[cfg(unix)]
fn borrowed(fd: i64) -> Res<fs::File> {
    use std::os::fd::{BorrowedFd, RawFd};
    let fd = RawFd::try_from(fd).ok().filter(|n| *n >= 0).ok_or("bad_file")?;
    // SAFETY: the connector keeps the file open until the answer is there.
    unsafe { BorrowedFd::borrow_raw(fd) }.try_clone_to_owned().map(fs::File::from).map_err(err)
}
#[cfg(not(unix))]
fn borrowed(_: i64) -> Res<fs::File> { Err("not_wav".into()) }
fn hold(c: &Mutex<Control>) -> MutexGuard<'_, Control> { c.lock().unwrap_or_else(|p| p.into_inner()) }
/// How much work a track is for the phone: a tuner is the most, then effects and synths. A plain sound is nothing.
fn weigh(t: &Value) -> u32 {
    if list(&t["audio"]).is_empty() && list(&t["hits"]).is_empty() { return 0 }
    let sound = match t["sound"]["k"].as_str() { Some("keys") => 3, Some(_) => 1, None => 0 };
    sound + if t["pitch"].is_null() { 0 } else { 10 } + 3 * list(&t["fx"]).iter().filter(|f| f["on"] != false).count() as u32
}
/// Makes the finished sounds that the song waits for, one by one. While the song plays, this thread rests half of the time. While a take runs, it stands still.
fn make_prints(me: Weak<Mutex<Control>>, shared: Arc<Shared>) {
    print::step_back();
    let taking = || shared.recording.load(Relaxed) || shared.counting.load(Relaxed);
    loop {
        let Some(c) = me.upgrade() else { return };
        let next = if taking() { None } else { let mut c = hold(&c); match c.next_print() { Some(n) => n, None => { c.prints.busy = false; return } } };
        let dir = hold(&c).dir.join("prints");
        drop(c);
        let Some((key, track, room)) = next else { std::thread::sleep(Duration::from_millis(250)); continue };
        let mut begin = Instant::now();
        let made = print::make(&dir, key, track, room, &mut || {
            if shared.playing.load(Relaxed) { std::thread::sleep(begin.elapsed().min(Duration::from_millis(200))) }
            while taking() && me.strong_count() > 0 { std::thread::sleep(Duration::from_millis(100)) }
            begin = Instant::now();
            let Some(c) = me.upgrade() else { return false };
            let wanted = c.try_lock().map_or(true, |c| c.prints.wants.iter().any(|w| w.key == key));
            wanted
        });
        let Some(c) = me.upgrade() else { return };
        hold(&c).printed(key, made);
    }
}
fn num(v: &Value, key: &str) -> Res<f64> { v[key].as_f64().filter(|n| n.is_finite()).ok_or(format!("missing_{key}")) }
fn or(v: &Value, key: &str, other: f64) -> f64 { v[key].as_f64().filter(|n| n.is_finite()).unwrap_or(other) }
fn text<'a>(v: &'a Value, key: &str) -> Res<&'a str> { v[key].as_str().ok_or(format!("missing_{key}")) }
fn samples(seconds: f64) -> i64 { (seconds * SR as f64).round() as i64 }
fn hash(x: impl Hash) -> u64 { let mut h = DefaultHasher::new(); x.hash(&mut h); h.finish().max(2) }
/// The place (s) and the length of a part. A moved note of Retune that goes on in the next region gives all of the note (`wide`): both regions play one sound, and the cut between them is not heard.
fn wide(a: &Value) -> (f64, f64) {
    let (from, dur) = (or(a, "from", 0.0), or(a, "dur", 0.0));
    let at = |i: usize| a["wide"][i].as_f64();
    match (at(0), at(1)) { (Some(x), Some(y)) if y > x => (x.min(from), ((y - x) / or(a, "speed", 1.0)).max(dur)), _ => (from, dur) }
}
/// The name of the real instrument or of the kit that this sound wants. The other names mean nothing to `Control::inst`.
fn wanted(sound: &Value) -> Option<&str> { match sound["k"].as_str()? { "keys" => sound["inst"].as_str(), "drums" => sound["kit"].as_str(), _ => None } }
fn list(v: &Value) -> &[Value] { v.as_array().map_or(&[], Vec::as_slice) }
/// The parts of `part` samples in which this track plays.
fn played(t: &Track, part: i64) -> Vec<i64> {
    let spans: Vec<(i64, i64)> = t.pieces.iter().map(|p| (p.at, p.at + p.len)).chain(t.hits.iter().map(|h| (h.at, h.at + h.len))).collect();
    let end = spans.iter().map(|s| s.1).max().unwrap_or(0);
    (0..end / part + 1).map(|i| i * part).filter(|a| spans.iter().any(|(x, y)| *x < a + part && y > a)).collect()
}
fn hits(v: &Value) -> Vec<Hit> {
    let mut out: Vec<Hit> = list(v).iter().filter_map(|h| Some(Hit { at: samples(h[0].as_f64()?), len: samples(h[1].as_f64()?).max(1), note: h[2].as_i64()? as i32, vel: h[3].as_f64()? as f32 })).collect();
    out.sort_by_key(|h| h.at);
    out
}
/// Whose delay is it? The speaker and headphones with a cable hang on the same part of the phone, and the test needs the speaker: its page says "Unplug any headphones".
/// So both have one number. The same for the microphone of the phone (Android calls it 15) and the one on the cable (3).
fn place(route: &str) -> String {
    let (output, input) = route.split_once(", ").unwrap_or((route, ""));
    let low = output.to_lowercase();
    if !["speaker", "wired", "headphones"].iter().any(|k| low.starts_with(k)) { return route.into() }
    if input.is_empty() || input.starts_with("15 ") || input.starts_with("3 ") { "phone".into() } else { format!("phone, {input}") }
}
/// Is this name of the file a delay of the route?
fn belongs(key: &str, route: &str) -> bool { key == route || place(key.split('|').next().unwrap_or("")) == place(route) }
/// A file name inside of our folder: letters, digits and a few signs, no way up.
fn safe(name: &str) -> Res<&str> { if name.is_empty() || name.starts_with(['/', '.']) || name.contains("..") || name.contains(['\\', '\0']) { Err("bad_name".into()) } else { Ok(name) } }

impl Control {
    fn send(&mut self, msg: Msg) { if self.outbox.push(msg).is_err() { self.stale = true } }
    fn collect(&mut self) { while let Ok(item) = self.returns.pop() { if let Trash::Calibration(c) = item { self.calibration = Some(c) } } }
    fn resend(&mut self) {
        if self.outbox.slots() < 16 { return }
        self.stale = false;
        self.shapes.clear();
        let song = std::mem::take(&mut self.song);
        if !song.is_null() { let _ = self.set_song(song, 1.0); }
        self.send(Msg::Monitor(self.monitor));
    }
    /// Delay between the sound that the player hears and the recording of what they play.
    fn latency(&self) -> i64 { samples((self.measured().unwrap_or(self.reported_ms) + self.offset_ms) / 1000.0).max(0) }
    /// The measured delay, moved as far as the reported delay moved since then. The report is not the same number each time: 1.5 ms are nothing.
    /// With Bluetooth the report jumps by hundreds of ms and the true delay stays. So there only the own part of the app counts: some 10 ms.
    /// The plain mixer of Android is the same: its report has the part after the mixer (85 ms and more) only now and then.
    fn measured(&self) -> Option<f64> {
        let (now, then) = if self.by_own() { (self.own_ms, self.own_at) } else { (Some(self.reported_ms), self.measured_at) };
        let moved = now.zip(then).map_or(0.0, |(a, b)| if self.bluetooth { (a - b).clamp(-100.0, 100.0) } else { a - b });
        self.measured_ms.map(|m| if self.round && moved.abs() > 1.5 { (m + moved).max(0.0) } else { m })
    }

    fn by_own(&self) -> bool { self.bluetooth || self.fits && !self.path.is_empty() && self.own_ms.is_some() }
    /// The name of a measured delay in the file: the place and the path.
    fn key(&self) -> String { if self.path.is_empty() { place(&self.route) } else { format!("{}|{}", place(&self.route), self.path) } }

    // ---- files ----
    fn save(&mut self) -> Res<()> {
        if let (Some(ms), true) = (self.measured_ms, self.fits) { self.delays.insert(self.measured_key.clone(), json!({"ms": ms, "at": self.measured_at, "mine": self.own_at})); }
        self.write("device.json", json!({"delays": self.delays, "asked": self.asked, "offsetMs": self.offset_ms}).to_string().as_bytes()).map(|_| ())
    }
    /// The delay that belongs to this place and path. Without one, the nearest number of this place counts.
    fn recall(&mut self) {
        let key = self.key();
        let moved = |d: &Value| d["at"].as_f64().map_or(0.0, |at| (at - self.reported_ms).abs());
        let rank = |k: &str| if k == key { 0 } else if k == self.route { 1 } else if !k.contains('|') { 2 } else { 3 };
        let found = self.delays.iter().filter(|(k, _)| belongs(k, &self.route)).min_by(|a, b| rank(a.0).cmp(&rank(b.0)).then(moved(a.1).total_cmp(&moved(b.1))));
        // Up to 0.1.30 the file had no paths. A report near the one of the test is from the same path.
        self.fits = found.is_none_or(|(k, d)| *k == key || self.path.is_empty() || !k.contains('|') && moved(d) < 40.0);
        let d = found.map_or(Value::Null, |x| x.1.clone());
        (self.measured_ms, self.measured_at, self.own_at) = (d["ms"].as_f64(), d["at"].as_f64(), d["mine"].as_f64());
        // From now on it has a path, so the number of another path does not replace it.
        if self.fits && !d.is_null() && !self.path.is_empty() { self.delays.insert(key.clone(), d); }
        self.measured_key = key;
    }
    /// A new number for this place. Older ones without a path, or from before the microphone was on, do not count any more.
    fn fresh_delay(&mut self, ms: Option<f64>) -> Res<()> {
        let key = self.key();
        self.delays.retain(|k, _| !belongs(k, &self.route) || ms.is_some() && k.contains('|') && key.contains('|'));
        (self.measured_ms, self.measured_key, self.fits) = (ms, key, true);
        self.save()
    }
    fn write(&self, name: &str, bytes: &[u8]) -> Res<PathBuf> {
        let path = self.dir.join(name);
        if let Some(p) = path.parent() { fs::create_dir_all(p).map_err(err)? }
        // First a new file, then the exchange: a crash never leaves half a project.
        let temp = path.with_extension("tmp");
        fs::write(&temp, bytes).map_err(err)?;
        fs::rename(temp, &path).map_err(err)?;
        Ok(path)
    }
    fn load(&mut self) {
        if let Some(d) = fs::read_to_string(self.dir.join("device.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
            self.delays = d["delays"].as_object().cloned().unwrap_or_default();
            // Before 0.1.19 the file had the delay of one route.
            if let (Some(ms), Some(route)) = (d["measuredMs"].as_f64(), d["measuredRoute"].as_str()) { self.delays.insert(route.into(), json!({"ms": ms, "at": d["measuredAt"]})); }
            self.asked = d["asked"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(Into::into)).collect();
            self.offset_ms = d["offsetMs"].as_f64().unwrap_or(0.0);
        }
    }
    /// The note of the newest take, until a saved file names this take.
    fn mark(&self) -> Option<Value> { fs::read_to_string(self.dir.join("recording.json")).ok().and_then(|t| serde_json::from_str(&t).ok()) }
    fn unmark(&self, text: &str) {
        if self.mark().is_some_and(|d| d["clip"].as_str().is_some_and(|c| text.contains(&format!("\"{c}\"")))) { let _ = fs::remove_file(self.dir.join("recording.json")); }
    }
    /// A take that no song has: the app closed during the recording, or before the page wrote the song.
    fn recovered(&mut self) -> Option<Value> {
        let d = self.mark()?;
        let name = d["clip"].as_str()?;
        let seconds = self.clip(name).map_or(0.0, |c| c.frames() as f64 / SR as f64);
        if seconds > 0.3 { return Some(json!({"clip": name, "track": d["track"], "at": d["at"], "seconds": seconds})) }
        let _ = fs::remove_file(self.dir.join("recording.json"));
        None
    }

    // ---- sounds ----
    /// `take-…` and `file-…` are files. `lib:NAME|bars|tempo|key|genre` comes from our own loop maker. `|full` at the end = a beat with all its parts; without it a song from before 0.1.25 keeps its sound.
    fn clip(&mut self, name: &str) -> Res<Arc<Clip>> {
        if let Some(c) = self.clips.get_mut(name) { c.used = self.turn; return Ok(c.clip.clone()) }
        let clip = if let Some(rest) = name.strip_prefix("lib:") {
            let mut p = rest.split('|');
            let title = p.next().unwrap_or("");
            let bars = p.next().and_then(|s| s.parse().ok()).unwrap_or(0usize);
            let tempo = p.next().and_then(|s| s.parse().ok()).unwrap_or(120.0f64).clamp(30.0, 300.0);
            let key = p.next().and_then(loops::Key::read).unwrap_or(loops::Key { root: 9, minor: true });
            let genre = p.next().unwrap_or("");
            if p.next() == Some("full") { loops::beat(title, bars, tempo, key, genre) } else { loops::library(title, bars, tempo, key, genre) }
        } else if let Some((kind, inst)) = name.strip_prefix("play:").and_then(|n| n.split_once('|')).and_then(|(k, n)| Some((k, self.inst(n.split('|').next()?, true)?))) {
            inst.wait()?;
            let (title, sound) = (inst.name, Sound::Real { machine: kind == "drums", patch: real(&[]), inst });
            if kind == "drums" { loops::rhythm(&sound) } else { loops::phrase(title, &sound) }
        } else if let Some(rest) = name.strip_prefix("play:") {
            // A short example: `play:keys|drums|kit|pack|NAME|tempo|key|genre`. An instrument has its knobs in the last place.
            let p: Vec<&str> = rest.split('|').collect();
            let part = |i: usize| p.get(i).copied().unwrap_or("");
            loops::example(part(0), part(1), part(2).parse().unwrap_or(110.0f64).clamp(30.0, 300.0), loops::Key::read(part(3)).unwrap_or(loops::Key { root: 9, minor: true }), part(4))
        } else if let Some(rest) = name.strip_prefix("click:") {
            // One bar of a metronome: `click:tempo|beats|parts of a beat|sound`.
            let p: Vec<&str> = rest.split('|').collect();
            let n = |i: usize, or: f64| p.get(i).and_then(|s| s.parse().ok()).unwrap_or(or);
            loops::click(n(0, 120.0).clamp(20.0, 400.0), n(1, 4.0).clamp(1.0, 16.0) as usize, n(2, 1.0).clamp(1.0, 8.0) as usize, p.get(3).copied().unwrap_or(""))
        } else {
            let path = self.dir.join("clips").join(format!("{}.wav", safe(name)?));
            if let Some((audio, channels)) = Samples::map(&path) { Clip { audio, stereo: channels == 2 } } else {
                let (audio, channels) = wav::read_float(&path).map_err(|_| "clip_missing")?;
                Clip { audio: audio.into(), stereo: channels == 2 }
            }
        };
        let clip = Arc::new(clip);
        self.clips.insert(name.into(), Cached { clip: clip.clone(), used: self.turn });
        Ok(clip)
    }
    /// The sound with its changes: speed, pitch, less noise. The result stays in memory.
    fn worked(&mut self, name: &str, speed: f64, semis: f64, quiet: bool) -> Res<Arc<Clip>> {
        if (speed - 1.0).abs() < 1e-4 && semis.abs() < 0.005 && !quiet { return self.clip(name) }
        let key = format!("{name}\n{speed:.5}\n{semis:.3}\n{quiet}");
        if let Some(c) = self.clips.get_mut(&key) { c.used = self.turn; return Ok(c.clip.clone()) }
        let mut c = self.clip(name)?;
        if quiet {
            let k = format!("{name}\nquiet");
            c = match self.clips.get_mut(&k) { Some(q) => { q.used = self.turn; q.clip.clone() } None => { let q = Arc::new(clip::denoise(&c)); self.clips.insert(k, Cached { clip: q.clone(), used: self.turn }); q } };
        }
        if (speed - 1.0).abs() >= 1e-4 || semis.abs() >= 0.005 { return Ok(self.stretched(key, c, speed, semis)) }
        self.clips.insert(key, Cached { clip: c.clone(), used: self.turn });
        Ok(c)
    }
    /// The slow part of `worked` and `part`. While `ahead` collects the work, the old sound stands in for the new one.
    fn stretched(&mut self, key: String, c: Arc<Clip>, speed: f64, semis: f64) -> Arc<Clip> {
        let (speed, semis) = (speed.clamp(0.1, 10.0), semis.clamp(-24.0, 24.0));
        // Another speed of a sound with this pitch: name, pitch and noise are the same.
        let but_speed = |k: &str| { let p: Vec<&str> = k.split('\n').collect(); if let [name, _, semis, quiet] = p[..] { Some([name, semis, quiet].map(String::from)) } else { None } };
        let same = if semis.abs() < 0.005 { None } else { let mine = but_speed(&key); self.clips.iter().filter(|(k, _)| but_speed(k) == mine).find_map(|(_, c)| c.clip.audio.as_moved()?.pitched()) };
        if let Some(l) = &mut self.todo { if !l.iter().any(|t| t.0 == key) { l.push((key, c.clone(), speed, semis, same)) } return c }
        let c = clip::moved(&c, speed, semis, same, &self.dir.join("prints"));
        self.clips.insert(key, Cached { clip: c.clone(), used: self.turn });
        c
    }
    /// Stretches the sounds of these tracks side by side. A new tempo needs all sounds of a song again, and a cheap phone has eight slow processors.
    fn ahead<'a>(&mut self, tracks: impl Iterator<Item = &'a Value>, live: bool) {
        self.todo = Some(vec![]);
        for a in tracks.flat_map(|t| list(&t["audio"])).filter(|a| !live || a["back"] == true) { let _ = self.part(a["clip"].as_str().unwrap_or(""), or(a, "speed", 1.0), or(a, "semis", 0.0), a["quiet"] == true, or(a, "from", 0.0), wide(a)); }
        let todo = self.todo.take().unwrap_or_default();
        // Two processors stay free for the loudspeaker and the screen. One sound needs no thread: `plan` makes it.
        let hands = std::thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(2)).min(6).min(todo.len());
        if hands < 2 { return }
        let (next, made, dir) = (std::sync::atomic::AtomicUsize::new(0), Mutex::new(vec![]), self.dir.join("prints"));
        let work = || while let Some((key, c, speed, semis, same)) = todo.get(next.fetch_add(1, Relaxed)) { let c = clip::moved(c, *speed, *semis, same.clone(), &dir); if let Ok(mut m) = made.lock() { m.push((key.clone(), c)) } };
        // What a phone without a free thread leaves, `plan` makes.
        std::thread::scope(|s| for _ in 0..hands { let _ = std::thread::Builder::new().name("stretch".into()).spawn_scoped(s, work); });
        for (key, clip) in made.into_inner().unwrap_or_default() { self.clips.insert(key, Cached { clip, used: self.turn }); }
    }
    /// Another pitch for a short part of a long sound: only that part is made (Retune cuts a take into many of them).
    /// Gives the sound and the sample in it where the part begins. `made` = the place and the length of the sound to make.
    fn part(&mut self, name: &str, speed: f64, semis: f64, quiet: bool, from: f64, made: (f64, f64)) -> Res<(Arc<Clip>, i64)> {
        let start = samples(from / speed);
        if semis.abs() < 0.005 { return Ok((self.worked(name, speed, semis, quiet)?, start)) }
        const STEP: i64 = SR / 2;
        let whole = self.clip(name)?.frames() as i64;
        let (a, b) = ((samples(made.0) - SR / 10).max(0) / STEP * STEP, ((samples(made.0 + made.1 * speed) + SR / 10 + STEP - 1) / STEP * STEP).min(whole));
        if b <= a || (b - a) * 2 > whole { return Ok((self.worked(name, speed, semis, quiet)?, start)) }
        let first = start - (a as f64 / speed).round() as i64;
        let key = format!("{name}\n{speed:.5}\n{semis:.3}\n{quiet}\n{a}\n{b}");
        if let Some(c) = self.clips.get_mut(&key) { c.used = self.turn; return Ok((c.clip.clone(), first)) }
        let c = self.worked(name, 1.0, 0.0, quiet)?;
        let ch = if c.stereo { 2 } else { 1 };
        let cut = Clip { audio: c.audio[a as usize * ch..b as usize * ch].to_vec().into(), stereo: c.stereo };
        let c = clip::moved(&Arc::new(cut), speed.clamp(0.1, 10.0), semis.clamp(-24.0, 24.0), None, &self.dir.join("prints"));
        self.clips.insert(key, Cached { clip: c.clone(), used: self.turn });
        Ok((c, first))
    }
    fn tidy(&mut self) {
        let size = |c: &Cached| c.clip.audio.room();
        let mut idle: Vec<(u64, String, usize)> = self.clips.iter().filter(|(_, c)| c.used < self.turn).map(|(k, c)| (c.used, k.clone(), size(c))).collect();
        let mut total: usize = idle.iter().map(|i| i.2).sum();
        idle.sort();
        for (_, k, n) in idle { if total <= KEEP { break } self.clips.remove(&k); total -= n }
        let turn = self.turn;
        // A real instrument keeps much room on the phone, so it goes with its last track.
        let song = self.song_turn;
        self.sounds.retain(|_, (s, used)| *used + 40 > turn && (*used >= song || !matches!(**s, Sound::Real { .. })));
        // One of them is this map.
        self.insts.retain(|_, i| Arc::strong_count(i) > 1 || matches!(i.state(), State::Failed(..)));
    }
    fn sound(&mut self, v: &Value) -> Arc<Sound> {
        let id = hash(v.to_string());
        // Also a sound that is here already: its instrument can try to load again.
        let inst = wanted(v).and_then(|n| self.inst(n, false));
        if let Some((s, used)) = self.sounds.get_mut(&id) { *used = self.turn; return s.clone() }
        let key = v["key"].as_str().and_then(loops::Key::read).unwrap_or(loops::Key { root: 4, minor: true });
        let name = |k: &str| v[k].as_str().unwrap_or("").to_string();
        let dials: Vec<f32> = list(&v["dials"]).iter().map(|x| x.as_f64().unwrap_or(0.5) as f32).collect();
        let sound = match v["k"].as_str() {
            Some(k) if inst.is_some() => Sound::Real { inst: inst.unwrap(), patch: real(&dials), machine: k == "drums" },
            Some("keys") => Sound::Keys(if v["dials"].is_array() { dialed(&name("inst"), &dials) } else { patch(&name("inst")) }),
            Some("drums") => { let kit = name("kit"); Sound::Drums((0..DRUMS).map(|i| Arc::new(drum(&kit, i))).collect()) }
            Some("loops") => Sound::Loops(loops::pack(&name("pack"), or(v, "tempo", 110.0), key, &name("genre"))),
            Some("pads") => {
                let kit = name("kit");
                Sound::Pads(list(&v["pads"]).iter().map(|p| {
                    if p.is_null() { return None }
                    let c = if let Some(c) = p["clip"].as_str() { self.clip(c).ok()? } else {
                        let voice = p["voice"].as_u64().unwrap_or(0) as usize; let k = format!("pad\n{kit}\n{voice}");
                        match self.clips.get_mut(&k) { Some(c) => { c.used = self.turn; c.clip.clone() } None => { let c = Arc::new(loops::pad(&kit, voice, key)); self.clips.insert(k, Cached { clip: c.clone(), used: self.turn }); c } }
                    };
                    let knob = |i: usize, d: f64| p["knobs"][i].as_f64().unwrap_or(d) as f32;
                    // One bit for each dial with the way of BandLab. A pad from before 0.1.19 has none: its song keeps its sound.
                    let law = or(p, "law", 0.0) as u8;
                    let new = |i: usize| law >> i & 1 == 1;
                    let (side, turn) = (knob(1, 0.5) * 2.0 - 1.0, knob(1, 0.5).clamp(0.0, 1.0) * std::f32::consts::FRAC_PI_2);
                    let (from, to) = (or(p, "from", 0.0).clamp(0.0, 1.0), or(p, "to", 1.0).clamp(0.0, 1.0));
                    let top = if p["loud"] == true { c.audio.iter().fold(0.01f32, |a, s| a.max(s.abs())) } else { 1.0 };
                    Some(Pad { from, to: to.max(from + 0.001), trig: or(p, "trig", 1.0) as u8, group: or(p, "group", 0.0) as u8, gain: crate::song::fader(knob(0, 0.7)) / top, pan: if new(1) { [turn.cos(), turn.sin()].map(|g| g.max(0.0) * std::f32::consts::SQRT_2) } else { [1.0 - side.max(0.0), 1.0 + side.min(0.0)] },
                        rate: ((knob(2, 0.5) as f64 * 24.0 - 12.0) / 12.0).exp2(), attack: knob(3, 0.0).powi(2) * if new(3) { 1.0 } else { 2.0 }, release: if new(4) { knob(4, 0.22).powi(2) * 5.0 } else { 0.005 + knob(4, 0.22).powi(2) * 3.0 }, tone: Tint::new(knob(5, 0.5), !new(5)), back: p["back"] == true, clip: c })
                }).collect())
            }
            _ => Sound::None,
        };
        let s = Arc::new(sound);
        self.sounds.insert(id, (s.clone(), self.turn));
        s
    }

    // ---- real instruments ----
    /// The real instrument with this name. It begins to load now, or `again` after a fault.
    fn inst(&mut self, name: &str, again: bool) -> Option<Arc<Inst>> {
        let &(name, id) = REAL.iter().find(|r| r.0 == name)?;
        let i = match self.insts.get(name) { Some(i) => i.clone(), None => {
            let i = Arc::new(Inst::new(name)?);
            self.insts.insert(name, i.clone());
            self.warm.insts.lock().unwrap_or_else(|p| p.into_inner()).push(Arc::downgrade(&i));
            self.warm.start(&self.shared);
            i
        } };
        let me = self.me.clone();
        i.load(self.packs.get(id), &self.cache, &self.shared, again, move || if let Some(c) = me.upgrade() { if let Ok(mut c) = c.try_lock() { c.collect(); c.tidy_after_preview() } });
        Some(i)
    }
    /// The real instruments of the tracks that somebody hears, or only of this track. `again`: after a fault each of them tries to load again.
    fn needed(&mut self, only: Option<&str>, again: bool) -> Vec<Arc<Inst>> {
        let names: Vec<String> = list(&self.song["tracks"]).iter().filter(|t| only.map_or(t["silent"] != true, |id| t["id"] == id) && !list(&t["hits"]).is_empty()).filter_map(|t| wanted(&t["sound"])).map(Into::into).collect();
        names.iter().filter_map(|n| self.inst(n, again)).collect()
    }
    /// A file must have all its instruments: it waits for them, or it is not made.
    fn whole(&mut self, only: Option<&str>) -> Res<()> { self.needed(only, true).iter().try_for_each(|i| i.wait()) }

    // ---- finished sounds of tracks ----
    /// The name of the finished sound of this track, and the sound when the song may use it now.
    fn print(&mut self, t: &Value, v: &Value) -> (u64, Option<Arc<Print>>) {
        let (weight, frozen) = (weigh(t), t["frozen"] == true);
        if v["live"] == true || !frozen && weight < 3 { return (0, None) }
        let mut h = DefaultHasher::new();
        env!("CORE_HASH").hash(&mut h);
        if let Some(p) = REAL.iter().find(|r| wanted(&t["sound"]) == Some(r.0)).and_then(|r| self.packs.get(r.1)) { p.size.hash(&mut h) }
        for (k, x) in t.as_object().into_iter().flatten() { if !matches!(k.as_str(), "id" | "vol" | "pan" | "silent" | "volume" | "pans" | "frozen") { k.hash(&mut h); x.to_string().hash(&mut h) } }
        let key = h.finish().max(1);
        *self.prints.song.entry(key).or_default() |= frozen;
        // The open track stays as it is, so each edit is heard at once. In a cycle the echoes of its end go on at its start: only the effects themselves can do that.
        if !frozen && (t["id"] == v["armed"] || v["cycle"].is_array()) { return (key, None) }
        let dir = self.dir.join("prints");
        if !self.prints.used.contains_key(&key) && self.prints.ready.contains(&key) {
            match print::load(&dir, key) { Some(p) => { self.prints.used.insert(key, Arc::new(p)); } None => { self.prints.ready.remove(&key); print::remove(&dir, key); if !self.prints.lost.insert(key) { self.prints.refused.insert(key, true); } } }
        }
        let p = self.prints.used.get(&key).cloned();
        if frozen && p.as_ref().is_some_and(|p| !p.frozen.swap(true, Relaxed)) { print::mark(&dir, key) }
        if p.is_none() && (frozen || self.prints.heavy) && self.prints.refused.get(&key).is_none_or(|as_frozen| frozen && !as_frozen) { self.prints.wants.push(Want { key, id: hash(t["id"].as_str().unwrap_or("")), frozen, weight, since: Instant::now() }) }
        (key, p)
    }
    /// The song did not change, but one of its finished sounds did.
    fn again(&mut self) { let song = std::mem::take(&mut self.song); if !song.is_null() { let _ = self.set_song(song, 1.0); } }
    /// Some(None) = later. None = nothing to do.
    fn next_print(&mut self) -> Option<Option<(u64, Track, u64)>> {
        if self.prints.wants.is_empty() { return None }
        let Some(w) = self.prints.wants.iter().filter(|w| w.frozen || w.since.elapsed() > CALM).min_by_key(|w| (!w.frozen, u32::MAX - w.weight)) else { return Some(None) };
        let (key, id) = (w.key, w.id);
        let Some(t) = list(&self.song["tracks"]).iter().find(|t| hash(t["id"].as_str().unwrap_or("")) == id).cloned() else { self.prints.wants.retain(|w| w.key != key); return Some(None) };
        let (plan, _) = self.plan(&json!({"tracks": [t]}), true);
        // A real instrument that is not here yet would be silence for ever.
        if let Some(Sound::Real { inst, .. }) = plan.tracks.first().map(|t| &*t.sound) { match inst.state() {
            State::Ready => {}
            State::Failed(..) => { let refused = &mut self.prints.refused; self.prints.wants.retain(|w| w.key != key || { refused.insert(key, w.frozen); false }); return Some(None) }
            _ => return Some(None),
        } }
        // The sounds of the open song stay. Only for a frozen track the automatic ones can go.
        let (dir, song) = (self.dir.join("prints"), &self.prints.song);
        let stay: u64 = song.iter().filter(|&(k, frozen)| *k != key && (*frozen || song.get(&key) != Some(&true))).map(|(k, _)| print::size(&dir, *k)).sum();
        let room = self.prints.room.unwrap_or(print::ROOM).saturating_sub(stay);
        Some(plan.tracks.into_iter().next().map(|t| (key, t, room)))
    }
    fn tell_refused(&self, tight: bool) { self.shared.tight.store(tight, Relaxed); self.shared.refused.fetch_add(1, Relaxed); }
    fn printed(&mut self, key: u64, made: std::io::Result<()>) {
        let dir = self.dir.join("prints");
        match made {
            Ok(()) => {
                self.prints.ready.insert(key);
                self.prints.refused.remove(&key);
                let song = &self.prints.song;
                let turn = |k: u64| match song.get(&k) { None => Some(0), Some(false) if k != key && song.get(&key) == Some(&true) => Some(1), _ => None };
                for k in print::sweep(&dir, self.prints.room.unwrap_or(print::ROOM), &turn) {
                    self.prints.ready.remove(&k); self.prints.used.remove(&k);
                    if self.prints.song.contains_key(&k) { self.prints.refused.insert(k, false); }
                }
            }
            // An edit came. The new sound is in the list already.
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => return,
            // No room for this one: its track plays as before. A shorter one can still have room.
            Err(e) if e.kind() == std::io::ErrorKind::FileTooLarge => { let (p, mut frozen) = (&mut self.prints, false); p.wants.retain(|w| w.key != key || { p.refused.insert(key, w.frozen); frozen |= w.frozen; false }); if frozen { self.tell_refused(false) } return }
            // The phone is full: all tracks play as before.
            Err(_) => { let mut frozen = false; for w in self.prints.wants.drain(..) { self.prints.refused.insert(w.key, w.frozen); frozen |= w.frozen } if frozen { self.tell_refused(true) } return }
        }
        if self.prints.wants.iter().any(|w| w.key == key) { self.again() }
    }

    // ---- the song ----
    /// `all` = with a new strip for every track (export, first time).
    fn plan(&mut self, v: &Value, all: bool) -> (Plan, HashMap<u64, u64>) {
        let mut shapes = HashMap::new();
        let mut tracks = vec![];
        let prints: Vec<_> = list(&v["tracks"]).iter().map(|t| if all { (0, None) } else { self.print(t, v) }).collect();
        self.ahead(list(&v["tracks"]).iter().zip(&prints).filter(|(_, p)| p.1.is_none()).map(|(t, _)| t), v["live"] == true);
        for (t, (key, print)) in list(&v["tracks"]).iter().zip(prints) {
            let id = hash(t["id"].as_str().unwrap_or(""));
            let (vol, pan, silent, volume, pans) = (or(t, "vol", 0.707_945_8) as f32, or(t, "pan", 0.5) as f32, t["silent"] == true, points(&t["volume"]), points(&t["pans"]));
            if let Some(p) = print {
                let shape = hash(("print", key));
                let new = self.shapes.get(&id) != Some(&shape);
                shapes.insert(id, shape);
                tracks.push(Track { id, shape, base: shape, sound: self.sound(&Value::Null), pieces: p.pieces(), vol, pan, silent, volume, pans, strip: new.then(|| Box::new(Strip::new(false, None, vec![], false))), key, print: true, swap: new.then(Swap::seat), ..Track::bus() });
                continue
            }
            let sound = self.sound(&t["sound"]);
            let mut pieces: Vec<Piece> = vec![];
            let mut ends: Vec<(i64, i64, String, bool)> = vec![];
            for a in list(&t["audio"]) {
                let name = a["clip"].as_str().unwrap_or("");
                let (speed, semis) = (or(a, "speed", 1.0), or(a, "semis", 0.0));
                // A missing file must not stop the other tracks.
                let (back, quiet) = (a["back"] == true, a["quiet"] == true);
                let live = v["live"] == true && !back;
                let Ok((c, from)) = (if live { let speed = speed.clamp(0.1, 10.0); self.worked(name, 1.0, 0.0, quiet).map(|c| (c, samples(or(a, "from", 0.0) / speed))) } else { self.part(name, speed, semis, quiet, or(a, "from", 0.0), wide(a)) }) else { continue };
                let (at, len) = (samples(or(a, "at", 0.0)), samples(or(a, "dur", 0.0)));
                let flow = live.then(|| Box::new(clip::Flow::new(speed.clamp(0.1, 10.0), semis)));
                let frames = if live { (c.frames() as f64 / speed.clamp(0.1, 10.0)) as i64 } else { c.frames() as i64 };
                let gain = 10f32.powf(or(a, "gain", 0.0) as f32 / 20.0);
                let mut p = Piece { clip: c.clone(), at, len, from, gain, was: gain, rise: samples(or(a, "rise", 0.0)), fall: samples(or(a, "fall", 0.0)), long: a["long"].as_array().map(|l| [0, 1, 2, 3].map(|i| samples(l.get(i).and_then(Value::as_f64).unwrap_or(0.0)))), back, flow };
                // A cut in the middle of a sound gets a very short fade, but not where the next part goes on.
                let id = format!("{name}\n{speed}\n{semis}\n{back}\n{:p}", Arc::as_ptr(&c));
                // A merged region goes on where its first and its last part went on: `head` and `tail` are these parts.
                let plain = (speed - 1.0).abs() < 1e-4 && semis.abs() < 0.005 && !back && !quiet && !live;
                let mut edge = |key: &str, here: bool| if plain && here && a[key].is_object() { self.edge(&a[key]) } else { None };
                let (head, tail) = (edge("head", from == 0), edge("tail", from + len >= frames));
                let (start, sign) = head.as_ref().map_or((from, &id), |(f, _, k)| (*f, k));
                let joined = ends.iter().rposition(|(e, f, k, _)| (e - at).abs() <= 2 && (f - start).abs() <= 4 && k == sign && !back);
                // Each place is rounded to a sample on its own. Between two parts of one sound, a sample that plays two times or not at all is a click: the part before ends where this one begins, and the sound goes on with its next sample.
                if let Some(j) = joined { pieces[j].len = at - pieces[j].at; if head.is_none() && !ends[j].3 { p.from = pieces[j].from + pieces[j].len } }
                // Two parts with another gain go from one to the other. A merged region has its old gain in its sound. Where one of them has a fade of its own, the sound goes to zero, so the other one gets its short fade.
                if let Some(j) = joined { if p.rise == 0 && pieces[j].fall <= CUT { pieces[j].fall = 0; if head.is_none() && !ends[j].3 { p.was = pieces[j].gain } } else { p.rise = p.rise.max(CUT) } } else if from > 0 || back { p.rise = p.rise.max(CUT) }
                // A file that plays to its own end stays as it is.
                let whole = name.starts_with("file-") && !back && from + len >= frames;
                p.fall = p.fall.max(if whole { 0 } else { CUT }).min(len);
                ends.push(tail.map_or((at + len, from + len, id, false), |(_, to, k)| (at + len, to, k, true)));
                pieces.push(p);
            }
            let pitch = &t["pitch"];
            let tune = (!pitch.is_null()).then(|| Tune { key: or(pitch, "key", 0.0) as i32, mask: mask(pitch["scale"].as_str().unwrap_or("")), amount: or(pitch, "amount", 1.0) as f32, style: style(pitch["effect"].as_str().unwrap_or("")), harmony: or(pitch, "harmony", 1.0) as f32, algo: algo(pitch["algo"].as_str().unwrap_or("")) });
            let (fx, slots, names, lines) = chain(&t["fx"]);
            let kind = match &*sound { Sound::None => 0, Sound::Keys(_) | Sound::Real { .. } => 1, Sound::Drums(_) => 2, Sound::Pads(_) => 3, Sound::Loops(_) => 4 };
            let base = hash((kind, tune.map(|t| (t.style, t.algo == 1))));
            let shape = hash((base, &names));
            let new = all || self.shapes.get(&id) != Some(&shape);
            shapes.insert(id, shape);
            tracks.push(Track { id, shape, base, sound, pieces, hits: hits(&t["hits"]), tune, fx, blend: or(t, "blend", 1.0) as f32, vol, pan, silent,
                volume, pans, blends: points(&t["blends"]), lines, strip: new.then(|| Box::new(Strip::new(kind == 1, tune, slots, kind == 4))), key, print: false, swap: (new && !all && self.prints.on.contains(&id)).then(Swap::seat) });
        }
        let (fx, slots, names, _) = chain(&v["masterFx"]);
        let mut master = Track::bus();
        master.shape = hash(("master", &names)); master.fx = fx; master.vol = or(v, "master", 0.707_945_8) as f32;
        master.strip = (all || self.shapes.get(&1) != Some(&master.shape)).then(|| Box::new(Strip::new(false, None, slots, false)));
        shapes.insert(1, master.shape);
        let beat = or(v, "beat", 0.5).max(0.05) * SR as f64;
        let cycle = v["cycle"].as_array().map(|c| (samples(c[0].as_f64().unwrap_or(0.0)), samples(c[1].as_f64().unwrap_or(0.0)))).filter(|(a, b)| b - a > 480);
        (Plan { tracks, master, beat, beats: or(v, "beats", 4.0) as i64, click: v["click"] == true, click_gain: or(v, "clickGain", 0.5) as f32, cycle, end: samples(or(v, "end", 0.0)), scale: 1.0 }, shapes)
    }
    /// Where a part begins and ends in its sound, and the name of this sound in `plan`.
    fn edge(&mut self, a: &Value) -> Option<(i64, i64, String)> {
        let (name, speed, semis, len) = (a["clip"].as_str()?, or(a, "speed", 1.0), or(a, "semis", 0.0), samples(or(a, "dur", 0.0)));
        if a["back"] == true { return None }
        let (c, from) = self.part(name, speed, semis, a["quiet"] == true, or(a, "from", 0.0), wide(a)).ok()?;
        Some((from, from + len, format!("{name}\n{speed}\n{semis}\nfalse\n{:p}", Arc::as_ptr(&c))))
    }
    /// `scale`: the song is faster or slower now, and the place in it goes on at the same sound.
    fn set_song(&mut self, v: Value, scale: f64) -> Res<()> {
        self.turn += 1;
        self.song_turn = self.turn;
        *self.shared.kept.lock().unwrap_or_else(|p| p.into_inner()) = REAL.iter().filter(|r| list(&v["tracks"]).iter().any(|t| wanted(&t["sound"]) == Some(r.0))).map(|r| r.1).collect();
        let before = std::mem::take(&mut self.prints.wants);
        let other = |c: &Self| !c.shapes.is_empty() && !list(&v["tracks"]).iter().any(|t| c.shapes.contains_key(&hash(t["id"].as_str().unwrap_or(""))));
        // Another song: it has to show first that it is too much for this phone.
        if other(self) { self.prints.heavy = false; self.prints.refused.clear(); self.shared.heavy.store(false, Relaxed) }
        let was = std::mem::take(&mut self.prints.song);
        let (mut plan, shapes) = self.plan(&v, false);
        // A frozen track went away or is not frozen any more: one that got no room tries again.
        if self.prints.refused.values().any(|f| *f) && was.iter().any(|(k, f)| *f && self.prints.song.get(k) != Some(&true)) {
            self.prints.refused.retain(|_, f| !*f);
            self.prints.wants.clear();
            for t in list(&v["tracks"]) { self.print(t, &v); }
        }
        plan.scale = scale;
        self.shapes = shapes;
        for w in &mut self.prints.wants { if let Some(old) = before.iter().find(|b| b.key == w.key) { w.since = old.since } }
        self.prints.on = plan.tracks.iter().filter(|t| t.print).map(|t| t.id).collect();
        self.prints.used.retain(|k, _| plan.tracks.iter().any(|t| t.print && t.key == *k));
        self.song = v;
        let near: Vec<_> = plan.tracks.iter().flat_map(|t| &t.pieces).filter(|p| p.clip.audio.on_disk()).map(|p| (p.at, p.len, p.from, p.back, p.flow.as_ref().map_or(0.0, |f| f.speed()), p.clip.clone())).collect();
        let any = !near.is_empty();
        *self.warm.pieces.lock().unwrap_or_else(|p| p.into_inner()) = near;
        *self.warm.cycle.lock().unwrap_or_else(|p| p.into_inner()) = plan.cycle.map(|c| c.0);
        if any { self.warm.start(&self.shared) }
        let armed = hash(self.song["armed"].as_str().unwrap_or(""));
        self.send(Msg::Plan(Box::new(plan)));
        self.send(Msg::Arm(armed));
        self.tidy();
        if !self.prints.wants.is_empty() && !self.prints.busy {
            let (me, shared) = (self.me.clone(), self.shared.clone());
            self.prints.busy = std::thread::Builder::new().name("prints".into()).spawn(move || make_prints(me, shared)).is_ok();
        }
        Ok(())
    }

    // ---- state for the screen ----
    fn state(&mut self) -> Value {
        json!({
            "recording": self.writer.is_some(), "monitor": self.monitor,
            "route": {"name": self.route, "headphones": self.headphones, "bluetooth": self.bluetooth, "speaker": self.speaker, "port": self.port},
            "latency": {"reportedMs": self.reported_ms, "measuredMs": if self.bluetooth { self.measured_ms } else { self.measured() }, "offsetMs": self.offset_ms, "usedMs": self.latency() as f64 * 1000.0 / SR as f64,
                "outMs": self.out_ms.unwrap_or(if self.round { self.reported_ms / 2.0 } else { self.reported_ms })},
            "notice": self.notice.take(),
        })
    }

    // ---- commands ----
    fn run(&mut self, mut v: Value, shared: &Shared) -> Res<Value> {
        let cmd = text(&v, "cmd")?.to_string();
        let busy = self.writer.is_some();
        if busy && matches!(cmd.as_str(), "transport.play" | "latency.calibrate" | "export.render" | "record.start") { return Err("recording".into()) }
        let id = |v: &Value| hash(v["track"].as_str().unwrap_or(""));
        match cmd.as_str() {
            "state.get" => {}
            "session.set" => { let scale = or(&v, "scale", 1.0).clamp(0.01, 100.0); self.set_song(v["song"].take(), scale)? }
            // The app says it when an instrument has no sound, each time (`Shared::missing`).
            "transport.play" => { self.needed(None, true); let pos = samples(num(&v, "at")?); self.warm.reach(pos, SR); self.send(Msg::Play { pos }) }
            "transport.seek" => { let pos = samples(num(&v, "at")?); if shared.playing.load(Relaxed) { self.warm.reach(pos, SR / 2) } self.send(Msg::Seek { pos }) }
            // Connectors send record.stop at an interruption, so it stops plain playback too.
            "transport.stop" | "record.stop" => return if busy { self.finish_recording() } else { self.send(Msg::Stop); Ok(Value::Null) },
            "record.start" => self.start_recording(&v, shared)?,
            "monitor.set" => {
                let on = v["on"].as_bool().ok_or("missing_on")?;
                if on && (!self.headphones || self.speaker) { return Err("monitor_needs_headphones".into()) }
                // Bluetooth headphones and a loudspeaker look the same here. So the page asks the person, and the answer counts for this one device.
                if on && self.bluetooth && v["port"] != self.port.as_str() { return Err("monitor_bluetooth".into()) }
                self.monitor = on;
                self.send(Msg::Monitor(on));
            }
            "live.touch" => self.send(Msg::Touch { track: id(&v), note: num(&v, "note")? as i32, vel: num(&v, "vel")? as f32 }),
            "ear.set" => shared.deaf.store(v["on"] == false, Relaxed),
            "scope.set" => shared.scope.look(v["track"].is_string().then(|| (id(&v), or(&v, "slot", 0.0) as u32))),
            "pad.watch" => shared.head.look(v["track"].is_string().then(|| (id(&v), or(&v, "note", 0.0) as u32))),
            "live.loop" => { let len = samples(or(&v, "seconds", 0.0)); let jam = (len > 480).then(|| Box::new(Jam { track: id(&v), len, hits: hits(&v["hits"]), pos: 0 })); self.send(Msg::Jam(jam)) }
            "live.fx" => { let which = match text(&v, "name")? { "Filter" => 0, "Gater" => 1, "Repeat" => 2, _ => 3 }; let at = v["x"].as_f64().map(|x| (x as f32, or(&v, "y", 0.0) as f32)); self.send(Msg::Live { track: id(&v), which, at }) }
            "live.preview" => { let c = match v["clip"].as_str() { Some(c) => Some(self.clip(c)?), None => None }; let seconds = c.as_ref().map(|c| c.frames() as f64 / SR as f64); 
                // `at`: the sound stands at this place of the file, under a finger. `live.hand` moves it.
                let hand = v["at"].as_f64().map(|at| { shared.hand.store((at * SR as f64).to_bits(), Relaxed); Box::new(clip::Flow::new(0.0, or(&v, "semis", 0.0))) });
                self.send(Msg::Preview(c, v["clip"].as_str().is_some_and(|n| n.starts_with("click:")), hand)); self.turn += 1; self.tidy_after_preview(); return Ok(json!({"seconds": seconds})) }
            "live.hand" => shared.hand.store((num(&v, "at")? * SR as f64).to_bits(), Relaxed),
            // ---- songs from another app. The connector puts the files into the folder `import`. ----
            "bring.list" => {
                let path = self.incoming(&v)?;
                let files = if bring::is_zip(&path) { bring::zip_list(&path)?.iter().enumerate().map(|(i, e)| json!({"i": i, "name": e.name, "size": e.size})).collect() } else { vec![] };
                return Ok(json!({"zip": bring::is_zip(&path), "midi": bring::is_midi(&path), "size": fs::metadata(&path).map_err(err)?.len(), "files": files}));
            }
            "bring.take" => {
                let path = self.incoming(&v)?;
                let i = num(&v, "i")? as usize;
                let list = bring::zip_list(&path)?;
                let e = list.get(i).ok_or("not_found")?;
                let end: String = Path::new(&e.name).extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric()).take(5).collect();
                let file = format!("import/{}.{}", self.fresh("one"), if end.is_empty() { "bin" } else { &end });
                let to = self.dir.join(&file);
                bring::zip_take(&path, e, &to).inspect_err(|_| { let _ = fs::remove_file(&to); })?;
                return Ok(json!({"file": file, "name": e.name}));
            }
            "bring.notes" => {
                let path = self.incoming(&v)?;
                let m = bring::midi(&fs::read(&path).map_err(err)?)?;
                let _ = fs::remove_file(path);
                return Ok(json!({"tempo": m.tempo, "beats": m.beats, "note": m.note, "tracks": m.tracks.iter().map(|t| json!({"name": t.name, "channel": t.channel, "program": t.program, "sound": t.sound, "volume": t.turned[0], "expression": t.turned[1], "pan": t.turned[2], "own": m.own, "notes": t.notes})).collect::<Vec<_>>()}));
            }
            // Which of the files is the finished mix, and how loud the others are in it.
            "bring.match" => {
                let of: Vec<Option<&bring::Sketch>> = self.sketches.iter().enumerate().map(|(i, s)| s.as_ref().filter(|_| v["of"].is_null() || list(&v["of"]).iter().any(|n| n.as_u64() == Some(i as u64)))).collect();
                return Ok(bring::matching(&of).map_or(Value::Null, |m| json!({"mix": m.mix, "gains": m.gains, "rest": m.rest})));
            }
            // A Video Mix is over: its sounds go away at once. `clip.clean` waits a day.
            "clip.drop" => {
                for n in list(&v["clips"]).iter().filter_map(Value::as_str) { if n.starts_with("file-") || n.starts_with("take-") { self.unmark(&format!("\"{n}\"")); self.clips.remove(n); let _ = fs::remove_file(self.dir.join("clips").join(format!("{}.wav", safe(n)?))); } }
            }
            // An import is over. `files`: what it left in the folder `import`. `of`: its numbers from `bring.sound`. `drop`: sounds that the user does not want.
            // Another import can be at work, so nothing else goes. The connector empties the folder when the app starts.
            "bring.end" => {
                match v["of"].as_array() {
                    Some(of) => for n in of.iter().filter_map(Value::as_u64) { if let Some(s) = self.sketches.get_mut(n as usize) { *s = None } },
                    None => self.sketches.clear(),
                }
                while let Some(None) = self.sketches.last() { self.sketches.pop(); }
                for n in list(&v["drop"]).iter().filter_map(Value::as_str) { if n.starts_with("file-") { self.clips.remove(n); let _ = fs::remove_file(self.dir.join("clips").join(format!("{}.wav", safe(n)?))); } }
                for f in list(&v["files"]).iter().filter_map(Value::as_str) { if f.starts_with("import/") { let _ = fs::remove_file(self.dir.join(safe(f)?)); } }
            }
            // A part of a sound with work on it, as a new file: less noise, cleaner, other voice.
            "clip.print" => {
                let old = text(&v, "clip")?;
                let c = self.worked(old, 1.0, 0.0, v["quiet"] == true)?;
                let (from, to) = (samples(or(&v, "from", 0.0)).clamp(0, c.frames() as i64), samples(or(&v, "to", 1e6)).clamp(0, c.frames() as i64));
                if to - from < 480 { return Err("nothing_to_export".into()) }
                let ch = if c.stereo { 2 } else { 1 };
                // A whole sound needs no copy.
                let mut part = if to - from == c.frames() as i64 { c } else { Arc::new(Clip { audio: c.audio[from as usize * ch..to as usize * ch].to_vec().into(), stereo: c.stereo }) };
                shared.progress.store(0, Relaxed);
                let tell = |x: f32| shared.progress.store((x * 100.0) as u32, Relaxed);
                // Denoise, Voice Cleaner and Voice Changer have nothing to do in silence. The page says so.
                if part.audio.chunks(1 << 16).all(|p| p.iter().all(|x| x.abs() < 1e-4)) { return Ok(json!({"clip": old, "seconds": 0.0, "silent": true})) }
                // Denoise. The song sees the new sound as it saw the old one: a take keeps its short fade at its end.
                if v["soft"] == true {
                    // The same sound and the same work have the same name. So a second press after an undo, or after a new start of the app, takes no more room.
                    let mut key = DefaultHasher::new();
                    (old, from, to, v["quiet"] == true, lab::SOFT).hash(&mut key);
                    let name = format!("{}-{:x}-0", if old.starts_with("take-") { "take" } else { "file" }, key.finish());
                    // `clip.clean` counts its day from now.
                    let seconds = match fs::File::options().append(true).open(self.dir.join("clips").join(format!("{name}.wav"))) {
                        Ok(f) => { let _ = f.set_modified(std::time::SystemTime::now()); self.clip(&name)?.frames() as f64 / SR as f64 }
                        Err(_) => self.store(&name, part.stereo, |put| lab::denoise(&part, &tell, put))?,
                    };
                    shared.progress.store(100, Relaxed);
                    return Ok(json!({"clip": name, "seconds": seconds}));
                }
                if let Some(k) = v["clean"].as_object() { let on = |n: &str| k.get(n).is_some_and(|x| *x == true); part = Arc::new(lab::clean(&part, lab::Clean { noise: on("noise"), echo: on("echo"), tone: on("tone") }, &tell)) }
                if v["voice"].is_object() { let g = |n: &str| or(&v["voice"], n, 0.0) as f32; part = Arc::new(lab::voice(&part, lab::Voice { semis: g("semis").clamp(-24.0, 24.0), throat: g("throat").clamp(-12.0, 12.0), air: g("air").clamp(0.0, 2.0), grit: g("grit").clamp(0.0, 1.0), bright: g("bright").clamp(-12.0, 12.0), double: g("double").clamp(0.0, 1.0) }, &tell)) }
                let name = self.fresh("file");
                let seconds = self.store(&name, part.stereo, |put| part.audio.chunks(1 << 16).try_for_each(put))?;
                shared.progress.store(100, Relaxed);
                return Ok(json!({"clip": name, "seconds": seconds}));
            }
            "clip.merge" => return self.merge(&v, shared),
            // The Splitter has a thread of its own (apart.rs). `split.step` only asks for its state, so the other commands do not wait. `id`: an old page does not stop the work of a new one.
            "split.start" => {
                let clip = self.worked(text(&v, "clip")?, 1.0, 0.0, v["quiet"] == true)?;
                let (from, to) = (samples(or(&v, "from", 0.0)).clamp(0, clip.frames() as i64), samples(or(&v, "to", 1e6)).clamp(0, clip.frames() as i64));
                let names: Vec<String> = list(&v["stems"]).iter().filter_map(|n| Some(n.as_str()?.into())).collect();
                if to - from < 480 || names.len() < 2 { return Err("nothing_to_export".into()) }
                self.split = None;
                let clips: Vec<String> = names.iter().map(|_| self.fresh("file")).collect();
                let files = clips.iter().map(|c| self.dir.join("clips").join(format!("{c}.wav"))).collect();
                let [a, b, c, d] = NETS.map(|n| self.packs.get(n).cloned());
                let nets = || Some([a?, b?, c?, d?]);
                let id = self.serial;
                self.split = Some(Job::start(Order { clip, from, frames: (to - from) as usize, names, files, room: self.dir.join("prints"), nets: nets(), engine: None, threads: None, plain: false }, clips, id, self.shared.clone())?);
                return Ok(json!({"part": 0.0, "id": id}));
            }
            "split.step" => {
                let job = self.split.as_ref().filter(|j| v["id"].as_u64().is_none_or(|id| id == j.id)).ok_or("no_split")?;
                let Some(end) = job.end() else { let (part, left) = job.now(); return Ok(json!({"part": part, "left": left, "engine": job.engine()})) };
                let job = self.split.take().unwrap();
                end?;
                return Ok(json!({"part": 1.0, "seconds": job.seconds, "engine": job.engine(), "clips": job.clips}));
            }
            "split.stop" => if v["id"].as_u64().is_none_or(|id| self.split.as_ref().is_some_and(|j| j.id == id)) { self.split = None },
            "clip.measure" => { let c = self.clip(text(&v, "clip")?)?; return Ok(look(&lab::measure(&c))) }
            // Loudness and color of every track by itself, and of all tracks together without the master effects.
            "mix.measure" => {
                self.whole(None)?;
                let mut song = std::mem::take(&mut self.song);
                let master = song["masterFx"].take();
                let (mut plan, _) = self.plan(&song, true);
                song["masterFx"] = master;
                self.song = song;
                let names: HashMap<u64, String> = list(&self.song["tracks"]).iter().filter_map(|t| t["id"].as_str()).map(|t| (hash(t), t.to_string())).collect();
                let whole = v["whole"] == true;
                let end = plan.tracks.iter().flat_map(|t| t.pieces.iter().map(|p| p.at + p.len).chain(t.hits.iter().map(|h| h.at + h.len))).max().unwrap_or(0);
                const PART: i64 = SR * 4;
                let mut looks = vec![];
                let all = plan.tracks.len().max(1);
                for (n, t) in plan.tracks.iter_mut().enumerate() {
                    if whole { break }
                    shared.progress.store((n * 100 / all) as u32, Relaxed);
                    (t.vol, t.pan, t.silent) = (0.707_945_8, 0.5, false); t.volume.clear(); t.pans.clear();
                    // At most 32 s, spread over the parts where the track plays.
                    let busy = played(t, PART);
                    let mut audio = vec![];
                    for i in 0..busy.len().min(8) {
                        let from = busy[i * busy.len() / busy.len().min(8)];
                        t.warm(from, None);
                        let mut pos = from;
                        while pos < from + PART { let (mut l, mut r) = ([0.0; CHUNK], [0.0; CHUNK]); t.render(Now::file(pos), false, None, 24_000.0, &mut l, &mut r); for i in 0..CHUNK { audio.push(l[i]); audio.push(r[i]) } pos += CHUNK as i64 }
                    }
                    let mut o = look(&lab::measure(&Clip { audio: audio.into(), stereo: true }));
                    o["track"] = json!(names.get(&t.id));
                    looks.push(o);
                }
                if whole {
                    let mut audio = vec![];
                    let parts = (end / PART + 1).min(12);
                    for i in 0..parts {
                        let from = (end / PART + 1) * i / parts * PART;
                        for t in &mut plan.tracks { t.warm(from, None) }
                        let mut pos = from;
                        while pos < (from + PART).min(end) { let (mut l, mut r) = ([0.0; CHUNK], [0.0; CHUNK]); plan.mix(Now::file(pos), &mut l, &mut r); for i in 0..CHUNK { audio.push(l[i]); audio.push(r[i]) } pos += CHUNK as i64 }
                        shared.progress.store((i * 100 / parts) as u32, Relaxed);
                    }
                    shared.progress.store(100, Relaxed);
                    return Ok(look(&lab::measure(&Clip { audio: audio.into(), stereo: true })));
                }
                shared.progress.store(100, Relaxed);
                return Ok(Value::Array(looks));
            }
            // The wave at a large zoom: top and bottom of `count` equal parts between two places (s).
            "clip.ends" => { let count = (num(&v, "count")? as usize).clamp(1, 4096); let c = self.clip(text(&v, "clip")?)?; return Ok(json!(base64(&clip::ends(&c, num(&v, "from")? * SR as f64, num(&v, "to")? * SR as f64, count)))) }
            // The keyboard of AudioStretch: how loud each note from C1 to C7 is at this place, in dB.
            "clip.tones" => { let c = self.clip(text(&v, "clip")?)?; return Ok(json!(clip::tones(&c, num(&v, "at")? * SR as f64, or(&v, "semis", 0.0)).iter().map(|x| x.round() as i32).collect::<Vec<_>>())) }
            // The running take: the same for each 5 ms, from the part `from` on. Null = no take.
            "record.wave" => return Ok(self.writer.as_ref().map_or(Value::Null, |w| { let all = w.flags.wave.lock().unwrap_or_else(|p| p.into_inner()); json!(base64(&all[(or(&v, "from", 0.0) as usize * 2).min(all.len())..])) })),
            "clip.peaks" => { let rate = or(&v, "rate", 50.0).clamp(5.0, 400.0) as usize; let c = self.clip(text(&v, "clip")?)?; return Ok(json!({"rate": rate, "seconds": c.frames() as f64 / SR as f64, "base64": base64(&clip::peaks(&c, rate))})) }
            "clip.key" | "clip.notes" | "clip.midi" => {
                self.whole(v["track"].as_str())?;
                // All sound of the track, put together: files as they are, notes as they play.
                // Retune gives the parts itself: without its own moves, and without the silence between them.
                let own = v["audio"].is_array().then(|| json!({"tracks": [{"id": v["track"], "audio": v["audio"]}]}));
                let song = std::mem::take(&mut self.song);
                let (mut plan, _) = self.plan(own.as_ref().unwrap_or(&song), true);
                self.song = song;
                let (want, key) = (id(&v), cmd == "clip.key");
                let Some(t) = plan.tracks.iter_mut().find(|t| t.id == want) else { return if key { Err("track_empty".into()) } else { Ok(Value::Null) } };
                // Regions, but no sound for any of them.
                if key && t.pieces.is_empty() && t.hits.is_empty() && list(&self.song["tracks"]).iter().any(|t| t["id"] == v["track"] && !list(&t["audio"]).is_empty()) { return Err("clip_missing".into()) }
                let end = t.pieces.iter().map(|p| p.at + p.len).chain(t.hits.iter().map(|h| h.at + h.len)).max().unwrap_or(0).min(if key { i64::MAX } else { SR * 240 });
                // 4 minutes are enough. The key takes them from the places where the track plays, spread over the whole track.
                const PART: i64 = SR * 4;
                let mut parts = if key { played(t, PART) } else { (0..end).step_by(PART as usize).collect() };
                if parts.len() > 60 { parts = (0..60).map(|i| parts[i * parts.len() / 60]).collect() }
                t.tune = None; t.vol = 0.707_945_8; t.pan = 0.5; t.silent = false; t.volume.clear(); t.pans.clear(); t.fx.clear();
                t.strip = Some(Box::new(Strip::new(t.sound.toned(), None, vec![], false)));
                // Two sides that cancel each other still have a key.
                let right = if key { 0.6 } else { 1.0 };
                let mut mono = Vec::with_capacity(parts.len() * PART as usize);
                for from in parts { let (mut pos, end) = (from, end.min(from + PART)); while pos < end { let n = CHUNK.min((end - pos) as usize); let (mut l, mut r) = ([0.0; CHUNK], [0.0; CHUNK]); t.render(Now::file(pos), false, None, 24_000.0, &mut l[..n], &mut r[..n]); for i in 0..n { mono.push((l[i] + r[i] * right) * 0.5) } pos += n as i64 } }
                if cmd == "clip.notes" { return Ok(if own.is_some() { json!(clip::sung(&mono).iter().map(|n| (n.0, n.1, n.4, n.3)).collect::<Vec<_>>()) } else { json!(clip::notes(&mono)) }) }
                if cmd == "clip.midi" {
                    // Drums have hits but almost no steady tones.
                    let notes = clip::notes(&mono);
                    let c = Clip { audio: mono.into(), stereo: false };
                    let (drums, noise) = lab::drums(&c);
                    // A kick and a snare have a tone too, but always the same one: a line has more of them.
                    let wide = |from: i32, to: i32| { let l = notes.iter().map(|n| n.2).filter(|m| (from..to).contains(m)); l.clone().max().unwrap_or(0) - l.min().unwrap_or(0) };
                    let sung: f64 = notes.iter().filter(|n| n.2 >= 40).map(|n| n.1).sum();
                    let least = (c.audio.iter().fold(0.0f32, |a, s| a.max(s.abs())) * 0.1).min(0.02);
                    let loud = c.audio.chunks(4800).filter(|p| p.iter().any(|s| s.abs() > least)).count() as f64 * 0.1;
                    // The hiss of an empty room has chance hits everywhere, but nothing in it stands out.
                    let mut power: Vec<f32> = c.audio.chunks(480).map(|p| p.iter().map(|s| s * s).sum::<f32>() / p.len() as f32).filter(|p| *p > crate::notes::SILENT).collect();
                    power.sort_by(f32::total_cmp);
                    let stands = power.get(power.len() * 19 / 20).is_some_and(|top| *top > 4.0 * power[power.len() / 10] && top.sqrt() > 1e-3);
                    let most = if noise > 0.3 && wide(40, 128) <= 2 { 0.5 } else { 0.3 };
                    let beat = stands && drums.len() >= 3 && sung < most * loud && wide(0, 40) <= 2 && (noise > 0.25 || !notes.is_empty() && wide(0, 128) <= 1);
                    return Ok(json!({"kind": if beat { "drums" } else { "voice" }, "notes": if beat { drums } else { notes }}));
                }
                if mono.iter().all(|s| s.abs() < 1e-4) { return Err("track_empty".into()) }
                return Ok(clip::key(&mono).map_or(Value::Null, |(root, minor)| json!({"root": root, "minor": minor})));
            }
            // Sound files that no project uses any more.
            "clip.clean" => {
                let keep: Vec<&str> = list(&v["keep"]).iter().filter_map(Value::as_str).collect();
                let mut gone = 0;
                for f in fs::read_dir(self.dir.join("clips")).map_err(err)?.flatten() {
                    let name = f.file_name().to_string_lossy().trim_end_matches(".wav").to_string();
                    // A recording that just ended is not in a project yet.
                    let old = f.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|e| e > Duration::from_secs(86_400));
                    if old && !keep.contains(&name.as_str()) && fs::remove_file(f.path()).is_ok() { gone += 1 }
                }
                return Ok(json!({"removed": gone}));
            }
            "take.recovered" => return Ok(if busy { Value::Null } else { self.recovered().unwrap_or(Value::Null) }),
            "file.read" => { let t = fs::read_to_string(self.dir.join("files").join(safe(text(&v, "name")?)?)).ok(); return Ok(json!({"text": t})) }
            "file.write" => {
                let name = format!("files/{}", safe(text(&v, "name")?)?);
                if let Some(b) = v["base64"].as_str() { let p = self.write(&name, &from_base64(b)?)?; return Ok(json!({"path": p.to_string_lossy()})) }
                match v["text"].as_str() { Some(t) => { let p = self.write(&name, t.as_bytes())?; self.unmark(t); return Ok(json!({"path": p.to_string_lossy()})) } None => { let _ = fs::remove_file(self.dir.join(name)); } }
            }
            "route.set" => {
                let (had, radio) = (self.headphones, self.bluetooth);
                self.headphones = v["headphones"].as_bool().unwrap_or(false);
                self.bluetooth = v["bluetooth"].as_bool().unwrap_or(false);
                self.speaker = v["speaker"] == true;
                let port = std::mem::replace(&mut self.port, v["port"].as_str().unwrap_or("").into());
                let name = v["name"].as_str().unwrap_or("unknown").to_string();
                let other = name != self.route;
                self.route = name;
                self.path = if self.bluetooth { "" } else { v["path"].as_str().unwrap_or("") }.into();
                self.reported_ms = or(&v, "latencyMs", 0.0).clamp(0.0, 1000.0);
                self.own_ms = v["ownMs"].as_f64().filter(|x| *x > 0.0);
                self.out_ms = v["outMs"].as_f64().map(|x| x.clamp(0.0, 1000.0));
                self.round = v["input"] != false;
                // A measured delay belongs to one place and one path only. An old file can have one for the speaker and one for the headphones.
                if other || self.key() != self.measured_key || !self.fits { self.recall() }
                // One message at a time: the headphones that came out are more important.
                if self.round && (self.headphones || !had) && self.measured_ms.is_some() && !self.fits && !self.asked.contains(&self.measured_key) {
                    self.asked.push(self.measured_key.clone());
                    self.notice = Some("latency_again".into());
                    self.save()?;
                }
                // A new stream on the same Bluetooth device changes nothing.
                if self.monitor && (!self.headphones || self.speaker || (radio || self.bluetooth) && port != self.port) { self.monitor = false; self.send(Msg::Monitor(false)) }
                // The song must not go on over the speaker when the headphones come out. A take ends in the interface, which owns the song.
                if had && !self.headphones { self.notice = Some("headphones_removed".into()); if !busy { self.send(Msg::Stop) } }
            }
            "latency.offset" => { self.offset_ms = num(&v, "ms")?.clamp(-500.0, 500.0); self.save()?; }
            // The user types the delay: it counts like a measured one. null = forget it.
            "latency.set" => {
                // Without the microphone the report is not the whole way round. Then the first take gives it.
                self.measured_at = self.round.then_some(self.reported_ms);
                // With Bluetooth the page shows the number of the user. A small change of it must stay a small change.
                if self.measured_ms.is_none() || !self.bluetooth { self.own_at = self.own_ms.filter(|_| self.round) }
                self.fresh_delay(v["ms"].as_f64().map(|ms| ms.clamp(0.0, 1000.0)))?;
            }
            "latency.calibrate" => {
                self.calibration = None;
                self.send(Msg::Calibrate(Box::new(calibrate::new())));
                let limit = Instant::now() + Duration::from_secs(12);
                while self.calibration.is_none() {
                    if Instant::now() > limit { return Err("audio_not_running".into()) }
                    std::thread::sleep(Duration::from_millis(20));
                    self.collect();
                }
                let c = self.calibration.take().ok_or("internal")?;
                let mut ms: Vec<f64> = calibrate::analyse(&c)?.iter().map(|l| *l as f64 * 1000.0 / SR as f64).collect();
                ms.sort_by(f64::total_cmp);
                let spread = ms[ms.len() - 1] - ms[0];
                if spread > 5.0 { return Err("unsteady".into()) }
                self.measured_at = Some(self.reported_ms);
                self.own_at = self.own_ms;
                self.fresh_delay(Some(ms[ms.len() / 2]))?;
                return Ok(json!({"runsMs": ms, "spreadMs": spread, "medianMs": self.measured_ms}));
            }
            "export.render" => return self.export(&v, shared),
            // The connector says where the packs of the real instruments are: `dir` = a folder with them, or `packs` = parts of one file. `cache` = a folder that the phone may empty.
            "sounds.set" => {
                if let Some(c) = v["cache"].as_str() { self.cache = c.into() }
                sampler::clean(&self.cache);
                let one = |p: &Value| Some((p["id"].as_str()?.to_string(), Source { path: p["path"].as_str()?.into(), at: p["at"].as_u64()?, size: p["size"].as_u64()? }));
                self.packs = list(&v["packs"]).iter().filter_map(one).collect();
                // The nets of the Splitter come the same way.
                if let Some(d) = v["dir"].as_str() { for (id, end) in REAL.iter().map(|r| (r.1, "pack")).chain(NETS.map(|n| (n, "net"))) { let path = Path::new(d).join(format!("{id}.{end}")); if let Ok(m) = fs::metadata(&path) { self.packs.insert(id.into(), Source { path, at: 0, size: m.len() }); } } }
            }
            // The real instruments of this app, and who wants to be named for them.
            "sounds.list" => return Ok(REAL.iter().filter_map(|(name, id)| Some(json!({"name": name, "credit": sampler::credit(self.packs.get(*id)?)?}))).collect()),
            // Loads an instrument, before somebody hears it. The page asks again until it is ready.
            "sounds.load" => return Ok(self.inst(text(&v, "name")?, v["again"] == true).map_or(json!({"ready": true}), |i| match i.state() { State::Ready => json!({"ready": true}), State::Failed(why, _) => json!({"ready": false, "fault": why}), _ => json!({"ready": false}) })),
            // No instrument of the song loads now. The page asks before Play, until it is so: a long note that begins before its instrument is silent up to its end. `again`: those with a fault try one more time.
            "sounds.ready" => return Ok(json!(!self.needed(None, v["again"] == true).iter().any(|i| i.state() == State::Loading))),
            // Which of these instruments a song can have at the same time: the first ones that have room on the phone. `room` = another limit in bytes, for a test.
            "sounds.fit" => {
                let names: Vec<(&str, &Source)> = list(&v["names"]).iter().filter_map(|n| REAL.iter().find(|r| Some(r.0) == n.as_str())).filter_map(|r| Some((r.0, self.packs.get(r.1)?))).collect();
                let played: Vec<&str> = self.insts.values().filter(|i| i.notes().is_some()).map(|i| i.id).collect();
                return Ok(json!(sampler::fit(&names, &self.cache, &played, v["room"].as_u64().unwrap_or(u64::MAX))))
            }
            // The finished sounds of tracks: how many play now, how many the song waits for, and how much of its time the sound needs. `now` = do not wait until the phone is too slow. `room` = another limit in bytes, for a test.
            "print.state" => {
                if let Some(room) = v["room"].as_u64() { self.prints.room = Some(room) }
                if v["now"] == true && !self.prints.heavy { self.prints.heavy = true; self.again() }
                return Ok(json!({"used": self.prints.on.len(), "waiting": self.prints.wants.len(), "refused": self.prints.refused.len(), "heavy": self.prints.heavy, "load": f32::from_bits(shared.load.load(Relaxed))}))
            }
            _ => return Err("unknown_command".into()),
        }
        Ok(Value::Null)
    }
    /// Writes a new sound file. `fill` gives the sound part by part. A file that does not get its end goes away.
    fn store(&mut self, name: &str, stereo: bool, fill: impl FnOnce(&mut dyn FnMut(&[f32]) -> std::io::Result<()>) -> std::io::Result<()>) -> Res<f64> {
        // A file with its own name is always a whole one: the phone can stop the app in the middle of the work.
        let clips = self.dir.join("clips");
        let half = clips.join(format!("{name}.half"));
        let write = || { let mut w = wav::FloatWriter::create(&half, if stereo { 2 } else { 1 })?; fill(&mut |part| w.write(part))?; w.commit()?; fs::rename(&half, clips.join(format!("{name}.wav"))) };
        if let Err(e) = write() { let _ = fs::remove_file(&half); return Err(err(e)) }
        // From now on the sound lives on the disk.
        Ok(self.clip(name)?.frames() as f64 / SR as f64)
    }
    /// A file in the folder `import`.
    fn incoming(&self, v: &Value) -> Res<PathBuf> {
        let name = safe(text(v, "file")?)?;
        if !name.starts_with("import/") { return Err("bad_name".into()) }
        Ok(self.dir.join(name))
    }
    fn tidy_after_preview(&mut self) {
        // The song keeps its sounds: they count as used.
        let turn = self.turn;
        for c in self.clips.values_mut().filter(|c| Arc::strong_count(&c.clip) > 1) { c.used = turn }
        self.tidy();
    }
    fn fresh(&mut self, kind: &str) -> String {
        loop {
            self.serial += 1;
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
            let name = format!("{kind}-{now:x}-{}", self.serial);
            if !self.dir.join("clips").join(format!("{name}.wav")).exists() { return name }
        }
    }

    // ---- recording ----
    fn start_recording(&mut self, v: &Value, shared: &Shared) -> Res<()> {
        // Bluetooth and the plain mixer of Android come only a few times a second.
        let (before, limit) = (shared.callbacks.load(Relaxed), Instant::now() + Duration::from_millis(400));
        while shared.callbacks.load(Relaxed) == before {
            if Instant::now() > limit { return Err("audio_not_running".into()) }
            std::thread::sleep(Duration::from_millis(10));
        }
        let (at, lead) = (samples(num(v, "at")?), samples(or(v, "lead", 0.0)).max(0));
        let track = hash(v["track"].as_str().unwrap_or(""));
        if v["notes"] == true { self.send(Msg::Record { pos: at - lead, from: at, track, recording: None, quiet: false }); return Ok(()) }
        // Before 0.1.8 the file had only the measured delay. The report counts from here, because now the microphone is on.
        let (now, then) = if self.by_own() { (self.own_ms, &mut self.own_at) } else { (Some(self.reported_ms), &mut self.measured_at) };
        if self.measured_ms.is_some() && now.is_some() && then.is_none() { *then = now; let _ = self.save(); }
        let (clip, stereo) = (self.fresh("take"), shared.wide.load(Relaxed));
        let mut file = wav::FloatWriter::create(&self.dir.join("clips").join(format!("{clip}.wav")), if stereo { 2 } else { 1 }).map_err(err)?;
        // A take of a sampler pad belongs to no track.
        if v["quiet"] != true { self.write("recording.json", json!({"clip": clip, "track": v["track"], "at": v["at"]}).to_string().as_bytes())?; }
        let (sink, mut source) = RingBuffer::<f32>::new(SR as usize * if stereo { 20 } else { 10 });
        let flags = Arc::new(RecFlags::default());
        let thread_flags = flags.clone();
        let thread = std::thread::Builder::new().name("take-writer".into()).spawn(move || {
            let mut block = Vec::with_capacity(48_000);
            let mut turns = 0u32;
            // 5 ms of one or two sides.
            let ms5 = if stereo { 480 } else { 240 };
            let mut part = Vec::with_capacity(ms5);
            loop {
                let done = thread_flags.done.load(Acquire);
                block.clear();
                while let Ok(s) = source.pop() { block.push(s); if block.len() == 48_000 { break } }
                if !block.is_empty() {
                    let mut wave = thread_flags.wave.lock().unwrap_or_else(|p| p.into_inner());
                    for s in &block { part.push(*s); if part.len() == ms5 { wave.extend(clip::end_bytes(&part)); part.clear() } }
                }
                if !block.is_empty() { file.write(&block).map_err(err)?; thread_flags.written.fetch_add(block.len() as i64, Relaxed); }
                turns += 1;
                if turns % 5 == 0 || done { file.commit().map_err(err)?; }
                if done && source.is_empty() { return Ok(()) }
                if block.len() < 48_000 { std::thread::sleep(Duration::from_millis(50)) }
            }
        }).map_err(err)?;
        self.writer = Some(Writer { thread, flags: flags.clone(), clip });
        let skip = lead + self.latency();
        self.send(Msg::Record { pos: at - lead, from: at, track, recording: Some(Box::new(Recording { sink, stereo, flags, skip })), quiet: v["quiet"] == true });
        Ok(())
    }
    /// Result: the new clip and its length. A take under 0.1 s gives a null clip.
    fn finish_recording(&mut self) -> Res<Value> {
        let Some(w) = self.writer.take() else { return Ok(Value::Null) };
        // The last word is still on its way through the phone, so wait for the round-trip time.
        std::thread::sleep(Duration::from_millis((self.latency() * 1000 / SR) as u64));
        self.send(Msg::Stop);
        // The phone can close the stream first (a call). Then nobody answers, so do not wait for ever.
        let limit = Instant::now() + Duration::from_millis(500);
        while !w.flags.done.load(Acquire) && Instant::now() < limit { std::thread::sleep(Duration::from_millis(3)) }
        w.flags.done.store(true, Release);
        let written = w.thread.join().map_err(|_| "writer_failed".to_string())?;
        if w.flags.dropped.load(Relaxed) > 0 { self.notice = Some("take_has_gaps".into()) }
        if let Err(e) = written { self.notice = Some(if e.contains("os error 28)") { "take_full" } else { "take_unsaved" }.into()) }
        let c = self.clip(&w.clip)?;
        let seconds = c.frames() as f64 / SR as f64;
        if seconds < 0.1 { self.unmark(&format!("\"{}\"", w.clip)); let _ = fs::remove_file(self.dir.join("clips").join(format!("{}.wav", w.clip))); return Ok(Value::Null) }
        // Video Mix puts the picture under the sound with this time.
        let first = Some(w.flags.first.load(Relaxed)).filter(|t| *t > 0).map(|t| t as f64 / 1e6);
        Ok(json!({"clip": w.clip, "seconds": seconds, "firstMs": first}))
    }

    /// Writes what the parts with `mine` sound like between two places as one new sound: with their gain, fades, speed and pitch, without the effects of the track.
    /// `audio` = all parts of the track, because a part next to another one can have no short fade. A fade at the outer end is not in the sound: the new region gets it.
    fn merge(&mut self, v: &Value, shared: &Shared) -> Res<Value> {
        let (from, to) = (samples(num(v, "from")?).max(0), samples(num(v, "to")?));
        if to - from < 480 { return Err("nothing_to_export".into()) }
        let mut audio = vec![];
        for a in list(&v["audio"]) { match self.clip(text(a, "clip")?) { Ok(_) => audio.push(a.clone()), Err(e) => if a["mine"] == true { return Err(e) } } }
        let mine: Vec<bool> = audio.iter().map(|a| a["mine"] == true).collect();
        let (plan, _) = self.plan(&json!({"tracks": [{"audio": audio}]}), true);
        let mut t = plan.tracks.into_iter().next().ok_or("internal")?;
        let mut keep = mine.into_iter();
        t.pieces.retain(|_| keep.next() == Some(true));
        // The last part ends at its own sample.
        let to = t.pieces.iter().map(|p| p.at + p.len).max().filter(|e| (e - to).abs() <= 2).unwrap_or(to);
        // Only when nothing else sounds under the fade.
        let alone = |a: i64, b: i64| t.pieces.iter().filter(|p| p.at < b && p.at + p.len > a).count() == 1;
        let rise = t.pieces.iter().position(|p| p.at == from && p.rise > 96 && alone(from, from + p.rise));
        let fall = t.pieces.iter().position(|p| p.at + p.len == to && p.fall > 96 && alone(to - p.fall, to));
        let mut fades = [0i64; 2];
        if let Some(i) = rise { fades[0] = std::mem::take(&mut t.pieces[i].rise) }
        if let Some(i) = fall { fades[1] = std::mem::take(&mut t.pieces[i].fall) }
        let stereo = t.pieces.iter().any(|p| p.clip.stereo);
        let name = self.fresh("file");
        let path = self.dir.join("clips").join(format!("{name}.wav"));
        shared.progress.store(0, Relaxed);
        let mut write = || -> std::io::Result<()> {
            let mut w = wav::FloatWriter::create(&path, if stereo { 2 } else { 1 })?;
            let mut block = Vec::with_capacity(CHUNK * 64 * 2);
            let mut pos = from;
            while pos < to {
                let n = CHUNK.min((to - pos) as usize);
                let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
                t.pieces(pos, &mut l[..n], &mut r[..n]);
                for i in 0..n { block.push(l[i]); if stereo { block.push(r[i]) } }
                pos += n as i64;
                if block.len() >= CHUNK * 64 || pos >= to { w.write(&block)?; block.clear(); shared.progress.store(((pos - from) * 100 / (to - from)) as u32, Relaxed) }
            }
            w.commit()
        };
        if let Err(e) = write() { let _ = fs::remove_file(&path); return Err(err(e)) }
        self.turn += 1;
        self.tidy_after_preview();
        let s = |n: i64| n as f64 / SR as f64;
        Ok(json!({"clip": name, "seconds": s(to - from), "fadeIn": s(fades[0]), "fadeOut": s(fades[1])}))
    }

    /// Writes the whole song, one track or a part of the time as a file: `format` is "wav", "flac", "mp3" or "ogg". The sound goes to the file block by block.
    fn export(&mut self, v: &Value, shared: &Shared) -> Res<Value> {
        self.send(Msg::Stop);
        self.whole(v["track"].as_str())?;
        let song = std::mem::take(&mut self.song);
        let (mut plan, _) = self.plan(&song, true);
        self.song = song;
        if let Some(only) = v["track"].as_str() { let id = hash(only); plan.tracks.retain(|t| t.id == id); for t in &mut plan.tracks { t.silent = false } }
        plan.cycle = None;
        let (from, whole) = (samples(or(v, "from", 0.0)), samples(or(v, "to", plan.end as f64 / SR as f64)));
        // The whole mix ends with the last track that a person can hear. The echoes of this track still have the time of a longer silent one, as before.
        let end = if v["to"].is_null() && v["track"].is_null() { samples(or(&self.song, "heard", f64::MAX)).min(whole) } else { whole };
        if end <= from || plan.tracks.is_empty() { return Err("nothing_to_export".into()) }
        // Echoes ring out, at most 4 s.
        let tail = if v["to"].is_null() { SR * 4 } else { 0 };
        // Two echoes can have a long pause between them. Under a longer silent track they all had time, so there a pause waits until a sound comes after it.
        let (rest, mut held) = (if end < whole { SR * 4 } else { SR / 2 }, vec![]);
        let mut master = Master::new();
        let name = safe(v["name"].as_str().unwrap_or("Mix"))?.replace('/', "-");
        fs::create_dir_all(self.dir.join("files/export")).map_err(err)?;
        let tags = encode::Tags { title: v["title"].as_str().unwrap_or(""), artist: v["artist"].as_str().unwrap_or("") };
        let mut out = encode::Out::create(&self.dir.join("files/export"), &name, v["format"].as_str().unwrap_or("wav"), &tags).map_err(err)?;
        for t in &mut plan.tracks { t.warm(from, None) }
        let (mut pos, mut peak, mut still) = (from, 0.0f32, 0i64);
        let mut curve = vec![];
        let mut top = 0.0f32;
        while pos < whole + tail && still < rest {
            let n = CHUNK.min((whole + tail - pos) as usize);
            let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
            plan.mix(Now::file(pos), &mut l[..n], &mut r[..n]);
            master.run(&mut l[..n], &mut r[..n]);
            let mut loud = 0.0f32;
            for i in 0..n { loud = loud.max(l[i].abs()).max(r[i].abs()) }
            peak = peak.max(loud); top = top.max(loud);
            let late = still >= SR / 2;
            still = if pos > end && loud < 0.0005 { still + n as i64 } else { 0 };
            pos += n as i64;
            held.push((l, r, n));
            if !late || still == 0 { for (l, r, n) in held.drain(..) { out.write(&l[..n], &r[..n]).map_err(err)? } }
            if (pos - from) / 4800 > curve.len() as i64 { curve.push((top * 255.0) as u8); top = 0.0 }
            shared.progress.store(((pos - from) * 100 / (end - from)).min(100) as u32, Relaxed);
        }
        pos -= held.iter().map(|h| h.2 as i64).sum::<i64>();
        curve.truncate(((pos - from) / 4800) as usize);
        let path = out.finish().map_err(err)?;
        Ok(json!({"path": path.to_string_lossy(), "seconds": (pos - from) as f64 / SR as f64, "peak": peak, "rate": 10, "base64": base64(&curve)}))
    }
}
fn look(l: &lab::Look) -> Value { json!({"loud": l.loud, "low": l.low, "mid": l.mid, "high": l.high, "punch": l.punch, "wide": l.wide, "peak": l.peak}) }
/// Points of a line: `[[seconds, place 0..1], ...]` in the order of the time.
fn points(v: &Value) -> Vec<(i64, f32)> { list(v).iter().filter_map(|p| Some((samples(p[0].as_f64()?), p[1].as_f64()? as f32))).collect() }
/// Effects of a chain: the settings, the working parts, the names and the settings that move along points. Unknown names are left out.
fn chain(v: &Value) -> (Vec<(Vals, bool)>, Vec<Slot>, Vec<String>, Vec<Auto>) {
    let (mut fx, mut slots, mut names, mut lines) = (vec![], vec![], vec![], vec![]);
    for l in list(v) {
        let name = l["name"].as_str().unwrap_or("");
        let Some(f) = make(name) else { continue };
        let mut vals = [0.0f32; VALS];
        for (a, b) in vals.iter_mut().zip(list(&l["v"])) { *a = b.as_f64().unwrap_or(0.0) as f32 }
        let on = l["on"] != false;
        for a in list(&l["auto"]) {
            let (i, min, max, log, points) = (or(a, "i", 99.0) as usize, or(a, "min", 0.0) as f32, or(a, "max", 1.0) as f32, a["log"] == true, points(&a["points"]));
            if i < VALS && max > min && (!log || min > 0.0) && !points.is_empty() { lines.push(Auto { slot: slots.len(), i, min, max, log, points }) }
        }
        slots.push(Slot::new(name, f, &vals, on)); fx.push((vals, on)); names.push(name.to_string());
    }
    (fx, slots, names, lines)
}

const CODE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
fn base64(b: &[u8]) -> String {
    let mut out = String::with_capacity(b.len() * 4 / 3 + 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (c.get(1).copied().unwrap_or(0) as u32) << 8 | c.get(2).copied().unwrap_or(0) as u32;
        for k in 0..4 { out.push(if k <= c.len() { CODE[(n >> (18 - 6 * k) & 63) as usize] as char } else { '=' }) }
    }
    out
}
fn from_base64(s: &str) -> Res<Vec<u8>> {
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut n, mut bits) = (0u32, 0);
    for c in s.bytes().filter(|c| *c != b'=' && !c.is_ascii_whitespace()) {
        n = n << 6 | CODE.iter().position(|k| *k == c).ok_or("bad_base64")? as u32; bits += 6;
        if bits >= 8 { bits -= 8; out.push((n >> bits) as u8); n &= (1 << bits) - 1 }
    }
    Ok(out)
}
