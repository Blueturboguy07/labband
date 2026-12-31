//! Loops, beats and single sounds of the library. The name decides what comes out, so the same name always gives the same sound.
use crate::bits::*;
use crate::synth::*;
use std::sync::Arc;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Style { Trap, Drill, House, BoomBap, Lofi, Afro, Rave, Soul }
#[derive(Clone, Copy, Debug)]
pub struct Key { pub root: i32, pub minor: bool }
const MAJOR: [i32; 7] = [0, 2, 4, 5, 7, 9, 11];
const MINOR: [i32; 7] = [0, 2, 3, 5, 7, 8, 10];
impl Key {
    /// Note of a scale step; steps go over several octaves.
    fn at(&self, step: i32, octave: i32) -> i32 { let s = if self.minor { MINOR } else { MAJOR }; self.root + 12 * (octave + 1 + step.div_euclid(7)) + s[step.rem_euclid(7) as usize] }
    /// Reads "G#m", "Ab", "F#min", "C♯ Minor". None = no key in the text.
    pub fn read(text: &str) -> Option<Self> {
        for word in text.split(|c: char| c == '_' || c == ' ' || c == '-') {
            let mut c = word.chars();
            let Some(base) = c.next().and_then(|c| "C D EF G A B".find(c)) else { continue };
            if word.starts_with(' ') { continue }
            let rest: String = c.collect();
            let (shift, rest) = if let Some(r) = rest.strip_prefix(['#', '♯']) { (1, r) } else if let Some(r) = rest.strip_prefix(['b', '♭']) { (-1, r) } else { (0, rest.as_str()) };
            let rest = rest.to_lowercase();
            if rest.is_empty() || matches!(rest.as_str(), "m" | "min" | "minor" | "maj" | "major") {
                return Some(Self { root: (base as i32 + shift).rem_euclid(12), minor: rest.starts_with('m') && !rest.starts_with("maj") || rest.is_empty() && text.to_lowercase().contains("minor") });
            }
        }
        None
    }
}
pub fn style(genre: &str, tempo: f64) -> Style {
    let g = genre.to_lowercase();
    let has = |w: &str| g.contains(w);
    if has("drill") { Style::Drill } else if has("trap") || has("phonk") { Style::Trap } else if has("house") || has("dance") || has("edm") || has("garage") { Style::House } else if has("lofi") { Style::Lofi } else if has("r&b") || has("soul") || has("reggae") { Style::Soul }
    else if has("afro") || has("world") { Style::Afro } else if has("rave") || has("electronic") || has("hardcore") { Style::Rave } else if has("hip hop") || has("rock") { Style::BoomBap }
    else if tempo >= 150.0 { Style::Rave } else if tempo >= 130.0 { Style::Trap } else if tempo >= 118.0 { Style::House } else if tempo >= 100.0 { Style::Afro } else { Style::BoomBap }
}
struct Song { beat: f64, frames: usize, bars: usize, key: Key, style: Style, chords: [i32; 4], rng: Rng }
impl Song {
    fn new(seed: &str, bars: usize, tempo: f64, key: Key, style: Style) -> Self {
        let mut rng = Rng::named(seed);
        let list: [[i32; 4]; 6] = if key.minor { [[0, 5, 2, 6], [0, 3, 5, 4], [0, 0, 5, 6], [0, 6, 5, 6], [0, 2, 5, 3], [5, 6, 0, 0]] } else { [[0, 4, 5, 3], [0, 5, 3, 4], [3, 4, 2, 5], [0, 2, 3, 4], [1, 4, 0, 5], [0, 3, 0, 4]] };
        let chords = list[rng.below(6)];
        let beat = 60.0 / tempo;
        Self { beat, frames: (bars as f64 * 4.0 * beat * FS as f64).round() as usize, bars, key, style, chords, rng }
    }
    fn hit(&self, beat: f64, len: f64, note: i32, vel: f32) -> Hit { Hit { at: (beat * self.beat * FS as f64) as i64, len: (len * self.beat * FS as f64) as i64, note, vel } }
    fn chord(&self, bar: usize) -> i32 { self.chords[bar % 4] }
    fn kit(&self) -> &'static str { match self.style { Style::Trap => "Trap", Style::Drill => "Drill", Style::House => "Chicago House", Style::BoomBap => "Boom Bap", Style::Lofi => "Lofi", Style::Afro => "Afro Latin Percussion", Style::Rave => "909", Style::Soul => "Bedroom" } }
    /// `v` = variation 0..3: more drums with a higher number.
    fn drums(&mut self, v: usize) -> Vec<f32> {
        // Kick, snare or clap, hat, open hat, percussion: 16 steps each, two bars.
        let p: [[&str; 2]; 5] = match self.style {
            Style::Trap => [["x-----x---x-----", "x--x------x---x-"], ["--------x-------", "--------x-------"], ["x-x-x-x-x-x-xxx-", "x-x-xxx-x-x-x-xx"], ["----------------", "------------x---"], ["------x---------", "---x------x-----"]],
            Style::Drill => [["x-----x---------", "--x---x---x-----"], ["------x---------", "------------x---"], ["x--x--x-x--x--x-", "x--x--xxx--x--x-"], ["----------------", "--------------x-"], ["---x------x-----", "----x-----x--x--"]],
            Style::House => [["x---x---x---x---", "x---x---x---x-x-"], ["----x-------x---", "----x-------x---"], ["x-xxx-xxx-xxx-xx", "x-xxx-xxx-xxx-xx"], ["--x---x---x---x-", "--x---x---x---x-"], ["---x------x-----", "---x--x---x---x-"]],
            Style::BoomBap => [["x------x--x-----", "x-x----x--x---x-"], ["----x-------x---", "----x-------x--x"], ["x-x-x-x-x-x-x-x-", "x-x-x-xxx-x-x-x-"], ["--------------x-", "----------------"], ["-------x--------", "------x------x--"]],
            Style::Lofi => [["x-------x-x-----", "x------x--x-----"], ["----x-------x---", "----x-------x---"], ["x-x-x-x-x-x-x-xx", "x-x-x-x-x-xxx-x-"], ["----------------", "--------------x-"], ["-------x------x-", "---x------------"]],
            Style::Afro => [["x---x---x---x---", "x---x---x--xx---"], ["---x--x----x--x-", "---x--x----x-x--"], ["x-x-x-x-x-x-x-x-", "xxx-x-x-xxx-x-x-"], ["------x-------x-", "------x-------x-"], ["x--x--x---x-x---", "x--x--x---x-xx--"]],
            Style::Rave => [["x---x---x---x---", "x---x---x-x-x-xx"], ["----x-------x---", "----x--x----x-x-"], ["--x---x---x---x-", "x-x-x-x-x-x-x-x-"], ["--x---x---x---x-", "--x---x---x---x-"], ["x--x--x--x--x-x-", "x--x--x--x--xxxx"]],
            Style::Soul => [["x-----x---x-----", "x--x------x---x-"], ["----x-------x---", "----x-------x---"], ["x-xxx-x-x-xxx-x-", "x-x-x-xxx-x-x-xx"], ["--------------x-", "----------------"], ["--x------x------", "--x---x--x------"]],
        };
        let sound = Sound::Drums((0..DRUMS).map(|i| Arc::new(drum(self.kit(), i))).collect());
        let notes = [0, if matches!(self.style, Style::Trap | Style::House | Style::Rave) { 3 } else if self.style == Style::Afro { 1 } else { 2 }, 6, 8, 9];
        let parts: &[usize] = match v { 0 => &[0, 1, 2, 3], 1 => &[0, 1, 2, 3, 4], 2 => &[2, 3, 4], _ => &[0, 4] };
        let swing = match self.style { Style::BoomBap | Style::Lofi => 0.05, Style::Soul => 0.035, _ => 0.0 };
        let mut hits = vec![];
        for bar in 0..self.bars { for &k in parts { for (i, c) in p[k][bar % 2].bytes().enumerate() { if c == b'x' {
            let vel = [0.95, 0.85, 0.55, 0.6, 0.6][k] * (0.85 + 0.15 * self.rng.unit()) * if k == 2 && i % 4 != 0 { 0.75 } else { 1.0 };
            hits.push(self.hit(bar as f64 * 4.0 + i as f64 * 0.25 + if i % 2 == 1 { swing } else { 0.0 }, 0.25, notes[k], vel));
        } } } }
        if v < 2 { hits.push(self.hit(0.0, 1.0, 10, 0.5)) }
        play(&sound, &hits, self.frames)
    }
    fn bass(&mut self, v: usize) -> Vec<f32> {
        let deep = matches!(self.style, Style::Trap | Style::Drill);
        let p = patch(["sub", "Round Bass", "Acid Bass", "Grit Bass"][if deep { [0, 0, 3, 0][v] } else if self.style == Style::House || self.style == Style::Rave { [1, 2, 1, 3][v] } else { [1, 0, 1, 3][v] }]);
        let rhythm: &str = match (self.style, v) { (Style::Trap | Style::Drill, 0) => "x-----x---x-----", (Style::Trap | Style::Drill, _) => "x--x--x---x---x-", (Style::House | Style::Rave, 0) => "--x---x---x---x-", (Style::House | Style::Rave, _) => "--x-x-xx--x-x-x-", (Style::Afro, _) => "x--x--x---x-x---", (_, 0) => "x-------x-x-----", _ => "x--x--x-x---x-x-" };
        let mut hits = vec![];
        for bar in 0..self.bars {
            let steps: Vec<usize> = rhythm.bytes().enumerate().filter(|(_, c)| *c == b'x').map(|(i, _)| i).collect();
            for (j, i) in steps.iter().enumerate() {
                let next = steps.get(j + 1).copied().unwrap_or(16);
                let step = self.chord(bar) + if j > 0 && self.rng.unit() > 0.72 { [4, 7, 2][self.rng.below(3)] } else { 0 };
                let mut n = self.key.at(step, 1);
                while n > 45 { n -= 12 }
                while n < 29 { n += 12 }
                hits.push(self.hit(bar as f64 * 4.0 + *i as f64 * 0.25, (next - i) as f64 * 0.25 * if deep { 0.95 } else { 0.8 }, n, 0.85));
            }
        }
        play(&Sound::Keys(p), &hits, self.frames)
    }
    fn chords(&mut self, name: &str, v: usize) -> Vec<f32> {
        let long = matches!(name, "pad" | "Warm Section" | "vox") || v == 0;
        let rhythm = if long { "x---------------" } else { match self.style { Style::House | Style::Rave => "x--x--x---x--x--", Style::Afro => "--x--x----x-x---", Style::Soul | Style::Lofi => "x-----x---------", _ => "x-------x--x----" } };
        let mut hits = vec![];
        for bar in 0..self.bars {
            let c = self.chord(bar);
            let mut tones = vec![0, 2, 4];
            if matches!(self.style, Style::Soul | Style::Lofi | Style::House) { tones.push(6) }
            let steps: Vec<usize> = rhythm.bytes().enumerate().filter(|(_, c)| *c == b'x').map(|(i, _)| i).collect();
            for (j, i) in steps.iter().enumerate() {
                let next = steps.get(j + 1).copied().unwrap_or(16);
                for (k, t) in tones.iter().enumerate() {
                    let mut n = self.key.at(c + t, 4);
                    while n > 73 { n -= 12 }
                    let vel = 0.6 + 0.1 * self.rng.unit();
                    hits.push(self.hit(bar as f64 * 4.0 + *i as f64 * 0.25 + if name == "guitar" { k as f64 * 0.035 } else { 0.0 }, (next - i) as f64 * 0.25 * if long { 0.98 } else { 0.6 }, n, vel));
                }
            }
        }
        play(&Sound::Keys(patch(name)), &hits, self.frames)
    }
    fn melody(&mut self, name: &str, v: usize) -> Vec<f32> {
        // One idea of a bar, again on the next chords; the last bar answers.
        let steps: Vec<(usize, i32)> = { let n = 4 + self.rng.below(3) + v; let mut at: Vec<usize> = (0..n).map(|_| self.rng.below(8) * 2 + if v > 1 { self.rng.below(2) } else { 0 }).collect(); at.sort(); at.dedup(); at.into_iter().map(|i| (i, [0, 2, 4, 7, 4, 6, 9][self.rng.below(7)])).collect() };
        let penta = [0, 2, 4, 7, 9];
        let mut hits = vec![];
        for bar in 0..self.bars { for (j, (i, tone)) in steps.iter().enumerate() {
            let next = steps.get(j + 1).map_or(16, |s| s.0);
            let step = if bar % 4 == 3 && j > 1 { self.chord(bar) + penta[self.rng.below(5)] } else { self.chord(bar) % 5 + tone };
            let mut n = self.key.at(step, 5);
            while n > 86 { n -= 12 }
            let vel = 0.55 + 0.25 * self.rng.unit();
            hits.push(self.hit(bar as f64 * 4.0 + *i as f64 * 0.25, ((next - i) as f64 * 0.25 * 0.9).min(2.0), n, vel));
        } }
        play(&Sound::Keys(patch(name)), &hits, self.frames)
    }
    /// A full beat: it starts small, and all parts play from the second half on.
    fn beat(&mut self, v: usize) -> Vec<f32> {
        let mut mix = vec![0.0f32; self.frames * 2];
        let warm = matches!(self.style, Style::Lofi | Style::Soul | Style::BoomBap);
        let (keys, lead) = if warm { (["Electric Keys", "Dark Grand", "guitar"][v], ["pluck", "Soft Square", "Sax Lead"][v]) } else { (["pad", "stab", "Warm Section"][v], ["bell", "pluck", "lead"][v]) };
        add(&mut mix, &self.chords(keys, if warm { 1 } else { 0 }), 0.55);
        add(&mut mix, &self.drums(1), 0.85);
        add(&mut mix, &self.bass(0), 0.6);
        let tune = self.melody(lead, 0);
        let from = if self.bars >= 8 { self.frames } else { 0 };
        add(&mut mix[from..], &tune[from..], 0.4);
        for x in &mut mix { *x = (*x * 1.3).tanh() }
        mix
    }
    /// Risers, falls and hits.
    fn effect(&mut self, v: usize) -> Vec<f32> {
        let n = self.frames;
        let mut out = vec![0.0f32; n * 2];
        let mut f = Bq::default();
        for i in 0..n {
            let x = i as f32 / n as f32;
            let (open, g) = match v { 0 => (x, x * x), 1 => (1.0 - x, (1.0 - x).powi(2)), 2 => (0.5 + 0.5 * sine(x * 4.0), 0.5), _ => (1.0 - x.sqrt(), (-x * 6.0).exp()) };
            if i % 32 == 0 { f.set(Shape::Band, 200.0 * 60f32.powf(open), 1.4, 0.0) }
            let a = f.run(0, self.rng.noise()); let b = f.run(1, self.rng.noise());
            let tone = if v == 3 { sine(40.0 * i as f32 / FS + 3.0 * (1.0 - (-x * 30.0).exp())) * 0.8 } else { 0.0 };
            out[i * 2] = (a * 0.9 + tone) * g; out[i * 2 + 1] = (b * 0.9 + tone) * g;
        }
        out
    }
}
fn add(to: &mut [f32], from: &[f32], g: f32) { for (a, b) in to.iter_mut().zip(from) { *a += b * g } }
/// Same loudness for every sound of the library.
fn level(mut audio: Vec<f32>, top: f32) -> Clip {
    let peak = audio.iter().fold(0.0f32, |a, s| a.max(s.abs())).max(0.001);
    let k = top / peak;
    for s in &mut audio { *s *= k }
    Clip { audio: audio.into(), stereo: true }
}

/// A beat with all its parts, also when its name holds a word like "top" or "break": `library` makes only drums of these.
pub fn beat(name: &str, bars: usize, tempo: f64, key: Key, genre: &str) -> Clip {
    let mut s = Song::new(name, bars.clamp(1, 16), tempo, Key::read(name).unwrap_or(key), style(&format!("{genre} {name}"), tempo));
    level(s.beat(Rng::named(name).below(3)), 0.8)
}
/// A sound by its name. `bars` 0 = a single sound.
pub fn library(name: &str, bars: usize, tempo: f64, key: Key, genre: &str) -> Clip {
    let low = name.to_lowercase();
    let has = |w: &[&str]| w.iter().any(|w| low.contains(w));
    let key = Key::read(name).unwrap_or(key);
    let mut rng = Rng::named(name);
    if bars == 0 {
        let kits = ["808", "909", "Trap", "Boom Bap", "Bedroom", "Garage"];
        let kit = kits[rng.below(6)];
        let one = |i: usize| drum(kit, i);
        if has(&["kick"]) { return one(0) } if has(&["snare"]) { return one(2) } if has(&["clap"]) { return one(3) } if has(&["_hh", "hat"]) { return one(6) } if has(&["rim"]) { return one(1) }
        if has(&["808"]) { return level(play(&Sound::Keys(patch("Sub Drop")), &[Hit { at: 0, len: 72_000, note: 33 + key.root % 7, vel: 0.9 }], 86_400), 0.9) }
        if has(&["hit", "metal", "perc", "cymbal"]) { return one(if has(&["metal", "cymbal"]) { 11 } else { 9 }) }
        let mut s = Song::new(name, 1, 120.0, key, Style::Trap);
        if has(&["fx", "sweep", "riser", "impact"]) { return level(s.effect(rng.below(4)), 0.7) }
        return level(play(&Sound::Keys(patch("stab")), &[0, 3, 7].map(|n| Hit { at: 0, len: 24_000, note: 57 + key.root + n, vel: 0.8 }), 48_000), 0.8);
    }
    let mut s = Song::new(name, bars.clamp(1, 16), tempo, key, style(&format!("{genre} {name}"), tempo));
    let v = rng.below(3);
    let out = if has(&["drum", "drmv", "break", "percuss", "kick", "hat", "snare", "top"]) { s.drums(v.min(1)) }
        else if has(&["bass", "808"]) { s.bass(v) }
        else if has(&["guitar"]) { s.chords("guitar", 1) }
        else if has(&["koto", "pluck", "arp"]) { s.melody("pluck", v) }
        else if has(&["pad", "strings"]) { s.chords("pad", 0) }
        else if has(&["vox", "vocal", "choir"]) { s.chords("vox", 0) }
        else if has(&["chord", "keys", "piano", "organ"]) { s.chords(["Studio Grand", "Electric Keys"][v % 2], 1) }
        else if has(&["bell", "marimba"]) { s.melody("bell", v) }
        else if has(&["flute"]) { s.melody("Soft Square", v) }
        else if has(&["brass", "trumpet"]) { s.chords("Warm Section", 1) }
        else if has(&["sax"]) { s.melody("Sax Lead", 0) }
        else if has(&["lead", "synth", "melod"]) { s.melody("lead", v) }
        else if has(&["fx", "reverse", "riser"]) { s.effect(v) }
        else { s.beat(v) };
    level(out, 0.8)
}
/// 24 loops of a looper pack, two bars each: beats, bass, synth, synth, lead, effects.
pub fn pack(name: &str, tempo: f64, key: Key, genre: &str) -> Vec<Arc<Clip>> {
    let style = style(genre, tempo);
    (0..24).map(|i| {
        let (row, v) = (i / 4, i % 4);
        // The same chords for the whole pack; only the variation changes.
        let mut s = Song::new(name, 2, tempo, key, style);
        s.rng.0 = s.rng.0.wrapping_add(i as u32 * 977) | 1;
        let warm = matches!(style, Style::Lofi | Style::Soul | Style::BoomBap | Style::Afro);
        let (out, top) = match row {
            0 => (s.drums(v), 0.75),
            1 => (s.bass(v), 0.6),
            2 => (s.chords(if warm { ["Electric Keys", "guitar", "Dark Grand", "pad"] } else { ["pad", "stab", "Neon Saw", "Warm Section"] }[v], v), 0.42),
            3 => (s.melody(["pluck", "bell", "Pizzicato", "Glass Sim"][v], v), 0.4),
            4 => (s.melody(["lead", "Soft Square", "vox", "Night Lead"][v], v.min(2)), 0.42),
            _ => (s.effect(v), 0.4),
        };
        Arc::new(level(out, top))
    }).collect()
}
/// The 16 sounds of a ready sampler kit.
pub fn pad(kit: &str, voice: usize, key: Key) -> Clip {
    let drums = ["Trap", "Boom Bap", "909", "Bedroom", "Lofi", "Drill"];
    let mut rng = Rng::named(kit);
    let set = drums[rng.below(6)];
    match voice {
        0..=3 => drum(set, voice), 8 => drum(set, 6), 9 => drum(set, 8), 10 => drum(set, 10), 11 => drum(set, 9),
        4..=6 => { let mut s = Song::new(kit, 1, 100.0, key, Style::Soul); s.chords.rotate_left(voice - 4); s.rng.0 = s.rng.0.wrapping_add(voice as u32) | 1; let m = s.melody(["vox", "pluck", "Sax Lead"][voice - 4], 0);
            // The melody can begin with a rest. A pad must sound at the touch.
            let from = m.iter().position(|x| *x != 0.0).unwrap_or(0) / 2;
            level(m[from * 2..(from + 76_800).min(s.frames) * 2].to_vec(), 0.7) }
        7 => level(play(&Sound::Keys(patch("bell")), &[Hit { at: 0, len: 48_000, note: 72 + key.root, vel: 0.8 }], 62_400), 0.6),
        _ => { let step = [0, 3, 4, 5][(voice - 12).min(3)]; let hits: Vec<Hit> = [0, 2, 4].iter().map(|t| Hit { at: 0, len: 26_000, note: key.at(step + t, 4), vel: 0.8 }).collect(); level(play(&Sound::Keys(patch("stab")), &hits, 43_200), 0.65) }
    }
}

/// What a sound of the lists is like: a short phrase, a beat or a part of a pack.
pub fn example(kind: &str, name: &str, tempo: f64, key: Key, genre: &str) -> Clip {
    match kind {
        // The tuner says "in tune".
        "ding" => level((0..24_000).flat_map(|i| { let t = i as f32 / FS; let y = (sine(1318.5 * t) + if t > 0.09 { sine(1975.5 * t) } else { 0.0 }) * (-t * 9.0).exp() * (t * 400.0).min(1.0); [y, y] }).collect(), 0.35),
        "drums" => rhythm(&Sound::Drums((0..DRUMS).map(|i| Arc::new(drum(name, i))).collect())),
        "pack" | "kit" => {
            let all = pack(name, tempo, key, genre);
            let n = all[0].frames().min(all[8].frames());
            let mut mix = vec![0.0f32; n * 2];
            for (i, g) in [(1, 0.8), (4, 0.6), (8, 0.6), (12, 0.45)] { add(&mut mix, &all[i].audio, g) }
            level(mix, 0.8)
        }
        _ => {
            // Here `genre` holds the knobs of an instrument.
            let dials: Vec<f32> = genre.split(',').filter_map(|x| x.parse().ok()).collect();
            phrase(name, &Sound::Keys(if dials.is_empty() { patch(name) } else { dialed(name, &dials) }))
        }
    }
}
/// The example of a drum kit.
pub fn rhythm(sound: &Sound) -> Clip {
    let step = 60.0 / 96.0 / 4.0;
    let rows: [(usize, &str); 5] = [(0, "x------x--x-----x-x----x--x-----"), (2, "----x-------x-------x-------x--x"), (6, "x-x-x-x-x-x-x-x-x-x-x-xxx-x-x-x-"), (8, "--------------x-----------------"), (9, "-------x--------------x---x-----")];
    let hits: Vec<Hit> = (0..32).flat_map(|i| rows.iter().filter(move |r| r.1.as_bytes()[i] == b'x').map(move |r| Hit { at: (i as f64 * step * FS as f64) as i64, len: 6000, note: r.0 as i32, vel: if i % 4 == 0 { 0.85 } else { 0.65 } })).collect();
    level(play(sound, &hits, (33.0 * step * FS as f64) as usize), 0.8)
}
/// The example of an instrument.
pub fn phrase(name: &str, sound: &Sound) -> Clip {
    // Chord, then a small run. Low instruments play low.
    let low = ["bass", "808", "sub", "cello"].iter().any(|w| name.to_lowercase().contains(w));
    let base = if low { 36 } else { 60 };
    let b = 24_000i64;
    let mut hits: Vec<Hit> = [0, 7, 3, 12, 10, 7, 3].iter().enumerate().map(|(i, n)| Hit { at: i as i64 * b / 2, len: b / 2, note: base + n, vel: 0.75 }).collect();
    for n in if low { vec![0] } else { vec![0, 3, 7] } { hits.push(Hit { at: b * 4, len: b * 2, note: base + n, vel: 0.8 }) }
    level(play(sound, &hits, b as usize * 8), 0.75)
}
/// One bar of clicks; it plays round and round.
pub fn click(tempo: f64, beats: usize, parts: usize, sound: &str) -> Clip {
    let part = 60.0 / tempo / parts as f64 * FS as f64;
    let n = (part * (beats * parts) as f64).round() as usize;
    let mut out = vec![0.0f32; n * 2];
    if sound == "Silence" { return Clip { audio: out.into(), stereo: true } }
    let mut rng = Rng::named(sound);
    for k in 0..beats * parts {
        let (at, first, main) = ((k as f64 * part).round() as usize, k == 0, k % parts == 0);
        let g = if first { 0.9 } else if main { 0.65 } else { 0.35 };
        let up = if first { 1.35 } else { 1.0 };
        for i in 0..(part as usize).min(4800).min(n - at) {
            let t = i as f32 / FS;
            let y = match sound {
                "Clave" => sine(2480.0 * up * t) * (-t * 90.0).exp(),
                "Hi-hat" => rng.noise() * (-t * if first { 60.0 } else { 120.0 }).exp() * 0.7,
                "Blip" => sine(980.0 * up * t) * (1.0 - t * 14.0).max(0.0),
                _ => (sine(1720.0 * up * t) * 0.6 + sine(520.0 * up * t) * 0.5 + rng.noise() * 0.35) * (-t * 130.0).exp(),
            } * g * (i as f32 / 24.0).min(1.0);
            out[(at + i) * 2] += y; out[(at + i) * 2 + 1] += y;
        }
    }
    Clip { audio: out.into(), stereo: true }
}
