//! The trained nets of the Splitter.
use std::sync::atomic::AtomicBool;
use studio_core::{sampler::Source, unet::{Hands, Net, TONES}};

const PARTS: [&str; 4] = ["voice", "drums", "bass", "other"];
fn source(part: &str) -> Source { let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../sounds/split-{part}.net")); let size = std::fs::metadata(&path).unwrap().len(); Source { path, at: 0, size } }
/// As `example` in scripts/sounds/make-nets.py.
fn example() -> Vec<f32> {
    (0..2 * 64 * TONES).map(|i| {
        let (c, t, f) = ((i / (64 * TONES)) as f64, (i / TONES % 64) as f64, (i % TONES) as f64);
        let base = 21.0 + 3.0 * (t * 0.2).sin(); let near = f / base - (f / base).round();
        let tone = 30.0 * (-(near * 9.0).powi(2)).exp() * (-f / 260.0).exp() * (1.0 + 0.5 * (t * 0.31 + c).cos());
        let hit = if i / TONES % 64 % 16 < 2 { 12.0 * (-f / 700.0).exp() } else { 0.0 };
        let low = if i / TONES % 64 % 32 < 24 { 40.0 * (-((f - 5.0) / 1.5).powi(2)).exp() } else { 0.0 };
        (tone + hit + low + 0.05) as f32
    }).collect()
}

/// numpy made the saved numbers from the files of Deezer, with its own way through the net.
#[test]
fn each_net_says_the_same_as_the_script() {
    let (x, stop) = (example(), AtomicBool::new(false));
    for (line, part) in include_str!("nets.txt").lines().skip(1).zip(PARTS) {
        let want: Vec<f32> = line.split(' ').skip(1).map(|n| n.parse().unwrap()).collect();
        let net = Net::open(&source(part)).unwrap();
        let y = net.run(&x, &Hands { threads: 2, stop: &stop, plain: false });
        assert!(line.starts_with(part) && want.len() == 2 * 4 * 16 && y.iter().all(|m| (0.0..=1.0).contains(m)));
        let worst = want.iter().enumerate().map(|(b, w)| { let (c, r, k) = (b / 64, b / 16 % 4, b % 16); let sum: f32 = (0..16 * 64).map(|i| y[((c * 64 + r * 16 + i / 64) * TONES) + k * 64 + i % 64]).sum(); (sum / 1024.0 - w).abs() }).fold(0.0, f32::max);
        // One thread, and the loop of the phones without NEON.
        let same = |threads, plain| net.run(&x, &Hands { threads, stop: &stop, plain }).iter().zip(&y).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        let (one, plain) = (same(1, false), same(3, true));
        println!("{part}: {worst:.6} beside the script; one thread {one:.7}, plain loop {plain:.7}");
        assert!(worst < 2e-5 && one == 0.0 && plain < 1e-4);
    }
}
/// `cargo test --release --test nets -- --ignored --nocapture times`: one part of 5.5 s in one net.
#[test]
#[ignore]
fn times() {
    let (x, stop) = (example().repeat(4), AtomicBool::new(false)); // the order of the windows says nothing about the time
    let begin = std::time::Instant::now();
    let net = Net::open(&source("voice")).unwrap();
    println!("a net opens in {:.0} ms", begin.elapsed().as_secs_f64() * 1000.0);
    for (threads, plain) in [(1, false), (2, false), (4, false), (1, true), (4, true)] {
        let best = (0..5).map(|_| { let t = std::time::Instant::now(); net.run(&x, &Hands { threads, stop: &stop, plain }); t.elapsed().as_secs_f64() }).fold(f64::MAX, f64::min);
        println!("{threads} threads{}: {:.0} ms for 5.5 s; 3 minutes in 4 nets: {:.1} s", if plain { ", plain loop" } else { "" }, best * 1000.0, best * 4.0 * 33.0);
    }
}
