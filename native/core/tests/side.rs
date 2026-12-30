//! A microphone with two sides gives a stereo take. All others give a take with one side, as always.
use serde_json::{json, Value};
use std::sync::{atomic::{AtomicBool, Ordering::*}, Arc};
use studio_core::{wav, Engine};

#[test]
fn a_take_has_the_sides_of_the_microphone() {
    let dir = std::env::temp_dir().join(format!("studio-side-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let engine = Arc::new(Engine::open(&dir).unwrap());
    let (run, two) = (Arc::new(AtomicBool::new(true)), Arc::new(AtomicBool::new(false)));
    let (e, r, t) = (engine.clone(), run.clone(), two.clone());
    // The left side has the number of the frame, the right side the same number under 0.
    let phone = std::thread::spawn(move || {
        let (mut n, mut heard) = (0usize, 0.0f32);
        while r.load(Relaxed) {
            let len = [192, 64, 300][n % 3];
            let left: Vec<f32> = (0..len).map(|i| ((n * 300 + i) % 1000) as f32 / 1000.0 + 0.001).collect();
            let right: Vec<f32> = left.iter().map(|x| -x).collect();
            let mut out = vec![0.0; len * 2];
            if t.load(Relaxed) { e.right(&right) }
            e.process(Some(&left), &mut out);
            for f in out.chunks(2) { heard = heard.max((f[0] - f[1]).abs()) }
            n += 1;
            std::thread::sleep(std::time::Duration::from_micros(500));
        }
        heard
    });
    let cmd = |v: Value| { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} {r}"); r["result"].clone() };
    cmd(json!({"cmd": "session.set", "song": {"tracks": [{"id": "v", "vol": 0.7}], "armed": "v", "beat": 0.5, "beats": 4, "master": 0.7, "end": 10.0}}));
    cmd(json!({"cmd": "route.set", "headphones": true, "bluetooth": false, "name": "Wired"}));
    let take = |sides: u16| {
        std::thread::sleep(std::time::Duration::from_millis(30));
        cmd(json!({"cmd": "record.start", "track": "v", "at": 0}));
        std::thread::sleep(std::time::Duration::from_millis(400));
        let wave = cmd(json!({"cmd": "record.wave"}));
        let r = cmd(json!({"cmd": "record.stop"}));
        let (x, ch) = wav::read_float(&dir.join("clips").join(format!("{}.wav", r["clip"].as_str().unwrap()))).unwrap();
        assert_eq!(ch, sides);
        assert!((r["seconds"].as_f64().unwrap() - x.len() as f64 / sides as f64 / 48_000.0).abs() < 1e-6);
        // Two numbers in base64 for each 5 ms, also of a take with two sides.
        let parts = wave.as_str().unwrap().trim_end_matches('=').len() * 3 / 4 / 2;
        assert!(parts > 20 && parts as f64 <= r["seconds"].as_f64().unwrap() * 200.0 + 1.0, "{parts} {r}");
        x
    };
    assert!(take(1).iter().all(|x| *x > 0.0));
    two.store(true, Relaxed);
    let x = take(2);
    assert!(x.chunks_exact(2).all(|f| f[0] > 0.0 && f[1] == -f[0]), "left and right stay together");
    // The player hears both sides.
    cmd(json!({"cmd": "monitor.set", "on": true}));
    std::thread::sleep(std::time::Duration::from_millis(100));
    run.store(false, Relaxed);
    assert!(phone.join().unwrap() > 0.1);
    let _ = std::fs::remove_dir_all(&dir);
}
