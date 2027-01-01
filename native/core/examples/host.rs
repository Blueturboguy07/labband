//! A phone for tests: the real core with a made-up microphone and a recorded loudspeaker, in real time.
//! One request per line on stdin, one answer per line on stdout, both start with a number: `7 {"cmd":"state.get"}`.
//! BLOCK=4096 = a phone that asks for so many frames at once (256 without it).
//! The packs of the real instruments come from native/sounds (SOUNDS=folder for another place), and their cache is in the folder of the songs.
//! `7 POLL` = live values. `7 HEAR 2.5 out.wav` = the last 2.5 s of the loudspeaker: level in dB, pitch, WAV file.
//! `7 MIC off|sing|loop|FILE.wav` = what the microphone hears. `loop` = the loudspeaker, 1024 frames late and quieter. `loop 5.2` = so many seconds later: a person sings it back.
use serde_json::json;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::{atomic::{AtomicBool, AtomicUsize, Ordering::*}, mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use studio_core::{wav, Engine};

fn say(id: &str, text: &str) { let mut o = std::io::stdout().lock(); let _ = writeln!(o, "{id} {text}"); let _ = o.flush(); }

/// A voice that sings a small tune in A minor, a bit out of tune, with gaps between the words.
fn sing() -> Vec<f32> {
    let tune = [(57, 0.5), (60, 0.5), (64, 0.75), (62, 0.25), (60, 0.5), (57, 1.0), (-1, 0.5), (59, 0.5), (60, 0.5), (55, 1.0), (57, 1.5), (-1, 0.5)];
    let (mut out, mut phase) = (vec![], 0.0f64);
    for (note, len) in tune {
        let n = (len * 48_000.0) as usize;
        for i in 0..n {
            if note < 0 { out.push(0.0); continue }
            let t = i as f64 / 48_000.0;
            let off = 0.3 + 0.12 * (t * 34.0).sin();
            phase += 440.0 * ((note as f64 + off - 69.0) / 12.0).exp2() / 48_000.0;
            let env = (t * 40.0).min(1.0).min((len - t) * 25.0).max(0.0);
            out.push(((1..=8).map(|k| (phase * k as f64 * std::f64::consts::TAU).sin() / (k as f64).powf(1.3)).sum::<f64>() * 0.16 * env) as f32);
        }
    }
    out
}

fn main() {
    let dir = PathBuf::from(std::env::args().nth(1).expect("folder"));
    std::fs::create_dir_all(&dir).unwrap();
    let engine = Arc::new(Engine::open(&dir).unwrap());
    let mic = Arc::new(Mutex::new(sing()));
    let heard = Arc::new(Mutex::new(Vec::<f32>::new()));
    let run = Arc::new(AtomicBool::new(true));
    let (looped, later) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicUsize::new(0)));
    let audio = { let (engine, mic, heard, run, looped, later) = (engine.clone(), mic.clone(), heard.clone(), run.clone(), looped.clone(), later.clone()); std::thread::spawn(move || {
        let n = std::env::var("BLOCK").ok().and_then(|x| x.parse().ok()).unwrap_or(256usize);
        let (mut input, mut output) = (vec![0.0f32; n], vec![0.0f32; n * 2]);
        let (start, mut frame) = (Instant::now(), 0usize);
        while run.load(Relaxed) {
            { let m = mic.lock().unwrap(); for (i, x) in input.iter_mut().enumerate() { *x = if m.is_empty() { 0.0 } else { m[(frame + i) % m.len()] } } }
            if looped.load(Relaxed) { let (h, later) = (heard.lock().unwrap(), later.load(Relaxed)); let at = h.len().saturating_sub(2048 + later); for (i, x) in input.iter_mut().enumerate() { *x = h.get(at + i * 2).copied().unwrap_or(0.0) * if later > 0 { 2.0 } else { 0.3 } } }
            // The clock of the browser is `performance.timeOrigin + performance.now()`. The newest frame of the block is heard now.
            engine.shared.clock.store(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos() as i64 - n as i64 * 1_000_000_000 / 48_000, Relaxed);
            engine.process(Some(&input), &mut output);
            { let mut h = heard.lock().unwrap(); h.extend_from_slice(&output); let extra = h.len().saturating_sub(48_000 * 2 * 120); if extra > 48_000 * 20 { h.drain(..extra); } }
            frame += n;
            let due = start + Duration::from_secs_f64(frame as f64 / 48_000.0);
            if let Some(d) = due.checked_duration_since(Instant::now()) { std::thread::sleep(d) }
        }
    }) };
    let sounds = std::env::var("SOUNDS").map_or_else(|_| Path::new(env!("CARGO_MANIFEST_DIR")).join("../sounds"), PathBuf::from);
    engine.command(&json!({"cmd": "sounds.set", "dir": sounds, "cache": dir.join("cache")}).to_string());
    engine.command(r#"{"cmd":"route.set","name":"Speaker","headphones":false,"bluetooth":false,"latencyMs":0}"#);
    let (tx, rx) = mpsc::channel::<(String, String)>();
    let worker = { let engine = engine.clone(); std::thread::spawn(move || for (id, text) in rx {
        // As on Android: a file that comes in has a thread of its own.
        if text.contains(r#""cmd":"bring.sound""#) || text.contains(r#""cmd":"clip.import""#) || text.contains(r#""cmd":"clip.hits""#) { let engine = engine.clone(); std::thread::spawn(move || say(&id, &engine.command(&text))); } else { say(&id, &engine.command(&text)) }
    }) };
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let Some((id, text)) = line.split_once(' ') else { continue };
        let word: Vec<&str> = text.split(' ').collect();
        match word[0] {
            "POLL" => say(id, &engine.poll()),
            "HEAR" => {
                let n = (word.get(1).and_then(|s| s.parse::<f64>().ok()).unwrap_or(1.0) * 48_000.0) as usize * 2;
                let h = heard.lock().unwrap(); let part = h[h.len().saturating_sub(n)..].to_vec(); drop(h);
                let rms = (part.iter().map(|x| x * x).sum::<f32>() / part.len().max(1) as f32).sqrt();
                let peak = part.iter().fold(0.0f32, |a, x| a.max(x.abs()));
                if let Some(path) = word.get(2) { let mut w = wav::Pcm24Writer::create(Path::new(path), 2).unwrap(); for x in &part { w.push(*x).unwrap() } w.finish().unwrap(); }
                say(id, &json!({"rmsDb": (20.0 * rms.max(1e-6).log10() * 10.0).round() / 10.0, "peak": (peak * 1000.0).round() / 1000.0, "seconds": part.len() as f64 / 96_000.0}).to_string());
            }
            "MIC" => {
                later.store((word.get(2).and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0) * 48_000.0) as usize * 2, Relaxed);
                looped.store(word.get(1) == Some(&"loop"), Relaxed);
                let new = match word.get(1).copied().unwrap_or("off") { "off" | "loop" => vec![], "sing" => sing(), f => match wav::read_float(Path::new(f)) { Ok((a, c)) => a.chunks(c as usize).map(|x| x.iter().sum::<f32>() / c as f32).collect(), Err(_) => { say(id, "null"); continue } } };
                *mic.lock().unwrap() = new; say(id, "true");
            }
            _ => { let _ = tx.send((id.into(), text.into())); }
        }
    }
    drop(tx);
    let _ = worker.join();
    run.store(false, Relaxed);
    let _ = audio.join();
}
