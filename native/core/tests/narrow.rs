//! Phones with 32 bits (report 1771b69c): the app has at most 4 GB of addresses, and lengths have 32 bits.
//! On a computer with 64 bits these tests always pass. Run them for `thumbv7neon-unknown-linux-gnueabihf` with qemu-arm.
use serde_json::{json, Value};
use studio_core::{bring, wav::FloatWriter, Engine};

#[test]
fn many_long_takes_one_after_the_other() {
    let dir = std::env::temp_dir().join(format!("studio-narrow-{}", std::process::id()));
    let engine = Engine::open(&dir).unwrap();
    let cmd = |v: Value| { let r: Value = serde_json::from_str(&engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{v} -> {r}") };
    // 45 takes of 9 minutes: 4.5 GB together. The files have holes, so they need almost no room on the disk.
    for k in 0..45 {
        let path = dir.join(format!("clips/take-{k}.wav"));
        FloatWriter::create(&path, 1).unwrap().write(&[0.5; 48_000]).unwrap();
        std::fs::OpenOptions::new().write(true).open(&path).unwrap().set_len(44 + (100 << 20)).unwrap();
        cmd(json!({"cmd": "session.set", "song": {"tracks": [{"id": "a", "vol": 0.7, "pan": 0.5, "sound": null, "audio": [{"clip": format!("take-{k}"), "at": 0, "dur": 500}]}], "beat": 0.5, "beats": 4, "master": 0.7, "end": 500}}));
        cmd(json!({"cmd": "transport.play", "at": 0}));
        let mut out = vec![0.0f32; 960];
        for _ in 0..20 { engine.process(None, &mut out) }
        assert!(out.iter().fold(0.0f32, |m, s| m.max(s.abs())) > 0.1, "take {k} is silent");
        cmd(json!({"cmd": "transport.stop"}));
    }
    drop(engine);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_midi_file_with_wrong_lengths_ends() {
    // With 32 bits this length leads from the end of the part back to its start.
    assert!(bring::midi(b"MThd\0\0\0\x06\0\x01\0\x01\x01\xe0MTrk\xff\xff\xff\xf8\0\xff\x2f\0").is_ok());
}
