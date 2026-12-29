//! AutoDetect Key, measured: sung takes of old songs, the loops and packs of the library (they know their key), and whole songs.
//! `cargo test --release --test key -- --nocapture` prints the table of one third of the sounds. ALL=1 takes all 201 and also prints each miss.
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Instant;
use studio_core::{bits::Rng, loops, Engine};

const FS: f64 = 48_000.0;
const NOTES: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
fn name((root, minor): (i32, bool)) -> String { format!("{} {}", NOTES[root as usize], if minor { "min" } else { "maj" }) }

/// Old songs that everybody knows: steps over the key note, and the beats of a note after ":".
const MAJOR: [(&str, &str); 14] = [
    ("Twinkle Twinkle", "0 0 7 7 9 9 7:2 5 5 4 4 2 2 0:2 7 7 5 5 4 4 2:2 7 7 5 5 4 4 2:2 0 0 7 7 9 9 7:2 5 5 4 4 2 2 0:2"),
    ("Ode to Joy", "4 4 5 7 7 5 4 2 0 0 2 4 4:1.5 2:.5 2:2 4 4 5 7 7 5 4 2 0 0 2 4 2:1.5 0:.5 0:2"),
    ("Amazing Grace", "-5 0:2 4:.5 0:.5 4:2 2 0:2 -3 -5:2 -5 0:2 4:.5 0:.5 4:2 2 7:4 4 7:2 4:.5 0:.5 4:2 2 0:2 -3 -5:2 -5 0:2 4:.5 0:.5 4:2 2 0:4"),
    ("Happy Birthday", "-5:.75 -5:.25 -3 -5 0 -1:2 -5:.75 -5:.25 -3 -5 2 0:2 -5:.75 -5:.25 7 4 0 -1 -3:2 5:.75 5:.25 4 0 2 0:2"),
    ("Silent Night", "7:1.5 9:.5 7 4:3 7:1.5 9:.5 7 4:3 14:2 14 11:3 12:2 12 7:3 9:2 9 12:1.5 11:.5 9 7:1.5 9:.5 7 4:3 9:2 9 12:1.5 11:.5 9 7:1.5 9:.5 7 4:3 14:2 14 17:1.5 14:.5 11 12:3 16:3 12:1.5 7:.5 4 7:1.5 5:.5 2 0:4"),
    ("Auld Lang Syne", "-5 0:1.5 0:.5 0 4 2:1.5 0:.5 2 4 0:1.5 0:.5 4 7 9:3 9 7:1.5 4:.5 4 0 2:1.5 0:.5 2 4 0:1.5 -3:.5 -3 -5 0:3"),
    ("When the Saints", "0 4 5 7:4 0 4 5 7:4 0 4 5 7:2 4:2 0:2 4:2 2:4 4 4 2 0:3 0 4:2 7:2 7 5:3 4 5 7:2 4:2 0:2 2:2 0:4"),
    ("Jingle Bells", "4 4 4:2 4 4 4:2 4 7 0:1.5 2:.5 4:4 5 5 5:1.5 5:.5 5 4 4 4:.5 4:.5 4 2 2 4 2:2 7:2 4 4 4:2 4 4 4:2 4 7 0:1.5 2:.5 4:4 5 5 5:1.5 5:.5 5 4 4 4:.5 4:.5 7 7 5 2 0:4"),
    ("Yankee Doodle", "0 0 2 4 0 4 2 -5 0 0 2 4 0:2 -1:2 0 0 2 4 5 4 2 0 -1 -5 -3 -1 0:2 0:2"),
    ("Frere Jacques", "0 2 4 0 0 2 4 0 4 5 7:2 4 5 7:2 7:.5 9:.5 7:.5 5:.5 4 0 7:.5 9:.5 7:.5 5:.5 4 0 0 -5 0:2 0 -5 0:2"),
    ("Pop hook", "7 7 9 7 4 2 0:2 2 4 4 2 0 -3 0:2 7 7 9 7 4 2 0:2 2 4 5 4 2 -1 0:2"),
    ("Pop verse", "4:.5 4:.5 4:.5 5:.5 7 4 2:.5 2:.5 2:.5 4:.5 5 2 0:.5 0:.5 0:.5 2:.5 4 0 -1:.5 0:.5 2:2 -5 0:2"),
    ("Row Your Boat", "0 0 0:.7 2:.3 4 4:.7 2:.3 4:.7 5:.3 7:2 12:.33 12:.33 12:.33 7:.33 7:.33 7:.33 4:.33 4:.33 4:.33 0:.33 0:.33 0:.33 7:.7 5:.3 4:.7 2:.3 0:2"),
    ("Joy to the World", "12:2 11:1.5 9:.5 7:3 5 4:2 2:2 0:3 7 9:3 9 11:3 11 12:4 12 12 11 9 7 7:1.5 5:.5 4 12 12 11 9 7 7:1.5 5:.5 4 4 4 4 4 4:.5 5:.5 7:3 5:.5 4:.5 2 2 2 2:.5 4:.5 5:3 4:.5 2:.5 0 12:2 9 7:1.5 5:.5 4 5 4:2 2:2 0:4"),
];
const MINOR: [(&str, &str); 11] = [
    ("Greensleeves", "0 3:2 5 7:1.5 8:.5 7 5:2 2 -2:1.5 0:.5 2 3:2 0 0:1.5 -1:.5 0 2:2 -1 -5:2 0 3:2 5 7:1.5 8:.5 7 5:2 2 -2:1.5 0:.5 2 3:1.5 2:.5 0 -1:1.5 -3:.5 -1 0:4"),
    ("Rising Sun", "0 0:2 2 3 7 5 0:3 12 12:2 10 7 5 7:3 12 12:2 10 7 5 0:3 0 0 3 0 -1 0:4"),
    ("God Rest Ye", "0 0 7 7 5 3 2 0 -2 0 2 3 5 7:3 0 0 7 7 5 3 2 0 -2 0 2 3 5 7:3 7 8 5 7 8 10 12 7 5 3 0 2 3 5:2 3 5 7:2 8 7 7 5 3 2 0:2 3:.5 2:.5 0 5:2 3 5 7 8 10 12 7 5 3 2 0:3"),
    ("Three Kings", "7:2 5 3:2 0 2 3 2 0:3 7:2 5 3:2 0 2 3 2 0:3 3:2 3 5:2 5 7:2 7 10 8 7 5 7 5 3:2 2 0:3"),
    ("Drunken Sailor", "7 7:.5 7:.5 7 7:.5 7:.5 7 0 3 7 5 5:.5 5:.5 5 5:.5 5:.5 5 -2 2 5 7 7:.5 7:.5 7 7:.5 7:.5 7 9 10 12 10 7 5 2 0:2 0:2"),
    ("Trap melody", "0:.5 0:.5 3:.5 0:.5 -2:.5 0:1.5 0:.5 0:.5 3:.5 5:.5 3:.5 0:1.5 7:.5 7:.5 5:.5 3:.5 5:.5 3:1.5 0:.5 3:.5 0:.5 -2:.5 0:2"),
    ("Slow R&B", "7 5:.5 3:.5 5 3 0:2 3 5:.5 7:.5 8 7 5:2 10 8:.5 7:.5 5 3 2:2 3 2:.5 0:.5 -2 2 0:2"),
    ("Latin verse", "7:.5 7:.5 8:.5 7:.5 5:.5 3:.5 5 3:.5 3:.5 5:.5 3:.5 2:.5 0:.5 2 0:.5 0:.5 2:.5 3:.5 5:.5 3:.5 2 2:.5 3:.5 2:.5 -1:.5 0:2"),
    ("Volga Boatmen", "3:2 0 5 0:4 3:2 0 5 0:3 3 7:2 5:.5 8:.5 7 5 3 5 3:2 0 5 0:4"),
    ("Rap on two notes", "0:.5 0:.5 0:.5 0:.5 0:.5 0:.5 3:.5 0:.5 0:.5 0:.5 0:.5 -2:.5 0 0:.5 0:.5 0:.5 0:.5 3:.5 3:.5 0:.5 0:.5 -2:.5 -2:.5 0:2 7:.5 7:.5 5:.5 3:.5 0:2"),
    ("Scarborough", "0:2 0 7:2 7 2:1.5 3:.5 2 0:3 7 10 12:2 10 7 9 5 7:3 12:2 12 10:2 7 7 5 3 2 -2:3 0:2 7 5:2 3 2 0 -2 0:3"),
];
fn notes(text: &str) -> Vec<(f64, f64)> { text.split(' ').map(|w| { let mut p = w.split(':'); (p.next().unwrap().parse().unwrap(), p.next().map_or(1.0, |d| d.parse().unwrap())) }).collect() }

/// How a person sings: `miss` = how far a note is off (cents), `off` = the whole take is off, `air` = noise of the room and the breath.
#[derive(Clone, Copy)]
struct Singer { beat: f64, low: bool, miss: f64, off: f64, air: f64, seed: u32 }
/// A voice: a glottis with harmonics, the formants of five vowels, glides, vibrato, consonants, breaths and a small room.
fn sing(tune: &[(f64, f64)], key: i32, s: Singer) -> Vec<f32> {
    let mut rng = Rng(s.seed | 1);
    // The key note lies where this voice is comfortable.
    let (floor, ceil) = if s.low { (43.0, 62.0) } else { (55.0, 74.0) };
    let (lo, hi) = tune.iter().fold((99.0f64, -99.0f64), |a, n| (a.0.min(n.0), a.1.max(n.0)));
    let base = (0..12).map(|o| key as f64 + 12.0 * o as f64).min_by(|a, b| { let far = |t: f64| (floor + ceil - (2.0 * t + lo + hi)).abs(); far(*a).total_cmp(&far(*b)) }).unwrap();
    const VOWELS: [[(f64, f64); 4]; 5] = [[(730.0, 1.0), (1090.0, 0.5), (2440.0, 0.12), (3400.0, 0.08)], [(530.0, 1.0), (1840.0, 0.28), (2480.0, 0.15), (3500.0, 0.08)], [(300.0, 1.0), (2250.0, 0.2), (3000.0, 0.15), (3600.0, 0.08)], [(570.0, 1.0), (840.0, 0.6), (2410.0, 0.08), (3300.0, 0.06)], [(320.0, 1.0), (870.0, 0.4), (2240.0, 0.06), (3300.0, 0.04)]];
    let (mut out, mut phase, mut at, mut sway) = (vec![0.0f32; 12_000], 0.0f64, base + tune[0].0, 0.0f64);
    for (k, (step, beats)) in tune.iter().enumerate() {
        let n = (beats * s.beat * FS) as usize;
        let goal = base + step + (s.off + s.miss * (rng.unit() + rng.unit() + rng.unit() - 1.5) as f64 * 2.0) / 100.0;
        let vowel = VOWELS[(rng.unit() * 4.99) as usize];
        let hard = rng.unit() > 0.4;
        let breath = k % 8 == 7;
        for i in 0..n {
            let t = i as f64 / FS;
            // A real voice arrives from below.
            let glide = 0.05 + 0.03 * (k % 3) as f64;
            let aim = goal - if beats * s.beat > 0.3 { 0.4 * (-t / 0.06).exp() } else { 0.0 };
            at += (aim - at) / (glide * FS) * 2.5;
            if i % 480 == 0 { sway = sway * 0.9 + (rng.unit() as f64 - 0.5) * 0.06 }
            let vib = if t > 0.25 { 0.25 * ((t - 0.25) * 3.0).min(1.0) * (t * 34.5).sin() } else { 0.0 };
            let hz = 440.0 * ((at + vib + sway - 69.0) / 12.0).exp2();
            phase = (phase + hz / FS).fract();
            let end = beats * s.beat - t;
            let env = ((t - if hard { 0.05 } else { 0.0 }) * 40.0).clamp(0.0, 1.0) * (end * if breath { 6.0 } else { 30.0 }).clamp(0.0, 1.0);
            let mut y = 0.0;
            if env > 0.0 {
                let (c, mut a, mut b) = (2.0 * (phase * std::f64::consts::TAU).cos(), 0.0, (phase * std::f64::consts::TAU).sin());
                let mut h = 1.0;
                while h * hz < 4500.0 {
                    let f = h * hz;
                    let g: f64 = 0.02 + vowel.iter().map(|(c, g)| { let x = (f - c) / (60.0 + c * 0.06); g / (1.0 + x * x) }).sum::<f64>();
                    y += b * g / h.powf(0.6);
                    let next = c * b - a; a = b; b = next; h += 1.0;
                }
            }
            let noise = (rng.unit() - 0.5) as f64;
            let hiss = if hard && t < 0.05 { 0.12 } else if breath && end < 0.15 { 0.05 } else { 0.004 } + s.air;
            out.push((y * env * 0.22 + noise * hiss) as f32);
        }
    }
    out.extend(vec![0.0; 12_000]);
    for d in [1553usize, 2447, 3761] { for i in d..out.len() { out[i] += out[i - d] * 0.12 } }
    let top = out.iter().fold(0.0f32, |a, x| a.max(x.abs()));
    for x in &mut out { *x *= 0.5 / top }
    out
}

struct Desk { engine: Engine, dir: PathBuf, sum: std::cell::RefCell<Vec<(String, [usize; 8], f64, f64)>>, misses: std::cell::RefCell<Vec<String>> }
/// What came out. Relative = the same seven notes (C major and A minor), so the tuning is right too.
const KINDS: [&str; 8] = ["all", "right", "relative", "fifth", "parallel", "other", "no answer", "error"];
impl Desk {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("studio-key-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        Self { engine: Engine::open(&dir).unwrap(), dir, sum: Default::default(), misses: Default::default() }
    }
    fn raw(&self, v: Value) -> Value { serde_json::from_str(&self.engine.command(&v.to_string())).unwrap() }
    fn cmd(&self, v: Value) -> Value { let r = self.raw(v); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn file(&self, x: &[f32], channels: usize, rate: f64) -> String {
        let path = self.dir.join("in.f32");
        std::fs::write(&path, x.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        self.cmd(json!({"cmd": "clip.import", "path": path, "rate": rate, "channels": channels, "name": "take"}))["clip"].as_str().unwrap().into()
    }
    fn detect(&self, tracks: Value, id: &str) -> (Value, f64) {
        self.cmd(json!({"cmd": "session.set", "song": {"tracks": tracks, "beat": 0.5, "beats": 4, "master": 0.70795, "end": 4.0}}));
        let from = Instant::now();
        (self.raw(json!({"cmd": "clip.key", "track": id})), from.elapsed().as_secs_f64() * 1000.0)
    }
    fn note(&self, group: &str, what: &str, want: (i32, bool), (r, ms): (Value, f64)) {
        let got = r["result"]["root"].as_i64().map(|x| (x as i32, r["result"]["minor"] == true));
        let kind = if r["ok"] != true { 7 } else { match got {
            None => 6,
            Some(g) if g == want => 1,
            Some(g) if g.1 != want.1 && g.0 == (want.0 + if want.1 { 3 } else { 9 }) % 12 => 2,
            Some(g) if g.1 == want.1 && matches!((g.0 - want.0).rem_euclid(12), 5 | 7) => 3,
            Some(g) if g.0 == want.0 => 4,
            _ => 5,
        } };
        let mut sum = self.sum.borrow_mut();
        let at = sum.iter().position(|s| s.0 == group).unwrap_or_else(|| { sum.push((group.into(), [0; 8], 0.0, 0.0)); sum.len() - 1 });
        let s = &mut sum[at];
        s.1[0] += 1; s.1[kind] += 1; s.2 += ms; s.3 = s.3.max(ms);
        if kind != 1 { self.misses.borrow_mut().push(format!("{group}: {what} is {}, not {} ({})", got.map_or("nothing".into(), name), name(want), KINDS[kind])) }
    }
    /// One sound in one region.
    fn one(&self, clip: &str, seconds: f64) -> (Value, f64) { self.detect(json!([{"id": "t", "vol": 0.7, "pan": 0.5, "sound": null, "audio": [{"clip": clip, "at": 0.0, "dur": seconds, "from": 0.0}]}]), "t") }
    fn table(&self) {
        println!("{:<34}{}   ms (mean, most)", "", KINDS.map(|k| format!("{k:>10}")).concat());
        let mut all = [0; 8];
        for (g, n, ms, top) in self.sum.borrow().iter() { println!("{g:<34}{}   {:.0}, {top:.0}", n.map(|k| format!("{k:>10}")).concat(), ms / n[0] as f64); for i in 0..8 { all[i] += n[i] } }
        println!("{:<34}{}", "together", all.map(|k| format!("{k:>10}")).concat());
        if std::env::var("ALL").is_ok() { for m in self.misses.borrow().iter() { println!("  {m}") } }
    }
    fn part(&self, group: &str, kinds: &[usize]) -> f64 { let s = self.sum.borrow(); let n = s.iter().filter(|s| s.0.starts_with(group)).fold([0; 8], |mut a, s| { for i in 0..8 { a[i] += s.1[i] } a }); kinds.iter().map(|k| n[*k]).sum::<usize>() as f64 / n[0].max(1) as f64 }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

fn skip(i: usize) -> bool { i % 3 != 0 && std::env::var("ALL").is_err() }
/// Tunes with a key of their own for each one.
fn tunes() -> impl Iterator<Item = (usize, &'static str, Vec<(f64, f64)>, bool)> { MAJOR.iter().map(|t| (t, false)).chain(MINOR.iter().map(|t| (t, true))).enumerate().map(|(i, ((n, t), m))| (i, *n, notes(t), m)) }

#[test]
fn keys_of_real_sounds() {
    let d = Desk::new("set");
    for (i, title, tune, minor) in tunes() {
        if skip(i) { continue }
        for (turn, (group, how)) in [
            ("sung, clean", Singer { beat: 0.5, low: false, miss: 12.0, off: 0.0, air: 0.0, seed: 11 }),
            ("sung, clean", Singer { beat: 0.42, low: true, miss: 12.0, off: 0.0, air: 0.0, seed: 23 }),
            ("sung, out of tune (30 cents)", Singer { beat: 0.5, low: true, miss: 30.0, off: 0.0, air: 0.01, seed: 37 }),
            ("sung, all 40 cents too high", Singer { beat: 0.46, low: false, miss: 15.0, off: 40.0, air: 0.0, seed: 41 }),
            ("sung, noisy room", Singer { beat: 0.5, low: false, miss: 20.0, off: 0.0, air: 0.06, seed: 53 }),
        ].into_iter().enumerate() {
            let key = ((i * 5 + turn * 7) % 12) as i32;
            let x = sing(&tune, key, Singer { seed: how.seed + i as u32 * 97, ..how });
            d.note(group, title, (key, minor), d.one(&d.file(&x, 1, FS), x.len() as f64 / FS));
        }
    }
    // The loops of the library: two bars or more of one instrument.
    let mut rng = Rng(77);
    for kind in ["Guitar", "Pluck", "Pad", "Vox", "Chord", "Bell", "Lead", "Bass"] {
        for (k, genre) in ["Trap", "Pop", "House", "Lofi", "R&B", "Afro"].iter().enumerate() {
            let key = (rng.below(12) as i32, k % 2 == 0);
            if skip(k) { continue }
            let clip = format!("lib:{genre}_{kind}_{}|4|{}|{} {}|{genre}", k + 1, 80 + k * 12, NOTES[key.0 as usize], if key.1 { "Minor" } else { "Major" });
            d.note(if kind == "Bass" { "loops, bass alone" } else { "loops, one instrument" }, &clip, key, d.one(&clip, 4.0 * 240.0 / (80 + k * 12) as f64));
        }
    }
    // A full beat, as an imported song of the library.
    for (i, (title, genre, tempo)) in [("Paper Lanes", "Hip Hop", 91), ("Lantern", "Hip Hop", 86), ("Rooks", "Trap", 135), ("Satin Sky", "R&B & Soul", 85), ("Basilica", "Trap", 160), ("If You Stay", "R&B & Soul", 115), ("Rosewater", "Trap", 96), ("Say It Twice", "Dance & EDM", 140), ("Turning Back", "Rock", 116), ("Like Coming Home Again", "Pop", 125), ("Small Hours", "Lofi", 78)].iter().enumerate() {
        if skip(i) { continue }
        for (k, minor) in [(i * 7 % 12, true), ((i * 7 + 4) % 12, false)] {
            let clip = format!("lib:{title}|8|{tempo}|{} {}|{genre}", NOTES[k], if minor { "Minor" } else { "Major" });
            d.note("full beats with drums and bass", &clip, (k as i32, minor), d.one(&clip, 8.0 * 240.0 / *tempo as f64));
        }
    }
    // A whole song of 4 minutes: the parts of a pack come in and go out, a voice sings over it. Mixed to one stereo file.
    for (i, (pack, tempo, key, genre)) in [("Concrete Looper", 110.0, (8, true), "Trap"), ("Night Bus Garage", 132.0, (2, true), "House"), ("Paper Lofi Pocket", 82.0, (5, false), "Lofi"), ("Velvet Soul Pocket", 90.0, (9, true), "R&B"), ("Afrostep Pocket", 110.0, (4, true), "Afro"), ("Harbor Drill Pocket", 142.0, (5, true), "Drill")].into_iter().enumerate() {
        if skip(i) { continue }
        let parts = loops::pack(pack, tempo, loops::Key { root: key.0, minor: key.1 }, genre);
        let (len, n) = (parts[0].audio.len(), (240.0 * FS) as usize * 2);
        let mut mix = vec![0.0f32; n];
        for (turn, block) in mix.chunks_mut(len).enumerate() {
            let on: &[usize] = match turn / 4 % 5 { 0 => &[9], 1 => &[0, 4, 9], 2 => &[1, 4, 8, 12], 3 => &[1, 5, 10, 13, 16], _ => &[0, 5, 8, 17] };
            for p in on { for (a, b) in block.iter_mut().zip(parts[*p].audio.iter()) { *a += b * 0.6 } }
        }
        let rate = if i % 2 == 0 { 48_000.0 } else { 44_100.0 };
        let f = d.file(&mix, 2, rate);
        // At another rate the same numbers play slower and lower: 44.1 instead of 48 is 1.47 semitones down, so the tuning is off by half a semitone too.
        if rate == 48_000.0 { d.note("song of 4 minutes", pack, key, d.one(&f, 240.0)) } else {
            let down = ratio(&mix, 48_000.0 / 44_100.0);
            d.note("song of 4 minutes, 44.1 kHz", pack, key, d.one(&d.file(&down, 2, rate), 240.0))
        }
    }
    d.table();
    // At least so many of 100 are right, and right or relative.
    for (g, right, near) in [("sung", 80.0, 88.0), ("loops, one", 55.0, 75.0), ("full", 45.0, 70.0), ("", 70.0, 82.0)] {
        let (a, b) = (d.part(g, &[1]) * 100.0, d.part(g, &[1, 2]) * 100.0);
        println!("{}: right {a:.0} %, right or relative {b:.0} %", if g.is_empty() { "all" } else { g });
        assert!(a >= right && b >= near, "{g}: {a:.0} % right, {b:.0} % right or relative");
    }
}
/// The same sound at another rate.
fn ratio(x: &[f32], step: f64) -> Vec<f32> { let n = (x.len() as f64 / 2.0 / step) as usize; (0..n * 2).map(|i| { let at = (i / 2) as f64 * step; let (a, f) = (at as usize, at.fract() as f32); let g = |k: usize| x.get(k * 2 + i % 2).copied().unwrap_or(0.0); g(a) * (1.0 - f) + g(a + 1) * f }).collect() }

#[test]
fn keys_of_every_kind_of_track() {
    let d = Desk::new("kinds");
    let x = sing(&notes(MAJOR[1].1), 7, Singer { beat: 0.5, low: false, miss: 12.0, off: 0.0, air: 0.0, seed: 5 });
    let (long, f) = (x.len() as f64 / FS, d.file(&x, 1, FS));
    // `want`: the key, the reason why there is none, or "" for any answer.
    let show = |what: &str, want: &str, (r, ms): (Value, f64)| {
        let got = if r["ok"] != true { r["error"].as_str().unwrap_or("?").to_string() } else { r["result"]["root"].as_i64().map_or("no answer".into(), |k| name((k as i32, r["result"]["minor"] == true))) };
        println!("{what:<44} {got} {ms:.0} ms");
        assert!(want.is_empty() || got == want, "{what}: {got}, not {want}");
    };
    let track = |more: Value| { let mut t = json!({"id": "t", "vol": 0.7, "pan": 0.5, "sound": null, "audio": [{"clip": f, "at": 0.0, "dur": long, "from": 0.0}]}); for (k, v) in more.as_object().unwrap() { t[k] = v.clone() } json!([t]) };
    println!("a take of Ode to Joy in G major, {long:.0} s");
    show("as it is", "G maj", d.detect(track(json!({})), "t"));
    show("muted, volume 0, panned", "G maj", d.detect(track(json!({"silent": true, "vol": 0.0, "pan": 1.0})), "t"));
    for db in [-20.0, -30.0, -40.0, -50.0, -60.0f64] { let q: Vec<f32> = x.iter().map(|s| s * 10f64.powf(db / 20.0) as f32).collect(); show(&format!("{db} dB quieter"), "G maj", d.one(&d.file(&q, 1, FS), long)) }
    let cut = |list: &[(f64, f64, f64)]| Value::Array(list.iter().map(|(at, dur, from)| json!({"clip": f, "at": at, "dur": dur, "from": from})).collect());
    show("three regions with holes", "G maj", d.detect(track(json!({"audio": cut(&[(2.0, 4.0, 0.0), (20.0, 5.0, 4.0), (60.0, long - 9.0, 9.0)])})), "t"));
    show("the take begins at 5:00", "G maj", d.detect(track(json!({"audio": cut(&[(300.0, long, 0.0)])})), "t"));
    show("the first 2 s only", "", d.detect(track(json!({"audio": cut(&[(0.0, 2.0, 0.0)])})), "t"));
    show("0.1 s", "no answer", d.detect(track(json!({"audio": cut(&[(0.0, 0.1, 1.0)])})), "t"));
    let both: Vec<f32> = x.iter().flat_map(|s| [*s, *s * 0.6]).collect(); show("stereo", "G maj", d.one(&d.file(&both, 2, FS), long));
    let phase: Vec<f32> = x.iter().flat_map(|s| [*s, -*s]).collect(); show("stereo, right side turned around", "G maj", d.one(&d.file(&phase, 2, FS), long));
    let slow = ratio(&both, FS / 44_100.0); show("44.1 kHz", "G maj", d.one(&d.file(&slow, 2, 44_100.0), long));
    show("no region", "track_empty", d.detect(track(json!({"audio": []})), "t"));
    show("only silence", "track_empty", d.one(&d.file(&vec![0.0; 480_000], 1, FS), 10.0));
    show("no such track", "track_empty", d.detect(track(json!({})), "other"));
    show("the sound file is missing", "clip_missing", d.one("take-gone-1", 10.0));
    let mut rng = Rng(9); let hiss: Vec<f32> = (0..480_000).map(|_| (rng.unit() - 0.5) * 0.3).collect(); show("only noise", "no answer", d.one(&d.file(&hiss, 1, FS), 10.0));
    for (kind, tempo) in [("Trap", 140), ("House", 124), ("BoomBap", 90), ("Afro", 105)] { show(&format!("drums only, {kind}"), "", d.one(&format!("lib:{kind}_Drums_{tempo}|4|{tempo}|C Major|{kind}"), 960.0 / tempo as f64)) }
    // Chords of a piano: i, VI, III, VII in E minor.
    let hits: Vec<Value> = [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]].iter().cycle().take(8).enumerate().flat_map(|(i, c)| c.map(|n| json!([i as f64 * 2.0, 1.9, n, 0.8]))).collect();
    show("instrument (piano, E minor)", "", d.detect(json!([{"id": "t", "vol": 0.7, "pan": 0.5, "sound": {"k": "keys", "inst": "Studio Grand"}, "hits": hits}]), "t"));
}
