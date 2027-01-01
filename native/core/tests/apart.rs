//! The memory of the Splitter. Alone in its file: another test at the same time takes memory too.
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::{atomic::{AtomicUsize, Ordering::*}, Arc};
use std::time::Duration;
use studio_core::{apart::{Engine, Job, Order, NETS}, sampler::Source, synth::Clip};

struct Count;
static NOW: AtomicUsize = AtomicUsize::new(0);
static TOP: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { let now = NOW.fetch_add(l.size(), Relaxed) + l.size(); TOP.fetch_max(now, Relaxed); System.alloc(l) }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { NOW.fetch_sub(l.size(), Relaxed); System.dealloc(p, l) }
}
#[global_allocator]
static A: Count = Count;

/// `SECONDS=900 cargo test --release --test apart -- --nocapture` for a song of 15 minutes.
#[test]
fn a_long_song_needs_no_more_memory_than_a_short_one() {
    let long: usize = std::env::var("SECONDS").map_or(120, |s| s.parse().unwrap());
    let dir = std::env::temp_dir().join(format!("studio-apart-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let clip = Arc::new(Clip { audio: (0..long * 96_000).map(|i| (((i * 7919) % 9973) as f32 / 9973.0 - 0.5) * (1.0 - (i % 48_000) as f32 / 48_000.0) * 0.5).collect::<Vec<f32>>().into(), stereo: true });
    let nets = NETS.map(|n| { let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../sounds/{n}.net")); let size = std::fs::metadata(&path).unwrap().len(); Source { path, at: 0, size } });
    let top = |names: &[&str], engine, seconds: usize| {
        let before = NOW.load(Relaxed); TOP.store(before, Relaxed);
        let begin = std::time::Instant::now();
        let j = Job::start(Order { clip: clip.clone(), from: 0, frames: seconds * 48_000, names: names.iter().map(|n| n.to_string()).collect(), files: names.iter().map(|n| dir.join(format!("{n}.wav"))).collect(), room: dir.clone(), nets: Some(nets.clone()), engine: Some(engine), threads: None, plain: false }, vec![], 1, Default::default()).unwrap();
        while match j.end() { Some(e) => { e.unwrap(); false } None => true } { std::thread::sleep(Duration::from_millis(5)) }
        let mb = (TOP.load(Relaxed) - before) as f64 / 1e6;
        println!("{} tracks of {seconds} s with {}: {mb:.0} MB in {:.1} s", names.len(), j.engine(), begin.elapsed().as_secs_f64());
        mb
    };
    const TWO: [&str; 2] = ["Vocals", "Others"];
    const SEVEN: [&str; 7] = ["Vocals", "Drums", "Bass", "Guitar", "Piano", "Strings", "Others"];
    let small = [top(&TWO, Engine::Nets, 30), top(&TWO, Engine::Voice, 30), top(&SEVEN, Engine::Nets, 30)];
    let large = [top(&TWO, Engine::Nets, long), top(&TWO, Engine::Voice, long), top(&SEVEN, Engine::Nets, long.min(250))];
    let plain = top(&TWO, Engine::Plain, 30);
    let _ = std::fs::remove_dir_all(&dir);
    // The second engine hears a little more around its first 16 s when the song is longer.
    for ((s, l), more) in small.iter().zip(large).zip([2.0, 2.0, 15.0]) { assert!(l < s + more, "{small:?} {large:?}") }
    assert!(large.iter().all(|l| *l < 190.0) && large[0] < plain, "{large:?}, without the nets {plain}");
}
