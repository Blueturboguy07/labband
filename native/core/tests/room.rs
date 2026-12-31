//! The finished sounds of a song have a limit on the disk, and a sound that the phone cannot read is not made again and again.
//! A song with a new tempo needs almost no memory.
use serde_json::{json, Value};
use std::alloc::{GlobalAlloc, Layout, System};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use studio_core::Engine;

/// The memory that the program has now, and the most since `TOP` was set.
struct Count;
static NOW: AtomicUsize = AtomicUsize::new(0);
static TOP: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { TOP.fetch_max(NOW.fetch_add(l.size(), Relaxed) + l.size(), Relaxed); System.alloc(l) }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { NOW.fetch_sub(l.size(), Relaxed); System.dealloc(p, l) }
}
#[global_allocator]
static A: Count = Count;

/// `umask` below is for the whole program, so these tests run one after the other.
static ONE: Mutex<()> = Mutex::new(());

struct Phone { engine: Engine, dir: PathBuf }
impl Phone {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-room-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Self { engine: Engine::open(&dir).unwrap(), dir }
    }
    fn cmd(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} -> {r}"); r["result"].clone() }
    fn tone(&self) -> String {
        let path = self.dir.join("in.f32");
        std::fs::write(&path, (0..48_000 * 6).flat_map(|i| ((i as f32 * 0.03).sin() * 0.2).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        self.cmd(json!({"cmd": "clip.import", "path": path, "rate": 48_000, "channels": 1, "name": "Tone"}))["clip"].as_str().unwrap().into()
    }
    /// The song `name` with tracks of 5 s, each a little different. `frozen`: the tracks that the person froze.
    fn song(&self, name: &str, clip: &str, tracks: usize, frozen: &[usize]) {
        let tracks: Vec<Value> = (0..tracks).map(|i| json!({"id": format!("{name}{i}"), "vol": 0.2, "frozen": frozen.contains(&i), "audio": [{"clip": clip, "at": 0, "dur": 5.0}], "fx": [{"name": "Gain", "v": [-1.0 - i as f64 - name.len() as f64 / 10.0]}, {"name": "Studio Reverb", "v": [35, 50, 50]}]})).collect();
        self.cmd(json!({"cmd": "session.set", "song": {"beat": 0.5, "beats": 4, "master": 0.6, "end": 6.0, "tracks": tracks}}));
    }
    fn state(&self) -> [u64; 3] { let p = self.cmd(json!({"cmd": "print.state"})); ["used", "waiting", "refused"].map(|k| p[k].as_u64().unwrap()) }
    /// Waits until the song waits for nothing. Gives how many finished sounds play and how many got no room.
    fn ready(&self) -> (u64, u64) {
        let limit = Instant::now() + Duration::from_secs(30);
        loop { let [used, waiting, refused] = self.state(); if waiting == 0 { return (used, refused) } assert!(Instant::now() < limit, "it never ends: {used} play, {waiting} wait"); std::thread::sleep(Duration::from_millis(20)) }
    }
    /// All finished sounds on the disk and their bytes.
    fn files(&self) -> BTreeMap<String, u64> { std::fs::read_dir(self.dir.join("prints")).unwrap().flatten().map(|f| (f.file_name().to_string_lossy().to_string(), f.metadata().unwrap().len())).filter(|f| f.0.ends_with(".wav")).collect() }
}
impl Drop for Phone { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

#[test]
fn a_heavy_song_stays_in_its_room() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let p = Phone::new("heavy");
    let clip = p.tone();
    p.song("a", &clip, 1, &[0]);
    assert_eq!(p.ready(), (1, 0));
    let first = p.files();
    let one = *first.values().next().unwrap();
    // Room for three of these sounds. The phone is too slow for the five tracks of the next song.
    let room = one * 7 / 2;
    let fits = || { let all = p.files(); assert!(all.values().sum::<u64>() <= room, "{} files of {one} bytes, the limit is {room}", all.len()); all };
    p.song("bb", &clip, 5, &[]);
    p.cmd(json!({"cmd": "print.state", "now": true, "room": room}));
    assert_eq!(p.ready(), (3, 2));
    let made = fits();
    // The same song again: nothing is made a second time.
    p.song("bb", &clip, 5, &[]);
    assert_eq!((p.ready(), fits()), ((3, 2), made.clone()));
    // The person freezes a track that got no room: an automatic sound goes away for it, and it does not come back.
    p.song("bb", &clip, 5, &[4]);
    assert_eq!(p.ready(), (3, 2));
    let frozen: Vec<String> = fits().into_keys().filter(|k| !made.contains_key(k)).collect();
    assert_eq!(frozen.len(), 1);
    // Another song needs the room. The automatic sounds of the old song go first, then the frozen one.
    p.song("ccc", &clip, 2, &[]);
    p.cmd(json!({"cmd": "print.state", "now": true}));
    assert_eq!(p.ready(), (2, 0));
    assert!(fits().contains_key(&frozen[0]), "a sound that the person froze went before an automatic one");
    p.song("ccc", &clip, 5, &[]);
    assert_eq!(p.ready(), (3, 2));
    assert!(!fits().contains_key(&frozen[0]));
    // More frozen tracks than room: the first ones keep their sounds.
    p.song("ccc", &clip, 5, &[0, 1]);
    assert_eq!(p.ready(), (3, 2));
    let two = fits();
    p.song("ccc", &clip, 5, &[0, 1, 2, 3, 4]);
    assert_eq!(p.ready(), (3, 2));
    assert_eq!(fits().keys().filter(|k| two.contains_key(*k)).count(), 3);
}

#[test]
fn a_sound_that_cannot_be_loaded_is_not_made_again_and_again() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    extern "C" { fn umask(mask: u32) -> u32; }
    let p = Phone::new("lost");
    let clip = p.tone();
    // Nobody may read a new file: as on a phone that has no addresses left for it.
    let old = unsafe { umask(0o777) };
    p.song("a", &clip, 1, &[0]);
    let end = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| p.ready()));
    unsafe { umask(old); }
    assert_eq!(end.unwrap(), (0, 1));
    assert!(p.files().is_empty());
}

#[test]
fn a_new_tempo_needs_little_memory() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let p = Phone::new("tempo");
    let path = p.dir.join("in.f32");
    // 40 s in stereo: 15 MB.
    std::fs::write(&path, (0..48_000 * 80).flat_map(|i| ((i as f32 * 0.03).sin() * 0.2).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
    let clip = p.cmd(json!({"cmd": "clip.import", "path": path, "rate": 48_000, "channels": 2, "name": "Tone"}))["clip"].clone();
    for semis in [0.0, 3.0] {
        let before = NOW.load(Relaxed);
        TOP.store(before, Relaxed);
        for tempo in [121.0, 122.0, 90.0] {
            // Each track has its own speed, so none of them can share a sound.
            let tracks: Vec<Value> = (0..6).map(|i| { let speed = tempo / 120.0 + i as f64 * 0.01; json!({"id": format!("t{i}"), "vol": 0.2, "audio": [{"clip": clip, "at": 0, "dur": 40.0 / speed, "speed": speed, "semis": semis}]}) }).collect();
            p.cmd(json!({"cmd": "session.set", "song": {"beat": 0.5, "beats": 4, "master": 0.6, "end": 40.0, "tracks": tracks}}));
        }
        let most = (TOP.load(Relaxed) - before) >> 20;
        println!("{semis} notes: at most {most} MB");
        assert!(most < 12, "six sounds of 15 MB need {most} MB of memory at a new tempo");
    }
}
