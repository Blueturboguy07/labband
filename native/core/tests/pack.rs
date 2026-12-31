//! "Export Project": the file of one phone opens on another one, and the song sounds the same there, sample by sample.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::*};
use studio_core::{pack, wav::FloatWriter, Engine};

static TURN: AtomicUsize = AtomicUsize::new(0);
struct Phone { engine: Engine, dir: PathBuf }
impl Phone {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("studio-pack-{}-{}", std::process::id(), TURN.fetch_add(1, Relaxed)));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("import")).unwrap();
        Self { engine: Engine::open(&dir).unwrap(), dir }
    }
    fn cmd(&self, v: Value) -> Result<Value, String> { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); if r["ok"] == true { Ok(r["result"].clone()) } else { Err(r["error"].as_str().unwrap().into()) } }
    fn sound(&self, name: &str, channels: u16, x: impl Iterator<Item = f32>) { let mut w = FloatWriter::create(&self.dir.join(format!("clips/{name}.wav")), channels).unwrap(); w.write(&x.collect::<Vec<_>>()).unwrap(); w.commit().unwrap() }
    fn mix(&self, song: &Value) -> Vec<u8> { self.cmd(json!({"cmd": "session.set", "song": song})).unwrap(); std::fs::read(self.cmd(json!({"cmd": "export.render", "name": "Test"})).unwrap()["path"].as_str().unwrap()).unwrap() }
    fn open(&self, bytes: &[u8]) -> Result<Value, String> { std::fs::write(self.dir.join("import/a.labband"), bytes).unwrap(); self.cmd(json!({"cmd": "project.open", "file": "import/a.labband"})) }
    fn clips(&self) -> Vec<String> { let mut l: Vec<String> = std::fs::read_dir(self.dir.join("clips")).unwrap().flatten().map(|f| f.file_name().to_string_lossy().into_owned()).collect(); l.sort(); l }
}
impl Drop for Phone { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

const TONE: usize = 48_000;
fn wave(k: f32) -> impl Iterator<Item = f32> { (0..TONE).map(move |i| (i as f32 * k).sin() * 0.4) }
/// Four sounds: floats, 16 bits, 24 bits, and stereo.
fn song(names: [&str; 4]) -> Value {
    let tracks: Vec<Value> = names.iter().enumerate().map(|(i, n)| json!({"id": format!("t{i}"), "vol": 0.6, "pan": 0.3 + 0.1 * i as f64, "sound": null, "fx": [{"name": "Studio Reverb", "on": true, "v": [0.5, 0.5, 0.5]}], "audio": [{"clip": n, "at": 0.25 * i as f64, "dur": 0.9, "from": 0.05}]})).collect();
    json!({"tracks": tracks, "beat": 0.5, "beats": 4, "master": 0.7, "end": 2.0})
}
const OLD: [&str; 4] = ["take-19b-1", "file-19b-2-1", "file-19b-3-1", "take-19b-4"];
fn sender() -> (Phone, Vec<u8>) {
    let a = Phone::new();
    a.sound(OLD[0], 1, wave(0.031));
    a.sound(OLD[1], 1, wave(0.047).map(|x| (x * 32_768.0).round() / 32_768.0));
    a.sound(OLD[2], 1, wave(0.011).map(|x| (x * 8_388_608.0).round() / 8_388_608.0));
    a.sound(OLD[3], 2, wave(0.023));
    let file = std::fs::read(a.cmd(json!({"cmd": "project.pack", "name": "Night/Bus", "text": r#"{"tempo":92.10000000000001,"name":"Night"}"#, "clips": [OLD[0], OLD[1], OLD[2], OLD[3], OLD[0], "take-0-0", "../files/library", "lib:Kick"]})).unwrap()["path"].as_str().unwrap()).unwrap();
    (a, file)
}

#[test]
fn a_song_comes_back_as_it_was() {
    let (a, file) = sender();
    assert!(a.dir.join("files/export/Night-Bus.labband").is_file());
    let b = Phone::new();
    let r = b.open(&file).unwrap();
    assert!(r["text"].as_str().unwrap().contains(r#""project":{"tempo":92.10000000000001,"name":"Night"}"#), "{r}");
    let new = OLD.map(|n| r["sounds"][n].as_str().unwrap().to_string());
    assert_eq!(r["sounds"].as_object().unwrap().len(), 4, "a sound that is not there, and names that are none, stay out");
    assert_eq!((b.clips().len(), std::fs::read_dir(b.dir.join("import")).unwrap().count()), (4, 1));
    for (o, n) in OLD.iter().zip(&new) { assert!(std::fs::read(a.dir.join(format!("clips/{o}.wav"))).unwrap() == std::fs::read(b.dir.join(format!("clips/{n}.wav"))).unwrap(), "{o}") }
    let (x, y) = (a.mix(&song(OLD)), b.mix(&song([&new[0], &new[1], &new[2], &new[3]])));
    assert!(x.len() > 500_000 && x[44..].iter().any(|v| *v != 0) && x == y, "another mix");
    // The same file a second time, also on the phone that made it: new sounds, and the old ones stay.
    let before = a.clips();
    assert!(a.open(&file).unwrap()["sounds"][OLD[0]] != OLD[0]);
    let after = a.clips();
    assert!(after.len() == before.len() + 4 && before.iter().all(|n| after.contains(n)));
    // 16 and 24 bits need less room: 4 sounds of 1 s are 672 kB and not 768 kB.
    assert!((620_000..640_000).contains(&file.len()), "{}", file.len());
}

fn swap(file: &[u8], from: &str, to: &str) -> Vec<u8> {
    // The same length, and the check of the first file is made new.
    assert_eq!(from.len(), to.len());
    let mut out = file.to_vec();
    let at = out.windows(from.len()).position(|w| w == from.as_bytes()).unwrap();
    out[at..at + from.len()].copy_from_slice(to.as_bytes());
    let n = u32::from_le_bytes(out[18..22].try_into().unwrap()) as usize;
    let crc = !out[42..42 + n].iter().fold(!0u32, |c, b| (0..8).fold(c ^ *b as u32, |c, _| if c & 1 != 0 { 0xedb8_8320 ^ c >> 1 } else { c >> 1 }));
    out[14..18].copy_from_slice(&crc.to_le_bytes());
    let table = out.windows(4).position(|w| w == b"PK\x01\x02").unwrap();
    out[table + 16..table + 20].copy_from_slice(&crc.to_le_bytes());
    out
}

#[test]
fn a_broken_or_newer_file_changes_nothing() {
    let (_a, file) = sender();
    let b = Phone::new();
    b.sound("take-1-1", 1, wave(0.02));
    let mut hit = file.clone();
    hit[file.len() / 2] ^= 1;
    let cases: Vec<(&str, Vec<u8>, &str)> = vec![
        ("cut", file[..file.len() / 2].to_vec(), "project_damaged"), ("empty", vec![], "project_damaged"), ("text", b"hello".to_vec(), "project_damaged"), ("one bit", hit, "project_damaged"),
        ("newer", swap(&file, "\"format\":1", "\"format\":9"), "project_newer"),
        ("no number", swap(&file, "\"format\":1", "\"formax\":1"), "project_damaged"),
        ("a sound is gone", swap(&file, "[\"file-19b-2-1\"", "[\"file-19b-2-7\""), "project_damaged"),
        ("a path", swap(&file, "[\"file-19b-2-1\"", "[\"../../9b-2-1\""), "project_damaged"),
    ];
    for (what, bytes, want) in cases {
        assert_eq!(b.open(&bytes).unwrap_err(), want, "{what}");
        assert_eq!(b.clips(), ["take-1-1.wav"], "{what}");
        assert_eq!(std::fs::read_dir(b.dir.join("import")).unwrap().count(), 1, "{what}");
    }
    assert!(b.open(&file).is_ok());
    // A table that promises 5 GB of sound.
    let mut huge = file.clone();
    let at = huge.windows(4).rposition(|w| w == b"PK\x01\x02").unwrap();
    huge[at + 24..at + 28].copy_from_slice(&0xffff_fff0u32.to_le_bytes());
    assert_eq!(b.open(&huge).unwrap_err(), "project_damaged");
    assert!(pack::open(Path::new("/nowhere"), &b.dir, &mut || String::new(), &mut |_| {}).is_err());
}
