//! Feedback Killer: a howl goes away, a voice stays as it is.
use std::f32::consts::TAU;
use studio_core::fx::{make, Fx, VALS};

const FS: f32 = 48_000.0;
fn killer(amount: f32) -> Box<dyn Fx> { let mut f = make("Feedback Killer").unwrap(); let mut v = [0.0; VALS]; v[0] = amount; f.set(&v); f }
fn through(x: &[f32], amount: f32) -> Vec<f32> {
    let mut f = killer(amount);
    x.chunks(96).flat_map(|c| { let (mut l, mut r) = (c.to_vec(), c.to_vec()); f.run(&mut l, &mut r); l }).collect()
}
fn db(x: &[f32]) -> f32 { 10.0 * (x.iter().map(|x| x * x).sum::<f32>() / x.len() as f32).max(1e-14).log10() }
/// A sung note with vibrato and 12 partials.
fn voice(n: usize) -> Vec<f32> {
    let mut p = 0.0f32;
    (0..n).map(|i| { let t = i as f32 / FS; p = (p + 220.0 * (1.0 + 0.012 * (TAU * 5.5 * t).sin()) / FS).fract(); (1..=12).map(|k| (TAU * p * k as f32).sin() / k as f32).sum::<f32>() * 0.2 }).collect()
}

#[test]
fn a_howl_goes_and_the_voice_stays() {
    let n = 3 * FS as usize;
    let sung = voice(n);
    for hz in [317.0, 931.7, 2743.3, 6120.0] {
        // It grows by 60 dB in a second, as between a loudspeaker and a microphone.
        let howl: Vec<f32> = (0..n).map(|i| { let t = i as f32 / FS; (TAU * (hz * t).fract()).sin() * 0.3 * 10f32.powf(3.0 * (t - 1.0).min(0.0)) }).collect();
        let last = n - FS as usize / 2;
        let alone = db(&through(&howl, 5.0)[last..]) - db(&howl[last..]);
        assert!(alone < -25.0, "{hz} Hz alone: {alone} dB");
        let both: Vec<f32> = howl.iter().zip(&sung).map(|(a, b)| a + b).collect();
        let rest: Vec<f32> = through(&both, 5.0).iter().zip(&sung).map(|(a, b)| a - b).collect();
        let left = db(&rest[last..]) - db(&howl[last..]);
        assert!(left < -12.0, "{hz} Hz with a voice: {left} dB");
    }
    let change: Vec<f32> = through(&sung, 10.0).iter().zip(&sung).map(|(a, b)| a - b).collect();
    assert!(db(&change) - db(&sung) < -60.0, "the voice alone changes by {} dB", db(&change) - db(&sung));
}

/// A held note without vibrato has few and soft partials, and it is no howl. Before, "oo" on C4 lost 29 dB after 0.3 s, and a string after 0.3 to 3 s.
#[test]
fn a_held_note_stays() {
    for (what, parts, falls) in [("oo", &[0.0f32, -20.0, -35.0, -42.0][..], 0.0f32), ("a flute", &[0.0, -28.0, -38.0], 0.0), ("a string", &[0.0, -6.0, -12.0, -20.0, -24.0, -30.0], 9.0)] {
        for hz in [220.0f32, 261.6, 329.6, 440.0, 880.0] {
            let x: Vec<f32> = (0..4 * FS as usize).map(|i| { let t = i as f32 / FS; parts.iter().zip(1..).map(|(db, k)| (TAU * (hz * k as f32 * t).fract()).sin() * 10f32.powf((db - falls * t) / 20.0)).sum::<f32>() * 0.25 }).collect();
            let y = through(&x, 5.0);
            let worst = x.chunks(4800).zip(y.chunks(4800)).map(|(a, b)| db(b) - db(a)).fold(0.0, f32::min);
            assert!(worst > -1.0, "{what} at {hz} Hz: {worst} dB");
        }
    }
}

/// A tone with nearly no overtones that dies away slowly: the bass of an 808, a guitar harmonic, a bar that is struck. Before, it lost 30 dB after 0.1 s.
#[test]
fn a_tone_that_dies_away_stays() {
    for falls in [1.0f32, 2.0, 4.0, 9.0] {
        for hz in [130.8f32, 220.0, 440.0, 1318.5] {
            let x: Vec<f32> = (0..4 * FS as usize).map(|i| { let t = i as f32 / FS; (TAU * (hz * t).fract()).sin() * 0.3 * 10f32.powf(-falls * t / 20.0) }).collect();
            let y = through(&x, 5.0);
            let worst = x.chunks(4800).zip(y.chunks(4800)).map(|(a, b)| db(b) - db(a)).fold(0.0, f32::min);
            assert!(worst > -1.0, "{hz} Hz, {falls} dB softer in a second: {worst} dB");
        }
    }
}

/// Live: the microphone hears the loudspeaker 30 ms later, and one tone of the room comes back louder than it went out.
#[test]
fn a_loop_does_not_howl_up() {
    let run = |amount: f32| {
        let (mut f, mut back, mut z, mut last) = (killer(amount), vec![0.0f32; 1440], [0.0f32; 2], vec![]);
        let (r, w) = (0.998f32, TAU * 1180.0 / FS);
        for i in 0..6 * FS as usize {
            let heard = back[i % 1440];
            let y = 2.0 * r * w.cos() * z[0] - r * r * z[1] + heard * (1.0 - r) * 2.8;
            z = [y, z[0]];
            let (mut a, mut b) = ([y.tanh() + 1e-4 * ((i * 7919 % 104_729) as f32 / 52_364.5 - 1.0)], [0.0]);
            b[0] = a[0];
            f.run(&mut a, &mut b);
            back[i % 1440] = a[0];
            if i > 5 * FS as usize { last.push(a[0]) }
        }
        db(&last)
    };
    let (without, with) = (run(0.0), run(5.0));
    assert!(without > -12.0 && with < -40.0, "without {without} dB, with {with} dB");
}
