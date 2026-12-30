//! The finished sound of a track must be the sound that its notes and effects make, and nobody may hear the change from one to the other.
use serde_json::{json, Value};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering::*};
use std::time::{Duration, Instant};
use studio_core::Engine;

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

struct Phone { engine: Engine, dir: PathBuf }
impl Phone {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-print-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Self { engine: Engine::open(&dir).unwrap(), dir }
    }
    fn cmd(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} -> {r}"); r["result"].clone() }
    /// 6 s of a voice that sings, with a pause.
    fn voice(&self) -> String {
        let path = self.dir.join("in.f32");
        let mut phase = 0.0f32;
        let bytes: Vec<u8> = (0..48_000 * 6).flat_map(|i| {
            let t = i as f32 / 48_000.0;
            let hz = [220.0, 262.0, 0.0, 330.0, 294.0, 224.0][t as usize % 6];
            phase = (phase + hz / 48_000.0).fract();
            let e = ((t % 1.0) * 40.0).min(1.0).min((1.0 - t % 1.0) * 20.0);
            (if hz > 0.0 { (1..9).map(|k| (phase * k as f32 * std::f32::consts::TAU).sin() / k as f32).sum::<f32>() * 0.2 * e } else { 0.0 }).to_le_bytes()
        }).collect();
        std::fs::write(&path, bytes).unwrap();
        self.cmd(json!({"cmd": "clip.import", "path": path, "rate": 48_000, "channels": 1, "name": "Voice"}))["clip"].as_str().unwrap().into()
    }
    fn set(&self, song: &Value) { self.cmd(json!({"cmd": "session.set", "song": song})); }
    fn hear(&self, seconds: f64) -> Vec<f32> {
        let mut all = vec![];
        let (mic, mut out) = ([0.0f32; 256], [0.0f32; 512]);
        for _ in 0..(seconds * 187.5) as usize { IN_CALLBACK.with(|c| c.set(true)); self.engine.process(Some(&mic), &mut out); IN_CALLBACK.with(|c| c.set(false)); all.extend(out) }
        all
    }
    fn play(&self, at: f64) { self.cmd(json!({"cmd": "transport.play", "at": at})); }
    fn stop(&self) { self.cmd(json!({"cmd": "transport.stop"})); self.hear(0.1); }
    fn prints(&self) -> Value { self.cmd(json!({"cmd": "print.state"})) }
    /// Waits until all finished sounds are there. Gives how many play.
    fn ready(&self) -> u64 {
        let limit = Instant::now() + Duration::from_secs(60);
        loop {
            let p = self.prints();
            if p["waiting"] == 0 { return p["used"].as_u64().unwrap() }
            assert!(Instant::now() < limit, "{p}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}
impl Drop for Phone { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); assert_eq!(BAD_ALLOCS.load(Relaxed), 0, "memory work in the audio callback"); } }

fn song(clip: &str) -> Value {
    let audio = |at: f64| json!([{"clip": clip, "at": at, "dur": 2.5, "from": 0.2, "gain": -3.0, "rise": 0.05}, {"clip": clip, "at": at + 3.0, "dur": 2.0, "from": 3.1, "speed": 1.2, "semis": 2.0}]);
    json!({"beat": 0.5, "beats": 4, "master": 0.6, "end": 8.0, "armed": "plain", "tracks": [
        {"id": "plain", "vol": 0.5, "audio": audio(0.0)},
        {"id": "tuned", "vol": 0.6, "pan": 0.3, "audio": audio(0.5), "pitch": {"key": 9, "scale": "Minor", "amount": 1, "effect": "Classic", "harmony": 1}, "fx": [{"name": "DIGI Comp", "v": [1, 69, -25.3, 4, 6]}, {"name": "Studio Reverb", "v": [35, 50, 50]}]},
        {"id": "moving", "vol": 0.6, "audio": audio(1.0), "volume": [[0, 0.2], [4, 0.8]], "pans": [[0, 0.1], [6, 0.9]], "blend": 0.8, "blends": [[1, 0.2], [3, 1.0]],
            "fx": [{"name": "ST Chorus", "v": [2.0, 50, 50]}, {"name": "Graphic EQ", "v": [0, 0, 0, 0, 0, 0, 0, 0], "auto": [{"i": 2, "min": -15, "max": 15, "points": [[0, 0.1], [2, 0.9], [2, 0.3], [5, 1.0]]}]}]},
        {"id": "keys", "vol": 0.6, "sound": {"k": "keys", "inst": "Studio Grand"}, "hits": [[0.25, 0.5, 60, 0.8], [1.0, 1.5, 64, 0.7], [4.0, 0.5, 67, 0.9]], "fx": [{"name": "D-Delay", "v": [0.011, 35, 500, 2000, 70, 13, 0]}]},
        {"id": "quiet", "vol": 0.6, "silent": true, "audio": audio(0.0), "fx": [{"name": "Studio Reverb", "v": [35, 50, 50]}]},
    ]})
}
fn worst(a: &[f32], b: &[f32]) -> f32 { a.iter().zip(b).fold(0.0, |w, (x, y)| w.max((x - y).abs())) }
/// The largest change of direction from one sample to the next: a click shows up here.
fn edge(x: &[f32]) -> f32 { let l: Vec<f32> = x.iter().step_by(2).copied().collect(); l.windows(3).fold(0.0, |w, v| w.max((v[2] - 2.0 * v[1] + v[0]).abs())) }

#[test]
fn the_finished_sound_is_the_same_number_by_number() {
    let (a, b) = (Phone::new("a"), Phone::new("b"));
    a.set(&song(&a.voice())); a.play(0.0);
    let live = a.hear(9.0);
    assert_eq!(a.prints()["used"], 0);
    let voice = b.voice();
    b.set(&song(&voice));
    b.cmd(json!({"cmd": "print.state", "now": true}));
    assert_eq!(b.ready(), 4);
    b.play(0.0);
    let made = b.hear(9.0);
    assert!(live.iter().any(|x| x.abs() > 0.1));
    assert!(worst(&live, &made) < 4e-6, "{}", worst(&live, &made));
    // The fader, the pan and the mute are not in the finished sound: they work at once. (A new phone for the live sound: the waves of a chorus go on from start to start.)
    let c = Phone::new("c");
    let other = |clip: &str| { let mut s = song(clip); s["tracks"][1]["vol"] = json!(0.3); s["tracks"][2]["pan"] = json!(0.9); s["tracks"][2]["pans"] = json!([]); s["tracks"][3]["silent"] = json!(true); s };
    b.stop(); b.set(&other(&voice)); b.hear(0.5); b.play(0.0);
    c.set(&other(&c.voice())); c.play(0.0);
    assert_eq!((b.prints()["used"].as_u64(), b.prints()["waiting"].as_u64()), (Some(4), Some(0)));
    let (live, made) = (c.hear(9.0), b.hear(9.0));
    // The fader glides to its new place (-94 dB).
    assert!(worst(&live, &made) < 2e-5, "{}", worst(&live, &made));
}

#[test]
fn an_edit_is_heard_at_once_and_nothing_clicks() {
    let p = Phone::new("edit");
    let clip = p.voice();
    let mut s = song(&clip);
    s["tracks"].as_array_mut().unwrap().truncate(2);
    s["tracks"][0]["silent"] = json!(true);
    // Only one long tone.
    s["tracks"][1]["audio"] = json!([{"clip": clip, "at": 0, "dur": 5.9}]);
    s["tracks"][1]["fx"] = json!([{"name": "Gain", "v": [0]}, {"name": "Studio Reverb", "v": [35, 50, 50]}]);
    s["tracks"][1]["pitch"] = Value::Null;
    p.set(&s);
    p.cmd(json!({"cmd": "print.state", "now": true}));
    assert_eq!(p.ready(), 1);
    p.play(0.0);
    p.hear(0.512);
    // The user opens the track. For 3 s its echoes get ready, then it plays live. Nothing changes for the ear.
    s["armed"] = json!("tuned"); p.set(&s);
    assert_eq!(p.prints()["used"], 0);
    let open = p.hear(4.0);
    p.stop(); s["armed"] = json!("plain"); p.set(&s); assert_eq!(p.prints()["used"], 1);
    p.play(0.512);
    let same = p.hear(4.0);
    let calm = edge(&same);
    // At its start the second one has no echo of the sound before. After 3 s the slow waves in the reverb have another place than in the finished sound, as after each start.
    assert_eq!(worst(&open[48_000..280_000], &same[48_000..280_000]), 0.0);
    assert!(worst(&open[280_000..], &same[280_000..]) < 0.05);
    assert!(edge(&open) < calm * 1.3, "{} {calm}", edge(&open));
    // An edit of the effects while the finished sound plays: 20 ms later the new setting is there.
    p.stop(); p.play(0.3); p.hear(0.2);
    s["tracks"][1]["fx"][0]["v"] = json!([-60]); s["tracks"][1]["fx"][1]["on"] = json!(false); p.set(&s);
    let edited = p.hear(0.3);
    let level = |x: &[f32]| x.iter().fold(0.0f32, |a, y| a.max(y.abs()));
    assert!(level(&edited[4800..]) < level(&same) * 0.02, "{} {}", level(&edited[4800..]), level(&same));
    assert!(edge(&edited) < calm * 1.3, "{} {calm}", edge(&edited));
}

#[test]
fn a_frozen_track_plays_its_finished_sound() {
    let p = Phone::new("frozen");
    let mut s = song(&p.voice());
    p.set(&s);
    assert_eq!((p.prints()["used"].as_u64(), p.prints()["waiting"].as_u64()), (Some(0), Some(0)), "a phone that is fast enough makes nothing");
    s["tracks"][0]["frozen"] = json!(true); s["tracks"][3]["frozen"] = json!(true); s["cycle"] = json!([0, 4]);
    p.set(&s);
    assert_eq!(p.ready(), 2);
    s["tracks"][3]["frozen"] = json!(false); p.set(&s);
    assert_eq!(p.prints()["used"], 1);
    // The next start of the app finds them.
    let (dir, last) = (p.dir.clone(), s);
    let q = Phone { engine: Engine::open(&dir).unwrap(), dir };
    q.set(&last);
    assert_eq!((q.prints()["used"].as_u64(), q.prints()["waiting"].as_u64()), (Some(1), Some(0)));
}

/// Three frozen tracks and room for two: the app can say it, and when one is unfrozen the third one gets its room at once.
#[test]
fn a_frozen_track_without_room_is_told_and_tries_again() {
    let p = Phone::new("room");
    let c = p.voice();
    let set = |frozen: &[bool], from: usize| p.set(&json!({"beat": 0.5, "beats": 4, "end": 5.0, "tracks": frozen.iter().enumerate().skip(from).map(|(i, f)| json!({"id": format!("t{i}"), "vol": 0.5, "frozen": f, "audio": [{"clip": c, "at": 0, "dur": 5}], "fx": [{"name": "Gain", "v": [-(i as f64)]}]})).collect::<Vec<_>>()}));
    let told = || serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["refused"].clone();
    // The pause of 1 s takes no room.
    p.cmd(json!({"cmd": "print.state", "room": 48_000 * 8 * 11}));
    set(&[true, true, false], 0); assert_eq!((p.ready(), told()), (2, json!(0)));
    set(&[true, true, true], 0); assert_eq!((p.ready(), told()), (2, json!(1)), "no room for the third one");
    set(&[true, true, true], 0); assert_eq!((p.ready(), told()), (2, json!(1)), "it does not try again and again");
    // The finished sound of the first one is still there, but now the third one takes its room.
    set(&[false, true, true], 0); p.ready(); set(&[false, true, true], 1);
    assert_eq!((p.prints()["used"].clone(), p.prints()["waiting"].clone(), told()), (json!(2), json!(0), json!(1)), "the free room is for the third one");
}

#[test]
fn a_finished_sound_keeps_the_first_word_of_a_tuned_track() {
    // The tuner is about 30 ms late. A sound that begins with the song must not lose its start.
    let start = |frozen: bool| {
        let p = Phone::new(if frozen { "first-f" } else { "first" });
        let clip = p.voice();
        p.set(&json!({"beat": 0.5, "beats": 4, "master": 0.6, "end": 4.0, "tracks": [{"id": "t", "vol": 0.6, "frozen": frozen, "audio": [{"clip": clip, "at": 0, "dur": 3.0, "from": 0.2}], "pitch": {"key": 9, "scale": "Minor", "amount": 1, "effect": "Classic", "harmony": 1}}]}));
        assert_eq!(p.ready(), frozen as u64);
        p.play(0.0); p.hear(0.03)
    };
    let (live, made) = (start(false), start(true));
    assert!(live.iter().any(|x| x.abs() > 0.05));
    // Each start of the song has a ramp of a few ms.
    assert!(worst(&live[960..], &made[960..]) < 0.01, "{}", worst(&live[960..], &made[960..]));
}

#[test]
fn a_phone_that_is_too_slow_gets_finished_sounds_by_itself() {
    let p = Phone::new("slow");
    p.set(&song(&p.voice()));
    p.play(0.0); p.hear(1.0); p.engine.poll();
    assert_eq!(p.prints()["heavy"], false);
    // The connector leaves blocks out, because they came too late.
    for _ in 0..6 { p.engine.hear(&[0.0; 256]) }
    p.engine.poll();
    assert_eq!(p.ready(), 4);
    // Another song starts from new.
    let mut s = song(&p.voice()); for t in s["tracks"].as_array_mut().unwrap() { t["id"] = json!(format!("{}2", t["id"])) }
    p.set(&s);
    assert_eq!((p.prints()["heavy"].as_bool(), p.prints()["waiting"].as_u64()), (Some(false), Some(0)));
}
