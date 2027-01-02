//! The paid tools of the reference app: cleaner, voices, measures, hits.
use std::f32::consts::TAU;
use studio_core::{lab::*, synth::{drum, Clip}};

fn rms(x: &[f32]) -> f32 { (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt() }
fn dbs(x: f32) -> f32 { 20.0 * x.max(1e-9).log10() }
fn noise(seed: u32) -> impl FnMut() -> f32 { let mut s = seed; move || { s ^= s << 13; s ^= s >> 17; s ^= s << 5; (s >> 8) as f32 / 8_388_608.0 - 1.0 } }
fn mono(audio: Vec<f32>) -> Clip { Clip { audio: audio.into(), stereo: false } }
/// A singer: tones over a base note with the shape of two mouth resonances. 0.5 s of voice, 0.5 s of silence.
fn singer(base: f32, seconds: usize) -> Vec<f32> {
    (0..seconds * 48_000).map(|i| {
        let t = i as f32 / 48_000.0; let k = t.fract();
        if k > 0.5 { return 0.0 }
        let env = (k * 60.0).min(1.0) * ((0.5 - k) * 60.0).min(1.0);
        (1..60).map(|h| { let f = base * h as f32; if f > 12_000.0 { return 0.0 } let peak = |c: f32, w: f32| (-((f - c) / w).powi(2)).exp(); (TAU * (f * t).fract()).sin() * (peak(600.0, 220.0) + 0.6 * peak(1400.0, 260.0) + 0.02) }).sum::<f32>() * env * 0.12
    }).collect()
}
/// Strength of one tone.
fn tone(x: &[f32], hz: f32) -> f32 { let (mut a, mut b) = (0.0f32, 0.0f32); for (i, s) in x.iter().enumerate() { let p = TAU * (hz * i as f32 / 48_000.0).fract(); a += s * p.cos(); b += s * p.sin() } (a * a + b * b).sqrt() / x.len() as f32 }
/// Loudest place between two tones: the middle of a mouth resonance.
fn peak(x: &[f32], base: f32, lo: f32, hi: f32) -> f32 {
    // The strength-weighted middle of the partials in the range.
    let (mut s, mut w) = (0.0, 0.0); let mut h = 1.0;
    while base * h < hi { if base * h > lo { let e = tone(x, base * h).powi(2); s += e * base * h; w += e } h += 1.0 }
    s / w
}

#[test]
fn noise_remover_takes_hiss_out() {
    let dry = singer(150.0, 8); let mut n = noise(7);
    let c = mono(dry.iter().map(|s| s + n() * 0.012).collect());
    let out = clean(&c, Clean { noise: true, ..Default::default() }, &|_| {});
    assert_eq!(out.frames(), c.frames());
    let gap = |x: &[f32]| dbs(rms(&(2..8).flat_map(|k| x[k * 48_000 + 28_000..k * 48_000 + 46_000].to_vec()).collect::<Vec<_>>()));
    let voice = |x: &[f32]| dbs(rms(&(2..8).flat_map(|k| x[k * 48_000 + 4_000..k * 48_000 + 20_000].to_vec()).collect::<Vec<_>>()));
    println!("gap {:.1} -> {:.1} dB, voice {:.1} -> {:.1} dB", gap(&c.audio), gap(&out.audio), voice(&c.audio), voice(&out.audio));
    assert!(gap(&out.audio) < gap(&c.audio) - 14.0);
    assert!((voice(&out.audio) - voice(&c.audio)).abs() < 1.0);
}
#[test]
fn dereverb_makes_the_room_smaller() {
    let dry = singer(170.0, 8); let mut n = noise(3);
    // A room of 0.7 s.
    let room: Vec<f32> = (0..36_000).map(|i| if i % 7 == 0 { n() * 10f32.powf(-3.0 * i as f32 / 33_600.0) * 0.045 } else { 0.0 }).collect();
    let taps: Vec<(usize, f32)> = room.iter().enumerate().filter(|(_, v)| **v != 0.0).step_by(5).map(|(i, v)| (i + 400, v * 2.2)).collect();
    let wet: Vec<f32> = (0..dry.len()).map(|i| dry[i] + taps.iter().map(|(d, g)| if i >= *d { dry[i - d] * g } else { 0.0 }).sum::<f32>()).collect();
    let c = mono(wet);
    let out = clean(&c, Clean { echo: true, ..Default::default() }, &|_| {});
    let tail = |x: &[f32]| dbs(rms(&(2..8).flat_map(|k| x[k * 48_000 + 27_500..k * 48_000 + 36_000].to_vec()).collect::<Vec<_>>()));
    let voice = |x: &[f32]| dbs(rms(&(2..8).flat_map(|k| x[k * 48_000 + 4_000..k * 48_000 + 20_000].to_vec()).collect::<Vec<_>>()));
    println!("tail {:.1} -> {:.1} dB, voice {:.1} -> {:.1} dB", tail(&c.audio), tail(&out.audio), voice(&c.audio), voice(&out.audio));
    assert!(tail(&out.audio) - voice(&out.audio) < tail(&c.audio) - voice(&c.audio) - 8.0);
    assert!((voice(&out.audio) - voice(&c.audio)).abs() < 1.5);
}
#[test]
fn auto_eq_lifts_a_dull_voice_and_cuts_rumble() {
    let mut n = noise(11); let mut lp = [0.0f32; 2];
    let c = mono((0..8 * 48_000).map(|i| { let x = n(); lp[0] += 0.06 * (x - lp[0]); lp[1] += 0.06 * (lp[0] - lp[1]); lp[1] * 0.8 + 0.1 * (TAU * 40.0 * i as f32 / 48_000.0).sin() }).collect());
    let out = clean(&c, Clean { tone: true, ..Default::default() }, &|_| {});
    let (a, b) = (measure(&c), measure(&out));
    println!("{a:?}\n{b:?}");
    assert!((b.high - b.mid) - (a.high - a.mid) > 1.5);
    assert!(tone(&out.audio, 40.0) < tone(&c.audio, 40.0) * 0.4);
}
#[test]
fn another_voice_keeps_the_melody() {
    let c = mono(singer(150.0, 4));
    let part = |x: &[f32]| x[48_000 + 5_000..48_000 + 21_000].to_vec();
    let was = peak(&part(&c.audio), 150.0, 200.0, 1000.0);
    let small = voice(&c, Voice { throat: 4.0, ..Default::default() }, &|_| {});
    assert!((small.frames() as i64 - c.frames() as i64).abs() < 8);
    let now = peak(&part(&small.audio), 150.0, 200.0, 1100.0);
    println!("mouth {was:.0} -> {now:.0} Hz (want {:.0})", was * (4.0f32 / 12.0).exp2());
    assert!(now > was * 1.12 && now < was * 1.4);
    // Seven semitones up with the same mouth.
    let up = voice(&c, Voice { semis: 7.0, ..Default::default() }, &|_| {});
    let base = 150.0 * (7.0f32 / 12.0).exp2();
    let x = part(&up.audio);
    let (on, off) = ((1..6).map(|h| tone(&x, base * h as f32)).sum::<f32>(), (1..6).map(|h| tone(&x, base * (h as f32 + 0.5))).sum::<f32>());
    let mouth = peak(&x, base, 200.0, 1000.0);
    println!("tones {on:.4} between {off:.4}, mouth {mouth:.0} Hz");
    assert!(on > off * 6.0 && (mouth - was).abs() < 130.0);
    for v in [Voice { air: 1.0, ..Default::default() }, Voice { grit: 0.8, ..Default::default() }, Voice { double: 0.8, bright: 4.0, semis: -12.0, throat: -3.0, ..Default::default() }] {
        let o = voice(&c, v, &|_| {});
        assert!(o.audio.iter().all(|s| s.is_finite() && s.abs() < 1.0));
        assert!((loudness(&o) - loudness(&c)).abs() < 1.5, "{v:?} {} {}", loudness(&o), loudness(&c));
    }
}
#[test]
fn measures_tell_bass_from_treble() {
    let t = |hz: f32, g: f32| mono((0..96_000).map(|i| (TAU * (hz * i as f32 / 48_000.0).fract()).sin() * g).collect());
    let (a, b) = (measure(&t(80.0, 0.3)), measure(&t(9000.0, 0.3)));
    assert!(a.low > a.high + 30.0 && b.high > b.low + 30.0);
    assert!((measure(&t(1000.0, 0.4)).loud - measure(&t(1000.0, 0.2)).loud - 6.0).abs() < 0.2);
    // The highest peak is one single hit. Silence has none.
    let mut hit = vec![0.05f32; 48_000]; hit[30_000] = -0.5;
    let peak = |audio: Vec<f32>| measure(&Clip { audio: audio.into(), stereo: false }).peak;
    assert!((peak(hit) + 6.02).abs() < 0.01);
    assert!(peak(vec![0.0; 48_000]) < -100.0);
}
#[test]
fn hits_and_drums_are_found() {
    let kit = |n: usize| drum("909", n);
    // Kick, hat, snare, open hat: two bars at 120.
    let beat = [0usize, 6, 2, 6, 0, 0, 2, 8];
    let mut x = vec![0.0f32; 48_000 * 5];
    for bar in 0..2 { for (i, d) in beat.iter().enumerate() { let at = 4_800 + (bar * 8 + i) * 12_000; for (k, s) in kit(*d).audio.iter().enumerate() { if at + k < x.len() { x[at + k] += s * 0.7 } } } }
    let c = mono(x);
    let h = hits(&c);
    println!("{h:?}");
    assert_eq!(h.len(), 16);
    for (i, (at, _)) in h.iter().enumerate() { let want = 4_800 + i * 12_000; assert!((*at as i64 - want as i64).abs() < 480, "{i}: {at} want {want}") }
    let d: Vec<i32> = drums(&c).0.iter().map(|n| n.2).collect();
    println!("{d:?}");
    let right = drums(&c).0.iter().filter(|n| { let i = ((n.0 * 48_000.0 - 4_800.0) / 12_000.0).round() as usize; beat[i % 8] as i32 == n.2 }).count();
    assert!(right >= 14, "{right} of 16");
}

/// A buzzing voice (200 Hz) with one formant. Gives the strongest tone area and the pitch after AutoPitch.
fn sing_through(style: &str, algo: usize, mask: u32, hz: f32, lead: f32) -> (f32, f32) {
    use studio_core::pitch::{style as named, Pitch, Tune};
    let n = 96_000;
    let voice: Vec<f32> = (0..n).map(|i| { let t = i as f32 / 48_000.0; (1..40).map(|h| { let f = h as f32 * hz; let g = 1.0 / (1.0 + ((f - 1000.0) / 200.0).powi(2)); g * (f * t * std::f32::consts::TAU).sin() }).sum::<f32>() * 0.15 }).collect();
    let mut p = Pitch::new(&Tune { key: 0, mask, amount: 1.0, style: named(style), harmony: 1.0, algo });
    let mut out = vec![];
    for x in voice.chunks(128) { let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]); p.run(x, &mut l[..x.len()], &mut r[..x.len()]); out.extend_from_slice(&l[..x.len()]) }
    let part = &out[60_000..60_000 + 16_384];
    let power = |f: f32| { let (mut a, mut b) = (0.0f32, 0.0f32); for (i, x) in part.iter().enumerate() { let w = f * i as f32 / 48_000.0 * std::f32::consts::TAU; a += x * w.cos(); b += x * w.sin() } a * a + b * b };
    // The first lag that is nearly as good as the best one is one period, not two.
    let same: Vec<f32> = (0..700).map(|k| if k < 60 { 0.0 } else { (0..8000).map(|i| part[i] * part[i + k]).sum::<f32>() / (0..8000).map(|i| part[i + k] * part[i + k]).sum::<f32>().sqrt() }).collect();
    let top = same.iter().cloned().fold(0.0, f32::max);
    let lag = (61..699).find(|&k| same[k] > 0.85 * top && same[k] >= same[k - 1] && same[k] >= same[k + 1]).unwrap();
    let pitch = 48_000.0 / lag as f32;
    // Center of the strength over the harmonics.
    let (mut s, mut w) = (0.0, 0.0);
    let tone = hz * (lead / 12.0).exp2();
    for h in 1..(4000.0 / tone) as i32 { let f = h as f32 * tone; let g = power(f); s += g * f; w += g }
    (s / w, 69.0 + 12.0 * (pitch / 440.0).log2())
}
#[test]
fn autopitch_algorithms_and_own_scales() {
    use studio_core::pitch::{algo, mask};
    assert_eq!([algo("Original"), algo("Low-Latency"), algo("Formant-Preserving (Beta)")], [0, 1, 2]);
    assert_eq!(mask("Custom:101011010101"), mask("Major"));
    assert_eq!(mask("Custom:000000000000"), mask("Chromatic"));
    // 220 Hz = A. With only C and E free it goes to one of them.
    let (_, note) = sing_through("Classic", 0, mask("Custom:100010000000"), 220.0, 0.0);
    assert!((note - 60.0).abs() < 0.3 || (note - 52.0).abs() < 0.3, "{note}");
    let (plain, same) = sing_through("Classic", 0, 0xFFF, 220.0, 0.0);
    // Only D is free: the voice goes 5 semitones up.
    let d = mask("Custom:001000000000");
    let (keep, up) = sing_through("Classic", 2, d, 220.0, 5.0);
    let (small, up2) = sing_through("Classic", 0, d, 220.0, 5.0);
    let (chip, _) = sing_through("Chip", 0, 0xFFF, 220.0, 12.0);
    let (_, near) = sing_through("Classic", 1, 0xFFF, 220.0, 0.0);
    println!("formant: plain {plain:.0} Hz, preserved {keep:.0} Hz, original {small:.0} Hz, chipmunk {chip:.0} Hz; notes {same:.2} {up:.2} {up2:.2} {near:.2}");
    assert!((same - 57.0).abs() < 0.2 && (up - 62.0).abs() < 0.3 && (up2 - 62.0).abs() < 0.3 && (near - 57.0).abs() < 0.2);
    assert!((keep / plain - 1.0).abs() < 0.12 && small / plain > 1.08 && chip / plain > 1.6);
}

/// The help page names the second voice of these effects. An A (220 Hz) is sung in C major.
#[test]
fn autopitch_harmonies_are_the_named_ones() {
    use studio_core::pitch::{mask, style, Pitch, Tune};
    let run = |name: &str| {
        let mut p = Pitch::new(&Tune { key: 0, mask: mask("Major"), amount: 1.0, style: style(name), harmony: 1.0, algo: 0 });
        let mut out = vec![];
        for b in 0..750 { let x: [f32; 128] = std::array::from_fn(|i| { let t = (b * 128 + i) as f32 / 48_000.0; (1..12).map(|h| (h as f32 * 220.0 * t * std::f32::consts::TAU).sin() / h as f32).sum::<f32>() * 0.15 }); let (mut l, mut r) = ([0.0; 128], [0.0; 128]); p.run(&x, &mut l, &mut r); out.extend((0..128).map(|i| l[i] + r[i])) }
        out
    };
    // How loud is a voice that sings this many semitones from the A?
    let voice = |out: &[f32], semis: f32| { let f = 220.0 * (semis / 12.0).exp2(); let part = &out[48_000..80_000]; [1.0f32].iter().map(|h| { let (mut a, mut b) = (0.0f32, 0.0f32); for (i, x) in part.iter().enumerate() { let w = h * f * i as f32 / 48_000.0 * std::f32::consts::TAU; let g = (i as f32 / part.len() as f32 * std::f32::consts::PI).sin().powi(2); a += x * g * w.cos(); b += x * g * w.sin() } (a * a + b * b).sqrt() / part.len() as f32 }).sum::<f32>() };
    let plain = run("Classic");
    for (name, tones) in [("Duet", &[3.0f32][..]), ("Third", &[-4.0]), ("Modern Rap", &[-12.0]), ("Stone", &[5.0]), ("Yummy", &[-7.0]), ("Play Card", &[-5.0]), ("Ocean", &[-4.0]), ("Ultrashift", &[7.0, -5.0]), ("Hyper", &[3.0]), ("AppleX", &[-4.0]), ("Futurescape", &[3.0, 7.0]), ("Halo", &[3.0, 10.0])] {
        let out = run(name);
        for &t in tones { let (with, without, lead) = (voice(&out, t), voice(&plain, t), voice(&out, 0.0)); println!("{name} {t}: {with:.4} (Classic {without:.4}, lead {lead:.4})"); assert!(with > 6.0 * without.max(1e-4) && with > 0.04 * lead, "{name} {t}") }
    }
    for name in ["Classic", "Natural", "Telephone", "Bitz", "Amped"] { let out = run(name); for t in [-12.0, -7.0, -5.0, -4.0, 3.0, 5.0, 7.0] { assert!(voice(&out, t) < 0.05 * voice(&out, 0.0), "{name} {t}") } }
}

/// The new Denoise as the song gets it.
fn denoised(c: &Clip) -> Vec<f32> { let mut out = vec![]; denoise(c, &|_| {}, |p| { out.extend_from_slice(p); Ok(()) }).unwrap(); assert_eq!(out.len(), c.audio.len()); out }
/// The voice against everything else in the places where the person sings (dB).
fn clear(dry: &[f32], x: &[f32]) -> f32 {
    let at: Vec<usize> = (48_000..dry.len()).filter(|i| (3_000..21_000).contains(&(i % 48_000))).collect();
    let (dot, own) = at.iter().fold((0.0f64, 0.0f64), |(d, o), i| (d + dry[*i] as f64 * x[*i] as f64, o + (dry[*i] as f64).powi(2)));
    let g = dot / own; let rest: f64 = at.iter().map(|i| (x[*i] as f64 - g * dry[*i] as f64).powi(2)).sum();
    10.0 * (g * g * own / rest).log10() as f32
}
/// Report 4c171906: "my voice could not be denoised". The old Denoise left the noise under the voice, made it even louder there, and heard only the left side.
#[test]
fn denoise_takes_the_noise_and_leaves_the_voice() {
    let dry = singer(150.0, 8);
    // The noise gets 14 dB louder after 3 s, and the voice is only on the right side.
    let mut n = noise(7); let hiss: Vec<f32> = (0..dry.len()).map(|i| n() * if i < 144_000 { 0.002 } else { 0.01 }).collect();
    let c = Clip { audio: dry.iter().zip(&hiss).flat_map(|(s, n)| [n * 0.5, s + n]).collect::<Vec<_>>().into(), stereo: true };
    let out = denoised(&c);
    let side = |x: &[f32], k: usize| x[k..].iter().step_by(2).copied().collect::<Vec<f32>>();
    let (was, is) = (side(&c.audio, 1), side(&out, 1));
    let gap = |x: &[f32], s: usize| dbs(rms(&x[s * 48_000 + 28_000..s * 48_000 + 46_000]));
    for s in [1, 4, 6] { println!("pause {s}: {:.1} -> {:.1} dB", gap(&was, s), gap(&is, s)); assert!(gap(&is, s) < gap(&was, s) - 10.0) }
    println!("voice against the rest {:.1} -> {:.1} dB", clear(&dry, &was), clear(&dry, &is));
    assert!(clear(&dry, &is) > clear(&dry, &was) + 4.0);
    // Both sides have the same factor, so the picture stays: the left one is still half of the noise.
    let (l, r) = (rms(&side(&out, 0)[28_000..46_000]), rms(&is[28_000..46_000]));
    assert!((l / r - 0.5).abs() < 0.01, "{}", l / r);
    // A clean voice stays as it is, and so does a sound that is shorter than one window.
    let clean = denoised(&mono(dry.clone()));
    println!("clean voice: {:.1} dB, level {:.3} dB", clear(&dry, &clean), dbs(rms(&clean)) - dbs(rms(&dry)));
    assert!(clear(&dry, &clean) > 40.0 && (dbs(rms(&clean)) - dbs(rms(&dry))).abs() < 0.2);
    assert_eq!(denoised(&mono(vec![0.1; 100])).len(), 100);
    // A chord that never stops is music, not a hum.
    let organ: Vec<f32> = (0..6 * 48_000).map(|i| [220.0, 277.2, 329.6].iter().map(|f| (TAU * (f * i as f32 / 48_000.0).fract()).sin() * 0.1).sum()).collect();
    let held = denoised(&mono(organ.clone()));
    println!("organ: level {:.3} dB", dbs(rms(&held)) - dbs(rms(&organ)));
    assert!((dbs(rms(&held)) - dbs(rms(&organ))).abs() < 0.2);
}
/// One word or one drum hit has no quiet moment. The tool took the sound itself for noise and made it up to 12 dB quieter.
#[test]
fn a_short_sound_is_not_noise() {
    let word = singer(110.0, 1)[1_000..9_000].to_vec();
    for (name, x) in [("hat", drum("909", 6).audio.to_vec()), ("snare", drum("Boom Bap", 3).audio.to_vec()), ("word", word)] {
        let c = mono(x);
        let half = c.frames() / 2;
        for (tool, y) in [("denoise", denoised(&c)), ("remover", clean(&c, Clean { noise: true, ..Default::default() }, &|_| {}).audio.to_vec())] {
            let (all, end) = (dbs(rms(&y) / rms(&c.audio)), dbs(rms(&y[half..]) / rms(&c.audio[half..])));
            println!("{name} {tool}: {all:.1} dB, second half {end:.1} dB");
            assert!(all.abs() < 0.1 && end.abs() < 0.1, "{name} {tool}: {all:.1} dB, second half {end:.1} dB");
        }
    }
}
/// Regions from before 0.1.24 have the mark `denoised`. Their sound must not change.
#[test]
fn the_old_mark_keeps_the_old_sound() {
    let dry = singer(150.0, 4); let mut n = noise(7);
    let out = studio_core::clip::denoise(&mono(dry.iter().map(|s| s + n() * 0.012).collect()));
    let is: Vec<f32> = (0..12).map(|i| out.audio[20_011 + i * 14_143]).collect();
    println!("{is:?}");
    let was = [0.012684356, 0.00022597585, -0.02033146, 0.12122205, 0.0013386279, 0.0003913319, -0.017263934, -0.06381692, -3.154343e-5, 0.024295567, -0.009989586, 0.00024906313f32];
    for (a, b) in is.iter().zip(was) { assert!((a - b).abs() < 2e-5, "{is:?}") }
}
