//! Real instruments. Their notes are recordings in a pack file (`native/sounds`, made by `scripts/sounds`).
//! The first time, a pack becomes a file of plain 16-bit numbers in the cache folder. The phone maps this file, so only the parts that play are in the memory.
//! The audio thread never waits here: until the notes are there, the instrument is silent.
use crate::audio::Shared;
use crate::disk::{self, Shorts};
use std::ffi::{c_int, c_long, c_void};
use std::fs::{self, File};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::os::unix::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::*};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime};

/// The name in a song and the name of the pack. `REAL` in web/packs/beats/library.ts has the same names. The songs hold them: never change one.
pub const REAL: [(&str, &str); 20] = [
    ("Real Grand Piano", "real-grand"), ("Real Upright Piano", "real-upright"), ("Real Electric Piano", "real-epiano"), ("Real Organ", "real-organ"), ("Real Electric Bass", "real-bass"),
    ("Real Nylon Guitar", "real-nylon"), ("Real Steel Guitar", "real-steel"), ("Real Electric Guitar", "real-electric"), ("Real Violins", "real-violins"), ("Real Cellos", "real-cellos"),
    ("Real Solo Violin", "real-violin"), ("Real Pizzicato", "real-pizzicato"), ("Real Harp", "real-harp"), ("Real Trumpet", "real-trumpet"), ("Real French Horn", "real-horn"),
    ("Real Trombone", "real-trombone"), ("Real Flute", "real-flute"), ("Real Saxophone", "real-sax"), ("Real Choir", "real-choir"), ("Real Drum Kit", "real-drums"),
];
/// The twelve sounds of the drum machine (`synth::drum`) as keys of a real kit: General MIDI.
pub const MACHINE: [i32; 12] = [36, 37, 38, 39, 40, 43, 42, 47, 46, 54, 49, 56];
/// An open hat stops when one of the others starts.
pub const HATS: [i32; 3] = [42, 44, 46];

/// So many frames stand before and after each recording: the curve between the samples needs them. After a loop they are its start again.
const EDGE: usize = 8;
/// So much of each recording (s) is in the memory. A note starts at once, and `touch` brings the rest from the disk in this time.
const HEAD: f32 = 0.5;
/// The plain numbers of all instruments may take so much of the disk. The one that nobody used for the longest time goes first.
const ROOM: u64 = 400 << 20;
/// So much stays free on the phone.
const SPARE: u64 = 100 << 20;
/// The last bytes of a complete file. Another number = another kind of file.
const END: &[u8; 8] = b"LBNOTES1";

const TAPS: usize = 8;
const ROWS: usize = 256;
/// The curve through eight samples (sinc with a Kaiser window), for 256 places between two of them.
static CURVE: OnceLock<Vec<[f32; TAPS]>> = OnceLock::new();
fn curve() -> Vec<[f32; TAPS]> {
    let bessel = |x: f64| (1..24).fold((1.0, 1.0), |(sum, t), k| { let t = t * (x / 2.0 / k as f64).powi(2); (sum + t, t) }).0;
    (0..=ROWS).map(|i| {
        let row: [f64; TAPS] = std::array::from_fn(|k| {
            let x = k as f64 - 3.0 - i as f64 / ROWS as f64;
            let w = 1.0 - (x / 4.0).powi(2);
            if w <= 0.0 { return 0.0 }
            let y = std::f64::consts::PI * x * 0.93;
            (if y.abs() < 1e-9 { 1.0 } else { y.sin() / y }) * bessel(6.0 * w.sqrt())
        });
        let sum: f64 = row.iter().sum();
        row.map(|x| (x / sum) as f32)
    }).collect()
}

/// One recording and the keys (MIDI numbers) and forces (1..127) that it is for.
pub struct Zone {
    keys: [i32; 2], vels: [i32; 2], root: f32, pub sides: usize, rate: f32,
    /// Frames up to the end of the sound or of its loop.
    pub len: usize,
    /** Length of the loop, 0 = none. */ pub round: usize,
    /// Time constant (s) after the key goes up. 0 = it always plays to its end, like a drum.
    pub release: f32, pub gain: f32,
    /// Its first number in the file and in the memory.
    at: usize, head: usize, short: usize,
    /// It plays now, so `touch` looks after it.
    pub busy: AtomicBool,
    /// Its place in the pack.
    ogg: (u64, usize), frames: usize, from: usize,
}
impl Zone {
    /// So many frames of the recording go by in one sample of our sound.
    pub fn pace(&self, key: i32) -> f32 { self.rate / crate::bits::FS * if self.release > 0.0 { ((key as f32 - self.root) / 12.0).exp2() } else { 1.0 } }
}
/// All recordings of an instrument, ready to play.
pub struct Notes { pub zones: Vec<Zone>, data: Shorts, heads: Vec<i16> }
impl Notes {
    /// The recording for this key and force (0..1). Outside of the range of the instrument it is the nearest one.
    pub fn zone(&self, key: i32, vel: f32) -> usize {
        let v = ((vel * 127.0).round() as i32).clamp(1, 127);
        let far = |x: i32, [a, b]: [i32; 2]| (a - x).max(x - b).max(0);
        (0..self.zones.len()).min_by_key(|i| { let z = &self.zones[*i]; (far(key, z.keys), far(v, z.vels)) }).unwrap_or(0)
    }
    /// The numbers of a recording, from memory while it needs only frames before `to`. They begin with the three frames that the curve needs before the first one.
    #[inline]
    pub fn numbers(&self, z: &Zone, to: usize) -> &[i16] {
        let from = (EDGE - 3) * z.sides;
        if (to + 2 * EDGE) * z.sides <= z.short { &self.heads[z.head + from..z.head + z.short] } else { &self.data[z.at + from..z.at + (z.len + 2 * EDGE) * z.sides] }
    }
    /// Brings the recordings that sound from the disk, so the audio thread does not wait for them.
    pub fn touch(&self) {
        for z in self.zones.iter().filter(|z| z.busy.swap(false, Relaxed)) {
            std::hint::black_box((z.at..z.at + z.len * z.sides).step_by(2048).fold(0i16, |a, i| a ^ self.data[i]));
        }
    }
}
/// The sound between the samples at the place `x` of `numbers`.
#[inline]
pub fn between(numbers: &[i16], sides: usize, x: f64) -> [f32; 2] {
    let i = x as usize;
    let k = (x - i as f64) as f32 * ROWS as f32;
    let row = k as usize;
    let f = k - row as f32;
    let (Some(rows), Some(w)) = (CURVE.get().and_then(|c| c.get(row..row + 2)), numbers.get(i * sides..(i + TAPS) * sides)) else { return [0.0; 2] };
    let c: [f32; TAPS] = std::array::from_fn(|t| rows[0][t] + (rows[1][t] - rows[0][t]) * f);
    // First all products, then sums of halves: the processor does this for many numbers at once.
    if sides == 1 {
        let Ok(w) = <&[i16; TAPS]>::try_from(w) else { return [0.0; 2] };
        let p: [f32; TAPS] = std::array::from_fn(|t| w[t] as f32 * c[t]);
        let h: [f32; 4] = std::array::from_fn(|t| p[t] + p[t + 4]);
        return [h[0] + h[2] + (h[1] + h[3]); 2]
    }
    let Ok(w) = <&[i16; TAPS * 2]>::try_from(w) else { return [0.0; 2] };
    let p: [f32; TAPS * 2] = std::array::from_fn(|t| w[t] as f32 * c[t / 2]);
    let h: [f32; TAPS] = std::array::from_fn(|t| p[t] + p[t + TAPS]);
    [h[0] + h[2] + (h[4] + h[6]), h[1] + h[3] + (h[5] + h[7])]
}

/// Where a pack is: a file of its own (iPhone), or a part of the app file (Android).
#[derive(Clone)]
pub struct Source { pub path: PathBuf, pub at: u64, pub size: u64 }
type Res<T> = Result<T, &'static str>;
/// The words for these two are in web/device.ts.
const BROKEN: &str = "sound_broken";
const FULL: &str = "sound_full";
fn broken<E>(_: E) -> &'static str { BROKEN }
/// Is it the disk?
fn fault(e: std::io::Error) -> &'static str { if e.kind() == std::io::ErrorKind::StorageFull || e.raw_os_error() == Some(28) { FULL } else { BROKEN } }

/// The first part of a pack: the line that names its maker (empty = nobody asks for it), its recordings, and a number that is another one for another pack.
fn header(from: &Source) -> Res<(File, String, Vec<Zone>, u64)> {
    let file = File::open(&from.path).map_err(broken)?;
    let mut head = [0u8; 12];
    file.read_exact_at(&mut head, from.at).map_err(broken)?;
    let size = u32::from_le_bytes([head[8], head[9], head[10], head[11]]) as u64;
    if &head[..8] != b"LBPACK01" || size > 1 << 20 || size + 12 > from.size { return Err(BROKEN) }
    let mut text = vec![0u8; size as usize];
    file.read_exact_at(&mut text, from.at + 12).map_err(broken)?;
    let text = String::from_utf8(text).map_err(broken)?;
    let sounds = from.size - 12 - size;
    let (mut credit, mut zones, mut at) = (String::new(), vec![], 0);
    for line in text.lines() {
        if let Some(c) = line.strip_prefix("credit ") { credit = c.trim().into() }
        let Some(rest) = line.strip_prefix("zone ") else { continue };
        let n: Vec<f64> = rest.split_whitespace().map_while(|x| x.parse().ok()).filter(|x: &f64| x.is_finite()).collect();
        let &[lo, hi, root, soft, hard, sides, rate, frames, a, b, release, gain, offset, length] = n.as_slice() else { return Err(BROKEN) };
        let round = if a >= 0.0 && b > a { (b - a) as usize } else { 0 };
        let len = if round > 0 { b as usize } else { frames as usize };
        let good = (1.0..=2.0).contains(&sides) && (8000.0..=96_000.0).contains(&rate) && (EDGE as f64..=rate * 60.0).contains(&frames) && len <= frames as usize && (round == 0 || round >= 64) && offset >= 0.0 && length > 0.0 && offset + length <= sounds as f64;
        if !good { return Err(BROKEN) }
        let sides = sides as usize;
        zones.push(Zone { keys: [lo as i32, hi as i32], vels: [soft as i32, hard as i32], root: root as f32, sides, rate: rate as f32, len, round, release: (release.max(0.0) / 1000.0 / 6.908) as f32, gain: 10f32.powf(gain as f32 / 20.0), at, head: 0, short: 0, busy: AtomicBool::new(false),
            ogg: (from.at + 12 + size + offset as u64, length as usize), frames: frames as usize, from: a.max(0.0) as usize });
        at += (len + 2 * EDGE) * sides;
    }
    if zones.is_empty() || zones.len() > 2000 { return Err(BROKEN) }
    let mut sign = DefaultHasher::new();
    (&text, from.size, END).hash(&mut sign);
    Ok((file, credit, zones, sign.finish()))
}
pub fn credit(from: &Source) -> Option<String> { header(from).ok().map(|h| h.1) }

extern "C" { fn lb_ogg_read(bytes: *const u8, n: c_long, rate: c_int, sides: c_int, take: extern "C" fn(*mut c_void, *mut *mut f32, c_int) -> c_int, to: *mut c_void) -> c_int; }
struct Room { out: Vec<i16>, sides: usize, most: usize }
extern "C" fn take(to: *mut c_void, sides: *mut *mut f32, n: c_int) -> c_int {
    // SAFETY: `to` is the `Room` of the call below. `sides` holds as many rows as the file has sides (`lb_ogg_read` compares it), each with `n` numbers.
    let (to, sides) = unsafe { let to = &mut *(to as *mut Room); let s = std::slice::from_raw_parts(sides, to.sides); (to, s) };
    for i in 0..(n as usize).min((to.most - to.out.len()) / to.sides) {
        for s in sides { to.out.push((unsafe { *s.add(i) } * 32_767.0).round().clamp(-32_768.0, 32_767.0) as i16) }
    }
    0
}
/// The numbers of one recording as they stand in the file.
fn decode(file: &File, z: &Zone) -> Res<Vec<i16>> {
    let mut bytes = vec![0u8; z.ogg.1];
    file.read_exact_at(&mut bytes, z.ogg.0).map_err(broken)?;
    let (edge, most) = (EDGE * z.sides, (EDGE + z.frames) * z.sides);
    let mut to = Room { out: Vec::with_capacity(most + edge), sides: z.sides, most };
    to.out.resize(edge, 0);
    let bad = unsafe { lb_ogg_read(bytes.as_ptr(), bytes.len() as c_long, z.rate as c_int, z.sides as c_int, take, &mut to as *mut _ as *mut c_void) };
    if bad != 0 || to.out.len() < most { return Err(BROKEN) }
    let mut out = to.out;
    out.truncate(edge + z.len * z.sides);
    for i in 0..edge { out.push(if z.round > 0 { out[edge + z.from * z.sides + i] } else { 0 }) }
    Ok(out)
}

/// The file with the plain numbers, as it was made before. None = there is no such file, or it is not complete.
fn ready(path: &Path, size: usize) -> Option<File> {
    let file = File::options().read(true).write(true).open(path).ok()?;
    let mut end = [0u8; 8];
    if file.metadata().ok()?.len() != (size * 2 + 8) as u64 { return None }
    file.read_exact_at(&mut end, (size * 2) as u64).ok()?;
    let _ = file.set_modified(SystemTime::now());
    (&end == END).then_some(file)
}
/// The files with plain numbers in this folder, with their pack: the one that nobody used for the longest time is the first.
fn opened(dir: &Path) -> Vec<(SystemTime, u64, PathBuf)> {
    let mut all: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().filter(|f| f.path().extension().is_some_and(|e| e == "pcm")).filter_map(|f| { let m = f.metadata().ok()?; Some((m.modified().ok()?, m.len(), f.path())) }).collect();
    all.sort();
    all
}
fn is_of(path: &Path, id: &str) -> bool { path.file_name().is_some_and(|n| n.to_string_lossy().starts_with(&format!("{id}-"))) }
/// So many of these files go, from the first one on, for `lack` bytes. Files of the open song (`kept`) stay. None = all others together are too little: then nothing goes.
pub fn leaving(all: &[(SystemTime, u64, PathBuf)], kept: &[&str], lack: u64) -> Option<Vec<PathBuf>> {
    let mut sum = 0;
    let gone = all.iter().filter(|f| !kept.iter().any(|id| is_of(&f.2, id))).take_while(|f| { let more = sum < lack; if more { sum += f.1 } more }).map(|f| f.2.clone()).collect();
    (sum >= lack).then_some(gone)
}
/// Makes room for `need` more bytes. A file that an instrument still has open keeps its room until the end of the instrument: `rest` ends those that the song does not have any more.
fn sweep(dir: &Path, need: u64, kept: &[&str], rest: impl Fn()) -> Res<()> {
    let lack = || disk::free(dir).map_or(0, |f| (need + SPARE).saturating_sub(f));
    let all = opened(dir);
    for path in leaving(&all, kept, lack()).ok_or(FULL)? { let _ = fs::remove_file(path); }
    // The limit of all files together is not so strict: the instruments of the song stay.
    let all = opened(dir);
    let over = (all.iter().map(|f| f.1).sum::<u64>() + need).saturating_sub(ROOM);
    for path in leaving(&all, kept, over).unwrap_or_default() { let _ = fs::remove_file(path); }
    for _ in 0..60 { if lack() == 0 { return Ok(()) } rest(); std::thread::sleep(Duration::from_millis(50)) }
    Err(FULL)
}
/// The first of these instruments (name and pack) that have room on the phone together. One that was here before needs none. The files of others may go, but not those that play (`played`): they keep their room until their end.
pub fn fit<'a>(list: &[(&'a str, &Source)], dir: &Path, played: &[&str], most: u64) -> Vec<&'a str> {
    let _ = fs::create_dir_all(dir);
    // A file that is here gets the newest date now, so `sweep` takes the others first.
    let need: Vec<(PathBuf, u64)> = list.iter().map(|(name, from)| {
        let Ok((_, _, zones, sign)) = header(from) else { return (PathBuf::new(), 0) };
        let (size, path) = (room(&zones), plain(dir, REAL.iter().find(|r| r.0 == *name).map_or("", |r| r.1), sign));
        if ready(&path, size).is_some() { (path, 0) } else { (PathBuf::new(), size as u64 * 2 + END.len() as u64) }
    }).collect();
    let others: u64 = opened(dir).iter().filter(|f| !need.iter().any(|n| n.0 == f.2) && !played.iter().any(|id| is_of(&f.2, id))).map(|f| f.1).sum();
    let mut left = disk::free(dir).map_or(ROOM, |f| (f + others).saturating_sub(SPARE)).min(ROOM).min(most);
    list.iter().zip(&need).filter(|(_, n)| { let good = n.1 <= left; if good { left -= n.1 } good }).map(|(l, _)| l.0).collect()
}
/// So many numbers have these recordings.
fn room(zones: &[Zone]) -> usize { zones.last().map_or(0, |z| z.at + (z.len + 2 * EDGE) * z.sides) }
/// The file with the plain numbers of a pack.
fn plain(dir: &Path, id: &str, sign: u64) -> PathBuf { dir.join(format!("{id}-{sign:016x}.pcm")) }
/// Half files that a stopped app left.
pub fn clean(dir: &Path) { for f in fs::read_dir(dir).into_iter().flatten().flatten() { if f.path().extension().is_some_and(|e| e == "half") { let _ = fs::remove_file(f.path()); } } }

/// One instrument. The song, the audio thread and the thread that loads it share it.
pub struct Inst { pub name: &'static str, pub id: &'static str, notes: OnceLock<Notes>, state: Mutex<State>, done: Condvar }
#[derive(Clone, Copy, PartialEq)]
pub enum State { Idle, Loading, Ready, /** Why, and when. */ Failed(&'static str, Instant) }
impl Inst {
    pub fn new(name: &str) -> Option<Self> { REAL.iter().find(|r| r.0 == name).map(|&(name, id)| Self { name, id, notes: OnceLock::new(), state: Mutex::new(State::Idle), done: Condvar::new() }) }
    #[inline]
    pub fn notes(&self) -> Option<&Notes> { self.notes.get() }
    fn lock(&self) -> MutexGuard<'_, State> { self.state.lock().unwrap_or_else(|p| p.into_inner()) }
    pub fn state(&self) -> State { *self.lock() }
    /// Starts to load it, when nobody did. `again`: also after a fault, without a pause. `rest`: see `sweep`.
    pub fn load(self: &Arc<Self>, from: Option<&Source>, cache: &Path, shared: &Arc<Shared>, again: bool, rest: impl Fn() + Send + 'static) {
        {
            let mut s = self.lock();
            match *s { State::Loading | State::Ready => return, State::Failed(_, at) if !again && at.elapsed() < Duration::from_secs(30) => return, _ => {} }
            *s = State::Loading;
        }
        shared.loading.fetch_add(1, Relaxed);
        let (me, from, cache, shared) = (self.clone(), from.cloned(), cache.to_path_buf(), shared.clone());
        let work = { let (me, shared) = (me.clone(), shared.clone()); move || {
            // One after the other: each takes all free processors.
            static TURN: Mutex<()> = Mutex::new(());
            let turn = TURN.lock().unwrap_or_else(|p| p.into_inner());
            let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| from.ok_or(BROKEN).and_then(|f| me.make(&f, &cache, &shared, &rest)))).unwrap_or(Err(BROKEN));
            me.end(made.as_ref().map(|_| ()).map_err(|e| *e), &shared);
            // The person plays already. Only a file that is safe on the disk gets its name.
            if let Ok(Some((file, half, path))) = made { if file.sync_data().is_err() || fs::rename(&half, path).is_err() { let _ = fs::remove_file(half); } }
            drop(turn);
        } };
        if std::thread::Builder::new().name("sounds".into()).spawn(work).is_err() { me.end(Err(BROKEN), &shared) }
    }
    fn end(&self, how: Res<()>, shared: &Shared) {
        *self.lock() = match how { Ok(()) => State::Ready, Err(e) => State::Failed(e, Instant::now()) };
        if let Err(e) = how { shared.full.store(e == FULL, Relaxed); shared.missing.fetch_add(1, Relaxed); }
        shared.loading.fetch_sub(1, Relaxed);
        self.done.notify_all();
    }
    /// Stands still until the notes are there. Never on the audio thread.
    pub fn wait(&self) -> Result<(), String> {
        let mut s = self.lock();
        while *s == State::Loading { s = self.done.wait(s).unwrap_or_else(|p| p.into_inner()) }
        match *s { State::Ready => Ok(()), State::Failed(e, _) => Err(e.into()), _ => Err(BROKEN.into()) }
    }
    /// Gives the new file, its name for now and its name later. None = the file was there.
    fn make(&self, from: &Source, cache: &Path, shared: &Shared, rest: impl Fn()) -> Res<Option<(File, PathBuf, PathBuf)>> {
        CURVE.get_or_init(curve);
        let (pack, _, mut zones, sign) = header(from)?;
        let size = room(&zones);
        // The phone can empty this folder, or take it away.
        fs::create_dir_all(cache).map_err(fault)?;
        let path = plain(cache, self.id, sign);
        if let Some(file) = ready(&path, size) { self.open(&file, zones)?; return Ok(None) }
        for f in fs::read_dir(cache).map_err(fault)?.flatten() { if f.file_name().to_string_lossy().strip_suffix(".pcm").and_then(|n| n.rsplit_once('-')).is_some_and(|n| n.0 == self.id) { let _ = fs::remove_file(f.path()); } }
        let kept = shared.kept.lock().unwrap_or_else(|p| p.into_inner()).clone();
        sweep(cache, size as u64 * 2, &kept, rest)?;
        static COUNT: AtomicU64 = AtomicU64::new(0);
        let half = cache.join(format!("{}-{}.half", self.id, COUNT.fetch_add(1, Relaxed)));
        let made = || -> Res<File> {
            let file = File::options().read(true).write(true).create(true).truncate(true).open(&half).map_err(fault)?;
            // Two processors stay free for the loudspeaker and the screen.
            let hands = std::thread::available_parallelism().map_or(1, |n| n.get().saturating_sub(2)).clamp(1, 6).min(zones.len());
            let (next, bad) = (AtomicUsize::new(0), Mutex::new(None));
            let work = || while let Some(z) = zones.get(next.fetch_add(1, Relaxed)) {
                let done = decode(&pack, z).and_then(|x| {
                    let bytes: Vec<u8> = x.iter().flat_map(|v| v.to_ne_bytes()).collect();
                    file.write_all_at(&bytes, z.at as u64 * 2).map_err(fault)
                });
                if let Err(e) = done { *bad.lock().unwrap_or_else(|p| p.into_inner()) = Some(e); next.store(usize::MAX / 2, Relaxed) }
            };
            std::thread::scope(|s| { for _ in 1..hands { let _ = std::thread::Builder::new().name("notes".into()).spawn_scoped(s, work); } work() });
            if let Some(e) = bad.into_inner().unwrap_or(Some(BROKEN)) { return Err(e) }
            file.write_all_at(END, size as u64 * 2).map_err(fault)?;
            Ok(file)
        };
        let done = made().and_then(|file| { self.open(&file, std::mem::take(&mut zones))?; Ok(file) });
        match done { Ok(file) => Ok(Some((file, half, path))), Err(e) => { let _ = fs::remove_file(half); Err(e) } }
    }
    fn open(&self, file: &File, mut zones: Vec<Zone>) -> Res<()> {
        let data = Shorts::map(file).ok_or(BROKEN)?;
        let mut heads = vec![];
        for z in &mut zones {
            z.head = heads.len();
            z.short = ((HEAD * z.rate) as usize).min(z.len + 2 * EDGE) * z.sides;
            heads.extend_from_slice(&data[z.at..z.at + z.short]);
        }
        self.notes.set(Notes { zones, data, heads }).map_err(broken)
    }
}
