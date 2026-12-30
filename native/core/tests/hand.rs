//! AudioStretch: the sound under a finger, and the keyboard that shows the notes.
use serde_json::{json, Value};
use studio_core::Engine;

const SR: usize = 48_000;
struct Tool { engine: Engine, dir: std::path::PathBuf, clip: String }
impl Tool {
    /// A file with one second of each of these notes.
    fn new(name: &str, notes: &[f64]) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-hand-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let engine = Engine::open(&dir).unwrap();
        let path = dir.join("song.raw");
        let raw: Vec<u8> = notes.iter().flat_map(|n| { let hz = hz(*n); (0..SR).map(move |i| (0.3 * (i as f64 / SR as f64 * hz * std::f64::consts::TAU).sin()) as f32) }).flat_map(f32::to_le_bytes).collect();
        std::fs::write(&path, raw).unwrap();
        let mut t = Self { engine, dir, clip: String::new() };
        t.clip = t.say(json!({"cmd": "clip.import", "path": path, "rate": SR, "channels": 1, "name": "song"}))["clip"].as_str().unwrap().into();
        t
    }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn hear(&self, seconds: f64) -> Vec<f32> { (0..(seconds * SR as f64) as usize / 192).flat_map(|_| { let mut o = [0.0f32; 384]; self.engine.process(None, &mut o); o.chunks(2).map(|x| x[0]).collect::<Vec<_>>() }).collect() }
    /// The loudest note of the keyboard.
    fn top(&self, at: f64, semis: f64) -> usize { let t = self.tones(at, semis); 24 + (0..73).max_by(|a, b| t[*a].total_cmp(&t[*b])).unwrap() }
    fn tones(&self, at: f64, semis: f64) -> Vec<f64> { let t = self.say(json!({"cmd": "clip.tones", "clip": self.clip, "at": at, "semis": semis})); let t: Vec<f64> = t.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect(); assert_eq!(t.len(), 73); t }
}
impl Drop for Tool { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }
fn hz(note: f64) -> f64 { 440.0 * ((note - 69.0) / 12.0).exp2() }
/// The frequency from the places where the wave goes up through zero.
fn pitch(x: &[f32]) -> f64 {
    let up: Vec<f64> = x.windows(2).enumerate().filter(|(_, w)| w[0] < 0.0 && w[1] >= 0.0).map(|(i, w)| i as f64 + (w[0] / (w[0] - w[1])) as f64).collect();
    assert!(up.len() > 9, "no tone");
    (up.len() - 1) as f64 / (up[up.len() - 1] - up[0]) * SR as f64
}
fn loud(x: &[f32]) -> f32 { (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt() }

#[test]
fn the_sound_stays_under_the_finger_and_moves_with_it() {
    let t = Tool::new("hold", &[57.0, 64.0, 69.0]);
    t.hear(0.1);
    t.say(json!({"cmd": "live.preview", "clip": t.clip, "at": 0.5, "semis": 0}));
    t.hear(0.1);
    // The finger rests: the tone goes on, longer than the file has it, with an even loudness and with no jump.
    let x = t.hear(2.0);
    assert!((pitch(&x) / hz(57.0) - 1.0).abs() < 0.004, "{}", pitch(&x));
    for part in x.chunks(2400) { assert!((loud(part) / 0.212 - 1.0).abs() < 0.15, "{}", loud(part)) }
    let most = x.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max);
    assert!(most < 0.3 * (hz(57.0) * std::f64::consts::TAU / SR as f64) as f32 * 1.6, "a jump of {most}");
    for (at, note) in [(1.5, 64.0), (2.5, 69.0), (1.4, 64.0)] {
        t.say(json!({"cmd": "live.hand", "at": at}));
        t.hear(0.1);
        let x = t.hear(0.5);
        assert!((pitch(&x) / hz(note) - 1.0).abs() < 0.004, "{note}: {}", pitch(&x));
    }
    // The finger goes up.
    t.say(json!({"cmd": "live.preview", "clip": null}));
    t.hear(0.1);
    assert_eq!(loud(&t.hear(0.2)), 0.0);
}

#[test]
fn the_sound_under_the_finger_has_the_pitch_of_the_tool() {
    let t = Tool::new("semis", &[57.0, 57.0]);
    t.say(json!({"cmd": "live.preview", "clip": t.clip, "at": 1.0, "semis": 5}));
    t.hear(0.1);
    let x = t.hear(1.0);
    assert!((pitch(&x) / hz(62.0) - 1.0).abs() < 0.004, "{}", pitch(&x));
}

#[test]
fn the_keyboard_shows_each_note() {
    let notes: Vec<f64> = (36..=96).step_by(7).map(f64::from).collect();
    let t = Tool::new("keys", &notes);
    for (i, n) in notes.iter().enumerate() {
        let (at, k) = (i as f64 + 0.5, *n as usize - 24);
        let x = t.tones(at, 0.0);
        assert_eq!(t.top(at, 0.0), *n as usize);
        assert!((x[k] + 10.5).abs() < 1.6, "{n}: {}", x[k]);
        // From C3 on, the next key is clearly lower.
        if *n >= 48.0 { for j in [k.wrapping_sub(1), k + 1] { if let Some(y) = x.get(j) { assert!(x[k] - y > 12.0, "{n}: {} and {y}", x[k]) } } }
        // The pitch of the tool moves the keys too.
        if *n < 90.0 { assert_eq!(t.top(at, 3.0), *n as usize + 3) }
    }
}
