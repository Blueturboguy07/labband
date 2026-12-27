//! Merge: many parts of a track become one new sound. The song sounds the same before and after it.
use serde_json::{json, Value};
use studio_core::{wav, Engine};

struct Desk { engine: Engine, dir: std::path::PathBuf }
impl Desk {
    fn new(name: &str) -> Self { let dir = std::env::temp_dir().join(format!("studio-merge-{name}-{}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn raw(&self, v: Value) -> Value { serde_json::from_str(&self.engine.command(&v.to_string())).unwrap() }
    fn say(&self, v: Value) -> Value { let r = self.raw(v); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn file(&self, channels: usize, frames: usize, wave: impl Fn(usize, usize) -> f32) -> String {
        let path = self.dir.join("in.f32");
        std::fs::write(&path, (0..frames).flat_map(|i| (0..channels).map(move |c| (i, c))).flat_map(|(i, c)| wave(i, c).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        self.say(json!({"cmd": "clip.import", "path": path, "rate": 48_000, "channels": channels, "name": "x"}))["clip"].as_str().unwrap().into()
    }
    /// The song with these parts on one track, as a file.
    fn export(&self, audio: &[Value], more: &Value) -> Vec<f32> {
        let mut t = json!({"id": "t", "vol": 0.6, "pan": 0.4, "sound": null, "audio": audio});
        for (k, v) in more.as_object().unwrap() { t[k] = v.clone() }
        self.say(json!({"cmd": "session.set", "song": {"tracks": [t], "beat": 0.5, "beats": 4, "master": 0.6, "end": 9.0}}));
        let r = self.say(json!({"cmd": "export.render", "name": "Test"}));
        std::fs::read(r["path"].as_str().unwrap()).unwrap()[44..].chunks_exact(3).map(|f| (i32::from_le_bytes([0, f[0], f[1], f[2]]) >> 8) as f32 / 8_388_607.0).collect()
    }
    /// The parts from `a` to `b` become one, like the page does it.
    fn merge(&self, audio: &[Value], a: usize, b: usize, from: f64, to: f64) -> (Value, Vec<Value>) {
        let all: Vec<Value> = audio.iter().enumerate().map(|(i, x)| { let mut x = x.clone(); if (a..=b).contains(&i) { x["mine"] = json!(true) } x }).collect();
        let r = self.say(json!({"cmd": "clip.merge", "audio": all, "from": from, "to": to}));
        let mut one = json!({"clip": r["clip"], "at": from, "dur": r["seconds"], "from": 0.0, "rise": r["fadeIn"], "fall": r["fadeOut"]});
        if a > 0 { one["head"] = audio[a].clone() }
        if b + 1 < audio.len() { one["tail"] = audio[b].clone() }
        (r, [&audio[..a], &[one], &audio[b + 1..]].concat())
    }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

/// A sound with tones and noise that never repeats, so a wrong place is heard.
fn rich(i: usize, c: usize) -> f32 {
    let t = i as f32 / 48_000.0;
    let noise = ((i as u32 * 2 + c as u32).wrapping_mul(2_654_435_761) >> 16) as f32 / 32_768.0 - 1.0;
    ((t * (190.0 + 14.0 * t) * std::f32::consts::TAU).sin() * 0.3 + (t * 871.0 * std::f32::consts::TAU).sin() * 0.1 + noise * 0.04) * (0.7 + 0.3 * (t * 5.0).sin())
}
/// The largest difference and where it is (s).
fn far(a: &[f32], b: &[f32]) -> (f32, f64) {
    assert_eq!(a.len(), b.len(), "the same length");
    a.iter().zip(b).enumerate().fold((0.0, 0.0), |m, (i, (x, y))| if (x - y).abs() > m.0 { ((x - y).abs(), (i / 2) as f64 / 48_000.0) } else { m })
}

#[test]
fn a_merged_track_sounds_the_same() {
    let d = Desk::new("same");
    let (voice, wide) = (d.file(1, 480_000, rich), d.file(2, 240_000, |i, c| rich(i + 9_000 * (c + 1), c)));
    let audio = vec![
        // Not chosen: the take goes on in the first chosen part without a gap.
        json!({"clip": voice, "at": 0.3, "dur": 0.7, "from": 0.5}),
        json!({"clip": voice, "at": 1.0, "dur": 0.8, "from": 1.2, "gain": 0.0}),
        // A gap, then a part with gain and fades, two that overlap, and a loop of three with another speed and pitch.
        json!({"clip": wide, "at": 2.1, "dur": 0.9, "from": 0.4, "gain": -7.3, "rise": 0.3, "fall": 0.2}),
        json!({"clip": voice, "at": 3.0, "dur": 0.8, "from": 3.1, "gain": 5.0, "back": true}),
        json!({"clip": wide, "at": 3.5, "dur": 0.6, "from": 0.0, "quiet": true}),
        json!({"clip": voice, "at": 4.1, "dur": 0.5, "from": 1.0, "speed": 1.31, "semis": 3, "rise": 0.05, "fall": 0.05}),
        json!({"clip": voice, "at": 4.6, "dur": 0.5, "from": 1.0, "speed": 1.31, "semis": 3, "rise": 0.05, "fall": 0.05}),
        json!({"clip": voice, "at": 5.1, "dur": 0.21, "from": 1.0, "speed": 1.31, "semis": 3, "rise": 0.05}),
        json!({"clip": voice, "at": 5.5, "dur": 0.9, "from": 6.0}),
        // Not chosen, and it goes on too.
        json!({"clip": voice, "at": 6.4, "dur": 0.7, "from": 6.9}),
    ];
    let desk = json!({"volume": [[0.0, 0.5], [4.0, 0.8]], "pitch": {"key": 0, "scale": "Major", "amount": 1.0, "effect": "Classic", "harmony": 1.0, "algo": ""}, "fx": [{"name": "Studio Reverb", "on": true, "v": [0.4, 0.5, 0.5]}]});
    let none = json!({});
    let (plain, full) = (d.export(&audio, &none), d.export(&audio, &desk));
    let (r, one) = d.merge(&audio, 1, 8, 1.0, 6.4);
    assert_eq!(one.len(), 3);
    assert_eq!(r["seconds"], 5.4);
    let (a, b) = (far(&plain, &d.export(&one, &none)), far(&full, &d.export(&one, &desk)));
    println!("largest difference: {:.1} dB at {:.3} s, with effects and AutoPitch {:.1} dB at {:.3} s", 20.0 * a.0.log10(), a.1, 20.0 * b.0.log10(), b.1);
    assert!(plain.iter().any(|x| x.abs() > 0.1) && full.iter().any(|x| x.abs() > 0.1) && far(&plain, &full).0 > 0.1);
    assert!(a.0 < 1e-6, "{a:?}");
    assert!(b.0 < 1e-5, "{b:?}");
}

#[test]
fn the_outer_fades_stay_fades_and_a_gap_is_silent() {
    let d = Desk::new("fades");
    let voice = d.file(2, 240_000, |i, _| rich(i, 0));
    let audio = vec![json!({"clip": voice, "at": 0.5, "dur": 1.0, "from": 0.7, "rise": 0.4}), json!({"clip": voice, "at": 2.0, "dur": 1.5, "from": 2.0, "gain": 14.0, "fall": 0.6})];
    let before = d.export(&audio, &json!({}));
    let (r, one) = d.merge(&audio, 0, 1, 0.5, 3.5);
    let near = |x: &Value, y: f64| (x.as_f64().unwrap() - y).abs() < 1e-9;
    assert!(near(&r["fadeIn"], 0.4) && near(&r["fadeOut"], 0.6) && near(&r["seconds"], 3.0), "{r}");
    let (x, channels) = wav::read_float(&d.dir.join(format!("clips/{}.wav", r["clip"].as_str().unwrap()))).unwrap();
    let ch = channels as usize;
    assert_eq!(x.len(), 144_000 * ch);
    assert!(x[48_000 * ch..72_000 * ch].iter().all(|s| *s == 0.0), "the gap");
    assert!(x[..4_800 * ch].iter().any(|s| s.abs() > 0.2), "the fade is not in the file");
    // A part that is louder than the file format of an export stays whole.
    assert!(x.iter().any(|s| s.abs() > 1.2));
    let a = far(&before, &d.export(&one, &json!({})));
    assert!(a.0 < 1e-6, "{a:?}");
    // A fade under another sound goes into the file.
    let two = vec![json!({"clip": voice, "at": 0.0, "dur": 1.0, "from": 0.7, "rise": 0.8}), json!({"clip": voice, "at": 0.5, "dur": 1.0, "from": 2.0})];
    let before = d.export(&two, &json!({}));
    let (r, one) = d.merge(&two, 0, 1, 0.0, 1.5);
    assert_eq!(r["fadeIn"], 0.0);
    assert!(far(&before, &d.export(&one, &json!({}))).0 < 1e-6);
    // A missing file says so and makes nothing.
    assert_eq!(d.raw(json!({"cmd": "clip.merge", "from": 0, "to": 1, "audio": [{"clip": "take-1-1", "at": 0, "dur": 1, "from": 0, "mine": true}]}))["error"], "clip_missing");
}
