//! The octave of Shimmer goes round in the room. Its tail must end, or the track gets louder until it is silent.
use studio_core::fx::{make, VALS};

/// Loudest sample between `from` and `to` seconds after one second of noise. Settings: Mix, Modulation, Tail, Diffusion.
fn tail(v: [f32; 4], times: &[(usize, usize)]) -> Vec<f32> {
    let (mut fx, mut all, mut seed) = (make("Shimmer").unwrap(), [0.0; VALS], 7u32);
    all[..4].copy_from_slice(&v); fx.set(&all);
    let mut top = vec![1e-9f32; times.len()];
    for k in 0..times.last().unwrap().1 * 375 {
        let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
        if k < 375 { for i in 0..128 { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; l[i] = ((seed >> 8) as f32 / 8_388_608.0 - 1.0) * 0.2; r[i] = l[i] } }
        fx.run(&mut l, &mut r);
        for (t, (a, b)) in top.iter_mut().zip(times) { if k >= a * 375 && k < b * 375 { for x in l.iter().chain(&r) { *t = if x.is_finite() { t.max(x.abs()) } else { f32::INFINITY } } } }
    }
    top.iter().map(|x| 20.0 * x.log10()).collect()
}
#[test]
fn the_tail_of_shimmer_ends_at_every_setting() {
    for len in [30.0, 60.0, 70.0, 80.0, 90.0, 100.0] { for way in [0.0, 50.0, 100.0] { for wash in [0.0, 60.0, 100.0] {
        let t = tail([100.0, way, len, wash], &[(1, 3), (25, 35), (50, 60)]);
        println!("Tail {len} Modulation {way} Diffusion {wash}: {t:.1?} dB");
        assert!(t[2] < -120.0, "Tail {len} Modulation {way} Diffusion {wash}: {t:.1?} dB");
    } } }
}
