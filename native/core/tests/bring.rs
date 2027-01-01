//! Songs from another app come back as they were: the sum of the imported tracks is the sum of the files.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::*};
use studio_core::{bring, resample, Engine};

const V0: f64 = 0.707_945_784; // 0 dB on the fader
static TURN: AtomicUsize = AtomicUsize::new(0);
struct Desk { engine: Engine, dir: PathBuf }
impl Desk {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("studio-bring-{}-{}", std::process::id(), TURN.fetch_add(1, Relaxed)));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("import")).unwrap();
        Self { engine: Engine::open(&dir).unwrap(), dir }
    }
    fn raw(&self, v: Value) -> Value { serde_json::from_str(&self.engine.command(&v.to_string())).unwrap() }
    fn cmd(&self, v: Value) -> Value { let r = self.raw(v.clone()); assert_eq!(r["ok"], true, "{v} -> {r}"); r["result"].clone() }
    fn no(&self, v: Value) -> String { let r = self.raw(v.clone()); assert_eq!(r["ok"], false, "{v} -> {r}"); r["error"].as_str().unwrap_or_default().to_string() }
    fn put(&self, name: &str, bytes: &[u8]) -> String { let f = format!("import/{name}"); std::fs::create_dir_all(self.dir.join("import")).unwrap(); std::fs::write(self.dir.join(&f), bytes).unwrap(); f }
    fn sound(&self, name: &str, bytes: &[u8]) -> Value { let f = self.put(name, bytes); self.cmd(json!({"cmd": "bring.sound", "file": f})) }
    /// The song as LabBand makes it from the files, exported: left and right.
    fn play(&self, tracks: &[&Value], set: &dyn Fn(usize) -> (f64, f64), end: f64) -> Vec<[f32; 2]> {
        let tracks: Vec<Value> = tracks.iter().enumerate().map(|(i, t)| { let (vol, pan) = set(i); json!({"id": format!("t{i}"), "vol": vol, "pan": pan, "sound": null,
            "audio": t["parts"].as_array().unwrap().iter().map(|p| json!({"clip": p["clip"], "at": p["at"], "dur": p["seconds"]})).collect::<Vec<_>>()}) }).collect();
        self.cmd(json!({"cmd": "session.set", "song": {"tracks": tracks, "beat": 0.5, "beats": 4, "master": V0, "end": end}}));
        let r = self.cmd(json!({"cmd": "export.render", "name": "Test"}));
        let b = std::fs::read(r["path"].as_str().unwrap()).unwrap();
        b[44..].chunks_exact(6).map(|f| { let v = |i: usize| (i32::from_le_bytes([0, f[i], f[i + 1], f[i + 2]]) >> 8) as f32 / 8_388_607.0; [v(0), v(3)] }).collect()
    }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

type Sound = Vec<[f32; 2]>;
fn wav16(x: &Sound, rate: u32) -> Vec<u8> { wav(x, rate, 1, 16, |s| ((s * 32_768.0).round().clamp(-32_768.0, 32_767.0) as i16).to_le_bytes().to_vec()) }
fn wav(x: &Sound, rate: u32, tag: u16, bits: u16, put: impl Fn(f32) -> Vec<u8>) -> Vec<u8> {
    let data: Vec<u8> = x.iter().flat_map(|f| [put(f[0]), put(f[1])]).flatten().collect();
    let mut b = b"RIFF".to_vec();
    b.extend(((data.len() + 36) as u32).to_le_bytes()); b.extend(b"WAVEfmt "); b.extend(16u32.to_le_bytes()); b.extend(tag.to_le_bytes()); b.extend(2u16.to_le_bytes());
    b.extend(rate.to_le_bytes()); b.extend((rate * 2 * bits as u32 / 8).to_le_bytes()); b.extend((bits / 4).to_le_bytes()); b.extend(bits.to_le_bytes());
    b.extend(b"data"); b.extend((data.len() as u32).to_le_bytes()); b.extend(data);
    b
}
/// The numbers that a 16-bit file really holds.
fn step16(x: &Sound) -> Sound { x.iter().map(|f| f.map(|s| (s * 32_768.0).round().clamp(-32_768.0, 32_767.0) / 32_768.0)).collect() }
struct Dice(u32);
impl Dice { fn next(&mut self) -> f32 { self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223); (self.0 >> 8) as f32 / 8_388_608.0 - 1.0 } }
/// Six different tracks: voice phrases with pauses, stereo pad, drums from sample 0, bass, a late track, a hot lead.
fn band(rate: u32, seconds: f64) -> Vec<Sound> {
    let n = (rate as f64 * seconds) as usize;
    let tau = std::f64::consts::TAU;
    let t = |i: usize| i as f64 / rate as f64;
    let mut dice = Dice(7);
    vec![
        (0..n).map(|i| { let on = matches!(t(i), x if (2.0..3.0).contains(&x) || (7.5..9.0).contains(&x)); let s = if on { ((t(i) * 220.0 * tau).sin() * 0.2 + (t(i) * 3_300.0 * tau).sin() * 0.05) as f32 } else { 0.0 }; [s, s] }).collect(),
        (0..n).map(|i| [((t(i) * 330.0 * tau).sin() * 0.08) as f32, ((t(i) * 495.0 * tau).cos() * 0.08) as f32]).collect(),
        (0..n).map(|i| { let p = t(i) % 0.5; let s = (dice.next() as f64 * 0.3 * (-p * 40.0).exp()) as f32; [s, s * 0.8] }).collect(),
        (0..n).map(|i| { let s = ((t(i) * 55.0 * tau).sin() * 0.2) as f32; [s, s] }).collect(),
        (0..n).map(|i| { let s = if t(i) > 10.0 { ((t(i) * 7_000.0 * tau).sin() * 0.04) as f32 } else { 0.0 }; [s * 0.3, s] }).collect(),
        (0..n).map(|i| { let s = ((t(i) * 880.0 * tau).sin() * 0.1 * (t(i) * tau / 4.0).sin().max(0.0)) as f32; [s, -s] }).collect(),
    ]
}
fn sum(all: &[Sound], gain: &dyn Fn(usize) -> [f32; 2]) -> Sound { (0..all[0].len()).map(|i| { let mut o = [0.0f32; 2]; for (k, t) in all.iter().enumerate() { let g = gain(k); o[0] += t[i][0] * g[0]; o[1] += t[i][1] * g[1] } o }).collect() }
/// Difference in dB of the reference, and the largest one of all.
fn off(a: &Sound, b: &Sound) -> (f32, f32) {
    let n = a.len().min(b.len());
    let (mut d, mut w, mut top) = (0.0f64, 0.0f64, 0.0f32);
    for (x, y) in a[..n].iter().zip(&b[..n]) { for c in 0..2 { let e = x[c] - y[c]; d += (e * e) as f64; w += (x[c] * x[c]) as f64; top = top.max(e.abs()) } }
    let at: Vec<usize> = (0..n).filter(|i| (0..2).any(|c| (a[*i][c] - b[*i][c]).abs() > 1e-4)).collect();
    if let (Some(x), Some(y)) = (at.first(), at.last()) { println!("  {} places differ, from sample {x} to {y} of {n}", at.len()) }
    ((10.0 * (d / w).max(1e-20).log10()) as f32, top)
}

#[test]
fn tracks_at_48k_add_up_to_the_same_song() {
    let d = Desk::new();
    let band = band(48_000, 12.0);
    let files: Vec<Value> = band.iter().enumerate().map(|(i, t)| d.sound(&format!("{i}.wav"), &wav16(t, 48_000))).collect();
    // The voice has two phrases, so it becomes two regions. The late track starts late. Nothing is lost at the ends.
    let parts = |i: usize| files[i]["parts"].as_array().unwrap().iter().map(|p| (p["at"].as_f64().unwrap(), p["seconds"].as_f64().unwrap())).collect::<Vec<_>>();
    assert_eq!(parts(0).len(), 2, "{:?}", parts(0));
    assert!((1.7..=2.0).contains(&parts(0)[0].0) && (7.2..=7.5).contains(&parts(0)[1].0));
    assert!((9.7..=10.0).contains(&parts(4)[0].0));
    assert_eq!(parts(1), vec![(0.0, 12.0)]);
    assert_eq!((files[0]["stereo"].as_bool(), files[1]["stereo"].as_bool(), files[3]["stereo"].as_bool()), (Some(false), Some(true), Some(false)));
    let want = sum(&band.iter().map(step16).collect::<Vec<_>>(), &|_| [1.0; 2]);
    let got = d.play(&files.iter().collect::<Vec<_>>(), &|_| (V0, 0.5), 12.0);
    let (db, top) = off(&want, &got);
    println!("48 kHz: {db:.1} dB, largest {top:.7}");
    assert!(db < -90.0 && top < 1e-4, "{db} dB, {top}");
}

#[test]
fn tracks_at_44k_add_up_to_the_same_song() {
    // The same tones, once written at 44.1 kHz and once at 48 kHz.
    let d = Desk::new();
    let tones = |rate: u32| -> Vec<Sound> { band(rate, 12.0).into_iter().enumerate().filter(|(i, _)| *i != 2 && *i != 0 && *i != 4).map(|x| x.1).collect() };
    let float = |s: f32| s.to_le_bytes().to_vec();
    let files: Vec<Value> = tones(44_100).iter().enumerate().map(|(i, t)| d.sound(&format!("{i}.wav"), &wav(t, 44_100, 3, 32, float))).collect();
    let want = sum(&tones(48_000), &|_| [1.0; 2]);
    let got = d.play(&files.iter().collect::<Vec<_>>(), &|_| (V0, 0.5), 12.0);
    assert_eq!(files[0]["seconds"], 12.0);
    // The first and last few ms hear the edge of the file.
    let (a, b) = (want[480..want.len() - 480].to_vec(), got[480..want.len() - 480].to_vec());
    let (db, top) = off(&a, &b);
    println!("44.1 kHz: {db:.1} dB, largest {top:.7}");
    assert!(db < -90.0 && top < 1e-4, "{db} dB, {top}");
}

#[test]
fn other_kinds_of_wav_files() {
    let d = Desk::new();
    let x: Sound = (0..48_000).map(|i| { let s = (i as f32 * 0.05).sin() * 0.5; [s, s * 0.5] }).collect();
    let all: [(&str, Vec<u8>, f32); 5] = [
        ("8", wav(&x, 48_000, 1, 8, |s| vec![(s * 128.0 + 128.0).round() as u8]), 0.005),
        ("24", wav(&x, 48_000, 1, 24, |s| (((s * 8_388_608.0) as i32) << 8).to_le_bytes()[1..].to_vec()), 1e-6),
        ("32", wav(&x, 48_000, 1, 32, |s| ((s as f64 * 2_147_483_647.0) as i32).to_le_bytes().to_vec()), 1e-6),
        ("f32", wav(&x, 48_000, 3, 32, |s| s.to_le_bytes().to_vec()), 0.0),
        ("f64", wav(&x, 48_000, 3, 64, |s| (s as f64).to_le_bytes().to_vec()), 0.0),
    ];
    for (name, bytes, slack) in all {
        let r = d.sound(name, &bytes);
        assert_eq!((r["stereo"].as_bool(), r["parts"].as_array().unwrap().len()), (Some(true), 1));
        let got = bring::floats(&d.dir.join(format!("clips/{}.wav", r["parts"][0]["clip"].as_str().unwrap())));
        assert_eq!(got.len(), 96_000);
        let worst = got.chunks_exact(2).zip(&x).map(|(a, b)| (a[0] - b[0]).abs().max((a[1] - b[1]).abs())).fold(0.0, f32::max);
        assert!(worst <= slack, "{name}: {worst}");
    }
    // A file that ends too early, a file that is no sound, and a name that points outside.
    let cut = wav16(&x, 48_000); let r = d.sound("cut", &cut[..cut.len() / 2]); assert!((r["seconds"].as_f64().unwrap() - 0.5).abs() < 0.01);
    d.put("song.m4a", b"\0\0\0\x20ftypM4A ................");
    assert_eq!(d.no(json!({"cmd": "bring.sound", "file": "import/song.m4a"})), "not_wav");
    for bad in ["import/../project.json", "../x", "clips/x.wav", "/etc/passwd"] { d.no(json!({"cmd": "bring.sound", "file": bad})); }
    // A silent track gives no region but keeps its length.
    let r = d.sound("still", &wav16(&vec![[0.0; 2]; 96_000], 48_000));
    assert_eq!((r["parts"].as_array().unwrap().len(), r["seconds"].as_f64()), (0, Some(2.0)));
}

#[test]
fn finds_the_mix_and_the_level_of_each_track() {
    let d = Desk::new();
    let band = band(44_100, 12.0);
    let gain = |k: usize| [[0.5f32, 0.25], [1.0, 1.0], [0.7, 0.7], [0.9, 0.3], [2.0, 2.0], [0.6, 0.8]][k];
    let mix = sum(&band, &gain);
    let mut files = vec![];
    for (i, t) in band.iter().enumerate() { if i == 3 { files.push(d.sound("mix.wav", &wav16(&mix, 44_100))) } files.push(d.sound(&format!("{i}.wav"), &wav16(t, 44_100))) }
    let m = d.cmd(json!({"cmd": "bring.match"}));
    assert_eq!(m["mix"], 3);
    println!("mix found, {} dB stay", m["rest"]);
    assert!(m["rest"].as_f64().unwrap() < -50.0);
    let order = [0usize, 1, 2, 9, 3, 4, 5];
    for (n, k) in order.iter().enumerate().filter(|x| *x.1 != 9) { for c in 0..2 { let g = m["gains"][n][c].as_f64().unwrap() as f32; assert!((g - gain(*k)[c]).abs() < 0.01, "{k}: {g}") } }
    // The same levels on the fader and the pan knob give the mix again. This is the formula of web/bring.ts.
    let on: Vec<usize> = order.iter().enumerate().filter(|x| *x.1 != 9).map(|x| x.0).collect();
    let picked: Vec<&Value> = on.iter().map(|n| &files[*n]).collect();
    let set = |i: usize| { let g = |c: usize| m["gains"][on[i]][c].as_f64().unwrap().max(0.0); let top = g(0).max(g(1)); ((top / 1.995_262_3).sqrt(), if g(0) >= g(1) { g(1) / top / 2.0 } else { 1.0 - g(0) / top / 2.0 }) };
    let got = d.play(&picked, &set, 12.0);
    let there: Vec<Value> = files.iter().cloned().collect();
    let whole = d.play(&[&there[3]], &|_| (V0, 0.5), 12.0);
    let (db, _) = off(&whole, &got);
    println!("tracks against the imported mix: {db:.1} dB");
    assert!(db < -70.0, "{db}");
    // Without a mix there is nothing to find.
    assert_eq!(d.cmd(json!({"cmd": "bring.match", "of": [0, 1, 2, 4, 5, 6]})), Value::Null);
    // Two equal tracks do not disturb it.
    d.cmd(json!({"cmd": "bring.end"}));
    let twice = vec![band[0].clone(), band[1].clone(), band[1].clone(), band[2].clone(), band[3].clone()];
    let mix = sum(&twice, &|_| [0.8; 2]);
    d.sound("m", &wav16(&mix, 44_100));
    for (i, t) in twice.iter().enumerate() { d.sound(&format!("{i}"), &wav16(t, 44_100)); }
    assert_eq!(d.cmd(json!({"cmd": "bring.match"}))["mix"], 0);
}

/// A ZIP archive. `big`: with the long numbers of ZIP64. `pack`: with deflate.
fn zip(files: &[(&str, &[u8])], pack: bool, big: bool) -> Vec<u8> {
    let crc = |b: &[u8]| { let mut c = !0u32; for x in b { c ^= *x as u32; for _ in 0..8 { c = if c & 1 != 0 { 0xedb8_8320 ^ c >> 1 } else { c >> 1 } } } !c };
    let (mut out, mut table) = (vec![], vec![]);
    for (name, body) in files {
        let data = if pack { miniz_oxide::deflate::compress_to_vec(body, 6) } else { body.to_vec() };
        let at = out.len() as u64;
        let (method, sum) = (if pack { 8u16 } else { 0 }, crc(body));
        let short = |n: u64| if big { u32::MAX } else { n as u32 };
        out.extend(b"PK\x03\x04"); out.extend(45u16.to_le_bytes()); out.extend(0x0800u16.to_le_bytes()); out.extend(method.to_le_bytes()); out.extend([0; 4]); out.extend(sum.to_le_bytes());
        out.extend(short(data.len() as u64).to_le_bytes()); out.extend(short(body.len() as u64).to_le_bytes()); out.extend((name.len() as u16).to_le_bytes()); out.extend(3u16.to_le_bytes()); out.extend(name.as_bytes()); out.extend([9, 9, 9]); out.extend(&data);
        table.extend(b"PK\x01\x02"); table.extend([45, 0, 45, 0]); table.extend(0x0800u16.to_le_bytes()); table.extend(method.to_le_bytes()); table.extend([0; 4]); table.extend(sum.to_le_bytes());
        table.extend(short(data.len() as u64).to_le_bytes()); table.extend(short(body.len() as u64).to_le_bytes()); table.extend((name.len() as u16).to_le_bytes()); table.extend((if big { 28u16 } else { 0 }).to_le_bytes()); table.extend([0; 10]); table.extend(short(at).to_le_bytes()); table.extend(name.as_bytes());
        if big { table.extend(1u16.to_le_bytes()); table.extend(24u16.to_le_bytes()); table.extend((body.len() as u64).to_le_bytes()); table.extend((data.len() as u64).to_le_bytes()); table.extend(at.to_le_bytes()) }
    }
    let at = out.len() as u64; let n = files.len();
    out.extend(&table);
    if big {
        let end = out.len() as u64;
        out.extend(b"PK\x06\x06"); out.extend(44u64.to_le_bytes()); out.extend([45, 0, 45, 0]); out.extend([0; 8]); out.extend((n as u64).to_le_bytes()); out.extend((n as u64).to_le_bytes()); out.extend((table.len() as u64).to_le_bytes()); out.extend(at.to_le_bytes());
        out.extend(b"PK\x06\x07"); out.extend([0; 4]); out.extend(end.to_le_bytes()); out.extend(1u32.to_le_bytes());
    }
    out.extend(b"PK\x05\x06"); out.extend([0; 4]); for _ in 0..2 { out.extend((if big { u16::MAX } else { n as u16 }).to_le_bytes()) }
    out.extend((if big { u32::MAX } else { table.len() as u32 }).to_le_bytes()); out.extend((if big { u32::MAX } else { at as u32 }).to_le_bytes()); out.extend(4u16.to_le_bytes()); out.extend(b"note");
    out
}

#[test]
fn opens_zip_archives() {
    let d = Desk::new();
    let song = wav16(&band(44_100, 3.0)[1], 44_100);
    let noise: Vec<u8> = { let mut x = Dice(3); (0..700_000).map(|_| (x.next() * 127.0) as i8 as u8).collect() };
    let zero = vec![0u8; 3_000_000];
    let files: [(&str, &[u8]); 7] = [("My Song/", b""), ("My Song/01 Vocals é.wav", &song), ("My Song/noise.bin", &noise), ("__MACOSX/My Song/._01 Vocals.wav", b"x"), ("My Song/.DS_Store", b"x"), ("My Song/zero.WAV", &zero), ("My Song/empty.txt", b"")];
    for (pack, big) in [(false, false), (true, false), (true, true), (false, true)] {
        let bytes = zip(&files, pack, big);
        let f = d.put("a.zip", &bytes);
        let list = d.cmd(json!({"cmd": "bring.list", "file": f}));
        assert_eq!(list["zip"], true);
        let names: Vec<&str> = list["files"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["My Song/01 Vocals é.wav", "My Song/noise.bin", "My Song/zero.WAV", "My Song/empty.txt"]);
        for (i, body) in [&song, &noise, &zero].into_iter().enumerate() {
            let got = d.cmd(json!({"cmd": "bring.take", "file": f, "i": i}));
            let path = d.dir.join(got["file"].as_str().unwrap());
            assert_eq!(&std::fs::read(&path).unwrap(), body);
            assert!(path.extension().unwrap() == ["wav", "bin", "wav"][i]);
        }
        // One wrong byte in the sound: the core says it and leaves no half file.
        let mut bad = bytes.clone(); bad[5_000] ^= 0x55;
        d.put("b.zip", &bad);
        let before = std::fs::read_dir(d.dir.join("import")).unwrap().count();
        assert_eq!(d.no(json!({"cmd": "bring.take", "file": "import/b.zip", "i": 0})), "zip_damaged");
        assert_eq!(std::fs::read_dir(d.dir.join("import")).unwrap().count(), before);
        // Half an archive (a stopped download).
        d.put("c.zip", &bytes[..bytes.len() / 2]);
        assert_eq!(d.no(json!({"cmd": "bring.list", "file": "import/c.zip"})), "zip_damaged");
    }
    // Every cut and many wrong bytes: an error or a result, never a crash.
    let small = zip(&[("a.wav", &song[..2000]), ("b.mid", b"MThd")], true, true);
    let mut dice = Dice(11);
    for k in 0..600 { let mut b = small.clone(); if k < 300 { b.truncate(b.len() * k / 300) } else { for _ in 0..4 { let i = ((dice.next() + 1.0) * 0.5 * (b.len() - 1) as f32) as usize; b[i] = (dice.next() * 127.0) as i8 as u8 } } let p = d.dir.join("import/f.zip"); std::fs::write(&p, &b).unwrap(); if let Ok(l) = bring::zip_list(&p) { for e in &l { let _ = bring::zip_take(&p, e, &d.dir.join("import/out")); } } }
    let left = || std::fs::read_dir(d.dir.join("import")).unwrap().map(|e| format!("import/{}", e.unwrap().file_name().to_str().unwrap())).collect::<Vec<_>>();
    assert!(left().contains(&"import/f.zip".to_string()));
    d.cmd(json!({"cmd": "bring.end", "files": left()}));
    assert_eq!(left(), Vec::<String>::new());
}

/// Report c74cc14d: a stopped import ends late, while the next one works. Before, its end took the whole folder and the sketches of all.
#[test]
fn the_end_of_an_import_leaves_another_import() {
    let d = Desk::new();
    let band = band(44_100, 6.0);
    let mix = sum(&band[..3], &|_| [1.0, 1.0]);
    let old = d.sound("old.wav", &wav16(&band[3], 44_100));
    let left = d.put("left.mp3", b"not read yet");
    // The next import: two tracks are in, two files wait.
    let (a, b) = (d.sound("a.wav", &wav16(&band[0], 44_100)), d.sound("b.wav", &wav16(&band[1], 44_100)));
    let (c, m) = (d.put("c.wav", &wav16(&band[2], 44_100)), d.put("m.wav", &wav16(&mix, 44_100)));
    d.cmd(json!({"cmd": "bring.end", "files": [&left, "import/never.f32"], "of": [old["n"]], "drop": old["parts"].as_array().unwrap().iter().map(|p| p["clip"].clone()).collect::<Vec<_>>()}));
    assert!(!d.dir.join(&left).exists());
    let files = [a, b, d.cmd(json!({"cmd": "bring.sound", "file": c})), d.cmd(json!({"cmd": "bring.sound", "file": m}))];
    let n: Vec<u64> = files.iter().map(|f| f["n"].as_u64().unwrap()).collect();
    let r = d.cmd(json!({"cmd": "bring.match", "of": n}));
    assert_eq!(r["mix"], n[3], "{r}");
    for i in &n[..3] { assert!((r["gains"][*i as usize][0].as_f64().unwrap() - 1.0).abs() < 0.02, "{r}") }
    // Each end takes only its own sounds and nothing outside of the folder.
    let clip = |f: &Value| d.dir.join(format!("clips/{}.wav", f["parts"][0]["clip"].as_str().unwrap()));
    assert!(!clip(&old).exists() && clip(&files[0]).exists());
    d.cmd(json!({"cmd": "bring.end", "files": ["clips/x.wav", format!("clips/{}.wav", files[0]["parts"][0]["clip"].as_str().unwrap())], "of": n}));
    assert!(clip(&files[0]).exists());
    let one = d.put("one.wav", &wav16(&band[5], 44_100));
    assert_eq!(d.cmd(json!({"cmd": "bring.sound", "file": one, "whole": true}))["n"], Value::Null, "one song needs no sketch");
    assert_eq!(d.sound("new.wav", &wav16(&band[5], 44_100))["n"], 0, "the sketches stay in memory");
}

/// Report cdad4807: "after importing a beat the app freezes". Play, the save of the song and all other commands waited for the end of an import (seconds on a slow phone).
#[test]
fn other_commands_do_not_wait_for_an_import() {
    let d = Desk::new();
    let mut dice = Dice(5);
    let whole: Vec<i16> = (0..44_100 * 2 * 40).map(|_| (dice.next() * 9_000.0) as i16).collect();
    let small = d.put("small.raw", &whole.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>());
    let large = d.put("large.raw", &whole.iter().flat_map(|s| (*s as f32 / 32_768.0).to_le_bytes()).collect::<Vec<u8>>());
    let mut came = 0;
    let clips: Vec<Vec<u8>> = [(small, 16), (large, 32)].iter().map(|(file, bits)| std::thread::scope(|s| {
        let work = s.spawn(|| d.cmd(json!({"cmd": "bring.sound", "file": file, "rate": 44_100, "channels": 2, "bits": bits, "whole": true})));
        while !work.is_finished() { d.cmd(json!({"cmd": "state.get"})); came += 1; std::thread::sleep(std::time::Duration::from_millis(1)) }
        let made = work.join().unwrap();
        std::fs::read(d.dir.join(format!("clips/{}.wav", made["parts"][0]["clip"].as_str().unwrap()))).unwrap()
    })).collect();
    assert!(came > 20, "{came} commands came through");
    assert!(clips[0].len() > 40 * 48_000 * 8 && clips[0] == clips[1], "16 bits in half the room are the same sound");
}

/// Report 67390d0a: "why your app freeze". After an import the page looks for the tempo of the beat, and every other command waited for that.
#[test]
fn other_commands_do_not_wait_for_the_tempo_of_a_song() {
    let d = Desk::new();
    let whole: Sound = (0..44_100 * 90).map(|i| [if i % 22_050 < 2_000 { (i as f32 * 0.2).sin() * 0.5 } else { 0.0 }; 2]).collect();
    let made = d.sound("a.wav", &wav16(&whole, 44_100));
    let (ask, mut came) = (json!({"cmd": "clip.hits", "clip": made["parts"][0]["clip"], "from": 0, "to": 90}), 0);
    let hits = std::thread::scope(|s| {
        let work = s.spawn(|| (0..3).map(|_| d.cmd(ask.clone())).last().unwrap());
        while !work.is_finished() { let t = std::time::Instant::now(); d.cmd(json!({"cmd": "state.get"})); if t.elapsed().as_millis() < 20 { came += 1 } std::thread::sleep(std::time::Duration::from_millis(1)) }
        work.join().unwrap()
    });
    assert!(came > 20, "{came} commands came through");
    assert!((170..=190).contains(&hits.as_array().unwrap().len()), "{} hits", hits.as_array().unwrap().len());
}

/// Some programs write names and a picture behind the sound. They came in as a loud noise at the end of the track.
#[test]
fn nothing_behind_the_sound_comes_in() {
    let d = Desk::new();
    let x: Sound = (0..48_000).map(|i| [(i as f32 * 0.05).sin() * 0.1; 2]).collect();
    let mut b = wav16(&x, 48_000);
    b.extend(b"id3 "); b.extend(40_000u32.to_le_bytes()); b.extend((0..40_000u32).map(|i| (i * 7_919 >> 3) as u8));
    for whole in [true, false] {
        let file = d.put("a.wav", &b);
        let r = d.cmd(json!({"cmd": "bring.sound", "file": file, "whole": whole}));
        assert_eq!(r["seconds"], 1.0);
        let got = bring::floats(&d.dir.join(format!("clips/{}.wav", r["parts"][0]["clip"].as_str().unwrap())));
        assert!(got.len() == 48_000 && got.iter().all(|s| s.abs() < 0.11));
    }
}

/// At 22,050 Hz the places of the regions were too late, more and more: a sound at 200 s lost its first 0.3 s.
#[test]
fn a_late_sound_keeps_its_start() {
    let d = Desk::new();
    for rate in [22_050u32, 44_100] {
        let x: Sound = (0..rate as usize * 201).map(|i| [if i >= rate as usize * 200 { 0.2 } else { 0.0 }; 2]).collect();
        let r = d.sound("a.wav", &wav16(&x, rate));
        let (at, clip) = (r["parts"][0]["at"].as_f64().unwrap(), bring::floats(&d.dir.join(format!("clips/{}.wav", r["parts"][0]["clip"].as_str().unwrap()))));
        let first = at + clip.iter().position(|s| *s > 0.1).unwrap() as f64 / 48_000.0;
        assert!((first - 200.0).abs() < 0.001, "{rate} Hz: {first}");
    }
}

#[test]
fn reads_midi_files() {
    let d = Desk::new();
    // Format 1: tempo 128 and 3/4 in the first track, a named part with notes that use the short form.
    let mut b = b"MThd\0\0\0\x06\0\x01\0\x03\x01\xe0".to_vec();
    let mut add = |x: &[u8]| { b.extend(b"MTrk"); b.extend((x.len() as u32).to_be_bytes()); b.extend(x) };
    add(b"\0\xff\x51\x03\x07\x27\x0e\0\xff\x58\x04\x03\x02\x18\x08\0\xff\x2f\0");
    add(b"\0\xff\x03\x05Lead \0\xc2\x51\0\x92\x3c\x64\x83\x60\x3c\0\0\x40\x50\x87\x40\x40\0\0\xf0\x03\x01\x02\xf7\0\xb2\x40\x7f\0\xff\x2f\0");
    add(b"\x87\x40\x99\x24\x7f\x81\x70\x89\x24\0\0\xff\x2f\0");
    let f = d.put("x.mid", &b);
    let m = d.cmd(json!({"cmd": "bring.notes", "file": f}));
    assert!((m["tempo"].as_f64().unwrap() - 128.0).abs() < 0.01, "{m}");
    assert_eq!((m["beats"].as_u64(), m["note"].as_u64()), (Some(3), Some(4)));
    let m0 = m.clone();
    let t = m["tracks"].as_array().unwrap();
    assert_eq!(t.len(), 2);
    assert_eq!((t[0]["name"].as_str(), t[0]["channel"].as_u64(), t[0]["program"].as_u64()), (Some("Lead"), Some(2), Some(81)));
    assert_eq!(t[0]["notes"], json!([[0.0, 1.0, 60, 100], [1.0, 2.0, 64, 80]]));
    assert_eq!((t[1]["channel"].as_u64(), &t[1]["notes"]), (Some(9), &json!([[2.0, 0.5, 36, 127]])));
    // The volume, the expression and the pan of a channel at its first note. They can stand in another track of the file. A part that comes in from silence has its loudest place.
    let first = b;
    let mut b = b"MThd\0\0\0\x06\0\x01\0\x04\x01\xe0".to_vec();
    let mut add = |x: &[u8]| { b.extend(b"MTrk"); b.extend((x.len() as u32).to_be_bytes()); b.extend(x) };
    add(b"\0\xb0\x07\x50\0\x0a\x20\0\xb1\x07\x40\0\xff\x2f\0");
    add(b"\0\xff\x04\x07Lowstep\0\x90\x3c\x64\x83\x60\x3c\0\0\xb0\x07\x10\0\x0b\x20\0\xff\x2f\0");
    add(b"\0\xb1\x07\x30\0\x0b\0\0\x91\x3c\x64\x60\xb1\x0b\x40\x60\x0b\x70\x60\x0b\x50\x60\x81\x3c\0\0\xff\x2f\0");
    // Many apps write all tracks on one channel: each track has its own volume.
    add(b"\0\xb1\x07\x20\0\x91\x40\x64\x60\x81\x40\0\0\xff\x2f\0");
    let f = d.put("loud.mid", &b);
    let m = d.cmd(json!({"cmd": "bring.notes", "file": f}));
    let of = |t: &Value| ["sound", "volume", "expression", "pan"].map(|k| t[k].clone());
    assert_eq!([of(&t[0]), of(&m["tracks"][0]), of(&m["tracks"][1]), of(&m["tracks"][2])], [[json!(""), json!(null), json!(null), json!(null)], [json!("Lowstep"), json!(80), json!(null), json!(32)], [json!(""), json!(48), json!(112), json!(null)], [json!(""), json!(32), json!(112), json!(null)]]);
    // A track as web/midi.ts writes it: the fader at the top, the pan knob halfway to the left. The mark says that these are our own numbers.
    let f = d.put("own.mid", b"MThd\0\0\0\x06\0\0\0\x01\x01\xe0MTrk\0\0\0\x34\0\xff\x03\x01A\0\xff\x51\x03\x07\xa1\x20\0\xff\x58\x04\x04\x02\x18\x08\0\xff\x01\x07LabBand\0\xb0\x07\x7f\0\xb0\x0a\x20\0\x90\x3c\x7f\x83\x60\x80\x3c\0\0\xff\x2f\0");
    let own = d.cmd(json!({"cmd": "bring.notes", "file": f}))["tracks"][0].clone();
    assert_eq!((&own["own"], &own["volume"], &own["pan"], &m["tracks"][0]["own"]), (&json!(true), &json!(127), &json!(32), &json!(false)));
    d.put("no.mid", b"hello");
    assert_eq!(d.no(json!({"cmd": "bring.notes", "file": "import/no.mid"})), "not_midi");
    // Report 0f850e4a: the start of the file tells that it has notes, not its name. Some programs put the notes into a RIFF file.
    let riff = |kind: &[u8], x: &[u8]| [b"RIFF".as_slice(), &(x.len() as u32 + 12).to_le_bytes(), kind, b"data", &(x.len() as u32).to_le_bytes(), x].concat();
    for (name, x, notes) in [("a", first.clone(), true), ("b.mp3", riff(b"RMID", &first), true), ("no.mid", b"hello".to_vec(), false), ("c.mid", vec![], false), ("d.mid", riff(b"WAVE", &first), false), ("e.mid", riff(b"RMID", b"hello"), true)] {
        let f = d.put(name, &x);
        assert_eq!(d.cmd(json!({"cmd": "bring.list", "file": f}))["midi"], notes, "{name}");
        if name == "e.mid" { assert_eq!(d.no(json!({"cmd": "bring.notes", "file": f})), "not_midi") } else if notes { assert_eq!(d.cmd(json!({"cmd": "bring.notes", "file": f}))["tracks"], m0["tracks"], "{name}") }
    }
    let mut dice = Dice(5);
    for k in 0..4000 { let mut x = if k < 2000 { first.clone() } else { b.clone() }; if k % 2 == 0 { x.truncate(x.len() * (k % 2000) / 2000) } for _ in 0..5 { if x.len() > 16 { let i = 14 + ((dice.next() + 1.0) * 0.5 * (x.len() - 15) as f32) as usize; x[i] = (dice.next() * 127.0) as i8 as u8 } } let _ = bring::midi(&x); }
}

#[test]
fn resampler_keeps_the_sound() {
    for rate in [44_100u32, 32_000, 22_050, 88_200, 96_000] {
        for hz in [50.0f64, 1_000.0, 9_000.0, 14_000.0] {
            if hz > rate as f64 * 0.45 { continue }
            let x: Vec<f32> = (0..rate).map(|i| ((i as f64 * hz * std::f64::consts::TAU / rate as f64).sin() * 0.5) as f32).collect();
            let y = resample::to_stereo_48k(&x, 1, rate);
            assert_eq!(y.len(), 96_000);
            let worst = (2_000..46_000).map(|i| (y[i * 2] as f64 - (i as f64 * hz * std::f64::consts::TAU / 48_000.0).sin() * 0.5).abs()).fold(0.0, f64::max);
            assert!(worst < 5e-6, "{rate} Hz, tone {hz}: {worst}");
        }
    }
}

#[test]
fn a_sound_on_the_disk_plays_like_one_in_memory() {
    let d = Desk::new();
    let x = band(48_000, 4.0).remove(2);
    let r = d.sound("x", &wav(&x, 48_000, 3, 32, |s| s.to_le_bytes().to_vec()));
    let got = d.play(&[&r], &|_| (V0, 0.5), 4.0);
    assert!(off(&x, &got).0 < -100.0);
    // Dropped sounds leave the phone. Other names stay.
    let clip = r["parts"][0]["clip"].as_str().unwrap().to_string();
    let file = d.dir.join(format!("clips/{clip}.wav"));
    assert!(file.exists());
    d.cmd(json!({"cmd": "session.set", "song": {"tracks": [], "beat": 0.5, "beats": 4, "master": V0, "end": 1.0}}));
    d.cmd(json!({"cmd": "bring.end", "drop": [clip, "take-1"]}));
    assert!(!file.exists());
    let _: &Path = &file;
}

/// Report 7f5d5c42: import is slow. On Android the core reads a WAV file of another app through its open file: the same sound as from a copy, and no for all that the decoder does better.
#[cfg(unix)]
#[test]
fn a_wav_file_comes_in_straight_from_the_other_app() {
    use std::os::fd::AsRawFd;
    let d = Desk::new();
    let x = band(44_100, 2.0).remove(1);
    let sound = |r: &Value| std::fs::read(d.dir.join(format!("clips/{}.wav", r["clip"].as_str().unwrap()))).unwrap();
    let take = |name: &str, bytes: &[u8]| {
        let file = d.put(name, bytes);
        let open = std::fs::File::open(d.dir.join(&file)).unwrap();
        let r = d.raw(json!({"cmd": "clip.import", "fd": open.as_raw_fd(), "name": "x"}));
        (file, r, open)
    };
    let float = |s: f32| s.to_le_bytes().to_vec();
    for (name, bytes) in [("16", wav16(&x, 44_100)), ("24", wav(&x, 22_050, 1, 24, |s| (((s * 8_388_608.0) as i32) << 8).to_le_bytes()[1..].to_vec())), ("32", wav(&x, 11_025, 1, 32, |s| ((s as f64 * 2_147_483_647.0) as i32).to_le_bytes().to_vec())), ("f32", wav(&x, 96_000, 3, 32, float))] {
        let (file, got, open) = take(name, &bytes);
        assert_eq!(got["ok"], true, "{name} {got}");
        let want = d.cmd(json!({"cmd": "clip.import", "path": d.dir.join(&file), "wav": true, "name": "x"}));
        assert_eq!(got["result"]["seconds"], want["seconds"]);
        assert!(sound(&got["result"]) == sound(&want), "{name}: another sound");
        // The connector's file stays open, and the song does not need it.
        assert!(open.metadata().is_ok());
        std::fs::remove_file(d.dir.join(file)).unwrap();
        assert!(!sound(&got["result"]).is_empty());
    }
    let good = wav16(&x, 44_100);
    let edit = |at: usize, v: &[u8]| { let mut b = good.clone(); b[at..at + v.len()].copy_from_slice(v); b };
    let kept = std::fs::read_dir(d.dir.join("clips")).unwrap().count();
    for (name, bytes) in [("cut", good[..good.len() / 2].to_vec()), ("adpcm", edit(20, &2u16.to_le_bytes())), ("rf64", edit(0, b"RF64")), ("three", edit(22, &3u16.to_le_bytes())), ("rate", edit(24, &1_000u32.to_le_bytes())),
        ("f64", wav(&x, 48_000, 3, 64, |s| (s as f64).to_le_bytes().to_vec())), ("8", wav(&x, 48_000, 1, 8, |s| vec![(s * 128.0 + 128.0) as u8])), ("no wav", b"ID3 and more bytes".to_vec())] {
        let (_, got, _open) = take(name, &bytes);
        assert_eq!((got["ok"].as_bool(), got["error"].as_str()), (Some(false), Some("not_wav")), "{name}");
    }
    // Over 2 GB (a file with a hole).
    let file = d.put("big", &edit(40, &2_200_000_000u32.to_le_bytes()));
    let open = std::fs::OpenOptions::new().write(true).read(true).open(d.dir.join(file)).unwrap();
    open.set_len(2_200_000_044).unwrap();
    assert_eq!(d.no(json!({"cmd": "clip.import", "fd": open.as_raw_fd(), "name": "x"})), "not_wav");
    assert_eq!(std::fs::read_dir(d.dir.join("clips")).unwrap().count(), kept);
}

/// Some recorders, and programs that write into a stream, leave the size of the sound at 0 or at its highest number. The sound goes to the end of the file then.
#[cfg(unix)]
#[test]
fn a_wav_file_without_a_size_opens() {
    use std::os::fd::AsRawFd;
    let d = Desk::new();
    let good = wav16(&band(48_000, 2.0).remove(1), 48_000);
    let edit = |size: u32| { let mut b = good.clone(); b[4..8].copy_from_slice(&size.to_le_bytes()); b[40..44].copy_from_slice(&size.to_le_bytes()); b };
    let bytes = |clip: &Value| std::fs::read(d.dir.join(format!("clips/{}.wav", clip.as_str().unwrap()))).unwrap();
    let want = bytes(&d.sound("good.wav", &good)["parts"][0]["clip"]);
    for size in [0, u32::MAX] {
        let r = d.sound("a.wav", &edit(size));
        assert!(r["seconds"] == 2.0 && bytes(&r["parts"][0]["clip"]) == want, "{size} {r}");
        let open = std::fs::File::open(d.dir.join(d.put("b.wav", &edit(size)))).unwrap();
        let r = d.cmd(json!({"cmd": "clip.import", "fd": open.as_raw_fd(), "name": "x"}));
        assert!(bytes(&r["clip"]) == want, "{size}, straight: {r}");
    }
    // A sound that is really empty, with the name of the song behind it.
    let mut none = good[..40].to_vec();
    none.extend(0u32.to_le_bytes()); none.extend(b"LIST"); none.extend(1_000u32.to_le_bytes()); none.extend([b'x'; 1_000]);
    for (name, bytes) in [("names", &none[..]), ("nothing", &none[..44])] { let file = d.put("none.wav", bytes); assert_eq!(d.no(json!({"cmd": "bring.sound", "file": file})), "empty_file", "{name}") }
}

/// "Import File": the connector has the file of the other app open, and in the folder `import` stands only an empty file with its name. No copy, the same answer.
#[cfg(unix)]
#[test]
fn a_file_of_another_app_needs_no_copy() {
    use std::os::fd::AsRawFd;
    let d = Desk::new();
    let bytes = |r: &Value| r["parts"].as_array().unwrap().iter().map(|p| std::fs::read(d.dir.join(format!("clips/{}.wav", p["clip"].as_str().unwrap()))).unwrap()).collect::<Vec<_>>();
    let x = band(44_100, 2.0).remove(1);
    // A loop tells its tempo behind the sound.
    let mut song = wav16(&x, 44_100);
    song.extend(b"acid"); song.extend(24u32.to_le_bytes()); song.extend([0; 20]); song.extend(93.0f32.to_le_bytes());
    let file = |name: &str, all: &[u8]| { let to = d.dir.join(name); std::fs::write(&to, all).unwrap(); std::fs::File::open(to).unwrap() };
    for whole in [true, false] {
        let want = d.cmd(json!({"cmd": "bring.sound", "file": d.put("copy.wav", &song), "whole": whole}));
        let (open, place) = (file("other.wav", &song), d.put("place.wav", b""));
        assert_eq!(d.cmd(json!({"cmd": "bring.list", "file": place}))["zip"], false);
        let got = d.cmd(json!({"cmd": "bring.sound", "file": place, "whole": whole, "fd": open.as_raw_fd()}));
        assert_eq!((&got["seconds"], &got["tempo"], &got["peak"], &got["stereo"]), (&want["seconds"], &json!(93.0), &want["peak"], &want["stereo"]));
        assert!(bytes(&got) == bytes(&want), "another sound");
        assert!(!d.dir.join(&place).exists() && d.dir.join("other.wav").exists(), "only the empty file goes");
    }
    // What the core does not take keeps its place: the connector makes the copy now.
    let (open, place) = (file("other.wav", &wav(&x, 48_000, 1, 8, |s| vec![(s * 128.0 + 128.0) as u8])), d.put("place.wav", b""));
    assert_eq!(d.no(json!({"cmd": "bring.sound", "file": place, "fd": open.as_raw_fd()})), "not_wav");
    assert!(d.dir.join(&place).exists());
}

/// Broken WAV files must not bring silence or a page that waits for ever: the first part `data` is the sound, whatever stands behind it.
#[cfg(unix)]
#[test]
fn a_wav_file_with_a_strange_end_is_the_same_sound() {
    use std::os::fd::AsRawFd;
    let d = Desk::new();
    let x = band(48_000, 2.0).remove(1);
    let both = |name: &str, bytes: &[u8]| {
        let file = d.put(name, bytes);
        let open = std::fs::File::open(d.dir.join(&file)).unwrap();
        let clock = std::time::Instant::now();
        let straight = d.raw(json!({"cmd": "clip.import", "fd": open.as_raw_fd(), "name": "x"}));
        assert!(clock.elapsed().as_millis() < 1_000, "{name}: {:?}", clock.elapsed());
        (straight, d.raw(json!({"cmd": "clip.import", "path": d.dir.join(&file), "wav": true, "name": "x"})))
    };
    let good = wav16(&x, 48_000);
    let more = |tail: &[u8]| [&good[..], tail].concat();
    let silent = [&b"data"[..], &4_000u32.to_le_bytes(), &[0; 4_000]].concat();
    for (name, bytes) in [("two sounds", more(&silent)), ("an empty one", more(b"data\0\0\0\0"))] {
        let (a, b) = both(name, &bytes);
        assert_eq!((&a["result"]["seconds"], &b["result"]["seconds"]), (&json!(2.0), &json!(2.0)), "{name} {a} {b}");
    }
    // Zeros look like empty parts of 8 bytes, and the core read them one by one.
    let file = d.put("zeros", &good);
    let open = std::fs::OpenOptions::new().write(true).read(true).open(d.dir.join(file)).unwrap();
    open.set_len(100_000_000).unwrap();
    let clock = std::time::Instant::now();
    assert_eq!(d.cmd(json!({"cmd": "clip.import", "fd": open.as_raw_fd(), "name": "x"}))["seconds"], 2.0);
    assert!(clock.elapsed().as_millis() < 1_000, "zeros: {:?}", clock.elapsed());
    // A size of nearly 2^64 sent the search back to the same place, for ever.
    let mut long = good.clone();
    long[40..44].copy_from_slice(&u32::MAX.to_le_bytes());
    long.splice(12..12, [&b"ds64"[..], &28u32.to_le_bytes(), &[0; 8], &(u64::MAX - 7).to_le_bytes(), &[0; 12]].concat());
    let (a, b) = both("long", &long);
    assert_eq!((&a["error"], &b["result"]["seconds"]), (&json!("not_wav"), &json!(2.0)));
}

/// Whole numbers with the name of floats: the sound is noise, but the next sound of the track must be there.
#[test]
fn broken_floats_do_not_make_the_track_silent() {
    let d = Desk::new();
    let huge: Sound = (0..48_000).map(|i| [if i % 50 < 25 { 3e38 } else { -3e38 }; 2]).collect();
    let get = |name: &str, bytes: &[u8]| d.cmd(json!({"cmd": "clip.import", "path": d.dir.join(d.put(name, bytes)), "wav": true, "name": "x"}));
    let bad = get("huge", &wav(&huge, 48_000, 3, 32, |s| s.to_le_bytes().to_vec()));
    let ok = get("ok", &wav16(&band(48_000, 2.0)[1], 48_000));
    let fx = json!([{"name": "Studio Reverb", "on": true, "v": [50.0, 90.0, 50.0]}]);
    d.cmd(json!({"cmd": "session.set", "song": {"tracks": [{"id": "a", "vol": V0, "pan": 0.5, "sound": null, "fx": fx, "audio": [{"clip": bad["clip"], "at": 0, "dur": 1}, {"clip": ok["clip"], "at": 6, "dur": 2}]}], "beat": 0.5, "beats": 4, "master": V0, "end": 8}}));
    let b = std::fs::read(d.cmd(json!({"cmd": "export.render", "name": "Test"}))["path"].as_str().unwrap()).unwrap();
    let top = b[44 + 6 * 48_000 * 6..].chunks_exact(3).map(|f| (i32::from_le_bytes([0, f[0], f[1], f[2]]) >> 8).abs()).max().unwrap();
    assert!(top > 100_000, "the track is silent after broken numbers: {top}");
}
