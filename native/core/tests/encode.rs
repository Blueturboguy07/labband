//! The files of the export, opened by another program (ffmpeg): the same length and the same sound as the WAV file.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use studio_core::Engine;

struct Desk { engine: Engine, dir: PathBuf }
impl Desk {
    fn new(name: &str) -> Self { let dir = std::env::temp_dir().join(format!("studio-encode-{name}-{}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn raw(&self, v: Value) -> Value { serde_json::from_str(&self.engine.command(&v.to_string())).unwrap() }
    fn say(&self, v: Value) -> Value { let r = self.raw(v); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    /// A song of one sound with `seconds`, played `times` times.
    fn song(&self, channels: usize, seconds: f64, times: usize, wave: impl Fn(f64, usize) -> f32) {
        let path = self.dir.join("in.f32");
        std::fs::write(&path, (0..(seconds * 48_000.0) as usize).flat_map(|i| (0..channels).map(move |c| (i, c))).flat_map(|(i, c)| wave(i as f64 / 48_000.0, c).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        let clip = self.say(json!({"cmd": "clip.import", "path": path, "rate": 48_000, "channels": channels, "name": "x"}))["clip"].clone();
        let audio: Vec<Value> = (0..times).map(|i| json!({"clip": clip, "at": i as f64 * seconds, "dur": seconds, "from": 0.0})).collect();
        self.say(json!({"cmd": "session.set", "song": {"tracks": [{"id": "t", "vol": 0.7, "pan": 0.5, "sound": null, "audio": audio}], "beat": 0.5, "beats": 4, "master": 0.8, "end": seconds * times as f64}}));
    }
    fn export(&self, format: &str) -> PathBuf {
        let r = self.say(json!({"cmd": "export.render", "name": "My song", "format": format, "title": "Canción 日本 | 1", "artist": "Someone & Co"}));
        let path = PathBuf::from(r["path"].as_str().unwrap());
        assert_eq!(path.file_name().unwrap().to_str().unwrap(), format!("My song.{format}"));
        path
    }
}
impl Drop for Desk { fn drop(&mut self) { if std::env::var("KEEP").is_ok() { return println!("{:?}", self.dir) } let _ = std::fs::remove_dir_all(&self.dir); } }

fn ffmpeg() -> bool { let there = Command::new("ffmpeg").arg("-version").output().is_ok(); if !there { println!("no ffmpeg here: not tested") } there }
/// The numbers with 24 bits of the first channels, left and right in turn.
fn decode(path: &Path) -> Vec<i32> {
    let out = Command::new("ffmpeg").args(["-v", "error", "-xerror", "-i"]).arg(path).args(["-f", "s32le", "-c:a", "pcm_s32le", "-"]).output().unwrap();
    assert!(out.status.success() && out.stderr.is_empty(), "{path:?}: {}", String::from_utf8_lossy(&out.stderr));
    out.stdout.chunks_exact(4).map(|b| i32::from_le_bytes(b.try_into().unwrap()) >> 8).collect()
}
fn db(x: impl Iterator<Item = f64>) -> f64 { let (mut n, mut e) = (0.0, 0.0); for x in x { n += 1.0; e += x * x } 10.0 * (e / f64::max(n, 1.0)).max(1e-20).log10() }
fn full(v: i32) -> f64 { v as f64 / 8_388_607.0 }

fn music(t: f64, c: usize) -> f32 {
    let tone = |f: f64, a: f64| (t * f * std::f64::consts::TAU).sin() * a;
    let beat = (t * 2.0).fract();
    let noise = (((t * 48_000.0) as u32 * 2 + c as u32).wrapping_mul(2_654_435_761) >> 16) as f64 / 32_768.0 - 1.0;
    ((tone(110.0, 0.2) + tone(277.2 + c as f64, 0.1) + tone(1318.5, 0.05) + tone(6_000.0, 0.01)) * (0.6 + 0.4 * (t * 3.0).sin()) + (beat * 60.0 * std::f64::consts::TAU).sin() * 0.4 * (-beat * 14.0).exp() + noise * 0.05 * (-(beat - 0.5).abs() * 30.0).exp()) as f32
}

fn check(d: &Desk, name: &str) {
    let wav = decode(&d.export("wav"));
    for format in ["flac", "mp3", "ogg"] {
        let path = d.export(format);
        let got = decode(&path);
        let kbit = std::fs::metadata(&path).unwrap().len() as f64 * 8.0 / (wav.len() as f64 / 96.0);
        let off = db(wav.iter().zip(&got).map(|(a, b)| full(*a) - full(*b)));
        println!("{name}.{format}: {} frames, WAV {}, difference {off:.1} dB, song {:.1} dB, {kbit:.0} kbit/s", got.len() / 2, wav.len() / 2, db(wav.iter().map(|v| full(*v))));
        assert_eq!(got.len(), wav.len(), "{name}.{format}: the same length");
        if format == "flac" { assert!(got == wav, "{name}: FLAC is the WAV") } else { assert!(off < -40.0, "{name}.{format}: {off} dB") }
        let tags = Command::new("ffprobe").args(["-v", "error", "-show_entries", "format_tags:stream_tags", "-of", "json"]).arg(&path).output().unwrap();
        let tags = String::from_utf8_lossy(&tags.stdout).to_string();
        assert!(tags.contains("Canción 日本 | 1") && tags.contains("Someone & Co"), "{tags}");
    }
    assert_eq!(std::fs::read_dir(d.dir.join("files/export")).unwrap().count(), 4, "no half file stays");
}

#[test]
fn every_file_sounds_like_the_wav() {
    if !ffmpeg() { return }
    for (name, channels, seconds, wave) in [("music", 2, 20.0, music as fn(f64, usize) -> f32), ("mono", 1, 5.03, music), ("silence", 2, 2.0, |_, _| 0.0), ("short", 2, 0.1, music),
        ("loud", 2, 3.0, |t, c| if (t * 440.0 + c as f64 * 0.1).fract() < 0.5 { 3.0 } else { -3.0 })] {
        let d = Desk::new(name);
        d.song(channels, seconds, 1, wave);
        if name == "loud" {
            // A song that is too loud: the FLAC is the WAV also at full scale.
            assert!(decode(&d.export("flac")) == decode(&d.export("wav")));
        } else { check(&d, name) }
    }
}

/// One tap more, or an error: the finished file of before stays whole.
#[test]
fn a_file_in_use_does_not_change() {
    let d = Desk::new("again");
    d.song(2, 1.0, 1, music);
    for format in ["wav", "flac", "mp3", "ogg"] {
        let path = d.export(format);
        let first = std::fs::read(&path).unwrap();
        let mut open = std::fs::File::open(&path).unwrap();
        d.song(2, 2.0, 1, music);
        d.export(format);
        let mut read = vec![]; std::io::Read::read_to_end(&mut open, &mut read).unwrap();
        assert!(read == first, "{format}: the reader has the old file");
        d.song(2, 1.0, 1, music);
    }
    assert_eq!(d.raw(json!({"cmd": "export.render", "name": "a", "format": "xyz"}))["ok"], false);
    assert_eq!(std::fs::read_dir(d.dir.join("files/export")).unwrap().count(), 4);
}

/// The memory of this process in KB.
fn memory() -> u64 { String::from_utf8_lossy(&Command::new("ps").args(["-o", "rss=", "-p", &std::process::id().to_string()]).output().unwrap().stdout).trim().parse().unwrap_or(0) }

/// Alone in its process it is exact: cargo test --release --test encode -- --ignored --nocapture
#[test]
#[ignore = "takes a minute"]
fn a_song_of_ten_minutes_needs_little_memory() {
    let d = Desk::new("long");
    d.song(2, 20.0, 30, music);
    let wav = (std::fs::metadata(d.export("wav")).unwrap().len() - 44) / 3; // the song itself is in the memory now
    for format in ["flac", "mp3", "ogg"] {
        let (before, top, done) = (memory(), AtomicU64::new(0), AtomicBool::new(false));
        let start = std::time::Instant::now();
        let path = std::thread::scope(|s| {
            s.spawn(|| while !done.load(Relaxed) { top.fetch_max(memory(), Relaxed); std::thread::sleep(std::time::Duration::from_millis(50)) });
            let path = d.export(format); done.store(true, Relaxed); path
        });
        println!("{format}: {:.1} s, {} MB, memory {} -> {} KB", start.elapsed().as_secs_f64(), std::fs::metadata(&path).unwrap().len() >> 20, before, top.load(Relaxed));
        assert!(top.load(Relaxed) < before + 8_000, "{format} keeps the song in the memory");
        if ffmpeg() { assert_eq!(decode(&path).len() as u64, wav, "{format}") }
    }
}

/// The last step fails: a folder has the name of the file.
#[test]
fn an_export_that_fails_leaves_no_part() {
    let d = Desk::new("fails");
    d.song(2, 0.5, 1, music);
    for format in ["wav", "flac", "mp3", "ogg"] {
        let folder = d.dir.join("files/export");
        std::fs::create_dir_all(folder.join(format!("My song.{format}/x"))).unwrap();
        assert_eq!(d.raw(json!({"cmd": "export.render", "name": "My song", "format": format}))["ok"], false);
        assert!(!folder.join(format!(".part.{format}")).exists(), "{format}");
    }
}
