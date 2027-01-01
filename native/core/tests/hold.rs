//! Play from the middle of a long note: it goes on there, as if the song had played from its start. Before, it was silent until the next note.
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
use studio_core::Engine;

const SR: usize = 48_000;
struct Desk { engine: Engine, dir: std::path::PathBuf }
impl Desk {
    fn new() -> Self { static COUNT: AtomicU32 = AtomicU32::new(0); let dir = std::env::temp_dir().join(format!("studio-hold-{}-{}", std::process::id(), COUNT.fetch_add(1, Relaxed))); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn song(&self, sound: &Value, hits: Value, cycle: Value) { self.say(json!({"cmd": "session.set", "song": {"tracks": [{"id": "k", "vol": 0.7, "pan": 0.5, "sound": sound, "silent": false, "hits": hits}], "beat": 0.5, "beats": 4, "end": 60.0, "master": 0.8, "armed": "", "cycle": cycle}})); }
    /// The left side of the next part of the loudspeaker.
    fn hear(&self, seconds: f64) -> Vec<f32> { (0..(seconds * SR as f64) as usize / 192).flat_map(|_| { let mut o = [0.0f32; 384]; self.engine.process(None, &mut o); o.chunks(2).map(|x| x[0]).collect::<Vec<_>>() }).collect() }
    fn play(&self, at: f64) { self.say(json!({"cmd": "transport.play", "at": at})); }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }
fn db(x: &[f32]) -> f32 { 10.0 * (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).max(1e-12).log10() }
/// The largest corner in the wave: a click shows up here.
fn corner(x: &[f32]) -> f32 { x.windows(3).map(|w| (w[0] - 2.0 * w[1] + w[2]).abs()).fold(0.0, f32::max) }
fn keys(inst: &str) -> Value { json!({"k": "keys", "inst": inst}) }
/// The song from `from` on, `seconds` long.
fn run(sound: &Value, hits: &Value, from: f64, seconds: f64) -> Vec<f32> { let d = Desk::new(); d.song(sound, hits.clone(), json!(null)); d.hear(0.1); d.play(from); d.hear(seconds) }
fn part(x: &[f32], a: f64, b: f64) -> &[f32] { &x[(a * SR as f64) as usize..(b * SR as f64) as usize] }

#[test]
fn a_long_note_goes_on_from_the_middle() {
    // One instrument for each way to make a tone: hammers, strings, waves, slow waves, a plain wave, bells, a boom.
    for inst in ["Studio Grand", "guitar", "house bass", "Cello Bed", "Saw", "Electric Keys", "Glass 808"] {
        let (sound, hits) = (keys(inst), json!([[0.5, 3.0, 45, 0.8], [5.0, 0.5, 45, 0.8]]));
        let (whole, late) = (run(&sound, &hits, 0.0, 5.0), run(&sound, &hits, 1.5, 3.5));
        for (a, b) in [(1.55, 1.75), (2.5, 3.0), (3.3, 3.48)] {
            let (x, y) = (db(part(&whole, a, b)), db(part(&late, a - 1.5, b - 1.5)));
            assert!((x - y).abs() < 2.0, "{inst} at {a} s: {x:.1} dB from the start, {y:.1} dB from the middle");
        }
        let (x, y) = (db(part(&whole, 4.7, 4.95)), db(part(&late, 3.2, 3.45)));
        assert!((x - y).abs() < 4.0 || x.max(y) < -70.0, "{inst} ends at its end: {x:.1} and {y:.1} dB");
        let (x, y) = (corner(part(&whole, 1.4, 1.8)), corner(part(&late, 0.0, 0.3)));
        assert!(y < x * 1.5 + 0.002, "{inst} begins with a click: {y:.4}, and its own wave has {x:.4}");
    }
}

#[test]
fn hits_stay_silent_and_held_pads_and_loops_go_on() {
    let pads = |trig: u8| json!({"k": "pads", "kit": "Festival", "key": "E Minor", "pads": (0..16).map(|i| json!({"voice": i, "trig": trig})).collect::<Vec<_>>()});
    let hits = json!([[0.0, 6.0, 41, 0.9]]);
    let (one, drum) = (run(&pads(1), &hits, 0.1, 0.3), run(&json!({"k": "drums", "kit": "808"}), &json!([[0.0, 6.0, 0, 0.9]]), 0.1, 0.3));
    assert!(db(&one) < -100.0 && db(&drum) < -100.0, "a hit does not begin in its middle");
    let looped = json!({"k": "loops", "pack": "Night Bus Garage", "tempo": 120, "key": "D Minor", "genre": "House"});
    for (what, sound, hits) in [("a pad that repeats", pads(2), hits), ("a loop", looped, json!([[0.0, 6.0, 36, 1.0]]))] {
        let (x, y) = (run(&sound, &hits, 0.0, 4.0), run(&sound, &hits, 2.0, 2.0));
        let (x, y) = (db(part(&x, 2.1, 4.0)), db(part(&y, 0.1, 2.0)));
        assert!(x > -60.0 && (x - y).abs() < 1.0, "{what}: {x:.1} dB from the start, {y:.1} dB from the middle");
    }
}

#[test]
fn a_bass_with_one_voice_plays_only_its_last_note() {
    let hits = json!([[0.0, 6.0, 40, 0.8], [1.0, 1.0, 45, 0.8]]);
    // At 2.5 s the second note is over, and it took the voice of the first one.
    for from in [1.5, 2.5] {
        let (x, y) = (run(&keys("house bass"), &hits, 0.0, 4.0), run(&keys("house bass"), &hits, from, 1.0));
        let (x, y) = (db(part(&x, from + 0.1, from + 0.4)), db(part(&y, 0.1, 0.4)));
        assert!((x - y).abs() < 2.0 || x.max(y) < -70.0, "{from}: {x:.1} and {y:.1} dB");
    }
}

#[test]
fn a_note_that_is_longer_than_the_cycle_sounds_in_each_round() {
    let d = Desk::new();
    d.song(&keys("Saw"), json!([[0.0, 8.0, 57, 0.8]]), json!([2.0, 4.0]));
    d.hear(0.1); d.play(2.0);
    let x = d.hear(20.0);
    let all: Vec<f32> = (1..99).map(|i| db(part(&x, i as f64 * 0.2, i as f64 * 0.2 + 0.1))).collect();
    let (low, high) = all.iter().fold((f32::MAX, f32::MIN), |(a, b), v| (a.min(*v), b.max(*v)));
    assert!(high - low < 1.0, "{low:.1} to {high:.1} dB");
}

#[test]
fn an_edit_while_the_song_plays_starts_nothing_again() {
    let play = |edit: bool| {
        let d = Desk::new();
        d.song(&keys("Studio Grand"), json!([[0.0, 4.0, 57, 0.8]]), json!(null));
        d.hear(0.1); d.play(0.0);
        let mut x = d.hear(1.0);
        if edit { d.song(&keys("Studio Grand"), json!([[0.0, 4.0, 57, 0.8], [0.5, 2.0, 64, 0.8], [30.0, 1.0, 60, 0.8]]), json!(null)) }
        x.extend(d.hear(1.0)); x
    };
    assert!(play(false) == play(true), "the same sound, bit for bit");
}
