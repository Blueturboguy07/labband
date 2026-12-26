//! Changes while the song plays: no click. The song is low, pure tones, so everything over 5 kHz is a click.
use serde_json::{json, Value};
use studio_core::{bits::{Bq, Shape}, Engine};

struct Deck { engine: Engine, dir: std::path::PathBuf, clip: String }
impl Deck {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-live-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let engine = Engine::open(&dir).unwrap();
        let mut d = Self { engine, dir, clip: String::new() };
        let raw = d.dir.join("in.f32");
        std::fs::write(&raw, (0..48_000 * 12).flat_map(|i| { let t = i as f32 / 48_000.0; ((t * 210.0 * std::f32::consts::TAU).sin() * 0.25).to_le_bytes() }).collect::<Vec<u8>>()).unwrap();
        d.clip = d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "Tone"}))["clip"].as_str().unwrap().into();
        d
    }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn track(&self, id: &str, fx: &Value) -> Value { json!({"id": id, "vol": 0.6, "pan": 0.5, "sound": null, "silent": false, "fx": fx, "audio": [{"clip": self.clip, "at": 0, "dur": 12}]}) }
    fn song(&self, tracks: &[Value], more: Value) { let mut s = json!({"tracks": tracks, "beat": 0.5, "beats": 4, "master": 0.70795, "end": 12.0}); for (k, v) in more.as_object().unwrap() { s[k] = v.clone() } self.say(json!({"cmd": "session.set", "song": s})); }
    fn hear(&self, seconds: f64) -> Vec<f32> {
        let mut all = vec![];
        for _ in 0..(seconds * 250.0) as usize { let mut out = [0.0f32; 384]; self.engine.process(None, &mut out); all.extend(out.iter().step_by(2)) }
        all
    }
    /// The loudest part over 5 kHz in dB below the loudest sample: (while nothing changes, from the change on). `then` comes 0.3 s later.
    fn click(&self, change: impl FnOnce(&Self), then: impl FnOnce(&Self)) -> (f32, f32) {
        self.say(json!({"cmd": "transport.play", "at": 0}));
        // Not a multiple of the period: the worst place for a jump.
        let mut x = self.hear(2.004); let at = x.len();
        change(self); x.extend(self.hear(0.3)); then(self); x.extend(self.hear(1.5));
        self.say(json!({"cmd": "transport.stop"})); self.hear(0.1);
        let top = x[at / 2..].iter().fold(1e-6f32, |a, s| a.max(s.abs()));
        let mut hp = [Bq::new(Shape::High, 5000.0, 0.54, 0.0), Bq::new(Shape::High, 5000.0, 1.3, 0.0)];
        let y: Vec<f32> = x.iter().map(|s| { let a = hp[0].run(0, *s); hp[1].run(0, a).abs() }).collect();
        let most = |y: &[f32]| 20.0 * (y.iter().fold(1e-6f32, |a, s| a.max(*s)) / top).log10();
        (most(&y[at / 2..at]).max(most(&y[y.len() - 24_000..])), most(&y[at..]))
    }
}
impl Drop for Deck { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

fn chain() -> Vec<(&'static str, Vec<f64>, Vec<f64>)> {
    vec![("DIGI Comp", vec![1.0, 69.0, -25.3, 4.0, 6.0], vec![1.0, 69.0, -40.0, 8.0, 6.0]), ("Dimension B", vec![3.0], vec![0.0]), ("Noise Gate", vec![5.0, 200.0, -24.5], vec![5.0, 200.0, -10.0]), ("DeEsser", vec![14_000.0, -20.7], vec![3000.0, -40.0]),
        ("EQ3-M", vec![0.0, 0.0, 19.9, 2000.0], vec![12.0, -12.0, 0.0, 400.0]), ("D-Delay", vec![0.011, 15.0, 500.0, 2000.0, 70.0, 13.0, 0.0], vec![0.011, 60.0, 100.0, 6000.0, 100.0, 50.0, 6.0]),
        ("Studio Reverb", vec![15.0, 50.0, 50.0], vec![80.0, 90.0, 100.0]), ("Graphic EQ", vec![0.0; 8], vec![6.0, 12.0, -12.0, 3.0, 0.0, 0.0, 0.0, 6.0])]
}

#[test]
fn a_change_while_playing_does_not_click() {
    let d = Deck::new("change");
    let (full, none) = (json!(chain().iter().map(|(n, a, _)| json!({"name": n, "v": a})).collect::<Vec<_>>()), json!([]));
    let mut bad = vec![];
    let mut look = |name: String, (still, change): (f32, f32)| { let click = change > -40.0 && change > still + 3.0; println!("{name:28} {still:6.1} {change:6.1}{}", if click { "  CLICK" } else { "" }); if click { bad.push(name) } };
    let with = |k: &str, v: Value| { let mut t = d.track("a", &full); t[k] = v; t };
    let (all, plain) = (d.track("a", &full), d.track("a", &none));
    for (t, name) in [(&all, "8 effects"), (&plain, "no effect")] {
        let go = |v: Value| d.song(&[v], json!({}));
        let but = |k: &str, v: Value| { let mut t = t.clone(); t[k] = v; t };
        go(t.clone()); look(format!("{name}: mute, back"), d.click(|_| go(but("silent", json!(true))), |_| go(t.clone())));
        go(t.clone()); look(format!("{name}: volume"), d.click(|_| go(but("vol", json!(0.1))), |_| ()));
        go(t.clone()); look(format!("{name}: stop"), d.click(|d| { d.say(json!({"cmd": "transport.stop"})); }, |_| ()));
        go(t.clone()); look(format!("{name}: seek"), d.click(|d| { d.say(json!({"cmd": "transport.seek", "at": 5.0011})); }, |_| ()));
    }
    let mut moved = full.as_array().unwrap().clone(); moved.swap(5, 6);
    d.song(&[all.clone()], json!({})); look("an effect moves".into(), d.click(|d| d.song(&[with("fx", json!(moved))], json!({})), |_| ()));
    d.song(&[all.clone()], json!({})); look("all effects away, back".into(), d.click(|d| d.song(&[plain.clone()], json!({})), |d| d.song(&[all.clone()], json!({}))));
    for (n, a, b) in chain() {
        let one = |on: bool, v: &[f64]| json!([{"name": n, "v": v, "on": on}]);
        let solo = |on: bool, v: &[f64]| d.song(&[d.track("a", &one(on, v))], json!({}));
        solo(true, &a); look(format!("{n}: off, on"), d.click(|_| solo(false, &a), |_| solo(true, &a)));
        solo(true, &a); look(format!("{n}: settings"), d.click(|_| solo(true, &b), |_| ()));
        let bus = |on: bool| d.song(&[plain.clone()], json!({"masterFx": one(on, &a)}));
        bus(true); look(format!("{n}: master off, on"), d.click(|_| bus(false), |_| bus(true)));
    }
    assert!(bad.is_empty(), "{bad:?}");
}

/// The tools stretch while the sound plays. A stop, a jump, a mute, a new pitch and a new speed must not click there either.
#[test]
fn a_stretched_sound_does_not_click() {
    let d = Deck::new("stretch");
    let song = |speed: f64, semis: f64, silent: bool| { let mut t = d.track("a", &json!([])); t["silent"] = json!(silent); t["audio"][0]["speed"] = json!(speed); t["audio"][0]["semis"] = json!(semis); t["audio"][0]["dur"] = json!(12.0 / speed); t };
    let set = |scale: f64, t: Value| { d.say(json!({"cmd": "session.set", "scale": scale, "song": {"live": true, "tracks": [t], "beat": 0.5, "beats": 4, "master": 0.70795, "end": 12.0}})); };
    let mut bad = vec![];
    for (speed, semis) in [(1.0, 0.0), (1.0, 4.0), (1.25, -3.0)] {
        let mut look = |name: &str, (still, change): (f32, f32)| { let click = change > -40.0 && change > still + 3.0; println!("{speed} x, {semis} st, {name:12} {still:6.1} {change:6.1}{}", if click { "  CLICK" } else { "" }); if click { bad.push(format!("{speed} x, {semis} st: {name}")) } };
        let go = || set(1.0, song(speed, semis, false));
        go(); look("stop", d.click(|d| { d.say(json!({"cmd": "transport.stop"})); }, |_| ()));
        go(); look("seek", d.click(|d| { d.say(json!({"cmd": "transport.seek", "at": 5.0011})); }, |_| ()));
        go(); look("mute, back", d.click(|_| set(1.0, song(speed, semis, true)), |_| go()));
        go(); look("new pitch", d.click(|_| set(1.0, song(speed, semis + 2.0, false)), |_| ()));
        go(); look("new speed", d.click(|_| set(speed / 0.8, song(0.8, semis, false)), |_| ()));
    }
    assert!(bad.is_empty(), "{bad:?}");
}

/// A muted track costs nothing after its last echo, and it comes back without old sound.
#[test]
fn a_silent_track_rests_and_comes_back_clean() {
    let d = Deck::new("rest");
    let fx = json!([{"name": "Echo", "v": [1.0]}, {"name": "Studio Reverb", "v": [50, 90, 80]}]);
    let song = |silent: bool, sound: bool| { let mut t = d.track("a", &fx); t["silent"] = json!(silent); if !sound { t["audio"] = json!([]) } d.song(&[t], json!({})) };
    song(false, true); d.say(json!({"cmd": "transport.play", "at": 0})); d.hear(1.0);
    song(true, true); d.hear(10.5);
    let t = std::time::Instant::now(); d.hear(4.0); let part = t.elapsed().as_secs_f64() / 4.0;
    song(false, false);
    let left = d.hear(1.0).iter().fold(0.0f32, |a, s| a.max(s.abs()));
    println!("a silent track uses {:.3} %, old sound {left}", part * 100.0);
    assert!(left < 1e-4, "{left}");
    assert!(part < 0.002 || std::env::var_os("CI").is_some(), "{part}");
}

/// A loop that ends at the end of the cycle goes round without a seam, and a loud first hit keeps its attack at each start.
#[test]
fn a_loop_goes_round_without_a_seam() {
    let d = Deck::new("round");
    let import = |name: &str, f: &dyn Fn(f32) -> f32| {
        let raw = d.dir.join("loop.f32");
        std::fs::write(&raw, (0..96_000).flat_map(|i| f(i as f32 / 48_000.0).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": name}))["clip"].clone()
    };
    let play = |clip: &Value, at: f64| {
        let mut t = d.track("a", &json!([])); t["audio"] = json!([{"clip": clip, "at": at, "dur": 2.0 - at}]);
        d.song(&[t], json!({"cycle": [0.0, 2.0]}));
        d.say(json!({"cmd": "transport.play", "at": 0})); let first = d.hear(5.0);
        d.say(json!({"cmd": "transport.stop"})); d.hear(0.1);
        d.say(json!({"cmd": "transport.play", "at": 0})); let second = d.hear(1.0);
        d.say(json!({"cmd": "transport.stop"})); d.hear(0.1);
        (first, second)
    };
    let step = |x: &[f32]| x.windows(2).fold(0.0f32, |a, w| a.max((w[1] - w[0]).abs()));
    let (x, _) = play(&import("Tone", &|t| (t * 210.0 * std::f32::consts::TAU).cos() * 0.4), 0.0);
    let (still, seam) = (step(&x[48_000..90_000]), step(&x[90_000..]));
    println!("largest step {still:.4}, with the seam {seam:.4}");
    let hit = import("Hit", &|t| (t * 1500.0 * std::f32::consts::TAU).cos() * 0.5 * (-t * 60.0).exp());
    let (free, _) = play(&hit, 0.5); // nothing jumps at this place
    let (all, again) = play(&hit, 0.0);
    let level = |x: &[f32]| { let at = x.iter().position(|s| s.abs() > 0.01).unwrap(); (x[at..at + 240].iter().map(|s| s * s).sum::<f32>() / 240.0).sqrt() };
    let (one, round, start) = (level(&free), level(&all[72_000..]), level(&again));
    println!("first 5 ms of a hit: {one:.4}, in the next round {round:.4}, at the next start {start:.4}");
    assert!(seam < still * 1.2, "a click at the end of the cycle: {seam} against {still}");
    assert!((round / one - 1.0).abs() < 0.02 && (start / one - 1.0).abs() < 0.02, "the hit is soft: {one} {round} {start}");
}
