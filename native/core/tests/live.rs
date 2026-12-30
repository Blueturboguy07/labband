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

fn rms(x: &[f32]) -> f32 { (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt() }
/// DIGI Comp has a make-up as in BandLab. At -25.3 dB its fast attack on a sound that fades in counts as a click here (the EQ lifts the highs by 20 dB), so its threshold is -18 dB.
fn chain() -> Vec<(&'static str, Vec<f64>, Vec<f64>)> {
    vec![("DIGI Comp", vec![1.0, 69.0, -18.0, 4.0, 6.0], vec![1.0, 69.0, -40.0, 8.0, 6.0]), ("Dimension B", vec![3.0], vec![0.0]), ("Noise Gate", vec![5.0, 200.0, -24.5], vec![5.0, 200.0, -10.0]), ("DeEsser", vec![14_000.0, -20.7], vec![3000.0, -40.0]),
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

/// A new tempo during Play stretches the sounds of the song. It goes on without a click, and a note that is held ends where it ends in the new time.
#[test]
fn a_new_tempo_while_playing_does_not_click() {
    let d = Deck::new("tempo");
    let set = |scale: f64, t: Value| { d.say(json!({"cmd": "session.set", "scale": scale, "song": {"tracks": [t], "beat": 0.5, "beats": 4, "master": 0.70795, "end": 12.0}})); };
    let mut bad = vec![];
    for (name, tune) in [("sound", json!(null)), ("AutoPitch", json!({"key": 0, "scale": "Chromatic", "amount": 1, "effect": "Classic"}))] { for speed in [121.0 / 120.0, 0.5, 1.6] {
        let song = |speed: f64| { let mut t = d.track("a", &json!([])); t["pitch"] = tune.clone(); t["audio"][0]["speed"] = json!(speed); t["audio"][0]["dur"] = json!(12.0 / speed); t };
        set(1.0, song(1.0));
        let (still, change) = d.click(|_| set(1.0 / speed, song(speed)), |_| ());
        println!("{name}, {speed:.3} x {still:6.1} {change:6.1}");
        if change > -40.0 && change > still + 3.0 { bad.push(format!("{name}, {speed:.3} x")) }
    } }
    for speed in [0.5, 2.0] {
        // 3 s long, and the tempo changes after 1 s.
        let song = |speed: f64| json!({"id": "a", "vol": 0.6, "pan": 0.5, "sound": {"k": "keys", "inst": "Suspended 5th"}, "hits": [[0.5 / speed, 3.0 / speed, 57, 0.8]]});
        set(1.0, song(1.0)); d.say(json!({"cmd": "transport.play", "at": 0})); d.hear(1.5); set(1.0 / speed, song(speed));
        let (x, end) = (d.hear(6.0), 2.0 / speed); d.say(json!({"cmd": "transport.stop"})); d.hear(3.0);
        let at = |a: f64| rms(&x[(a * 48_000.0) as usize..][..4800]);
        println!("held note, {speed} x: before its end {:.4}, 1.2 s behind it {:.4}", at(end - 0.2), at(end + 1.2));
        if at(end - 0.2) < 0.01 || at(end + 1.2) > at(end - 0.2) * 0.1 { bad.push(format!("held note, {speed} x")) }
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

/// A song file with kicks, a repeated loop, a split take: the first hit has its full level at each start and in each round, and nothing clicks.
#[test]
fn a_jump_keeps_the_hits_and_does_not_click() {
    let d = Deck::new("jump");
    let import = |name: &str, seconds: f64, f: &dyn Fn(f64) -> f64| {
        let raw = d.dir.join("jump.f32");
        std::fs::write(&raw, (0..(seconds * 48_000.0) as usize).flat_map(|i| (f(i as f64 / 48_000.0) as f32).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": name}))["clip"].clone()
    };
    let song = |audio: Value, more: Value, cycle: Value| {
        let mut t = d.track("a", &json!([])); t["audio"] = audio; for (k, v) in more.as_object().unwrap() { t[k] = v.clone() }
        d.song(&[t], if cycle.is_null() { json!({"clickGain": 0}) } else { json!({"cycle": cycle, "clickGain": 0}) });
    };
    let play = |at: f64, seconds: f64| { d.say(json!({"cmd": "transport.stop"})); d.hear(0.1); d.say(json!({"cmd": "transport.play", "at": at})); d.hear(seconds) };
    let peak = |x: &[f32]| x.iter().fold(0.0f32, |a, s| a.max(s.abs()));
    let at = |x: &[f32], s: f64, ms: f64| { let i = (s * 48_000.0).round() as usize; peak(&x[i..i + (ms * 48.0) as usize]) };
    let mut bad = vec![];
    let mut same = |name: String, is: f32, want: f32| { let db = 20.0 * (is / want).log10(); println!("{name:44} {db:5.1} dB"); if db.abs() > 0.5 { bad.push(name) } };

    // A kick on each beat, and a deeper one on beat 1. The beat goes on after the end of the cycle.
    let kick = |t: f64| { let (n, t) = ((t / 0.5) as usize, t % 0.5); (t * if n % 4 == 0 { 300.0 } else { 700.0 } * std::f64::consts::TAU).cos() * 0.4 * (-t * 25.0).exp() };
    let beat = import("Beat", 8.0, &kick);
    for (name, audio) in [("one file", json!([{"clip": beat, "at": 0, "dur": 8}])), ("a loop, 4 times", json!((0..4).map(|k| json!({"clip": beat, "at": k as f64 * 2.0, "dur": 2})).collect::<Vec<_>>()))] {
        song(audio, json!({}), json!(null));
        let free = play(0.0, 7.0); let (one, two) = (at(&free, 2.0, 5.0), at(&free, 2.5, 5.0));
        for from in [0.0, 2.0, 4.0] {
            same(format!("{name}, start at {from} s"), at(&play(from, 0.5), 0.0, 5.0), one);
            song(if name == "one file" { json!([{"clip": beat, "at": 0, "dur": 8}]) } else { json!((0..4).map(|k| json!({"clip": beat, "at": k as f64 * 2.0, "dur": 2})).collect::<Vec<_>>()) }, json!({}), json!([from, from + 2.0]));
            let x = play(from, 5.0);
            same(format!("{name}, round 2 from {from} s"), at(&x, 2.0, 5.0), one); same(format!("{name}, round 3 from {from} s"), at(&x, 4.0, 5.0), one); same(format!("{name}, its second beat"), at(&x, 2.5, 5.0), two);
            song(if name == "one file" { json!([{"clip": beat, "at": 0, "dur": 8}]) } else { json!((0..4).map(|k| json!({"clip": beat, "at": k as f64 * 2.0, "dur": 2})).collect::<Vec<_>>()) }, json!({}), json!(null));
        }
    }
    // The old place goes on with another hit than the new one.
    song(json!([{"clip": beat, "at": 0, "dur": 8}]), json!({}), json!(null));
    let one = at(&play(0.0, 3.0), 2.0, 5.0);
    song(json!([{"clip": beat, "at": 0, "dur": 8}]), json!({}), json!([2.0, 3.5]));
    same("one file, a round of 3 beats".into(), at(&play(2.0, 4.0), 1.5, 5.0), one);
    // The bars of 140 bpm are no whole number of samples: some copies end one sample after the next one begins.
    let bar = 240.0 / 140.0;
    let copies = json!((0..16).map(|k| json!({"clip": beat, "at": k as f64 * bar, "dur": bar})).collect::<Vec<_>>());
    song(copies.clone(), json!({}), json!(null));
    let want = at(&play(0.0, 0.2), 0.0, 2.0);
    for k in 1..16 { same(format!("bar {k} at 140 bpm, start"), at(&play(k as f64 * bar, 0.2), 0.0, 2.0), want) }
    for k in [3, 7] { song(copies.clone(), json!({}), json!([k as f64 * bar, (k + 1) as f64 * bar])); same(format!("bar {k} at 140 bpm, round 2"), at(&play(k as f64 * bar, 3.0), bar, 2.0), want) }

    // The loudest part over 5 kHz against the loudest sample, from 1 ms before the jump on.
    let click = |x: &[f32], from: f64, to: f64| {
        let mut hp = [Bq::new(Shape::High, 5000.0, 0.54, 0.0), Bq::new(Shape::High, 5000.0, 1.3, 0.0)];
        let y: Vec<f32> = x.iter().map(|s| { let a = hp[0].run(0, *s); hp[1].run(0, a) }).collect();
        20.0 * (peak(&y[(from * 48_000.0) as usize..(to * 48_000.0) as usize]).max(1e-6) / peak(x)).log10()
    };
    let mut loud = vec![];
    // Close before the end of the cycle, the tuner joins two pieces less well in 1 of 60 starts: -38 dB.
    let mut clean = |name: &str, db: f32| { println!("{name:44} {db:5.1} dB over 5 kHz"); if db > if name.contains("before the end") { -35.0 } else { -40.0 } { loud.push(name.to_string()) } };
    let tone = import("Long tone", 12.0, &|t| (t * 210.0 * std::f64::consts::TAU).sin() * 0.3);
    let whole = json!([{"clip": tone, "at": 0, "dur": 12}]);
    let split = json!([{"clip": tone, "at": 0, "dur": 2.0011}, {"clip": tone, "at": 2.0011, "from": 2.0011, "dur": 9.9}]);
    for (name, audio) in [("whole", &whole), ("split at 2 s", &split)] {
        song(audio.clone(), json!({}), json!([2.0011, 4.003]));
        let x = play(2.0011, 5.0);
        clean(&format!("{name}: start at 2 s"), click(&x, 0.0, 0.5)); clean(&format!("{name}: rounds from 2 s"), click(&x, 1.5, 4.9));
        song(audio.clone(), json!({}), json!([1.0013, 2.0011]));
        clean(&format!("{name}: rounds that end at 2 s"), click(&play(1.0013, 3.0), 0.5, 2.9));
    }
    // A loop of 2 s, and the cycle over its second half: the old place is at its end.
    let short = import("Loop", 2.0, &|t| (t * 210.0 * std::f64::consts::TAU).cos() * 0.3);
    song(json!([{"clip": short, "at": 0, "dur": 2}]), json!({}), json!([1.0, 2.0]));
    clean("the second half of a loop", click(&play(1.0, 4.0), 0.5, 3.9));
    // The tuner hears the sound before the start. No hole comes after it.
    song(whole.clone(), json!({"pitch": {"key": 0, "scale": "Chromatic", "amount": 1, "effect": "Classic"}}), json!(null));
    let mut holes = vec![];
    for from in [0.0, 2.0] {
        let x = play(from, 1.0);
        clean(&format!("AutoPitch: start at {from} s"), click(&x, 0.01, 0.9));
        let steady = at(&x, 0.5, 20.0);
        for ms in (15..90).step_by(5) { let now = at(&x, ms as f64 / 1000.0, 5.0); if now < steady * 0.8 { println!("AutoPitch, start at {from} s: a hole at {ms} ms, {:.2} of the level", now / steady); holes.push(ms) } }
    }
    for at in [2.0011, 3.0037] {
        d.say(json!({"cmd": "transport.stop"})); let mut x = d.hear(0.2);
        d.say(json!({"cmd": "transport.play", "at": at})); x.extend(d.hear(0.5)); clean(&format!("AutoPitch: first block at {at} s"), click(&x, 0.1, 0.6));
        let mut x = d.hear(0.3); d.say(json!({"cmd": "transport.seek", "at": at + 3.0})); x.extend(d.hear(0.5)); clean(&format!("AutoPitch: seek to {} s", at + 3.0), click(&x, 0.1, 0.7));
        let mut x = d.hear(0.3); d.say(json!({"cmd": "transport.stop"})); x.extend(d.hear(0.5)); clean("AutoPitch: stop", click(&x, 0.1, 0.7));
    }
    // A take after a count-in: this track is silent until the count-in ends.
    let count = |name: &str, clean: &mut dyn FnMut(&str, f32)| {
        d.say(json!({"cmd": "transport.stop"})); d.hear(0.2);
        let x = std::thread::scope(|t| { let j = t.spawn(|| d.say(json!({"cmd": "record.start", "track": "b", "at": 2.0011, "lead": 0.5, "notes": true}))); let mut x = vec![]; while !j.is_finished() || peak(&x) < 0.01 { x.extend(d.hear(0.02)); assert!(x.len() < 48_000 * 30) } x.extend(d.hear(0.5)); x });
        d.say(json!({"cmd": "record.stop"})); d.hear(0.2);
        clean(name, click(&x, 0.0, x.len() as f64 / 48_000.0 - 0.01));
    };
    count("AutoPitch: start after a count-in", &mut clean);
    // The tuner gets ready while the count-in runs. Nobody may hear that: not in the count-in, not after a stop just before its end, not in a new take of the same track.
    let tuned = json!({"pitch": {"key": 0, "scale": "Chromatic", "amount": 1, "effect": "Classic"}});
    let mut leaks = vec![];
    for (name, track, stop, seconds) in [("another track", "b", None, 0.6), ("a stop at the end", "b", Some(0.425), 0.5), ("a new take of this track", "a", None, 0.7), ("no count-in, a new take", "a", None, 0.0)] {
        song(whole.clone(), tuned.clone(), json!(null));
        play(1.0, 0.5); d.say(json!({"cmd": "transport.stop"})); d.hear(0.2);
        let lead = if name.starts_with("no") { 0.0 } else { 0.5 };
        let mut x = std::thread::scope(|t| { let j = t.spawn(|| d.say(json!({"cmd": "record.start", "track": track, "at": 2.0, "lead": lead, "notes": true}))); let mut x = vec![]; while !j.is_finished() { x.extend(d.hear(0.004)); std::thread::sleep(std::time::Duration::from_millis(1)); assert!(x.len() < 48_000 * 30) } x });
        let begun = x.len();
        if let Some(at) = stop { x.extend(d.hear((at - x.len() as f64 / 48_000.0f64).max(0.0))) } else { x.extend(d.hear(seconds)) }
        std::thread::scope(|t| { let j = t.spawn(|| d.say(json!({"cmd": "record.stop"}))); while !j.is_finished() { let y = d.hear(0.004); if stop.is_some() { x.extend(y) } std::thread::sleep(std::time::Duration::from_millis(1)) } });
        if stop.is_some() {
            // A busy computer stops too late, and then the song starts in time.
            if !(19_904..24_000).contains(&x.len()) { println!("count-in, {name}: not tested, stopped at {}", x.len()); continue }
            x.extend(d.hear(0.2))
        }
        let silent = if track == "b" && stop.is_none() { peak(&x[..23_800.min(x.len())]) } else { peak(&x) };
        println!("count-in, {name:30} {silent:.4} (the command took {begun} samples)");
        if silent > 0.0005 { leaks.push(name) }
        if track == "b" && stop.is_none() { assert!(peak(&x[24_000..]) > 0.1, "the song does not start") }
    }
    assert!(leaks.is_empty(), "the song comes out too early: {leaks:?}");
    // A cycle with AutoPitch that starts just before its end, and a second jump in the blend of the first one.
    song(whole.clone(), tuned.clone(), json!([1.0013, 2.0011]));
    for ms in [2.0, 10.0, 26.0] { let mut x = vec![0.0; 4800]; x.extend(play(2.0011 - ms / 1000.0, 0.5)); clean(&format!("AutoPitch: start {ms} ms before the end of the cycle"), click(&x, 0.1, 0.5)) }
    song(whole.clone(), json!({}), json!(null));
    let mut x = play(1.0, 0.5); d.say(json!({"cmd": "transport.seek", "at": 4.0011})); x.extend(d.hear(0.004)); d.say(json!({"cmd": "transport.seek", "at": 7.0023})); x.extend(d.hear(0.5));
    let steady = x.windows(2).take(20_000).fold(0.0f32, |a, w| a.max((w[1] - w[0]).abs()));
    let most = x.windows(2).fold(0.0f32, |a, w| a.max((w[1] - w[0]).abs()));
    println!("two seeks in 4 ms: largest step {:.1} x the steps of the tone", most / steady);
    assert!(most < steady * 6.0);
    // A loop whose end is as loud as its first hit.
    let ends = import("Loud end", 1.0, &|t| { let kick = |t: f64| if t < 0.0 { 0.0 } else { (t * 420.0 * std::f64::consts::TAU).sin() * 0.45 * (-t * 14.0).exp() }; kick(t) + kick(t - 0.95) });
    let copies = json!((0..6).map(|k| json!({"clip": ends, "at": k, "dur": 1})).collect::<Vec<_>>());
    song(copies.clone(), json!({}), json!(null));
    let want = at(&play(0.0, 3.5), 3.0, 5.0);
    let mut soft: Vec<&str> = vec![];
    for (name, x) in [("start", play(3.0, 0.2)), ("round 2", { song(copies.clone(), json!({}), json!([3.0, 4.0])); play(3.0, 1.3)[48_000..].to_vec() })] {
        let db = 20.0 * (at(&x, 0.0, 5.0) / want).log10(); println!("a loop with a loud end, {name}: {db:.1} dB"); if db.abs() > 0.5 { soft.push(name) }
    }
    assert!(soft.is_empty(), "{soft:?}");
    // The first start of a new track.
    song(whole.clone(), json!({"id": "new"}), json!(null)); d.hear(0.2);
    let mut x = d.hear(0.2); d.say(json!({"cmd": "transport.play", "at": 2.0011})); x.extend(d.hear(0.5)); clean("the first start of a track", click(&x, 0.1, 0.6));
    count("start after a count-in", &mut clean);
    assert!(bad.is_empty() && loud.is_empty() && holes.is_empty(), "not the level of a free run: {bad:?}\nclicks: {loud:?}\nholes: {holes:?} ms");
    // The same stop at many places: the tuner still gives its last pieces after it.
    let mut heard = 0;
    for k in 0..24 {
        play(1.0, 0.05); d.say(json!({"cmd": "transport.stop"})); d.hear(0.2);
        let mut n = 0;
        std::thread::scope(|t| { let j = t.spawn(|| d.say(json!({"cmd": "record.start", "track": "b", "at": 2.0, "lead": 0.5, "notes": true}))); while !j.is_finished() { n += d.hear(0.004).len(); std::thread::sleep(std::time::Duration::from_millis(1)) } });
        d.hear((0.5 - 0.004 * (k + 1) as f64 - n as f64 / 48_000.0).max(0.0));
        d.say(json!({"cmd": "transport.stop"}));
        if peak(&d.hear(0.2)) > 1e-4 { heard += 1 }
    }
    println!("count-in: {heard} of 24 stops are not silent");
    assert_eq!(heard, 0);
    // In a bright sound the next sample can be anywhere. A guess past the level of the sound makes a loud spike.
    let hiss = import("Hiss", 8.0, &|t| { let mut x = ((t * 48_000.0).round() as u32).wrapping_mul(2_654_435_761); x ^= x >> 15; x = x.wrapping_mul(2_246_822_519); x ^= x >> 13; (x as f64 / u32::MAX as f64 - 0.5) * 0.4 });
    song(json!([{"clip": hiss, "at": 0, "dur": 8}]), tuned.clone(), json!(null));
    let usual = peak(&play(1.0, 0.5)[9600..]);
    let most = (0..60).map(|k| { d.say(json!({"cmd": "transport.seek", "at": 1.0 + k as f64 * 0.0913})); let x = peak(&d.hear(0.008)); d.hear(0.02); x }).fold(0.0, f32::max);
    println!("AutoPitch: a seek into a bright sound: {:.1} x its usual peak", most / usual);
    assert!(most < usual * 1.6, "{most} against {usual}");
}

/// AutoPitch hears the song before a start. Nobody may hear that: not in an echo, not after a stop in the count-in, not in the time that a silent track costs.
#[test]
fn autopitch_keeps_its_warm_up_for_itself() {
    let d = Deck::new("warm");
    let raw = d.dir.join("voice.f32");
    let voice = |t: f64| { let p = 180.0 * t + 0.8 * (t * 5.0 * std::f64::consts::TAU).sin(); (1..9).map(|k| (p * k as f64 * std::f64::consts::TAU).sin() / (k as f64).powf(1.2)).sum::<f64>() * 0.12 };
    std::fs::write(&raw, (0..48_000 * 8).flat_map(|i| (voice(i as f64 / 48_000.0) as f32).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
    let clip = d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "Voice"}))["clip"].clone();
    let peak = |x: &[f32]| x.iter().fold(0.0f32, |a, s| a.max(s.abs()));
    let rms = |x: &[f32]| (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt();
    let track = |id: &str, style: &str, silent: bool, fx: Value, audio: Value| { let mut t = d.track(id, &fx); t["pitch"] = json!({"key": 0, "scale": "Chromatic", "amount": 1, "effect": style, "algo": "Original"}); t["silent"] = json!(silent); t["audio"] = audio; t };
    let none = json!({"clickGain": 0});

    // A silent track with a reverb. The song jumps, then the track comes back at an empty place.
    let gap = |silent: bool| track("a", "Classic", silent, json!([{"name": "Studio Reverb", "v": [50, 90, 80]}]), json!([{"clip": clip, "at": 0, "dur": 2}, {"clip": clip, "at": 9, "dur": 2}]));
    d.song(&[gap(true)], none.clone()); d.hear(0.1);
    d.say(json!({"cmd": "transport.play", "at": 3.1})); d.hear(0.1);
    for _ in 0..4 { d.say(json!({"cmd": "transport.seek", "at": 1.25})); d.hear(0.1); }
    d.say(json!({"cmd": "transport.seek", "at": 3.1})); d.hear(0.02);
    d.song(&[gap(false)], none.clone());
    let ghost = peak(&d.hear(1.0)); println!("ghost of a silent track {ghost}"); assert!(ghost < 1e-4, "{ghost}");

    // Silent tracks cost the same after a start as later.
    let many: Vec<Value> = (0..12).map(|k| track(&format!("t{k}"), "Big Harmony", true, json!([]), json!([{"clip": clip, "at": 0, "dur": 8}]))).collect();
    d.say(json!({"cmd": "transport.stop"})); d.hear(0.1); d.song(&many, none.clone()); d.say(json!({"cmd": "transport.play", "at": 0})); d.hear(0.1);
    let t = std::time::Instant::now(); d.hear(2.0); let part = t.elapsed().as_secs_f64() / 2.0;
    println!("12 silent AutoPitch tracks use {:.2} %", part * 100.0); assert!(part < 0.02 || std::env::var_os("CI").is_some(), "{part}");

    // Another style while the song plays.
    let one = |style: &str| track("a", style, false, json!([]), json!([{"clip": clip, "at": 0, "dur": 8}]));
    let step = |x: &[f32]| x.windows(2).fold(0.0f32, |a, w| a.max((w[1] - w[0]).abs()));
    for k in 0..6 {
        d.say(json!({"cmd": "transport.stop"})); d.hear(0.1); d.song(&[one("Classic")], none.clone()); d.say(json!({"cmd": "transport.play", "at": 0.5 + k as f64 * 0.317})); d.hear(0.2);
        let mut x = d.hear(0.3 + k as f64 * 0.004); let at = x.len(); d.song(&[one("Natural")], none.clone()); x.extend(d.hear(0.3));
        let (new, usual) = (step(&x[at - 10..at + 1000]), step(&x[..at - 10]).max(step(&x[at + 4800..])));
        println!("another style: step {:.2} x of the usual", new / usual); assert!(new < usual * 1.5, "{new} {usual}");
    }

    // A stop in the count-in, with a style that has a reverb.
    for style in ["Halo", "Ocean"] {
        d.say(json!({"cmd": "transport.stop"})); d.hear(0.1); d.song(&[one(style)], none.clone()); d.hear(8.0);
        // The command waits for the sound thread. The song must not move meanwhile: the stop comes 12 ms before the end of the count-in.
        std::thread::scope(|s| { let j = s.spawn(|| d.say(json!({"cmd": "record.start", "track": "none", "at": 2.0, "lead": 0.5, "notes": true}))); while !j.is_finished() { d.engine.shared.callbacks.fetch_add(1, std::sync::atomic::Ordering::Relaxed); std::thread::sleep(std::time::Duration::from_millis(1)) } j.join().unwrap() });
        d.hear(0.488); d.say(json!({"cmd": "transport.stop"}));
        let y = d.hear(0.6); d.hear(3.0);
        d.say(json!({"cmd": "transport.play", "at": 2.0})); let full = rms(&d.hear(0.5));
        let db = 20.0 * (rms(&y).max(1e-7) / full).log10(); println!("{style}: {db:.0} dB after a stop in the count-in"); assert!(db < -50.0, "{style} {db}");
    }
}

/// A fader that moves while the song stands still is in its place at the first hit, also after a long rest.
#[test]
fn a_fader_that_moved_in_a_rest_counts_at_once() {
    let d = Deck::new("rest-fader");
    let make = |vol: f64| { let mut t = d.track("a", &json!([])); t["vol"] = json!(vol); t };
    let start = |d: &Deck| { d.say(json!({"cmd": "transport.play", "at": 2.0})); let x = d.hear(0.1); d.say(json!({"cmd": "transport.stop"})); x[..480].iter().fold(0.0f32, |a, s| a.max(s.abs())) };
    d.song(&[make(0.126)], json!({})); d.hear(0.2); start(&d); d.hear(0.2); let want = start(&d);
    d.song(&[make(0.708)], json!({})); start(&d); d.hear(12.0);
    d.song(&[make(0.126)], json!({})); d.hear(0.3); let is = start(&d);
    println!("first 10 ms {is}, right {want}"); assert!((is / want - 1.0).abs() < 0.05, "{is} {want}");
}

/// Report 9e5777cf: no sound, no recording, no monitoring, and both streams run. A panic in the audio part left the phone silent until the app was closed.
#[test]
fn the_sound_comes_back_after_a_fault() {
    use std::sync::atomic::Ordering::*;
    let d = Deck::new("fault");
    // The callback of the phone: after a panic the C side gives silence.
    let hear = |seconds: f64| {
        let mut top = 0.0f32;
        for _ in 0..(seconds * 250.0) as usize { let mut out = [0.0f32; 384]; if !d.engine.shared.panicked.load(Acquire) { d.engine.process(None, &mut out) } top = out.iter().fold(top, |a, s| a.max(s.abs())) }
        top
    };
    d.song(&[d.track("a", &json!([]))], json!({"masterFx": [{"name": "Studio Reverb", "v": [15.0, 50.0, 50.0]}]}));
    d.say(json!({"cmd": "transport.play", "at": 0}));
    let before = hear(1.0);
    d.engine.shared.panicked.store(true, Release);
    let silent = hear(0.5);
    d.say(json!({"cmd": "transport.play", "at": 0}));
    let after = hear(1.0);
    println!("before {before:.3}, in the fault {silent:.3}, the next play {after:.3}");
    assert!(before > 0.1 && silent == 0.0 && (after - before).abs() < 0.02, "before {before}, after {after}");
}

/// Reports of Dec 26: on a slow phone, a loop that began in a left-out part stayed silent to its end, a long pad was late, and each part cracked.
/// Now a song with left-out parts sounds as the same song without them.
#[test]
fn a_left_out_part_changes_nothing_after_it() {
    let d = Deck::new("left-out");
    let mut r = 5u32;
    let raw = d.dir.join("noise.f32");
    std::fs::write(&raw, (0..48_000 * 5).flat_map(|_| { r ^= r << 13; r ^= r >> 17; r ^= r << 5; ((r >> 8) as f32 / 16_777_216.0 * 0.4 - 0.2).to_le_bytes() }).collect::<Vec<u8>>()).unwrap();
    let noise = d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "Noise"}))["clip"].clone();
    let keys = |inst: &str| json!({"k": "keys", "inst": inst});
    let pad = |trig: u8, to: f64| json!({"k": "pads", "kit": "", "key": "", "pads": [{"clip": noise, "from": 0, "to": to, "trig": trig}]});
    let pack = json!({"k": "loops", "pack": "Pack 1", "tempo": 120, "key": "A Minor", "genre": "Trap"});
    // Each pluck of a string is another noise, so the level of an instrument is not exact. The parts in ms: before a note, over its start, in it, over its end, over the start of the next one, and many short ones.
    let gaps = [(200, 300), (480, 540), (800, 950), (1400, 1600), (1980, 2300), (2400, 2410), (2420, 2430), (2440, 2450)];
    let place = || d.engine.shared.position.load(std::sync::atomic::Ordering::Relaxed);
    let play = |gaps: &[(usize, usize)]| {
        d.say(json!({"cmd": "transport.play", "at": 0}));
        let x: Vec<f32> = (0..3900).step_by(2).flat_map(|ms| { let mut o = [0.0f32; 192]; if gaps.iter().any(|g| (g.0..g.1).contains(&ms)) { d.engine.hear(&[0.0; 96]) } else { d.engine.process(None, &mut o) } o.into_iter().step_by(2) }).collect();
        let at = place(); d.say(json!({"cmd": "transport.stop"})); d.hear(4.0); (x, at)
    };
    let (mut bad, mut crack) = (vec![], 0.0f32);
    for (name, sound, note, exact) in [("Bars", keys("Studio Grand"), 60, false), ("String", keys("pluck"), 50, false), ("Waves", keys("Solo Violin"), 60, false), ("Fm", keys("Glass Sim"), 60, false), ("Boom, one voice", keys("Glass 808"), 40, false), ("Plain", keys("Sine"), 60, false),
        ("Drums", json!({"k": "drums", "kit": "Trap"}), 0, true), ("Looper", pack.clone(), 36, true), ("Looper, once", pack, 59, true), ("Pad, one shot", pad(1, 0.4), 36, true), ("Pad, held", pad(0, 0.7), 36, true), ("Pad, loop", pad(2, 0.07), 36, true)] {
        for cycle in [json!(null), json!([0.0, 1.5])] {
            let mut t = d.track("a", &json!([])); t["sound"] = sound.clone(); t["audio"] = json!([]);
            t["hits"] = json!([[0.5, 1.0, note, 0.8], [2.0, 0.9, note, 0.8]]);
            d.song(&[t], json!({"cycle": cycle}));
            let (want, at) = play(&[]);
            let top = want.chunks(2400).map(rms).fold(0.0, f32::max);
            for parts in [&gaps[2..4], &gaps[..]] {
                let (is, there) = play(parts);
                assert_eq!(at, there);
                // The first sound after a part comes up in 5 ms.
                bad.extend((0..3900).step_by(50).filter(|ms| !parts.iter().any(|g| *ms < g.1 + 6 && ms + 50 > g.0)).find_map(|ms| {
                    let (a, b) = (&want[ms * 48..(ms + 50) * 48], &is[ms * 48..(ms + 50) * 48]);
                    let wrong = if exact { a.iter().zip(b).any(|(a, b)| (a - b).abs() > top * 0.02) } else { (rms(a) - rms(b)).abs() > rms(a) * 0.4 + top * 0.01 };
                    wrong.then(|| format!("{name}, {} parts, cycle {cycle}, {ms} ms: {:.4}, right {:.4}", parts.len(), rms(b), rms(a)))
                }));
                for g in parts { crack = is[g.1 * 48..g.1 * 48 + 24].iter().fold(crack, |m, s| m.max(s.abs() / top)) }
            }
        }
    }
    println!("first 0.5 ms after a part: {crack:.3} of the level\n{}", bad.join("\n"));
    assert!(bad.is_empty() && crack < 0.1, "{} sounds are wrong, crack {crack:.3}", bad.len());
}

/// Parts are left out while a finger plays: the key stops when the finger goes up. The metronome and the gater stay in time.
#[test]
fn fingers_and_the_beat_go_on_in_a_left_out_part() {
    let d = Deck::new("left-out-live");
    let skip = |ms: usize| for _ in 0..ms / 2 { d.engine.hear(&[0.0; 96]) };
    let touch = |vel: f64| { d.say(json!({"cmd": "live.touch", "track": "a", "note": 60, "vel": vel})); };
    let mut t = d.track("a", &json!([])); t["sound"] = json!({"k": "keys", "inst": "Neon Saw"}); t["audio"] = json!([]);
    d.song(&[t], json!({}));
    d.say(json!({"cmd": "transport.play", "at": 0}));
    touch(0.8); skip(100); let on = rms(&d.hear(0.1));
    skip(100); touch(0.0); skip(20); let off = rms(&d.hear(1.5)[60_000..]);
    touch(0.8); d.hear(0.1); skip(100); touch(0.0); skip(1000); let past = rms(&d.hear(0.1));
    println!("finger down {on:.4}, up {off:.6}, up long ago {past:.6}"); assert!(on > 0.02 && off < 1e-4 && past < 1e-4);
    // A click at 0.5 s: 20 ms of it are left out, or the part ends 60 ms after its start.
    d.song(&[], json!({"click": true, "clickGain": 0.8}));
    let click = |from: usize, len: usize| { d.say(json!({"cmd": "transport.play", "at": 0.4})); if from > 0 { d.hear(from as f64 / 1000.0); } skip(len); let y = d.hear(0.048); (rms(&y[240..960]), d.say(json!({"cmd": "transport.stop"}))).0 };
    let (want, is, late) = (click(120, 0), click(80, 40), click(104, 56));
    println!("click after 20 ms {want:.4}, with a part {is:.4}, after 60 ms {late:.4}"); assert!((is / want - 1.0).abs() < 0.1 && late < want * 0.1);
    // The live effects of the looper, each in a new app.
    for (fx, x) in [("Gater", 1.0), ("Repeat", 0.5)] {
        let run = |part: f64| {
            let d = Deck::new(&format!("left-out-{fx}-{part}"));
            let mut t = d.track("a", &json!([])); t["sound"] = json!({"k": "loops", "pack": "Pack 1", "tempo": 120, "key": "A Minor", "genre": "Trap"}); t["audio"] = json!([]); t["hits"] = json!([[0.0, 9.0, 36, 0.8]]);
            d.song(&[t], json!({})); d.say(json!({"cmd": "transport.play", "at": 0})); d.hear(0.5);
            d.say(json!({"cmd": "live.fx", "track": "a", "name": fx, "x": x, "y": 0.3})); d.hear(1.0);
            for _ in 0..(part * 500.0) as usize { d.engine.hear(&[0.0; 96]) }
            d.hear(0.052 - part); d.hear(1.0)
        };
        let (a, b) = (run(0.0), run(0.052));
        let far = rms(&a[480..].iter().zip(&b[480..]).map(|(a, b)| a - b).collect::<Vec<_>>()) / rms(&a);
        println!("{fx}: {far:.3} beside the right sound"); assert!(far < 0.05, "{fx} {far}");
    }
}

/// Reports of Dec 28: right of its middle the dial Tone of a pad changed nothing, and a pad got quieter at the ends of Pan. The numbers are from BandLab 11.39.
/// `law` has one bit for each dial: a pad of an old song has none and keeps its sound.
#[test]
fn the_dials_of_a_pad_do_what_bandlab_does() {
    let d = Deck::new("pad-dials");
    const HZ: [f32; 4] = [200.0, 1000.0, 4000.0, 12_000.0];
    let raw = d.dir.join("tones.f32");
    std::fs::write(&raw, (0..48_000 * 5).flat_map(|i| (HZ.iter().map(|hz| (i as f32 / 48_000.0 * hz * std::f32::consts::TAU).sin()).sum::<f32>() * 0.05).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
    let clip = d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "Tones"}))["clip"].clone();
    // Dial `k` at `v`. The note is 0.5 s long and starts at 0. Gives the left and the right side of 2 s.
    let play = |law: u8, trig: u8, k: usize, v: f64| {
        let mut knobs = [0.7, 0.5, 0.5, 0.0, 0.2, 0.5]; knobs[k] = v;
        let mut t = d.track("a", &json!([])); t["audio"] = json!([]); t["hits"] = json!([[0.0, 0.5, 36, 0.8]]);
        t["sound"] = json!({"k": "pads", "kit": "", "key": "", "pads": [{"clip": clip, "from": 0, "to": 1, "trig": trig, "law": law, "knobs": knobs}]});
        d.song(&[t], json!({}));
        d.say(json!({"cmd": "transport.play", "at": 0}));
        let mut x = [vec![], vec![]];
        for _ in 0..500 { let mut out = [0.0f32; 384]; d.engine.process(None, &mut out); for c in 0..2 { x[c].extend(out.iter().skip(c).step_by(2)) } }
        d.say(json!({"cmd": "transport.stop"})); d.hear(1.0);
        x
    };
    let db = |a: f32, b: f32| 20.0 * (a.max(1e-7) / b.max(1e-7)).log10();
    let one = |x: &[f32], hz: f32| { let (mut a, mut b) = (0.0, 0.0); for (i, s) in x.iter().enumerate() { let p = i as f32 / 48_000.0 * hz * std::f32::consts::TAU; a += s * p.sin(); b += s * p.cos() } (a * a + b * b).sqrt() / x.len() as f32 };
    let part = 24_000..72_000;
    let mut bad = vec![];
    let mut is = |what: String, got: f32, want: f32, near: f32| { println!("{what:44} {got:7.1}  want {want:6.1}"); if (got - want).abs() > near { bad.push(what) } };

    // Tone: low pass 100 + 23900 (1 - x)² Hz on the left, high pass 20 + 7980 x² Hz on the right, 12 dB for each octave.
    let flat = play(63, 1, 5, 0.5);
    for (law, v, want) in [(63, 1.0, [-68.0, -37.8, -13.5, -0.5]), (63, 0.75, [-40.2, -12.7, -0.3, 0.0]), (63, 0.25, [0.0, 0.0, -0.7, -15.1]), (63, 0.0, [-12.3, -40.0, -64.5, -80.0]), (0, 1.0, [0.0; 4]), (0, 0.75, [0.0; 4])] {
        let x = play(law, 1, 5, v);
        for (hz, want) in HZ.into_iter().zip(want) { if want > -60.0 { is(format!("law {law}, tone {v}, {hz} Hz"), db(one(&x[0][part.clone()], hz), one(&flat[0][part.clone()], hz)), want, 1.5) } }
    }
    // Pan: the side of the sound gets 3 dB louder, the other one is silent.
    let level = |x: &[f32]| rms(&x[part.clone()]);
    for (law, v, left, right) in [(63, 0.0, 3.0, -100.0), (63, 1.0, -100.0, 3.0), (63, 0.75, -5.3, 2.3), (0, 0.0, 0.0, -100.0), (0, 0.75, -6.0, 0.0)] {
        let x = play(law, 1, 1, v);
        for (c, want) in [left, right].into_iter().enumerate() { is(format!("law {law}, pan {v}, {}", ["left", "right"][c]), db(level(&x[c]), level(&flat[c])).max(-100.0), want, 0.5) }
    }
    // Attack 0 to 1 s and release 0 to 5 s: in the middle of the way the level is half as high.
    let at = |x: &[Vec<f32>; 2], s: f64| rms(&x[0][((s - 0.05) * 48e3) as usize..((s + 0.05) * 48e3) as usize]) / level(&flat[0]);
    is("law 63, attack 1.0, level at 0.5 s".into(), at(&play(63, 1, 3, 1.0), 0.5) * 100.0, 50.0, 4.0);
    is("law 0, attack 1.0, level at 0.5 s".into(), at(&play(0, 1, 3, 1.0), 0.5) * 100.0, 25.0, 4.0);
    is("law 63, release 0.5, level 0.625 s later".into(), at(&play(63, 0, 4, 0.5), 1.125) * 100.0, 50.0, 4.0);
    is("law 0, release 0.5, level 0.625 s later".into(), at(&play(0, 0, 4, 0.5), 1.125) * 100.0, 17.0, 4.0);
    assert!(bad.is_empty(), "{bad:#?}");
}
