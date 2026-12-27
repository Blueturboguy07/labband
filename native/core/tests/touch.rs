//! From the finger to the sound: pads, loops and keys.
use serde_json::{json, Value};
use studio_core::Engine;

struct Pads { engine: Engine, dir: std::path::PathBuf }
impl Pads {
    fn new(name: &str) -> Self { let dir = std::env::temp_dir().join(format!("studio-touch-{}-{name}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn song(&self, sounds: &[Value]) { let t: Vec<Value> = sounds.iter().enumerate().map(|(i, s)| json!({"id": format!("t{i}"), "vol": 0.7, "pan": 0.5, "sound": s, "silent": false})).collect(); self.say(json!({"cmd": "session.set", "song": {"tracks": t, "beat": 0.5, "beats": 4, "master": 0.70795, "end": 4.0}})); }
    /// The next `ms` of the loudspeaker.
    fn hear(&self, ms: usize) -> Vec<f32> { (0..ms * 48 / 192).flat_map(|_| { let mut o = [0.0f32; 384]; self.engine.process(None, &mut o); o.chunks(2).map(|x| x[0].abs().max(x[1].abs())).collect::<Vec<_>>() }).collect() }
}
impl Drop for Pads { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }
fn kit(name: &str, key: &str) -> Value { json!({"k": "pads", "kit": name, "key": key, "pads": (0..16).map(|i| json!({"voice": i, "trig": 1})).collect::<Vec<_>>()}) }

/// The "Chop" pads began with the rest of their melody: up to 605 ms of silence after the touch.
#[test]
fn every_pad_of_a_kit_sounds_at_the_touch() {
    let p = Pads::new("kits");
    // The kits of web/packs/beats/library.ts.
    for (name, key) in [("Gumdrop Trap", "G Major"), ("Pocket Dub", "A Minor"), ("Lowstep", "F Minor"), ("Festival", "E Minor"), ("Vinyl Soul", "D Minor"), ("Attic Tapes", "C Major"), ("Red Light Drill", "C Minor")] {
        p.song(&[kit(name, key)]);
        for pad in 0..16 {
            assert!(p.engine.touch("t0", 36 + pad, 0.8));
            let y = p.hear(2000);
            let top = y.iter().fold(0.0f32, |a, x| a.max(*x));
            let ms = y.iter().position(|x| *x > top * 0.05).unwrap() / 48;
            assert!(top > 0.1 && ms < 20, "{name}, pad {}: the sound begins after {ms} ms, level {top}", pad + 1);
        }
    }
}

/// A looper pack takes a second on a slow phone. A pad that is ready does not wait for it.
#[test]
fn a_finger_does_not_wait_for_a_command() {
    let p = Pads::new("queue");
    let pack = |n: usize| json!({"k": "loops", "pack": format!("Pack {n}"), "tempo": 97, "key": "A Minor", "genre": "Trap"});
    p.song(&[kit("Lowstep", "F Minor")]);
    p.hear(100);
    std::thread::scope(|s| {
        let work = s.spawn(|| p.song(&[kit("Lowstep", "F Minor"), pack(1), pack(2), pack(3), pack(4), pack(5), pack(6)]));
        std::thread::sleep(std::time::Duration::from_millis(20));
        assert!(p.engine.touch("t0", 36, 0.8));
        assert!(p.hear(8).iter().any(|x| *x > 0.05), "the pad is silent");
        assert!(!work.is_finished(), "the pad waited for the pack");
    });
    // Down and up keep their order, and a phone without sound does not collect touches.
    p.song(&[json!({"k": "keys", "inst": "Neon Saw"})]);
    p.hear(1000);
    for vel in [0.8, 0.0] { assert!(p.engine.touch("t0", 60, vel)) }
    assert!(p.hear(1500)[60_000..].iter().all(|x| *x < 0.001), "the key hangs");
    assert_eq!((0..40).filter(|_| p.engine.touch("t0", 60, 0.0)).count(), 32);
}

#[test]
fn the_tuner_rests_while_nobody_looks() {
    let p = Pads::new("ear");
    let note = |ms: usize| { for b in 0..ms * 48 / 192 { let x: Vec<f32> = (0..192).map(|i| ((b * 192 + i) as f32 * 220.0 / 48_000.0 * std::f32::consts::TAU).sin() * 0.3).collect(); p.engine.process(Some(&x), &mut [0.0; 384]) } serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["tuner"].clone() };
    let near = |v: &Value| v["voiced"] == true && (v["sung"].as_f64().unwrap() - 57.0).abs() < 0.3;
    assert!(near(&note(500)));
    p.say(json!({"cmd": "ear.set", "on": false}));
    assert_eq!(note(200)["voiced"], false);
    p.say(json!({"cmd": "ear.set", "on": true}));
    assert!(near(&note(500)));
}

/// After a fault nobody took the touches of the short way: 16 taps were silent, then all of them sounded at once.
#[test]
fn the_first_tap_after_a_fault_sounds() {
    use std::sync::atomic::Ordering::*;
    let p = Pads::new("fault");
    p.song(&[kit("Lowstep", "F Minor")]);
    // The callback of the phone: silence after a panic. A tap goes the short way, and the command only when that says no.
    let hear = |ms: usize| if p.engine.shared.panicked.load(Acquire) { 0.0 } else { p.hear(ms).into_iter().fold(0.0f32, f32::max) };
    let tap = |note: i32| { for vel in [0.8, 0.0] { if !p.engine.touch("t0", note, vel) { p.say(json!({"cmd": "live.touch", "track": "t0", "note": note, "vel": vel})); } } hear(300) };
    let want = tap(37); hear(3000);
    p.engine.shared.panicked.store(true, Release);
    let taps: Vec<f32> = (0..20).map(|_| { let y = tap(37); hear(3000); y }).collect();
    println!("before {want:.2}, after the fault {taps:.2?}");
    assert!(taps.iter().all(|y| (y / want - 1.0).abs() < 0.05), "{taps:?}");
}

/// The down of a key waited on the short way when the fault came. Its up started the audio part again and passed the down.
#[test]
fn a_key_that_goes_up_after_a_fault_does_not_hang() {
    use std::sync::atomic::Ordering::*;
    let p = Pads::new("hang");
    p.song(&[json!({"k": "keys", "inst": "Neon Saw"})]);
    p.hear(1000);
    assert!(p.engine.touch("t0", 60, 0.8));
    p.engine.shared.panicked.store(true, Release);
    assert!(!p.engine.touch("t0", 60, 0.0));
    p.say(json!({"cmd": "live.touch", "track": "t0", "note": 60, "vel": 0.0}));
    assert!(p.hear(1500)[60_000..].iter().all(|x| *x < 0.001), "the key hangs");
}
