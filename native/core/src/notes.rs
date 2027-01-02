//! A sung or played line becomes notes: Audio-to-MIDI, Retune and the Harmonizer. It knows the whole sound, so each moment is judged together with what comes before and after it.
use crate::bits::*;

/// One note: start and length (s), its key, its force (0..1), and the pitch that was really sung, with its part of a semitone.
pub type Note = (f64, f64, i32, f32, f64);

/// 10 ms between two moments. The sound is taken at 12 kHz, and for the low tones at 6 kHz.
const DOWN: usize = 4;
const STEP: usize = 120;
const MOMENT: f64 = 0.01;
const N: usize = 512;
/// The keys that it knows: C1 to B7.
const LOW: i32 = 24;
const KEYS: usize = 84;

/// A tone that a moment can have: key with its part, and how badly it fits (0 = a clear tone).
type Tone = (f32, f32);
const MOST: usize = 8;
struct Moment { tones: [Tone; MOST], count: usize, /** With the tones of a chord that has no clear tone. */ all: usize, /** Power. */ loud: f32, /** How much came new since 20 ms, as doublings of the power, over all bands. */ rise: f32, /** The sound gets no louder here. */ falls: bool, bands: [f32; BANDS] }

struct Ear { fft: Box<dsp::rfft::FftTables<{ N + 1 }>>, fade: Vec<f32>, /** What the window itself does to a tone that is compared with itself so much later. */ own: Vec<f32>, a: Vec<f32>, same: Vec<f32>, re: Vec<f32>, im: Vec<f32>, p: Vec<f32>, s1: Vec<f32>, s2: Vec<f32> }
impl Ear {
    fn new() -> Self {
        // SAFETY: only numbers. `init` sets them.
        let mut fft: Box<dsp::rfft::FftTables<{ N + 1 }>> = unsafe { Box::<dsp::rfft::FftTables<{ N + 1 }>>::new_zeroed().assume_init() };
        fft.init(2 * N);
        let mut e = Self { fft, fade: (0..N).map(|i| window((i as f32 + 0.5) / N as f32)).collect(), own: vec![], a: vec![0.0; 2 * N], same: vec![0.0; 2 * N], re: vec![0.0; N + 1], im: vec![0.0; N + 1], p: vec![0.0; N + 1], s1: vec![0.0; N], s2: vec![0.0; N] };
        e.hear(&[1.0; N], 0);
        e.own = e.same[..N].iter().map(|v| (v / e.same[0]).max(1e-3)).collect();
        e
    }
    /// The sound around `mid`: its power at each tone goes to `p`, and how much it is like itself after each time to `same`.
    fn hear(&mut self, x: &[f32], mid: usize) {
        for i in 0..N { self.a[i] = (mid + i).checked_sub(if self.own.is_empty() { 0 } else { N / 2 }).and_then(|k| x.get(k)).map_or(0.0, |s| s * self.fade[i]) }
        self.a[N..].fill(0.0);
        self.fft.forward(&self.a, &mut self.re, &mut self.im, &mut self.s1, &mut self.s2);
        for i in 0..=N { self.p[i] = self.re[i] * self.re[i] + self.im[i] * self.im[i] }
        self.im.fill(0.0);
        self.fft.inverse(&self.p, &self.im, &mut self.same, &mut self.s1, &mut self.s2);
    }
    /// The tones between two times (in samples), the sound has `rate` samples in a second.
    fn tones(&self, rate: f32, from: usize, to: usize, put: &mut dyn FnMut(Tone)) {
        let all = self.same[0].max(1e-12);
        let (bin, top) = (rate / (2 * N) as f32, self.p[2..].iter().copied().fold(0.0f32, f32::max));
        let like = |k: usize| self.same[k] / (all * self.own[k]);
        for k in from..=to {
            let (l, m, r) = (like(k - 1), like(k), like(k + 1));
            if m < 0.35 || m < l || m <= r { continue }
            let peak = |l: f32, m: f32, r: f32| { let d = 0.5 * (l - r) / (l - 2.0 * m + r).min(-1e-9); (d.clamp(-0.5, 0.5), m - 0.25 * (l - r) * d) };
            let (d, good) = peak(l, m, r);
            // A high tone has only a few samples in one wave. The place after many waves says it more exactly.
            let (mut wave, mut many) = (k as f32 + d, 1.0f32);
            while wave * many * 2.0 < 110.0 {
                let at = (wave * many * 2.0).round() as usize;
                let Some(k) = (at - 1..=at + 1).find(|&k| like(k) >= like(k - 1) && like(k) > like(k + 1)) else { break };
                if like(k) < good * 0.8 { break }
                many *= 2.0; wave = (k as f32 + peak(like(k - 1), like(k), like(k + 1)).0) / many;
            }
            let hz = rate / wave;
            let bad = (1.0 - good.min(1.0)) + 0.03 * (4000.0 / hz).log2();
            // Two or three tones of a chord are often like the partials of one deep tone that nobody plays. Then these tones count, the strongest ones first.
            let part = |h: f32| { let c = (hz * h / bin).round() as usize; (c.saturating_sub(1)..=c + 1).filter_map(|i| self.p.get(i)).fold(0.0f32, |a, v| a.max(*v)) };
            // A real tone has its first partial, or one of the next two and the partials that no chord has.
            let first = part(1.0);
            // A rough voice gets softer and louder with each third, fourth or fifth wave. Then only that looks like a deep tone: its strong partial is the voice.
            let beside = |h: f32| { let (l, v, r) = (part(h - 1.0), part(h), part(h + 1.0)); l.max(r) < 0.4 * v && l.min(r) > (0.5 * l.max(r)).max(0.05 * v) };
            // Beside these two tones there is nothing more. The first vowel tone of a voice gets softer on both sides, step by step.
            let waves = |n: &f32| first.max(if *n > 3.0 { part(2.0) } else { 0.0 }) < 0.02 * part(*n) && part(n - 2.0) < 0.15 * part(n - 1.0) && beside(*n) && beside(2.0 * n) && like((wave / n).round() as usize) > 0.6;
            if let Some(n) = [3.0, 4.0, 5.0].iter().find(|n| waves(n)) { put((69.0 + 12.0 * (hz * n / 440.0).log2(), bad)); continue }
            // Not the edge of a strong partial beside it.
            let real = |h: f32| { let v = part(h); if v > 0.1 * part(h - 1.0).max(part(h + 1.0)) { v } else { 0.0 } };
            let own = if first.max(part(2.0)).max(part(3.0)) < top * 0.02 { real(7.0).min(real(9.0)).min(real(11.0)) } else { part(7.0).max(part(11.0)).max(if first > top * 0.03 { first } else { (first * 0.1).max(0.4 * first.min(part(3.0))) }) } / top;
            if own > 1e-3 { put((69.0 + 12.0 * (hz / 440.0).log2(), bad + 0.02 * (0.03 / own).log2().max(0.0))); continue }
            for h in 2..=8 { let p = part(h as f32); if p > top * 0.03 { put((69.0 + 12.0 * (hz * h as f32 / 440.0).log2(), bad + 0.1 + 0.03 * (top / p).log2())) } }
        }
    }
    /// The strongest tones above 80 Hz, if the first one has a large part of the power.
    fn strongest(&self, rate: f32, put: &mut dyn FnMut(Tone)) {
        let (p, bin) = (&self.p, rate / (2 * N) as f32);
        let from = (80.0 / bin) as usize;
        let k = (from..N - 4).max_by(|a, b| p[*a].total_cmp(&p[*b])).unwrap_or(from);
        if p[k - 4..=k + 4].iter().sum::<f32>() < 0.15 * p.iter().sum::<f32>() { return }
        for i in from..N - 4 {
            let (l, m, r) = (p[i - 1], p[i], p[i + 1]);
            if m > 0.1 * p[k] && m > l && m >= r { put((69.0 + 12.0 * ((i as f32 + 0.5 * (l - r) / (l - 2.0 * m + r).min(-1e-12)) * bin / 440.0).log2(), CROWD + 0.03 * (p[k] / m).log2())) }
        }
    }
}

/// From this on, a tone is not clear.
const CROWD: f32 = 0.4;
const BANDS: usize = 24;
/// Below this power there is no sound at all.
pub const SILENT: f32 = 1e-11;
/// The value that a tenth of the moments stay under, and the one that only a twentieth goes over. The silence before a region that starts late says nothing about the take: of all silence only a little counts.
fn limits(list: &[Moment], of: impl Fn(&Moment) -> f32) -> (f32, f32) {
    let mut v: Vec<f32> = list.iter().filter(|m| m.loud > SILENT).map(of).collect();
    v.resize(v.len() + (list.len() - v.len()).min(v.len() / 12), 0.0);
    if v.is_empty() { return (0.0, 0.0) }
    let n = v.len();
    let top = *v.select_nth_unstable_by(n * 19 / 20, f32::total_cmp).1;
    (*v.select_nth_unstable_by(n / 10, f32::total_cmp).1, top)
}
fn listen(x: &[f32]) -> (Vec<Moment>, Vec<f32>) {
    // Without the rumble of a room, and with the tones up to 4.6 kHz.
    let mut f = [Bq::new(Shape::Low, 4600.0, 0.541, 0.0), Bq::new(Shape::Low, 4600.0, 1.307, 0.0), Bq::new(Shape::High, 28.0, 0.7, 0.0)];
    let high: Vec<f32> = x.iter().enumerate().filter_map(|(i, s)| { let y = f.iter_mut().fold(if s.is_finite() { *s } else { 0.0 }, |y, f| f.run(0, y)); (i % DOWN == 0).then_some(y) }).collect();
    let mut f = [0.541, 1.307].map(|q| Bq::new(Shape::Low, 1800.0 * DOWN as f32, q, 0.0));
    let low: Vec<f32> = high.iter().enumerate().filter_map(|(i, s)| { let y = f.iter_mut().fold(*s, |y, f| f.run(0, y)); (i % 2 == 0).then_some(y) }).collect();
    let edge = |b: usize| (4.0 * 120f32.powf(b as f32 / BANDS as f32)) as usize;
    let edges: Vec<usize> = (0..=BANDS).map(edge).collect();
    let mut ear = Ear::new();
    let mut list: Vec<Moment> = (0..high.len().div_ceil(STEP)).map(|i| {
        let mut m = Moment { tones: [(0.0, 0.0); MOST], count: 0, all: 0, loud: 0.0, rise: 0.0, falls: false, bands: [0.0; BANDS] };
        let mut all: Vec<Tone> = vec![];
        ear.hear(&high, i * STEP);
        m.loud = ear.same[0] / (N as f32 * 0.375);
        ear.tones(12_000.0, 3, 120, &mut |t| all.push(t));
        m.bands = std::array::from_fn(|b| ear.p[edges[b]..edges[b + 1].max(edges[b] + 1)].iter().sum());
        ear.hear(&low, i * STEP / 2);
        ear.tones(6_000.0, 50, 200, &mut |t| all.push(t));
        all.sort_by(|a, b| a.1.total_cmp(&b.1));
        all.truncate(MOST - 3);
        m.count = all.len();
        if all.iter().all(|t| t.1 > CROWD) { ear.strongest(6_000.0, &mut |t| all.push(t)) }
        m.all = all.len().min(MOST);
        m.tones[..m.all].copy_from_slice(&all[..m.all]);
        m
    }).collect();
    // What sounds in each band when nobody sings is no news.
    let mut top = 0.0f32;
    let calm: [f32; BANDS] = std::array::from_fn(|b| { let (low, high) = limits(&list, |m| m.bands[b]); top = top.max(high); low });
    for i in 2..list.len() {
        let (was, now, loud) = (list[i - 2].bands, list[i].bands, |k: usize| list.get(i + k).map_or(0.0, |m| m.loud));
        // The end of a note makes noise too, but then the sound goes on to get softer.
        let (before, after) = (list[i - 2..=i].iter().fold(f32::MAX, |a, m| a.min(m.loud)), (1..5).map(loud).fold(0.0, f32::max));
        if after < list[i - 1].loud * 1.1 && loud(7) < loud(3) * 0.6 { continue }
        let rise = (0..BANDS).map(|b| { let g = (4.0 * calm[b]).min(top * 1e-3) + top * 1e-5 + 1e-6; ((now[b] + g) / (was[b] + g)).log2().max(0.0) }).sum::<f32>() / BANDS as f32;
        if rise > 0.0 { list[i].falls = after < list[i - 1].loud * 1.1; list[i].rise = rise + ((after + 1e-7) / (before + 1e-7)).log2().clamp(0.0, 4.0) * 0.3 }
    }
    // A chord with many voices has no clear tone. Then its strongest tones count, but not where a note just starts.
    for i in 0..list.len() { if list[i].all > list[i].count && list[i.saturating_sub(3)..(i + 4).min(list.len())].iter().all(|m| m.rise < 1.5) { list[i].count = list[i].all } }
    (list, high)
}

/// What a moment costs: no tone near the key of the note, and a clear tone in a rest. What a new note costs, and the way into a rest and out of it.
const FAR: f32 = 0.9;
const REST: f32 = 0.5;
const NEW: f32 = 1.5;
const WAY: f32 = 0.7;
/// From this strength on, something new starts in a note that goes on: the same key again.
const AGAIN: f32 = 1.0;

pub fn sung(x: &[f32]) -> Vec<Note> {
    if x.is_empty() { return vec![] }
    let (list, high) = listen(x);
    let (floor, top) = limits(&list, |m| m.loud);
    let gate = (floor * 3.0).clamp(top * 1e-4, top * 1e-3).max(1e-6);
    // How far the whole take is beside the tuning of a piano.
    let (c, s, n) = list.iter().filter(|m| m.loud > gate && m.count > 0 && m.tones[0].1 < 0.25).fold((0.0f32, 0.0f32, 1e-9f32), |(c, s, n), m| { let a = m.tones[0].0 * std::f32::consts::TAU; (c + a.cos(), s + a.sin(), n + 1.0) });
    let off = if c.hypot(s) / n > 0.5 && n > 100.0 { f32::atan2(s, c) / std::f32::consts::TAU } else { 0.0 };
    // Where something starts: the strongest moments, 50 ms apart.
    let starts: Vec<usize> = (1..list.len()).filter(|&i| list[i].rise > 0.6 && list[i].loud > gate * 0.1 && (i.saturating_sub(4)..(i + 5).min(list.len())).all(|k| list[k].rise < list[i].rise || k >= i && list[k].rise == list[i].rise)).collect();
    let mut hit = vec![0.0f32; list.len() + 2];
    for &i in &starts { for h in &mut hit[i - 1..=i + 1] { *h = (list[i].rise - 0.6).min(1.0) } }
    // The cheapest way through all moments: each one belongs to a key or to a rest. A new note costs less where something starts.
    let quiet = KEYS;
    let mut cost = [0.0f32; KEYS + 1];
    let mut from: Vec<[u8; KEYS + 1]> = Vec::with_capacity(list.len());
    for (m, hit) in list.iter().zip(&hit) {
        let new = NEW * (1.0 - 0.7 * hit);
        let mut here = [FAR; KEYS + 1];
        here[quiet] = REST;
        if m.loud < gate { here = [2.0; KEYS + 1]; here[quiet] = 0.0 }
        else { for (p, bad) in &m.tones[..m.count] { let at = p - off - LOW as f32; for k in (at - 1.5).ceil().max(0.0) as usize..((at + 2.5).max(0.0) as usize).min(KEYS) { let d = at - k as f32; here[k] = here[k].min(bad + 0.5 * d * d) } } }
        let best = (0..KEYS).min_by(|a, b| cost[*a].total_cmp(&cost[*b])).unwrap_or(0);
        let mut back = [0u8; KEYS + 1];
        let was = cost;
        for k in 0..=KEYS {
            let (note, rest) = (was[best] + if k == quiet { WAY } else { new }, if k == quiet { f32::MAX } else { was[quiet] + WAY });
            back[k] = if was[k] <= note.min(rest) { k } else if rest < note { quiet } else { best } as u8;
            cost[k] = was[k].min(note).min(rest) + here[k];
        }
        let least = cost.iter().copied().fold(f32::MAX, f32::min);
        for c in &mut cost { *c -= least }
        from.push(back);
    }
    let mut k = (0..=KEYS).min_by(|a, b| cost[*a].total_cmp(&cost[*b])).unwrap_or(quiet);
    let mut way = vec![quiet; list.len()];
    for i in (0..list.len()).rev() { way[i] = k; k = from[i][k] as usize }
    // How much comes new all the time in a tone that is held: detuned saws and a noisy room move more than a piano.
    let mut held: Vec<f32> = (6..list.len().max(12) - 6).filter(|&i| way[i] != quiet && way[i - 6] == way[i] && way[i + 6] == way[i]).map(|i| list[i].rise).collect();
    held.sort_by(f32::total_cmp);
    let least = AGAIN + 1.5 * held.get(held.len() / 2).copied().unwrap_or(0.0);
    // The same key again: a cut where something new starts.
    let mut cuts: Vec<usize> = (0..=way.len()).filter(|&i| i == 0 || i == way.len() || way[i] != way[i - 1]).collect();
    for (n, &i) in starts.iter().enumerate() {
        // Another vowel makes a voice brighter, but not softer before it: that is no new note.
        let loud = |from: usize, to: usize| list[i.saturating_sub(from)..i + 1 - to].iter().map(|m| m.loud);
        let steady = loud(12, 6.min(i)).fold(0.0, f32::max) < 1.2 * loud(6, 0).fold(f32::MAX, f32::min);
        // A short "n" between two equal notes: the second one begins at its end.
        if list[i].rise < if steady { least.max(2.0) } else { least } || list[i].falls && starts.get(n + 1).is_some_and(|s| *s <= i + 8 && !list[*s].falls) { continue }
        let k = cuts.partition_point(|c| *c <= i);
        if way[i] != quiet && i - cuts[k - 1] >= 5 && k < cuts.len() && cuts[k] - i >= 5 { cuts.insert(k, i) }
    }
    // An "m" has the key of its word, but it is softer and darker, and it does not fade like a string: it is no note of its own.
    for c in (1..cuts.len().saturating_sub(1)).rev() {
        let (a, i, z) = (cuts[c - 1], cuts[c], cuts[c + 1]);
        if way[a] == quiet || way[a] != way[i] { continue }
        let of = |from: usize, to: usize| { let l = list[from..to].iter().map(|m| m.loud); (l.clone().fold(f32::MAX, f32::min), l.fold(0.0, f32::max)) };
        // The part of its power above 500 Hz.
        let bright = |from: usize, to: usize| { let of = |b: usize| list[from..to].iter().flat_map(|m| &m.bands[b..]).sum::<f32>(); of(BANDS / 2) / of(0).max(1e-12) };
        let (before, after) = (a.max(i.saturating_sub(10)), z.min(i + 8));
        let first = i - a <= 15 && of(a, i - 2).1 < 0.6 * of(i, after).1 && of(a + (i - a) / 2, i - 1).0 > 0.6 * of(a, i - 2).1 && bright(a, i - 2) < 0.5 * bright(i, after);
        if first || z - i <= 8 && way.get(z) != Some(&way[i]) && of(i, z).1 < 0.7 * of(before, i).1 && bright(i, z) < 0.5 * bright(before, i - 2) { cuts.remove(c); }
    }
    // A short way from below or above into a note belongs to this note.
    let near = |i: usize| starts.iter().filter(|s| s.abs_diff(i) < 4).map(|s| list[*s].rise).fold(0.0, f32::max);
    for k in (1..cuts.len().saturating_sub(1)).rev() {
        let (a, i, z) = (cuts[k - 1], cuts[k], cuts[k + 1]);
        if way[a] != quiet && way[i] != quiet && way[a] != way[i] && way[a].abs_diff(way[i]) <= 2 && i - a < 8 && z - i > i - a && (near(i) == 0.0 || near(i) < 0.7 * near(a)) { way[a] = way[i]; cuts.remove(k); }
    }
    let clear = |j: usize, k: usize| list[j].tones[..list[j].count].iter().any(|t| (t.0 - off - k as f32 - LOW as f32).abs() < 1.0 && t.1 < 0.35);
    let mut out: Vec<Note> = vec![];
    for (n, c) in cuts.windows(2).enumerate() {
        let (i, end) = (c[0], c[1]);
        if way[i] == quiet || end - i < 4 { continue }
        let key = way[i] as i32 + LOW;
        // The real pitch: without the slide into the note and out of it, and without the ends of a vibrato.
        let cut = if end - i > 12 { 4 } else { 1 };
        let mut sung: Vec<f64> = list[i + cut..end - cut].iter().filter_map(|m| m.tones[..m.count].iter().map(|t| t.0 as f64).min_by(|a, b| (a - key as f64).abs().total_cmp(&(b - key as f64).abs()))).filter(|p| (p - key as f64).abs() < 1.5).collect();
        sung.sort_by(f64::total_cmp);
        let part = sung.len() / 5;
        let sung = &sung[part..sung.len() - part];
        let peak = list[i..end].iter().map(|m| m.loud).fold(0.0, f32::max);
        // The sound starts a little before its tone is clear. It starts much before it, when the tone glides or comes up slowly: then the last note is not clear any more.
        let last = if n == 0 { quiet } else { way[cuts[n - 1]] };
        let near = |s: usize| s <= i + 3 && s + 16 >= i && (last == quiet || s > cuts[n - 1] + 3 && (s + 4 >= i || !(s + 3..i - 1).any(|j| clear(j, last))));
        let at = starts.iter().filter(|s| near(**s)).max_by(|a, b| list[**a].rise.total_cmp(&list[**b].rise)).map_or(i as f64 * MOMENT, |&s| {
            // A consonant or a slide comes before the tone: the note starts with the tone. The stroke of a string is loud at once, and belongs to the note.
            let tone = (i..end).find(|&j| clear(j, way[i])).unwrap_or(i);
            let loud = |k: usize| list.get(k).map_or(0.0, |m| m.loud);
            let (early, full) = (loud(s).max(loud(s + 1)).max(loud(s + 2)), loud(tone + 2));
            if (s + 4..s + 9).contains(&tone) && key > 45 && list[s].rise < 4.0 && full > 0.7 * early || s + 2 < tone && full > 4.0 * early { exact(&high, tone, 0.0) } else { exact(&high, s, 0.9) }
        });
        let end = end as f64 * MOMENT;
        // A short soft tone in an echo or in a breath is no note.
        if end - at < if peak < top * 0.01 { 0.1 } else { 0.045 } { continue }
        if let Some(l) = out.last_mut() { if l.0 + l.1 > at { l.1 = at - l.0 } }
        let sung = if sung.is_empty() { key as f64 } else { sung.iter().sum::<f64>() / sung.len() as f64 };
        // The soft hum of the mains (50 or 60 Hz, or two times that) in a pause is no note.
        if peak < top * 0.01 && [31.35, 34.51, 43.35, 46.51].iter().any(|m| (sung - m).abs() < 0.2) { continue }
        out.push((at, end - at, key, ((((peak / top).sqrt().min(1.0) - 0.25) / 0.75).max(0.04)).sqrt(), sung));
    }
    out.retain(|n| n.1 > 0.045);
    out
}
/// The exact place (s) where a note starts near a moment: the first place where the sound gets louder nearly as quickly as anywhere there.
/// `high` = how much of the slow movement of a low tone stays out.
fn exact(x: &[f32], moment: usize, high: f32) -> f64 {
    const PART: usize = 84;
    let at = |i: usize| x.get(i).copied().unwrap_or(0.0);
    let (from, to) = ((moment * STEP).saturating_sub(4 * STEP), moment * STEP + 3 * STEP);
    let sum: Vec<f32> = std::iter::once(0.0).chain((from..to + PART).scan(0.0, |s, i| { let y = at(i + 1) - high * at(i); *s += y * y; Some(*s) })).collect();
    let up: Vec<f32> = (0..=to - from - PART).map(|k| (sum[k + 2 * PART] - sum[k + PART]).max(0.0).sqrt() - (sum[k + PART] - sum[k]).max(0.0).sqrt()).collect();
    let most = up.iter().copied().fold(0.0, f32::max);
    // No jump of the level and no slow rise, only another tone.
    let power = |from: usize| sum[from + 2 * STEP] - sum[from];
    if most < 0.3 * (sum[sum.len() - 1] * PART as f32 / sum.len() as f32).sqrt() && power(sum.len() - 1 - 2 * STEP) < 2.0 * power(0) { return moment as f64 * MOMENT }
    let first = up.iter().position(|u| *u >= 0.6 * most).unwrap_or(0);
    // From there on to the top of this one rise.
    let k = (first..up.len().min(first + PART)).max_by(|a, b| up[*a].total_cmp(&up[*b])).unwrap_or(first);
    (from + k + PART) as f64 / 12_000.0
}
