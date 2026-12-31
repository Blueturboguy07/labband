//! Feedback Killer: it cuts what BandLab cuts. The numbers come from BandLab 11.39.2 on Dec 30 2026 (noise through the effect, exported as WAV).
use std::f32::consts::TAU;
use studio_core::fx::{make, VALS};

const FS: f32 = 48_000.0;
fn through(x: &[f32], amount: f32) -> Vec<f32> {
    let mut f = make("Feedback Killer").unwrap();
    let mut v = [0.0; VALS];
    v[0] = amount;
    f.set(&v);
    x.chunks(96).flat_map(|c| { let (mut l, mut r) = (c.to_vec(), c.to_vec()); f.run(&mut l, &mut r); assert!(l == r); l }).collect()
}
fn db(x: &[f32]) -> f32 { 10.0 * (x.iter().map(|x| x * x).sum::<f32>() / x.len() as f32).max(1e-14).log10() }
fn tone(hz: f32, seconds: f32) -> Vec<f32> { (0..(seconds * FS) as usize).map(|i| (TAU * (hz as f64 * i as f64 / FS as f64).fract() as f32).sin()).collect() }

#[test]
fn it_cuts_like_bandlab() {
    for (amount, cuts) in [
        (0.0, &[(4000.0, -0.77), (8000.0, -12.0), (11_000.0, -32.01)][..]),
        (2.5, &[(2000.0, -0.96), (4000.0, -12.0), (6000.0, -33.04)]),
        (5.0, &[(500.0, -0.06), (1000.0, -1.02), (1500.0, -4.7), (2000.0, -12.0), (2700.0, -25.65), (3400.0, -39.49)]),
        (7.5, &[(500.0, -1.03), (1000.0, -12.0), (1700.0, -38.99)]),
        (10.0, &[(250.0, -1.03), (500.0, -12.0), (850.0, -38.84)]),
    ] {
        for (hz, want) in cuts {
            // Loud and soft lose the same.
            for level in [0.9, 0.003] {
                let x: Vec<f32> = tone(*hz, 0.5).iter().map(|x| x * level).collect();
                let cut = db(&through(&x, amount)[4800..]) - db(&x[4800..]);
                assert!((cut - want).abs() < 0.3, "Amount {amount}, {hz} Hz at {level}: {cut} dB, BandLab {want} dB");
            }
        }
    }
}

/// A phone that hears its own loudspeaker: loud, with flat tops, and there from the first moment. Up to 0.1.28 it lost 0.0 dB, because it has overtones like an instrument.
#[test]
fn a_clipped_howl_goes_at_once() {
    for hz in [2743.3f32, 3350.0] {
        let x: Vec<f32> = tone(hz, 2.0).iter().map(|x| ((2.5 * x + 0.12).tanh() - 0.12f32.tanh()) * 0.8).collect();
        let y = through(&x, 5.0);
        for (i, (a, b)) in x.chunks(4800).zip(y.chunks(4800)).enumerate() { assert!(db(b) - db(a) < -18.0, "{hz} Hz after {} ms: {} dB", i * 100, db(b) - db(a)) }
    }
}
