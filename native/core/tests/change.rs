//! Another instrument while the old one sounds: no fault, no crack, and the next note sounds. All pairs, with a finger, a note of the song and a note that ends.
use serde_json::{json, Value};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::Ordering::*;
use studio_core::{bits::{Bq, Shape}, Engine};

/// A block of the phone: 4 ms.
const BLOCK: usize = 192;
struct Item { name: String, sound: Value, note: i32, /** Its loudest sample, also in the first 100 ms, and its loudest part over 5 kHz after the attack. */ top: f32, soon: f32, high: f32 }
struct Desk { engine: Engine, dir: std::path::PathBuf, /** What the loudspeaker played: left and right. */ out: Vec<[f32; 2]> }
impl Desk {
    fn new() -> Self { let dir = std::env::temp_dir().join(format!("studio-turn-{}", std::process::id())); let _ = std::fs::remove_dir_all(&dir); Self { engine: Engine::open(&dir).unwrap(), dir, out: vec![] } }
    fn say(&self, v: Value) -> Value { let r: Value = serde_json::from_str(&self.engine.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() }
    /// `all` are silent tracks, so that no sound is made two times.
    fn song(&self, i: Option<(&Item, bool)>, all: &[Item]) {
        let mut t: Vec<Value> = all.iter().filter(|x| x.sound["k"] != "keys").map(|x| json!({"id": format!("s {}", x.name), "sound": x.sound, "silent": true})).collect();
        if let Some((i, hit)) = i { t.push(json!({"id": "t", "vol": 0.5, "pan": 0.5, "sound": i.sound, "silent": false, "hits": if hit { json!([[0.0, 2.0, i.note, 0.8]]) } else { json!([]) }})) }
        self.say(json!({"cmd": "session.set", "song": {"tracks": t, "beat": 0.5, "beats": 4, "master": 0.7, "end": 5.0}}));
    }
    /// False = the audio part had a fault. Then the phone is silent until the next command (see ffi.rs).
    fn hear(&mut self, blocks: usize) -> bool {
        for _ in 0..blocks {
            let mut o = [0.0f32; BLOCK * 2];
            if !self.engine.shared.panicked.load(Acquire) && catch_unwind(AssertUnwindSafe(|| self.engine.process(None, &mut o))).is_err() { self.engine.shared.panicked.store(true, Release) }
            self.out.extend(o.chunks(2).map(|x| [x[0], x[1]]));
        }
        !self.engine.shared.panicked.load(Acquire)
    }
    /// The phone is late: nobody hears these blocks.
    fn late(&mut self, blocks: usize) -> bool {
        for _ in 0..blocks {
            if !self.engine.shared.panicked.load(Acquire) && catch_unwind(AssertUnwindSafe(|| self.engine.hear(&[0.0; BLOCK]))).is_err() { self.engine.shared.panicked.store(true, Release) }
            self.out.extend([[0.0; 2]; BLOCK]);
        }
        !self.engine.shared.panicked.load(Acquire)
    }
    fn touch(&self, note: i32, vel: f32) { self.say(json!({"cmd": "live.touch", "track": "t", "note": note, "vel": vel})); }
    fn play(&self, on: bool) { self.say(if on { json!({"cmd": "transport.play", "at": 0}) } else { json!({"cmd": "transport.stop"}) }); }
    /// A clean start: no track, no sound.
    fn clean(&mut self, all: &[Item]) { self.play(false); self.song(None, all); self.hear(3); self.out.clear() }
    /// The loudest sample, and the loudest part over 5 kHz.
    fn look(&self, from: usize, to: usize) -> (f32, f32) {
        let mut most = (0.0f32, 0.0f32);
        for c in 0..2 {
            let mut hp = [Bq::new(Shape::High, 5000.0, 0.54, 0.0), Bq::new(Shape::High, 5000.0, 1.3, 0.0)];
            for (i, x) in self.out[..to].iter().enumerate() {
                let y = hp[0].run(0, x[c]); let y = hp[1].run(0, y);
                assert!(x[c].is_finite() && y.is_finite());
                if i >= from { most = (most.0.max(x[c].abs()), most.1.max(y.abs())) }
            }
        }
        most
    }
}
impl Drop for Desk { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); } }

fn items(d: &mut Desk) -> Vec<Item> {
    let raw = d.dir.join("in.f32");
    std::fs::write(&raw, (0..96_000).flat_map(|i| ((i as f32 * 210.0 / 48_000.0 * std::f32::consts::TAU).sin() * 0.4).to_le_bytes()).collect::<Vec<u8>>()).unwrap();
    let clip = d.say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "Tone"}))["clip"].clone();
    let mut all = vec![];
    let mut add = |name: &str, sound: Value, note: i32| all.push(Item { name: name.into(), sound, note, top: 0.0, soon: 0.0, high: 0.0 });
    for i in ["Studio Grand", "Grand Piano", "Dark Grand", "Bright Piano", "Electric Keys", "Glass 808", "Glass Sim", "Radio Code", "Suspended 5th", "Rewind Bass", "Acid Bass", "Round Bass", "Grit Bass", "Sub Drop", "Neon Saw", "Soft Square", "Night Lead", "Glide Lead",
        "Warm Section", "Solo Violin", "Pizzicato", "Cello Bed", "Horn Stack", "Muted Trumpet", "Low Brass", "Sax Lead", "pluck", "guitar", "bell", "pad", "vox", "sub", "house bass", "stab", "lead"] { add(i, json!({"k": "keys", "inst": i}), 48) }
    // The knobs of web/packs/beats/song.ts, and one of them at another place.
    for (i, v) in [("Glass 808", [0.35, 0.0, 0.57, 0.43]), ("Radio Code", [1.0, 0.83, 0.0, 0.0]), ("Suspended 5th", [0.8, 0.17, 1.0, 0.67]), ("Rewind Bass", [0.31, 0.0, 0.31, 0.0]), ("Rewind Bass", [0.9, 1.0, 0.31, 0.5])] { add(&format!("{i} {v:?}"), json!({"k": "keys", "inst": i, "dials": v}), 48) }
    for kit in ["808", "909", "Brush Jazz"] { add(kit, json!({"k": "drums", "kit": kit}), 0) }
    for pack in ["Pack 1", "Pack 2"] { add(pack, json!({"k": "loops", "pack": pack, "tempo": 120, "key": "A Minor", "genre": "Trap"}), 44) }
    let pads = |kit: &str, trig: u8| json!({"k": "pads", "kit": kit, "key": "F Minor", "pads": (0..16).map(|v| json!({"voice": 15 - v, "trig": trig})).collect::<Vec<_>>()});
    add("Lowstep, to the end", pads("Lowstep", 1), 36); add("Vinyl Soul, while held", pads("Vinyl Soul", 0), 36);
    for (from, to) in [(0.0, 1.0), (0.5, 0.51)] { add(&format!("round and round {from}..{to}"), json!({"k": "pads", "kit": "", "key": "F Minor", "pads": [{"clip": clip, "from": from, "to": to, "trig": 2}]}), 36) }
    for i in 0..all.len() {
        d.clean(&all); d.song(Some((&all[i], false)), &all); d.touch(all[i].note, 0.8); assert!(d.hear(100));
        let ((top, _), (_, high)) = (d.look(0, d.out.len()), d.look(40 * 48, d.out.len()));
        assert!(top > 0.01, "{}: silent", all[i].name);
        (all[i].top, all[i].soon, all[i].high) = (top, d.look(0, 4800).0, high);
    }
    all
}

#[test]
fn another_instrument_while_a_note_sounds() {
    std::panic::set_hook(Box::new(|_| ()));
    let mut d = Desk::new();
    let all = items(&mut d);
    let (mut faults, mut loud, mut cracks, mut silent, mut runs) = (vec![], vec![], vec![], vec![], 0);
    for a in &all { for b in &all { if a.name == b.name { continue }
        for how in ["finger", "song", "end"] { 'run: for late in [false, true] {
            let what = format!("{} -> {}, {how}{}", a.name, b.name, if late { ", late" } else { "" });
            let hit = how == "song";
            runs += 1;
            d.clean(&all); d.song(Some((a, hit)), &all);
            if hit { d.play(true) } else { d.touch(a.note, 0.8) }
            d.hear(15);
            if how == "end" { d.touch(a.note, 0.0); d.hear(2); }
            // There, and back again.
            for (to, from) in [(b, a), (a, b)] {
                d.song(Some((to, hit)), &all);
                let ok = !late || d.late(2);
                let at = d.out.len();
                if !(d.hear(25) && ok) { faults.push(what.clone()); continue 'run }
                let (top, high) = d.look(at, d.out.len());
                let (most, sharp) = (a.top.max(b.top), a.high.max(b.high));
                // More than both sounds together.
                if top > (a.top + b.top) * 1.5 { loud.push((top / most, format!("{what} ({})", from.name))) }
                // 6 dB over the sharpest part of both, and not under -30 dB.
                if high > sharp * 2.0 && high > most * 0.0316 { cracks.push((20.0 * (high / most).log10(), 20.0 * (sharp / most).log10(), format!("{what} ({})", from.name))) }
            }
            if hit { d.play(false) } else { d.touch(a.note, 0.0) }
            let at = d.out.len();
            d.touch(a.note, 0.8); d.hear(25);
            if d.look(at, d.out.len()).0 < a.soon * 0.5 { silent.push(what) }
        } }
    } }
    loud.sort_by(|x, y| y.0.total_cmp(&x.0)); cracks.sort_by(|x, y| y.0.total_cmp(&x.0));
    let _ = std::panic::take_hook();
    println!("{runs} runs: {} faults, {} too loud, {} cracks, {} silent after it", faults.len(), loud.len(), cracks.len(), silent.len());
    for x in faults.iter().chain(&silent).take(12) { println!("  {x}") }
    for (x, name) in loud.iter().take(12) { println!("  {x:5.1} times: {name}") }
    for (x, still, name) in cracks.iter().take(12) { println!("  {x:5.1} dB, still {still:5.1}: {name}") }
    assert!(faults.is_empty() && loud.is_empty() && cracks.is_empty() && silent.is_empty());
}

/// The mixer and the limiter hide a wrong number (it is silence there), so this looks at the voices.
#[test]
fn no_voice_gives_a_wrong_number() {
    use studio_core::synth::{patch, Sound, Voices};
    let names = ["Studio Grand", "Electric Keys", "Glass 808", "Radio Code", "Acid Bass", "Neon Saw", "Suspended 5th", "Pizzicato", "guitar", "bell", "Rewind Bass"];
    for a in names { for b in names { for note in [21, 48, 108] {
        let (a, b, mut v) = (Sound::Keys(patch(a)), Sound::Keys(patch(b)), Voices::new(true));
        let mut top = 0.0f32;
        let mut hear = |v: &mut Voices, s: &Sound, blocks: usize| for _ in 0..blocks { let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]); v.run(s, 0, &mut l, &mut r); for x in l.iter().chain(&r) { assert!(x.is_finite()); top = top.max(x.abs()) } };
        v.on(&a, note, 1.0, 0, i64::MAX, true); hear(&mut v, &a, 20);
        for (old, new) in [(&a, &b), (&b, &a)] { v.change(old, new); v.on(new, note + 3, 1.0, 5, 9000, false); hear(&mut v, new, 40) }
        assert!(top < 3.0, "{top}");
    } } }
}
