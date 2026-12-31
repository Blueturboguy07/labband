//! Retune: one note of a voice has another pitch. Its neighbors, the fades of the region and a cut in the note stay as they were, and the loudspeaker, a frozen track and the file have one sound.
use serde_json::{json, Value};
use studio_core::Engine;

const SR: usize = 48_000;
/// What was sung, in seconds and as MIDI numbers: two notes are off.
const LINE: [(f64, f64, f64); 5] = [(0.2, 0.8, 56.77), (1.0, 0.7, 60.0), (1.9, 0.9, 64.35), (2.8, 0.6, 62.0), (3.7, 0.9, 57.0)];

struct Desk { engine: Engine, dir: std::path::PathBuf }
impl Desk {
    fn new(name: &str) -> Self { let dir = std::env::temp_dir().join(format!("studio-retune-{name}-{}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn voice(&self) -> String {
        let (path, mut phase) = (self.dir.join("in.f32"), 0.0f64);
        let bytes: Vec<u8> = (0..SR * 5).flat_map(|i| {
            let t = i as f64 / SR as f64;
            let n = LINE.iter().find(|n| t >= n.0 && t < n.0 + n.1);
            if let Some(n) = n { phase = (phase + 440.0 * ((n.2 - 69.0) / 12.0).exp2() / SR as f64).fract() }
            let e = n.map_or(0.0, |n| ((t - n.0) * 60.0).min((n.0 + n.1 - t) * 60.0).min(1.0));
            ((1..9).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / k as f64).sum::<f64>() * 0.2 * e) as f32
        }.to_le_bytes()).collect();
        std::fs::write(&path, bytes).unwrap();
        self.say(json!({"cmd": "clip.import", "path": path, "rate": SR, "channels": 1, "name": "x"}))["clip"].as_str().unwrap().into()
    }
    fn set(&self, audio: &Value, frozen: bool) { self.say(json!({"cmd": "session.set", "song": {"tracks": [{"id": "t", "vol": 0.6, "audio": audio, "frozen": frozen}], "beat": 0.5, "beats": 4, "master": 0.6, "end": 5.0}})); }
    /// The left side of the song as a file.
    fn export(&self, audio: &Value) -> Vec<f32> {
        self.set(audio, false);
        let r = self.say(json!({"cmd": "export.render", "name": "Test"}));
        std::fs::read(r["path"].as_str().unwrap()).unwrap()[44..].chunks_exact(6).map(|f| (i32::from_le_bytes([0, f[0], f[1], f[2]]) >> 8) as f32 / 8_388_607.0).collect()
    }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

/// The pitch between two places (s): how far the first tone turns against a guess.
fn pitch(x: &[f32], from: f64, to: f64, guess: f64) -> f64 {
    let (hz, a, b) = (440.0 * ((guess - 69.0) / 12.0).exp2(), (from * SR as f64) as usize, (to * SR as f64) as usize);
    let turn = |at: usize| { let n = (SR as f64 / hz * 6.0) as usize; let (mut re, mut im) = (0.0, 0.0); for i in at..at + n { let (w, p) = (0.5 - 0.5 * ((i - at) as f64 / n as f64 * std::f64::consts::TAU).cos(), i as f64 / SR as f64 * hz * std::f64::consts::TAU); re += x[i] as f64 * p.cos() * w; im -= x[i] as f64 * p.sin() * w } im.atan2(re) };
    let (mut sum, mut old, mut n) = (0.0, turn(a), 0);
    for at in (a + 240..b).step_by(240) { let now = turn(at); let d = now - old; sum += d - (d / std::f64::consts::TAU).round() * std::f64::consts::TAU; old = now; n += 240 }
    69.0 + 12.0 * ((hz + sum / std::f64::consts::TAU / (n as f64 / SR as f64)) / 440.0).log2()
}
fn far(a: &[f32], b: &[f32], from: f64, to: f64) -> f32 { let r = (from * SR as f64) as usize..((to * SR as f64) as usize).min(a.len()); a[r.clone()].iter().zip(&b[r]).fold(0.0, |m, (x, y)| m.max((x - y).abs())) }
/// The second note a semitone higher, as `tuned` in web/spec.ts writes it.
fn moved(clip: &str, back: bool) -> Value {
    let p = |a: f64, b: f64, more: f64, semis: f64, rise: f64, fall: f64| json!({"clip": clip, "at": if back { 5.0 - b - more } else { a }, "dur": b - a + more, "from": a, "semis": semis, "rise": if back { fall } else { rise }, "fall": if back { rise } else { fall }, "back": back});
    let x = 0.006;
    json!([p(0.0, 1.0, x, 0.0, 0.0, x), p(1.0, 1.7, x, 1.0, x, x), p(1.7, 5.0, 0.0, 0.0, x, 0.0)])
}

#[test]
fn the_notes_have_the_cents_that_were_sung() {
    let d = Desk::new("cents"); let clip = d.voice();
    // The song has another sound on this track: only the given parts count.
    d.set(&json!([{"clip": clip, "at": 0, "dur": 1, "from": 0, "semis": 5}]), false);
    let found = d.say(json!({"cmd": "clip.notes", "track": "t", "audio": [{"clip": clip, "at": 0, "dur": 5, "from": 0}]}));
    let found: Vec<[f64; 4]> = serde_json::from_value(found).unwrap();
    assert_eq!(found.len(), LINE.len(), "{found:?}");
    for (f, n) in found.iter().zip(LINE) { assert!((f[2] - n.2).abs() < 0.03 && (f[0] - n.0).abs() < 0.04, "sung {n:?}, found {f:?}") }
}

#[test]
fn only_the_moved_note_changes_and_all_ways_sound_the_same() {
    let d = Desk::new("one"); let clip = d.voice();
    for back in [false, true] {
        let (was, now) = (d.export(&json!([{"clip": clip, "at": 0, "dur": 5, "from": 0, "back": back}])), d.export(&moved(&clip, back)));
        let (a, b) = if back { (3.3, 4.0) } else { (1.0, 1.7) };
        let got = pitch(&now, a + 0.05, b - 0.08, 61.0);
        assert!((got - 61.0).abs() < 0.03, "backwards {back}: {got}");
        assert!(far(&was, &now, 0.0, a - 0.007) == 0.0 && far(&was, &now, b + 0.007, 5.0) == 0.0, "backwards {back}: the neighbors stay");
        // The loudspeaker, and the finished sound of a frozen track.
        for frozen in [false, true] {
            d.set(&moved(&clip, back), frozen);
            let limit = std::time::Instant::now() + std::time::Duration::from_secs(60);
            while frozen && d.say(json!({"cmd": "print.state"}))["waiting"] != 0 { assert!(std::time::Instant::now() < limit); std::thread::sleep(std::time::Duration::from_millis(20)) }
            d.say(json!({"cmd": "transport.play", "at": 0}));
            let mut all = vec![];
            for _ in 0..SR * 5 / 256 { let mut out = [0.0f32; 512]; d.engine.process(Some(&[0.0; 256]), &mut out); all.extend(out.chunks(2).map(|f| f[0])) }
            d.say(json!({"cmd": "transport.stop"}));
            assert!(far(&all, &now, 0.1, 4.9) < 0.0005, "backwards {back}, frozen {frozen}: {}", far(&all, &now, 0.1, 4.9));
        }
    }
}

#[test]
fn a_fade_goes_on_over_a_cut() {
    let d = Desk::new("fade"); let clip = d.voice();
    let long = json!([0.0, 1.5, 5.0, 2.2]);
    let was = d.export(&json!([{"clip": clip, "at": 0, "dur": 5, "from": 0, "rise": 1.5, "fall": 2.2}]));
    // Cuts without a move: nothing may change.
    let part = |a: f64, b: f64, more: f64, rise: f64, fall: f64| json!({"clip": clip, "at": a, "dur": b - a + more, "from": a, "rise": rise, "fall": fall, "long": long});
    let now = d.export(&json!([part(0.0, 1.0, 0.006, 0.0, 0.006), part(1.0, 3.7, 0.006, 0.006, 0.006), part(3.7, 5.0, 0.0, 0.006, 0.0)]));
    assert!(far(&was, &now, 0.0, 5.0) < 0.00001, "{}", far(&was, &now, 0.0, 5.0));
}

#[test]
fn a_region_cut_in_a_moved_note_is_not_heard() {
    let d = Desk::new("cut"); let clip = d.voice();
    let whole = d.export(&moved(&clip, false));
    let mut l = moved(&clip, false).as_array().unwrap().clone();
    let (mut a, mut b) = (l[1].clone(), l[1].clone());
    for x in [&mut a, &mut b] { x["wide"] = json!([1.0, 1.7]) }
    a["dur"] = json!(0.35); a["fall"] = json!(0); b["at"] = json!(1.35); b["from"] = json!(1.35); b["dur"] = json!(0.356); b["rise"] = json!(0);
    l.splice(1..2, [a, b]);
    let two = d.export(&json!(l));
    assert!(far(&whole, &two, 0.0, 5.0) < 0.00001, "{}", far(&whole, &two, 0.0, 5.0));
}
