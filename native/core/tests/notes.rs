//! Audio-to-MIDI, measured: sounds with known notes go through `clip.midi`, and the notes that come back are compared with the known ones.
//! `cargo test --release --test notes -- --nocapture` prints the table. SHOW=voice prints the notes of the kinds with this text in their name.
use serde_json::{json, Value};
use std::f64::consts::TAU;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use studio_core::{bits::Rng, sampler::{Inst, Source, REAL}, synth::{self, Hit, Sound}, Engine};

const FS: f64 = 48_000.0;
/// Start and length (s), MIDI number, force.
#[derive(Clone, Copy, Debug)]
struct Note { at: f64, len: f64, m: f64, v: f64 }
fn n(at: f64, len: f64, m: f64, v: f64) -> Note { Note { at, len, m, v } }
fn hz(m: f64) -> f64 { 440.0 * ((m - 69.0) / 12.0).exp2() }

/// A tune inside of `lo..=hi` in C major: steps, some leaps, some notes two times. `beats` are the lengths that it takes, `hold` = the part of each length that sounds.
fn tune(seed: u32, lo: i32, hi: i32, count: usize, beats: &[f64], hold: f64) -> Vec<Note> {
    let (mut r, scale) = (Rng(seed | 1), (lo..=hi).filter(|m| [0, 2, 4, 5, 7, 9, 11].contains(&m.rem_euclid(12))).collect::<Vec<_>>());
    for _ in 0..9 { r.bits(); }
    let (mut at, mut k, mut out) = (0.5, scale.len() / 2, vec![]);
    for _ in 0..count {
        let len = beats[r.below(beats.len())];
        out.push(n(at, len * hold, scale[k] as f64, 0.45 + 0.55 * r.unit() as f64));
        at += len;
        let by = [0, 1, 1, -1, -1, 2, -2, 3, -3, 4, -5][r.below(11)];
        k = (k as i32 + by).clamp(0, scale.len() as i32 - 1) as usize;
    }
    out
}
fn end(l: &[Note]) -> usize { ((l.iter().map(|x| x.at + x.len).fold(0.0, f64::max) + 0.6) * FS) as usize }

/// How a person sings. `soft` = the share of the notes that begin without a consonant, `slide` = the time of the way to the next note (s), `sway` = vibrato (semitones),
/// `below` = how far under the note the voice begins after a silence, `bright` = how strong the high tones are, `turn` = in the middle of each note the vowel changes, and the voice gets so much softer or louder (dB).
#[derive(Clone, Copy)]
struct Singer { soft: f32, slide: f64, sway: f64, below: f64, bright: f64, air: f64, turn: f64 }
const SINGER: Singer = Singer { soft: 0.5, slide: 0.06, sway: 0.3, below: 0.5, bright: 1.0, air: 0.003, turn: 0.0 };
/// A voice with the formants of five vowels. A note with a consonant begins after 45 ms of breath: the known start is where its tone begins. Without one, the voice slides,
/// and the start is the middle of the way. Two equal notes without a consonant do not exist: the second one gets a soft "n" before it (the tone goes on, half as loud, for 50 ms). A singer puts the vowel on the beat, not the consonant.
fn sing(l: &mut [Note], s: Singer, seed: u32) -> Vec<f32> {
    const VOWELS: [[(f64, f64); 4]; 5] = [[(730.0, 1.0), (1090.0, 0.5), (2440.0, 0.12), (3400.0, 0.08)], [(530.0, 1.0), (1840.0, 0.28), (2480.0, 0.15), (3500.0, 0.08)], [(300.0, 1.0), (2250.0, 0.2), (3000.0, 0.15), (3600.0, 0.08)], [(570.0, 1.0), (840.0, 0.5), (2410.0, 0.08), (3300.0, 0.05)], [(320.0, 1.0), (870.0, 0.25), (2240.0, 0.04), (3200.0, 0.03)]];
    let mut r = Rng(seed | 1);
    let frames = end(l);
    // For each note: does it begin with a consonant, and its vowel.
    let how: Vec<(bool, usize)> = (0..l.len()).map(|k| (k == 0 || l[k].at - l[k - 1].at - l[k - 1].len > 0.02 || r.unit() >= s.soft, r.below(5))).collect();
    let (mut out, mut phase, mut shake) = (vec![0.0f32; frames], 0.0f64, 0.0f64);
    for (i, o) in out.iter_mut().enumerate() {
        let t = i as f64 / FS;
        if i % 480 == 0 { shake = shake * 0.9 + (r.unit() as f64 - 0.5) * 0.06 }
        // The note that sounds now. With a soft start the way from the last one is half before it.
        let k = l.iter().rposition(|x| t >= x.at);
        let next = k.map_or(0, |k| k + 1);
        let way = |x: f64| { let x = (x / s.slide + 0.5).clamp(0.0, 1.0); x * x * (3.0 - 2.0 * x) };
        let mut y = 0.0; let mut hiss = s.air;
        if let Some(k) = k {
            let (x, since) = (l[k], t - l[k].at);
            let mut m = x.m;
            if !how[k].0 { m = l[k - 1].m + (x.m - l[k - 1].m) * way(since) } else { m -= s.below * (-since / 0.03).exp() }
            if next < l.len() && !how[next].0 { m += (l[next].m - m) * way(t - l[next].at) }
            if since > 0.2 { m += s.sway * ((since - 0.2) * 4.0).min(1.0) * (since * 5.5 * TAU).sin() }
            let left = x.at + x.len - t - if next < l.len() && how[next].0 && l[next].at - x.at - x.len < 0.02 { 0.055 } else { 0.0 };
            let mut env = ((left * 30.0).clamp(0.0, 1.0)) * (if how[k].0 { (since * 50.0).min(1.0) } else { 1.0 });
            if next < l.len() && !how[next].0 { env = 1.0 }
            if next < l.len() && !how[next].0 && l[next].m == x.m && l[next].at - t < 0.05 { env *= 0.45 }
            if env > 0.0 {
                let f = hz(m + shake);
                phase = (phase + f / FS).fract();
                let (c, mut a, mut b) = (2.0 * (phase * TAU).cos(), 0.0, (phase * TAU).sin());
                let mut h = 1.0;
                // The way to the next vowel takes 60 ms.
                let over = if s.turn != 0.0 { ((since - x.len * 0.45) / 0.06).clamp(0.0, 1.0) } else { 0.0 };
                env *= 10f64.powf(if k % 2 == 0 { -s.turn } else { s.turn } * over / 20.0) * if k % 2 == 1 && s.turn != 0.0 { 0.5 } else { 1.0 };
                let shape = |v: usize, w: f64| VOWELS[v].iter().map(|(c, g)| { let x = (w - c) / (60.0 + c * 0.06); g / (1.0 + x * x) }).sum::<f64>();
                while h * f < 4500.0 {
                    let w = h * f;
                    let g: f64 = 0.02 + shape(how[k].1, w) * (1.0 - over) + if over > 0.0 { shape((how[k].1 + 2) % 5, w) * over } else { 0.0 };
                    y += b * if s.bright < 0.2 { 1.0 / (h * h * h) } else { g * s.bright.powf(h - 1.0) / h.powf(0.6) };
                    let up = c * b - a; a = b; b = up; h += 1.0;
                }
                y *= env * (0.35 + 0.65 * x.v);
            }
        }
        // The consonant before the tone.
        if next < l.len() && how[next].0 && (0.0..0.045).contains(&(l[next].at - t)) { hiss += if s.bright < 0.2 { 0.0 } else { 0.07 } }
        *o = (y * 0.22 + r.noise() as f64 * hiss) as f32;
    }
    loud(&mut out, 0.4);
    out
}
fn loud(x: &mut [f32], top: f32) { let now = x.iter().fold(1e-9f32, |a, s| a.max(s.abs())); for s in x { *s *= top / now } }
/// Somebody whistles: one tone with a little air, and short ways between the notes.
fn whistle(l: &[Note]) -> Vec<f32> {
    let (mut r, mut phase, mut m, mut lp) = (Rng(77), 0.0, l[0].m, 0.0f64);
    let mut out: Vec<f32> = (0..end(l)).map(|i| {
        let t = i as f64 / FS;
        let Some(x) = l.iter().rev().find(|x| t >= x.at) else { return 0.0 };
        m += (x.m + 0.12 * (t * 5.0 * TAU).sin() - m) / (0.012 * FS);
        phase = (phase + hz(m) / FS).fract();
        let env = ((t - x.at) * 40.0).min((x.at + x.len - t) * 40.0).clamp(0.0, 1.0);
        lp += (r.noise() as f64 - lp) * 0.2;
        ((phase * TAU).sin() * (0.5 + 0.5 * x.v) * env + lp * 0.05 * env) as f32
    }).collect();
    loud(&mut out, 0.3);
    out
}
/// A string that is plucked (Karplus and Strong), damped at the end of its note. Long notes ring out.
fn pluck(l: &[Note], ring: f64) -> Vec<f32> {
    let mut out = vec![0.0f32; end(l)];
    for (k, x) in l.iter().enumerate() {
        // The line is half a sample longer because of its filter.
        let (mut r, period) = (Rng(k as u32 * 977 + 5), FS / hz(x.m) - 0.5);
        let (size, from, fall) = (period as usize, (x.at * FS) as usize, 0.001f64.powf(1.0 / (hz(x.m) * ring)));
        let part = period - size as f64;
        let mut y: Vec<f64> = (0..size + 2).map(|_| r.noise() as f64).collect();
        for _ in 0..3 { for i in 1..y.len() { y[i] = (y[i] + y[i - 1]) * 0.5 } }
        for i in 0..((x.len + 0.06) * FS) as usize {
            let back = |d: usize| y[y.len() - size - d] * (1.0 - part) + y[y.len() - size - d - 1] * part;
            let now = (back(0) + back(1)) * 0.5 * fall;
            let t = i as f64 / FS;
            if let Some(o) = out.get_mut(from + i) { *o += (now * (0.3 + 0.7 * x.v) * ((x.len + 0.05 - t) * 20.0).clamp(0.0, 1.0)) as f32 }
            y.push(now);
        }
    }
    loud(&mut out, 0.5);
    out
}
/// The core plays the notes with one of its own instruments.
fn play(sound: &Sound, l: &[Note]) -> Vec<f32> {
    let hits: Vec<Hit> = l.iter().map(|x| Hit { at: (x.at * FS) as i64, len: (x.len * FS) as i64, note: x.m as i32, vel: x.v as f32 }).collect();
    let mut out: Vec<f32> = synth::play(sound, &hits, end(l)).chunks(2).map(|s| (s[0] + s[1]) * 0.5).collect();
    loud(&mut out, 0.4);
    out
}
fn keys(name: &str, l: &[Note]) -> Vec<f32> { play(&Sound::Keys(synth::patch(name)), l) }
/// The strongest tone of "Round Bass" is one octave under its key: that is the note that a person hears.
fn heard(name: &str, l: Vec<Note>) -> Vec<Note> { if name == "Round Bass" { l.iter().map(|x| n(x.at, x.len, x.m - 12.0, x.v)).collect() } else { l } }
/// `db` = how far the noise is under the sound (both as RMS). Pink: like the noise of a room.
fn noisy(mut x: Vec<f32>, db: f32) -> Vec<f32> {
    let (mut r, mut lp) = (Rng(4711), [0.0f32; 3]);
    let noise: Vec<f32> = x.iter().map(|_| { let w = r.noise(); lp[0] = 0.997 * lp[0] + 0.029 * w; lp[1] = 0.963 * lp[1] + 0.075 * w; lp[2] = 0.57 * lp[2] + 0.3 * w; lp[0] + lp[1] + lp[2] + 0.2 * w }).collect();
    let rms = |x: &[f32]| (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt();
    let g = rms(&x) / rms(&noise) * 10f32.powf(-db / 20.0);
    for (s, n) in x.iter_mut().zip(&noise) { *s += n * g }
    x
}
/// A room: first echoes and a tail that falls by 60 dB in `seconds`.
fn room(x: &[f32], seconds: f32, wet: f32) -> Vec<f32> {
    let mut out = x.to_vec();
    for (k, ms) in [29.7f32, 37.1, 41.1, 43.7, 53.3, 61.9].iter().enumerate() {
        let d = (ms * 48.0) as usize; let g = 0.001f32.powf(ms / 1000.0 / seconds);
        let (mut line, mut lp) = (vec![0.0f32; d], 0.0f32);
        for i in 0..x.len() { let y = line[i % d]; lp += (y - lp) * 0.5; line[i % d] = x[i] + lp * g; out[i] += y * wet * if k % 2 == 0 { 0.4 } else { -0.4 } }
    }
    out
}
/// A rough voice, a growl: it gets softer and louder 30 to 60 times in a second.
fn rough(x: Vec<f32>) -> Vec<f32> { x.iter().enumerate().map(|(i, s)| { let t = i as f64 / FS; s * (0.55 + 0.45 * (37.0 * t * TAU + 3.0 * (9.0 * t).sin()).sin()) as f32 }).collect() }
fn quiet(x: Vec<f32>, top: f32) -> Vec<f32> { let mut x = x; loud(&mut x, top); x }

struct Desk { engine: Engine, dir: PathBuf }
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }
impl Desk {
    fn new(name: &str) -> Self { let dir = std::env::temp_dir().join(format!("studio-notes-{}-{name}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir } }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    fn file(&self, x: &[f32]) -> String {
        let path = self.dir.join("in.f32");
        std::fs::write(&path, x.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        self.say(json!({"cmd": "clip.import", "path": path, "rate": FS, "channels": 1, "name": "take"}))["clip"].as_str().unwrap().into()
    }
    /// What Audio-to-MIDI makes of a track with these regions: drums or a voice, and the notes.
    fn midi(&self, audio: Value) -> (bool, Vec<Note>) {
        self.say(json!({"cmd": "session.set", "song": {"tracks": [{"id": "t", "vol": 0.7, "pan": 0.5, "sound": null, "audio": audio}], "beat": 0.5, "beats": 4, "master": 0.7, "end": 30.0}}));
        let r = self.say(json!({"cmd": "clip.midi", "track": "t"}));
        (r["kind"] == "drums", serde_json::from_value::<Vec<[f64; 4]>>(r["notes"].clone()).unwrap().iter().map(|x| n(x[0], x[1], x[2], x[3])).collect())
    }
    /// Retune hears the same sound: it gets the pitch with its cents.
    fn sung(&self, audio: Value) -> Vec<Note> { serde_json::from_value::<Vec<[f64; 4]>>(self.say(json!({"cmd": "clip.notes", "track": "t", "audio": audio}))).unwrap().iter().map(|x| n(x[0], x[1], x[2], x[3])).collect() }
    fn real(&self, name: &str) -> Option<Sound> {
        let id = REAL.iter().find(|r| r.0 == name)?.1;
        let path = std::env::var("SOUNDS").map_or_else(|_| Path::new(env!("CARGO_MANIFEST_DIR")).join("../sounds"), PathBuf::from).join(format!("{id}.pack"));
        let size = std::fs::metadata(&path).ok()?.len();
        let i = Arc::new(Inst::new(name)?);
        i.load(Some(&Source { path, at: 0, size }), &self.dir, &Default::default(), false, || ());
        i.wait().ok()?;
        Some(Sound::Real { inst: i, patch: synth::real(&synth::REAL_DIALS), machine: false })
    }
}

/// The comparison. Times in ms: the value in the middle with its sign, and the limit that holds 90 % of the sizes.
#[derive(Default, Debug)]
struct Score { name: String, all: usize, found: usize, missed: usize, false_: usize, octave: usize, start: [f64; 2], end: [f64; 2], force: f64, kind: bool, short: usize }
fn middle(v: &mut [f64]) -> [f64; 2] {
    if v.is_empty() { return [f64::NAN; 2] }
    v.sort_by(f64::total_cmp); let mid = v[v.len() / 2];
    for x in v.iter_mut() { *x = x.abs() } v.sort_by(f64::total_cmp);
    [mid, v[((v.len() as f64 * 0.9).ceil() as usize).clamp(1, v.len()) - 1]]
}
/// Each known note takes the nearest found note of its pitch that starts at most 80 ms away. Octave faults: a found note of 1 or 2 octaves (or an octave and a fifth) beside a known one that sounds then.
fn score(name: &str, want: &[Note], got: &[Note], kind: bool) -> Score {
    let (mut left, mut s) = (got.to_vec(), Score { name: name.into(), all: want.len(), kind, short: got.iter().filter(|g| g.len < 0.08).count(), ..Default::default() });
    let (mut a, mut z, mut force) = (vec![], vec![], vec![]);
    for w in want {
        let best = left.iter().enumerate().filter(|(_, g)| (g.m - w.m).abs() < 0.51 && (g.at - w.at).abs() <= 0.08).min_by(|x, y| (x.1.at - w.at).abs().total_cmp(&(y.1.at - w.at).abs())).map(|x| x.0);
        let Some(k) = best else { s.missed += 1; continue };
        let g = left.remove(k);
        s.found += 1; a.push((g.at - w.at) * 1000.0); z.push((g.at + g.len - w.at - w.len) * 1000.0); force.push((w.v, g.v));
    }
    s.false_ = left.len();
    s.octave = left.iter().filter(|g| want.iter().any(|w| g.at + g.len * 0.5 > w.at - 0.03 && g.at + g.len * 0.5 < w.at + w.len + 0.03 && [12.0, 19.0, 24.0, 28.0, 31.0].iter().any(|o| ((g.m - w.m).abs() - o).abs() < 0.6))).count();
    (s.start, s.end) = (middle(&mut a), middle(&mut z));
    // How well the force follows the known one: -1..1.
    let k = force.len().max(1) as f64;
    let (mx, my) = force.iter().fold((0.0, 0.0), |m, f| (m.0 + f.0 / k, m.1 + f.1 / k));
    let (xy, xx, yy) = force.iter().fold((0.0, 1e-12, 1e-12), |m, f| (m.0 + (f.0 - mx) * (f.1 - my), m.1 + (f.0 - mx).powi(2), m.2 + (f.1 - my).powi(2)));
    s.force = xy / (xx * yy).sqrt();
    s
}
fn print(list: &[Score]) {
    println!("{:<38}{:>5}{:>7}{:>7}{:>7}{:>7}{:>7}{:>15}{:>15}{:>7}  kind", "", "notes", "found", "missed", "false", "octave", "<80ms", "start (mid,90)", "end (mid,90)", "force");
    let line = |s: &Score| println!("{:<38}{:>5}{:>7}{:>7}{:>7}{:>7}{:>7}{:>8.0}{:>7.0}{:>8.0}{:>7.0}{:>7.2}  {}", s.name, s.all, s.found, s.missed, s.false_, s.octave, s.short, s.start[0], s.start[1], s.end[0], s.end[1], s.force, if s.kind { "ok" } else { "WRONG" });
    for s in list { line(s) }
    let sum = |f: fn(&Score) -> usize| list.iter().map(f).sum::<usize>();
    println!("{:<38}{:>5}{:>7}{:>7}{:>7}{:>7}{:>7}", "together", sum(|s| s.all), sum(|s| s.found), sum(|s| s.missed), sum(|s| s.false_), sum(|s| s.octave), sum(|s| s.short));
}

/// All sounds with one note at a time.
fn lines(d: &Desk) -> Vec<(String, Vec<Note>, Vec<f32>)> {
    let mut out: Vec<(String, Vec<Note>, Vec<f32>)> = vec![];
    let (song, quick) = ([0.25, 0.25, 0.5, 0.5, 0.75], [0.125; 1]);
    let mut voice = |name: &str, seed: u32, lo: i32, hi: i32, s: Singer, then: &dyn Fn(Vec<f32>) -> Vec<f32>| { let mut l = tune(seed, lo, hi, 36, &song, 1.0); let x = sing(&mut l, s, seed); out.push((name.into(), l, then(x))) };
    let same = |x: Vec<f32>| x;
    voice("voice, low", 3, 45, 62, SINGER, &same);
    voice("voice, high", 5, 57, 77, SINGER, &same);
    voice("voice, much vibrato", 7, 50, 69, Singer { sway: 0.7, ..SINGER }, &same);
    voice("voice, long slides", 9, 48, 67, Singer { soft: 0.9, slide: 0.14, below: 1.5, ..SINGER }, &same);
    voice("voice, humming", 11, 45, 64, Singer { bright: 0.1, soft: 0.8, sway: 0.15, ..SINGER }, &same);
    voice("voice, two vowels in a note", 29, 45, 64, Singer { turn: 7.0, ..SINGER }, &same);
    voice("voice, soft (-34 dB at the top)", 13, 48, 67, Singer { air: 0.001, ..SINGER }, &|x| quiet(x, 0.02));
    voice("voice, noise 20 dB below", 15, 48, 67, SINGER, &|x| noisy(x, 20.0));
    voice("voice, noise 10 dB below", 15, 48, 67, SINGER, &|x| noisy(x, 10.0));
    voice("voice, room", 17, 50, 69, SINGER, &|x| room(&x, 0.5, 0.35));
    voice("voice, room and noise", 19, 50, 69, SINGER, &|x| noisy(room(&x, 0.5, 0.35), 20.0));
    voice("voice, rough", 35, 45, 64, Singer { air: 0.01, ..SINGER }, &rough);
    // "Da da da": equal notes of 1/16 at 120.
    let equal = |m: [f64; 4], hold: f64| (0..32).map(|k| n(0.5 + k as f64 * 0.125, 0.125 * hold, m[k / 8], [1.0, 0.6, 0.8, 0.6][k % 4])).collect::<Vec<_>>();
    { let mut l = equal([57.0, 60.0, 64.0, 62.0], 1.0); let x = sing(&mut l, Singer { soft: 0.0, below: 0.2, ..SINGER }, 21); out.push(("voice, equal 1/16".into(), l, x)); }
    { let l = tune(23, 79, 98, 36, &song, 0.85); let x = whistle(&l); out.push(("whistling".into(), l, x)); }
    { let l = tune(25, 28, 43, 36, &song, 0.9); let x = pluck(&l, 3.0); out.push(("string, low bass E1 to G2".into(), l, x)); }
    { let l = tune(27, 40, 64, 36, &song, 0.95); let x = pluck(&l, 2.0); out.push(("string, guitar".into(), l, x)); }
    { let l = equal([40.0, 45.0, 52.0, 57.0], 0.95); let x = pluck(&l, 2.0); out.push(("string, equal 1/16".into(), l, x)); }
    for (name, lo, hi) in [("Studio Grand", 48, 84), ("Electric Keys", 45, 76), ("Round Bass", 40, 60), ("Glass 808", 28, 48), ("Neon Saw", 52, 81), ("Soft Square", 48, 76), ("Solo Violin", 55, 84), ("Sax Lead", 49, 75)] {
        let l = tune(31 + lo as u32, lo, hi, 36, &song, 0.9); let x = keys(name, &l); out.push((format!("made: {name}"), heard(name, l), x));
    }
    for (name, m) in [("Studio Grand", [60.0, 64.0, 67.0, 72.0]), ("Round Bass", [48.0, 53.0, 55.0, 43.0]), ("Soft Square", [60.0, 64.0, 67.0, 72.0])] { let l = equal(m, 0.9); let x = keys(name, &l); out.push((format!("made: {name}, equal 1/16"), heard(name, l), x)) }
    { let l = tune(61, 55, 79, 64, &quick, 0.95); let x = keys("Studio Grand", &l); out.push(("made: Studio Grand, quick 1/16".into(), l, x)); }
    for (name, lo, hi) in [("Real Grand Piano", 40, 84), ("Real Electric Piano", 45, 76), ("Real Electric Bass", 28, 43), ("Real Nylon Guitar", 40, 72), ("Real Steel Guitar", 40, 72), ("Real Electric Guitar", 40, 72), ("Real Solo Violin", 55, 84), ("Real Flute", 60, 88), ("Real Saxophone", 49, 75), ("Real Trumpet", 55, 79), ("Real Cellos", 36, 60)] {
        let Some(s) = d.real(name) else { continue };
        let l = tune(41 + lo as u32, lo, hi, 36, &song, 0.95); let x = play(&s, &l); out.push((name.into(), l, x));
        if ["Real Grand Piano", "Real Electric Bass", "Real Steel Guitar"].contains(&name) { let o = if name.contains("Bass") { -24.0 } else { 0.0 }; let l = equal([60.0 + o, 64.0 + o, 55.0 + o, 57.0 + o], 0.9); let x = play(&s, &l); out.push((format!("{name}, equal 1/16"), l, x)) }
    }
    out
}
/// Beats: kick 0, snare 2, hat 6.
fn beats(d: &Desk) -> Vec<(String, Vec<Note>, Vec<f32>)> {
    let l: Vec<Note> = (0..64).flat_map(|k| { let (at, s) = (0.25 + k as f64 * 0.125, k % 16); [(0.0, [0, 6, 10].contains(&s), 1.0), (2.0, [4, 12].contains(&s), 0.95), (6.0, s % 2 == 0, 0.6)].into_iter().filter(|x| x.1).map(move |(m, _, v)| n(at, 0.1, m, v)) }).collect();
    let mut out = vec![];
    for kit in ["808", "909", "Boom Bap", "Trap"] { let x = play(&Sound::Drums((0..12).map(|i| Arc::new(synth::drum(kit, i))).collect()), &l); out.push((format!("beat, {kit}"), l.clone(), x)) }
    if let Some(Sound::Real { inst, patch, .. }) = d.real("Real Drum Kit") { let x = play(&Sound::Real { inst, patch, machine: true }, &l); out.push(("beat, Real Drum Kit".into(), l.clone(), x)) }
    // A kick on each beat, a hat between them.
    let house: Vec<Note> = (0..32).map(|k| n(0.25 + k as f64 * 0.25, 0.1, if k % 2 == 1 { 6.0 } else { 0.0 }, 0.9)).collect();
    for (what, kit, l) in [("house", "909", house.clone()), ("kicks", "808", house.iter().filter(|x| x.m == 0.0).copied().collect::<Vec<_>>()), ("kicks", "909", house.iter().filter(|x| x.m == 0.0).copied().collect())] { let x = play(&Sound::Drums((0..12).map(|i| Arc::new(synth::drum(kit, i))).collect()), &l); out.push((format!("{what}, {kit}"), l, x)) }
    // Without hats, and with a long time between the hits.
    for kit in ["808", "909", "Boom Bap", "Trap"] { let l: Vec<Note> = (0..8).map(|k| n(0.25 + k as f64 * 0.5, 0.1, (k % 2 * 2) as f64, 0.9)).collect(); let x = play(&Sound::Drums((0..12).map(|i| Arc::new(synth::drum(kit, i))).collect()), &l); out.push((format!("without hats, {kit}"), l, x)) }
    let x = out[1].2.clone(); out.push(("beat, 909, soft".into(), l.clone(), quiet(x.clone(), 0.015))); out.push(("beat, 909 in a room with noise".into(), l, noisy(room(&x, 0.4, 0.3), 25.0)));
    out
}
fn whole(clip: &str, x: &[f32]) -> Value { json!([{"clip": clip, "at": 0.0, "dur": x.len() as f64 / FS, "from": 0.0}]) }
fn show(name: &str, want: &[Note], got: &[Note]) {
    if std::env::var("SHOW").is_ok_and(|s| name.contains(&s)) {
        println!("--- {name}");
        let mut all: Vec<(f64, String)> = want.iter().map(|w| (w.at, format!("{:>7.3} {:>6.3} {:>5.1} {:.2}", w.at, w.len, w.m, w.v))).chain(got.iter().map(|g| (g.at + 1e-4, format!("{:>32}| {:>7.3} {:>6.3} {:>5.1} {:.2}", "", g.at, g.len, g.m, g.v)))).collect();
        all.sort_by(|a, b| a.0.total_cmp(&b.0));
        for a in all { println!("{}", a.1) }
    }
}

#[test]
fn one_note_at_a_time() {
    let d = Desk::new("lines");
    let (mut all, mut cents) = (vec![], vec![]);
    for (name, want, x) in lines(&d) {
        if std::env::var("ONLY").is_ok_and(|o| !name.contains(&o)) { continue }
        let clip = d.file(&x);
        let (drums, got) = d.midi(whole(&clip, &x));
        show(&name, &want, &got);
        all.push(score(&name, &want, &if drums { vec![] } else { got }, !drums));
        cents.push(score(&name, &want, &d.sung(whole(&clip, &x)), true));
    }
    print(&all);
    println!("Retune:"); print(&cents);
    if std::env::var("ONLY").is_ok() { return }
    for l in all.iter().chain(&cents) {
        // The same key again, softer and without a gap, is the hardest: half of them must be there.
        let least = if l.name.contains("equal 1/16") { 50 } else { 80 };
        assert!(l.kind && l.found * 100 >= l.all * least && l.false_ <= 8 && l.start[0].abs() <= 35.0 && l.start[1] <= 60.0, "{l:?}");
    }
    for all in [&all, &cents] {
        let sum = |f: fn(&Score) -> usize| all.iter().map(f).sum::<usize>();
        assert!(sum(|s| s.found) * 100 >= sum(|s| s.all) * 92 && sum(|s| s.false_) <= 45 && sum(|s| s.octave) <= 8);
    }
}
#[test]
fn beats_and_chords() {
    let d = Desk::new("beats");
    let mut all = vec![];
    for (name, want, x) in beats(&d) {
        let (drums, got) = d.midi(whole(&d.file(&x), &x));
        show(&name, &want, &got);
        all.push(score(&name, &want, &if drums { got } else { vec![] }, drums));
    }
    print(&all);
    for l in &all { assert!(l.kind && l.found * 10 >= l.all * 7 && l.false_ <= 5 && l.start[1] <= 10.0, "{l:?}") }
    // One note at a time is all that it finds: for a chord a calm line of one tone, not many short ones. 12 chords of half a second and of one second.
    println!("{:<38}{:>7}{:>8}{:>10}{:>9}{:>9}{:>8}", "chords", "known", "found", "of chord", "others", "<120ms", "voiced");
    for (kind, steps) in [("2 notes", vec![0, 7]), ("2 notes, third", vec![0, 4]), ("3 notes", vec![0, 4, 7]), ("4 notes", vec![0, 4, 7, 12]), ("4 notes, seventh", vec![0, 3, 7, 10])] {
        for name in ["Studio Grand", "Real Grand Piano", "Real Steel Guitar", "Warm Section", "Neon Saw"] {
            let title = format!("{name}, {kind}");
            if std::env::var("ONLY").is_ok_and(|o| !title.contains(&o)) { continue }
            let Some(sound) = (if name.starts_with("Real") { d.real(name) } else { Some(Sound::Keys(synth::patch(name))) }) else { continue };
            let want: Vec<Note> = (0..12).flat_map(|k| { let (at, len) = (0.5 + (k / 2) as f64 * 1.5 + if k % 2 == 1 { 0.5 } else { 0.0 }, if k % 2 == 1 { 1.0 } else { 0.5 }); let root = [48, 53, 55, 45, 50, 52][k / 2] + if k % 2 == 1 { 5 } else { 0 }; steps.iter().map(move |s| n(at, len * 0.95, (root + s) as f64, 0.8)).collect::<Vec<_>>() }).collect();
            let x = play(&sound, &want);
            let (drums, got) = d.midi(whole(&d.file(&x), &x));
            show(&title, &want, &got);
            let of = got.iter().filter(|g| want.iter().any(|w| w.m == g.m && g.at + g.len > w.at && g.at < w.at + w.len + 0.1)).count();
            println!("{title:<38}{:>7}{:>8}{of:>10}{:>9}{:>9}{:>7.0}%{}", want.len(), got.len(), got.len() - of, got.iter().filter(|g| g.len < 0.12).count(), got.iter().map(|g| g.len).sum::<f64>() / 8.55 * 100.0, if drums { "  DRUMS" } else { "" });
            assert!(!drums && got.len() <= 40 && got.iter().filter(|g| g.len < 0.12).count() <= 5, "{title}");
        }
    }
}
/// A region that starts late, faster and slower, higher and lower, backwards, cut and in a loop: each note is where it sounds.
#[test]
fn a_changed_region() {
    let d = Desk::new("region");
    let l = tune(71, 52, 76, 16, &[0.25, 0.5], 0.9);
    let x = keys("Soft Square", &l); let clip = d.file(&x);
    let (long, half) = (x.len() as f64 / FS, l[8].at - 0.02);
    let mut all = vec![];
    for (name, audio, at) in [
        ("at 3.3 s", json!({"at": 3.3, "dur": long, "from": 0.0}), Box::new(|w: &Note| n(w.at + 3.3, w.len, w.m, w.v)) as Box<dyn Fn(&Note) -> Note>),
        ("speed 1.25", json!({"at": 0.0, "dur": long / 1.25, "from": 0.0, "speed": 1.25}), Box::new(|w| n(w.at / 1.25, w.len / 1.25, w.m, w.v))),
        ("speed 0.7", json!({"at": 1.0, "dur": long / 0.7, "from": 0.0, "speed": 0.7}), Box::new(|w| n(1.0 + w.at / 0.7, w.len / 0.7, w.m, w.v))),
        ("+5", json!({"at": 0.0, "dur": long, "from": 0.0, "semis": 5}), Box::new(|w| n(w.at, w.len, w.m + 5.0, w.v))),
        ("-7", json!({"at": 0.0, "dur": long, "from": 0.0, "semis": -7}), Box::new(|w| n(w.at, w.len, w.m - 7.0, w.v))),
        ("backwards", json!({"at": 2.0, "dur": long, "from": 0.0, "back": true}), Box::new(move |w| n(2.0 + long - w.at - w.len, w.len, w.m, w.v))),
        ("cut, from 0.45 s", json!({"at": 1.0, "dur": long - 0.45, "from": 0.45}), Box::new(|w| n(w.at + 0.55, w.len, w.m, w.v))),
        // Two times the first four bars: a loop comes as two parts.
        ("loop", json!({"at": 0.5, "dur": half, "from": 0.0}), Box::new(|w| n(w.at + 0.5, w.len, w.m, w.v))),
    ] {
        let mut a = audio; a["clip"] = json!(clip);
        let (mut want, mut audio): (Vec<Note>, Vec<Value>) = (l.iter().map(|w| at(w)).collect(), vec![a.clone()]);
        if name == "loop" { a["at"] = json!(0.5 + half); audio.push(a); want.retain(|w| w.at < 0.5 + half); want.extend(want.clone().iter().map(|w| n(w.at + half, w.len, w.m, w.v))) }
        let (drums, got) = d.midi(json!(audio));
        show(name, &want, &got);
        all.push(score(name, &want, &got, !drums));
    }
    print(&all);
    for l in &all { assert!(l.kind && l.found >= 13 && l.false_ <= 3 && l.start[0].abs() <= if l.name == "backwards" { 60.0 } else { 20.0 }, "{l:?}") }
}
/// Takes with nothing to hear, very short, too loud and broken ones: no stop, and no notes that nobody sang.
#[test]
fn strange_takes() {
    let d = Desk::new("strange");
    let noise = |n: usize, top: f32| noisy(vec![1e-9; n], 0.0).iter().map(|s| s * top).collect::<Vec<f32>>();
    let tone = |n: usize, top: f32| (0..n).map(|i| (TAU * 220.0 * i as f64 / FS).sin() as f32 * top).collect::<Vec<f32>>();
    let mut l = tune(5, 50, 62, 6, &[0.5], 0.9);
    let voice = sing(&mut l, SINGER, 5);
    for (name, x, most) in [
        ("silence", vec![0.0; 96_000], 0), ("10 ms", tone(480, 0.5), 0), ("80 ms", tone(3_840, 0.5), 1), ("a quiet hum", tone(96_000, 2e-4), 0),
        ("quiet noise", noise(96_000, 1e-3), 0), ("noise", noise(96_000, 0.3), 2), ("always the same value", vec![0.7; 96_000], 0), ("no numbers", vec![f32::NAN; 48_000], 0), ("no end", vec![f32::INFINITY; 48_000], 0),
        ("one bad number", voice.iter().enumerate().map(|(i, s)| if i == 30_000 { f32::NAN } else { *s }).collect(), 8), ("too loud", voice.iter().map(|s| (s * 8.0).clamp(-1.0, 1.0)).collect(), 8),
    ] {
        let notes = studio_core::clip::notes(&x);
        let (drums, got) = d.midi(whole(&d.file(&x), &x));
        println!("{name:<24}{:>4}{:>4}{}", notes.len(), got.len(), if drums { "  DRUMS" } else { "" });
        for g in got.iter().chain(&notes.iter().map(|x| n(x.0, x.1, x.2 as f64, x.3 as f64)).collect::<Vec<_>>()) { assert!(g.at >= 0.0 && g.len > 0.0 && g.at + g.len <= x.len() as f64 / FS + 0.02 && (0.0..=1.0).contains(&g.v) && (0.0..=127.0).contains(&g.m), "{name}: {g:?}") }
        assert!(got.len() <= most && notes.len() <= most, "{name}: {} and {}", got.len(), notes.len());
    }
    for x in [&[][..], &[0.5][..], &[f32::NAN, 1.0][..]] { assert!(studio_core::clip::notes(x).is_empty()) }
}
/// 3 minutes of a voice: the time of each part, on one thread. `-- --ignored speed`
#[test]
#[ignore]
fn speed() {
    let d = Desk::new("speed");
    let mut l = tune(3, 45, 62, 400, &[0.25, 0.25, 0.5, 0.5, 0.75], 1.0); let x = sing(&mut l, SINGER, 3); let x = &x[..180 * 48_000];
    let clip = d.file(x);
    for _ in 0..3 {
        let t = std::time::Instant::now(); let a = studio_core::clip::notes(x).len(); let a = (a, t.elapsed().as_secs_f64());
        let t = std::time::Instant::now(); let c = d.midi(whole(&clip, x)).1.len();
        println!("notes {} in {:.2} s, all {c} in {:.2} s", a.0, a.1, t.elapsed().as_secs_f64());
    }
}
/// A voice behind a small microphone that takes no low tones: each note keeps its octave, also where the vowel makes one partial much louder than the first one.
#[test]
fn a_voice_without_low_tones() {
    let d = Desk::new("small");
    let (mut all, song) = (vec![], [0.25, 0.5, 0.5]);
    for (name, seed, lo, hi) in [("man", 3, 41, 58), ("woman", 5, 55, 74), ("child", 9, 62, 80)] {
        let mut l = tune(seed, lo, hi, 36, &song, 1.0);
        let mut x = sing(&mut l, Singer { soft: 0.2, ..SINGER }, seed);
        for _ in 0..4 { let (mut before, mut y) = (0.0, 0.0); for s in &mut x { y = 0.95 * (y + *s - before); before = *s; *s = y } }
        loud(&mut x, 0.4);
        let (drums, got) = d.midi(whole(&d.file(&x), &x));
        show(name, &l, &got);
        all.push(score(name, &l, &got, !drums));
    }
    print(&all);
    for l in &all { assert!(l.kind && l.found * 10 >= l.all * 9 && l.octave <= 1, "{l:?}") }
}
/// "My my my": the "m" is a soft and dark tone of 90 ms with the key of its word. It is no note of its own.
#[test]
fn a_word_with_an_m() {
    let d = Desk::new("m");
    let l: Vec<Note> = [57.0, 59.0, 59.0, 62.0, 60.0, 60.0, 57.0, 55.0].iter().enumerate().map(|(k, m)| n(0.3 + k as f64 * 0.5, 0.47, *m, 0.9)).collect();
    let mut x: Vec<f32> = (0..end(&l)).map(|i| {
        let t = i as f64 / FS;
        let Some(x) = l.iter().rev().find(|x| t >= x.at) else { return 0.0 };
        let (since, left) = (t - x.at, x.at + x.len - t);
        // The way from the "m" to the vowel takes 15 ms.
        let open = ((since - 0.09) / 0.015).clamp(0.0, 1.0);
        let tone: f64 = (1..=14).map(|h| { let f = h as f64 * hz(x.m); let g = (-((f - 650.0) / 350.0).powi(2)).exp() + 0.25 * (-((f - 1_300.0) / 500.0).powi(2)).exp(); let m = if h == 1 { 0.3 } else { 0.1 / (h * h) as f64 }; (f * since * TAU).sin() * (m * (1.0 - open) + (g + 0.15) * open) }).sum();
        (tone * (since * 60.0).min(left * 40.0).clamp(0.0, 1.0)) as f32
    }).collect();
    loud(&mut x, 0.4);
    let (drums, got) = d.midi(whole(&d.file(&x), &x));
    show("m", &l, &got);
    assert!(!drums && got.iter().map(|g| g.m).eq(l.iter().map(|x| x.m)), "{got:?}");
}
/// The soft hum of the mains is no note in the pauses of a voice.
#[test]
fn a_voice_over_mains_hum() {
    let d = Desk::new("hum");
    for mains in [50.0, 60.0] {
        let mut l: Vec<Note> = (0..8).map(|k| n(0.6 + k as f64 * 1.2, 0.6, [57.0, 60.0, 62.0, 55.0][k % 4], 0.9)).collect();
        let mut x = sing(&mut l, SINGER, 5);
        for (i, s) in x.iter_mut().enumerate() { let t = i as f64 / FS * TAU * mains; *s += (t.sin() * 0.012 + (t * 3.0).sin() * 0.006) as f32 }
        let (drums, got) = d.midi(whole(&d.file(&x), &x));
        show("mains", &l, &got);
        assert!(!drums && got.iter().map(|g| g.m).eq(l.iter().map(|x| x.m)), "{mains} Hz: {got:?}");
    }
}
/// The stroke of a kick has a click of 1 ms. It is no hat, with other hats in the beat or without them, and also when the sound is cut off in its tail.
#[test]
fn a_kick_with_a_click() {
    let d = Desk::new("click");
    for hats in [false, true] {
        let l: Vec<Note> = (0..32).filter(|k| k % 4 == 0 || hats && k % 4 == 2).map(|k| n(0.3 + k as f64 * 0.125, 0.1, if k % 4 == 0 { 0.0 } else { 6.0 }, 1.0)).collect();
        let (mut r, mut x) = (Rng(99), vec![0.0f32; (4.4 * FS) as usize]);
        for h in &l {
            let (mut phase, mut lp) = (0.0, 0.0f32);
            for (i, o) in x.iter_mut().skip((h.at * FS) as usize).take(60_000).enumerate() {
                let t = i as f64 / FS; let w = r.noise();
                if h.m == 0.0 { phase += (50.0 + 180.0 * (-t * 55.0).exp()) / FS; *o += ((phase * TAU).sin() * (-t * 5.0).exp()) as f32 + w * 0.3 * (-t * 900.0).exp() as f32 }
                else { lp += (w - lp) * 0.6; *o += (w - lp) * 0.3 * (-t * 80.0).exp() as f32 }
            }
        }
        loud(&mut x, 0.6);
        let (drums, got) = d.midi(whole(&d.file(&x), &x));
        show("click", &l, &got);
        assert!(drums && got.iter().map(|g| g.m.min(6.0)).eq(l.iter().map(|x| x.m)), "hats {hats}: {got:?}");
    }
}
/// A take with only the hiss of a microphone has no notes: not a beat of chance hits.
#[test]
fn only_hiss() {
    let d = Desk::new("hiss");
    for top in [6e-4f32, 3e-3, 1e-2, 0.06] {
        let mut r = Rng(7);
        let x: Vec<f32> = (0..480_000).map(|_| (0..6).map(|_| r.noise()).sum::<f32>() * 0.7 * top).collect();
        let got = d.midi(whole(&d.file(&x), &x));
        assert!(!got.0 && got.1.is_empty(), "{top}: {got:?}");
    }
}
/// A short region far behind in the song gives the same notes as at the start: the silence before it says nothing about the take.
#[test]
fn a_short_region_late_in_the_song() {
    let d = Desk::new("late");
    let l = tune(15, 55, 84, 12, &[0.25, 0.5, 0.5], 0.95);
    let hiss: Vec<f32> = { let mut r = Rng(7); (0..240_000).map(|_| (0..6).map(|_| r.noise()).sum::<f32>() * 2e-3).collect() };
    for (name, x) in [("violin", keys("Solo Violin", &l)), ("saw", keys("Neon Saw", &l)), ("violin in noise", noisy(keys("Solo Violin", &l), 15.0)), ("beat", beats(&d)[1].2.clone()), ("hiss", hiss)] {
        let clip = d.file(&x);
        let at = |at: f64| { let (drums, got) = d.midi(json!([{"clip": clip, "at": at, "dur": x.len() as f64 / FS, "from": 0.0}])); (drums, got.iter().map(|g| (g.m as i32, ((g.at - at) * 20.0).round() as i32)).collect::<Vec<_>>()) };
        let (first, late) = (at(0.0), at(150.0));
        assert!(first.0 == late.0 && first.1.len() == late.1.len() && first.1.iter().filter(|n| !late.1.contains(n)).count() <= 1, "{name}:\n{first:?}\n{late:?}");
    }
}
