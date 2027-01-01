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

/// The Voice Trainer and the tuner: a tone under 80 Hz was not there or a high note, and a tone over C6 came one octave low.
#[test]
fn deep_and_high_tones_have_their_own_note() {
    for block in [256usize, 4096] {
        for hz in [41.2f32, 55.0, 65.4, 73.4, 77.8, 82.4, 110.0, 440.0, 1046.5, 1174.7, 1318.5] {
            let mut ear = studio_core::pitch::WideEar::new();
            // Six partials and a little breath, like a voice.
            let mut seed = 7u32;
            let x: Vec<f32> = (0..48_000).map(|i| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (1..=6).map(|k| (i as f32 * hz * k as f32 / 48_000.0).fract()).zip(1..).map(|(turn, k)| (turn * std::f32::consts::TAU).sin() * 0.15 / (k * k) as f32).sum::<f32>() + (seed >> 16) as f32 / 65_536.0 * 0.01
            }).collect();
            let want = 69.0 + 12.0 * (hz / 440.0).log2();
            let all: Vec<_> = x.chunks(block).map(|b| ear.hear(b)).collect();
            for (sung, target, voiced) in &all[all.len() / 3..] { assert!(*voiced && (sung - want).abs() < 0.1 && (target - want).abs() < 0.6, "{hz} Hz, blocks of {block}: {sung} and not {want}, {voiced}") }
        }
    }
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

/// The white line in the wave of a pad: where its newest sound is, and how much of the cut one second takes.
#[test]
fn the_place_of_the_sound_of_a_pad() {
    let p = Pads::new("place");
    let raw = p.dir.join("raw");
    std::fs::write(&raw, (0..4 * 48_000).flat_map(|i| ((i as f32 * 0.03).sin() * 0.3).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
    let clip = p.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "Tone"}))["clip"].clone();
    let pad = |more: Value| { let mut v = json!({"clip": clip, "from": 0, "to": 1, "trig": 0, "group": 0, "law": 63}); v.as_object_mut().unwrap().extend(more.as_object().unwrap().clone()); v };
    p.song(&[json!({"k": "pads", "pads": [
        pad(json!({})), pad(json!({"trig": 1})), pad(json!({"from": 0.25, "to": 0.75, "back": true})), pad(json!({"trig": 2, "to": 0.25})),
        pad(json!({"knobs": [0.7, 0.5, 1.0, 0.0, 0.2, 0.5]})), pad(json!({"group": 1})), pad(json!({"group": 1}))]})]);
    let seen = || serde_json::from_str::<Value>(&p.engine.poll()).unwrap()["pad"].clone();
    let at = |note: i32, place: f64, pace: f64| { let v = seen(); assert!(v[0] == note && (v[1].as_f64().unwrap() - place).abs() < 0.002 && (v[2].as_f64().unwrap() - pace).abs() < 1e-4, "{v}, not {place} and {pace}") };
    let watch = |note: Option<i32>| { p.say(match note { Some(n) => json!({"cmd": "pad.watch", "track": "t0", "note": n}), None => json!({"cmd": "pad.watch"}) }); };
    let tap = |note: i32, vel: f32| { assert!(p.engine.touch("t0", note, vel)) };

    // Nobody looks: nothing is told. Then a held pad, and its up.
    tap(36, 0.8); p.hear(500); assert!(seen().is_null());
    watch(Some(36)); p.hear(500); at(36, 0.25, 0.25);
    // The same pad again starts at 0.
    let start = || seen()[3].as_u64().unwrap();
    let one = start(); p.hear(200); assert_eq!(start(), one, "the same sound has the same number");
    tap(36, 0.0); tap(36, 0.8); p.hear(100); at(36, 0.025, 0.25); assert_eq!(start(), one + 1);
    tap(36, 0.0); p.hear(300); assert!(seen().is_null(), "{}", seen());
    // Another pad says nothing about this one.
    tap(37, 0.8); p.hear(100); assert!(seen().is_null());
    // To the end after a short tap.
    tap(37, 0.0); watch(Some(37)); p.hear(900); at(37, 0.25, 0.25); p.hear(2900); at(37, 0.975, 0.25); p.hear(200); assert!(seen().is_null());
    // Between the marks, also backwards: the part of the cut that is over. Twice as fast 12 semitones up.
    watch(Some(38)); tap(38, 0.8); p.hear(1000); at(38, 0.5, 0.5); tap(38, 0.0); p.hear(500);
    watch(Some(40)); tap(40, 0.8); p.hear(1000); at(40, 0.5, 0.5); tap(40, 0.0); p.hear(500);
    // A loop goes around.
    watch(Some(39)); tap(39, 0.8); p.hear(500); let round = start(); p.hear(2000); at(39, 0.5, 1.0); assert_eq!(start(), round + 2); tap(39, 0.0); p.hear(500); assert!(seen().is_null());
    // Another pad of the group stops it.
    watch(Some(41)); tap(41, 0.8); p.hear(500); at(41, 0.125, 0.25); tap(42, 0.8); p.hear(500); assert!(seen().is_null());
    // A note of the song too, until Stop.
    let mut song = json!({"tracks": [{"id": "t0", "vol": 0.7, "pan": 0.5, "sound": {"k": "pads", "pads": [pad(json!({"trig": 1}))]}, "silent": false, "hits": [[1.0, 0.1, 36, 0.8]]}], "beat": 0.5, "beats": 4, "master": 0.70795, "end": 8.0});
    p.say(json!({"cmd": "session.set", "song": song})); watch(Some(36));
    p.say(json!({"cmd": "transport.play", "at": 0})); p.hear(900); assert!(seen().is_null());
    p.hear(1100); at(36, 0.25, 0.25);
    p.say(json!({"cmd": "transport.stop"})); p.hear(300); assert!(seen().is_null());
    // The page is closed.
    song["end"] = json!(9.0); p.say(json!({"cmd": "session.set", "song": song}));
    tap(36, 0.8); watch(None); p.hear(100); assert!(seen().is_null());
}
