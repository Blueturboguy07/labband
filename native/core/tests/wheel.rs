//! The wheels of a MIDI keyboard: pitch bend and modulation, played and in the song.
use serde_json::{json, Value};
use studio_core::Engine;

const SR: usize = 48_000;
struct Desk { engine: Engine, dir: std::path::PathBuf }
impl Desk {
    fn new(name: &str) -> Self { let dir = std::env::temp_dir().join(format!("studio-wheel-{}-{name}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn song(&self, sound: &Value, hits: Value) { self.say(json!({"cmd": "session.set", "song": {"tracks": [{"id": "k", "vol": 0.7, "pan": 0.5, "sound": sound, "silent": false, "hits": hits}], "beat": 0.5, "beats": 4, "end": 8.0, "master": 0.8, "armed": "k"}})); }
    /// The left side of the next part of the loudspeaker.
    fn hear(&self, seconds: f64) -> Vec<f32> { (0..(seconds * SR as f64) as usize / 192).flat_map(|_| { let mut o = [0.0f32; 384]; self.engine.process(None, &mut o); o.chunks(2).map(|x| x[0]).collect::<Vec<_>>() }).collect() }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }
/// The pitch in semitones over a note, from the best match of the wave with itself.
fn pitch(x: &[f32], note: f64) -> f64 {
    let hz = 440.0 * ((note - 69.0) / 12.0).exp2(); let period = SR as f64 / hz; let n = 4800.min(x.len() / 2);
    let fit = |lag: usize| -> f64 { let (a, b) = (&x[..n], &x[lag..lag + n]); let (mut ab, mut bb) = (0.0f64, 1e-12f64); for (p, q) in a.iter().zip(b) { ab += (*p as f64) * (*q as f64); bb += (*q as f64).powi(2) } ab / bb.sqrt() };
    // Eight periods: the result is exact to some cents.
    let one = ((period * 0.75) as usize..(period * 1.33) as usize).max_by(|a, b| fit(*a).total_cmp(&fit(*b))).unwrap();
    let many = (one * 8 - 12..one * 8 + 13).max_by(|a, b| fit(*a).total_cmp(&fit(*b))).unwrap();
    12.0 * (period * 8.0 / many as f64).log2()
}
const BEND: i32 = -1;
const WHEEL: i32 = -2;

#[test]
fn the_wheel_bends_each_kind_of_sound_by_two_semitones() {
    // One instrument for each way to make a tone: hammers, strings, waves, a plain wave, bells, a boom.
    for inst in ["Studio Grand", "guitar", "house bass", "Saw", "Electric Keys", "sub"] {
        let d = Desk::new("bend");
        d.song(&json!({"k": "keys", "inst": inst}), json!([]));
        d.hear(0.1);
        let at = |d: &Desk| { d.hear(0.15); pitch(&d.hear(0.25), 57.0) };
        assert!(d.engine.touch("k", 57, 0.8));
        let plain = at(&d);
        assert!(d.engine.touch("k", BEND, 3.0));
        let up = at(&d) - plain;
        assert!(d.engine.touch("k", BEND, 1.0));
        let down = at(&d) - plain;
        assert!(d.engine.touch("k", BEND, 0.0));
        let back = at(&d) - plain;
        assert!((up - 2.0).abs() < 0.12 && (down + 2.0).abs() < 0.12 && back.abs() < 0.12, "{inst}: up {up:.2}, down {down:.2}, back {back:.2}");
    }
}

#[test]
fn a_moving_wheel_makes_no_click() {
    for inst in ["Studio Grand", "guitar", "Saw"] {
        let step = |bent: bool| {
            let d = Desk::new("click");
            d.song(&json!({"k": "keys", "inst": inst}), json!([]));
            d.hear(0.1);
            d.engine.touch("k", 45, 0.8);
            d.hear(0.2);
            let mut out = vec![];
            for i in 0..60 { if bent { d.engine.touch("k", BEND, 2.0 + (i as f32 * 0.2).sin()); } out.extend(d.hear(0.01)) }
            // The second difference shows a corner in the wave.
            out.windows(3).map(|w| (w[0] - 2.0 * w[1] + w[2]).abs()).fold(0.0f32, f32::max)
        };
        let (still, moved) = (step(false), step(true));
        assert!(moved < still * 1.6 + 0.004, "{inst}: {still:.4} without the wheel, {moved:.4} with it");
    }
}

#[test]
fn the_modulation_wheel_makes_a_vibrato() {
    let d = Desk::new("vibrato");
    d.song(&json!({"k": "keys", "inst": "Sine"}), json!([]));
    d.hear(0.1);
    d.engine.touch("k", 81, 0.8);
    d.hear(0.2);
    let far = |d: &Desk| { let p: Vec<f64> = (0..12).map(|_| pitch(&d.hear(0.04), 81.0)).collect(); p.iter().fold(f64::MIN, |a, x| a.max(*x)) - p.iter().fold(f64::MAX, |a, x| a.min(*x)) };
    let still = far(&d);
    d.engine.touch("k", WHEEL, 3.0);
    let moved = far(&d);
    d.engine.touch("k", WHEEL, 2.0);
    d.hear(0.1);
    let after = far(&d);
    assert!(still < 0.1 && (0.6..1.2).contains(&moved) && after < 0.1, "{still:.2} {moved:.2} {after:.2}");
}

#[test]
fn a_song_without_wheels_is_bit_for_bit_as_before_and_one_with_them_bends() {
    let render = |hits: Value, from: f64| {
        let d = Desk::new("song");
        d.song(&json!({"k": "keys", "inst": "Saw"}), hits);
        d.say(json!({"cmd": "transport.play", "at": from}));
        d.hear(2.0)
    };
    let note = json!([0.5, 3.0, 57, 0.8]);
    let (plain, zero) = (render(json!([note]), 0.0), render(json!([[0.4, 0.001, BEND, 2.0], [0.4, 0.001, WHEEL, 2.0], note]), 0.0));
    assert!(plain == zero, "wheels at rest change nothing");
    let up = render(json!([note, [1.0, 0.001, BEND, 3.0], [1.5, 0.001, BEND, 2.0]]), 0.0);
    let at = |x: &[f32], s: f64| pitch(&x[(s * SR as f64) as usize..][..SR / 5], 57.0);
    let base = at(&plain, 0.7);
    assert!((at(&up, 0.7) - base).abs() < 0.1 && (at(&up, 1.2) - base - 2.0).abs() < 0.1 && (at(&up, 1.7) - base).abs() < 0.1);
    // Play begins behind the turn of the wheel: the next note is bent too.
    let late = render(json!([[0.2, 0.001, BEND, 3.0], [1.0, 2.0, 57, 0.8]]), 0.8);
    assert!((at(&late, 0.5) - base - 2.0).abs() < 0.1, "{}", at(&late, 0.5) - base);
}

#[test]
fn stop_and_undo_bring_the_wheel_of_the_song_to_rest() {
    let d = Desk::new("rest");
    let saw = json!({"k": "keys", "inst": "Saw"});
    let bent = json!([[0.0, 0.001, BEND, 3.0], [0.0, 0.5, 40, 0.8]]);
    d.song(&saw, bent.clone());
    d.say(json!({"cmd": "transport.play", "at": 0.0}));
    d.hear(1.0);
    d.say(json!({"cmd": "transport.stop"}));
    d.hear(1.0);
    d.engine.touch("k", 57, 0.8);
    d.hear(0.1);
    assert!(pitch(&d.hear(0.25), 57.0).abs() < 0.12, "after Stop the keys sound as they are");
    d.engine.touch("k", 57, 0.0);
    d.hear(0.5);
    d.say(json!({"cmd": "transport.play", "at": 0.0}));
    d.hear(1.0);
    d.song(&saw, json!([[0.0, 0.5, 40, 0.8]]));
    d.hear(0.1);
    d.engine.touch("k", 57, 0.8);
    d.hear(0.1);
    assert!(pitch(&d.hear(0.25), 57.0).abs() < 0.12, "the wheel went out of the song while it played");
}
