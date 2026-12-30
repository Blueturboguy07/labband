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
fn songs(kind: usize, stereo: bool) -> (Clip, [Vec<f32>; 4]) {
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
    let v = singer(20, &a);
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
