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

/// Report 14cc5e36. The question of the page is for one Bluetooth device: another one can be a loudspeaker, and then the microphone howls.
#[test]
fn monitoring_belongs_to_one_bluetooth_device() {
    let dir = std::env::temp_dir().join(format!("studio-radio-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let engine = Engine::open(&dir).unwrap();
    let raw = |v: Value| -> Value { serde_json::from_str(&engine.command(&v.to_string())).unwrap() };
    let on = |port: &str| raw(json!({"cmd": "monitor.set", "on": true, "port": port}))["error"].clone();
    let hears = || { engine.process(None, &mut [0.0; 192]); raw(json!({"cmd": "state.get"}))["state"]["monitor"].clone() };
    // `kind`: what the phone says about the device.
    let route = |kind: &str, port: &str, ms: f64| raw(json!({"cmd": "route.set", "name": format!("{kind} {port}"), "port": port, "headphones": kind != "phone", "bluetooth": kind == "bluetooth" || kind == "box", "speaker": kind == "box", "latencyMs": ms}));
    for (from, to, stays) in [
        (("wired", "a"), ("bluetooth", "b"), false), (("wired", "a"), ("phone", "p"), false), (("wired", "a"), ("wired", "c"), true),
        (("bluetooth", "b"), ("bluetooth", "b"), true), (("bluetooth", "b"), ("bluetooth", "c"), false), (("bluetooth", "b"), ("phone", "p"), false), (("bluetooth", "b"), ("wired", "a"), false),
        (("bluetooth", "b"), ("box", "b"), false), // the person allowed the class of the device later
    ] {
        route(from.0, from.1, 20.0);
        assert_eq!(on(from.1), Value::Null, "{from:?}");
        assert_eq!(hears(), true, "{from:?}");
        route(to.0, to.1, 180.0);
        assert_eq!(hears(), stays, "{from:?} to {to:?}");
        raw(json!({"cmd": "monitor.set", "on": false}));
    }
    route("bluetooth", "b", 20.0);
    assert_eq!(on("a"), "monitor_bluetooth", "the page asked about another device");
    assert_eq!(raw(json!({"cmd": "monitor.set", "on": true}))["error"], "monitor_bluetooth", "nobody asked");
    route("box", "b", 20.0);
    assert_eq!(on("b"), "monitor_needs_headphones");
    route("phone", "p", 20.0);
    assert_eq!(on("p"), "monitor_needs_headphones");
    assert_eq!(hears(), false);
    let _ = std::fs::remove_dir_all(&dir);
}

/// With Bluetooth the blocks come in groups of up to 85 ms and more. The player hears the whole voice beside the song, and the take does not change with the switch.
#[test]
fn a_take_is_the_same_with_monitoring() {
    let voice = |k: usize| (k as f32 * 0.02).sin() * 0.1;
    let n = 60_000;
    // Gives what the headphones play from the start of the song on, and the frame of this start.
    let run = |monitor: bool, bluetooth: bool| {
        let dir = std::env::temp_dir().join(format!("studio-same-{}-{monitor}-{bluetooth}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let engine = Engine::open(&dir).unwrap();
        let cmd = |v: Value| { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} {r}"); r["result"].clone() };
        // The song: notes of another track.
        cmd(json!({"cmd": "session.set", "song": {"tracks": [{"id": "v", "vol": 0.7}, {"id": "k", "vol": 0.3, "sound": {"k": "keys", "inst": "Studio Grand"}, "hits": [[0.0, 1.0, 57, 0.5], [1.0, 1.0, 62, 0.5]]}], "armed": "v", "beat": 0.5, "beats": 4, "master": 0.7, "end": 10.0}}));
        cmd(json!({"cmd": "route.set", "headphones": true, "bluetooth": bluetooth, "name": "x", "port": "x", "latencyMs": 240.0}));
        cmd(json!({"cmd": "monitor.set", "on": monitor, "port": "x"}));
        let stop = AtomicBool::new(false);
        std::thread::scope(|s| {
            let phone = s.spawn(|| {
                let (mut at, mut start, mut heard) = (0usize, 0usize, Vec::<f32>::new());
                while !stop.load(Relaxed) {
                    for len in if bluetooth { vec![960, 960, 960, 960, 4096, 5760, 96] } else { vec![96; 144] } {
                        let input: Vec<f32> = (0..len).map(|i| voice(at + i)).collect();
                        let mut out = vec![0.0; len * 2];
                        engine.process(Some(&input), &mut out);
                        at += len;
                        heard.extend(out.iter().step_by(2));
                        if start == 0 { let now: Value = serde_json::from_str(&engine.poll()).unwrap(); if now["playing"] == true { start = at - (now["position"].as_f64().unwrap() * 48_000.0).round() as usize } }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(2));
                }
                (heard, start)
            });
            std::thread::sleep(std::time::Duration::from_millis(50));
            cmd(json!({"cmd": "record.start", "track": "v", "at": 0}));
            std::thread::sleep(std::time::Duration::from_millis(200));
            let clip = cmd(json!({"cmd": "record.stop"}))["clip"].as_str().unwrap().to_string();
            stop.store(true, Relaxed);
            let (heard, start) = phone.join().unwrap();
            let (take, _) = wav::read_float(&dir.join("clips").join(format!("{clip}.wav"))).unwrap();
            let _ = std::fs::remove_dir_all(&dir);
            assert!(start > 2_000 && take.len() > n, "{start} {}", take.len());
            // The voice that belongs to the first beat is here 240 ms after it.
            let off = (0..n).map(|i| (take[i] - voice(start + 11_520 + i)).abs()).fold(0.0, f32::max);
            assert!(off < 1e-5, "the take has each sample of the voice at its place, monitoring {monitor}: {off}");
            (heard[start..start + n].to_vec(), start)
        })
    };
    for bluetooth in [true, false] {
        let ((with, start), (song, _)) = (run(true, bluetooth), run(false, bluetooth));
        // What the switch adds to the song is the voice itself, each sample of it.
        let own: Vec<f32> = with.iter().zip(&song).map(|(a, b)| a - b).collect();
        let gain = (0..n).map(|k| own[k] * voice(start + k)).sum::<f32>() / (0..n).map(|k| voice(start + k).powi(2)).sum::<f32>();
        let worst = (0..n).map(|k| (own[k] - gain * voice(start + k)).abs()).fold(0.0, f32::max);
        assert!(gain > 0.2 && song.iter().any(|x| x.abs() > 0.01), "the player hears the voice ({gain}) and the song");
        assert!(worst < 0.002, "no hole and no click: {worst}");
    }
}
