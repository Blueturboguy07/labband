//! Real instruments (sampler.rs): recordings from a pack file, at every key, held in a loop, and never in the way of the audio thread.
use serde_json::{json, Value};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::f64::consts::TAU;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::*};
use std::sync::Arc;
use std::time::{Duration, Instant};
use studio_core::sampler::{between, leaving, Inst, Source, REAL};
use studio_core::synth::{patch, play, real, Hit, Sound, Voices, REAL_DIALS};
use studio_core::{encode, wav, Engine};

struct Watch;
thread_local! { static IN_CALLBACK: Cell<bool> = const { Cell::new(false) }; }
static BAD_ALLOCS: AtomicUsize = AtomicUsize::new(0);
fn note() { if IN_CALLBACK.try_with(Cell::get).unwrap_or(false) { BAD_ALLOCS.fetch_add(1, Relaxed); } }
unsafe impl GlobalAlloc for Watch {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { note(); System.alloc(l) }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { note(); System.dealloc(p, l) }
}
#[global_allocator]
static A: Watch = Watch;

/// One recording for a test: keys, root, forces, its left side, its right side as a part of the left one, loop, release (ms), gain (dB).
struct Rec { keys: [i32; 2], root: f64, vels: [i32; 2], x: Vec<f32>, right: f32, round: Option<(usize, usize)>, release: f32, gain: f32 }
/// A folder that goes away with the test.
struct Folder(PathBuf);
impl std::ops::Deref for Folder { type Target = PathBuf; fn deref(&self) -> &PathBuf { &self.0 } }
impl Drop for Folder { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }
fn folder(name: &str) -> Folder { let d = std::env::temp_dir().join(format!("studio-real-{}-{name}", std::process::id())); let _ = std::fs::remove_dir_all(&d); std::fs::create_dir_all(&d).unwrap(); Folder(d) }
/// A pack as scripts/sounds makes it.
fn pack(dir: &Path, id: &str, credit: &str, list: &[Rec]) -> Source {
    let (mut head, mut sounds) = (format!("id {id}\ncredit {credit}\n"), vec![]);
    for r in list {
        let mut o = encode::Out::create(dir, "rec", "ogg", &encode::Tags { title: "", artist: "" }).unwrap();
        o.write(&r.x, &r.x.iter().map(|v| v * r.right).collect::<Vec<_>>()).unwrap();
        let ogg = std::fs::read(o.finish().unwrap()).unwrap();
        let (a, b) = r.round.map_or((-1, -1), |(a, b)| (a as i64, b as i64));
        head += &format!("zone {} {} {} {} {} 2 48000 {} {a} {b} {} {} {} {}\n", r.keys[0], r.keys[1], r.root, r.vels[0], r.vels[1], r.x.len(), r.release, r.gain, sounds.len(), ogg.len());
        sounds.extend(ogg);
    }
    let path = dir.join(format!("{id}.pack"));
    std::fs::write(&path, [b"LBPACK01".as_slice(), &(head.len() as u32).to_le_bytes(), head.as_bytes(), &sounds].concat()).unwrap();
    let size = std::fs::metadata(&path).unwrap().len();
    Source { path, at: 0, size }
}
fn hz(note: f64) -> f64 { 440.0 * ((note - 69.0) / 12.0).exp2() }
/// Held tones, one for each minor third. Their loop has a whole number of waves.
fn tones(low: i32, high: i32) -> Vec<Rec> {
    (low..=high).step_by(3).map(|k| {
        let waves = (hz(k as f64 + 1.0) * 0.1).round();
        let f = waves * 10.0;
        Rec { keys: [k, k + 2], root: 69.0 + 12.0 * (f / 440.0).log2(), vels: [1, 127], x: (0..36_000).map(|i| (i as f64 * f / 48_000.0 * TAU).sin() as f32 * 0.5).collect(), right: 1.0, round: Some((24_000, 28_800)), release: 300.0, gain: 0.0 }
    }).collect()
}
fn loaded(name: &str, from: &Source, cache: &Path) -> Arc<Inst> { let i = Arc::new(Inst::new(name).unwrap()); i.load(Some(from), cache, &Default::default(), false, || ()); i.wait().unwrap(); i }
fn sound(i: &Arc<Inst>, v: &[f32]) -> Sound { Sound::Real { inst: i.clone(), patch: real(v), machine: false } }
fn left(x: &[f32]) -> Vec<f32> { x.iter().step_by(2).copied().collect() }
fn top(x: &[f32]) -> f32 { x.iter().fold(0.0, |a, s| a.max(s.abs())) }
fn rms(x: &[f32]) -> f32 { (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt() }
/// How much a curve bends from one sample to the next. A jump bends a lot.
fn bend(x: &[f32]) -> f32 { x.windows(3).map(|w| (w[0] - 2.0 * w[1] + w[2]).abs()).fold(0.0, f32::max) }
/// Level and angle of one frequency.
fn tone(x: &[f32], hz: f64) -> (f64, f64) {
    let (n, mut a, mut b) = (x.len() as f64, 0.0, 0.0);
    for (i, s) in x.iter().enumerate() { let (w, (sn, cs)) = (0.5 - 0.5 * (i as f64 / n * TAU).cos(), (i as f64 * hz / 48_000.0 * TAU).sin_cos()); a += *s as f64 * w * cs; b -= *s as f64 * w * sn }
    (a.hypot(b) * 4.0 / n, b.atan2(a))
}
/// The part of the sound that is not this frequency, as a part of it.
fn dirt(x: &[f32], hz: f64) -> f64 {
    let (level, angle) = tone(x, hz);
    let rest: Vec<f32> = x.iter().enumerate().map(|(i, s)| s - (level * (i as f64 * hz / 48_000.0 * TAU + angle).cos()) as f32).collect();
    rms(&rest) as f64 / rms(x) as f64
}

#[test]
fn every_key_is_in_tune_and_the_loop_is_not_heard() {
    let dir = folder("tune");
    let i = loaded("Real Violins", &pack(&dir, "real-violins", "", &tones(21, 108)), &dir.join("cache"));
    let (mut off, mut worst, mut step) = (0.0f64, 0.0f64, 0.0f32);
    for n in 21..=108 {
        let x = left(&play(&sound(&i, &REAL_DIALS), &[Hit { at: 0, len: 400_000, note: n, vel: 0.8 }], 200_000));
        let f = hz(n as f64);
        let turn = |at: usize| tone(&x[at..at + 24_000], f).1 - at as f64 * f / 48_000.0 * TAU;
        let d = (turn(57_600) - turn(9_600)).sin().asin() / TAU;
        off = off.max((1200.0 * (1.0 + d / f).log2()).abs());
        // The OGG file has some noise beside the tone. From 30_000 on the note goes round in its loop, up to 35 times: a click there would be more of it.
        let y = 20.0 * (dirt(&x[34_000..198_000], f) / dirt(&x[2_000..18_000], f)).log10();
        worst = worst.max(y);
        // A low tone bends nearly nothing, so there the noise of the file counts: a step below 1 % of the tone (-40 dB) is noise, not a click.
        let more = (bend(&x[34_000..198_000]) - bend(&x[4_000..20_000])) / top(&x);
        step = step.max(more);
        assert!(y < 3.0 && more < 0.01, "{n}: {y:.1} dB more noise in the loop, a step of {:.2} %", more * 100.0);
    }
    println!("at most {off:.3} cents off, at most {worst:.1} dB more noise in the loop, the largest step there {:.2} % of the tone", step * 100.0);
    assert!(off < 3.0);
    // Far away from the recordings it still plays, and in tune.
    let x = left(&play(&sound(&i, &REAL_DIALS), &[Hit { at: 0, len: 90_000, note: 12, vel: 0.8 }], 96_000));
    assert!(rms(&x[20_000..80_000]) > 0.05 && dirt(&x[20_000..80_000], hz(12.0)) < 0.05);
}

/// A tone with a new pitch must not bring other tones with it. Without the OGG file, whose noise is louder than this.
#[test]
fn a_bright_recording_stays_clean_three_semitones_away() {
    let dir = folder("clean");
    loaded("Real Trumpet", &pack(&dir, "real-trumpet", "", &tones(60, 60)), &dir.join("cache"));
    for f in [1000.0, 5000.0, 9000.0, 12_000.0, 15_000.0] {
        let numbers: Vec<i16> = (-3..60_000).map(|i| ((i as f64 * f / 48_000.0 * TAU).sin() * 16_000.0) as i16).collect();
        for semis in [-3.0, -1.0, 1.0, 3.0f64] {
            let k = (semis / 12.0).exp2();
            let x: Vec<f32> = (0..48_000).map(|i| between(&numbers, 1, i as f64 * k)[0] / 32_768.0).collect();
            let (y, level) = (20.0 * dirt(&x, f * k).log10(), 20.0 * (tone(&x, f * k).0 / (16_000.0 / 32_768.0)).log10());
            println!("{f} Hz, {semis} semitones: {y:.1} dB beside the tone, level {level:.1} dB");
            assert!(y < if f < 10_000.0 { -58.0 } else { -36.0 } && level > if f < 10_000.0 { -1.0 } else { -6.0 }, "{f} Hz, {semis}: {y:.1} {level:.1}");
        }
    }
}

#[test]
fn a_note_starts_ends_and_goes_away() {
    let dir = folder("end");
    let i = loaded("Real Flute", &pack(&dir, "real-flute", "", &tones(48, 84)), &dir.join("cache"));
    let hit = |vel| [Hit { at: 0, len: 48_000, note: 60, vel }];
    let x = left(&play(&sound(&i, &REAL_DIALS), &hit(0.8), 96_000));
    // 300 ms for 60 dB, and then it is gone.
    let level = |at: usize| 20.0 * (rms(&x[at..at + 960]) / rms(&x[40_000..47_000])).log10();
    println!("after 100 ms {:.1} dB, after 200 ms {:.1} dB", level(52_800), level(57_600));
    assert!((level(52_800) + 22.0).abs() < 3.0 && (level(57_600) + 42.0).abs() < 4.0);
    assert!(top(&x[48_000 + 17_000..]) == 0.0);
    // No jump anywhere: the sound bends as much as the tone itself.
    assert!(bend(&x[4_000..]) - bend(&x[4_000..20_000]) < 0.01 * top(&x), "{}", (bend(&x[4_000..]) - bend(&x[4_000..20_000])) / top(&x));
    // Attack and Release.
    let slow = left(&play(&sound(&i, &[1.0, 0.7, 0.7]), &hit(0.8), 192_000));
    assert!(rms(&slow[2_000..4_000]) < 0.1 * rms(&slow[46_000..48_000]) && rms(&slow[60_000..62_000]) > 0.1 * rms(&slow[46_000..48_000]));
    assert!(top(&slow[150_000..]) == 0.0);
    // Tone: a low pass. A harder touch is louder.
    let dark = left(&play(&sound(&i, &[0.1, 0.0, 0.5]), &hit(0.8), 48_000));
    assert!(rms(&dark[9_600..]) < 0.5 * rms(&x[9_600..48_000]));
    let soft = left(&play(&sound(&i, &REAL_DIALS), &hit(0.2), 48_000));
    assert!((rms(&soft[9_600..]) / rms(&x[9_600..48_000]) - (0.25 + 0.75 * 0.04) / (0.25 + 0.75 * 0.64)).abs() < 0.02);
}

/// The force of a touch chooses the recording, and a stereo recording stays stereo.
#[test]
fn a_hard_touch_plays_the_hard_recording() {
    let dir = folder("force");
    let rec = |f: f64, vels| Rec { keys: [0, 127], root: 60.0, vels, x: (0..24_000).map(|i| (i as f64 * f / 48_000.0 * TAU).sin() as f32 * 0.5).collect(), right: 0.5, round: None, release: 200.0, gain: -6.0206 };
    let i = loaded("Real Grand Piano", &pack(&dir, "real-grand", "", &[rec(400.0, [1, 80]), rec(700.0, [81, 127])]), &dir.join("cache"));
    for (vel, f, other) in [(0.3, 400.0, 700.0), (0.62, 400.0, 700.0), (0.65, 700.0, 400.0), (1.0, 700.0, 400.0)] {
        let x = play(&sound(&i, &REAL_DIALS), &[Hit { at: 0, len: 48_000, note: 60, vel }], 48_000);
        let (l, r): (Vec<f32>, Vec<f32>) = x.chunks(2).map(|c| (c[0], c[1])).unzip();
        assert!(tone(&l[4_800..19_200], f).0 > 100.0 * tone(&l[4_800..19_200], other).0, "{vel}");
        assert!((rms(&r[4_800..19_200]) / rms(&l[4_800..19_200]) - 0.5).abs() < 0.01);
        assert!((tone(&l[4_800..19_200], f).0 / (0.25 * (0.25 + 0.75 * vel as f64 * vel as f64) * 0.7) - 1.0).abs() < 0.03);
        // Without a loop it is over at its end, 0.5 s.
        assert!(top(&l[24_100..]) == 0.0);
    }
}

/// A drum plays to its end, also after its note. A closed hat ends an open one. Stop ends all.
#[test]
fn a_real_kit_is_a_kit() {
    let dir = folder("kit");
    let rec = |key: i32, f: f64| Rec { keys: [key, key], root: key as f64, vels: [1, 127], x: (0..48_000).map(|i| (i as f64 * f / 48_000.0 * TAU).sin() as f32 * 0.5).collect(), right: 1.0, round: None, release: 0.0, gain: 0.0 };
    let i = loaded("Real Drum Kit", &pack(&dir, "real-drums", "", &[rec(36, 100.0), rec(38, 300.0), rec(42, 5000.0), rec(46, 7000.0)]), &dir.join("cache"));
    let kit = |machine| Sound::Real { inst: i.clone(), patch: real(&[]), machine };
    for (machine, kick, closed, open) in [(true, 0, 6, 8), (false, 36, 42, 46)] {
        let x = left(&play(&kit(machine), &[Hit { at: 0, len: 2_000, note: kick, vel: 0.8 }], 60_000));
        assert!(tone(&x[30_000..46_000], 100.0).0 > 0.1 && top(&x[48_100..]) == 0.0);
        let x = left(&play(&kit(machine), &[Hit { at: 0, len: 2_000, note: open, vel: 0.8 }, Hit { at: 12_000, len: 2_000, note: closed, vel: 0.8 }], 60_000));
        assert!(tone(&x[4_000..11_000], 7000.0).0 > 0.1 && tone(&x[20_000..40_000], 7000.0).0 < 0.0005 && tone(&x[20_000..40_000], 5000.0).0 > 0.1);
    }
    let (s, mut v) = (kit(false), Voices::new(true));
    v.on(&s, 36, 0.8, 0, 4_000, false);
    let run = |v: &mut Voices, n: usize| { let mut top = 0.0f32; for _ in 0..n { let (mut l, mut r) = ([0.0; 128], [0.0; 128]); v.run(&s, 0, &mut l, &mut r); top = l.iter().fold(0.0, |a, x| a.max(x.abs())) } top };
    assert!(run(&mut v, 100) > 0.1);
    v.quiet();
    assert!(run(&mut v, 30) == 0.0 && !v.busy());
}

/// A block that is left out changes nothing for the blocks after it.
#[test]
fn a_left_out_block_keeps_the_place() {
    let dir = folder("skip");
    let i = loaded("Real Organ", &pack(&dir, "real-organ", "", &tones(48, 60)), &dir.join("cache"));
    let s = sound(&i, &REAL_DIALS);
    let run = |skip: bool, len: i64| { let mut v = Voices::new(true); v.on(&s, 53, 0.8, 0, len, false); let mut out = vec![];
        for b in 0..500 { let (mut l, mut r) = ([0.0; 128], [0.0; 128]); if skip && (200..260).contains(&b) { v.skip(&s, 128) } else { v.run(&s, 0, &mut l, &mut r) } if b >= 260 { out.extend(l) } } out };
    for len in [200_000, 30_000] { let (a, b) = (run(false, len), run(true, len)); assert!(a.iter().zip(&b).all(|(x, y)| (x - y).abs() < 0.002), "{len}") }
}

/// The time of a voice in the audio thread, next to our computed instruments.
#[test]
fn twenty_voices_cost_no_more_than_twenty_computed_ones() {
    let dir = folder("time");
    let i = loaded("Real Choir", &pack(&dir, "real-choir", "", &tones(36, 96)), &dir.join("cache"));
    let time = |s: &Sound| {
        let mut best = f64::MAX;
        for _ in 0..40 {
            let mut v = Voices::new(true);
            for k in 0..20 { v.on(s, 40 + k * 2, 0.8, 0, i64::MAX, false) }
            let t = Instant::now();
            for _ in 0..60 { let (mut l, mut r) = ([0.0; 128], [0.0; 128]); v.run(s, 0, &mut l, &mut r); std::hint::black_box(&l); }
            best = best.min(t.elapsed().as_secs_f64() / 60.0);
        }
        best * 1e6
    };
    let own = time(&sound(&i, &REAL_DIALS));
    let filtered = time(&sound(&i, &[0.7, 0.0, 0.5]));
    let others: Vec<(&str, f64)> = ["Studio Grand", "Warm Section", "Pizzicato", "Glass Sim", "Saw"].map(|n| (n, time(&Sound::Keys(patch(n))))).to_vec();
    println!("20 voices, one block of 128 samples (2667 us): recorded {own:.1} us, with Tone {filtered:.1} us, {}", others.iter().map(|(n, t)| format!("{n} {t:.1} us")).collect::<Vec<_>>().join(", "));
    if !cfg!(debug_assertions) { assert!(own < 2.0 * others.iter().map(|o| o.1).fold(0.0, f64::max), "{own}") }
}

struct Phone { engine: Engine, dir: Folder }
impl Phone {
    fn new(name: &str) -> Self { let dir = folder(name); let p = Self { engine: Engine::open(&dir.join("project")).unwrap(), dir }; std::fs::create_dir_all(p.dir.join("packs")).unwrap(); p }
    fn ask(&self, v: Value) -> Value { serde_json::from_str(&self.engine.command(&v.to_string())).unwrap() }
    fn cmd(&self, v: Value) -> Value { let r = self.ask(v.clone()); assert_eq!(r["ok"], true, "{v} -> {r}"); r["result"].clone() }
    fn sounds(&self) { self.cmd(json!({"cmd": "sounds.set", "dir": self.dir.join("packs"), "cache": self.dir.join("cache")})); }
    fn set(&self, song: &Value) { self.cmd(json!({"cmd": "session.set", "song": song})); }
    fn live(&self) -> Value { serde_json::from_str(&self.engine.poll()).unwrap() }
    fn hear(&self, seconds: f64) -> Vec<f32> {
        let (mut all, mic, mut out) = (vec![], [0.0f32; 256], [0.0f32; 512]);
        for _ in 0..(seconds * 187.5) as usize { IN_CALLBACK.with(|c| c.set(true)); self.engine.process(Some(&mic), &mut out); IN_CALLBACK.with(|c| c.set(false)); all.extend(out) }
        all
    }
    fn load(&self, name: &str) -> Value { let limit = Instant::now() + Duration::from_secs(60); loop { let r = self.cmd(json!({"cmd": "sounds.load", "name": name})); if r["ready"] == true || r["fault"].is_string() { return r } assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) } }
    fn export(&self) -> Value { self.ask(json!({"cmd": "export.render", "format": "wav", "name": "Mix"})) }
    fn wav(&self, r: &Value) -> Vec<f32> { wav::read_float(Path::new(r["result"]["path"].as_str().unwrap())).unwrap().0 }
    fn files(&self) -> Vec<String> { let mut f: Vec<String> = std::fs::read_dir(self.dir.join("cache")).unwrap().flatten().map(|f| f.file_name().to_string_lossy().into()).collect(); f.sort(); f }
}
fn track(id: &str, sound: Value, hits: Value) -> Value { json!({"id": id, "vol": 0.7, "pan": 0.5, "sound": sound, "audio": [], "hits": hits, "fx": []}) }
fn song(tracks: Vec<Value>, end: f64) -> Value { json!({"tracks": tracks, "beat": 0.5, "beats": 4, "click": false, "end": end, "master": 0.7, "masterFx": [], "armed": ""}) }
fn piano() -> Value { track("a", json!({"k": "keys", "inst": "Real Grand Piano"}), json!([[0.0, 1.0, 60, 0.8], [1.0, 1.0, 64, 0.8]])) }

#[test]
fn a_song_waits_for_nothing_and_a_file_waits_for_its_instruments() {
    let p = Phone::new("song");
    pack(&p.dir.join("packs"), "real-grand", "Somebody, CC BY 3.0", &tones(21, 108));
    p.sounds();
    assert_eq!(p.cmd(json!({"cmd": "sounds.list"})), json!([{"name": "Real Grand Piano", "credit": "Somebody, CC BY 3.0"}]));
    p.set(&song(vec![piano()], 2.0));
    // A finger before the notes are there: silence, no fault.
    p.cmd(json!({"cmd": "live.touch", "track": "a", "note": 60, "vel": 0.8}));
    p.hear(0.02);
    let file = p.export();
    let x = left(&p.wav(&file));
    assert!(tone(&x[9_600..43_200], hz(60.0)).0 > 0.05 && tone(&x[57_600..91_200], hz(64.0)).0 > 0.05, "the file has the notes");
    assert_eq!((p.load("Real Grand Piano")["ready"].clone(), p.live()["loading"].clone(), p.live()["missing"].clone()), (json!(true), json!(0), json!(0)));
    // What a person hears is the same, and by hand it sounds too.
    p.hear(0.1);
    p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
    let y = left(&p.hear(1.0));
    assert!(tone(&y[9_600..43_200], hz(60.0)).0 > 0.05);
    p.cmd(json!({"cmd": "transport.stop"}));
    p.hear(0.5);
    p.cmd(json!({"cmd": "live.touch", "track": "a", "note": 72, "vel": 0.8}));
    assert!(tone(&left(&p.hear(0.5))[4_800..], hz(72.0)).0 > 0.05);
    // The wheel bends it: two semitones up.
    p.cmd(json!({"cmd": "live.touch", "track": "a", "note": -1, "vel": 3.0}));
    p.hear(0.2);
    assert!(tone(&left(&p.hear(0.5)), hz(74.0)).0 > 0.05);
    p.cmd(json!({"cmd": "live.touch", "track": "a", "note": 72, "vel": 0.0}));
    // Its example in the list, and a freeze.
    assert!(p.cmd(json!({"cmd": "live.preview", "clip": "play:keys|Real Grand Piano||||"}))["seconds"].as_f64().unwrap() > 3.0);
    let mut frozen = piano();
    frozen["frozen"] = json!(true);
    p.set(&song(vec![frozen], 2.0));
    let limit = Instant::now() + Duration::from_secs(30);
    while p.cmd(json!({"cmd": "print.state"}))["used"] != 1 { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(20)) }
    p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
    assert!(tone(&left(&p.hear(1.0))[14_400..43_200], hz(60.0)).0 > 0.05);
    assert_eq!(BAD_ALLOCS.load(Relaxed), 0, "the audio thread asked for memory");
}

/// A long note that begins before its instrument is there has no sound up to its end. So the page asks before Play.
#[test]
fn play_can_wait_for_the_instruments() {
    let p = Phone::new("wait");
    for id in ["real-grand", "real-choir", "real-harp"] { pack(&p.dir.join("packs"), id, "", &tones(21, 108)); }
    p.sounds();
    let ready = |p: &Phone, again: bool| p.cmd(json!({"cmd": "sounds.ready", "again": again}));
    // Nothing is here yet. All three have room, or only two of them, and one that is here needs none.
    let fit = |p: &Phone, room: u64| p.cmd(json!({"cmd": "sounds.fit", "names": ["Real Grand Piano", "Real Choir", "Real Harp"], "room": room}));
    assert_eq!(fit(&p, u64::MAX), json!(["Real Grand Piano", "Real Choir", "Real Harp"]));
    assert_eq!(ready(&p, true), true, "a song without them");
    let long = |name: &str| track(name, json!({"k": "keys", "inst": name}), json!([[0.0, 4.0, 60, 0.8]]));
    p.set(&song(vec![long("Real Grand Piano"), long("Real Harp"), long("Real Choir")], 4.0));
    assert_eq!(ready(&p, true), false, "they load now");
    let limit = Instant::now() + Duration::from_secs(60);
    while ready(&p, false) == false { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) }
    p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
    p.hear(1.0);
    assert!(tone(&left(&p.hear(1.0)), hz(60.0)).0 > 0.15, "all three sound");
    while p.files().iter().any(|f| f.ends_with(".half")) { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(5)) }
    assert_eq!(fit(&p, 1000), json!(["Real Grand Piano", "Real Choir", "Real Harp"]), "their files are here");
    let size = std::fs::metadata(p.dir.join("cache").join(&p.files()[0])).unwrap().len();
    for f in p.files() { std::fs::remove_file(p.dir.join("cache").join(f)).unwrap() }
    assert_eq!((fit(&p, size * 2), fit(&p, size - 1)), (json!(["Real Grand Piano", "Real Choir"]), json!([])));
    // One with a fault does not hold Play for ever.
    std::fs::write(p.dir.join("packs/real-flute.pack"), b"LBPACK01").unwrap();
    p.sounds();
    p.set(&song(vec![long("Real Flute")], 4.0));
    while ready(&p, false) == false { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) }
}

/// An instrument that is ready only while the song plays: a long note that began without it goes on with it. Before, it was silent for its whole length.
#[test]
fn a_long_note_gets_its_late_instrument() {
    let p = Phone::new("late");
    pack(&p.dir.join("packs"), "real-grand", "", &tones(57, 63));
    p.set(&song(vec![track("a", json!({"k": "keys", "inst": "Real Grand Piano"}), json!([[0.0, 8.0, 60, 0.8]]))], 8.0));
    assert!(p.load("Real Grand Piano")["fault"].is_string(), "there is no instrument yet");
    p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
    assert!(top(&p.hear(1.0)) < 1e-4);
    p.sounds();
    p.cmd(json!({"cmd": "sounds.load", "name": "Real Grand Piano", "again": true}));
    // The fault of before stays until the loader tries again.
    let limit = Instant::now() + Duration::from_secs(60);
    while p.load("Real Grand Piano")["ready"] != true { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) }
    let x = p.hear(1.0);
    assert!(rms(&x[x.len() / 2..]) > 0.01, "{}", rms(&x[x.len() / 2..]));
    // And a jump into it.
    p.cmd(json!({"cmd": "transport.play", "at": 4.0}));
    assert!(rms(&p.hear(0.5)) > 0.01);
}

#[test]
fn a_lost_instrument_is_never_silent_without_a_word() {
    let p = Phone::new("lost");
    let packs = p.dir.join("packs");
    p.sounds();
    assert_eq!(p.cmd(json!({"cmd": "sounds.list"})), json!([]), "no packs, no instruments");
    // 1. The pack is not there. No file, and each Play says it.
    p.set(&song(vec![piano()], 2.0));
    assert_eq!(p.export(), json!({"ok": false, "error": "sound_broken"}));
    let said = |p: &Phone| { let limit = Instant::now() + Duration::from_secs(20); while p.live()["loading"] != 0 { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) } p.live()["missing"].as_u64().unwrap() };
    let first = said(&p);
    p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
    assert!(first >= 1 && said(&p) == first + 1);
    p.hear(0.1);
    // A muted track does not stop the file of the others.
    let mut muted = piano();
    muted["silent"] = json!(true);
    p.set(&song(vec![muted, track("b", json!({"k": "keys", "inst": "Studio Grand"}), json!([[0.0, 1.0, 60, 0.8]]))], 2.0));
    assert_eq!(p.export()["ok"], true);
    // 2. A frozen track of it does not become silence for ever.
    let mut frozen = piano();
    frozen["frozen"] = json!(true);
    p.set(&song(vec![frozen], 2.0));
    std::thread::sleep(Duration::from_millis(700));
    assert_eq!(p.cmd(json!({"cmd": "print.state"}))["used"], 0);
    // 3. A pack with a fault in its middle, and one that ends too early.
    let good = pack(&packs, "real-grand", "", &tones(57, 66));
    let bytes = std::fs::read(&good.path).unwrap();
    for bad in [{ let mut b = bytes.clone(); let i = b.len() / 2; b[i] ^= 0x55; b }, bytes[..bytes.len() - 3000].to_vec(), b"LBPACK01".to_vec(), vec![0; 5000]] {
        std::fs::write(&good.path, bad).unwrap();
        p.sounds();
        assert_eq!(p.export(), json!({"ok": false, "error": "sound_broken"}));
        assert_eq!(p.files().len(), 0, "nothing half stays: {:?}", p.files());
    }
    // 4. The good pack: the next try has the sound.
    std::fs::write(&good.path, &bytes).unwrap();
    p.sounds();
    assert_eq!(p.export()["ok"], true);
    assert_eq!(p.load("Real Grand Piano")["ready"], true);
}

/// Before, one instrument without room on the phone took the files of all others away, also those of the open song.
#[test]
fn a_full_phone_loses_only_what_it_must() {
    let at = |s: u64| std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(s);
    let all = [(at(1), 40, "real-harp-01.pcm"), (at(2), 30, "real-violin-02.pcm"), (at(3), 20, "real-violins-03.pcm"), (at(4), 10, "real-flute-04.pcm")].map(|(t, n, f)| (t, n, PathBuf::from("/x").join(f)));
    let names = |kept: &[&str], lack| leaving(&all, kept, lack).map(|l| l.iter().map(|p| p.file_name().unwrap().to_string_lossy().split_once("-0").unwrap().0.to_string()).collect::<Vec<_>>().join(" "));
    assert_eq!(names(&[], 0).as_deref(), Some(""), "there is room");
    assert_eq!(names(&[], 41).as_deref(), Some("real-harp real-violin"), "the oldest ones, and no more");
    assert_eq!(names(&["real-harp", "real-violin"], 5).as_deref(), Some("real-violins"), "the song keeps its own");
    assert_eq!((names(&["real-harp"], 60).as_deref(), names(&["real-harp"], 61)), (Some("real-violin real-violins real-flute"), None), "too little: nothing goes");
}

/// An instrument that no track has any more ends, so that its file can go. The files of the song stay when the phone asks for room.
#[test]
fn the_instrument_of_another_song_ends() {
    let p = Phone::new("other");
    for id in ["real-grand", "real-harp"] { pack(&p.dir.join("packs"), id, "", &tones(57, 63)); }
    p.sounds();
    let one = |name: &str| song(vec![track("a", json!({"k": "keys", "inst": name}), json!([[0.0, 1.0, 60, 0.8]]))], 1.0);
    p.set(&one("Real Grand Piano"));
    p.load("Real Grand Piano");
    let limit = Instant::now() + Duration::from_secs(20);
    while p.files().iter().any(|f| f.ends_with(".half")) { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(5)) }
    std::fs::remove_file(p.dir.join("cache").join(&p.files()[0])).unwrap();
    // The next song. After it, nobody has the piano open: it must be made again.
    for _ in 0..2 { p.set(&one("Real Harp")); p.hear(0.05); }
    p.cmd(json!({"cmd": "sounds.list"}));
    p.set(&one("Real Harp"));
    p.load("Real Harp");
    p.load("Real Grand Piano");
    while p.files().iter().filter(|f| f.ends_with(".pcm")).count() < 2 { assert!(Instant::now() < limit, "{:?}", p.files()); std::thread::sleep(Duration::from_millis(5)) }
}

/// The phone may empty the cache folder at any time, and an app that stops leaves half a file.
#[test]
fn the_plain_numbers_come_again() {
    let dir = folder("cache");
    let from = pack(&dir, "real-harp", "", &tones(45, 69));
    let cache = dir.join("cache");
    let list = || std::fs::read_dir(&cache).unwrap().flatten().map(|f| f.path()).collect::<Vec<_>>();
    let sing = |i: &Arc<Inst>| tone(&left(&play(&sound(i, &REAL_DIALS), &[Hit { at: 0, len: 48_000, note: 60, vel: 0.8 }], 48_000))[9_600..], hz(60.0)).0;
    let one = loaded("Real Harp", &from, &cache);
    let limit = Instant::now() + Duration::from_secs(10);
    while list().iter().any(|f| f.extension().is_some_and(|e| e == "half")) || list().is_empty() { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) }
    let was = list();
    assert_eq!(was.len(), 1);
    // The folder goes away while the instrument plays.
    std::fs::remove_dir_all(&cache).unwrap();
    assert!(sing(&one) > 0.05);
    assert!(sing(&loaded("Real Harp", &from, &cache)) > 0.05);
    // The file is there, but not all of it: it is made again.
    let limit = Instant::now() + Duration::from_secs(10);
    while list() != was { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(2)) }
    let size = std::fs::metadata(&was[0]).unwrap().len();
    std::fs::File::options().write(true).open(&was[0]).unwrap().set_len(size - 100).unwrap();
    assert!(sing(&loaded("Real Harp", &from, &cache)) > 0.05);
    // A part of a larger file, as in the app file of Android.
    let whole = dir.join("app.apk");
    std::fs::write(&whole, [vec![7u8; 12_345], std::fs::read(&from.path).unwrap(), vec![9u8; 777]].concat()).unwrap();
    assert!(sing(&loaded("Real Harp", &Source { path: whole, at: 12_345, size: from.size }, &dir.join("other"))) > 0.05);
}

#[test]
fn eight_tracks_of_real_instruments_are_in_time() {
    let real: Vec<&str> = REAL[..8].iter().map(|r| r.0).collect();
    let computed = ["Studio Grand", "Warm Section", "Pizzicato", "Glass Sim", "Saw", "Grand Piano", "Round Bass", "Horn Stack"];
    let hits = |k: i32| json!((0..64).flat_map(|i| (0..4).map(move |c| json!([i as f64 * 0.25, 1.2, 40 + k + c * 5 + i % 7, 0.8]))).collect::<Vec<_>>());
    let phone = |dir: &str, names: &[&str]| {
        let p = Phone::new(dir);
        for (_, id) in &REAL[..8] { pack(&p.dir.join("packs"), id, "", &tones(36, 84)); }
        p.sounds();
        p.set(&song(names.iter().enumerate().map(|(k, n)| track(n, json!({"k": "keys", "inst": n}), hits(k as i32))).collect(), 16.0));
        for n in names { if real.contains(n) { assert_eq!(p.load(n)["ready"], true) } }
        p.hear(0.1);
        p.cmd(json!({"cmd": "transport.play", "at": 0.0}));
        p
    };
    // The same song with computed instruments, in turns: a slow or a busy computer is slow for both. 1.8 = the old limit of 270 us on the Mac of the first test.
    let (phones, mic, mut out, mut all) = ([phone("eight", &real), phone("eight-computed", &computed)], [0.0f32; 128], [0.0f32; 256], [vec![], vec![]]);
    for _ in 0..15 * 375 { for (p, all) in phones.iter().zip(&mut all) { let t = Instant::now(); p.engine.process(Some(&mic), &mut out); all.push(t.elapsed().as_secs_f64() * 1e6) } }
    let [own, usual] = all.map(|mut a| { a.sort_by(f64::total_cmp); [a.iter().sum::<f64>() / a.len() as f64, a[a.len() * 99 / 100], a[a.len() - 1]] });
    println!("8 tracks, 160 voices: a block of 2667 us needs {:.0} us, 99 of 100 at most {:.0} us, the longest {:.0} us; computed ones {:.0}, {:.0} and {:.0} us; {:.2} x", own[0], own[1], own[2], usual[0], usual[1], usual[2], own[0] / usual[0]);
    if !cfg!(debug_assertions) { assert!(own[0] < 1.8 * usual[0], "{} us, computed instruments {}", own[0], usual[0]) }
}

/// The packs that go into the app. A checkout without them has nothing to test here. `SOUNDS` = another folder with packs.
#[test]
fn the_packs_of_the_app_play_at_every_key() {
    let from = std::env::var("SOUNDS").map_or_else(|_| Path::new(env!("CARGO_MANIFEST_DIR")).join("../sounds"), PathBuf::from);
    let dir = folder("packs");
    for (name, id) in REAL {
        let path = from.join(format!("{id}.pack"));
        let Ok(size) = std::fs::metadata(&path).map(|m| m.len()) else { continue };
        let t = Instant::now();
        let i = loaded(name, &Source { path: path.clone(), at: 0, size }, &dir);
        let first = t.elapsed();
        let limit = Instant::now() + Duration::from_secs(60);
        while std::fs::read_dir(&*dir).unwrap().flatten().any(|f| f.path().extension().is_some_and(|e| e == "half")) { assert!(Instant::now() < limit); std::thread::sleep(Duration::from_millis(5)) }
        let t = Instant::now();
        loaded(name, &Source { path, at: 0, size }, &dir);
        let again = t.elapsed();
        let notes = i.notes().unwrap();
        let bytes: usize = notes.zones.iter().map(|z| z.len * z.sides * 2).sum();
        let kit = id == "real-drums";
        let mut levels = vec![];
        for key in if kit { 35..=59 } else { 28..=96 } { for vel in [0.3, 0.8, 1.0] {
            let x = left(&play(&Sound::Real { inst: i.clone(), patch: real(&[]), machine: false }, &[Hit { at: 0, len: 48_000, note: key, vel }], 60_000));
            let loud = x.windows(19_200).step_by(2_400).map(rms).fold(0.0, f32::max);
            assert!(loud > if kit { 0.0005 } else { 0.005 } && top(&x) < if kit { 1.3 } else { 1.0 }, "{name}, key {key}, force {vel}: level {loud}, peak {}", top(&x));
            if vel == 0.8 && (kit || (45..=80).contains(&key)) { levels.push(20.0 * loud.log10()) }
        } }
        if kit { let kick = |s: Sound, note| top(&play(&s, &[Hit { at: 0, len: 9_600, note, vel: 0.8 }], 24_000)); println!("kick {:.2}, computed {:.2}", kick(Sound::Real { inst: i.clone(), patch: real(&[]), machine: false }, 36), kick(Sound::Drums(vec![Arc::new(studio_core::synth::drum("Ballad", 0))]), 0)) }
        let mean = levels.iter().sum::<f32>() / levels.len() as f32;
        println!("{name}: {} recordings, {:.1} MB, {:.1} MB as plain numbers, first load {} ms, later {} ms, {mean:.1} dB at force 0.8", notes.zones.len(), size as f64 / 1e6, bytes as f64 / 1e6, first.as_millis(), again.as_millis());
    }
    let level = |n: &str| { let l: Vec<f32> = (45..=80).map(|note| { let x = left(&play(&Sound::Keys(patch(n)), &[Hit { at: 0, len: 48_000, note, vel: 0.8 }], 60_000)); 20.0 * x.windows(19_200).step_by(2_400).map(rms).fold(0.0, f32::max).log10() }).collect(); l.iter().sum::<f32>() / l.len() as f32 };
    println!("computed: {}", ["Studio Grand", "Grand Piano", "Warm Section", "Round Bass", "Solo Violin", "Horn Stack", "Sine"].map(|n| format!("{n} {:.1} dB", level(n))).join(", "));
}
