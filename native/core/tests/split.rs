//! Splitter: a small song from known parts is taken apart again.
use std::f32::consts::TAU;
use studio_core::{loops::{library, Key}, split::{stems, Splitter, Tune}, synth::Clip};

const SR: usize = 48_000;
/// A singer with a melody, vibrato, breath noise and pauses.
fn singer(seconds: usize, notes: &[f32]) -> Vec<f32> {
    let (mut seed, mut phase) = (7u32, 0.0f32);
    (0..seconds * SR).map(|i| {
        let t = i as f32 / SR as f32; let (b, k) = ((t / 0.5) as usize, (t / 0.5).fract());
        let note = notes[b % notes.len()];
        if note == 0.0 { return 0.0 }
        let base = note * 2f32.powf((TAU * 5.5 * t).sin() * 0.3 / 12.0 * k.min(0.5) * 2.0);
        phase = (phase + base / SR as f32).fract();
        seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
        let air = (seed >> 8) as f32 / 8_388_608.0 - 1.0;
        let env = (k * 25.0).min(1.0) * ((1.0 - k) * 12.0).min(1.0);
        let vowel = if b % 3 == 0 { (700.0, 1200.0) } else if b % 3 == 1 { (400.0, 2000.0) } else { (500.0, 900.0) };
        let v: f32 = (1..50).map(|h| { let f = base * h as f32; if f > 11_000.0 { return 0.0 } let peak = |c: f32, w: f32| (-((f - c) / w).powi(2)).exp(); (TAU * (phase * h as f32).fract()).sin() * (peak(vowel.0, 220.0) + 0.6 * peak(vowel.1, 260.0) + 0.25 * peak(2900.0, 400.0) + 0.015) }).sum();
        (v * 0.12 + if k < 0.08 { air * 0.05 } else { air * 0.002 }) * env
    }).collect()
}
/// A part on a stereo track.
fn lay(audio: &[f32], ch: usize, frames: usize, gain: f32, pan: f32) -> Vec<f32> {
    let n = audio.len() / ch;
    (0..frames).flat_map(|i| { let j = i % n; let (l, r) = if ch == 2 { (audio[j * 2], audio[j * 2 + 1]) } else { (audio[j], audio[j]) }; [l * gain * (1.0 - pan).min(1.0), r * gain * (1.0 + pan).min(1.0)] }).collect()
}
fn sdr(want: &[f32], got: &[f32]) -> f32 { let s: f32 = want.iter().map(|x| x * x).sum(); let e: f32 = want.iter().zip(got).map(|(a, b)| (a - b) * (a - b)).sum(); 10.0 * (s / e.max(1e-9)).log10() }
fn split(c: Clip, names: &[&str]) -> Vec<Vec<f32>> { split_with(c, names, Tune::default()) }
fn split_with(c: Clip, names: &[&str], tune: Tune) -> Vec<Vec<f32>> {
    let mut s = Splitter::new(c, stems(names));
    s.tune = tune;
    let mut out = vec![vec![]; names.len()];
    while !s.done() { for (o, p) in out.iter_mut().zip(s.step()) { o.extend(p) } }
    out
}
/// Three small songs: another tempo, another band, a low or a high singer.
fn songs(kind: usize, stereo: bool) -> (Clip, [Vec<f32>; 4]) { songs_with(kind, stereo, singer) }
fn songs_with(kind: usize, stereo: bool, who: fn(usize, &[f32]) -> Vec<f32>) -> (Clip, [Vec<f32>; 4]) {
    let key = Key { root: [9, 4, 0][kind], minor: kind < 2 };
    let tempo = [100.0, 84.0, 124.0][kind];
    let lib = |n: &str, g: &str| library(n, 4, tempo, key, g);
    let frames = 20 * SR;
    let a: [f32; 16] = [220.0, 261.63, 0.0, 329.63, 293.66, 0.0, 261.63, 246.94, 220.0, 0.0, 392.0, 329.63, 0.0, 293.66, 261.63, 220.0];
    let a = a.map(|x| x * [1.0, 0.5612, 1.189][kind]);
    let ch = |c: &Clip| if c.stereo { 2 } else { 1 };
    let (d, b, k) = match kind {
        0 => (lib("HipHop_Drums_Hard_92_4bars", "Hip Hop"), lib("HipHop_Bass_Dark_92_Am_4bars", "Hip Hop"), lib("Pop_Keys_Chord_110_Am_4bars", "Pop")),
        1 => (lib("Lofi_Drums_Warm_84_4bars", "Lofi"), lib("RB_BassGuitar_Warm_84_Em_4bars", "R&B"), lib("RB_Pad_Dreamy_84_Em_4bars", "R&B")),
        _ => (lib("House_Drums_Clean_124_4bars", "House"), lib("House_Bass_Bright_124_C_4bars", "House"), lib("Pop_Guitar_Chord_124_C_4bars", "Pop")),
    };
    let level = |x: &[f32], want: f32| { let r = (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt(); want / r.max(1e-6) };
    let v = who(20, &a);
    let w = if stereo { [0.35, 0.2, 0.6][kind] } else { 0.0 };
    let parts = [lay(&v, 1, frames, level(&v, 0.09), 0.0), lay(&d.audio, ch(&d), frames, level(&d.audio, 0.08), 0.0), lay(&b.audio, ch(&b), frames, level(&b.audio, 0.07), 0.0), lay(&k.audio, ch(&k), frames, level(&k.audio, 0.06), w)];
    let mix = (0..frames * 2).map(|i| parts.iter().map(|p| p[i]).sum()).collect::<Vec<f32>>();
    (Clip { audio: mix.into(), stereo: true }, parts)
}
const FOUR: [&str; 4] = ["Vocals", "Drums", "Bass", "Others"];

/// Each stem must be much nearer to its true part than the song is, and all stems together must be the song.
#[test]
fn stems_add_up_and_come_close_to_the_parts() {
    std::thread::scope(|s| for kind in 0..3 { for stereo in [true, false] { s.spawn(move || {
        let (mix, parts) = songs(kind, stereo);
        let whole = mix.audio.to_vec();
        let out = split(mix, &FOUR);
        for o in &out { assert_eq!(o.len(), whole.len()) }
        let worst = (0..whole.len()).map(|i| (whole[i] - out.iter().map(|o| o[i]).sum::<f32>()).abs()).fold(0.0, f32::max);
        assert!(worst < 1e-4, "stems do not add up: {worst}");
        let gain: Vec<(f32, f32)> = parts.iter().zip(&out).map(|(p, o)| (sdr(p, &whole), sdr(p, o))).collect();
        println!("song {kind} stereo {stereo}: {}", FOUR.iter().zip(&gain).map(|(n, (b, a))| format!("{n} {b:.1} > {a:.1} dB")).collect::<Vec<_>>().join(", "));
        assert!(gain.iter().map(|g| g.1 - g.0).sum::<f32>() / 4.0 > 6.0, "weak split: {gain:?}");
    }); } });
}
#[test]
fn a_song_without_voice_has_a_quiet_voice_stem_and_a_voice_stays_a_voice() {
    let (_, parts) = songs(0, true);
    let power = |x: &[f32]| x.iter().map(|s| s * s).sum::<f32>().max(1e-9);
    let band: Vec<f32> = (0..parts[0].len()).map(|i| parts[1][i] + parts[2][i] + parts[3][i]).collect();
    let quiet = 10.0 * (power(&split(Clip { audio: band.clone().into(), stereo: true }, &["Vocals", "Others"])[0]) / power(&band)).log10();
    let alone = sdr(&parts[0], &split(Clip { audio: (parts[0].clone()).into(), stereo: true }, &["Vocals", "Others"])[0]);
    println!("voice in a band without singer: {quiet:.1} dB; a singer alone: {alone:.1} dB");
    assert!(quiet < -9.0, "{quiet}"); assert!(alone > 7.0, "{alone}");
}
/// Every choice of the menu gives one sound for each name, also for a short mono sound.
#[test]
fn every_choice_works() {
    for names in [&["Vocals", "Others"][..], &["Lead Vocals", "Backing Vocals", "Others"], &["Vocals", "Drums", "Bass", "Guitar", "Others"], &["Vocals", "Drums", "Bass", "Piano", "Others"], &["Vocals", "Drums", "Bass", "Strings", "Others"], &["Kick", "Snare", "Cymbals", "Toms", "Other Drums", "Others"], &["Vocals", "Drums", "Bass", "Guitar", "Piano", "Others"], &["Vocals", "Drums", "Bass", "Guitar", "Piano", "Strings", "Others"]] {
        let (mix, _) = songs(1, true);
        for c in [Clip { audio: mix.audio[..SR * 4].to_vec().into(), stereo: true }, Clip { audio: mix.audio.iter().step_by(2).take(3000).copied().collect::<Vec<f32>>().into(), stereo: false }] {
            let n = c.audio.len();
            let out = split(c, names);
            assert_eq!(out.len(), names.len());
            for o in &out { assert_eq!(o.len(), n); assert!(o.iter().all(|x| x.is_finite() && x.abs() < 4.0)) }
        }
    }
}
/// `cargo test --release --test split -- --ignored --nocapture search`: looks for better settings.
#[test]
#[ignore]
fn search() {
    let all: Vec<_> = (0..6).map(|i| songs(i % 3, i < 4)).collect();
    let score = |t: Tune| -> f32 { std::thread::scope(|s| { let jobs: Vec<_> = all.iter().map(|(mix, parts)| s.spawn(move || { let out = split_with(Clip { audio: mix.audio.to_vec().into(), stereo: true }, &FOUR, t); FOUR.iter().enumerate().map(|(i, _)| sdr(&parts[i], &out[i]) * [1.6, 1.0, 0.8, 0.8][i]).sum::<f32>() / 4.2 })).collect(); jobs.into_iter().map(|j| j.join().unwrap()).sum::<f32>() / 6.0 }) };
    let mut t = Tune::default(); let mut best = score(t);
    println!("start {best:.2}");
    let end = std::time::Instant::now() + std::time::Duration::from_secs(50);
    let mut wide = 0.35f32;
    while end > std::time::Instant::now() && wide > 0.04 {
        let before = best;
        for i in 0..16 { for d in [1.0 + wide, 1.0 - wide] { let mut u = t; u.0[i] = (u.0[i] * d).max(0.0); if [2, 3, 4, 5, 6, 9].contains(&i) { u.0[i] = u.0[i].min(1.0) } let v = score(u); if v > best + 0.002 { best = v; t = u; break } } }
        println!("{best:.2} dB, step {wide:.2}: {:.2?}", t.0);
        if best - before < 0.02 { wide *= 0.5 }
    }
}

/// Hits with nothing between them, as in the drums of the Splitter. In the silence all places fit equally well, and the first one won: each hit came up to 13 ms too early, in each stem another time.
#[test]
fn a_hit_after_silence_keeps_its_time() {
    use studio_core::clip::{stretch, Flow};
    let every = 23_917; // not a whole number of pieces
    let c = Clip { audio: (0..480_000).map(|i| { let k = (i % every) as f32 / 48_000.0; if k < 0.06 { (k * 6283.0).sin() * (-k * 60.0).exp() * 0.6 } else { 0.0 } }).collect::<Vec<f32>>().into(), stereo: false };
    let mut same = Flow::new(1.0, 0.0);
    let off = (0..470_000).map(|i| (same.at(&c, i)[0] - c.audio[i as usize]).abs()).fold(0.0, f32::max);
    println!("1.00 x while it plays: {off} beside the file");
    let late = |x: &[f32], speed: f64| -> f64 {
        let mut worst = 0.0f64;
        for k in 1..18 { let want = k as f64 * every as f64 / speed; let from = (want - 1500.0) as usize; let at = (from..from + 3000).find(|i| x[*i].abs() > 0.1).map_or(9999.0, |i| i as f64 - want); worst = if at.abs() > worst.abs() { at } else { worst } }
        worst / 48.0
    };
    let mut bad = vec![];
    for speed in [0.75, 1.25, 1.5] {
        let mut f = Flow::new(speed, 0.0);
        let live: Vec<f32> = (0..(470_000.0 / speed) as i64).map(|i| f.at(&c, i)[0]).collect();
        let (a, b) = (late(&live, speed), late(&stretch(&c, speed, 0.0).audio, speed));
        println!("{speed} x: the worst hit is {a:.1} ms late while it plays, {b:.1} ms in a file");
        if a.abs().max(b.abs()) > 9.0 { bad.push(speed) }
    }
    assert!(off < 1e-3 && bad.is_empty(), "{off} {bad:?}");
}

// ---- with the trained nets ----
use std::{path::{Path, PathBuf}, sync::Arc, time::{Duration, Instant}};
use studio_core::{apart::{Engine, Job, Order, NETS}, sampler::Source, wav};
fn nets(dir: &Path) -> [Source; 4] { NETS.map(|n| { let path = dir.join(format!("{n}.net")); let size = std::fs::metadata(&path).map_or(0, |m| m.len()); Source { path, at: 0, size } }) }
fn sounds() -> PathBuf { Path::new(env!("CARGO_MANIFEST_DIR")).join("../sounds") }
struct Folder(PathBuf);
impl Drop for Folder { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }
fn folder(name: &str) -> Folder { let d = std::env::temp_dir().join(format!("studio-split-{}-{name}", std::process::id())); let _ = std::fs::remove_dir_all(&d); std::fs::create_dir_all(&d).unwrap(); Folder(d) }
fn order(dir: &Folder, clip: &Arc<Clip>, names: &[&str], engine: Option<Engine>) -> Order { Order { clip: clip.clone(), from: 0, frames: clip.frames(), names: names.iter().map(|n| n.to_string()).collect(), files: names.iter().map(|n| dir.0.join(format!("{n}.wav"))).collect(), room: dir.0.clone(), nets: Some(nets(&sounds())), engine, threads: Some(2), plain: false } }
fn wait(j: &Job) -> Result<(), String> { let end = Instant::now() + Duration::from_secs(300); loop { if let Some(e) = j.end() { return e } assert!(Instant::now() < end, "it does not end"); std::thread::sleep(Duration::from_millis(3)) } }
/// The stems of a song, and the engine that made them.
fn taken(o: Order) -> (Vec<Vec<f32>>, &'static str) { let files = o.files.clone(); let j = Job::start(o, vec![], 1, Default::default()).unwrap(); wait(&j).unwrap(); (files.iter().map(|f| wav::read_float(f).unwrap().0).collect(), j.engine()) }

/// A voice as a person makes it: pulses of the vocal cords through a mouth that moves, a little unsteady, with hisses and stops between the vowels.
fn person(seconds: usize, notes: &[f32]) -> Vec<f32> {
    let (mut seed, mut phase, mut slow) = (11u32, 0.0f32, 0.0f32);
    let mut noise = move || { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; (seed >> 8) as f32 / 8_388_608.0 - 1.0 };
    // Two numbers of memory for each of five resonances.
    let (mut pipe, mut hiss, mut last) = ([[0.0f32; 2]; 5], [[0.0f32; 2]; 2], 0.0f32);
    let ring = |m: &mut [f32; 2], x: f32, hz: f32, wide: f32| { let r = (-std::f32::consts::PI * wide / SR as f32).exp(); let (b, c) = (2.0 * r * (TAU * hz / SR as f32).cos(), -r * r); let y = (1.0 - b - c) * x + b * m[0] + c * m[1]; *m = [y, m[0]]; y };
    let vowels = [[730.0, 1090.0, 2440.0], [270.0, 2290.0, 3010.0], [570.0, 840.0, 2410.0], [530.0, 1840.0, 2480.0], [300.0, 870.0, 2240.0], [660.0, 1720.0, 2410.0]];
    let mut f = vowels[0];
    (0..seconds * SR).map(|i| {
        let t = i as f32 / SR as f32; let (b, k) = ((t / 0.32) as usize, (t / 0.32).fract());
        let note = notes[b / 2 % notes.len()];
        slow += (noise() - slow) * 0.0005;
        let base = note.max(80.0) * 2f32.powf(((TAU * 5.3 * t).sin() * 0.25 + slow * 12.0) / 12.0);
        phase += base / SR as f32; if phase >= 1.0 { phase -= 1.0 }
        // The cords open slowly and close at once.
        let open = if phase < 0.6 { let x = phase / 0.6; x * x * (3.0 - 2.0 * x) } else if phase < 0.72 { 1.0 - ((phase - 0.6) / 0.12).powi(2) } else { 0.0 };
        let cords = (open - last) * 14.0 + noise() * 0.01 * open; last = open;
        for (f, want) in f.iter_mut().zip(vowels[(b * 7 + b / 5) % 6]) { *f += (want - *f) * 0.0009 }
        let sung = if note == 0.0 { 0.0 } else { ((k - 0.2) * 14.0).clamp(0.0, 1.0) * ((1.0 - k) * 9.0).min(1.0) };
        let mut y = cords * sung;
        for (m, (hz, wide)) in pipe.iter_mut().zip([(f[0], 80.0), (f[1], 90.0), (f[2], 120.0), (3400.0, 180.0), (4400.0, 250.0)]) { y = ring(m, y, hz, wide) }
        let blow = if note == 0.0 || k > 0.2 { 0.0 } else if b % 3 == 0 { 0.5 * (k * 20.0).min(1.0) } else if b % 3 == 1 && k > 0.14 { 1.0 } else { 0.0 };
        let n = noise() * blow; let s = ring(&mut hiss[0], n, 6200.0, 1500.0); y * 6.0 + (s + ring(&mut hiss[1], n, 3100.0, 900.0) * 0.4) * 0.12
    }).collect()
}
const CHOICES: [&[&str]; 9] = [&["Vocals", "Others"], &FOUR, &["Lead Vocals", "Backing Vocals", "Others"], &["Vocals", "Drums", "Bass", "Guitar", "Others"], &["Vocals", "Drums", "Bass", "Piano", "Others"], &["Vocals", "Drums", "Bass", "Strings", "Others"], &["Kick", "Snare", "Cymbals", "Toms", "Other Drums", "Others"], &["Vocals", "Drums", "Bass", "Guitar", "Piano", "Others"], &["Vocals", "Drums", "Bass", "Guitar", "Piano", "Strings", "Others"]];
/// The largest difference between the song and all stems together, in steps of 16 bits.
fn off(song: &[f32], out: &[Vec<f32>]) -> f32 { (0..song.len()).map(|i| (song[i] - out.iter().map(|o| o[i]).sum::<f32>()).abs()).fold(0.0, f32::max) * 32_768.0 }

/// Two songs with a voice like a person. The limits are about 1 dB below the measured numbers. Real songs on Dec 31 2026: voice 4.9 dB, voice in the music -10.5 dB, mean of three.
#[test]
fn the_nets_take_two_songs_apart() {
    let dir = folder("two");
    for (kind, limits) in [(0, [13.5, 4.2, 2.6, 4.2, 30.0]), (2, [11.0, 6.5, 3.4, 4.7, 28.0])] {
        let (mix, parts) = songs_with(kind, true, person);
        let mix = Arc::new(mix);
        let (new, by) = taken(order(&dir, &mix, &FOUR, Some(Engine::Nets)));
        let (old, plain) = taken(order(&dir, &mix, &FOUR, Some(Engine::Plain)));
        assert_eq!((by, plain), ("nets", "plain"));
        assert!(off(&mix.audio, &new) < 3.0 && off(&mix.audio, &old) < 3.0, "{} {}", off(&mix.audio, &new), off(&mix.audio, &old));
        let score = |out: &[Vec<f32>]| -> Vec<f32> {
            // The last number: how much quieter the voice is in the music than in the song.
            let music: Vec<f32> = (0..mix.audio.len()).map(|i| mix.audio[i] - out[0][i]).collect();
            let (mut ab, mut aa) = (0.0f64, 1e-9f64); for (v, m) in parts[0].iter().zip(&music) { ab += (v * m) as f64; aa += (v * v) as f64 }
            parts.iter().zip(out).map(|(p, o)| sdr(p, o)).chain([-20.0 * ((ab / aa).abs().max(1e-4)).log10() as f32]).collect()
        };
        let (new, old) = (score(&new), score(&old));
        println!("song {kind}: voice, drums, bass, others, voice gone from the music: {new:.1?} dB, without the nets {old:.1?}");
        for (n, l) in new.iter().zip(limits) { assert!(*n > l, "{new:?} {limits:?}") }
        assert!(new[..4].iter().sum::<f32>() > old[..4].iter().sum::<f32>() + 6.0);
    }
}
/// Each choice, each engine, a part of a song, a short mono sound and silence: all stems have the length of the sound and give it again.
#[test]
fn every_choice_gives_the_song_again() {
    let (mix, _) = songs_with(1, true, person);
    let (dir, cut) = (folder("choices"), |n: usize| mix.audio[SR * 8..SR * 8 + n * 2].to_vec());
    let clips = [Clip { audio: cut(SR * 7).into(), stereo: true }, Clip { audio: cut(1500).into(), stereo: false }, Clip { audio: vec![0.0; SR * 2].into(), stereo: true }].map(Arc::new);
    for names in CHOICES { for (i, c) in clips.iter().enumerate() {
        let (out, by) = taken(order(&dir, c, names, if i == 0 { Some(Engine::Nets) } else { None }));
        assert!(out.len() == names.len() && out.iter().all(|o| o.len() == c.audio.len() && o.iter().all(|x| x.is_finite())));
        assert!(off(&c.audio, &out) < names.len() as f32 * 0.5 + 1.0, "{names:?} {by}: {}", off(&c.audio, &out));
        if i == 2 { assert!(out.iter().flatten().all(|x| *x == 0.0)) }
    } }
    // Only the net of the voice, for a slow phone. And the middle of a sound.
    let (out, by) = taken(order(&dir, &clips[0], CHOICES[2], Some(Engine::Voice)));
    assert!(by == "voice" && off(&clips[0].audio, &out) < 3.0);
    let (out, _) = taken(Order { from: 50_000, frames: 100_000, ..order(&dir, &clips[0], CHOICES[1], Some(Engine::Nets)) });
    assert!(out[0].len() == 200_000 && off(&clips[0].audio[100_000..300_000], &out) < 3.0);
    assert!(std::fs::read_dir(&dir.0).unwrap().flatten().all(|f| f.path().extension().is_some_and(|e| e == "wav")), "no half file stays");
}
/// A loud song goes over the full level in many files. Its stems keep the highest peaks, and a normal song keeps its small files.
#[test]
fn a_song_over_the_full_level_keeps_its_peaks() {
    let (mix, _) = songs_with(0, true, person);
    let (dir, top) = (folder("over"), mix.audio.iter().fold(0.0f32, |m, x| m.max(x.abs())));
    for (peak, bytes) in [(0.9, 2), (1.6, 4)] {
        let clip = Arc::new(Clip { audio: mix.audio[..SR * 20].iter().map(|x| x * peak / top).collect::<Vec<f32>>().into(), stereo: true });
        let high = clip.audio.iter().filter(|x| x.abs() > 1.0).count();
        let (out, _) = taken(order(&dir, &clip, &FOUR, Some(Engine::Plain)));
        println!("peak {peak}: {high} samples over the full level, the stems together are off by {} steps of 16 bits", off(&clip.audio, &out));
        assert!(off(&clip.audio, &out) < 3.0);
        assert!(std::fs::read_dir(&dir.0).unwrap().flatten().all(|f| f.metadata().unwrap().len() == 44 + (clip.audio.len() * bytes) as u64));
    }
}
/// One thread, four threads, and the loop of the phones without NEON.
#[test]
fn each_phone_makes_the_same_stems() {
    let (dir, mix) = (folder("same"), Arc::new(Clip { audio: songs_with(2, true, person).0.audio[..SR * 24].to_vec().into(), stereo: true }));
    let with = |threads, plain| taken(Order { threads: Some(threads), plain, ..order(&dir, &mix, &FOUR, Some(Engine::Nets)) }).0;
    let (one, four, plain) = (with(1, false), with(4, false), with(4, true));
    let far = |a: &[Vec<f32>]| a.iter().flatten().zip(one.iter().flatten()).map(|(a, b)| (a - b).abs() * 32_768.0).fold(0.0, f32::max);
    println!("4 threads {} and the plain loop {} steps of 16 bits beside one thread", far(&four), far(&plain));
    assert!(far(&four) <= 1.01 && far(&plain) < 8.0);
}
/// A net that is damaged, too short or not there: the engine without a model does the work, and the person gets the stems.
#[test]
fn a_broken_net_is_no_end() {
    let (dir, models) = (folder("broken"), folder("broken-nets"));
    let mix = Arc::new(Clip { audio: songs(1, true).0.audio[..SR * 8].to_vec().into(), stereo: true });
    let want = taken(order(&dir, &mix, &FOUR, Some(Engine::Plain))).0;
    for (net, how) in [(0, "damaged"), (3, "damaged"), (2, "short"), (1, "gone"), (0, "gone")] {
        for n in NETS { std::fs::copy(sounds().join(format!("{n}.net")), models.0.join(format!("{n}.net"))).unwrap(); }
        let file = models.0.join(format!("{}.net", NETS[net]));
        let mut all = std::fs::read(&file).unwrap();
        match how { "damaged" => { all[5_000_000] ^= 32; std::fs::write(&file, all).unwrap() } "short" => std::fs::write(&file, &all[..4_000_000]).unwrap(), _ => std::fs::remove_file(&file).unwrap() }
        let (out, by) = taken(Order { nets: Some(nets(&models.0)), ..order(&dir, &mix, &FOUR, None) });
        assert!(by == "plain" && out == want, "{net} {how}: {by}");
    }
}
/// Cancel ends the work at once and leaves nothing, and the next song can begin in the same moment.
#[test]
fn cancel_ends_at_once() {
    let (a, b) = (folder("stop"), folder("after"));
    let (short, long) = { let (m, _) = songs_with(0, true, person); (Arc::new(Clip { audio: m.audio[..SR * 6].to_vec().into(), stereo: true }), Arc::new(Clip { audio: m.audio.repeat(9).into(), stereo: true })) };
    for (names, part) in [(CHOICES[1], 0.0), (CHOICES[1], 0.02), (CHOICES[8], 0.15), (CHOICES[8], 0.0)] {
        let j = Job::start(order(&a, &long, names, Some(Engine::Nets)), vec![], 1, Default::default()).unwrap();
        while j.now().0 < part { std::thread::sleep(Duration::from_millis(1)) }
        let begin = Instant::now();
        drop(j);
        let next = Job::start(order(&b, &short, CHOICES[0], Some(Engine::Nets)), vec![], 2, Default::default()).unwrap();
        while std::fs::read_dir(&a.0).unwrap().count() > 0 { assert!(begin.elapsed() < Duration::from_secs(5), "files stay"); std::thread::sleep(Duration::from_millis(1)) }
        println!("stopped after {:.0} ms", begin.elapsed().as_secs_f64() * 1000.0);
        wait(&next).unwrap();
        assert!(b.0.join("Vocals.wav").exists());
    }
}
/// The commands of the page: start, ask, stop. An old page does not stop the work of a new one, and the other commands do not wait.
#[test]
fn the_page_asks_and_stops() {
    use serde_json::{json, Value};
    let dir = folder("page");
    let e = studio_core::Engine::open(&dir.0).unwrap();
    let run = |v: Value| -> Value { serde_json::from_str(&e.command(&v.to_string())).unwrap() };
    let good = |v: Value| -> Value { let r = run(v); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() };
    good(json!({"cmd": "sounds.set", "dir": sounds(), "cache": dir.0.join("cache")}));
    let (mix, _) = songs_with(0, true, person);
    let mut w = wav::FloatWriter::create(&dir.0.join("clips/file-a.wav"), 2).unwrap(); for _ in 0..6 { w.write(&mix.audio).unwrap() } w.commit().unwrap();
    let old = good(json!({"cmd": "split.start", "clip": "file-a", "stems": CHOICES[8]}))["id"].clone();
    std::thread::sleep(Duration::from_millis(400));
    let began = Instant::now(); good(json!({"cmd": "state.get"})); assert!(began.elapsed() < Duration::from_secs(1));
    let id = good(json!({"cmd": "split.start", "clip": "file-a", "from": 3.0, "to": 23.0, "stems": FOUR}))["id"].clone();
    assert_eq!(run(json!({"cmd": "split.step", "id": old}))["error"], "no_split");
    good(json!({"cmd": "split.stop", "id": old}));
    let (mut last, mut seen) = (0.0, 0);
    let end = loop {
        let r = good(json!({"cmd": "split.step", "id": id}));
        let part = r["part"].as_f64().unwrap();
        assert!(part >= last && part <= 1.0, "{part} after {last}");
        if part > last && r["clips"].is_null() { seen += 1; assert!(r["left"].as_f64().unwrap() > 0.0) }
        last = part;
        if !r["clips"].is_null() { break r }
        std::thread::sleep(Duration::from_millis(2));
    };
    assert!(seen >= 8 && end["engine"] == "nets" && end["seconds"] == 20.0 && end["clips"].as_array().unwrap().len() == 4, "{seen} {end}");
    good(json!({"cmd": "clip.peaks", "clip": end["clips"][0], "from": 0.0, "to": 20.0, "count": 10}));
    // After the end there is nothing to stop, and the stems stay.
    good(json!({"cmd": "split.stop", "id": id}));
    for _ in 0..200 { if std::fs::read_dir(dir.0.join("clips")).unwrap().count() == 5 { break } std::thread::sleep(Duration::from_millis(10)) }
    let names: Vec<String> = std::fs::read_dir(dir.0.join("clips")).unwrap().flatten().map(|f| f.file_name().to_string_lossy().into()).collect();
    assert!(names.len() == 5 && names.iter().all(|n| n.ends_with(".wav")), "{names:?}");
}
