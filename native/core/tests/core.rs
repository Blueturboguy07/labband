//! Tests of the core that need no phone. `Phone` is a fake phone: its mic hears its own
//! output after a fixed delay, plus any voice that the test adds.
use serde_json::{json, Value};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::*};
use std::sync::{Arc, Mutex};
use studio_core::{bits, clip, fx, loops, song, synth, wav, Engine};

struct Watch;
thread_local! { static IN_CALLBACK: Cell<bool> = const { Cell::new(false) }; }
static BAD_ALLOCS: AtomicUsize = AtomicUsize::new(0);
fn note() { if IN_CALLBACK.try_with(Cell::get).unwrap_or(false) { BAD_ALLOCS.fetch_add(1, Relaxed); } }
unsafe impl GlobalAlloc for Watch {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { note(); System.alloc(l) }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { note(); System.dealloc(p, l) }
}
#[global_allocator]
static A: Watch = Watch;

type Voice = Box<dyn Fn(usize) -> f32 + Send>;
struct Phone { engine: Arc<Engine>, dir: PathBuf, run: Arc<AtomicBool>, heard: Arc<Mutex<Vec<f32>>>, thread: Option<std::thread::JoinHandle<()>> }

impl Phone {
    /// `speed`: 1 is real time. Faster runs pace on the 10 s record queue.
    fn new(name: &str, delay: usize, loopback: f32, speed: f64, voice: Voice) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-core-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Self::open(dir, delay, loopback, speed, voice)
    }
    fn open(dir: PathBuf, delay: usize, loopback: f32, speed: f64, voice: Voice) -> Self {
        let engine = Arc::new(Engine::open(&dir).unwrap());
        let (run, heard) = (Arc::new(AtomicBool::new(true)), Arc::new(Mutex::new(Vec::new())));
        let (e, r, h) = (engine.clone(), run.clone(), heard.clone());
        let thread = std::thread::spawn(move || {
            let sizes = [192usize, 96, 257, 480, 64, 1024, 1];
            let mut line = vec![0.0f32; 1 << 16];
            let (mut t, mut turn) = (0usize, 0usize);
            let (mut input, mut out) = (vec![0.0f32; 1024], vec![0.0f32; 2048]);
            let begin = std::time::Instant::now();
            while r.load(Relaxed) {
                let n = sizes[turn % sizes.len()].min(delay.max(1));
                turn += 1;
                let mask = line.len() - 1;
                for i in 0..n { input[i] = line[(t + i).wrapping_sub(delay) & mask] * loopback + voice(t + i); }
                IN_CALLBACK.with(|c| c.set(true));
                e.process(Some(&input[..n]), &mut out[..n * 2]);
                IN_CALLBACK.with(|c| c.set(false));
                for i in 0..n { line[(t + i) & mask] = out[i * 2]; }
                h.lock().unwrap().extend(out[..n * 2].iter().step_by(2));
                t += n;
                let due = t as f64 / 48_000.0 / speed;
                let now = begin.elapsed().as_secs_f64();
                if due > now { std::thread::sleep(std::time::Duration::from_secs_f64(due - now)) }
            }
        });
        Self { engine, dir, run, heard, thread: Some(thread) }
    }
    fn raw(&self, v: Value) -> Value { serde_json::from_str(&self.engine.command(&v.to_string())).unwrap() }
    fn cmd(&self, v: Value) -> Value { let r = self.raw(v.clone()); assert_eq!(r["ok"], true, "{v} -> {r}"); r }
    fn wait(&self, seconds: f64) {
        loop {
            let p: Value = serde_json::from_str(&self.engine.poll()).unwrap();
            assert_eq!(p["fault"], false);
            if p["position"].as_f64().unwrap() >= seconds { return }
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }
    /// Puts a sound file into the project and gives its name.
    fn file(&self, wave: impl Fn(usize) -> f32, frames: usize, rate: u32) -> String {
        let path = self.dir.join("in.f32");
        let bytes: Vec<u8> = (0..frames).flat_map(|i| { let b = wave(i).to_le_bytes(); [b, b] }).flatten().collect();
        std::fs::write(&path, bytes).unwrap();
        self.cmd(json!({"cmd": "clip.import", "path": path, "rate": rate, "channels": 2, "name": "Click"}))["result"]["clip"].as_str().unwrap().into()
    }
    fn song(&self, song: Value) { self.cmd(json!({"cmd": "session.set", "song": song})); }
    fn clip(&self, name: &str) -> Vec<f32> { wav::read_float(&self.dir.join(format!("clips/{name}.wav"))).unwrap().0 }
    fn export(&self) -> Vec<f32> {
        let r = self.cmd(json!({"cmd": "export.render", "name": "Test"}));
        let b = std::fs::read(r["result"]["path"].as_str().unwrap()).unwrap();
        b[44..].chunks_exact(6).map(|f| (i32::from_le_bytes([0, f[0], f[1], f[2]]) >> 8) as f32 / 8_388_607.0).collect()
    }
    fn halt(&mut self) { self.run.store(false, Relaxed); if let Some(t) = self.thread.take() { t.join().unwrap() } }
}

const V0: f64 = 0.70795;
fn track(id: &str, more: Value) -> Value { let mut t = json!({"id": id, "vol": V0, "pan": 0.5, "sound": null}); for (k, v) in more.as_object().unwrap() { t[k] = v.clone() } t }
fn song_of(tracks: Vec<Value>, more: Value) -> Value { let mut s = json!({"tracks": tracks, "beat": 0.5, "beats": 4, "master": V0, "end": 4.0}); for (k, v) in more.as_object().unwrap() { s[k] = v.clone() } s }
fn sine(hz: f32) -> impl Fn(usize) -> f32 { move |i| (i as f32 * hz * std::f32::consts::TAU / 48_000.0).sin() * 0.4 }
fn rms(x: &[f32]) -> f32 { (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt() }
/// Pitch by zero crossings.
fn pitch(x: &[f32]) -> f32 { let n = x.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count(); n as f32 * 48_000.0 / x.len() as f32 }
/// First sample over the level.
fn first(x: &[f32], level: f32) -> usize { x.iter().position(|s| s.abs() > level).unwrap_or(usize::MAX) }
fn silent() -> Voice { Box::new(|_| 0.0) }

#[test]
fn plays_exact_places_and_never_allocates() {
    let mut p = Phone::new("exact", 480, 0.0, 6.0, silent());
    let c = p.file(|i| if i < 200 { 0.5 } else { 0.0 }, 9600, 48_000);
    // The same click at 0.5 s and, cut into two joined parts, at 1.25 s.
    let a = |at: f64, from: f64, dur: f64| json!({"clip": c, "at": at, "dur": dur, "from": from});
    let keys = json!({"k": "keys", "inst": "Studio Grand"});
    p.song(song_of(vec![track("a", json!({"audio": [a(0.5, 0.0, 0.2), a(1.25, 0.0, 0.002), a(1.252, 0.002, 0.1)]})), track("k", json!({"sound": keys, "silent": true, "hits": [[0.0, 1.0, 60, 0.8]], "fx": [{"name": "Studio Reverb", "v": [50, 90, 25]}], "pitch": null}))], json!({"end": 2.0})));
    let out = p.export();
    assert_eq!(first(&out, 0.2), 24_000);
    let second = &out[59_900..60_400];
    assert_eq!(first(second, 0.2), 100);
    let click = &out[60_010..60_190];
    assert!(click.iter().all(|s| (*s - 0.5).abs() < 0.02), "the cut is heard: {:?}", click.iter().cloned().fold(1.0f32, f32::min));
    p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
    for k in 0..20 { p.cmd(json!({"cmd": "live.touch", "track": "k", "note": 50 + k, "vel": 0.8})); p.song(song_of(vec![track("a", json!({"vol": 0.5 + k as f64 / 100.0, "audio": [a(0.5, 0.0, 0.2)]})), track("k", json!({"sound": keys, "hits": [[0.0, 1.0, 60, 0.8]], "fx": [{"name": "Studio Reverb", "v": [k, 90, 25], "auto": [{"i": 1, "min": 0, "max": 100, "points": [[0.0, k as f64 / 40.0], [1.0, 0.9]]}]}], "blends": [[0.0, 1.0], [1.5, 0.3]]}))], json!({"end": 2.0}))); }
    p.wait(1.5);
    p.cmd(json!({"cmd": "transport.stop"}));
    p.halt();
    assert_eq!(BAD_ALLOCS.load(Relaxed), 0, "the audio thread used the allocator");
}

#[test]
fn records_in_time_with_count_in_and_delay() {
    // The mic hears the output 2000 samples later. The phone reports exactly this delay.
    let p = Phone::new("record", 2000, 0.8, 4.0, silent());
    let c = p.file(|i| if i < 100 { 0.6 } else { 0.0 }, 4800, 48_000);
    p.cmd(json!({"cmd": "route.set", "name": "Speaker", "headphones": false, "bluetooth": false, "latencyMs": 2000.0 / 48.0}));
    p.song(song_of(vec![track("beat", json!({"audio": [{"clip": c, "at": 1.5, "dur": 0.1}]})), track("voice", json!({}))], json!({"click": false, "armed": "voice"})));
    p.cmd(json!({"cmd": "record.start", "track": "voice", "at": 1.0, "lead": 0.5}));
    p.wait(2.0);
    let r = p.cmd(json!({"cmd": "record.stop"}));
    let take = p.clip(r["result"]["clip"].as_str().unwrap());
    // The count-in clicks are before the take; the beat at 1.5 s is 0.5 s after its start.
    assert!(first(&take, 0.2).abs_diff(24_000) <= 2, "{}", first(&take, 0.2));
    assert!((r["result"]["seconds"].as_f64().unwrap() - take.len() as f64 / 48_000.0).abs() < 1e-9);
}

/// A Bluetooth headset can be later than 400 ms. The last words are still on their way when the user presses Stop.
#[test]
fn a_long_delay_does_not_cut_the_end_of_a_take() {
    let p = Phone::new("longdelay", 43_200, 0.0, 1.0, silent());
    p.cmd(json!({"cmd": "route.set", "name": "bluetooth", "headphones": true, "bluetooth": true, "latencyMs": 900.0}));
    p.song(song_of(vec![track("voice", json!({}))], json!({"click": false, "armed": "voice"})));
    p.cmd(json!({"cmd": "record.start", "track": "voice", "at": 0.0}));
    p.wait(1.0);
    let r = p.cmd(json!({"cmd": "record.stop"}));
    assert!(r["result"]["seconds"].as_f64().unwrap() > 0.98, "{r}");
}

/// Reports 0ca9f173 and 6675adce: the input comes late in a take. The silence that fills the time is not in the take.
#[test]
fn late_input_makes_no_hole_in_a_take() {
    let dir = std::env::temp_dir().join(format!("studio-core-{}-late", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let engine = Engine::open(&dir).unwrap();
    let ask = |v: Value| -> Value { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} -> {r}"); r };
    let mut out = vec![0.0f32; 192];
    let mut next = 0u32;
    let heard_at = |sample: i64| 7_000_000_000 + (sample - 1) * 1_000_000_000 / 48_000;
    // Each sample of the microphone says which one it is.
    let mut block = |silence: usize| {
        let mic: Vec<f32> = (0..96).map(|i| if i < silence { 0.0 } else { next += 1; next as f32 }).collect();
        engine.shared.padded.fetch_add(silence as u32, Relaxed); // sc_skip_input
        // sc_input_time: sample 1 was heard at 7 s on the clock of the phone. The silence stands before the sound that comes late.
        engine.shared.clock.store(heard_at(next as i64 + 1 - 96), Relaxed);
        engine.process(Some(&mic), &mut out);
    };
    std::thread::scope(|s| {
        // `record.start` waits for a callback.
        let ready = s.spawn(|| { ask(json!({"cmd": "route.set", "name": "Speaker", "latencyMs": 10.0})); ask(json!({"cmd": "record.start", "track": "v", "at": 0.0})) });
        while !ready.is_finished() { block(0); std::thread::sleep(std::time::Duration::from_millis(1)) }
    });
    for k in 0..200 { block(match k { 1 => 40, 100..=104 => 96, 105 => 7, _ => 0 }) }
    let stop = std::thread::scope(|s| {
        let end = s.spawn(|| ask(json!({"cmd": "record.stop"})));
        while !end.is_finished() { block(0); std::thread::sleep(std::time::Duration::from_millis(1)) }
        end.join().unwrap()
    });
    let take = wav::read_float(&dir.join(format!("clips/{}.wav", stop["result"]["clip"].as_str().unwrap()))).unwrap().0;
    assert!(take.len() > 100 * 96, "{}", take.len());
    assert!(take.windows(2).all(|w| w[1] == w[0] + 1.0), "the take has a hole or a cut");
    let first = stop["result"]["firstMs"].as_f64().unwrap() * 1e6 - heard_at(take[0] as i64) as f64;
    assert!(first.abs() < 100.0, "the time of the first sample is wrong by {first} ns");
}

/// A phone that is too slow for the song leaves out parts of the song. The take and the time of the song go on.
#[test]
fn a_slow_phone_makes_no_hole_in_a_take() {
    let dir = std::env::temp_dir().join(format!("studio-core-{}-slow", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let engine = Engine::open(&dir).unwrap();
    let ask = |v: Value| -> Value { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} -> {r}"); r };
    // Notes begin and end in the parts that are left out. This uses no memory either.
    let notes: Vec<Value> = (0..200).map(|i| json!([i as f64 * 0.031, 0.05, 36 + i % 16, 0.8])).collect();
    let sounds = [json!({"k": "keys", "inst": "pluck"}), json!({"k": "keys", "inst": "Glass 808"}), json!({"k": "pads", "kit": "Festival", "key": "E Minor", "pads": (0..16).map(|i| json!({"voice": i, "trig": i % 3})).collect::<Vec<_>>()})];
    ask(json!({"cmd": "session.set", "song": song_of(sounds.iter().enumerate().map(|(i, s)| track(&format!("t{i}"), json!({"sound": s, "hits": notes}))).collect(), json!({"click": true}))}));
    let (mut out, mut next, mut k) = (vec![0.0f32; 192], 0u32, 0);
    let mut block = || {
        let mic: Vec<f32> = (0..96).map(|_| { next += 1; next as f32 }).collect();
        k += 1;
        engine.shared.clock.store(1 + (next as i64 - 96) * 1_000_000_000 / 48_000, Relaxed); // sc_input_time
        // Two of three blocks are not played.
        IN_CALLBACK.with(|c| c.set(true));
        if k % 3 == 0 { engine.process(Some(&mic), &mut out) } else { engine.hear(&mic) }
        IN_CALLBACK.with(|c| c.set(false));
    };
    std::thread::scope(|s| {
        let ready = s.spawn(|| ask(json!({"cmd": "record.start", "track": "v", "at": 1.0, "lead": 0.05})));
        while !ready.is_finished() { block(); std::thread::sleep(std::time::Duration::from_millis(1)) }
    });
    for _ in 0..300 { block() }
    let place = engine.shared.position.load(Relaxed);
    for _ in 0..100 { block() }
    assert_eq!(engine.shared.position.load(Relaxed) - place, 9600);
    let stop = std::thread::scope(|s| {
        let end = s.spawn(|| ask(json!({"cmd": "record.stop"})));
        while !end.is_finished() { block(); std::thread::sleep(std::time::Duration::from_millis(1)) }
        end.join().unwrap()
    });
    let take = wav::read_float(&dir.join(format!("clips/{}.wav", stop["result"]["clip"].as_str().unwrap()))).unwrap().0;
    assert!(take.len() > 370 * 96, "{}", take.len());
    assert!(take.windows(2).all(|w| w[1] == w[0] + 1.0), "the take has a hole or a cut");
    let first = stop["result"]["firstMs"].as_f64().unwrap() * 48.0 + 1.0;
    assert!((first - take[0] as f64).abs() < 0.01, "sample {first}, not {}", take[0]);
    assert_eq!(BAD_ALLOCS.load(Relaxed), 0, "the audio thread used the allocator");
}

/// The microphone comes late in the delay test, and the phone puts in silence. The result is the delay that the sound had before.
#[test]
fn late_input_does_not_change_the_delay_test() {
    for (when, name) in [(0usize, "no late block"), (12_000, "before the second sweep"), (30, "in the first sweep"), (48_000, "in the middle"), (1, "never ready")] {
        let dir = std::env::temp_dir().join(format!("studio-core-{}-delay{when}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let engine = Engine::open(&dir).unwrap();
        // The sound comes back after 104 ms. Each block of silence makes it later from then on.
        let (mut line, mut out, mut done, mut late) = (std::collections::VecDeque::from(vec![0.0f32; 4992]), vec![0.0f32; 384], 0usize, when == 0);
        let answer: Value = std::thread::scope(|s| {
            let ready = s.spawn(|| serde_json::from_str(&engine.command(&json!({"cmd": "latency.calibrate"}).to_string())).unwrap());
            let mut n = 0;
            while !ready.is_finished() {
                let silence = if when == 1 || !late && done >= when { late = true; 192 } else { 0 };
                let mic: Vec<f32> = (0..192).map(|i| if i < silence { 0.0 } else { line.pop_front().unwrap() }).collect();
                engine.shared.padded.fetch_add(silence as u32, Relaxed); // sc_skip_input
                engine.process(Some(&mic), &mut out);
                line.extend(out.iter().step_by(2).map(|x| x * 0.5));
                if done > 0 || out.iter().any(|x| *x != 0.0) { done += 192 }
                n += 1; if n % 40 == 0 || done == 0 { std::thread::sleep(std::time::Duration::from_millis(1)) }
            }
            ready.join().unwrap()
        });
        println!("{name}: {answer}");
        if when == 1 {
            assert_eq!(answer["error"], "not_heard");
            // The song plays after that.
            engine.command(&json!({"cmd": "transport.play", "at": 0.0}).to_string());
            for _ in 0..10 { engine.process(Some(&[0.0; 192]), &mut out) }
            assert_eq!(engine.shared.position.load(Relaxed), 1920);
            let _ = std::fs::remove_dir_all(&dir);
            continue
        }
        assert_eq!(answer["ok"], true, "{name}: {answer}");
        assert!((answer["result"]["medianMs"].as_f64().unwrap() - 104.0).abs() < 0.1, "{name}: {answer}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn open_take_comes_back_after_a_crash() {
    let p = Phone::new("crash", 480, 0.0, 1.0, Box::new(sine(220.0)));
    p.song(song_of(vec![track("v", json!({}))], json!({})));
    p.cmd(json!({"cmd": "record.start", "track": "v", "at": 2.0}));
    p.wait(3.0);
    // The app "dies": a copy of the folder as it is on the disk now.
    let copy = p.dir.with_extension("copy");
    let _ = std::fs::remove_dir_all(&copy);
    std::fs::create_dir_all(copy.join("clips")).unwrap();
    std::fs::copy(p.dir.join("recording.json"), copy.join("recording.json")).unwrap();
    for f in std::fs::read_dir(p.dir.join("clips")).unwrap().flatten() { std::fs::copy(f.path(), copy.join("clips").join(f.file_name())).unwrap(); }
    let again = Engine::open(&copy).unwrap();
    let r: Value = serde_json::from_str(&again.command(r#"{"cmd":"take.recovered"}"#)).unwrap();
    assert_eq!(r["result"]["track"], "v");
    assert!(r["result"]["seconds"].as_f64().unwrap() > 0.5, "{r}");
}

/// The phone ends the take, and the app closes before the page has written the song with this take.
#[test]
fn an_ended_take_comes_back_until_a_song_has_it() {
    let p = Phone::new("gap", 480, 0.0, 1.0, Box::new(sine(220.0)));
    p.song(song_of(vec![track("v", json!({}))], json!({})));
    let write = |text: String| p.cmd(json!({"cmd": "file.write", "name": "session.json", "text": text}));
    // The app "dies": the next start sees the folder as it is on the disk now.
    let next = || -> Value { serde_json::from_str::<Value>(&Engine::open(&p.dir).unwrap().command(r#"{"cmd":"take.recovered"}"#)).unwrap()["result"].clone() };
    p.cmd(json!({"cmd": "record.start", "track": "v", "at": 2.0}));
    p.wait(3.0);
    let take = p.cmd(json!({"cmd": "record.stop"}))["result"].clone();
    write(r#"{"song":{"tracks":[{"id":"v","regions":[]}]}}"#.into());
    let back = json!({"clip": take["clip"], "track": "v", "at": 2.0, "seconds": take["seconds"]});
    assert_eq!(next(), back);
    // That start ended too before its page wrote the song.
    assert_eq!(next(), back);
    write(json!({"song": {"tracks": [{"id": "v", "regions": [{"clip": take["clip"]}]}]}}).to_string());
    assert_eq!(next(), Value::Null, "the song has the take");
    // A take of a sampler pad belongs to no track.
    p.cmd(json!({"cmd": "record.start", "track": "pad", "at": 0.0, "quiet": true}));
    std::thread::sleep(std::time::Duration::from_millis(600));
    assert!(p.cmd(json!({"cmd": "record.stop"}))["result"]["clip"].is_string());
    assert_eq!(next(), Value::Null, "a pad");
}

/// A phone with a large buffer asks for 4096 frames at once, and the screen reads the levels three times in between.
#[test]
fn the_level_stays_between_two_large_blocks() {
    let mut p = Phone::new("level", 480, 0.0, 1.0, silent());
    p.halt();
    let clip = p.file(|i| (i as f32 * 440.0 / 48_000.0 * std::f32::consts::TAU).sin() * 0.5, 48_000, 48_000);
    p.song(song_of(vec![track("a", json!({"audio": [{"clip": clip, "at": 0.0, "dur": 1.0}]}))], json!({})));
    p.engine.command(r#"{"cmd": "transport.play", "at": 0.0}"#);
    let mut seen = vec![];
    for block in 0..16 {
        p.engine.process(Some(&[0.1; 4096]), &mut [0.0; 8192]);
        if block == 2 { std::thread::sleep(std::time::Duration::from_millis(100)) }
        for _ in 0..3 { let l: Value = serde_json::from_str(&p.engine.poll()).unwrap(); seen.push((l["position"].as_f64().unwrap(), l["left"].as_f64().unwrap(), l["input"].as_f64().unwrap())) }
    }
    let sound: Vec<_> = seen.iter().filter(|x| (0.2..0.95).contains(&x.0)).collect();
    assert!(sound.len() > 9 && sound.iter().all(|x| (x.1 - 0.5).abs() < 0.03 && (x.2 - 0.1).abs() < 1e-3), "{seen:?}");
    assert_eq!(seen.last().unwrap().1, 0.0, "the level falls when the sound is over");
}

#[test]
fn cycle_goes_round_and_seek_moves() {
    let p = Phone::new("cycle", 480, 0.0, 6.0, silent());
    p.song(song_of(vec![track("d", json!({"sound": {"k": "drums", "kit": "808"}, "hits": [[1.0, 0.1, 0, 0.9]]}))], json!({"cycle": [1.0, 1.5]})));
    p.cmd(json!({"cmd": "transport.play", "at": 0.8}));
    std::thread::sleep(std::time::Duration::from_millis(500));
    let s: Value = serde_json::from_str(&p.engine.poll()).unwrap();
    assert!(s["rounds"].as_u64().unwrap() >= 3, "{s}");
    let at = s["position"].as_f64().unwrap();
    assert!((1.0..1.5).contains(&at));
    assert_eq!(s["over"], false, "the cycle has no end");
    p.cmd(json!({"cmd": "transport.seek", "at": 3.0}));
    std::thread::sleep(std::time::Duration::from_millis(60));
    let s: Value = serde_json::from_str(&p.engine.poll()).unwrap();
    assert!(s["position"].as_f64().unwrap() >= 3.0 && s["playing"] == true && s["over"] == false);
    p.cmd(json!({"cmd": "transport.seek", "at": 4.0}));
    std::thread::sleep(std::time::Duration::from_millis(60));
    assert_eq!(serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["over"], true, "the song ends at 4 s, and its clock goes on");
    p.cmd(json!({"cmd": "transport.stop"}));
    std::thread::sleep(std::time::Duration::from_millis(60));
    assert_eq!(serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["over"], false, "nothing plays");
    // One kick for each round.
    let heard = p.heard.lock().unwrap();
    assert!(heard.chunks(24_000).filter(|c| rms(c) > 0.03).count() >= 3);
}

#[test]
fn autopitch_moves_a_voice_to_the_key() {
    let p = Phone::new("tune", 480, 0.0, 1.0, silent());
    // 35 cents over A3, with overtones like a voice.
    let hz = 220.0 * (0.35f32 / 12.0).exp2();
    let voice = move |i: usize| { let t = i as f32 / 48_000.0; (1..6).map(|k| (t * hz * k as f32 * std::f32::consts::TAU).sin() / (k * k) as f32).sum::<f32>() * 0.35 };
    let c = p.file(voice, 96_000, 48_000);
    let run = |effect: &str| { p.song(song_of(vec![track("v", json!({"audio": [{"clip": c, "at": 0.5, "dur": 2.0}], "pitch": {"key": 9, "scale": "Minor", "amount": 1.0, "effect": effect, "harmony": 1.0, "algo": "Original"}}))], json!({"end": 2.5}))); p.export() };
    let out = run("Classic");
    let got = pitch(&out[48_000..96_000]);
    assert!((got - 220.0).abs() < 1.5, "{got}");
    // In time: no late start.
    let start = first(&out, 0.05);
    assert!((23_900..25_000).contains(&start), "{start}");
    let low = run("Gorgon");
    assert!((rms(&low[48_000..96_000]) > 0.02) && first(&low, 0.05) < 26_000);
    for name in ["Duet", "Big Harmony", "Chip", "Telephone", "Robot", "Futurescape", "Halo", "Drone"] { let x = run(name); assert!(rms(&x[48_000..90_000]) > 0.01 && x.iter().all(|s| s.is_finite()), "{name}") }
}

/// An even voice on C#, and the scale changes from Chromatic to C Major while it sounds: C# is not free any more, so the note moves at once.
#[test]
fn autopitch_leaves_a_note_that_a_new_scale_forbids() {
    use studio_core::pitch::{mask, Pitch, Tune};
    for sung in [61.0f64, 61.2, 63.0, 60.8] {
        let set = |scale: &str| Tune { key: 0, mask: mask(scale), amount: 1.0, style: 0, harmony: 1.0, algo: 0 };
        let (mut p, mut phase) = (Pitch::new(&set("Chromatic")), 0.0f64);
        let mut sing = |p: &mut Pitch, ms: usize| { for _ in 0..ms * 48 / 64 { let x: [f32; 64] = std::array::from_fn(|_| { phase += 440.0 * ((sung - 69.0) / 12.0).exp2() / 48_000.0; (1..8).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / k as f64).sum::<f64>() as f32 * 0.2 }); p.run(&x, &mut [0.0; 64], &mut [0.0; 64]) } p.reading().1 };
        let was = sing(&mut p, 1000);
        p.set(&set("Major"));
        let (soon, later) = (sing(&mut p, 20), sing(&mut p, 3000));
        println!("sung {sung}: {was}, 20 ms after the change {soon}, after 3 s {later}");
        assert!(was == sung.round() as f32 && mask("Major") >> (soon as u32 % 12) & 1 == 1 && (soon as f64 - sung).abs() <= 1.3 && soon == later, "{sung}: {was} {soon} {later}");
    }
}

/// Report 7de70022: AutoPitch stayed on the old note for a quarter of a second, and vibrato made it jump between two notes.
#[test]
fn autopitch_changes_the_note_at_once_and_only_once() {
    use studio_core::pitch::{mask, Pitch, Tune};
    // The notes that it takes while a voice sings `midi(seconds)`, with the time of each.
    let notes = |scale: &str, midi: &dyn Fn(f64) -> f64| {
        let mut p = Pitch::new(&Tune { key: 0, mask: mask(scale), amount: 1.0, style: 0, harmony: 1.0, algo: 0 });
        let (mut phase, mut t, mut got) = (0.0f64, 0.0f64, vec![]);
        while t < 3.0 {
            let x: [f32; 64] = std::array::from_fn(|_| { t += 1.0 / 48_000.0; phase += 440.0 * ((midi(t) - 69.0) / 12.0).exp2() / 48_000.0; (1..8).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / k as f64).sum::<f64>() as f32 * 0.2 });
            p.run(&x, &mut [0.0; 64], &mut [0.0; 64]);
            let note = p.reading().1;
            if t > 0.5 && got.last().is_none_or(|g: &(f64, f32)| g.1 != note) { got.push((t, note)) }
        }
        got
    };
    for scale in ["Major", "Chromatic"] {
        // E to F in 60 ms, 30 cents too low.
        let step = notes(scale, &|t| 64.0 + 0.7 * ((t - 1.0) / 0.06).clamp(0.0, 1.0));
        println!("{scale}: a semitone {step:?}");
        assert!(step.len() == 2 && step[1].1 == 65.0 && step[1].0 < 1.13, "{step:?}");
        let vibrato = notes(scale, &|t| 64.0 + 0.75 * (t * 5.5 * std::f64::consts::TAU).sin());
        println!("{scale}: vibrato {} changes", vibrato.len() - 1);
        assert!(vibrato.len() <= 3, "{vibrato:?}");
    }
}

/// Report ec0570a5: at a light setting the tuned voice was mixed with the dry one. They took each other away: the sound went and came back.
#[test]
fn a_light_autopitch_is_as_loud_as_the_voice() {
    let p = Phone::new("light", 480, 0.0, 1.0, silent());
    // Three notes, each a bit beside the key, with overtones like a voice.
    let voice = |i: usize| { let t = i as f32 / 48_000.0; let hz = [221.5, 245.5, 198.0][(i / 48_000).min(2)]; (1..6).map(|k| (t * hz * k as f32 * std::f32::consts::TAU).sin() / (k * k) as f32).sum::<f32>() * 0.3 };
    let c = p.file(voice, 144_000, 48_000);
    let run = |pitch: Value| { p.song(song_of(vec![track("v", json!({"audio": [{"clip": c, "at": 0.5, "dur": 3.0}], "pitch": pitch}))], json!({"end": 3.5}))); p.export() };
    let dry = run(Value::Null);
    for algo in ["Original", "Low-Latency", "Formant-Preserving (Beta)"] {
        for amount in [0.03, 0.07, 0.1, 0.15, 0.19, 0.3, 1.0] {
            let out = run(json!({"key": 9, "scale": "Minor", "amount": amount, "effect": "Classic", "harmony": 1.0, "algo": algo}));
            // The softest and the loudest 50 ms inside of the notes, in dB against the dry voice.
            let db: Vec<f32> = (0..3).flat_map(|n| (4..18).map(move |k| 24_000 + n * 48_000 + k * 2400)).map(|at| 20.0 * (rms(&out[at..at + 2400]) / rms(&dry[at..at + 2400])).log10()).collect();
            let (low, high) = db.iter().fold((99.0f32, -99.0f32), |(a, b), x| (a.min(*x), b.max(*x)));
            println!("{algo} {:.0} %: {low:.1} to {high:.1} dB", amount * 100.0);
            assert!(low > -1.0 && high < 1.0, "{algo} {amount}: {low} to {high} dB");
        }
    }
}

/// The note (MIDI number) that comes out in 20 ms before each time (s), while a voice sings `midi(seconds)` in C major or the scale `scale`.
fn sung(style: &str, amount: f32, scale: &str, midi: &dyn Fn(f64) -> f64, at: &[f64]) -> Vec<f64> {
    use studio_core::pitch::{mask, style as named, Pitch, Tune};
    let mut p = Pitch::new(&Tune { key: 0, mask: mask(scale), amount, style: named(style), harmony: 1.0, algo: 0 });
    let (mut phase, mut y) = (0.0f64, vec![]);
    for b in 0..(at.iter().fold(0.0, |a: f64, t| a.max(*t)) * 500.0) as usize + 25 {
        let x: [f32; 96] = std::array::from_fn(|i| { phase += 440.0 * ((midi((b * 96 + i) as f64 / 48_000.0) - 69.0) / 12.0).exp2() / 48_000.0; (1..8).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / k as f64).sum::<f64>() as f32 * 0.2 });
        let mut l = [0.0; 96]; p.run(&x, &mut l, &mut [0.0; 96]); y.extend_from_slice(&l);
    }
    at.iter().map(|t| {
        let end = (t * 48_000.0) as usize + p.delay() as usize; let part = &y[end - 960..end];
        // The shift with the smallest difference is one period.
        let far: Vec<f64> = (100..220).map(|k| (0..700).map(|i| (part[i] - part[i + k]) as f64).map(|d| d * d).sum()).collect();
        let k = (1..far.len() - 1).min_by(|a, b| far[*a].total_cmp(&far[*b])).unwrap();
        let period = 100.0 + k as f64 + 0.5 * (far[k - 1] - far[k + 1]) / (far[k - 1] - 2.0 * far[k] + far[k + 1]);
        69.0 + 12.0 * (48_000.0 / period / 440.0).log2()
    }).collect()
}
/// How far a steady voice is beside the note C or E, in cent, in 20 ms before each time (s). It sings C 40 cents too low, and after 1 s E 40 cents too high.
fn beside(style: &str, amount: f32, at: &[f64]) -> Vec<f64> {
    sung(style, amount, "Major", &|t| if t < 1.0 { 59.6 } else { 64.4 }, at).iter().zip(at).map(|(m, t)| (m - if *t <= 1.0 { 60.0 } else { 64.0 }) * 100.0).collect()
}
/// Report 007b7985: a low Intensity jumped as hard as a high one, and it left the note wrong. In BandLab 11.39.2 the Intensity is only the speed:
/// the way to a note has a time constant of 90 ms x (1 - Intensity), and it always goes all of the way.
#[test]
fn a_low_intensity_of_autopitch_is_slow_and_complete() {
    let steps: Vec<f64> = [0.95, 1.95].into_iter().chain((3..20).map(|k| 1.0 + k as f64 * 0.01)).collect();
    for (amount, least, most) in [(0.09, 70.0, 95.0), (0.24, 58.0, 80.0), (0.48, 38.0, 58.0), (0.74, 16.0, 36.0), (1.0, 0.0, 16.0)] {
        let far = beside("Classic", amount, &steps);
        // The old correction was +40, the new one is -40: the sound starts 80 cents beside E and comes near. The time from 60 to 60 / e cents:
        let when = |cents: f64| { let k = (2..far.len()).find(|k| far[*k] < cents).unwrap_or(far.len() - 1); if k == 2 { steps[2] } else { steps[k] - 0.01 * (cents - far[k]) / (far[k - 1] - far[k]) } };
        let tau = (when(60.0 / std::f64::consts::E) - when(60.0)) * 1000.0;
        println!("{:.0} %: held {:+.1} and {:+.1} cent, time constant {tau:.0} ms, way {:.0?}", amount * 100.0, far[0], far[1], &far[2..]);
        assert!(far[0].abs() < 3.0 && far[1].abs() < 3.0, "{amount}: the note stays {:.0} and {:.0} cent wrong", far[0], far[1]);
        assert!((least..=most).contains(&tau), "{amount}: {tau} ms");
    }
    // BandLab tunes the style Natural like Classic, and so did LabBand from 0.1.25 to 0.1.30. Songs from that time keep it.
    for amount in [0.48, 1.0] { assert_eq!(beside("Natural 2", amount, &steps), beside("Classic", amount, &steps), "Natural at {amount}") }
    assert!(beside("Natural 1", 1.0, &[1.06])[0] > 15.0, "an older song keeps its slow Natural");
    // Songs up to 0.1.24 keep their sound: a part of the correction, 74 % and 56 % of the error stay.
    for (amount, stays) in [(0.24, 29.5), (0.48, 22.4), (1.0, 0.0)] {
        let far = beside("Classic 1", amount, &[0.95, 1.95]);
        println!("an older song, {:.0} %: {:+.1} and {:+.1} cent", amount * 100.0, far[0], far[1]);
        assert!((far[0] + stays).abs() < 1.5 && (far[1] - stays).abs() < 1.5, "{amount}: {far:?}");
    }
}

/// Report c8e5f492: Natural sounded as hard as Classic, and it jumped by a semitone at a small change of the pitch. Now it is soft, a planned difference
/// from BandLab: the Intensity is the part of the way to the note, the vibrato stays, and there is no jump.
#[test]
fn natural_is_soft_and_leaves_the_vibrato() {
    let at: Vec<f64> = (0..400).map(|k| 0.6 + k as f64 * 0.005).collect();
    let (mean, wave) = (|x: &[f64]| x.iter().sum::<f64>() / x.len() as f64, |x: &[f64]| (x.iter().fold(-99.0f64, |a, b| a.max(*b)) - x.iter().fold(999.0f64, |a, b| a.min(*b))) * 50.0);
    // A note 25 cents too low with a vibrato of 40 cents, 11 whole waves.
    let vibrato = |style: &str, amount: f32| { let y = sung(style, amount, "Chromatic", &|t| 63.75 + 0.4 * (t * 5.5 * std::f64::consts::TAU).sin(), &at); ((mean(&y) - 64.0) * 100.0, wave(&y)) };
    // A voice that goes slowly around the middle between two notes, 16 cents to each side: the largest way in 30 ms, in cents.
    let middle = |style: &str, amount: f32| sung(style, amount, "Chromatic", &|t| 63.5 + 0.16 * (t * 0.9 * std::f64::consts::TAU).sin(), &at).windows(7).map(|w| (w[6] - w[0]).abs() * 100.0).fold(0.0, f64::max);
    for (style, amount) in [("Natural 2", 1.0), ("Natural 2", 0.5), ("Natural", 1.0), ("Natural", 0.5)] { println!("{style} {amount}: vibrato {:.0?}, middle {:.0}", vibrato(style, amount), middle(style, amount)) }
    let (full, half) = (vibrato("Natural", 1.0), vibrato("Natural", 0.5));
    assert!(full.0.abs() < 3.0 && (36.0..46.0).contains(&full.1), "all of the way: {full:?}");
    assert!((-17.0..-9.0).contains(&half.0) && (36.0..44.0).contains(&half.1), "half of the way: {half:?}");
    assert!(middle("Natural", 1.0) < 45.0 && middle("Natural", 0.5) < 15.0, "a jump between two notes");
    // Two leaps, C to E and down to B. 50 ms later the voice is on the way to the note and not past it by more than was sung, 0.15 s later it is there.
    let times: Vec<f64> = (5..16).map(|k| k as f64 * 0.01).collect();
    let leap = sung("Natural", 1.0, "Major", &|t| if t < 1.0 { 59.7 } else if t < 1.6 { 64.35 } else { 58.65 }, &times.iter().map(|t| 1.0 + t).chain(times.iter().map(|t| 1.6 + t)).collect::<Vec<_>>());
    println!("leap {leap:.2?}"); let (up, down) = leap.split_at(times.len());
    assert!(up.iter().all(|m| (63.95..64.35).contains(m)) && down.iter().all(|m| (58.65..59.05).contains(m)) && (up[10] - 64.0).abs() < 0.03 && (down[10] - 59.0).abs() < 0.03, "{leap:?}");
}

/// Reports 8af24dd7 and db2cd719: "not accurate with large changes in pitch". After a jump down of more than half an octave the voice croaked for 70 ms.
#[test]
fn autopitch_stays_clean_after_a_large_jump_down() {
    use studio_core::pitch::{mask, Pitch, Tune};
    let hz = |midi: f64| 440.0 * ((midi - 69.0) / 12.0).exp2();
    for (from, to) in [(71.0, 62.0), (72.0, 64.0), (69.0, 57.0), (74.0, 60.0), (62.0, 71.0)] {
        for amount in [0.7, 1.0] {
            let mut p = Pitch::new(&Tune { key: 9, mask: mask("Minor"), amount, style: 0, harmony: 1.0, algo: 0 });
            let (mut phase, mut y) = (0.0f64, vec![]);
            for b in 0..750 {
                // Sung 30 cents too high, one second each, with the vowel "ah".
                let x: [f32; 96] = std::array::from_fn(|i| { let f = hz(0.3 + if b * 96 + i < 48_000 { from } else { to }); phase += f / 48_000.0; (1..30).map(|k| { let far = (k as f64 * f - 800.0) / 400.0; (phase * k as f64 * std::f64::consts::TAU + k as f64 * 0.3).sin() * (0.1 + (-far * far).exp()) }).sum::<f64>() as f32 * 0.1 });
                let mut l = [0.0; 96]; p.run(&x, &mut l, &mut [0.0; 96]); y.extend_from_slice(&l);
            }
            // From 35 to 80 ms after the jump each 10 ms are the same as one period before. 1 = a clean tone.
            let same = |at: usize| (0..12).map(|d| {
                let (a, b) = (&y[at..at + 480], &y[at - (48_000.0 / hz(to + 0.15)) as usize + 6 - d..][..480]);
                a.iter().zip(b).map(|(a, b)| a * b).sum::<f32>() / (a.iter().map(|a| a * a).sum::<f32>() * b.iter().map(|b| b * b).sum::<f32>()).sqrt()
            }).fold(-1.0f32, f32::max);
            let clean = (35..80).step_by(5).map(|ms| same(48_000 + p.delay() as usize + ms * 48)).fold(1.0f32, f32::min);
            println!("{from} to {to} at {:.0} %: {clean:.3}", amount * 100.0);
            assert!(clean > 0.93, "{from} to {to}: {clean}");
        }
    }
}

/// The knob goes through all its places while a voice sounds: from one law to the other and back.
#[test]
fn the_intensity_knob_makes_no_step() {
    use studio_core::pitch::{mask, Pitch, Tune};
    let set = |amount: f32| Tune { key: 0, mask: mask("Major"), amount, style: 0, harmony: 1.0, algo: 0 };
    // The hardest edge in the sound: the largest second difference.
    let edge = |knob: &dyn Fn(usize) -> f32| {
        let (mut p, mut phase, mut y) = (Pitch::new(&set(knob(0))), 0.0f64, vec![]);
        for b in 0..2000 {
            p.set(&set(knob(b)));
            let x: [f32; 96] = std::array::from_fn(|i| { let t = (b * 96 + i) as f64 / 48_000.0; phase += 440.0 * ((59.7 + 0.5 * (t * 5.5 * std::f64::consts::TAU).sin() - 69.0) / 12.0).exp2() / 48_000.0; (1..5).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / (k * k) as f64).sum::<f64>() as f32 * 0.3 });
            let mut l = [0.0; 96]; p.run(&x, &mut l, &mut [0.0; 96]); y.extend_from_slice(&l);
        }
        y[24_000..].windows(3).map(|w| (w[0] - 2.0 * w[1] + w[2]).abs()).fold(0.0f32, f32::max)
    };
    let (still, full) = (edge(&|_| 0.3), edge(&|_| 1.0));
    for (name, every) in [("each 20 ms", 10), ("each 100 ms", 50), ("each 0.5 s", 250)] {
        let turned = edge(&|b| [0.3, 1.0, 0.05, 0.99, 1.0, 0.6][b / every % 6]);
        println!("{name}: {turned:.4}, still {still:.4} and {full:.4}");
        assert!(turned < 1.3 * still.max(full), "{name}: {turned}");
    }
}

/// Report 767e864d: consonants, breath and a hoarse voice came out in mixed-up pieces, thin and like a robot. There is no note to tune, so they stay as they are.
#[test]
fn autopitch_lets_a_sound_without_a_note_through() {
    use studio_core::pitch::{mask, Pitch, Tune};
    for algo in 0..3 {
        let mut p = Pitch::new(&Tune { key: 0, mask: mask("Chromatic"), amount: 1.0, style: 0, harmony: 1.0, algo });
        let mut random = 1u32;
        let mut noise = || { random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223); (random >> 8) as f32 / 8_388_608.0 - 1.0 };
        // 0.5 s of a note, 0.5 s of "sss", 1 s of a hoarse voice.
        let x: Vec<f32> = (0..96_000).map(|i| { let t = i as f32 / 48_000.0; let v = (1..8).map(|k| (t * 151.0 * k as f32 * std::f32::consts::TAU).sin() / k as f32).sum::<f32>() * 0.1; match i / 24_000 { 0 => v, 1 => noise() * 0.1, _ => v + noise() * 0.15 } }).collect();
        let mut y = vec![];
        for c in x.chunks(96) { let (mut l, mut r) = ([0.0; 96], [0.0; 96]); p.run(c, &mut l[..c.len()], &mut r[..c.len()]); y.extend_from_slice(&l[..c.len()]) }
        let late = p.delay() as usize;
        // How much of 50 ms of the sound comes out as the same wave, up to 8 ms early or late.
        let same = |at: usize| { let a = &x[at..at + 2400]; (0..768).map(|d| { let b = &y[at + late + d - 384..][..2400]; a.iter().zip(b).map(|(a, b)| a * b).sum::<f32>() / (a.iter().map(|a| a * a).sum::<f32>() * b.iter().map(|b| b * b).sum::<f32>()).sqrt() }).fold(-1.0f32, f32::max) };
        let (sss, hoarse) = (same(36_000), same(72_000));
        println!("algorithm {algo}: consonant {sss:.3}, hoarse voice {hoarse:.3}");
        assert!(sss > 0.99 && hoarse > 0.99, "{algo}: {sss} {hoarse}");
    }
}

/// The shift in time of the last tuned piece stayed until the next note, also in silence: a deep voice had its consonants up to 14 ms late.
#[test]
fn autopitch_keeps_the_consonants_of_a_deep_voice_in_time() {
    use studio_core::pitch::{mask, Pitch, Tune};
    for algo in 0..3 {
        let mut p = Pitch::new(&Tune { key: 0, mask: mask("Chromatic"), amount: 1.0, style: 0, harmony: 1.0, algo });
        let mut random = 1u32;
        let mut noise = || { random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223); (random >> 8) as f32 / 8_388_608.0 - 1.0 };
        // 24 words of 0.5 s: 0.3 s of a note from 78 to 92 Hz, 0.1 s of silence, and a "t" of 5 ms. Each second word has an "s" right after the note.
        let x: Vec<f32> = (0..24 * 24_000).map(|i| {
            let (word, at) = (i / 24_000, i % 24_000);
            let (t, hz) = (at as f32 / 48_000.0, 78.0 + (word * 7 % 24) as f32 * 0.6);
            match at { 0..=14_399 => (1..12).map(|k| (t * hz * k as f32 * std::f32::consts::TAU).sin() / k as f32).sum::<f32>() * 0.15 * (at.min(14_400 - at) as f32 / 480.0).min(1.0), 19_200..=19_439 => noise() * 0.2, 14_401..=18_239 if word % 2 == 1 => noise() * 0.1, _ => 0.0 }
        }).collect();
        let mut y = vec![];
        for c in x.chunks(96) { let mut l = [0.0; 96]; p.run(c, &mut l, &mut [0.0; 96]); y.extend_from_slice(&l) }
        let late = p.delay() as usize;
        let shifts: Vec<f32> = (0..23).map(|word| {
            let at = word * 24_000 + 19_200;
            let first = (at + late - 860..at + late + 1920).find(|i| y[*i].abs() > 0.02).expect("a consonant");
            (first as f32 - (at + late) as f32) / 48.0
        }).collect();
        println!("algorithm {algo}: {shifts:.1?} ms");
        assert!(shifts.iter().all(|ms| ms.abs() <= 3.0), "{algo}: {shifts:.1?}");
        for word in (1..23).step_by(2) {
            // The shifter is one sample earlier than `delay` says.
            let at = word * 24_000 + 17_000;
            assert!((at..at + 960).all(|i| (y[i + late - 1] - x[i]).abs() < 1e-4), "{algo}: the s of word {word} is not in time");
        }
    }
}

/// A voice cracked at a light setting (vivo 1901, 0.1.14): short wrong notes. A strong high partial has small dips beside the true period, and the detector took the first one.
#[test]
fn autopitch_hears_the_note_under_a_strong_high_partial() {
    use studio_core::pitch::{mask, Pitch, Tune};
    let mut worst = 0.0f32;
    for (hz, partial) in [110.0f32, 160.0, 220.0, 300.0].into_iter().flat_map(|hz| [8.0f32, 10.0, 12.0].map(|p| (hz, p))) {
        let mut p = Pitch::new(&Tune { key: 0, mask: mask("Chromatic"), amount: 0.25, style: 0, harmony: 1.0, algo: 0 });
        let x: Vec<f32> = (0..24_000).map(|i| { let t = i as f32 / 48_000.0 * std::f32::consts::TAU * hz; (t.sin() + (t * partial).sin()) * 0.2 }).collect();
        for c in x.chunks(96) { p.run(c, &mut [0.0; 96], &mut [0.0; 96]) }
        let (sung, _, voiced) = p.reading();
        let off = sung - (69.0 + 12.0 * (hz / 440.0).log2());
        println!("{hz} Hz with partial {partial}: {off:+.2} semitones, {voiced}");
        worst = worst.max(off.abs());
        assert!(voiced);
    }
    assert!(worst < 0.2, "{worst} semitones beside the note");
}

/// Report c8e5f492: "sometimes an extremely weird pitch shift between small pitch changes". Three causes, each up to twice in a second in a room or through a phone.
#[test]
fn autopitch_makes_no_wrong_jump_in_an_unclear_moment() {
    use dsp::autotune::Autotune;
    // Sings `midi(t)` with the partials `parts` and a breath of 25 ms, as loud as `air`, at each time in `breath`. Gives (t, heard, note, correction) for each frame of 256 samples.
    let sing = |midi: &dyn Fn(f64) -> f64, parts: &[(f64, f64)], breath: &[f64], air: f64| {
        let mut a: Box<Autotune> = unsafe { Box::new(std::mem::zeroed()) };
        a.prepare(48_000.0); a.set_mask(0xFFF); a.set_amount(1.0); a.set_retune(1.0); a.set_smooth(0.0);
        let (mut phase, mut random) = (0.0f64, 1u32);
        (0..560).map(|b| {
            let x: [f32; 256] = std::array::from_fn(|i| {
                let t = (b * 256 + i) as f64 / 48_000.0;
                random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = if breath.iter().any(|s| (*s..*s + 0.025).contains(&t)) { (random >> 8) as f64 / 8_388_608.0 - 1.0 } else { 0.0 };
                phase += 440.0 * ((midi(t) - 69.0) / 12.0).exp2() / 48_000.0;
                (parts.iter().map(|(k, level)| (phase * k * std::f64::consts::TAU).sin() * level).sum::<f64>() * 0.2 + noise * air) as f32
            });
            a.feed(&x, &x, 0, 256);
            ((b + 1) as f64 * 256.0 / 48_000.0, a.detected_midi() as f64, a.target_note(), a.current_semitones() as f64)
        }).collect::<Vec<_>>()
    };
    let voice = [(1.0, 1.0), (2.0, 0.5), (3.0, 0.33), (4.0, 0.25)];
    // 1. A small microphone takes the deep tone away, and the second or third partial is much stronger. The ear took it for the note.
    for (hz, partial) in [130.0f64, 196.0, 262.0].into_iter().flat_map(|hz| [(hz, 2.0), (hz, 3.0)]) {
        let note = 69.0 + 12.0 * (hz / 440.0).log2();
        let off = sing(&|_| note, &[(1.0, 0.25), (partial, 1.0)], &[], 0.0)[40..].iter().map(|f| (f.1 - note).abs()).fold(0.0, f64::max);
        println!("{hz} Hz with a strong partial {partial}: {off:.2} semitones beside the note"); assert!(off < 0.1, "{hz} {partial}: {off}");
    }
    // 2. A soft vibrato and a short breath now and then: the correction stays as it is. It fell back to the sung pitch.
    let held = sing(&|t| 60.0 + 0.45 * (t * 4.0 * std::f64::consts::TAU).sin(), &voice, &[0.55, 0.80, 1.05, 1.43, 1.68, 1.93, 2.18], 0.25);
    let step = held[60..].windows(2).map(|w| (w[1].3 - w[0].3).abs()).fold(0.0, f64::max);
    println!("a breath in a vibrato: the correction jumps by {step:.2} semitones"); assert!(step < 0.7 && held[60..].iter().all(|f| f.2 == 60.0), "{step}");
    // 3. The voice goes to another note during a breath. The old note pulled it back by up to 2 semitones, before the new one came.
    for (up, k) in [2.0f64, 5.0, 7.0].into_iter().flat_map(|up| (0..4).map(move |k| (up, k))) {
        let at = 1.0 + k as f64 * 0.0013;
        let leap = sing(&|t| 60.1 + up * ((t - at) / 0.025).clamp(0.0, 1.0), &voice, &[at - 0.005], 0.4);
        let back = leap[60..].iter().map(|f| f.3.abs()).fold(0.0, f64::max);
        println!("{up} semitones up in a breath: at most {back:.2} semitones of correction"); assert!(back < 0.7 && leap.last().unwrap().2 == 60.0 + up as f32, "{up}: {back}");
    }
}

/// The same report: a crack at the start of a word. The marks from before the note were a guess, and the first tuned grain jumped up to
/// half a period away from the sound before it.
#[test]
fn autopitch_starts_a_word_without_a_crack() {
    use studio_core::pitch::{mask, Pitch, Tune};
    for algo in 0..3 {
        let mut p = Pitch::new(&Tune { key: 0, mask: mask("Chromatic"), amount: 0.25, style: 0, harmony: 1.0, algo });
        // 24 words of 0.25 s and 0.25 s of silence, 105 to 161 Hz.
        let hz = |word: usize| 105.0 + (word * 7 % 24) as f32 * 2.43;
        let x: Vec<f32> = (0..24 * 24_000).map(|i| { let (word, at) = (i / 24_000, i % 24_000); let t = at as f32 / 48_000.0; if at < 12_000 { (1..12).map(|k| (t * hz(word) * k as f32 * std::f32::consts::TAU).sin() / k as f32).sum::<f32>() * 0.15 * (at.min(12_000 - at) as f32 / 480.0).min(1.0) } else { 0.0 } }).collect();
        let mut y = vec![];
        for c in x.chunks(96) { let mut l = [0.0; 96]; p.run(c, &mut l, &mut [0.0; 96]); y.extend_from_slice(&l) }
        // The smallest agreement of a period with the next one, in the first 0.12 s of each word. A steady voice has almost 1.
        let agree: Vec<f32> = (0..23).map(|word| {
            let (from, len) = (word * 24_000 + p.delay() as usize + 960, (48_000.0 / hz(word)) as usize);
            (from..from + 4800).step_by(96).map(|at| {
                let a = &y[at..at + len];
                (len - len / 16..len + len / 16).map(|d| { let b = &y[at + d..at + d + len]; a.iter().zip(b).map(|(a, b)| a * b).sum::<f32>() / (a.iter().map(|a| a * a).sum::<f32>() * b.iter().map(|b| b * b).sum::<f32>()).sqrt() }).fold(-1.0f32, f32::max)
            }).fold(1.0f32, f32::min)
        }).collect();
        println!("algorithm {algo}: {agree:.2?}");
        assert!(agree.iter().all(|a| *a > 0.95), "{algo}: {agree:.2?}");
    }
}

/// Low-Latency made every voice under 100 Hz sing 100 Hz.
#[test]
fn low_latency_tunes_a_deep_voice() {
    use studio_core::pitch::{mask, Pitch, Tune};
    let mut p = Pitch::new(&Tune { key: 9, mask: mask("Minor"), amount: 1.0, style: 0, harmony: 1.0, algo: 1 });
    // 89 Hz is 33 cents over F, 87.3 Hz.
    let (mut phase, mut y) = (0.0f64, vec![]);
    for _ in 0..2600 { let x: [f32; 96] = std::array::from_fn(|_| { phase += 89.0 / 48_000.0; (1..8).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / k as f64).sum::<f64>() as f32 * 0.2 }); let mut l = [0.0; 96]; p.run(&x, &mut l, &mut [0.0; 96]); y.extend_from_slice(&l) }
    let got = pitch(&y[48_000..240_000]);
    println!("a deep voice: {got} Hz"); assert!((got - 87.3).abs() < 0.6, "{got}");
}

#[test]
fn every_effect_works_and_stays_in_range() {
    let mut seen = vec![];
    for name in fx::NAMES.iter().copied().chain(["Stereowise"]) {
        for (k, level) in [0.0f32, 0.35, 1.0].into_iter().enumerate() {
            let mut f = fx::make(name).unwrap_or_else(|| panic!("no effect {name}"));
            // Wild but possible values: also zeros and the top of a knob.
            let v: fx::Vals = std::array::from_fn(|i| [0.0, 5.0 + (i % 4) as f32, 100.0][k]);
            f.set(&v);
            let mut out = vec![];
            for b in 0..200 {
                let mut l: [f32; 128] = std::array::from_fn(|i| { let n = b * 128 + i; sine(196.0)(n) * level * 2.0 + if n % 6000 < 40 { 0.4 * level } else { 0.0 } });
                let mut r = l;
                f.run(&mut l, &mut r);
                out.extend(l);
            }
            assert!(out.iter().all(|s| s.is_finite() && (k == 2 || s.abs() < 400.0)), "{name} at {k}");
            if k == 1 { seen.push((name, rms(&out))) }
        }
    }
    assert_eq!(seen.len(), 73);
}

#[test]
fn effects_do_what_they_say() {
    let run = |name: &str, v: &[f32], x: &dyn Fn(usize) -> f32, n: usize| { let mut f = fx::make(name).unwrap(); let mut w = [0.0; fx::VALS]; w[..v.len()].copy_from_slice(v); f.set(&w); let mut out = vec![]; for b in 0..n / 128 { let mut l: [f32; 128] = std::array::from_fn(|i| x(b * 128 + i)); let mut r = l; f.run(&mut l, &mut r); out.extend(l) } out };
    let low = sine(100.0); let high = sine(6000.0);
    let level = |x: Vec<f32>| rms(&x[x.len() / 2..]) / (0.4 / 2f32.sqrt());
    assert!((level(run("Gain", &[6.0], &low, 48_000)) - 2.0).abs() < 0.05);
    assert!(level(run("EQ3-M", &[-20.0, 0.0, 0.0, 1000.0], &low, 48_000)) < 0.2);
    assert!(level(run("EQ3-M", &[0.0, 0.0, -20.0, 1000.0], &high, 48_000)) < 0.4);
    assert!(level(run("Multi Filter", &[500.0, 1.0, 0.0, 0.0], &high, 48_000)) < 0.05);
    assert!(level(run("Noise Gate", &[5.0, 100.0, -5.0], &low, 96_000)) < 0.01);
    assert!((level(run("Noise Gate", &[5.0, 100.0, -40.0], &low, 96_000)) - 1.0).abs() < 0.05);
    let hot = run("Clean Limiter", &[12.0, -10.0, 0.0, 0.0, 0.0, 0.0], &low, 48_000);
    assert!(hot.iter().all(|s| s.abs() < 0.52), "limiter: its ceiling is 4 dB over Threshold");
    // An echo of one click: 0.25 s later, then again, softer.
    let click = |i: usize| if i < 48 { 0.5 } else { 0.0 };
    let e = run("Filter Echo +", &[50.0, 0.25, 50.0, 12_000.0], &click, 48_000);
    assert!(first(&e[6000..], 0.1) + 6000 > 11_900 && first(&e[6000..], 0.1) + 6000 < 12_100);
    let up = run("Pitch Shifter", &[12.0, 100.0, 1.0], &sine(220.0), 96_000);
    assert!((pitch(&up[48_000..]) - 440.0).abs() < 15.0, "{}", pitch(&up[48_000..]));
    let r = run("Studio Reverb", &[100.0, 90.0, 60.0], &click, 96_000);
    assert!(rms(&r[24_000..48_000]) > 0.0002 && rms(&r[80_000..]) < rms(&r[24_000..48_000]), "reverb tail");
}

/// One effect with these settings: what comes out of both sides.
fn through(name: &str, v: &[f32], x: &dyn Fn(usize) -> f32, n: usize) -> [Vec<f32>; 2] {
    let mut f = fx::make(name).unwrap_or_else(|| panic!("no effect {name}"));
    let mut w = [0.0; fx::VALS]; w[..v.len()].copy_from_slice(v); f.set(&w);
    let mut out = [vec![], vec![]];
    for b in 0..n / 128 { let mut l: [f32; 128] = std::array::from_fn(|i| x(b * 128 + i)); let mut r = l; f.run(&mut l, &mut r); out[0].extend(l); out[1].extend(r) }
    out
}
/// Four syllables a second: a deep voice whose tone goes up and down. A real sentence gives 16.3 dB in the test below, this one 15.0 dB.
fn voice(i: usize) -> f32 {
    let (t, tau) = (i as f32 / 48_000.0, std::f32::consts::TAU);
    let turn = 150.0 * t + 4.0 * (1.0 - (0.9 * tau * t).cos());
    let mouth = |hz: f32| [(500.0f32, 1.0f32, 100.0f32), (1500.0, 0.3, 150.0), (2500.0, 0.15, 200.0)].iter().map(|(at, level, wide)| level / (1.0 + ((hz - at) / wide).powi(2))).sum::<f32>() + if hz < 400.0 { 0.5 } else { 0.0 };
    (1..30).map(|k| mouth(150.0 * k as f32) * (turn * k as f32 * tau).sin()).sum::<f32>() * 0.15 * (t * 4.0 * tau).sin().max(0.0)
}
const REVERBS: [&str; 7] = ["Vocal Verb", "Shimmer", "Studio Reverb", "Room", "Space Maker", "Spring Reverb", "Univerb"];

#[test]
fn a_new_reverb_is_as_soft_as_in_bandlab() {
    // Mix 50 takes a quarter of the dry sound away. No echo comes in the first sample.
    let click = through("Studio Reverb", &[50.0, 90.0, 25.0], &|i| if i == 0 { 1.0 } else { 0.0 }, 128)[0][0];
    // The reverb alone = all minus the dry voice.
    let out = &through("Studio Reverb", &[50.0, 90.0, 25.0], &voice, 192_000)[0];
    let dry: Vec<f32> = (0..out.len()).map(|i| voice(i) * click).collect();
    let wet: Vec<f32> = out.iter().zip(&dry).map(|(a, b)| a - b).collect();
    let under = 20.0 * (rms(&dry) / rms(&wet)).log10();
    println!("dry {click}, the reverb is {under:.1} dB under the voice");
    assert!((click - 0.75).abs() < 0.001, "dry {click}");
    assert!((14.0..19.0).contains(&under), "{under} dB");
}

/// Settings of the seven reverbs, and the level of the left and of the right side in version 0.1.8 (commit e8ba25a): in the first half second, and later.
const LOUD: [(&str, &[f32], [f32; 4]); 21] = [
    ("Vocal Verb", &[50.0, 25.0, 40.0, 50.0, 0.0, 1.0, 0.0], [0.08641851, 0.08920692, 0.092046365, 0.09025224]),
    ("Vocal Verb", &[20.0, 58.0, 27.0, 0.0, 0.0, 0.0, 3.0], [0.08856168, 0.08301384, 0.093360536, 0.0938949]),
    ("Vocal Verb", &[85.0, 0.0, 100.0, 80.0, 0.0, 1.0, 2.0], [0.036043443, 0.03479612, 0.04830042, 0.050090414]),
    ("Shimmer", &[40.0, 30.0, 50.0, 50.0], [0.104297355, 0.11005383, 0.12720136, 0.1304783]),
    ("Shimmer", &[100.0, 100.0, 80.0, 0.0], [0.093934685, 0.099840336, 0.14855637, 0.15470797]),
    ("Shimmer", &[15.0, 0.0, 0.0, 100.0], [0.08169371, 0.08159242, 0.08399589, 0.08432852]),
    ("Studio Reverb", &[50.0, 90.0, 25.0], [0.1078408, 0.11438033, 0.11558709, 0.12132163]),
    ("Studio Reverb", &[6.0, 70.0, 60.0], [0.07839448, 0.0781126, 0.07852841, 0.07907537]),
    ("Studio Reverb", &[80.0, 10.0, 100.0], [0.10113432, 0.09699381, 0.16817273, 0.17537464]),
    ("Room", &[0.2], [0.0764914, 0.07953698, 0.077990875, 0.07695115]),
    ("Room", &[0.5], [0.08015708, 0.080304906, 0.081781834, 0.08393315]),
    ("Room", &[1.0], [0.09613271, 0.0938479, 0.09471412, 0.101831004]),
    ("Space Maker", &[10.0, 3.0, 8.0, 7500.0, 0.0], [0.07797813, 0.078423835, 0.07840585, 0.07816701]),
    ("Space Maker", &[30.0, 3.0, 7.0, 4200.0, 8.0], [0.086072624, 0.08571243, 0.089497104, 0.0903317]),
    ("Space Maker", &[70.0, 10.0, 10.0, 5200.0, 7.0], [0.108726814, 0.10080573, 0.1801921, 0.18788391]),
    ("Spring Reverb", &[20.0, 0.0], [0.07962249, 0.079432435, 0.08004384, 0.0804201]),
    ("Spring Reverb", &[62.0, 1.0], [0.09775369, 0.09764296, 0.10479709, 0.11091371]),
    ("Spring Reverb", &[100.0, 0.0], [0.12111463, 0.120354, 0.13297084, 0.13906439]),
    ("Univerb", &[35.0, 7.0], [0.10024207, 0.09747165, 0.108089365, 0.113103196]),
    ("Univerb", &[60.0, 1.0], [0.09552881, 0.10525996, 0.10778537, 0.1123466]),
    ("Univerb", &[90.0, 4.0], [0.09097699, 0.09003742, 0.114070356, 0.121514335]),
];

#[test]
fn an_old_song_keeps_its_loud_reverbs() {
    // All tones and a hard start on both sides.
    let x = |i: usize| voice(i) + if i % 9000 < 30 { 0.3 } else { 0.0 };
    for (name, v, want) in LOUD {
        let [l, r] = through(&format!("{name} 1"), v, &x, 72_064);
        let got = [rms(&l[..24_000]), rms(&r[..24_000]), rms(&l[24_000..]), rms(&r[24_000..])];
        // 0.2 % = 0.02 dB: the octave of Shimmer has a low cut at 30 Hz, or a long tail made the track silent.
        let far = if name == "Shimmer" { 2e-3 } else { 1e-4 };
        assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() < b * far), "{name} {v:?}: {got:?}, in version 0.1.8 {want:?}");
        // A new one is not the same: the voice or the reverb is softer.
        let new = through(name, v, &x, 72_064);
        assert!(rms(&new[0]) < rms(&l) * 0.99, "{name} {v:?}");
        assert_eq!(fx::numbers(name), fx::numbers(&format!("{name} 1")));
    }
    // Two AutoPitch sounds have a reverb of their own. They stay as they are in every song.
    for (style, want) in [("Ocean", [0.07624017, 0.08065698]), ("Halo", [0.09039242, 0.08567016])] {
        let mut p = studio_core::pitch::Pitch::new(&studio_core::pitch::Tune { key: 0, mask: studio_core::pitch::mask("Major"), amount: 1.0, style: studio_core::pitch::style(style), harmony: 1.0, algo: 0 });
        let (mut l, mut r) = (vec![], vec![]);
        for b in 0..750 { let v: [f32; 128] = std::array::from_fn(|i| voice(b * 128 + i)); let (mut a, mut c) = ([0.0; 128], [0.0; 128]); p.run(&v, &mut a, &mut c); l.extend(a); r.extend(c) }
        let got = [rms(&l), rms(&r)];
        // 5 % = 0.4 dB: the voice itself got cleaner on Dec 27 and 28. The voices of a harmony add up by chance: the same song that starts
        // a few ms later moved Halo by up to 9 % in version 0.1.17 too. Another reverb would be 17 dB away.
        println!("{style}: {got:?}, in version 0.1.8 {want:?}");
        assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() < b * 0.05), "{style}: {got:?}, in version 0.1.8 {want:?}");
    }
}

/// Level of a 1 kHz tone in dBFS: into the effect, out of BandLab (recorded Dec 27 2026), out of LabBand 0.1.16.
const PRESSED: [(&str, &[f32], &[(f32, f32, f32)]); 11] = [
    ("DIGI Comp", &[18.0, 222.0, -17.5, 12.1, 6.0], &[(-40.0, -31.6, -40.00), (-16.0, -7.9, -17.53), (0.0, -5.1, -16.03)]),
    ("DIGI Comp", &[18.0, 222.0, -35.2, 12.1, 6.0], &[(-40.0, -21.8, -40.00), (-20.0, -13.3, -33.92)]),
    ("DIGI Comp", &[18.0, 222.0, -17.5, 3.0, 6.0], &[(-40.0, -34.1, -40.00), (-10.0, -7.2, -14.98)]),
    ("DIGI Comp", &[18.0, 222.0, -17.5, 12.1, 0.0], &[(-40.0, -30.4, -40.00), (-10.0, -7.0, -16.86)]),
    ("GTR Squeeze", &[10.0, 5.0], &[(-40.0, -28.0, -27.07), (-10.0, -7.5, -22.19)]),
    ("GTR Squeeze", &[0.0, 5.0], &[(-40.0, -52.1, -40.00), (0.0, -12.1, -7.19)]),
    ("GTR Squeeze", &[10.0, 2.0], &[(-40.0, -35.3, -42.99), (0.0, -14.7, -37.11)]),
    ("BL 1176", &[10.0, 0.0, 1.2, 5.0, 2.0], &[(-40.0, -30.0, -33.50), (-10.0, -6.9, -20.05), (0.0, -5.9, -19.21)]),
    ("BL 1176", &[10.0, 0.0, 1.2, 5.0, 0.0], &[(-20.0, -10.0, -19.55), (-10.0, -7.2, -17.09)]),
    ("BL 1176", &[10.0, 0.0, 1.2, 5.0, 4.0], &[(-20.0, -10.0, -21.13), (-10.0, -6.0, -20.64)]),
    ("BL 1176", &[20.0, 0.0, 1.2, 5.0, 2.0], &[(-40.0, -20.0, -27.02), (-10.0, -5.9, -22.71)]),
];
#[test]
fn three_compressors_have_the_level_of_bandlab_and_old_songs_keep_theirs() {
    for (name, v, levels) in PRESSED {
        for (at, bandlab, before) in levels {
            let x = |i: usize| sine(1000.0)(i) * 2.5 * 10f32.powf(at / 20.0);
            let out = |name: &str| { let [l, _] = through(name, v, &x, 96_000); 20.0 * rms(&l[72_000..]).log10() + 3.01 };
            let (new, old) = (out(name), out(&format!("{name} 1")));
            println!("{name} {v:?} {at} dBFS: {new:.2}, BandLab {bandlab}, before {old:.2}");
            assert!((new - bandlab).abs() < 0.4, "{name} {v:?} at {at} dBFS: {new}, BandLab {bandlab}");
            assert!((old - before).abs() < 0.03, "{name} 1 {v:?} at {at} dBFS: {old}, in version 0.1.16 {before}");
        }
        assert_eq!(fx::numbers(name), fx::numbers(&format!("{name} 1")));
    }
    // A knob that turns slowly makes no jump: the make-up follows it.
    let mut f = fx::make("DIGI Comp").unwrap();
    let (mut last, mut far) = (0.0f32, 0.0f32);
    for k in 0..4000 {
        let mut v = [0.0; fx::VALS]; v[..5].copy_from_slice(&[18.0, 222.0, -60.0 + k as f32 * 0.015, 1.0 + k as f32 / 250.0, k as f32 / 250.0]); f.set(&v);
        let mut l: [f32; 48] = std::array::from_fn(|i| sine(1000.0)(k * 48 + i) * 0.01); let mut r = l; f.run(&mut l, &mut r);
        let now = 20.0 * rms(&l).log10(); if k > 400 { far = far.max((now - last).abs()) } last = now;
    }
    assert!(far < 0.3, "{far} dB in 1 ms");
}

/// The other eight compressors and limiters: BandLab recorded Dec 28 2026, LabBand 0.1.17.
const LIMITED: [(&str, &[f32], &[(f32, f32, f32)]); 21] = [
    ("Clean Limiter", &[0.0, 0.0, 0.0, 0.0, 0.0, 1.0], &[(-40.0, -32.0, -40.00), (-10.0, -2.0, -10.00), (0.0, 1.6, -0.35)]),
    ("Clean Limiter", &[0.0, -24.0, 0.0, 0.0, 0.0, 1.0], &[(-30.0, -22.0, -30.00), (0.0, -20.0, -23.89)]),
    ("Clean Limiter", &[0.0, -12.0, 1.0, 0.0, 0.0, 1.0], &[(-20.0, -12.0, -20.00), (0.0, -9.0, -12.00)]),
    ("Clean Limiter", &[0.0, -12.0, 2.0, 0.0, 0.0, 1.0], &[(-20.0, -12.0, -20.33), (0.0, -8.8, -13.79)]),
    ("FBK Compressor", &[50.0, 400.0, 5.0, 6.0, 0.0], &[(-40.0, -35.5, -35.50), (-20.0, -22.2, -16.32), (0.0, -10.4, -12.15)]),
    ("FBK Compressor", &[50.0, 400.0, 8.0, 6.0, 0.0], &[(-40.0, -41.8, -32.80), (0.0, -19.0, -19.45)]),
    ("FBK Compressor", &[50.0, 400.0, 5.0, 19.9, 0.0], &[(-20.0, -22.8, -16.43), (0.0, -11.2, -14.47)]),
    ("TecLab BA-2A", &[60.0, 70.0, 1.0], &[(-40.0, -35.4, -30.60), (-20.0, -23.0, -15.58), (0.0, -11.4, -9.88)]),
    ("TecLab BA-2A", &[60.0, 0.0, 1.0], &[(-40.0, -40.0, -32.00), (0.0, 0.0, 3.72)]),
    ("TecLab BA-2A", &[60.0, 70.0, 0.0], &[(-30.0, -31.0, -20.79), (0.0, -14.1, -16.24)]),
    ("Vintage Limiter", &[0.0, 10.0, 4.74, -5.0, 0.0, 0.0], &[(-40.0, -40.0, -40.00), (-10.0, -10.0, -10.29), (0.0, -1.0, -7.80)]),
    ("Vintage Limiter", &[17.92, 10.0, 4.74, -5.0, 0.0, 0.0], &[(-30.0, -12.1, -12.21), (0.0, 0.0, -6.64)]),
    ("Vintage Limiter", &[0.0, 10.0, 4.74, -5.0, -8.0, 0.0], &[(-20.0, -20.0, -20.03), (0.0, -8.0, -7.79)]),
    ("Compander", &[-18.0, -40.0, 3.0, 2.0], &[(-30.0, -27.0, -27.00), (-20.0, -17.0, -17.06), (-10.0, -11.3, -12.99)]),
    ("Compander", &[-18.0, -40.0, 3.0, 0.0], &[(-20.0, -18.1, -17.09)]),
    ("Compander", &[-18.0, -40.0, 3.0, 1.0], &[(-30.0, -27.1, -27.00), (-10.0, -12.5, -10.99)]),
    ("Multi-Band Comp", &[0.0, 200.0, 50.0, 50.0, 2.0, 0.0, 0.0, 1000.0, 50.0, 50.0, 2.0, 0.0, 0.0, 5000.0, 50.0, 50.0, 2.0, 0.0, 0.0, 0.0, 50.0, 50.0, 2.0, 0.0, 0.0, 0.0], &[(-40.0, -41.8, -40.37), (-20.0, -21.8, -20.37), (0.0, -1.8, -0.37)]),
    ("Leveller", &[0.0], &[(-40.0, -40.0, -40.00), (0.0, 0.0, -9.99)]),
    ("Leveller", &[1.0], &[(-40.0, -32.0, -30.00), (-20.0, -12.0, -19.98), (0.0, -5.0, -16.66)]),
    ("Punchy", &[0.0], &[(-40.0, -40.0, -40.00), (0.0, 0.0, -7.47)]),
    ("Punchy", &[1.0], &[(-40.0, -28.8, -33.00), (-20.0, -12.5, -17.47), (0.0, -7.3, -12.47)]),
];
#[test]
fn eight_limiters_have_the_level_of_bandlab_and_old_songs_keep_theirs() {
    for (name, v, levels) in LIMITED {
        for (at, bandlab, before) in levels {
            let x = |i: usize| sine(1000.0)(i) * 2.5 * 10f32.powf(at / 20.0);
            let out = |name: &str| { let [l, _] = through(name, v, &x, 96_000); 20.0 * rms(&l[72_000..]).log10() + 3.01 };
            let (new, old) = (out(name), out(&format!("{name} 1")));
            println!("{name} {v:?} {at} dBFS: {new:.2}, BandLab {bandlab}, before {old:.2}");
            // The Compander is slow: in BandLab each level lasted only 0.5 s.
            assert!((new - bandlab).abs() < if name == "Compander" { 1.2 } else { 0.7 }, "{name} {v:?} at {at} dBFS: {new}, BandLab {bandlab}");
            assert!((old - before).abs() < 0.03, "{name} 1 {v:?} at {at} dBFS: {old}, in version 0.1.17 {before}");
        }
        assert_eq!(fx::numbers(name), fx::numbers(&format!("{name} 1")));
    }
    // Knobs that turn slowly make no jump.
    let turns: [(&str, &[f32], &[f32]); 8] = [("Clean Limiter", &[-24.0, 0.0, 0.0, 0.0, 0.0, 1.0], &[24.0, -24.0, 0.0, 0.0, 0.0, 1.0]), ("FBK Compressor", &[1.0, 40.0, 0.0, 1.0, -15.0], &[200.0, 4000.0, 10.0, 20.0, 15.0]), ("TecLab BA-2A", &[40.0, 0.0, 1.0], &[80.0, 100.0, 1.0]),
        ("Vintage Limiter", &[-18.0, 0.0, 0.0, -15.0, -8.0, -8.0], &[18.0, 100.0, 10.0, 0.0, 8.0, 8.0]), ("Compander", &[-30.0, -90.0, 0.0, 2.0], &[40.0, -30.0, 12.0, 2.0]), ("Leveller", &[0.0], &[1.0]), ("Punchy", &[0.0], &[1.0]),
        ("Multi-Band Comp", &[-30.0, 60.0, 1.0, 40.0, 1.0, -12.0], &[0.0, 400.0, 200.0, 2000.0, 20.0, 12.0])];
    for (name, a, b) in turns {
        let mut f = fx::make(name).unwrap();
        let (mut last, mut far) = (0.0f32, 0.0f32);
        for k in 0..4000 {
            let mut v = [0.0; fx::VALS]; for (i, x) in v.iter_mut().enumerate().take(a.len()) { *x = a[i] + (b[i] - a[i]) * k as f32 / 4000.0 } f.set(&v);
            let mut l: [f32; 48] = std::array::from_fn(|i| sine(1000.0)(k * 48 + i) * 0.5); let mut r = l; f.run(&mut l, &mut r);
            let now = 20.0 * rms(&l).log10(); if k > 400 { far = far.max((now - last).abs()) } last = now;
        }
        println!("{name}: {far:.2} dB in 1 ms");
        assert!(far < 0.3, "{name}: {far} dB in 1 ms");
    }
}

#[test]
fn a_reverb_keeps_nothing_of_other_settings_or_kinds() {
    let every: Vec<String> = REVERBS.iter().flat_map(|n| [n.to_string(), format!("{n} 1")]).collect();
    let (a, b): (fx::Vals, fx::Vals) = (std::array::from_fn(|i| [90.0, 3.0, 80.0, 60.0, 8.0, 1.0, 2.0][i % 7]), std::array::from_fn(|i| [40.0, 0.0, 30.0, 90.0, 0.0, 0.0, 1.0][i % 7]));
    let sound = |f: &mut Box<dyn fx::Fx>| { let mut out = vec![]; for b in 0..200 { let mut l: [f32; 128] = std::array::from_fn(|i| voice(b * 128 + i)); let mut r = l; f.run(&mut l, &mut r); out.extend(l); out.extend(r) } out };
    let alone: Vec<Vec<f32>> = every.iter().map(|n| { let mut f = fx::make(n).unwrap(); f.set(&b); sound(&mut f) }).collect();
    for (n, want) in every.iter().zip(&alone) {
        // Each other kind works first, then this one gets two settings.
        for other in &every { let mut f = fx::make(other).unwrap(); f.set(&a); f.run(&mut [0.5; 128], &mut [0.5; 128]) }
        let mut f = fx::make(n).unwrap();
        f.set(&a); f.set(&b);
        assert!(sound(&mut f) == *want, "{n}");
    }
}

/// The stretch tries many places side by side. It must find the same ones as this plain way, one by one: a song keeps its sound to the last bit.
#[test]
fn stretch_gives_the_sound_of_the_plain_way() {
    fn plain(src: &[f32], ch: usize, ratio: f64) -> Vec<f32> {
        let (frames, total) = (src.len() / ch, (src.len() as f64 / ch as f64 / ratio).round() as usize);
        let mut out = vec![0.0f32; (total + 2048) * ch];
        let mono = |i: i64| if i < 0 || i as usize >= frames { 0.0 } else { src[i as usize * ch..][..ch].iter().sum::<f32>() };
        let (mut at, mut last) = (0usize, 0i64);
        while at < total {
            let want = (at as f64 * ratio) as i64;
            let mut best = want;
            if at > 0 {
                let score = |s: i64, step: usize| { let (mut dot, mut e) = (0.0f32, 1e-6f32); for i in (0..1024).step_by(step) { let (a, b) = (mono(last + 1024 + i), mono(s + i)); dot += a * b; e += b * b } dot / e.sqrt() };
                best = want + (((ratio - 1.0) * 1024.0) as i64).clamp(-600, 600);
                let mut top = score(best, 8) * 1.001;
                for s in (want - 600..=want + 600).step_by(6) { let v = score(s, 8); if v > top { top = v * 1.001; best = s } }
                let near = best; top = score(near, 4) * 1.001;
                for s in near - 5..=near + 5 { let v = score(s, 4); if v > top { top = v * 1.001; best = s } }
            }
            for i in 0..2048 {
                let j = best + i as i64;
                if j < 0 || j as usize >= frames { continue }
                let g = if at == 0 && i < 1024 { 1.0 } else { bits::window((i as f32 + 0.5) / 2048.0) };
                for k in 0..ch { out[(at + i) * ch + k] += src[j as usize * ch + k] * g }
            }
            last = best; at += 1024;
        }
        out.truncate(total * ch);
        out
    }
    let mut seed = 7u32;
    // Chords with hits, noise and a silent part, left and right not the same.
    let two: Vec<f32> = (0..48_000 * 3).flat_map(|i| {
        let t = i as f32 / 48_000.0; seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let (hit, noise) = ((-(t % 0.25) * 30.0).exp(), seed as f32 / u32::MAX as f32 - 0.5);
        let x = if (1.2..1.7).contains(&t) { 0.0 } else { 0.2 * (t * 1382.3).sin() + 0.2 * (t * 1741.0 + 1.0).sin() + noise * hit };
        [x, x * 0.7 + 0.1 * (t * 511.0).sin() * hit]
    }).collect();
    let one: Vec<f32> = two.iter().step_by(2).copied().collect();
    for ratio in [0.3, 0.5, 0.97, 120.0 / 121.0, 121.0 / 120.0, 1.5, 4.0] { for (audio, stereo) in [(&two, true), (&one, false)] {
        let made = clip::stretch(&synth::Clip { audio: audio.clone().into(), stereo }, ratio, 0.0);
        assert!(made.audio[..] == plain(audio, if stereo { 2 } else { 1 }, ratio)[..], "ratio {ratio}, stereo {stereo}");
    } }
}

/// A song mixes the pieces of a stretched sound when it plays. A long sound with another pitch is on the disk, without a name.
#[test]
fn a_stretched_sound_that_is_not_written_is_the_same() {
    let dir = std::env::temp_dir().join(format!("studio-moved-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut seed = 7u32;
    // 11 s in stereo are more than 4 MB.
    let two: Vec<f32> = (0..48_000 * 11).flat_map(|i| {
        let t = i as f32 / 48_000.0; seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let x = 0.2 * (t * 1382.3).sin() + (seed as f32 / u32::MAX as f32 - 0.5) * (-(t % 0.25) * 30.0).exp();
        [x, x * 0.7 + 0.1 * (t * 511.0).sin()]
    }).collect();
    for (audio, stereo) in [(two[..192_000].to_vec(), true), (two[..96_000].to_vec(), false), (two, true)] {
        let c = std::sync::Arc::new(synth::Clip { audio: audio.into(), stereo });
        for (speed, semis) in [(1.0, 0.0), (0.3, 0.0), (120.0 / 121.0, 0.0), (4.0, 0.0), (1.0, 0.03), (0.8, 5.0), (1.5, -7.0), (1.0, 24.0), (2.0, -24.0), (2.0, 12.0)] {
            let (full, short) = (clip::stretch(&c, speed, semis), clip::moved(&c, speed, semis, None, &dir));
            assert_eq!(full.frames(), short.frames());
            let bad = (-3..full.frames() as i64 + 3).rev().find(|i| full.at(*i) != short.at(*i));
            assert_eq!(bad, None, "speed {speed}, {semis} notes, stereo {stereo}");
            // The next speed takes the sound with this pitch again.
            let same = short.audio.as_moved().and_then(|m| m.pitched());
            assert_eq!(same.is_some(), semis != 0.0 && speed != 2.0 || semis == -24.0, "speed {speed}, {semis} notes");
            assert!(same.is_none_or(|s| s.audio.on_disk() == (s.audio.len() * 4 > 4 << 20)));
        }
    }
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0, "a file is left");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn stretch_keeps_the_pitch_and_shift_keeps_the_time() {
    let c = synth::Clip { audio: ((0..96_000).map(sine(330.0)).collect::<Vec<f32>>()).into(), stereo: false };
    let fast = clip::stretch(&c, 1.4, 0.0);
    assert!((fast.frames() as f64 - 96_000.0 / 1.4).abs() < 4.0);
    assert!((pitch(&fast.audio[8000..60_000]) - 330.0).abs() < 3.0, "{}", pitch(&fast.audio[8000..60_000]));
    let up = clip::stretch(&c, 1.0, 12.0);
    assert!((up.frames() as i64 - 96_000).abs() < 8);
    assert!((pitch(&up.audio[8000..88_000]) - 660.0).abs() < 6.0, "{}", pitch(&up.audio[8000..88_000]));
    // Drum hits stay where they belong.
    let hits = synth::Clip { audio: ((0..96_000).map(|i| if i % 24_000 < 200 { 0.8 } else { 0.0 }).collect::<Vec<f32>>()).into(), stereo: false };
    let slow = clip::stretch(&hits, 0.5, 0.0);
    assert!(first(&slow.audio[30_000..], 0.3) + 30_000 > 46_500 && first(&slow.audio[30_000..], 0.3) + 30_000 < 49_500);
}

#[test]
fn finds_the_key() {
    // C minor: i - iv - V7 - i as synth chords.
    let chords = [[48, 60, 63, 67], [53, 60, 65, 68], [55, 59, 62, 65], [48, 60, 63, 67]];
    let hits: Vec<synth::Hit> = chords.iter().enumerate().flat_map(|(i, c)| c.map(|n| synth::Hit { at: i as i64 * 48_000, len: 46_000, note: n, vel: 0.8 })).collect();
    let x: Vec<f32> = synth::play(&synth::Sound::Keys(synth::patch("Studio Grand")), &hits, 192_000).chunks(2).map(|f| f[0]).collect();
    assert_eq!(clip::key(&x), Some((0, true)));
    assert_eq!(clip::key(&vec![0.0; 96_000]), None);
}

#[test]
fn every_instrument_drum_and_loop_sounds() {
    for name in ["Glass 808", "Glass Sim", "Radio Code", "Suspended 5th", "Rewind Bass", "Studio Grand", "Grand Piano", "Dark Grand", "Bright Piano", "Acid Bass", "Round Bass", "Grit Bass", "Sub Drop", "Neon Saw", "Soft Square", "Night Lead", "Glide Lead", "Warm Section", "Solo Violin", "Pizzicato", "Cello Bed", "Horn Stack", "Muted Trumpet", "Low Brass", "Sax Lead", "Sine", "Triangle", "Square", "Saw", "guitar", "pluck", "bell"] {
        for note in [33, 60, 84] {
            let x = synth::play(&synth::Sound::Keys(synth::patch(name)), &[synth::Hit { at: 0, len: 24_000, note, vel: 0.8 }], 240_000);
            let peak = x.iter().fold(0.0f32, |a, s| a.max(s.abs()));
            assert!((0.03..0.9).contains(&peak), "{name} {note}: {peak}");
            assert!(rms(&x[440_000..]) < 0.02, "{name} {note} does not end");
            // Right note: the first partial is there.
            if note == 60 && !matches!(name, "Suspended 5th" | "Radio Code" | "bell" | "Glass Sim") {
                let power = |hz: f32| { let (mut a, mut b) = (0.0f32, 0.0f32); for i in 2000..12_000 { let w = i as f32 * hz * std::f32::consts::TAU / 48_000.0; a += x[i * 2] * w.sin(); b += x[i * 2] * w.cos() } (a * a + b * b).sqrt() / 10_000.0 };
                let (at, up, down) = (power(261.63), power(261.63 * 1.03), power(261.63 / 1.03));
                assert!(at > 0.0008 && at > up * 1.5 && at > down * 1.5, "{name} is out of tune: {down} {at} {up}");
            }
        }
    }
    for kit in ["606", "8 Bit Arcade", "808", "909", "Abstract Hip Hop", "Afro Latin Percussion", "Memphis Hip Hop", "Ballad", "Bedroom", "Blues", "Boom Bap", "Brush Jazz", "Chicago House", "Garage", "My own"] { for i in 0..synth::DRUMS { let c = synth::drum(kit, i); let p = c.audio.iter().fold(0.0f32, |a, s| a.max(s.abs())); assert!(p > 0.3 && p <= 1.0, "{kit} {i}") } }
    let key = loops::Key { root: 8, minor: true };
    for (n, bars) in [("DreamPop_Kick_OneShot_01", 0), ("Tenor_Sax_Rising_High_Ab", 0), ("AT_DRMV1_808_06", 0), ("Rave_Percussive_155_G", 2), ("Coast_Muted_F#min_Guitar", 4), ("LNR_K2L_Pluck_Koto_4bars", 4), ("DeepcoreLoop_Bass_04_4bars", 4), ("Break_Full_174", 2), ("Daybreak", 8), ("Extra_Pad_84_G#m", 4), ("Extra_Vox_84_G#m", 4)] {
        let c = loops::library(n, bars, 91.0, key, "");
        if bars > 0 { assert_eq!(c.frames(), (bars as f64 * 240.0 / 91.0 * 48_000.0).round() as usize) }
        assert!(rms(&c.audio) > 0.005 && c.audio.iter().all(|s| s.abs() <= 1.0), "{n}");
    }
    assert_eq!(loops::pack("Afrostep Pocket", 110.0, key, "Afro").len(), 24);
    for i in 0..16 { assert!(rms(&loops::pad("Vinyl Soul", i, key).audio) > 0.004, "pad {i}") }
}

/// "Daybreak" holds "break" and "Rooftops" holds "top": only drums played. `beat` has all parts, and an old song keeps its drums.
#[test]
fn a_beat_has_more_than_drums() {
    // Between the hits of a drum it is silent. Chords and a bass fill these moments.
    let quiet = |c: &synth::Clip| { let mut r: Vec<f32> = c.audio.chunks(4096).map(rms).collect(); r.sort_by(f32::total_cmp); r[r.len() / 10] / rms(&c.audio) };
    let key = loops::Key { root: 9, minor: true };
    let new = |n: &str, t: f64, g: &str| loops::beat(n, 8, t, key, g);
    for (n, t, g) in [("Daybreak", 91.0, "Hip Hop"), ("Rooftops", 85.0, "R&B & Soul")] {
        let (old, new) = (loops::library(n, 8, t, key, g), new(n, t, g));
        assert!(quiet(&old) < 0.12 && quiet(&new) > 0.2, "{n}: {} {}", quiet(&old), quiet(&new));
        assert_eq!(old.frames(), new.frames());
    }
    // The other beats are the same in both ways.
    for (n, t, g) in [("Lantern", 86.0, "Hip Hop"), ("Rooks", 135.0, "Trap"), ("Sunday Market", 112.0, "Afro")] { assert!(loops::library(n, 8, t, key, g).audio[..] == new(n, t, g).audio[..], "{n}") }
}

#[test]
fn every_knob_of_an_instrument_works() {
    let start = [("Glass 808", [0.35, 0.0, 0.57, 0.43]), ("Radio Code", [1.0, 0.83, 0.0, 0.0]), ("Suspended 5th", [0.8, 0.17, 1.0, 0.67]), ("Rewind Bass", [0.31, 0.0, 0.31, 0.0])];
    // Two notes that touch, then silence: glide and release can be heard.
    let sound = |name: &str, v: [f32; 4]| synth::play(&synth::Sound::Keys(synth::dialed(name, &v)), &[synth::Hit { at: 0, len: 24_000, note: 36, vel: 0.8 }, synth::Hit { at: 23_000, len: 24_000, note: 48, vel: 0.8 }], 96_000);
    for (name, v) in start {
        for i in 0..4 {
            let at = |x: f32| { let mut w = v; w[i] = x; sound(name, w) };
            let (a, b) = (at(0.0), at(1.0));
            for x in [&a, &b, &at(0.5)] { let peak = x.iter().fold(0.0f32, |a, s| a.max(s.abs())); assert!((0.03..0.98).contains(&peak), "{name} {i}: {peak}") }
            let change = rms(&a.iter().zip(&b).map(|(a, b)| a - b).collect::<Vec<_>>()) / rms(&a);
            assert!(change > 0.05, "knob {i} of {name} does nothing: {change}");
        }
    }
}

#[test]
fn keys_are_read_from_names() {
    let k = |s: &str| loops::Key::read(s).map(|k| (k.root, k.minor));
    assert_eq!(k("Coast_Muted_F#min_Guitar"), Some((6, true)));
    assert_eq!(k("Tenor_Sax_Rising_High_Ab"), Some((8, false)));
    assert_eq!(k("G♯ Minor"), Some((8, true)));
    assert_eq!(k("F Major"), Some((5, false)));
    assert_eq!(k("Tape_Chord_Am_90"), Some((9, true)));
    assert_eq!(k("Sick Synth FX 03"), None);
}

#[test]
fn sampler_and_looper_play_live() {
    let p = Phone::new("live", 480, 0.0, 4.0, silent());
    let pads: Vec<Value> = (0..16).map(|i| if i == 5 { Value::Null } else { json!({"voice": i, "trig": 1}) }).collect();
    p.song(song_of(vec![track("s", json!({"sound": {"k": "pads", "kit": "Festival", "key": "E Minor", "pads": pads}})), track("l", json!({"sound": {"k": "loops", "pack": "Night Bus Garage", "tempo": 132, "key": "D Minor", "genre": "House"}}))], json!({})));
    let level = |p: &Phone| { std::thread::sleep(std::time::Duration::from_millis(100)); let h = p.heard.lock().unwrap(); rms(&h[h.len().saturating_sub(9600)..]) };
    assert!(level(&p) < 1e-6);
    p.cmd(json!({"cmd": "live.touch", "track": "l", "note": 36, "vel": 0.8}));
    let on = level(&p);
    assert!(on > 0.01, "{on}");
    p.cmd(json!({"cmd": "live.fx", "track": "l", "name": "Gater", "x": 1.0, "y": 0.6}));
    let cut = level(&p);
    assert!(cut < on, "{cut} {on}");
    p.cmd(json!({"cmd": "live.fx", "track": "l", "name": "Gater"}));
    // The tape stops: after one beat it is silent. Then the loop goes on.
    p.cmd(json!({"cmd": "live.fx", "track": "l", "name": "Stop", "x": 1.0, "y": 0.0}));
    std::thread::sleep(std::time::Duration::from_millis(1000));
    assert!(level(&p) < 1e-4);
    p.cmd(json!({"cmd": "live.fx", "track": "l", "name": "Stop"}));
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(level(&p) > on * 0.3);
    p.cmd(json!({"cmd": "live.touch", "track": "l", "note": 36, "vel": 0}));
    assert!(level(&p) < 1e-4);
    p.cmd(json!({"cmd": "live.touch", "track": "s", "note": 38, "vel": 0.9}));
    assert!(level(&p) > 0.003);
    let r = p.cmd(json!({"cmd": "live.preview", "clip": "lib:Daybreak|4|91|A Minor|Hip Hop"}));
    assert!((r["result"]["seconds"].as_f64().unwrap() - 4.0 * 240.0 / 91.0).abs() < 0.01);
    assert!(level(&p) > 0.02);
    p.cmd(json!({"cmd": "live.preview", "clip": null}));
}

#[test]
fn files_keys_and_delay_test() {
    let p = Phone::new("files", 1234, 0.7, 4.0, silent());
    p.cmd(json!({"cmd": "file.write", "name": "a/b.json", "text": "{\"ü\":1}"}));
    assert_eq!(p.cmd(json!({"cmd": "file.read", "name": "a/b.json"}))["result"]["text"], "{\"ü\":1}");
    p.cmd(json!({"cmd": "file.write", "name": "a/b.json", "text": null}));
    assert!(p.cmd(json!({"cmd": "file.read", "name": "a/b.json"}))["result"]["text"].is_null());
    for bad in ["../x", "/etc/x", "a/../../x", ""] { assert_eq!(p.raw(json!({"cmd": "file.write", "name": bad, "text": "x"}))["ok"], false, "{bad}") }
    let r = p.cmd(json!({"cmd": "file.write", "name": "export/x.mid", "base64": "TVRoZAA="}));
    assert_eq!(std::fs::read(r["result"]["path"].as_str().unwrap()).unwrap(), b"MThd\0");
    let r = p.cmd(json!({"cmd": "latency.calibrate"}));
    assert!((r["result"]["medianMs"].as_f64().unwrap() - 1234.0 / 48.0).abs() < 0.1, "{r}");
    assert_eq!(p.raw(json!({"cmd": "monitor.set", "on": true}))["error"], "monitor_needs_headphones");
    p.song(song_of(vec![track("k", json!({"sound": {"k": "keys", "inst": "Studio Grand"}, "hits": [[0.0, 1.0, 57, 0.8], [0.0, 1.0, 60, 0.8], [0.0, 1.0, 64, 0.8], [1.0, 1.0, 62, 0.8], [1.0, 1.0, 65, 0.8], [1.0, 1.0, 69, 0.8], [2.0, 1.0, 64, 0.8], [2.0, 1.0, 68, 0.8], [2.0, 1.0, 71, 0.8], [3.0, 1.0, 57, 0.8], [3.0, 1.0, 60, 0.8], [3.0, 1.0, 64, 0.8]]}))], json!({})));
    let k = p.cmd(json!({"cmd": "clip.key", "track": "k"}));
    assert_eq!((k["result"]["root"].as_i64(), k["result"]["minor"].as_bool()), (Some(9), Some(true)));
}

/// The app changes the way of the sound by itself. The measured delay must go with it, or each take is in the wrong place.
#[test]
fn a_measured_delay_follows_the_phone() {
    let mut p = Phone::new("measured", 960, 0.7, 4.0, silent());
    let route = |p: &Phone, name: &str, ms: f64| { p.cmd(json!({"cmd": "route.set", "name": name, "latencyMs": ms})); let l = p.cmd(json!({"cmd": "state.get"}))["state"]["latency"].clone(); (l["usedMs"].as_f64().unwrap(), l["measuredMs"].as_f64()) };
    let near = |(used, measured): (f64, Option<f64>), ms: f64| assert!((used - ms).abs() < 0.2 && (measured.unwrap() - ms).abs() < 0.2, "{used} {measured:?}, not {ms}");
    route(&p, "speaker", 18.0);
    p.cmd(json!({"cmd": "latency.calibrate"}));
    near(route(&p, "speaker", 18.0), 20.0);
    near(route(&p, "speaker", 18.9), 20.0); // the phone does not tell the same number each time
    near(route(&p, "speaker", 100.0), 102.0);
    near(route(&p, "speaker", 18.0), 20.0);
    p.cmd(json!({"cmd": "route.set", "name": "speaker", "latencyMs": 7.0, "input": false})); // only the output: the microphone is not on
    assert!((p.cmd(json!({"cmd": "state.get"}))["state"]["latency"]["measuredMs"].as_f64().unwrap() - 20.0).abs() < 0.2);
    // The next start of the app, on the other way.
    p.halt();
    let p = Phone::open(p.dir.clone(), 960, 0.0, 4.0, silent());
    near(route(&p, "speaker", 100.0), 102.0);
    // The user types the delay: it counts like a measured one. Then the phone's own number counts again.
    route(&p, "speaker", 18.0);
    p.cmd(json!({"cmd": "latency.set", "ms": 131.0}));
    near(route(&p, "speaker", 18.0), 131.0);
    p.cmd(json!({"cmd": "latency.set", "ms": null}));
    assert_eq!(route(&p, "speaker", 18.0), (18.0, None));
    p.cmd(json!({"cmd": "latency.set", "ms": 131.0}));
    near(route(&p, "wired", 30.0), 143.0); // headphones with a cable hang on the same part of the phone
    assert_eq!(route(&p, "usb", 30.0), (30.0, None));
    // Up to 0.1.30 the speaker and the headphones each had a number. An iPhone sends no path: both numbers count until the next test.
    let dir = std::env::temp_dir().join(format!("studio-core-{}-two", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("device.json"), r#"{"delays":{"Speaker Speaker":{"ms":30.0,"at":28.0},"Headphones Headphones":{"ms":24.0,"at":20.0}},"offsetMs":0.0}"#).unwrap();
    let two = Phone::open(dir, 960, 0.0, 4.0, silent());
    near(route(&two, "Headphones Headphones", 20.0), 24.0);
    near(route(&two, "Speaker Speaker", 28.0), 30.0);
    near(route(&two, "Headphones Headphones", 20.0), 24.0);
    // The file of an older version has no reported delay. The first take gives it.
    let dir = std::env::temp_dir().join(format!("studio-core-{}-older", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("device.json"), r#"{"measuredMs":20.0,"measuredRoute":"speaker","offsetMs":0.0}"#).unwrap();
    let p = Phone::open(dir, 960, 0.0, 4.0, silent());
    near(route(&p, "speaker", 7.0), 20.0); // only the output: the microphone is not on
    near(route(&p, "speaker", 18.0), 20.0);
    p.song(song_of(vec![track("v", json!({}))], json!({})));
    p.cmd(json!({"cmd": "record.start", "track": "v", "at": 0.0})); p.wait(0.5); p.cmd(json!({"cmd": "record.stop"}));
    near(route(&p, "speaker", 100.0), 102.0);
}

/// How much of the time the sound needs, with a big song. The phone is about as fast as this computer.
#[test]
fn a_big_song_is_light() {
    let p = Phone::new("load", 480, 0.0, 1.0, silent());
    let c = p.file(sine(210.0), 48_000 * 8, 48_000);
    let fxs = json!([{"name": "Noise Gate", "v": [5, 200, -40]}, {"name": "EQ3-M", "v": [2, 0, 3, 2000]}, {"name": "FBK Compressor", "v": [20, 200, 5, 4, 0]}, {"name": "Studio Reverb", "v": [20, 90, 30]}, {"name": "Ping Pong Delay", "v": [20, 0.375, 0.375, 30, 9000, 100]}]);
    let hits: Vec<Value> = (0..256).map(|i| json!([i as f64 * 0.03125, 0.4, 48 + i % 24, 0.7])).collect();
    let mut tracks: Vec<Value> = (0..6).map(|i| track(&format!("v{i}"), json!({"audio": [{"clip": c, "at": 0, "dur": 8}], "fx": fxs, "pitch": {"key": 0, "scale": "Major", "amount": 1, "effect": "Big Harmony", "harmony": 1}}))).collect();
    tracks.extend((0..6).map(|i| track(&format!("k{i}"), json!({"sound": {"k": "keys", "inst": (["Studio Grand", "Neon Saw", "Warm Section", "Pizzicato", "Glass Sim", "Acid Bass"][i])}, "hits": hits, "fx": fxs}))));
    p.song(song_of(tracks, json!({"end": 8.0})));
    let mut part = f64::MAX;
    for _ in 0..3 { // other programs can slow one round down
        let t = std::time::Instant::now();
        p.export();
        part = part.min(t.elapsed().as_secs_f64() / 8.0);
        if part < 0.6 { break }
    }
    println!("12 full tracks use {:.0} % of one processor", part * 100.0);
    // The shared computers of the CI are much slower than a phone, so the limit counts only elsewhere.
    if std::env::var_os("CI").is_none() { assert!(part < 0.6, "{part}") }
    let _ = (bits::FS, song::fader(1.0));
}

#[test]
fn fast_numbers_are_right() {
    for i in -900..400 { let d = i as f32 / 10.0; let real = 10f32.powf(d / 20.0); assert!((bits::db(d) / real - 1.0).abs() < 0.002, "{d}: {} {real}", bits::db(d)); assert!((bits::to_db(real) - d).abs() < 0.06, "{d}: {}", bits::to_db(real)) }
}
#[test]
fn cost_of_each_effect() {
    let mut list: Vec<(f64, &str)> = fx::NAMES.iter().map(|n| {
        let mut f = fx::make(n).unwrap(); f.set(&std::array::from_fn(|i| 5.0 + (i % 4) as f32));
        let t = std::time::Instant::now();
        for b in 0..750 { let mut l: [f32; 128] = std::array::from_fn(|i| sine(196.0)(b * 128 + i)); let mut r = l; f.run(&mut l, &mut r); std::hint::black_box(&l); }
        (t.elapsed().as_secs_f64() / 2.0 * 100.0, *n)
    }).collect();
    for style in ["Classic", "Big Harmony"] {
        let mut p = studio_core::pitch::Pitch::new(&studio_core::pitch::Tune { key: 0, mask: 0xAB5, amount: 1.0, style: studio_core::pitch::style(style), harmony: 1.0, algo: 0 });
        let t = std::time::Instant::now();
        for b in 0..750 { let x: [f32; 128] = std::array::from_fn(|i| sine(196.0)(b * 128 + i)); let (mut l, mut r) = ([0.0; 128], [0.0; 128]); p.run(&x, &mut l, &mut r); std::hint::black_box(&l); }
        println!("{style} {:.1}%", t.elapsed().as_secs_f64() / 2.0 * 100.0);
    }
    for name in ["Studio Grand", "Neon Saw", "Warm Section", "Pizzicato", "Glass Sim"] {
        let hits: Vec<synth::Hit> = (0..10).map(|i| synth::Hit { at: 0, len: 96_000, note: 50 + i, vel: 0.8 }).collect();
        let t = std::time::Instant::now();
        std::hint::black_box(synth::play(&synth::Sound::Keys(synth::patch(name)), &hits, 96_000));
        println!("10 notes of {name} {:.1}%", t.elapsed().as_secs_f64() / 2.0 * 100.0);
    }
    list.sort_by(|a, b| b.0.total_cmp(&a.0));
    println!("{}", list.iter().take(12).map(|(t, n)| format!("{n} {t:.1}%")).collect::<Vec<_>>().join(", "));
}

#[test]
fn a_melody_becomes_notes() {
    let phone = Phone::new("notes", 0, 0.0, 8.0, silent());
    let tune = [57, 60, 64, 62];
    let clip = phone.file(|i| { let k = i / 24_000; let t = (i % 24_000) as f32 / 48_000.0; if k > 3 || t > 0.45 { 0.0 } else { (t * 440.0 * ((tune[k] as f32 - 69.0) / 12.0).exp2() * std::f32::consts::TAU).sin() * 0.3 } }, 120_000, 48_000);
    phone.song(song_of(vec![track("a", json!({"audio": [{"clip": clip, "at": 1.0, "dur": 2.5, "from": 0.0}]}))], json!({})));
    let r = phone.cmd(json!({"cmd": "clip.notes", "track": "a"}));
    let notes: Vec<(f64, f64, i64)> = r["result"].as_array().unwrap().iter().map(|n| (n[0].as_f64().unwrap(), n[1].as_f64().unwrap(), n[2].as_i64().unwrap())).collect();
    println!("notes {notes:?}");
    assert_eq!(notes.iter().map(|n| n.2).collect::<Vec<_>>(), tune.map(|n| n as i64).to_vec());
    for (k, n) in notes.iter().enumerate() { assert!((n.0 - 1.0 - k as f64 * 0.5).abs() < 0.04 && (n.1 - 0.45).abs() < 0.06, "{n:?}") }
}
#[test]
fn examples_and_the_metronome_sound() {
    let phone = Phone::new("examples", 0, 0.0, 4.0, silent());
    for name in ["play:keys|Studio Grand", "play:keys|Sub Drop", "play:keys|Rewind Bass|||0.31,0,0.31,0", "play:drums|808", "play:pack|Afrostep Pocket|110|E Minor|Afro", "play:kit|Vinyl Soul|88|D Minor|R&B", "click:120|4|1|Clave", "click:90|3|2|Side-stick", "click:120|4|1|Silence"] {
        let r = phone.cmd(json!({"cmd": "live.preview", "clip": name}));
        assert!(r["result"]["seconds"].as_f64().unwrap() > 0.9, "{name} {r}");
        std::thread::sleep(std::time::Duration::from_millis(150));
        let heard = { let h = phone.heard.lock().unwrap(); rms(&h[h.len().saturating_sub(40_000)..]) };
        println!("{name}: {heard}");
        assert_eq!(heard > 0.003, !name.contains("Silence"), "{name} {heard}");
    }
}
#[test]
fn prints_measures_and_reads_drums() {
    let phone = Phone::new("print", 0, 0.0, 8.0, silent());
    let clip = phone.file(sine(330.0), 144_000, 48_000);
    let r = phone.cmd(json!({"cmd": "clip.print", "clip": clip, "from": 0.5, "to": 2.5, "clean": {"noise": true, "echo": true, "tone": true}}))["result"].clone();
    assert!((r["seconds"].as_f64().unwrap() - 2.0).abs() < 0.001);
    // Silence gives no new file, and the page can say so.
    let calm = phone.file(|_| 0.0, 48_000, 48_000);
    for how in [json!({"clean": {"noise": true, "echo": true, "tone": true}}), json!({"soft": true}), json!({"voice": {"semis": 7}})] {
        let mut ask = json!({"cmd": "clip.print", "clip": calm, "from": 0.0, "to": 1.0});
        ask.as_object_mut().unwrap().extend(how.as_object().unwrap().clone());
        assert_eq!(phone.cmd(ask)["result"], json!({"clip": calm, "seconds": 0.0, "silent": true}), "{how}");
    }
    // Denoise gives a new file. The tone and the old file stay, and a file that is not there says so.
    let calm = phone.cmd(json!({"cmd": "clip.print", "clip": clip, "from": 0.0, "to": 3.0, "soft": true}))["result"].clone();
    let (now, was) = (phone.clip(calm["clip"].as_str().unwrap()), phone.clip(&clip));
    assert!(calm["clip"] != json!(clip) && calm["seconds"] == 3.0 && now.len() == was.len() && (rms(&now) / rms(&was) - 1.0).abs() < 0.02, "{calm}");
    // The same press again: each one wrote a file of the same size. Another part is another file.
    let again = |to: f64| phone.cmd(json!({"cmd": "clip.print", "clip": clip, "from": 0.0, "to": to, "soft": true}))["result"].clone();
    assert_eq!(again(3.0), calm);
    assert!(again(2.0)["clip"] != calm["clip"] && again(2.0)["seconds"] == 2.0);
    let lost: Value = serde_json::from_str(&phone.engine.command(&json!({"cmd": "clip.print", "clip": "take-1-1", "from": 0.0, "to": 3.0, "soft": true}).to_string())).unwrap();
    assert_eq!(lost, json!({"ok": false, "error": "clip_missing"}));
    let sung = phone.cmd(json!({"cmd": "clip.print", "clip": clip, "voice": {"semis": 7, "throat": 2}}))["result"]["clip"].as_str().unwrap().to_string();
    assert!((pitch(&phone.clip(&sung)[20_000..120_000]) - 330.0 * 1.498).abs() < 8.0, "{}", pitch(&phone.clip(&sung)[20_000..120_000]));
    // The faders do not change the measure of a track. A quiet file does.
    let a = |g: f64, vol: f64| json!({"audio": [{"clip": clip, "at": 0.0, "dur": 3.0, "from": 0.0, "gain": g}], "vol": vol});
    phone.song(song_of(vec![track("a", a(0.0, 0.2)), track("b", a(-12.0, V0))], json!({})));
    let l = phone.cmd(json!({"cmd": "mix.measure"}))["result"].clone();
    println!("{l}");
    assert_eq!(l[0]["track"], "a");
    assert!((l[0]["loud"].as_f64().unwrap() - l[1]["loud"].as_f64().unwrap() - 12.0).abs() < 0.3);
    assert!(phone.cmd(json!({"cmd": "mix.measure", "whole": true}))["result"]["loud"].as_f64().unwrap() > -40.0);
    // A drum loop becomes drums, a tone does not.
    phone.song(song_of(vec![track("a", a(0.0, V0)), track("d", json!({"sound": {"k": "drums", "kit": "909"}, "hits": [[0.0, 0.1, 0, 1.0], [0.5, 0.1, 2, 1.0], [1.0, 0.1, 0, 1.0], [1.5, 0.1, 2, 1.0], [2.0, 0.1, 0, 1.0]]}))], json!({})));
    assert_eq!(phone.cmd(json!({"cmd": "clip.midi", "track": "a"}))["result"]["kind"], "voice");
    let d = phone.cmd(json!({"cmd": "clip.midi", "track": "d"}))["result"].clone();
    println!("{d}");
    assert_eq!(d["kind"], "drums");
    assert_eq!(phone.cmd(json!({"cmd": "clip.hits", "clip": clip}))["ok"], true);
}

/// Report 388776e6: a new pitch or speed in AudioStretch is heard at once, and the pitch does not change the length.
#[test]
fn stretches_while_it_plays() {
    let phone = Phone::new("flow", 0, 0.0, 1.0, Box::new(|_| 0.0));
    // 60 s: a tone of 330 Hz and a click every half second.
    let name = phone.file(|i| 0.25 * (i as f32 * std::f32::consts::TAU * 330.0 / 48_000.0).sin() + if i % 24_000 < 40 { 0.7 * (1.0 - (i % 24_000) as f32 / 40.0) } else { 0.0 }, 48_000 * 60, 48_000);
    let (dir, song) = (phone.dir.clone(), |speed: f64, semis: f64| json!({"live": true, "end": 60.0 / speed, "tracks": [{"id": "tool", "vol": 0.7079458, "audio": [{"clip": name, "at": 0, "dur": 60.0 / speed, "from": 0, "speed": speed, "semis": semis}]}]}));
    phone.run.store(false, Relaxed);
    let engine = Engine::open(&dir).unwrap();
    let ask = |v: Value| { let t = std::time::Instant::now(); let r = engine.command(&v.to_string()); assert!(r.contains("\"ok\":true"), "{r}"); t.elapsed().as_secs_f64() };
    let hear = |n: usize| { let mut out = vec![0.0f32; n * 2]; IN_CALLBACK.with(|c| c.set(true)); for b in out.chunks_mut(384) { engine.process(None, b) } IN_CALLBACK.with(|c| c.set(false)); out.iter().step_by(2).copied().collect::<Vec<_>>() };
    let hz = |x: &[f32]| { let up: Vec<usize> = (1..x.len()).filter(|&i| x[i - 1] < 0.0 && x[i] >= 0.0).collect(); 48_000.0 * (up.len() - 1) as f64 / (up[up.len() - 1] - up[0]) as f64 };
    ask(json!({"cmd": "session.set", "song": song(1.0, 0.0)}));
    ask(json!({"cmd": "transport.play", "at": 10.1}));
    hear(9_600);
    let (mut was, mut place) = (1.0, 10.3);
    for (speed, semis, tone) in [(1.0, 4.0, 415.8), (1.0, -5.0, 247.2), (1.25, 0.0, 330.0), (1.25, 3.0, 392.4), (0.5, 3.0, 392.4), (1.0, 0.0, 330.0)] {
        let wait = ask(json!({"cmd": "session.set", "scale": was / speed, "song": song(speed, semis)}));
        assert!(wait < 0.05, "the change waits {wait} s");
        let x = hear(48_000);
        was = speed; place += speed;
        let state: Value = serde_json::from_str(&engine.poll()).unwrap();
        assert!((state["position"].as_f64().unwrap() * speed - place).abs() < 0.01, "the song is at another place: {state}, not {place}");
        // Clicks: they keep their distance. Between them: the new tone, 50 ms after the change at the latest.
        let clicks: Vec<usize> = (0..x.len()).filter(|&i| x[i] > 0.32).fold(vec![], |mut v, i| { if v.last().is_none_or(|l| i - l > 4_000) { v.push(i) } v });
        for w in clicks.windows(2) { let part = (w[1] - w[0]) as f64 * speed / 24_000.0; assert!((part - 1.0).abs() < 0.06, "{speed} x, {semis} st: {part} of the time between two clicks") }
        let calm = |i: usize| clicks.iter().all(|c| i + 4_900 < *c || i > c + 2_100);
        let heard: Vec<f64> = (2_400..43_000).step_by(1_200).filter(|i| calm(*i)).map(|i| hz(&x[i..i + 4_800])).collect();
        assert!(heard.len() > 5 && heard.iter().all(|f| (f / tone - 1.0).abs() < 0.03), "{speed} x, {semis} st: {heard:?} Hz, not {tone}");
        assert!(x.chunks(240).all(|c| c.iter().any(|s| s.abs() > 0.08)), "{speed} x, {semis} st: a gap");
    }
    drop(engine);
    let _ = std::fs::remove_dir_all(&dir);
}

/// Report 92d6f814: the wave has the real top and the real bottom of each small part.
#[test]
fn a_wave_shows_its_top_and_bottom() {
    let c = synth::Clip { audio: (0..4_800).map(|i| if i < 2_400 { 0.0 } else if i % 2 == 0 { 0.8 } else { -0.25 }).collect::<Vec<f32>>().into(), stereo: false };
    assert_eq!(clip::ends(&c, 0.0, 4_800.0, 4), [128, 128, 128, 128, 230, 96, 230, 96]);
    assert_eq!(clip::ends(&c, 4_800.0, 9_600.0, 1), [128, 128]);
}

/// The old instrument plays on for 5 ms after a change, also a string, which has a line of its own.
#[test]
fn another_instrument_uses_no_memory_in_the_callback() {
    let dir = std::env::temp_dir().join(format!("studio-core-{}-turn", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let engine = Engine::open(&dir).unwrap();
    let ask = |v: Value| { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} -> {r}") };
    let keys = |i: &str| json!({"k": "keys", "inst": i});
    let pads = |x: f64| json!({"k": "pads", "kit": "Festival", "key": "E Minor", "pads": (0..16).map(|i| json!({"voice": i, "trig": 1, "knobs": [x]})).collect::<Vec<_>>()});
    let mut top = 0.0f32;
    for sound in [keys("Studio Grand"), keys("Pizzicato"), keys("pluck"), keys("guitar"), keys("Neon Saw"), keys("Night Lead"), pads(0.7), pads(0.6), json!({"k": "drums", "kit": "808"}), keys("Pizzicato"), json!({"k": "loops", "pack": "Pack 1", "tempo": 120, "key": "A Minor", "genre": "Trap"}), keys("Glass 808"), keys("Sine"), keys("Saw"), keys("Studio Grand")] {
        ask(json!({"cmd": "session.set", "song": song_of(vec![track("t", json!({"sound": sound}))], json!({}))}));
        for note in [2, 40, 44, 48, 60] { for _ in 0..2 {
            let mut out = [0.0f32; 384];
            IN_CALLBACK.with(|c| c.set(true));
            engine.process(None, &mut out);
            IN_CALLBACK.with(|c| c.set(false));
            top = out.iter().fold(top, |a, x| a.max(x.abs()));
            ask(json!({"cmd": "live.touch", "track": "t", "note": note, "vel": 0.8}));
        } }
    }
    let _ = std::fs::remove_dir_all(&dir);
    assert!(top > 0.05);
    assert_eq!(BAD_ALLOCS.load(Relaxed), 0, "the audio thread used the allocator");
}

/// Report 26ad6eab: with Bluetooth the phone tells 0, 150, 400 or 800 ms for one true delay, and each take went with that number.
#[test]
fn a_typed_delay_stays_with_bluetooth() {
    let mut p = Phone::new("typed", 960, 0.7, 4.0, silent());
    // What the core uses for the next take, and what the page shows.
    let on = |p: &Phone, name: &str, ms: f64, own: f64| { p.cmd(json!({"cmd": "route.set", "name": name, "headphones": true, "bluetooth": name == "bluetooth", "latencyMs": ms, "ownMs": own})); let l = p.cmd(json!({"cmd": "state.get"}))["state"]["latency"].clone(); (l["usedMs"].as_f64().unwrap().round(), l["measuredMs"].as_f64().map(f64::round)) };
    let set = |p: &Phone, ms: f64| p.cmd(json!({"cmd": "latency.set", "ms": ms}));
    on(&p, "bluetooth", 400.0, 96.0);
    set(&p, 430.0);
    let used: Vec<f64> = [150.0, 800.0, 0.0, 400.0, 150.0, 0.0, 800.0, 400.0, 0.0, 150.0].map(|ms| on(&p, "bluetooth", ms, 96.0).0).into();
    assert_eq!(used, [430.0; 10], "ten takes, the user typed 430 ms");
    // The buffer of the app grew by 40 ms: that is a true delay. The page shows the number of the user.
    assert_eq!(on(&p, "bluetooth", 150.0, 136.0), (470.0, Some(430.0)));
    set(&p, 440.0);
    assert_eq!(on(&p, "bluetooth", 150.0, 136.0), (480.0, Some(440.0)));
    // The headset goes and comes back, also after the next start of the app.
    assert_eq!(on(&p, "wired", 30.0, 20.0), (30.0, None));
    set(&p, 25.0);
    assert_eq!(on(&p, "bluetooth", 800.0, 96.0), (440.0, Some(440.0)));
    p.halt();
    let p = Phone::open(p.dir.clone(), 960, 0.0, 4.0, silent());
    assert_eq!(on(&p, "wired", 30.0, 20.0), (25.0, Some(25.0)));
    assert_eq!(on(&p, "bluetooth", 0.0, 96.0), (440.0, Some(440.0)));
    // The user types the delay before the microphone is on: then the phone tells only the way to the loudspeaker.
    p.cmd(json!({"cmd": "route.set", "name": "speaker", "latencyMs": 7.0, "input": false}));
    set(&p, 20.0);
    assert_eq!(on(&p, "speaker", 40.0, 30.0), (20.0, Some(20.0)));
}

/// Report ea4c1b6f (TECNO CC7, Android 9, way 1). The page of the test says "Unplug any headphones", and then the person records with headphones.
/// The microphone hears the song 240 ms later. The phone reports 155 ms: the part after the mixer is missing.
#[test]
fn the_test_without_headphones_counts_with_headphones() {
    let p = Phone::new("latencyfix", 11_520, 0.8, 4.0, silent());
    let c = p.file(|i| if i < 100 { 0.6 } else { 0.0 }, 4800, 48_000);
    let route = |out: &str, ms: f64, own: f64| p.cmd(json!({"cmd": "route.set", "name": format!("{out} TECNO CC7"), "headphones": out == "wired", "bluetooth": false, "latencyMs": ms, "ownMs": own, "path": "1 4096"}))["state"].clone();
    // How many ms is the click of the song too late in a new take?
    let take = || {
        p.song(song_of(vec![track("beat", json!({"audio": [{"clip": c, "at": 1.5, "dur": 0.1}]})), track("voice", json!({}))], json!({"click": false, "armed": "voice"})));
        p.cmd(json!({"cmd": "record.start", "track": "voice", "at": 1.0, "lead": 0.5}));
        while serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["position"].as_f64().unwrap() > 1.5 { std::thread::sleep(std::time::Duration::from_millis(2)) } // the place of the take before
        p.wait(2.0);
        let r = p.cmd(json!({"cmd": "record.stop"}));
        (first(&p.clip(r["result"]["clip"].as_str().unwrap()), 0.2) as f64 - 24_000.0) / 48.0
    };
    route("speaker", 155.0, 200.0);
    p.cmd(json!({"cmd": "latency.calibrate"}));
    let places = [("speaker", 155.0, 200.0), ("wired", 155.0, 200.0), ("wired", 240.0, 200.0), ("wired", 215.0, 200.0), ("speaker", 240.0, 200.0)].map(|(out, ms, own)| { route(out, ms, own); (out, ms, take().round()) });
    println!("{places:?}");
    assert!(places.iter().all(|x| x.2.abs() < 2.0), "output, report of the phone, ms too late: {places:?}");
}

/// Each way of the sound through Android has its own number. A number of another way goes with the report of the phone, and LabBand asks one time for a new test.
#[test]
fn another_way_of_the_sound_asks_one_time_for_a_new_test() {
    let dir = std::env::temp_dir().join(format!("studio-core-{}-ways", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    // The file of 0.1.30: the test was on the fast way.
    std::fs::write(dir.join("device.json"), r#"{"delays":{"speaker CC7":{"ms":40.0,"at":35.0,"own":20.0}},"offsetMs":0.0}"#).unwrap();
    let mut p = Phone::open(dir, 960, 0.0, 4.0, silent());
    // What the next take uses, and what the person reads.
    let on = |p: &Phone, name: &str, path: &str, ms: f64, own: Option<f64>| { let s = p.cmd(json!({"cmd": "route.set", "name": name, "headphones": name != "speaker CC7", "bluetooth": name.starts_with("blue"), "latencyMs": ms, "ownMs": own, "path": path}))["state"].clone(); (s["latency"]["usedMs"].as_f64().unwrap().round(), s["notice"].as_str().filter(|x| *x != "headphones_removed").map(String::from)) };
    let again = Some("latency_again".to_string());
    assert_eq!(on(&p, "speaker CC7", "0", 36.0, None), (40.0, None));
    assert_eq!(on(&p, "speaker CC7", "0", 45.0, None), (50.0, None), "a larger buffer of the fast way");
    assert_eq!(on(&p, "wired CC7", "1 4096", 300.0, Some(250.0)), (305.0, again.clone()));
    assert_eq!(on(&p, "wired CC7", "1 4096", 300.0, Some(250.0)), (305.0, None));
    p.halt();
    let mut p = Phone::open(p.dir.clone(), 960, 0.0, 4.0, silent());
    assert_eq!(on(&p, "speaker CC7", "1 4096", 300.0, Some(250.0)), (305.0, None), "one time, also after a new start");
    // The new test. Now only the buffers of the app move it, and the first way keeps its number.
    p.cmd(json!({"cmd": "latency.set", "ms": 330.0}));
    assert_eq!(on(&p, "speaker CC7", "1 4096", 215.0, Some(250.0)), (330.0, None));
    assert_eq!(on(&p, "wired CC7", "1 4096", 215.0, Some(270.0)), (350.0, None));
    assert_eq!(on(&p, "speaker CC7", "0", 35.0, None), (40.0, None));
    // Another size of the plain mixer.
    assert_eq!(on(&p, "speaker CC7", "1 8192", 400.0, Some(420.0)).1, again);
    // Bluetooth has no ways, and nobody can test it.
    on(&p, "bluetooth A|B", "0", 150.0, Some(90.0));
    p.cmd(json!({"cmd": "latency.set", "ms": 430.0}));
    assert_eq!(on(&p, "bluetooth A|B", "3", 800.0, Some(90.0)), (430.0, None));
    p.cmd(json!({"cmd": "latency.set", "ms": null}));
    p.halt();
    let p = Phone::open(p.dir.clone(), 960, 0.0, 4.0, silent());
    assert_eq!(on(&p, "bluetooth A|B", "3", 150.0, Some(90.0)), (150.0, None));
    // Remove takes the number away from the speaker and the headphones, on each way.
    on(&p, "wired CC7", "1 4096", 215.0, Some(250.0));
    p.cmd(json!({"cmd": "latency.set", "ms": null}));
    assert_eq!((on(&p, "speaker CC7", "1 4096", 215.0, Some(250.0)), on(&p, "speaker CC7", "0", 35.0, None)), ((215.0, None), (35.0, None)));
}

/// Video Mix: a song becomes one sound for the track, and its sounds go away when the page closes.
/// Report 0f462014: a piece of 5 ms with less gain, between two parts of the same sound. It is quiet, the rest stays as it was, and the cuts do not click.
#[test]
fn a_piece_of_five_milliseconds_gets_quiet_without_a_click() {
    let p = Phone::new("plosive", 0, 0.0, 6.0, silent());
    let tone = p.file(sine(220.0), 96_000, 48_000);
    // The cuts are at a top of the wave: there a step is the largest.
    let (a, b) = (1.0 + 1.0 / 880.0, 1.0 + 1.0 / 880.0 + 0.005);
    let run = |parts: Value| { p.song(song_of(vec![track("v", json!({"audio": parts}))], json!({"end": 2.0}))); p.export() };
    let part = |from: f64, to: f64, gain: f64, more: Value| { let mut x = json!({"clip": tone, "at": from, "from": from, "dur": to - from, "gain": gain}); for (k, v) in more.as_object().unwrap() { x[k] = v.clone() } x };
    let step = |x: &[f32]| x[40_000..56_000].windows(2).fold(0.0f32, |m, w| m.max((w[1] - w[0]).abs()));
    let (none, whole) = (json!({}), run(json!([part(0.0, 2.0, 0.0, json!({}))])));
    let (i, j) = ((a * 48_000.0) as usize, (b * 48_000.0) as usize);
    for gain in [-60.0, -12.0, 6.0] {
        let x = run(json!([part(0.0, a, 0.0, none.clone()), part(a, b, gain, none.clone()), part(b, 2.0, 0.0, none.clone())]));
        println!("{gain} dB: middle {:.1} dB, largest step {:.4}, the whole sound {:.4}", 20.0 * (rms(&x[i + 100..j - 2]) / rms(&whole[i + 100..j - 2])).log10(), step(&x), step(&whole));
        assert!((20.0 * (rms(&x[i + 100..j - 2]) / rms(&whole[i + 100..j - 2])).log10() - gain as f32).abs() < 0.5);
        assert!(x[..i - 1] == whole[..i - 1] && x[j + 100..90_000] == whole[j + 100..90_000], "the rest is the same sound");
        // 2 ms from one gain to the other.
        assert!(step(&x) < step(&whole) * 10f32.powf(gain.max(0.0) as f32 / 20.0) + 0.4 * 10f32.powf(gain.max(0.0) as f32 / 20.0) / 96.0, "a click: {}", step(&x));
    }
    // The own fade of one part does not end in a click of the other one.
    for (x, y) in [(json!({"fall": 0.2}), none.clone()), (none.clone(), json!({"rise": 0.2}))] { let x = run(json!([part(0.0, a, 0.0, x), part(a, 2.0, 0.0, y)])); println!("fade: {:.4}", step(&x)); assert!(step(&x) < step(&whole) + 0.4 / 96.0, "a click: {}", step(&x)) }
}

/// A cut alone changes nothing, wherever it is: each part begins with the sample after the last one of the part before.
#[test]
fn a_cut_between_two_samples_is_the_same_sound() {
    let p = Phone::new("between", 0, 0.0, 6.0, silent());
    let tone = p.file(sine(220.0), 96_000, 48_000);
    for (start, offset) in [(0.0, 0.0), (0.123_45, 0.077_77)] {
        let run = |cuts: &[f64]| {
            let parts: Vec<Value> = cuts.windows(2).map(|w| json!({"clip": tone, "at": start + w[0], "from": offset + w[0], "dur": w[1] - w[0]})).collect();
            p.song(song_of(vec![track("v", json!({"audio": parts}))], json!({"end": 2.0}))); p.export()
        };
        let whole = run(&[0.0, 1.8]);
        // 95 beats a minute, and pieces of 5.2 ms at free places.
        let beats: Vec<f64> = (0..3).map(|i| i as f64 * 60.0 / 95.0).chain([1.8]).collect();
        let thin: Vec<f64> = [0.0].into_iter().chain((0..20).flat_map(|i| { let x = 0.1 + i as f64 * 0.071_37; [x, x + 0.0052] })).chain([1.8]).collect();
        // The end of the last part can be one sample off, so its fade does not count.
        let end = ((start + 1.79) * 48_000.0) as usize;
        for cuts in [beats, thin] { let x = run(&cuts); assert_eq!(x[..end].iter().zip(&whole[..end]).filter(|(a, b)| a != b).count(), 0, "{} parts from {start} s", cuts.len() - 1) }
    }
}

/// Report 3aed7f46: a muted track that goes on after the others does not make the mix longer. The echoes of the others still ring out.
#[test]
fn a_silent_track_does_not_make_the_mix_longer() {
    let p = Phone::new("muted", 0, 0.0, 6.0, silent());
    let long = p.file(|i| if i < 2_400 { 0.5 } else { 0.0 }, 48_000, 48_000);
    let mix = |to: f64, silent: bool, fx: Value, more: Value| p.song(song_of(vec![track("a", json!({"audio": [{"clip": long, "at": 0.0, "dur": 1.0}], "fx": fx})), track("b", json!({"silent": silent, "audio": [{"clip": long, "at": to - 1.0, "dur": 1.0}]}))], { let mut m = json!({"end": to}); for (k, v) in more.as_object().unwrap() { m[k] = v.clone() } m }));
    mix(1.0, true, json!([]), json!({})); let own = p.export();
    mix(20.0, true, json!([]), json!({"heard": 1.0})); let short = p.export();
    assert_eq!(short.len(), own.len(), "as long as the song without the muted track");
    assert!(short == own, "and the same sound");
    let hall = json!([{"name": "Ping Pong Delay", "v": [60, 1.0, 1.0, 60, 9000, 0]}]);
    mix(20.0, true, hall.clone(), json!({})); let before = p.export();
    mix(20.0, true, hall, json!({"heard": 1.0})); let after = p.export();
    let heard = |x: &[f32]| x.iter().rposition(|s| s.abs() >= 0.0005).unwrap();
    println!("echo: {} s of {} s before, {} s of {} s now", heard(&before) / 48_000, before.len() / 48_000, heard(&after) / 48_000, after.len() / 48_000);
    assert!(heard(&after) > 48_000 * 6, "the echo is longer than the 4 s that a song has after its end");
    assert_eq!(heard(&after), heard(&before), "nothing of the echo is cut");
    assert!(after.len() < before.len());
    mix(20.0, true, json!([]), json!({"heard": 1.0}));
    let alone = p.cmd(json!({"cmd": "export.render", "name": "Alone", "track": "b"}));
    assert!(alone["result"]["seconds"].as_f64().unwrap() > 20.0, "a muted track alone keeps its length: {alone}");
}

#[test]
fn a_song_becomes_one_sound_and_goes_away() {
    let p = Phone::new("videomix", 0, 0.0, 6.0, silent());
    let click = p.file(|i| if i < 200 { 0.5 } else { 0.0 }, 48_000, 48_000);
    p.song(song_of(vec![track("a", json!({"audio": [{"clip": click, "at": 0.5, "dur": 1.0, "from": 0.0}]}))], json!({"end": 1.5})));
    let path = p.cmd(json!({"cmd": "export.render", "name": "Video Mix", "from": 0, "to": 1.5}))["result"]["path"].clone();
    let r = p.cmd(json!({"cmd": "clip.import", "path": path, "wav": true, "name": "Song"}))["result"].clone();
    assert!((r["seconds"].as_f64().unwrap() - 1.5).abs() < 0.001, "{r}");
    let name = r["clip"].as_str().unwrap();
    let sound = p.clip(name);
    assert_eq!(first(&sound, 0.2) / (sound.len() / 72_000), 24_000, "the click stands at its place in the song");
    p.cmd(json!({"cmd": "clip.drop", "clips": [name, "../files/x", "lib:Beat"]}));
    assert!(!p.dir.join(format!("clips/{name}.wav")).exists());
    assert!(p.dir.join(format!("clips/{click}.wav")).exists(), "the sounds of the user stay");
    // A film without a sound and without a track: the video still needs its silence.
    p.song(song_of(vec![track("video-mix", json!({"audio": []}))], json!({"end": 0.0})));
    let r = p.cmd(json!({"cmd": "export.render", "name": "Silent", "from": 0, "to": 1.5}));
    assert_eq!((r["ok"].as_bool(), r["result"]["seconds"].as_f64()), (Some(true), Some(1.5)), "{r}");
}
