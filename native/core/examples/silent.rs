//! Which effect makes a voice silent? Every effect alone and in chains, offline and live, against the dry voice.
//! `silent CASES.jsonl PRESETS.json VOICE.wav [chains] [live runs]`. The cases come from the numbers that the app sends (web/spec.ts).
use serde_json::{json, Value};
use std::{collections::BTreeMap, path::Path, sync::{atomic::{AtomicUsize, Ordering::*}, Arc, Mutex}};
use studio_core::{bits::Rng, fx::{make, VALS}, resample::to_stereo_48k, song::{Master, Now, Plan, Slot, Strip, Track}, synth::Clip, wav, Engine};

const S: usize = 48_000;
#[derive(Clone)]
struct Case { n: String, kind: String, what: String, v: Vec<f64> }
fn vals(v: &[f64]) -> [f32; VALS] { let mut o = [0.0; VALS]; for (a, b) in o.iter_mut().zip(v) { *a = *b as f32 } o }
fn db(x: &[f32]) -> f32 { let s: f64 = x.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / x.len().max(1) as f64; (10.0 * s.max(1e-16).log10()) as f32 }
const FRAME: usize = 2400;
/// The parts of 50 ms where the dry voice sings: not more than 12 dB under the level of the whole voice. A gate may close in the pauses.
fn sung(dry: &[f32], from: usize, top: f32) -> Vec<usize> { (from / FRAME..dry.len() / FRAME).map(|k| k * FRAME).filter(|i| db(&dry[*i..i + FRAME]) > top - 12.0).collect() }
/// Work for all processors, results in order.
fn each<T: Sync, R: Send>(all: &[T], f: impl Fn(usize, &T) -> R + Sync) -> Vec<R> {
    let (at, out) = (AtomicUsize::new(0), Mutex::new(Vec::<(usize, R)>::new()));
    std::thread::scope(|s| for _ in 0..10 { s.spawn(|| loop { let i = at.fetch_add(1, Relaxed); if i >= all.len() { break } let r = f(i, &all[i]); out.lock().unwrap().push((i, r)); }); });
    let mut o: Vec<(usize, R)> = out.into_inner().unwrap(); o.sort_by_key(|x| x.0); o.into_iter().map(|x| x.1).collect()
}
#[derive(Clone, Copy)]
struct Heard { all: f32, end: f32, bad: bool, peak: f32, grow: f32 }
/// One effect alone. Levels against the dry voice, all of it and the second half.
fn alone(c: &Case, l: &[f32], r: &[f32], n: usize, block: usize) -> Heard {
    let mut f = make(&c.n).unwrap();
    f.set(&vals(&c.v));
    let (mut a, mut b) = (Vec::<f32>::with_capacity(n), Vec::<f32>::with_capacity(n));
    let mut at = 0;
    while at < n { let m = block.min(n - at); let (mut x, mut y) = ([0.0f32; 128], [0.0f32; 128]); for i in 0..m { x[i] = l[(at + i) % l.len()]; y[i] = r[(at + i) % r.len()] } f.run(&mut x[..m], &mut y[..m]); a.extend(&x[..m]); b.extend(&y[..m]); at += m }
    let bad = a.iter().chain(&b).any(|x| !x.is_finite());
    let both = |a: &[f32], b: &[f32]| -> f32 { 10.0 * ((10f32.powf(db(a) / 10.0) + 10f32.powf(db(b) / 10.0)) / 2.0).log10() };
    let (p, q): (Vec<f32>, Vec<f32>) = (0..n).map(|i| (l[i % l.len()], r[i % r.len()])).unzip();
    let against = |from: usize| -> f32 { let (mut w, mut d) = (0.0f64, 0.0f64); for i in sung(&p, from, db(&p)) { let e = |x: &[f32], y: &[f32]| 10f64.powf(both(&x[i..i + FRAME], &y[i..i + FRAME]) as f64 / 10.0); w += e(&a, &b); d += e(&p, &q) } (10.0 * (w / d).log10()) as f32 };
    let top = |x: &[f32], y: &[f32]| x.iter().chain(y).fold(1e-8f32, |a, s| a.max(s.abs()));
    // The voice goes round, so two equal parts of it can be compared.
    let grow = if n > 2 * l.len() { 20.0 * (top(&a[n - l.len()..], &b[n - l.len()..]) / top(&a[..l.len()], &b[..l.len()])).log10() } else { 0.0 };
    Heard { all: against(0), end: against(n / 2), bad, peak: 20.0 * top(&a, &b).log10(), grow }
}
/// A chain as the export hears it: levels (left + right) of each second behind the limiter of the song.
fn file(chain: &[&Case], clip: &Arc<Clip>, n: usize) -> Vec<f32> {
    let slots = chain.iter().map(|c| Slot::new(&c.n, make(&c.n).unwrap(), &vals(&c.v), true)).collect();
    let mut t = Track::bus();
    t.id = 5; t.fx = chain.iter().map(|c| (vals(&c.v), true)).collect(); t.strip = Some(Box::new(Strip::new(false, None, slots, false)));
    t.pieces = vec![studio_core::song::Piece { clip: clip.clone(), at: 0, len: clip.frames() as i64, from: 0, gain: 1.0, was: 1.0, rise: 0, fall: 0, long: None, back: false, flow: None }];
    let mut plan = Plan::empty(); plan.tracks.push(t);
    let mut master = Master::new();
    let mut out = Vec::with_capacity(n * 2);
    let mut p = 0;
    while p < n { let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]); plan.mix(Now::file(p as i64), &mut l, &mut r); master.run(&mut l, &mut r); for i in 0..128 { out.push(l[i]); out.push(r[i]) } p += 128 }
    out
}
/// Level against the dry sound (both left, right, left ...) where the voice sings.
fn part(x: &[f32], dry: &[f32], from: f64, to: f64) -> f32 {
    let (a, b) = ((from * 40.0).round() as usize * FRAME, (to * 40.0).round() as usize * FRAME);
    let (mut w, mut d) = (0.0f64, 0.0f64);
    for i in sung(&dry[a..b], 0, db(dry)) { let e = |x: &[f32]| 10f64.powf(db(&x[a + i..a + i + FRAME]) as f64 / 10.0); w += e(x); d += e(dry) }
    (10.0 * (w / d).log10()) as f32
}
fn fxjson(chain: &[&Case]) -> Value { json!(chain.iter().map(|c| json!({"name": c.n, "on": true, "v": c.v})).collect::<Vec<_>>()) }
fn names(chain: &[&Case]) -> String { chain.iter().map(|c| c.n.as_str()).collect::<Vec<_>>().join(" > ") }

fn main() {
    let arg: Vec<String> = std::env::args().collect();
    let cases: Vec<Case> = std::fs::read_to_string(&arg[1]).unwrap().lines().map(|l| { let v: Value = serde_json::from_str(l).unwrap(); Case { n: v["n"].as_str().unwrap().into(), kind: v["kind"].as_str().unwrap().into(), what: v["what"].as_str().unwrap().into(), v: v["v"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap_or(0.0)).collect() } }).collect();
    let number = |i: usize, d: usize| arg.get(i).and_then(|s| s.parse().ok()).unwrap_or(d);
    let (chains, lives) = (number(4, 4000), number(5, 1200));
    let (raw, ch) = wav::read_float(Path::new(&arg[3])).unwrap();
    let whole: Vec<f32> = to_stereo_48k(&raw, ch as usize, 44_100).chunks(2).map(|x| x[0]).collect();
    // The 8 s with the smallest pauses: the best quiet half second.
    let from = (0..whole.len() - 8 * S).step_by(S / 2).max_by(|a, b| { let q = |p: usize| (0..16).map(|k| db(&whole[p + k * S / 2..p + (k + 1) * S / 2])).fold(f32::MAX, f32::min); q(*a).total_cmp(&q(*b)) }).unwrap();
    let voice: Vec<f32> = whole[from..from + 8 * S].to_vec();
    let at = |level: f32| -> Vec<f32> { let g = 10f32.powf((level - db(&voice)) / 20.0); voice.iter().map(|x| x * g).collect() };
    let levels = [(-20.0f32, at(-20.0)), (-35.0, at(-35.0))];
    println!("voice from {:.1} s of the file; peak at -20 dB: {:.1} dBFS, at -35 dB: {:.1} dBFS", from as f32 / S as f32, 20.0 * levels[0].1.iter().fold(0.0f32, |a, x| a.max(x.abs())).log10(), 20.0 * levels[1].1.iter().fold(0.0f32, |a, x| a.max(x.abs())).log10());

    // ---- 1. alone ----
    let clock = std::time::Instant::now();
    let mut quiet: Vec<Vec<Heard>> = vec![];
    for (_, v) in &levels { quiet.push(each(&cases, |i, c| alone(c, v, v, if c.kind == "random" { 5 * S / 2 } else { 8 * S }, [128, 96, 64][i % 3]))) }
    let wide = { let v = &levels[0].1; let r: Vec<f32> = (0..v.len()).map(|i| 0.8 * v[(i + v.len() - 576) % v.len()]).collect(); each(&cases, |_, c| alone(c, v, &r, if c.kind == "random" { 3 * S / 2 } else { 4 * S }, 128)) };
    println!("\n== 1. ALONE: {} cases, 2 levels mono + stereo, {:.0} s", cases.len(), clock.elapsed().as_secs_f32());
    println!("{:18} {:>7} {:>7} {:>7} | silent of 300 random at -20 / -35 | not finite | loudest peak dBFS", "START VALUES", "-20 dB", "-35 dB", "stereo");
    let mut by: BTreeMap<&str, Vec<usize>> = BTreeMap::new(); for (i, c) in cases.iter().enumerate() { by.entry(&c.n).or_default().push(i) }
    let deaf = |h: &Heard| h.all < -20.0 || h.end < -20.0 || h.bad;
    for (n, ids) in &by {
        let s = *ids.iter().find(|i| cases[**i].kind == "start").unwrap();
        let count = |q: &Vec<Heard>| ids.iter().filter(|i| cases[**i].kind == "random" && deaf(&q[**i])).count();
        let bad = ids.iter().filter(|i| quiet[0][**i].bad || quiet[1][**i].bad || wide[**i].bad).count();
        let peak = ids.iter().map(|i| quiet[0][*i].peak).fold(-200.0, f32::max);
        println!("{n:18} {:7.1} {:7.1} {:7.1} | {:3} / {:3} | {bad} | {peak:.0}{}", quiet[0][s].all, quiet[1][s].all, wide[s].all, count(&quiet[0]), count(&quiet[1]), if deaf(&quiet[0][s]) || deaf(&quiet[1][s]) || deaf(&wide[s]) { "   <<< START VALUES SILENT" } else { "" });
    }
    println!("\nONE VALUE AT ITS END, silent or not finite (level at -20 / -35, second half at -20 / -35)");
    for (i, c) in cases.iter().enumerate() { if c.kind == "end" && (deaf(&quiet[0][i]) || deaf(&quiet[1][i]) || deaf(&wide[i])) { println!("  {:18} {:28} {:6.1} {:6.1} | {:6.1} {:6.1} | stereo {:6.1}{}", c.n, c.what, quiet[0][i].all, quiet[1][i].all, quiet[0][i].end, quiet[1][i].end, wide[i].all, if quiet[0][i].bad { " NOT FINITE" } else { "" }) } }

    // ---- 2. long: does a loop grow? ----
    let long: Vec<&Case> = by.values().flat_map(|ids| ids.iter().map(|i| &cases[*i]).filter(|c| c.kind != "random").chain(ids.iter().map(|i| &cases[*i]).filter(|c| c.kind == "random").take(60))).collect();
    let g = each(&long, |_, c| alone(c, &levels[0].1, &levels[0].1, 40 * S, 128));
    println!("\n== 2. 40 s LONG, {} cases: grows more than 3 dB between the first and the last 8 s", long.len());
    let mut seen: BTreeMap<&str, (usize, f32, f32, String)> = BTreeMap::new();
    for (c, h) in long.iter().zip(&g) { if h.grow > 3.0 || h.bad { let e = seen.entry(&c.n).or_insert((0, 0.0, -200.0, String::new())); e.0 += 1; if h.grow > e.1 { *e = (e.0, h.grow, h.peak, c.what.clone()) } } }
    for (n, (k, g, p, w)) in seen { println!("  {n:18} {k:3} cases, worst +{g:.1} dB, peak {p:.0} dBFS: {w}") }

    // ---- 2b. a quieter and quieter voice in the start values ----
    print!("\n== 2b. START VALUES under -20 dB for a voice at:");
    for (n, ids) in &by { let c = &cases[*ids.iter().find(|i| cases[**i].kind == "start").unwrap()]; if let Some(l) = (30..=60).step_by(1).find(|l| { let v = at(-(*l as f32)); alone(c, &v, &v, 8 * S, 128).all < -20.0 }) { print!(" {n} -{l} dB;") } }
    // ---- 2c. Shimmer feeds itself ----
    println!("\n\n== 2c. SHIMMER [Mix, Modulation, Tail, Diffusion]: growth of its loop in dB each second (from 20 to 60 s; the voice stops after 8 s)");
    let grid: Vec<[f64; 4]> = [0.0, 50.0, 100.0].iter().flat_map(|m| [0.0, 30.0, 60.0, 100.0].into_iter().flat_map(move |d| (4..=10).map(move |t| [40.0, *m, t as f64 * 10.0, d]))).collect();
    let speed = each(&grid, |_, v| { let mut f = make("Shimmer").unwrap(); f.set(&vals(v)); let mut top = [1e-9f32; 2]; for b in 0..60 * S / 128 { let (mut x, mut y) = ([0.0f32; 128], [0.0f32; 128]); if b * 128 < 8 * S { for i in 0..128 { x[i] = levels[0].1[b * 128 + i]; y[i] = x[i] } } f.run(&mut x, &mut y); let t = b * 128 / S; let k = if (16..20).contains(&t) { 0 } else if t >= 56 { 1 } else { continue }; for s in x { top[k] = top[k].max(s.abs()) } } 20.0 * (top[1] / top[0]).log10() / 40.0 });
    for (v, s) in grid.chunks(7).zip(speed.chunks(7)) { println!("  Modulation {:3} Diffusion {:3}: Tail 40..100 = {}", v[0][1], v[0][3], s.iter().map(|x| format!("{x:+5.1}")).collect::<Vec<_>>().join(" ")) }
    for v in [[40.0, 50.0, 100.0, 60.0], [0.0, 50.0, 100.0, 60.0], [40.0, 100.0, 100.0, 0.0], [40.0, 50.0, 80.0, 60.0]] {
        let mut f = make("Shimmer").unwrap(); f.set(&vals(&v)); let (mut over, mut dead) = (None, None);
        for b in 0..1200 * S / 128 { let (mut x, mut y) = ([0.0f32; 128], [0.0f32; 128]); for i in 0..128 { x[i] = levels[0].1[(b * 128 + i) % levels[0].1.len()]; y[i] = x[i] } f.run(&mut x, &mut y); let t = b as f32 * 128.0 / S as f32; if over.is_none() && x.iter().any(|s| s.abs() > 1.0) { over = Some(t) } if x.iter().any(|s| !s.is_finite()) { dead = Some(t); break } }
        let mut after = 0; if dead.is_some() { f.set(&vals(&[40.0, 50.0, 30.0, 60.0])); for b in 0..60 * S / 128 { let (mut x, mut y) = ([0.0f32; 128], [0.0f32; 128]); for i in 0..128 { x[i] = levels[0].1[(b * 128 + i) % levels[0].1.len()]; y[i] = x[i] } f.run(&mut x, &mut y); if x.iter().all(|s| s.is_finite()) { after += 1 } } }
        println!("  {v:?}: over full scale after {over:?} s, not a number (the track is silent) after {dead:?} s, blocks with sound in the 60 s after the start values came back: {after}");
    }

    // ---- 2d. the same live, in the engine: Vocal Verb and Shimmer with a long Tail, then what a person does to get the voice back ----
    println!("\n== 2d. LIVE ENGINE: Vocal Verb > Shimmer (Mix 0 or 40, Tail 100), the song goes round 8 s; level of the voice in the last 8 s against dry");
    let tries: Vec<(f64, &str)> = [0.0, 40.0].into_iter().flat_map(|m| ["values back to the start values", "Shimmer off", "stop 3 s, play", "no effects", "Shimmer deleted"].map(|w| (m, w))).collect();
    for line in each(&tries, |i, (mix, what)| {
        let dir = std::env::temp_dir().join(format!("lb-shimmer-{}-{i}", std::process::id())); std::fs::create_dir_all(&dir).unwrap();
        let e = Engine::open(&dir).unwrap();
        let say = |v: Value| -> Value { let r: Value = serde_json::from_str(&e.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() };
        let raw = dir.join("in.f32"); std::fs::write(&raw, levels[0].1.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        let clip = say(json!({"cmd": "clip.import", "path": raw, "rate": 48_000, "channels": 1, "name": "V"}))["clip"].clone();
        let song = |fx: Value| { say(json!({"cmd": "session.set", "song": {"tracks": [{"id": "a", "vol": 0.7079458, "pan": 0.5, "sound": null, "silent": false, "fx": fx, "audio": [{"clip": clip, "at": 0, "dur": 8}]}], "beat": 0.5, "beats": 4, "master": 0.7079458, "end": 8.0, "cycle": [0, 8], "armed": "a"}})); };
        let hear = |s: usize| -> f32 { let mut o = vec![]; for _ in 0..s * 250 { let mut b = [0.0f32; 384]; e.process(None, &mut b); o.extend(b) } db(&o) };
        let verb = json!({"name": "Vocal Verb", "on": true, "v": [50, 25, 19, 18, -23.2, 1, 0]});
        let shim = |on: bool, m: f64, t: f64| json!({"name": "Shimmer", "on": on, "v": [m, 50, t, 60]});
        song(json!([])); say(json!({"cmd": "transport.play", "at": 0})); let dry = hear(8);
        song(json!([verb, shim(true, *mix, 100.0)]));
        let way: Vec<String> = (0..30).map(|_| format!("{:+.0}", hear(8) - dry)).collect();
        match *what { "values back to the start values" => song(json!([verb, shim(true, 40.0, 30.0)])), "Shimmer off" => song(json!([verb, shim(false, *mix, 100.0)])), "no effects" => song(json!([])), "Shimmer deleted" => song(json!([verb])), _ => { say(json!({"cmd": "transport.stop"})); hear(3); say(json!({"cmd": "transport.play", "at": 0})); } }
        let after: Vec<String> = (0..4).map(|_| format!("{:+.0}", hear(8) - dry)).collect();
        drop(e); let _ = std::fs::remove_dir_all(&dir);
        format!("  Mix {mix:2}: each 8 s = {} || {what}: {}", way.join(" "), after.join(" "))
    }) { println!("{line}") }

    // ---- 3. chains, as a file ----
    let index: BTreeMap<(String, String), usize> = cases.iter().enumerate().map(|(i, c)| ((c.n.clone(), c.what.clone()), i)).collect();
    let start: Vec<&Case> = cases.iter().filter(|c| c.kind == "start").collect();
    let random: Vec<&Case> = cases.iter().filter(|c| c.kind == "random").collect();
    let pick = |seed: usize, from: &[&'_ Case]| -> Vec<Case> { let mut g = Rng((seed as u32).wrapping_mul(2_654_435_761) | 1); for _ in 0..5 { g.bits(); } (0..2 + g.below(4)).map(|_| from[g.below(from.len())].clone()).collect() };
    let clips: Vec<Arc<Clip>> = levels.iter().map(|(_, v)| Arc::new(Clip { audio: v.clone().into(), stereo: false })).collect();
    let dry: Vec<Vec<f32>> = clips.iter().map(|c| file(&[], c, 8 * S)).collect();
    for (what, from) in [("START VALUES", &start), ("RANDOM VALUES", &random)] {
        let list: Vec<(usize, Vec<Case>)> = (0..chains).map(|i| (i % 2, pick(i + 1, from))).collect();
        let got = each(&list, |_, (k, c)| { let c: Vec<&Case> = c.iter().collect(); let x = file(&c, &clips[*k], 8 * S); (part(&x, &dry[*k], 0.0, 8.0), part(&x, &dry[*k], 4.0, 8.0), x[x.len() - 9600..].iter().all(|s| *s == 0.0)) });
        let (mut silent, mut why, mut odd) = ([0; 2], BTreeMap::<String, usize>::new(), vec![]);
        for ((k, c), (a, e, zero)) in list.iter().zip(&got) { if *a < -20.0 || *e < -20.0 {
            silent[*k] += 1;
            let guilty: Vec<&str> = c.iter().filter(|c| deaf(&quiet[*k][index[&(c.n.clone(), c.what.clone())]])).map(|c| c.n.as_str()).collect();
            if guilty.is_empty() { odd.push(format!("  at {} dB: {a:.1} / second half {e:.1}{}: {}", levels[*k].0, if *zero { " ZERO" } else { "" }, names(&c.iter().collect::<Vec<_>>()))) } else { for g in guilty { *why.entry(g.into()).or_default() += 1 } }
        } }
        println!("\n== 3. {chains} CHAINS of 2 to 5, {what}, as a file: silent {} of {} at -20 dB, {} of {} at -35 dB", silent[0], chains / 2, silent[1], chains / 2);
        println!("  one effect of the chain is silent alone too: {why:?}");
        let mut low: Vec<(f32, String)> = list.iter().zip(&got).map(|((k, c), g)| (g.0, format!("{} dB: {}", levels[*k].0, names(&c.iter().collect::<Vec<_>>())))).collect(); low.sort_by(|a, b| a.0.total_cmp(&b.0));
        println!("  under -12 dB: {}, middle {:.1} dB, lowest: {}", low.iter().filter(|x| x.0 < -12.0).count(), low[low.len() / 2].0, low.iter().take(4).map(|x| format!("{:.1} at {}", x.0, x.1)).collect::<Vec<_>>().join(" ; "));
        println!("  silent only together: {}", odd.len()); for o in odd.iter().take(25) { println!("{o}") }
    }
    let ours: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(&arg[2]).unwrap()).unwrap();
    println!("\n== our {} presets, under -12 dB:", ours.len());
    for p in &ours { let c: Vec<Case> = p["fx"].as_array().unwrap().iter().filter(|x| x["on"] == true).map(|x| Case { n: x["name"].as_str().unwrap().into(), kind: String::new(), what: String::new(), v: x["v"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect() }).collect(); let r: Vec<&Case> = c.iter().collect();
        let d = [0, 1].map(|k| part(&file(&r, &clips[k], 6 * S), &dry[k], 0.0, 6.0)); if d[0] < -12.0 || d[1] < -12.0 { println!("  {:24} {:6.1} {:6.1}  {}", p["name"], d[0], d[1], names(&r)) } }

    // ---- 4. live: presets and values change while the song plays or while the microphone is heard ----
    let clock = std::time::Instant::now();
    // Random values that are fine alone, so that a silent end is a fault of the change.
    let fine: [Vec<&Case>; 2] = [0, 1].map(|k| cases.iter().enumerate().filter(|(i, c)| c.kind != "end" && !deaf(&quiet[k][*i]) && quiet[k][*i].all > -12.0).map(|(_, c)| c).collect());
    let runs: Vec<usize> = (0..lives).collect();
    let root = std::env::temp_dir().join(format!("lb-silent-{}", std::process::id()));
    let got = each(&runs, |_, &i| {
        let (k, block, mic, rate, tuner) = (i % 2, [96, 192][i / 2 % 2], i / 4 % 3 == 2, [48_000, 44_100][i / 12 % 2], i / 24 % 2 == 1);
        let dir = root.join(format!("{i}")); std::fs::create_dir_all(&dir).unwrap();
        let e = Engine::open(&dir).unwrap();
        let say = |v: Value| -> Value { let r: Value = serde_json::from_str(&e.command(&v.to_string())).unwrap(); assert_eq!(r["ok"], true, "{r}"); r["result"].clone() };
        let v = &levels[k].1;
        // A clip of 44100 Hz comes in through the converter, with its own number of samples.
        let x: Vec<f32> = if rate == 48_000 { v.clone() } else { (0..v.len() * 147 / 160).map(|i| { let p = i as f64 * 160.0 / 147.0; let j = p as usize; v[j] + (v[(j + 1).min(v.len() - 1)] - v[j]) * (p - j as f64) as f32 }).collect() };
        let raw = dir.join("in.f32"); std::fs::write(&raw, x.iter().flat_map(|s| s.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
        let clip = say(json!({"cmd": "clip.import", "path": raw, "rate": rate, "channels": 1, "name": "V"}))["clip"].clone();
        say(json!({"cmd": "route.set", "name": "Wire", "headphones": true, "bluetooth": false, "latencyMs": 0}));
        let song = |chain: &[&Case]| { let mut t = json!({"id": "a", "vol": 0.7079458, "pan": 0.5, "sound": null, "silent": false, "fx": fxjson(chain), "audio": if mic { json!([]) } else { json!([{"clip": clip, "at": 0, "dur": 8}]) }}); if tuner { t["pitch"] = json!({"key": 0, "scale": "Chromatic", "amount": 0.5, "effect": "Classic", "harmony": 0, "algo": "Original"}) }
            say(json!({"cmd": "session.set", "song": {"tracks": [t], "beat": 0.5, "beats": 4, "master": 0.7079458, "end": 8.0, "armed": "a"}})); };
        let go = |plan: &dyn Fn(usize, &dyn Fn(&[&Case]))| -> Vec<f32> {
            song(&[]); if mic { say(json!({"cmd": "monitor.set", "on": true})); } else { say(json!({"cmd": "transport.play", "at": 0})); }
            let (mut out, mut at) = (Vec::with_capacity(8 * S * 2), 0);
            while at + block <= 8 * S { plan(at / block, &song); let mut o = vec![0.0f32; block * 2]; e.process(Some(&v[at..at + block]), &mut o); out.extend(o); at += block }
            say(json!({"cmd": "transport.stop"})); if mic { say(json!({"cmd": "monitor.set", "on": false})); }
            // The strip gets clean: 11 s of nothing.
            for _ in 0..11 * S / 192 { e.process(None, &mut [0.0f32; 384]) }
            out
        };
        let dry = go(&|_, _| ());
        let (a, b, z): (Vec<Case>, Vec<Case>, Vec<Case>) = (pick(i * 3 + 7, &random), pick(i * 3 + 8, &fine[k]), pick(i * 3 + 9, &random));
        let (a, b, z): (Vec<&Case>, Vec<&Case>, Vec<&Case>) = (a.iter().collect(), b.iter().collect(), z.iter().collect());
        let each = |s: f64| (s * S as f64) as usize / block;
        // Any chain at 0.5 s (silent ones too), ours at 1.5 s, a finger on its values from 2 to 2.6 s, its own values again; measured from 4.5 to 5.8 s. Then no effect at all, measured from 7.2 to 7.9 s.
        let turned = |j: usize| -> Vec<Case> { b.iter().enumerate().map(|(m, c)| { let mut g = Rng((i * 97 + j * 13 + m) as u32 | 1); g.bits(); g.bits(); let same: Vec<&&Case> = random.iter().filter(|r| r.n == c.n).collect(); same[g.below(same.len())].to_owned().clone() }).collect() };
        let changed = go(&|t, song| {
            if t == each(0.5) { song(&a) } if t == each(1.0) { song(&z) } if t == each(1.5) { song(&b) }
            if (each(2.0)..each(2.6)).contains(&t) && t % 8 == 0 { let c = turned(t); song(&c.iter().collect::<Vec<_>>()) }
            if t == each(2.6) { song(&b) } if t == each(6.0) { song(&[]) }
        });
        let still = go(&|t, song| if t == 0 { song(&b) });
        drop(e); let _ = std::fs::remove_dir_all(&dir);
        let d = |x: &[f32], p, q| part(x, &dry, p, q);
        let mode = format!("{} dB, blocks {block}, {}, {rate} Hz{}", levels[k].0, if mic { "microphone" } else { "song" }, if tuner { ", tuner" } else { "" });
        (d(&changed, 4.5, 5.8), d(&still, 4.5, 5.8), d(&changed, 7.2, 7.9), mode, names(&b), names(&a), names(&z), db(&dry[(4.5 * 96_000.0) as usize..(5.8 * 96_000.0) as usize]))
    });
    let _ = std::fs::remove_dir_all(&root);
    println!("\n== 4. LIVE: {lives} runs, {:.0} s. After other chains and a finger on the values, against the same chain from the start.", clock.elapsed().as_secs_f32());
    let worst = |v: Vec<f32>| { let mut v = v; v.sort_by(f32::total_cmp); (v[0], v[v.len() / 2], v[v.len() - 1]) };
    println!("  changed - still: lowest, middle, highest {:?}", worst(got.iter().map(|g| g.0 - g.1).collect()));
    println!("  no effects again - dry: lowest, middle, highest {:?}", worst(got.iter().map(|g| g.2).collect()));
    println!("  dry level lowest {:.1}", got.iter().map(|g| g.7).fold(0.0, f32::min));
    println!("  silent (under -20 dB) after the changes: {}; the same chain without changes: {}", got.iter().filter(|g| g.0 < -20.0).count(), got.iter().filter(|g| g.1 < -20.0).count());
    let mut n = 0;
    for g in &got { if g.0 < -20.0 || g.1 < -20.0 || (g.0 - g.1).abs() > 6.0 || g.2.abs() > 3.0 { n += 1; if n <= 40 { println!("  {:6.1} still {:6.1} back {:5.1} | {} | {} | before: {} / {}", g.0, g.1, g.2, g.3, g.4, g.5, g.6) } } }
    println!("  {n} runs listed or left out");
}
