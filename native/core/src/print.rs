//! The finished sound of a track: what its notes, tuner and effects give, written to the disk. Playing it costs almost nothing.
//! It has no fader, no pan and no mute in it, so these work as always. A song uses it for a frozen track, and by itself when the phone is too slow.
//! `print` = one such sound. Its name is made from all that goes into it, so an edit never plays an old one.
use crate::bits::CHUNK;
use crate::disk::{free, Samples};
use crate::song::{Now, Piece, Track};
use crate::synth::Clip;
use crate::{wav, SR};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{atomic::AtomicBool, Arc};
use std::{fs, io};

/// So quiet (-120 dB) is silence. It takes no room on the disk.
const STILL: f32 = 1e-6;
/// A shorter silence stays in the file.
const GAP: usize = SR as usize / 4;
/// The last echo ends here. An echo can come 4 s after the sound before it.
const TAIL: i64 = SR * 30;
/// All prints of all songs together, also those of the open song. With 32 bits a file also takes some of the few addresses.
pub const ROOM: u64 = if cfg!(target_pointer_width = "64") { 512 << 20 } else { 192 << 20 };
/// So much stays free on the disk for takes and for the phone.
pub const LEAVE: u64 = 700 << 20;

/// This line in the list of the spans: the person froze the track, so the print goes later than an automatic one.
const FROZEN: &str = "frozen";

/// One stretch of sound: its place in the song, its place in the file and its length.
type Span = [i64; 3];
pub struct Print { clip: Option<Arc<Clip>>, spans: Vec<Span>, /** It has the mark of `mark`. */ pub frozen: AtomicBool }
impl Print {
    pub fn pieces(&self) -> Vec<Piece> {
        let Some(clip) = &self.clip else { return vec![] };
        self.spans.iter().map(|&[at, from, len]| Piece { clip: clip.clone(), at, len, from, gain: 1.0, was: 1.0, rise: 0, fall: 0, long: None, back: false, flow: None }).collect()
    }
}
fn wave(dir: &Path, key: u64) -> PathBuf { dir.join(format!("{key:016x}.wav")) }
fn spans(dir: &Path, key: u64) -> PathBuf { dir.join(format!("{key:016x}.spans")) }

/// All finished prints. The half ones of the last time go away.
pub fn list(dir: &Path) -> Vec<u64> {
    let mut out = vec![];
    for f in fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        let key = name.split_once('.').and_then(|(k, _)| u64::from_str_radix(k, 16).ok());
        match key { Some(k) if spans(dir, k).exists() => if name.ends_with(".spans") { out.push(k) }, _ => { let _ = fs::remove_file(f.path()); } }
    }
    out
}
pub fn load(dir: &Path, key: u64) -> Option<Print> {
    let path = spans(dir, key);
    let text = fs::read_to_string(&path).ok()?;
    let spans: Vec<Span> = text.lines().filter_map(|l| { let mut n = l.split(' ').filter_map(|n| n.parse().ok()); Some([n.next()?, n.next()?, n.next()?]) }).collect();
    // `sweep` takes the oldest ones first.
    if let Ok(f) = fs::File::options().append(true).open(&path) { let _ = f.set_modified(std::time::SystemTime::now()); }
    let frozen = text.contains(FROZEN).into();
    if spans.is_empty() { return Some(Print { clip: None, spans, frozen }) }
    let (audio, _) = Samples::map(&wave(dir, key))?;
    if (audio.len() as i64) < spans.iter().map(|s| s[1] + s[2]).max()? * 2 { return None }
    Some(Print { clip: Some(Arc::new(Clip { audio, stereo: true })), spans, frozen })
}
pub fn remove(dir: &Path, key: u64) { let _ = fs::remove_file(spans(dir, key)); let _ = fs::remove_file(wave(dir, key)); }
pub fn size(dir: &Path, key: u64) -> u64 { fs::metadata(wave(dir, key)).map_or(0, |m| m.len()) }
pub fn mark(dir: &Path, key: u64) { if let Ok(mut f) = fs::File::options().append(true).open(spans(dir, key)) { let _ = writeln!(f, "{FROZEN}"); } }
/// Prints go away until all together have at most `room` bytes: the automatic ones first, then the frozen ones, each time the oldest. Gives the names that went.
/// `turn` = None: this one stays. The low numbers go first.
pub fn sweep(dir: &Path, room: u64, turn: &dyn Fn(u64) -> Option<u8>) -> Vec<u64> {
    let mut all: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().filter(|f| f.path().extension().is_some_and(|e| e == "spans")).filter_map(|f| {
        let key = u64::from_str_radix(f.path().file_stem()?.to_str()?, 16).ok()?;
        Some((f.metadata().ok()?.modified().ok()?, key, size(dir, key)))
    }).collect();
    let mut sum: u64 = all.iter().map(|a| a.2).sum();
    let mut gone = vec![];
    if sum <= room { return gone }
    all.sort_by_cached_key(|a| (turn(a.1), fs::read_to_string(spans(dir, a.1)).is_ok_and(|t| t.contains(FROZEN)), a.0));
    for (_, key, size) in all { if sum <= room { break } if turn(key).is_some() { remove(dir, key); sum -= size; gone.push(key) } }
    gone
}

/// Makes the print of a track with a new strip. `go` is asked several times for each second of sound: false = stop.
/// The blocks begin at the start of the song, as in an export, so the sound is the same number by number.
/// `room`: it may take so many bytes. The error is `FileTooLarge` when it needs more, and `StorageFull` when the phone is full.
pub fn make(dir: &Path, key: u64, mut t: Track, room: u64, go: &mut dyn FnMut() -> bool) -> io::Result<()> {
    (t.vol, t.pan, t.silent) = (0.707_945_8, 0.5, false);
    t.volume.clear(); t.pans.clear();
    let end = t.pieces.iter().map(|p| p.at + p.len).chain(t.hits.iter().map(|h| h.at + h.len)).max().unwrap_or(0);
    let last = if t.fx.is_empty() { SR } else { SR * 5 };
    fs::create_dir_all(dir)?;
    let half = dir.join(format!("{key:016x}.half"));
    // As in an export: the tuner is late, so it hears the start of the song before.
    t.warm(0, None);
    let mut write = || -> io::Result<Vec<Span>> {
        let mut file = wav::FloatWriter::create(&half, 2)?;
        let (mut spans, mut block, mut silence): (Vec<Span>, Vec<f32>, Vec<f32>) = (vec![], vec![], vec![]);
        let (mut pos, mut written, mut open, mut still) = (0i64, 0i64, false, 0i64);
        while pos < end || still < last && pos < end + TAIL {
            let (mut l, mut r) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
            t.render(Now::file(pos), false, None, 24_000.0, &mut l, &mut r);
            let both = l.iter().zip(&r).flat_map(|(a, b)| [*a, *b]);
            if l.iter().chain(&r).any(|x| x.abs() > STILL) {
                if !open { spans.push([pos, written, 0]); open = true }
                let n = (silence.len() / 2 + CHUNK) as i64;
                block.append(&mut silence); block.extend(both);
                written += n;
                if let Some(s) = spans.last_mut() { s[2] += n }
                still = 0;
            } else {
                still += CHUNK as i64;
                if open { silence.extend(both); if silence.len() / 2 >= GAP { silence.clear(); open = false } }
            }
            pos += CHUNK as i64;
            if pos / CHUNK as i64 % 64 == 0 {
                if !block.is_empty() { file.write(&block)?; block.clear() }
                if written as u64 * 8 + wav::HEADER > room { return Err(io::ErrorKind::FileTooLarge.into()) }
                if pos % (SR * 2) < 64 * CHUNK as i64 && free(dir).is_some_and(|f| f < LEAVE) { return Err(io::ErrorKind::StorageFull.into()) }
                if !go() { return Err(io::ErrorKind::Interrupted.into()) }
            }
        }
        if written as u64 * 8 + wav::HEADER > room { return Err(io::ErrorKind::FileTooLarge.into()) }
        file.write(&block)?;
        file.commit()?;
        Ok(spans)
    };
    let done = write().and_then(|s| {
        fs::rename(&half, wave(dir, key))?;
        // This file comes last: a print with it is complete.
        let text: String = s.iter().map(|[a, b, c]| format!("{a} {b} {c}\n")).collect();
        fs::write(&half, text)?;
        fs::rename(&half, spans(dir, key))
    });
    if done.is_err() { let _ = fs::remove_file(&half); }
    done
}

/// This thread works only when nothing else has work to do.
pub fn step_back() {
    extern "C" {
        #[cfg(target_vendor = "apple")]
        fn pthread_set_qos_class_self_np(class: u32, relative: i32) -> i32;
        #[cfg(not(target_vendor = "apple"))]
        fn setpriority(which: i32, who: u32, nice: i32) -> i32;
    }
    // SAFETY: both change only this thread. 0x11 = utility. Linux and Android: 0, 0 = this thread.
    #[cfg(target_vendor = "apple")]
    unsafe { pthread_set_qos_class_self_np(0x11, 0); }
    #[cfg(not(target_vendor = "apple"))]
    unsafe { setpriority(0, 0, 10); }
}
