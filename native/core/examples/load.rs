//! How much of the time of one block the core needs with a big song.
//! `load FOLDER_WITH_WAVES [OUT_FOLDER]`: 12 tracks, 11 of them with a chain of 8 effects. 16-bit WAV, 44.1 or 48 kHz.
//! `x8` = the same on a cheap phone (Cortex-A53/A55, 2 GHz), which is about 8 times slower than an Apple M processor.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Instant;
use studio_core::{fx, Engine};

fn wave(path: &Path) -> (Vec<f32>, u32, u16) {
    let b = std::fs::read(path).unwrap();
    let (mut at, mut rate, mut ch) = (12, 44_100, 1);
    let int = |i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    while &b[at..at + 4] != b"data" { if &b[at..at + 4] == b"fmt " { ch = u16::from_le_bytes([b[at + 10], b[at + 11]]); rate = int(at + 12) } at += 8 + int(at + 4) as usize }
    (b[at + 8..at + 8 + int(at + 4) as usize].chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]]) as f32 / 32_768.0).collect(), rate, ch)
}
/// Length of the song.
const SECONDS: f64 = 20.0;
fn chain() -> Vec<(&'static str, Vec<f64>)> {
    vec![("DIGI Comp", vec![1.0, 69.0, -25.3, 4.0, 6.0]), ("Dimension B", vec![3.0]), ("Noise Gate", vec![5.0, 200.0, -24.5]), ("DeEsser", vec![14_000.0, -20.7]), ("EQ3-M", vec![0.0, 0.0, 19.9, 2000.0]),
        ("D-Delay", vec![0.011, 15.0, 500.0, 2000.0, 70.0, 13.0, 0.0]), ("Studio Reverb", vec![15.0, 50.0, 50.0]), ("Graphic EQ", vec![0.0; 8])]
}
fn main() {
    let from = PathBuf::from(std::env::args().nth(1).expect("folder with waves"));
    let dir = std::env::args().nth(2).map_or_else(|| std::env::temp_dir().join(format!("load-{}", std::process::id())), PathBuf::from);
    std::fs::create_dir_all(&dir).unwrap();
    let engine = Engine::open(&dir).unwrap();
    let say = |v: Value| -> Value { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() };
    let mut files: Vec<PathBuf> = std::fs::read_dir(&from).unwrap().map(|e| e.unwrap().path()).filter(|p| p.extension().is_some_and(|e| e == "wav")).collect();
    files.sort_by_key(|f| (!f.to_string_lossy().contains("Beat"), f.clone()));
    let clips: Vec<String> = files.iter().map(|f| {
        let (a, rate, ch) = wave(f); let raw = dir.join("in.f32");
        std::fs::write(&raw, a.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        say(json!({"cmd": "clip.import", "path": raw, "rate": rate, "channels": ch, "name": f.file_stem().unwrap().to_string_lossy()}))["clip"].as_str().unwrap().into()
    }).collect();
    let fxs = json!(chain().iter().map(|(n, v)| json!({"name": n, "v": v})).collect::<Vec<_>>());
    // Four settings on lines: from one end of the slider to the other in `way` seconds, and back.
    let moving = |way: f64| {
        let points = json!((0..=(SECONDS / way) as usize).map(|k| json!([k as f64 * way, k % 2])).collect::<Vec<_>>());
        let (mut f, line) = (fxs.clone(), |i: usize, min: f64, max: f64, log: bool| json!([{"i": i, "min": min, "max": max, "log": log, "points": points}]));
        f[0]["auto"] = line(2, -60.0, 0.0, false); f[4]["auto"] = line(3, 100.0, 8000.0, true); f[6]["auto"] = line(0, 0.0, 100.0, false); f[7]["auto"] = line(0, -15.0, 15.0, false); f
    };
    let song_of = |fxs: &Value, tracks: usize, tuned: usize, silent: &dyn Fn(usize) -> bool| {
        let t: Vec<Value> = (0..tracks).map(|i| json!({"id": format!("t{i}"), "vol": 0.6, "pan": 0.5, "sound": null, "silent": silent(i), "fx": if i == 0 { json!([]) } else { fxs.clone() },
            "pitch": if i > 0 && i <= tuned { json!({"key": 0, "scale": "Major", "amount": 1, "effect": "Classic", "harmony": 1}) } else { Value::Null },
            "audio": [{"clip": clips[if i == 0 { 0 } else { 1 + (i - 1) % (clips.len() - 1) }], "at": 0, "dur": SECONDS}]})).collect();
        say(json!({"cmd": "session.set", "song": {"tracks": t, "beat": 0.5, "beats": 4, "master": 0.70795, "end": SECONDS}}));
    };
    let song = |tracks: usize, tuned: usize, silent: &dyn Fn(usize) -> bool| song_of(&fxs, tracks, tuned, silent);
    let play = |name: &str, block: usize| {
        let mut best: Option<(f64, f64, f64)> = None;
        for _ in 0..3 { // other programs can slow one round down
            say(json!({"cmd": "transport.play", "at": 0}));
            let (mic, mut out) = (vec![0.0f32; block], vec![0.0f32; block * 2]);
            let mut t: Vec<f64> = (0..48_000 * 20 / block).map(|_| { let s = Instant::now(); engine.process(Some(&mic), &mut out); s.elapsed().as_secs_f64() / (block as f64 / 48_000.0) * 100.0 }).collect();
            say(json!({"cmd": "transport.stop"}));
            let mean = t.iter().sum::<f64>() / t.len() as f64;
            t.sort_by(f64::total_cmp);
            if best.is_none_or(|b| mean < b.0) { best = Some((mean, t[t.len() * 99 / 100], t[t.len() - 1])) }
        }
        let (m, p, x) = best.unwrap();
        println!("{name}, block {block}: mean {m:.1} %, 99 of 100 blocks under {p:.1} %, worst {x:.1} %; x8: mean {:.0} %, 99 of 100 {:.0} %", m * 8.0, p * 8.0);
    };
    // 1. Every effect alone, with the first voice.
    let (a, _, ch) = wave(&files[1]);
    for (n, v) in chain() {
        let mut vals = [0.0f32; fx::VALS]; for (a, b) in vals.iter_mut().zip(&v) { *a = *b as f32 }
        let mut f = fx::make(n).unwrap(); f.set(&vals);
        let secs = 20;
        let mut best = f64::MAX;
        for _ in 0..3 {
            let mut sum = 0.0;
            for b in a[..(48_000 * secs * ch as usize).min(a.len())].chunks_exact(128 * ch as usize) { let mut l: [f32; 128] = std::array::from_fn(|i| b[i * ch as usize]); let mut r = l; let t = Instant::now(); f.run(&mut l, &mut r); sum += t.elapsed().as_secs_f64(); std::hint::black_box((&l, &r)); }
            best = best.min(sum / secs as f64 * 100.0);
        }
        println!("{n}: {best:.3} % for each track; x8 and 11 tracks: {:.1} %", best * 88.0);
    }
    // 2. The whole song.
    song(12, 0, &|_| false);
    for block in [96, 192, 960] { play("12 tracks", block) }
    let r = say(json!({"cmd": "export.render", "name": "A"})); println!("export {}", r["path"]);
    // The same with 4 settings on lines on each of the 11 tracks: flat, slow and fast.
    for way in [1e4, 8.0, 2.0, 0.25] { song_of(&moving(way), 12, 0, &|_| false); play(&format!("12 tracks, 4 lines, {way} s for the whole way"), 192) }
    song(8, 0, &|i| i % 2 == 1);
    play("8 tracks, 4 silent", 192);
    let r = say(json!({"cmd": "export.render", "name": "B"})); println!("export {}", r["path"]);
    // 3. The same with AutoPitch on the voices.
    song(12, 11, &|_| false);
    play("12 tracks, 11 with AutoPitch", 192);
    let (mut out, mut worst) = (vec![0.0f32; 384], vec![]);
    say(json!({"cmd": "transport.play", "at": 0}));
    for k in 0..9 { say(json!({"cmd": "transport.seek", "at": 2.0 + k as f64})); let t = Instant::now(); engine.process(None, &mut out); worst.push(t.elapsed().as_secs_f64() * 1000.0); for _ in 0..50 { engine.process(None, &mut out) } }
    worst.sort_by(f64::total_cmp); println!("the first block after a jump: {:.2} ms; x8: {:.0} ms", worst[4], worst[4] * 8.0);
    let r = say(json!({"cmd": "export.render", "name": "C"})); println!("export {}", r["path"]);
    song(0, 0, &|_| false);
    play("no tracks", 192);
    // 3. The same songs with the finished sounds of their tracks (print.rs). The disk needs up to 8 MB for each track.
    let ready = |name: &str| {
        let t = Instant::now(); say(json!({"cmd": "print.state", "now": true}));
        loop { let p = say(json!({"cmd": "print.state"})); if p["waiting"] == 0 { println!("{name}: {} tracks ready in {:.1} s, refused {}", p["used"], t.elapsed().as_secs_f64(), p["refused"]); break } std::thread::sleep(std::time::Duration::from_millis(50)) }
    };
    song(12, 0, &|_| false); ready("12 tracks"); play("12 tracks, finished sounds", 192);
    song(12, 11, &|_| false); ready("12 tracks, 11 with AutoPitch"); play("12 tracks, 11 with AutoPitch, finished sounds", 192);
}
