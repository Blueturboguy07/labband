//! Settings of effects that move along points: the right value at the right time, no click, and the export sounds as the playback.
use serde_json::{json, Value};
use studio_core::{bits::{Bq, Shape}, Engine};

const SR: usize = 48_000;
struct Deck { engine: Engine, dir: std::path::PathBuf, clip: String }
impl Deck {
    /// A tone of 210 Hz and 12 s.
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-lines-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mut d = Self { engine: Engine::open(&dir).unwrap(), dir, clip: String::new() };
        let raw = d.dir.join("in.f32");
        std::fs::write(&raw, (0..SR * 12).flat_map(|i| ((i as f32 / SR as f32 * 210.0 * std::f32::consts::TAU).sin() * 0.05).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        d.clip = d.say(json!({"cmd": "clip.import", "path": raw, "rate": SR, "channels": 1, "name": "Tone"}))["clip"].as_str().unwrap().into();
        d
    }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn song(&self, fx: Value, track: Value, more: Value) {
        let mut t = json!({"id": "a", "vol": 0.6, "pan": 0.5, "sound": null, "silent": false, "fx": fx, "audio": [{"clip": self.clip, "at": 0, "dur": 12}]});
        for (k, v) in track.as_object().unwrap() { t[k] = v.clone() }
        let mut s = json!({"tracks": [t], "beat": 0.5, "beats": 4, "master": 0.70795, "end": 12.0});
        for (k, v) in more.as_object().unwrap() { s[k] = v.clone() }
        self.say(json!({"cmd": "session.set", "song": s}));
    }
    fn hear(&self, seconds: f64) -> Vec<f32> {
        let mut all = vec![];
        for _ in 0..(seconds * 250.0).round() as usize { let mut out = [0.0f32; 384]; self.engine.process(None, &mut out); all.extend(out.iter().step_by(2)) }
        all
    }
    /// The playhead stands there first, like in the app.
    fn play(&self, at: f64, seconds: f64) -> Vec<f32> { self.say(json!({"cmd": "transport.seek", "at": at})); self.hear(0.1); self.say(json!({"cmd": "transport.play", "at": at})); let x = self.hear(seconds); self.say(json!({"cmd": "transport.stop"})); self.hear(0.2); x }
    fn export(&self) -> Vec<f32> { let r = self.say(json!({"cmd": "export.render", "name": "Mix"})); self.hear(0.1); let b = std::fs::read(r["path"].as_str().unwrap()).unwrap(); b[44..].chunks_exact(6).map(|f| (i32::from_le_bytes([0, f[0], f[1], f[2]]) >> 8) as f32 / 8_388_607.0).collect() }
}
impl Drop for Deck { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

/// 20 ms.
const WINDOW: usize = 960;
fn level(x: &[f32]) -> f32 { 10.0 * (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).max(1e-12).log10() }
/// The loudest part over 5 kHz in dB below the loudest sample.
fn click(x: &[f32]) -> f32 {
    let mut hp = [Bq::new(Shape::High, 5000.0, 0.54, 0.0), Bq::new(Shape::High, 5000.0, 1.3, 0.0)];
    let y: Vec<f32> = x.iter().map(|s| { let a = hp[0].run(0, *s); hp[1].run(0, a).abs() }).collect();
    20.0 * (y[960..].iter().fold(1e-7f32, |a, s| a.max(*s)) / x.iter().fold(1e-7f32, |a, s| a.max(s.abs()))).log10()
}
/// "Gain" from -30 to 30 dB on a line.
fn gain(points: Value) -> Value { json!([{"name": "Gain", "v": [0.0], "auto": [{"i": 0, "min": -30, "max": 30, "points": points}]}]) }
fn at(points: &[(f64, f64)], t: f64) -> f64 {
    let i = points.partition_point(|p| p.0 <= t);
    if i == 0 { points[0].1 } else if i == points.len() { points[i - 1].1 } else { let (a, b) = (points[i - 1], points[i]); a.1 + (b.1 - a.1) * (t - a.0) / (b.0 - a.0) }
}

/// The level of the tone is the level of the line at each time: from the start, after a jump, round a cycle, with a stretched region, and in the file.
#[test]
fn the_level_follows_the_points() {
    let d = Deck::new("level");
    let line = [(1.0, 0.5), (3.0, 0.1), (4.0, 0.1), (5.0, 0.7), (8.0, 0.3)];
    let points = json!(line.iter().map(|p| json!([p.0, p.1])).collect::<Vec<_>>());
    let mut worst = 0.0f32;
    let mut check = |name: &str, x: &[f32], plain: &[f32], time: &dyn Fn(f64) -> f64| {
        let far = x.chunks_exact(WINDOW).zip(plain.chunks_exact(WINDOW)).enumerate().map(|(k, (x, y))| {
            // After a jump of the song the line has 40 ms: the effect "Gain" itself is soft.
            let (a, b) = (time((k as f64 + 0.02) * 0.02), time((k as f64 + 0.98) * 0.02));
            if k > 2 && (b - time((k as f64 - 1.98) * 0.02) - 0.0592).abs() > 0.001 { return 0.0 }
            // The mean of a line in dB, as the level of a window hears it.
            let want = 10.0 * ((0..50).map(|i| 10f64.powf((at(&line, a + (b - a) * i as f64 / 49.0) * 60.0 - 30.0) / 10.0)).sum::<f64>() / 50.0).log10();
            ((level(x) - level(y)) as f64 - want).abs() as f32
        }).fold(0.0, f32::max);
        println!("{name:28} farthest from the line {far:.2} dB, click {:.0} dB", click(x));
        worst = worst.max(far);
        assert!(click(x) < -40.0, "{name}: {} dB", click(x));
    };
    d.song(json!([]), json!({}), json!({})); let plain = d.play(0.0, 9.0);
    d.song(gain(points.clone()), json!({}), json!({}));
    check("from the start", &d.play(0.0, 9.0), &plain, &|t| t);
    check("from 4.5 s", &d.play(4.5, 4.0), &plain, &|t| t + 4.5);
    // The song plays and jumps from 2.05 s to 5.55 s.
    d.say(json!({"cmd": "transport.seek", "at": 0.0})); d.hear(0.1); d.say(json!({"cmd": "transport.play", "at": 0.0})); let mut x = d.hear(2.048); d.say(json!({"cmd": "transport.seek", "at": 5.548})); x.extend(d.hear(2.0)); d.say(json!({"cmd": "transport.stop"})); d.hear(0.2);
    check("a jump", &x, &plain, &|t| if t < 2.048 { t } else { t + 3.5 });
    let file = d.export();
    check("the file", &file[..9 * SR], &plain, &|t| t);
    // The cycle goes from 6 s back to 4 s.
    d.song(gain(points.clone()), json!({}), json!({"cycle": [4.0, 6.0]}));
    check("a cycle", &d.play(4.0, 6.0), &plain, &|t| 4.0 + t % 2.0);
    // The region is two times as fast: the line counts in the time of the song.
    let fast = json!({"audio": [{"clip": d.clip, "at": 0, "dur": 6, "speed": 2.0}]});
    d.song(json!([]), fast.clone(), json!({})); let quick = d.play(0.0, 5.8);
    d.song(gain(points), fast, json!({}));
    check("a region with speed 2", &d.play(0.0, 5.8), &quick, &|t| t);
    assert!(worst < 0.5, "{worst} dB");
}

/// A cutoff in Hz moves evenly in octaves, and the file is the same as the playback.
#[test]
fn a_filter_and_the_blend_follow_too() {
    let d = Deck::new("filter");
    // 24 dB for each octave: two low-pass filters of the EZ EQ.
    let cut = |v: f64| json!({"name": "EZ EQ", "v": [20.0, 1000.0, 0.0, 1.0, v]});
    let mut out = vec![];
    // 210 Hz: the line is at 140 Hz, 420 Hz and 1260 Hz after 1 s, 3 s and 4.577 s.
    let (min, max) = (140.0f64, 11_340.0f64);
    let place = |hz: f64| (hz / min).ln() / (max / min).ln();
    for hz in [140.0, 420.0, 1260.0] { d.song(json!([cut(hz)]), json!({}), json!({})); out.push(level(&d.play(2.0, 1.0)[SR / 2..])); }
    let mut moving = cut(5000.0); moving["auto"] = json!([{"i": 4, "min": min, "max": max, "log": true, "points": [[1.0, 0.0], [3.0, place(420.0)], [5.0, place(420.0) * 2.0]]}]);
    d.song(json!([moving]), json!({}), json!({}));
    let (x, file) = (d.play(0.0, 6.0), d.export());
    for (k, t) in [0.8, 3.0, 3.0 + 2.0 * 3f64.ln() / 3f64.ln()].into_iter().enumerate() {
        let i = (t * SR as f64) as usize; let is = level(&x[i - 2400..i + 2400]);
        println!("cutoff at {t:.2} s: {is:.2} dB, a still filter {:.2} dB", out[k]); assert!((is - out[k]).abs() < 0.4, "{is} {}", out[k]);
    }
    let far = x.iter().zip(&file).map(|(a, b)| (a - b).abs()).fold(0.0f32, f32::max) / x.iter().fold(0.0f32, |a, s| a.max(s.abs()));
    println!("the file is {:.0} dB away from the playback", 20.0 * far.max(1e-9).log10()); assert!(far < 0.001);
    // Blend: from the plain sound to the effect alone (30 dB less).
    d.song(json!([]), json!({}), json!({})); let plain = d.play(0.0, 5.0);
    d.song(json!([{"name": "Gain", "v": [-30.0]}]), json!({"blends": [[1.0, 0.0], [3.0, 1.0]]}), json!({}));
    let x = d.play(0.0, 5.0);
    for (t, w) in [(0.5, 0.0), (2.0, 0.5), (2.5, 0.75), (4.0, 1.0)] {
        let i = (t * SR as f64) as usize; let is = level(&x[i - 480..i + 480]) - level(&plain[i - 480..i + 480]); let want = 20.0 * (1.0 - w + w * 10f32.powf(-1.5)).log10();
        println!("blend at {t} s: {is:.2} dB, right {want:.2} dB"); assert!((is - want).abs() < 0.3);
    }
    assert!(click(&x) < -50.0);
}

/// No click: when two points stand at one time, when points come and go while the song plays, when the effect goes off and on, and with a new effect in front of it.
#[test]
fn a_line_does_not_click() {
    let d = Deck::new("click");
    let more = |name: &str, change: &dyn Fn(), then: &dyn Fn()| {
        d.say(json!({"cmd": "transport.play", "at": 0.0})); d.hear(1.004); change(); let mut x = d.hear(0.5); then(); x.extend(d.hear(1.0)); d.say(json!({"cmd": "transport.stop"})); d.hear(0.2);
        println!("{name:28} {:.0} dB", click(&x)); assert!(click(&x) < -40.0, "{name}: {} dB", click(&x)); x
    };
    let steep = gain(json!([[1.3, 0.5], [1.3, 0.1], [1.7, 0.1], [1.7, 0.9]]));
    let song = |fx: Value| d.song(fx, json!({}), json!({}));
    song(steep.clone()); let x = more("two points at one time", &|| (), &|| ());
    let there = level(&x[(0.35 * SR as f64) as usize..(0.6 * SR as f64) as usize]) - level(&x[..SR / 5]); println!("{there:.1} dB, right -24.0 dB"); assert!((there + 24.0).abs() < 0.3);
    let knob = |v: f64| json!([{"name": "Gain", "v": [v]}]);
    song(knob(-20.0)); more("points come and go", &|| song(steep.clone()), &|| song(knob(-20.0)));
    let off = { let mut f = steep.clone(); f[0]["on"] = json!(false); f };
    song(steep.clone()); more("off and on", &|| song(off.clone()), &|| song(steep.clone()));
    let two = json!([{"name": "EQ3-M", "v": [0, 0, 0, 1000]}, steep[0]]);
    song(steep.clone()); let x = more("a new effect in front", &|| song(two.clone()), &|| ());
    let there = level(&x[(0.35 * SR as f64) as usize..(0.6 * SR as f64) as usize]) - level(&x[..SR / 5]); println!("{there:.1} dB, right -24.0 dB: the line stays with its effect"); assert!((there + 24.0).abs() < 0.3);
}

/// Each slider of 9 effects jumps from one end to the other and back at once. This is not louder than a person who turns the knob so far.
#[test]
fn no_slider_clicks() {
    let d = Deck::new("sliders");
    let all: [(&str, &[f64], &[(f64, f64, bool)]); 9] = [
        ("DIGI Comp", &[1.0, 69.0, -25.3, 4.0, 6.0], &[(1.0, 100.0, true), (10.0, 1000.0, true), (-60.0, 0.0, false), (1.0, 20.0, false), (0.0, 20.0, false)]),
        ("Noise Gate", &[5.0, 200.0, -60.0], &[(0.1, 100.0, true), (1.0, 1000.0, true), (-90.0, -40.0, false)]), ("DeEsser", &[14_000.0, -20.7], &[(3000.0, 16_000.0, true), (-60.0, 0.0, false)]),
        ("EQ3-M", &[0.0, 0.0, 19.9, 2000.0], &[(-30.0, 30.0, false), (-30.0, 30.0, false), (-30.0, 30.0, false), (100.0, 8000.0, true)]), ("Graphic EQ", &[0.0; 8], &[(-15.0, 15.0, false), (-15.0, 15.0, false)]),
        ("D-Delay", &[2.0, 25.0, 500.0, 6500.0, 100.0, 20.0, 0.0], &[(0.5, 20.0, true), (0.0, 100.0, false), (50.0, 1200.0, true), (1200.0, 16_000.0, true), (0.0, 100.0, false), (0.0, 100.0, false), (-12.0, 12.0, false)]),
        ("Studio Reverb", &[15.0, 50.0, 50.0], &[(0.0, 100.0, false), (0.0, 100.0, false), (0.0, 100.0, false)]), ("Clean Limiter", &[0.0, 0.0, 0.0, 0.0, 0.0, 0.0], &[(-24.0, 24.0, false), (-24.0, 0.0, false)]),
        ("BL Driver", &[2.0, 5.0, 2000.0], &[(0.0, 10.0, false), (0.0, 10.0, false), (250.0, 6500.0, true)])];
    let mut bad = vec![];
    for (name, v, sliders) in all { for (i, (min, max, log)) in sliders.iter().enumerate() {
        d.song(json!([{"name": name, "v": v, "auto": [{"i": i, "min": min, "max": max, "log": log, "points": [[1.0, 0.0], [1.0, 1.0], [1.6, 1.0], [1.6, 0.0]]}]}]), json!({}), json!({}));
        let jump = click(&d.play(0.0, 2.5)[SR / 2..]);
        let knob = |x: f64| { let mut v = v.to_vec(); v[i] = x; d.song(json!([{"name": name, "v": v}]), json!({}), json!({})) };
        knob(*min); d.hear(0.1); d.say(json!({"cmd": "transport.play", "at": 0.0})); d.hear(0.5); let mut x = d.hear(0.5); knob(*max); x.extend(d.hear(0.6)); knob(*min); x.extend(d.hear(0.9)); d.say(json!({"cmd": "transport.stop"})); d.hear(0.2);
        let hand = click(&x);
        println!("{name:14} slider {i}: the line jumps {jump:6.1} dB, the knob {hand:6.1} dB");
        if jump > -40.0 && jump > hand + 5.0 { bad.push(format!("{name} {i}")) }
    } }
    assert!(bad.is_empty(), "{bad:?}");
}

/// The line in the picture of Visual EQ: the sound behind this effect, only while somebody looks.
#[test]
fn the_picture_shows_the_sound_behind_the_effect() {
    let d = Deck::new("tones");
    let eq = |g: f32| json!([{"name": "Gain", "v": [0.0]}, {"name": "Visual EQ", "v": [50, 0, 0.17, 0, 210, g, 0.5, 1, 5000, 0, 0.17, 2]}, {"name": "Gain", "v": [-30.0]}]);
    let tones = || serde_json::from_str::<Value>(&d.engine.poll()).unwrap()["tones"].as_array().map(|a| a.iter().map(|x| x.as_f64().unwrap()).collect::<Vec<_>>());
    d.song(eq(0.0), json!({}), json!({}));
    d.play(1.0, 0.5);
    assert!(tones().is_none());
    d.say(json!({"cmd": "scope.set", "track": "a", "slot": 1}));
    let look = |g: f32| { d.song(eq(g), json!({}), json!({})); d.say(json!({"cmd": "transport.play", "at": 1.0})); d.hear(0.5); let t = tones().unwrap(); d.say(json!({"cmd": "transport.stop"})); d.hear(0.5); t };
    let (flat, up) = (look(0.0), look(12.0));
    // 210 Hz stands at place 40.8 of 0..120. The tone has 0.05 = -26 dB.
    assert_eq!(flat.len(), 121);
    assert!((flat[41] + 26.0).abs() < 1.5 && flat[41] > flat[30] + 30.0 && flat[41] > flat[60] + 30.0, "{flat:?}");
    assert!((up[41] - flat[41] - 12.0).abs() < 1.0, "{} {}", flat[41], up[41]);
    assert!(tones().unwrap().iter().all(|x| *x < -100.0), "a song that stands still has no line");
    d.say(json!({"cmd": "scope.set"}));
    assert!(tones().is_none());
}

/// The pictures of Clean Limiter and Multi-Band Comp: how loud the sound is before and behind the effect, left and right, and how far each band is held down.
#[test]
fn the_picture_shows_how_loud_the_sound_goes_in_and_out() {
    let d = Deck::new("bars");
    let look = |name: &str, v: &[f64]| {
        d.song(json!([{"name": name, "v": v}]), json!({}), json!({}));
        d.say(json!({"cmd": "scope.set", "track": "a", "slot": 0})); d.say(json!({"cmd": "transport.play", "at": 1.0})); d.hear(0.6);
        let seen: Value = serde_json::from_str(&d.engine.poll()).unwrap();
        d.say(json!({"cmd": "transport.stop"})); d.hear(0.5);
        let still: Value = serde_json::from_str(&d.engine.poll()).unwrap();
        assert!(still["bars"].as_array().unwrap().iter().all(|x| x.as_f64().unwrap() < -90.0) && still["cut"][0].as_f64().unwrap() < 0.1, "{still}");
        let list = |k: &str| (0..4).map(|i| seen[k][i].as_f64().unwrap()).collect::<Vec<_>>();
        (list("bars"), list("cut"))
    };
    // The tone has 0.05 = -26 dB, so its loudness is -29 dB. The limiter gives 8 dB, and here 6 dB more.
    let (bars, cut) = look("Clean Limiter", &[6.0, 0.0, 0.0, 0.0, 0.0, 0.0]);
    for (x, want) in bars.iter().zip([-29.0, -29.0, -15.0, -15.0]) { assert!((x - want).abs() < 0.3, "{bars:?}") }
    assert_eq!(cut, [0.0; 4]);
    let bands = |threshold: f64| { let mut v = vec![]; for hz in [1000.0, 3000.0, 6000.0, 0.0] { v.extend([threshold, hz, 5.0, 100.0, 4.0, 0.0]) } v.extend([0.0, 0.0]); look("Multi-Band Comp", &v) };
    let ((free, none), (held, cut)) = (bands(0.0), bands(-40.0));
    assert!(none.iter().all(|x| x.abs() < 0.1) && (8.0..12.0).contains(&cut[0]) && cut[3] < 0.1, "{none:?} {cut:?}");
    assert!((free[2] - held[2] - cut[0]).abs() < 0.5, "the picture shows what the ear hears: {free:?} {held:?} {cut:?}");
}

/// The points of Volume replace the fader, as in BandLab: with the same points a moved fader changes nothing.
#[test]
fn the_volume_points_replace_the_fader() {
    let d = Deck::new("fader");
    let points = json!([[1.0, 0.7], [2.0, 0.2]]);
    let mut all = vec![];
    for vol in [0.7, 0.3] { d.song(json!([]), json!({"vol": vol, "volume": points}), json!({})); all.push(d.play(0.0, 3.0)) }
    assert!(level(&all[0][..SR / 2]) > -60.0);
    assert!(all[0].iter().zip(&all[1]).all(|(a, b)| (a - b).abs() < 1e-6));
}
