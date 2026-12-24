//! The parts of the milestone test that need no phone. `Phone` is a fake phone: its mic hears its own
//! output after a fixed delay, plus any voice that the test adds.
use serde_json::{json, Value};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::*};
use std::sync::{Arc, Mutex};
use studio_core::{wav, Engine};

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
    fn beat(&self, left: impl Fn(usize) -> f32, frames: usize, rate: u32) {
        let path = self.dir.join("in.f32");
        let bytes: Vec<u8> = (0..frames).flat_map(|i| { let b = left(i).to_le_bytes(); [b, b] }).flatten().collect();
        std::fs::write(&path, bytes).unwrap();
        self.cmd(json!({"cmd": "beat.load", "path": path, "rate": rate, "channels": 2, "name": "Click"}));
    }
    fn take(&self) -> Vec<f32> {
        let doc: Value = serde_json::from_slice(&std::fs::read(self.dir.join("project.json")).unwrap()).unwrap();
        wav::read_float(&self.dir.join(doc["take"]["file"].as_str().unwrap())).unwrap()
    }
    fn halt(&mut self) { self.run.store(false, Relaxed); if let Some(t) = self.thread.take() { t.join().unwrap() } }
}
impl Drop for Phone {
    fn drop(&mut self) {
        self.halt();
        let _ = std::fs::remove_dir_all(&self.dir);
        assert_eq!(BAD_ALLOCS.load(Relaxed), 0, "memory work on the audio thread");
    }
}

fn silent() -> Voice { Box::new(|_| 0.0) }
/// A voice-like tone: six harmonics.
fn sung(hz: f64) -> Voice {
    Box::new(move |i| { let p = (i as f64 * hz / 48_000.0).fract() * std::f64::consts::TAU; (1..=6).map(|h| (p * h as f64).sin() / h as f64).sum::<f64>() as f32 * 0.25 })
}
/// Fundamental: the lag with the smallest normalized difference, with parabolic refinement.
fn pitch(s: &[f32]) -> f64 {
    let n = 4096;
    let d = |lag: usize| -> f64 {
        let (mut diff, mut energy) = (0.0f64, 1e-12f64);
        for i in 0..n { let (a, b) = (s[i] as f64, s[i + lag] as f64); diff += (a - b).powi(2); energy += a * a + b * b; }
        diff / energy
    };
    let all: Vec<f64> = (0..600).map(|l| if l < 60 { 1.0 } else { d(l) }).collect();
    let floor = all.iter().copied().fold(f64::MAX, f64::min);
    // The first dip that is about as deep as the deepest one. Later dips are octaves below.
    let best = (61..599).find(|l| all[*l] < floor + 0.02 && all[*l] <= all[l - 1] && all[*l] <= all[l + 1]).unwrap();
    let (a, b, c) = (all[best - 1], all[best], all[best + 1]);
    48_000.0 / (best as f64 + 0.5 * (a - c) / (a - 2.0 * b + c))
}
fn cents(a: f64, b: f64) -> f64 { 1200.0 * (a / b).log2() }
fn read24(path: &str) -> Vec<f32> {
    std::fs::read(path).unwrap()[44..].chunks_exact(3).map(|b| (i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8) as f32 / 8_388_607.0).collect()
}
fn click(i: usize) -> f32 { if i % 48_000 < 40 { 0.6 } else { 0.0 } }

#[test]
fn step1_import_keeps_pitch_and_length() {
    let p = Phone::new("import", 480, 0.0, 1.0, silent());
    let rate = 44_100;
    p.beat(|i| (i as f64 * 330.0 / rate as f64 * std::f64::consts::TAU).sin() as f32 * 0.4, rate * 180, rate as u32);
    let state = p.cmd(json!({"cmd": "state.get"}));
    assert!((state["state"]["beat"]["seconds"].as_f64().unwrap() - 180.0).abs() < 0.001);
    let doc: Value = serde_json::from_slice(&std::fs::read(p.dir.join("project.json")).unwrap()).unwrap();
    let audio = wav::read_float(&p.dir.join(doc["beat"]["file"].as_str().unwrap())).unwrap();
    let mono: Vec<f32> = audio.iter().step_by(2).copied().collect();
    assert!(cents(pitch(&mono[48_000 * 170..]), 330.0).abs() < 1.0);
}

#[test]
fn step2_latency_test_finds_the_delay() {
    let p = Phone::new("latency", 1777, 0.05, 1.0, Box::new(|i| ((i as u32).wrapping_mul(2_654_435_761) >> 20) as f32 / 4096.0 * 0.004 - 0.002));
    let r = p.cmd(json!({"cmd": "latency.calibrate"}))["result"].clone();
    assert!((r["medianMs"].as_f64().unwrap() - 1777.0 / 48.0).abs() < 0.05, "{r}");
    assert!(r["spreadMs"].as_f64().unwrap() < 5.0);
}

#[test]
fn step2_latency_test_refuses_silence() {
    let p = Phone::new("deaf", 1777, 0.0, 1.0, Box::new(|i| ((i as u32).wrapping_mul(2_654_435_761) >> 20) as f32 / 4096.0 * 0.01));
    assert_eq!(p.raw(json!({"cmd": "latency.calibrate"}))["error"], "not_heard");
}

#[test]
fn step3_take_lines_up_at_start_and_after_three_minutes() {
    let mut p = Phone::new("align", 2100, 0.5, 1.0, silent());
    p.cmd(json!({"cmd": "tune.set", "on": false}));
    p.cmd(json!({"cmd": "mix.set", "beatDb": 0}));
    p.cmd(json!({"cmd": "latency.calibrate"}));
    p.halt();
    let mut p2 = Phone::open(p.dir.clone(), 2100, 0.5, 12.0, silent());
    p2.beat(click, 48_000 * 182, 48_000);
    p2.cmd(json!({"cmd": "record.start"}));
    p2.wait(181.0);
    p2.cmd(json!({"cmd": "record.stop"}));
    let audio = p2.take();
    let start = (p2.cmd(json!({"cmd": "state.get"}))["state"]["take"]["start"].as_f64().unwrap() * 48_000.0).round() as i64;
    for second in [1i64, 90, 180] {
        let near = ((second * 48_000 - 2400 - start) as usize)..((second * 48_000 + 2400 - start) as usize);
        let at = near.clone().find(|i| audio[*i].abs() > 0.1).expect("click") as i64 + start;
        assert!((at - second * 48_000).abs() <= 48, "second {second}: off by {} samples", at - second * 48_000);
    }
    p2.halt();
}

#[test]
fn steps6_7_10_tuning_key_change_and_export() {
    // 430 Hz is 40 cents under A.
    let p = Phone::new("tune", 1000, 0.0, 6.0, sung(430.0));
    p.cmd(json!({"cmd": "tune.set", "key": 9, "scale": 1, "retune": 1.0, "smooth": 0.0}));
    p.cmd(json!({"cmd": "record.start"}));
    p.wait(6.0);
    p.cmd(json!({"cmd": "record.stop"}));
    let dry = p.take();
    let length = p.cmd(json!({"cmd": "state.get"}))["state"]["take"]["seconds"].as_f64().unwrap();
    let export = |p: &Phone| { let r = p.cmd(json!({"cmd": "export.render"})); let a = read24(r["result"]["path"].as_str().unwrap()); (a, r) };
    let (mix, r) = export(&p);
    assert!((mix.len() as f64 / 2.0 / 48_000.0 - length).abs() < 0.001);
    assert!(r["result"]["peak"].as_f64().unwrap() <= 1.0);
    let mono: Vec<f32> = mix.iter().step_by(2).copied().collect();
    let hz = pitch(&mono[96_000..]);
    assert!(cents(hz, 440.0).abs() < 20.0, "tuned to {hz}");

    // Live playback gives the same sound as the export.
    p.heard.lock().unwrap().clear();
    p.cmd(json!({"cmd": "transport.play", "position": 0}));
    std::thread::sleep(std::time::Duration::from_millis(100)); // the old position is still 6 s until the next callback
    p.wait(4.0);
    p.cmd(json!({"cmd": "transport.stop"}));
    let heard = p.heard.lock().unwrap().clone();
    let first = mono.iter().position(|s| s.abs() > 1e-2).unwrap();
    let guess = heard.iter().position(|s| s.abs() > 1e-2).unwrap() as i64 - first as i64;
    let gap = |shift: i64| (first..150_000).map(|i| (heard[(i as i64 + shift) as usize] - mono[i]).abs()).fold(0.0f32, f32::max);
    let worst = (guess - 3..=guess + 3).map(gap).fold(f32::MAX, f32::min);
    println!("playback and export differ by {worst} at most");
    assert!(worst < 0.002, "playback and export differ by {worst}");

    // Move the key: A and G# are both outside this scale. The voice changes. The recording does not.
    p.cmd(json!({"cmd": "tune.set", "key": 10, "scale": 4}));
    let (mix, _) = export(&p);
    let mono: Vec<f32> = mix.iter().step_by(2).copied().collect();
    let hz = pitch(&mono[96_000..]);
    let near = [415.30, 466.16].iter().map(|n| cents(hz, *n).abs()).fold(f64::MAX, f64::min);
    assert!(near < 20.0, "after the key change: {hz}");
    assert!(dry == p.take(), "the dry take changed");
}

#[test]
fn step8_headphones_out_stops_and_keeps_the_take() {
    let p = Phone::new("unplug", 1000, 0.0, 1.0, sung(200.0));
    assert_eq!(p.raw(json!({"cmd": "monitor.set", "on": true}))["error"], "monitor_needs_headphones");
    p.cmd(json!({"cmd": "route.set", "name": "wired", "headphones": true, "bluetooth": false, "latencyMs": 20}));
    p.cmd(json!({"cmd": "monitor.set", "on": true}));
    p.cmd(json!({"cmd": "record.start"}));
    p.wait(1.0);
    let s = p.cmd(json!({"cmd": "route.set", "name": "speaker", "headphones": false, "bluetooth": false, "latencyMs": 20}))["state"].clone();
    assert_eq!((&s["recording"], &s["monitor"], &s["notice"]), (&json!(false), &json!(false), &json!("headphones_removed")));
    assert!(s["take"]["seconds"].as_f64().unwrap() >= 1.0);
}

#[test]
fn step9_a_killed_app_keeps_the_take() {
    let mut p = Phone::new("kill", 1000, 0.0, 1.0, sung(200.0));
    p.cmd(json!({"cmd": "record.start"}));
    p.wait(3.0);
    // Freeze the files at this moment, as a force quit does.
    let copy = p.dir.with_extension("killed");
    let _ = std::fs::remove_dir_all(&copy);
    std::fs::create_dir_all(copy.join("audio")).unwrap();
    std::fs::copy(p.dir.join("project.json"), copy.join("project.json")).unwrap();
    for f in std::fs::read_dir(p.dir.join("audio")).unwrap() { let f = f.unwrap(); std::fs::copy(f.path(), copy.join("audio").join(f.file_name())).unwrap(); }
    p.halt();
    let q = Phone::open(copy, 1000, 0.0, 1.0, silent());
    let s = q.cmd(json!({"cmd": "state.get"}))["state"].clone();
    assert_eq!(s["notice"], "take_recovered");
    assert!(s["take"]["seconds"].as_f64().unwrap() > 2.0, "{s}");
}

#[test]
fn audio_that_does_not_run_gives_an_error() {
    let mut p = Phone::new("off", 1000, 0.0, 1.0, silent());
    p.halt();
    assert_eq!(p.raw(json!({"cmd": "record.start"}))["error"], "audio_not_running");
}

#[test]
fn step4_live_tuning_load() {
    let engine = Engine::open(&std::env::temp_dir().join(format!("studio-core-load-{}", std::process::id()))).unwrap();
    engine.command(r#"{"cmd":"route.set","name":"wired","headphones":true}"#);
    engine.command(r#"{"cmd":"monitor.set","on":true}"#);
    let voice = sung(95.0);
    let (mut out, mut worst, mut total) = (vec![0.0f32; 256], 0.0f64, 0.0f64);
    for b in 0..3750 {
        let input: Vec<f32> = (0..128).map(|i| voice(b * 128 + i)).collect();
        let t = std::time::Instant::now();
        engine.process(Some(&input), &mut out);
        let s = t.elapsed().as_secs_f64();
        total += s; worst = worst.max(s);
    }
    println!("live tuning: average {:.1}% of real time, worst 128-frame block {:.2} ms of 2.67 ms", total * 10.0, worst * 1000.0);
}

#[test]
fn playback_stops_on_interruption_and_unplug() {
    let p = Phone::new("pause", 480, 0.0, 1.0, silent());
    let playing = |p: &Phone| { std::thread::sleep(std::time::Duration::from_millis(80)); serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["playing"].clone() };
    p.beat(click, 48_000 * 20, 48_000);
    p.cmd(json!({"cmd": "transport.play", "position": 0}));
    assert_eq!(playing(&p), true);
    p.cmd(json!({"cmd": "record.stop"}));
    assert_eq!(playing(&p), false, "record.stop, as the connector sends at a call");
    p.cmd(json!({"cmd": "route.set", "name": "wired", "headphones": true}));
    p.cmd(json!({"cmd": "transport.play"}));
    assert_eq!(playing(&p), true);
    p.cmd(json!({"cmd": "route.set", "name": "speaker", "headphones": false}));
    assert_eq!(playing(&p), false, "headphones out");
}

#[test]
fn a_measured_delay_stays_with_its_route() {
    let mut p = Phone::new("route", 1777, 0.5, 1.0, silent());
    p.cmd(json!({"cmd": "route.set", "name": "wired", "headphones": true}));
    p.cmd(json!({"cmd": "latency.calibrate"}));
    p.halt();
    let measured = |name: &str| {
        let e = Engine::open(&p.dir).unwrap();
        let r: Value = serde_json::from_str(&e.command(&json!({"cmd": "route.set", "name": name, "headphones": true}).to_string())).unwrap();
        r["state"]["latency"]["measuredMs"].clone()
    };
    assert!(measured("wired").is_f64());
    assert!(measured("other").is_null());
}
