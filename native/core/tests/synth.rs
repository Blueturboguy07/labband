//! The plain waves (Sine, Triangle, Square, Saw) with their five dials.
use std::f64::consts::TAU;
use std::sync::Arc;
use studio_core::synth::{dialed, patch, play, Clip, Hit, Pad, Sound, Tint, Voices, PLAIN};

const WAVES: [&str; 4] = ["Sine", "Triangle", "Square", "Saw"];
/// Cutoff, Resonance, Attack, Release, Detune.
const DIALS: [&str; 5] = ["Cutoff", "Resonance", "Attack", "Release", "Detune"];
fn hz(note: i32) -> f64 { 440.0 * ((note as f64 - 69.0) / 12.0).exp2() }
fn turned(i: usize, x: f32) -> [f32; 5] { let mut v = PLAIN; v[i] = x; v }
fn left(x: &[f32]) -> Vec<f32> { x.iter().step_by(2).copied().collect() }
fn top(x: &[f32]) -> f32 { x.iter().fold(0.0, |a, s| a.max(s.abs())) }
fn rms(x: &[f32]) -> f32 { (x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32).sqrt() }
/// How much a curve bends from one sample to the next: a low sine bends very little, a jump bends a lot.
fn bend(x: &[f32]) -> f32 { x.windows(3).map(|w| (w[0] - 2.0 * w[1] + w[2]).abs()).fold(0.0, f32::max) }
/// Level and angle of one frequency.
fn tone(x: &[f32], hz: f64) -> (f64, f64) {
    let n = x.len() as f64;
    let (mut a, mut b) = (0.0, 0.0);
    for (i, s) in x.iter().enumerate() { let (w, (sn, cs)) = (0.5 - 0.5 * (i as f64 / n * TAU).cos(), (i as f64 * hz / 48_000.0 * TAU).sin_cos()); a += *s as f64 * w * cs; b -= *s as f64 * w * sn }
    (a.hypot(b) * 4.0 / n, b.atan2(a))
}
fn note(name: &str, v: &[f32], note: i32, len: i64, frames: usize) -> Vec<f32> { play(&Sound::Keys(dialed(name, v)), &[Hit { at: 0, len, note, vel: 0.8 }], frames) }

#[test]
fn a_wave_is_in_tune_and_has_only_its_own_harmonics() {
    for name in WAVES { for n in [24, 36, 48, 60, 72, 84, 96, 108] {
        let x = left(&note(name, &PLAIN, n, 200_000, 120_000));
        // The angle of the first harmonic turns by this much in one second: 2 cents are the limit.
        let turn = |at: usize| tone(&x[at..at + 24_000], hz(n)).1 - at as f64 * hz(n) / 48_000.0 * TAU;
        let off = (turn(57_600) - turn(9_600)).sin().asin() / TAU;
        assert!((1200.0 * (1.0 + off / hz(n)).log2()).abs() < 0.2, "{name} {n}: {off} Hz off");
        let first = tone(&x[9_600..57_600], hz(n)).0;
        // Between the harmonics there is nothing: a wave with too many of them has false low notes here.
        for k in 0..12 { let f = hz(n) * (k as f64 + 0.37); if f > 60.0 && f < 23_000.0 { let y = tone(&x[9_600..57_600], f).0 / first; assert!(y < 0.0002, "{name} {n}: {:.0} dB at {f:.0} Hz", 20.0 * y.log10()) } }
        // The strength of the second and the third harmonic makes the wave.
        let (two, three) = match name { "Sine" => (0.0, 0.0), "Triangle" => (0.0, 1.0 / 9.0), "Square" => (0.0, 1.0 / 3.0), _ => (0.5, 1.0 / 3.0) };
        for (k, want) in [(2.0, two), (3.0, three)] { if hz(n) * k < 14_000.0 { let y = tone(&x[9_600..57_600], hz(n) * k).0 / first; assert!((y - want).abs() < 0.002, "{name} {n}, harmonic {k}: {y}") } }
    } }
}

#[test]
fn a_wave_starts_and_ends_without_a_click() {
    for (n, v) in [24, 36, 48].into_iter().flat_map(|n| [(n, PLAIN), (n, turned(3, 0.0))]) {
        let x = left(&note("Sine", &v, n, 48_000, 96_000));
        // The start and the end bend a bit more than the wave itself. A step of 1 % of the level bends as much as 0.01.
        assert!(bend(&x) / top(&x) < 0.002, "{n}: {}", bend(&x) / top(&x));
        assert!(top(&x[90_000..]) == 0.0, "{n} ends");
    }
}

#[test]
fn a_chord_of_eight_notes_stays_clean() {
    for name in WAVES { for v in [PLAIN, turned(4, 1.0), turned(4, 0.2), [0.6, 1.0, 0.0, 0.2, 0.0], [0.4, 1.0, 0.0, 0.2, 1.0]] {
        let hits: Vec<Hit> = [48, 52, 55, 59, 62, 65, 69, 72].map(|note| Hit { at: 0, len: 72_000, note, vel: 1.0 }).to_vec();
        let peak = top(&play(&Sound::Keys(dialed(name, &v)), &hits, 96_000));
        // At the start of the faders the limiter begins at 1.
        assert!((0.1..1.0).contains(&peak), "{name} {v:?}: {peak}");
    } }
}

#[test]
fn every_dial_of_a_wave_works() {
    assert_eq!(play(&Sound::Keys(patch("Saw")), &[Hit { at: 0, len: 9000, note: 60, vel: 0.8 }], 24_000), note("Saw", &PLAIN, 60, 9000, 24_000));
    for name in WAVES { for (i, dial) in DIALS.iter().enumerate() {
        // Resonance needs a filter that is not fully open.
        let at = |x: f32| { let mut v = turned(i, x); if i == 1 { v[0] = 0.5 } note(name, &v, 48, 24_000, 96_000) };
        let (a, b) = (at(0.0), at(1.0));
        let change = rms(&a.iter().zip(&b).map(|(a, b)| a - b).collect::<Vec<_>>()) / rms(&a).max(rms(&b));
        assert!(change > 0.3, "{dial} of {name}: {change}");
    } }
    let end = |v: f32| left(&note("Saw", &turned(3, v), 48, 24_000, 240_000)).iter().rposition(|s| s.abs() > 0.0005).unwrap() - 24_000;
    assert!(end(0.0) < 3000 && end(1.0) > 96_000, "Release: {} {}", end(0.0), end(1.0));
    // Detune is wide: left and right are not the same. Without it they are.
    let wide = |v: f32| { let x = note("Saw", &turned(4, v), 60, 48_000, 48_000); rms(&x.chunks(2).map(|f| f[0] - f[1]).collect::<Vec<_>>()) / rms(&x) };
    assert!(wide(0.0) == 0.0 && wide(0.6) > 0.3, "{} {}", wide(0.0), wide(0.6));
}

/// The app sends a new sound every 40 ms while a finger turns a dial; here also one in each block.
#[test]
fn a_dial_turns_without_a_click_while_a_note_sounds() {
    for (i, dial) in DIALS.iter().enumerate() { for every in [15, 1] {
        let sound = |x: f32| { let mut v = turned(i, x); if i == 1 { v[0] = 0.4 } Sound::Keys(dialed("Sine", &v)) };
        let mut now = sound(PLAIN[i]);
        let (mut v, mut x) = (Voices::new(true), vec![]);
        v.on(&now, 48, 0.8, 0, i64::MAX, true);
        for block in 0..900 {
            // Down, up, and one jump from end to end.
            let at = match block { 0..=99 => PLAIN[i], 100..=699 => 0.5 + 0.5 * (block as f32 / 60.0).cos(), 700..=799 => 0.0, _ => 1.0 };
            if block % every == 0 && block >= 100 { let next = sound(at); v.change(&now, &next); now = next }
            let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
            v.run(&now, 0, &mut l, &mut r); x.extend(l);
        }
        let most = bend(&x) / 0.13;
        assert!(most < 0.004, "{dial}, a new sound every {every} blocks: {most}");
    } }
}

/// More notes than voices: the oldest one goes, and nobody hears a crack.
#[test]
fn a_new_note_takes_a_voice_without_a_click() {
    let hits: Vec<Hit> = (0..60).map(|i| Hit { at: i * 2411, len: 1200, note: 36 + (i * 7 % 24) as i32, vel: 0.8 }).collect();
    let x = left(&play(&Sound::Keys(dialed("Sine", &turned(3, 1.0))), &hits, 150_000));
    assert!(bend(&x) < 0.004, "{}", bend(&x));
}

#[test]
fn a_one_shot_pad_stops_for_its_group_and_for_its_own_next_press() {
    let pad = |level: f32| Some(Pad { clip: Arc::new(Clip { audio: vec![level; 96_000].into(), stereo: false }), from: 0.0, to: 1.0, trig: 1, group: 1, gain: 1.0, pan: [1.0; 2], rate: 1.0, attack: 0.001, release: 0.02, tone: Tint::Off, back: false });
    let kit = Sound::Pads(vec![pad(0.5), pad(0.0)]);
    let hit = |at, note| Hit { at, len: 100, note, vel: 0.5 };
    let one = left(&play(&kit, &[hit(0, 36)], 48_000));
    assert!(one[24_000] > 0.1, "a One-Shot pad plays past the end of its note");
    // A silent pad of the same group.
    let other = left(&play(&kit, &[hit(0, 36), hit(4_800, 37)], 48_000));
    assert!(top(&other[9_600..]) == 0.0, "the group: {} of {} is left", top(&other[9_600..]), one[24_000]);
    // The same pad again: one sound, not two on top of each other.
    let again = left(&play(&kit, &[hit(0, 36), hit(4_800, 36)], 48_000));
    assert!((again[24_000] - one[24_000]).abs() < 1e-6, "again: {} for {}", again[24_000], one[24_000]);
}
