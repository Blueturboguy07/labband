//! The effects of a track. 16 building blocks cover all names of web/packs/voice/data.ts.
//! `v` holds the settings in the order of that list: first the numbers, then the choices as an index.
//! Times come in seconds and rates in Hz.
use crate::bits::*;
use dsp::dattorro::DattorroReverbDsp;

pub const VALS: usize = 32;
pub type Vals = [f32; VALS];

pub trait Fx: Send {
    fn set(&mut self, v: &Vals);
    fn run(&mut self, l: &mut [f32], r: &mut [f32]);
    /// So many dB each band is held down now, for a picture.
    fn cut(&self) -> [f32; 4] { [0.0; 4] }
}

/// A knob 0..10 where 5 changes nothing.
fn knob(v: f32) -> f32 { (v / 5.0).max(0.0).powi(2) }

/// Up to version 0.1.8 the seven reverbs were much louder than in BandLab. Songs of that time keep this sound: they ask for "Studio Reverb 1".
/// The same for DIGI Comp, GTR Squeeze and BL 1176 up to version 0.1.16: they made a voice 7 to 14 dB quieter than those of BandLab.
/// And the same for the eight compressors and limiters below up to version 0.1.17.
fn aged(name: &str) -> (&str, bool) { name.strip_suffix(" 1").map_or((name, false), |n| (n, true)) }
pub fn make(name: &str) -> Option<Box<dyn Fx>> {
    let (n, old) = aged(name);
    Some(match n {
        "Visual EQ" | "EQ3-M" | "Graphic EQ" | "EZ EQ" | "Multi Filter" | "Brighter" | "Bassy" | "Guitar Cab" | "Multi Cab Pro" | "Gain" => Box::new(Eq::new(leak(n))),
        "DIGI Comp" if !old => Box::new(Digi::new()),
        "GTR Squeeze" | "BL 1176" if !old => Box::new(Pedal::new(n == "BL 1176")),
        "Clean Limiter" | "Leveller" if !old => Box::new(Limit::new(n == "Leveller")),
        "FBK Compressor" | "TecLab BA-2A" if !old => Box::new(Loop::new(n == "TecLab BA-2A")),
        "Vintage Limiter" if !old => Box::new(Vintage { pre: 1.0, post: 1.0, top: 1.0, from: 1.0, rel: 1.0, c: 0.0 }),
        "Compander" if !old => Box::new(Expand::new()),
        "Punchy" if !old => Box::new(Punch::default()),
        "TecLab BA-2A" | "Punchy" | "Leveller" | "Clean Limiter" | "Feedback Killer" | "DeEsser" | "Noise Gate" | "Compander" | "DIGI Comp" | "FBK Compressor" | "GTR Squeeze" | "BL 1176" | "Vintage Limiter" => Box::new(Comp::new(leak(n))),
        "Multi-Band Comp" => Box::new(Multi { old, ..Multi::default() }),
        "Shaper" => Box::new(Transient::default()),
        "Echo" | "Filter Echo +" | "D-Delay +" | "D-Delay" | "Ping Pong Delay" => Box::new(Echo::new(leak(n))),
        "Vocal Verb" | "Shimmer" | "Studio Reverb" | "Room" | "Space Maker" | "Spring Reverb" | "Univerb" => Box::new(Verb::new(leak(n), old)),
        "ST Chorus" | "Chorus Ensemble" | "Dimension B" | "VibeToo" | "Vocal Doubler" => Box::new(Chorus::new(leak(n))),
        "Little Rock" | "Phase 45" | "Phase 72" => Box::new(Phaser::new(leak(n))),
        "ST Tremolo" | "Auto Pan" | "Gater" | "Pumper" => Box::new(Pulse::new(leak(n))),
        "Auto Filter" | "Auto Wah" => Box::new(Sweep::new(leak(n))),
        "Dirty" | "Toasty" | "BL Driver" | "Buzz Face" | "Delta Driver" | "Distortion++" | "Fuzz Screamer" | "House of Metal" | "Mouse Pro" | "Puff Pie" | "Valve Screamer" | "Guitar Amp" | "Multi Amp Pro"
            | "Tape Simulator" | "Exciter" | "Vocal Enhancer" => Box::new(Drive::new(leak(n))),
        "Bit Bandit" | "Bitcrusher" => Box::new(Crush::new(leak(n))),
        "Multi Shifter" | "Pitch Shifter" | "Dual Octaver" => Box::new(Shift::new(leak(n))),
        "Reverser" => Box::new(Reverse::new()),
        "Stereowise" => Box::new(Wide::default()),
        _ => return None,
    })
}
/// The settings before this place are numbers and glide. The rest are choices and jump.
pub fn numbers(name: &str) -> usize {
    match aged(name).0 {
        "Guitar Cab" | "Multi Cab Pro" | "Dimension B" => 0,
        "Vocal Enhancer" | "Spring Reverb" | "Univerb" => 1,
        "Clean Limiter" | "TecLab BA-2A" | "Pitch Shifter" => 2,
        "Compander" | "Multi Filter" => 3,
        "BL 1176" | "Space Maker" => 4,
        "Vocal Verb" => 5,
        "Guitar Amp" | "Multi Amp Pro" | "Auto Filter" | "Auto Wah" | "Bit Bandit" => 6,
        "Multi Shifter" => 7,
        _ => VALS,
    }
}
/// The names are a fixed set, so this finds the one static copy.
fn leak(name: &str) -> &'static str { NAMES.iter().copied().find(|n| *n == name).unwrap_or("Gain") }
pub const NAMES: [&str; 72] = ["Vocal Verb", "Shimmer", "Visual EQ", "Multi-Band Comp", "Clean Limiter", "EQ3-M", "Filter Echo +", "Graphic EQ", "Gater", "ST Chorus", "Studio Reverb", "TecLab BA-2A", "Vocal Enhancer", "Shaper",
    "Brighter", "Echo", "Punchy", "Room", "Bassy", "Leveller", "Dirty", "Toasty", "Feedback Killer", "DeEsser", "Noise Gate", "Guitar Amp", "Guitar Cab", "Multi Amp Pro", "Multi Cab Pro", "Multi Shifter", "Pitch Shifter", "Dual Octaver",
    "Compander", "DIGI Comp", "FBK Compressor", "GTR Squeeze", "BL 1176", "Vintage Limiter", "Pumper", "EZ EQ", "Multi Filter", "D-Delay +", "Ping Pong Delay", "Auto Filter", "Auto Pan", "Auto Wah", "Chorus Ensemble", "Dimension B",
    "Little Rock", "Phase 45", "Phase 72", "ST Tremolo", "VibeToo", "Vocal Doubler", "Bit Bandit", "Bitcrusher", "BL Driver", "Buzz Face", "Delta Driver", "Distortion++", "Fuzz Screamer", "House of Metal", "Mouse Pro", "Puff Pie",
    "Valve Screamer", "Exciter", "Tape Simulator", "Space Maker", "Spring Reverb", "Univerb", "Gain", "Reverser"];

// ---- tone ----
pub struct Eq { name: &'static str, b: [Bq; 9], n: usize, gain: f32, now: f32, low: f32 }
/// Speaker boxes: low cut, body, bite, high cut.
fn cabinet(b: &mut [Bq; 9], i: usize) {
    let f = i as f32;
    let spread = |a: f32, z: f32, k: f32| a + (z - a) * ((f * k) % 1.0);
    b[0].set(Shape::High, spread(70.0, 120.0, 0.37), 0.9, 0.0);
    b[1].set(Shape::Peak, spread(110.0, 260.0, 0.61), 1.1, spread(1.0, 5.0, 0.29));
    b[2].set(Shape::Peak, spread(400.0, 900.0, 0.23), 0.9, -spread(1.0, 5.0, 0.53));
    b[3].set(Shape::Peak, spread(2100.0, 3600.0, 0.41), 1.2, spread(2.0, 7.0, 0.71));
    b[4].set(Shape::Low, spread(3900.0, 6200.0, 0.47), 0.8, 0.0);
    b[5].set(Shape::Low, spread(4600.0, 7200.0, 0.47), 0.7, 0.0);
}
impl Eq {
    fn new(name: &'static str) -> Self { Self { name, b: [Bq::default(); 9], n: 0, gain: 1.0, now: 1.0, low: 0.0 } }
}
impl Fx for Eq {
    fn set(&mut self, v: &Vals) {
        self.gain = 1.0;
        let b = &mut self.b;
        self.n = match self.name {
            // Three bands of (frequency, gain, width, kind).
            "Visual EQ" => { for k in 0..3 { let [f, g, w, t] = [v[k * 4], v[k * 4 + 1], v[k * 4 + 2], v[k * 4 + 3]];
                let q = 8.0 * 0.05f32.powf(w.clamp(0.0, 1.0));
                let shape = [Shape::LowShelf, Shape::Peak, Shape::HighShelf, Shape::High, Shape::Low, Shape::Notch, Shape::Band][(t as usize).min(6)];
                b[k].set(shape, f, if matches!(shape, Shape::Peak | Shape::Notch | Shape::Band) { q } else { 0.707 }, g) } 3 }
            "EQ3-M" => { b[0].set(Shape::LowShelf, 180.0, 0.707, v[0]); b[1].set(Shape::Peak, v[3], 0.7, v[1]); b[2].set(Shape::HighShelf, 5500.0, 0.707, v[2]); 3 }
            "Graphic EQ" => { for k in 0..7 { b[k].set(Shape::Peak, 100.0 * (1 << k) as f32, 1.3, v[k]) } self.gain = db(v[7]); 7 }
            "EZ EQ" => { b[0].set(Shape::High, v[0], 0.707, 0.0); b[1].set(Shape::Peak, v[1], 3.2 / v[3].max(0.5), v[2]); b[2].set(Shape::Low, v[4], 0.707, 0.0); 3 }
            "Multi Filter" => { let q = 0.6 + v[1] * 0.9;
                let s = [Shape::Low, Shape::High, Shape::Band, Shape::LowShelf, Shape::HighShelf, Shape::Peak, Shape::Notch, Shape::All][(v[3] as usize).min(7)];
                b[0].set(s, v[0], if matches!(s, Shape::LowShelf | Shape::HighShelf) { 0.707 } else { q }, v[2]); 1 }
            "Brighter" => { b[0].set(Shape::HighShelf, 7000.0, 0.6, v[0] * 9.0); b[1].set(Shape::Peak, 3400.0, 0.8, v[0] * 3.0); 2 }
            "Bassy" => { b[0].set(Shape::LowShelf, 130.0, 0.7, v[0] * 9.0); b[1].set(Shape::Peak, 350.0, 0.9, -v[0] * 2.5); 2 }
            "Guitar Cab" => { cabinet(b, v[0] as usize); self.gain = 1.2; 6 }
            "Multi Cab Pro" => { cabinet(b, v[0] as usize + 11);
                let (mic, place) = (v[1], v[2]);
                b[6].set(Shape::Peak, 4200.0, 0.8, 2.5 - mic); b[7].set(Shape::HighShelf, 3000.0, 0.7, -3.0 * place); b[8].set(Shape::LowShelf, 180.0, 0.7, if place > 1.5 { -4.0 } else { 0.0 });
                self.gain = 1.2; 9 }
            _ => { self.gain = db(v[0]); 0 }
        };
        let _ = self.low;
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for b in &mut self.b[..self.n] { b.stereo(l, r) }
        if (self.gain - self.now).abs() < 1e-6 { self.now = self.gain }
        if self.now == 1.0 && self.gain == 1.0 { return }
        for (a, b) in l.iter_mut().zip(r.iter_mut()) { self.now += (self.gain - self.now) * 0.003; *a *= self.now; *b *= self.now; }
    }
}

// ---- level ----
/// One compressor: also limiter, gate and de-esser.
pub struct Comp { name: &'static str, thr: f32, slope: f32, knee: f32, att: f32, rel: f32, pre: f32, post: f32, gate: f32, gate_rel: f32, floor: f32, hard: bool, soft_clip: bool, side: Bq, use_side: bool, band: Bq, split: bool, notch: [Bq; 3], n: usize, g: f32, gg: f32, held: u32, env: f32 }
impl Comp {
    fn new(name: &'static str) -> Self { Self { name, thr: 0.0, slope: 0.0, knee: 0.0, att: 1.0, rel: 0.01, pre: 1.0, post: 1.0, gate: -200.0, gate_rel: 0.001, floor: -80.0, hard: false, soft_clip: false, side: Bq::default(), use_side: false, band: Bq::default(), split: false, notch: [Bq::default(); 3], n: 0, g: 0.0, gg: 0.0, held: 0, env: 0.0 } }
    fn squeeze(&mut self, thr: f32, ratio: f32, knee: f32, att: f32, rel: f32) { self.thr = thr; self.slope = 1.0 - 1.0 / ratio.max(1.0); self.knee = knee.max(0.01); self.att = slow(att); self.rel = slow(rel) }
    #[inline]
    fn curve(&self, level: f32) -> f32 {
        let over = level - self.thr;
        if over <= -self.knee / 2.0 { 0.0 } else if over >= self.knee / 2.0 { -over * self.slope } else { let x = over + self.knee / 2.0; -self.slope * x * x / (2.0 * self.knee) }
    }
}
impl Fx for Comp {
    fn set(&mut self, v: &Vals) {
        let times = |d: f32| -> f32 { d };
        match self.name {
            "Clean Limiter" => {
                let (fast, quick) = (v[4] < 0.5, v[5] < 0.5);
                self.squeeze(v[1] - 0.2, 100.0, [2.0, 5.0, 1.0][(v[2] as usize).min(2)], if fast { 0.0002 } else { 0.004 }, if quick { 0.05 } else { 0.25 });
                self.pre = db(v[0]); self.post = db(-v[1] * 0.0); self.hard = true; self.soft_clip = v[2] > 1.5;
            }
            "TecLab BA-2A" => { let s = v[1] / 100.0; self.squeeze(-6.0 - 30.0 * s, if v[2] < 0.5 { 20.0 } else { 3.5 }, 10.0, 0.010, 0.35); self.post = db((v[0] - 40.0) * 0.4 + s * 2.0) }
            "Punchy" => { self.squeeze(-10.0 - 16.0 * v[0], 4.0, 6.0, 0.025, 0.09); self.post = db(v[0] * 7.0) }
            "Leveller" => { self.squeeze(-12.0 - 20.0 * v[0], 6.0, 12.0, 0.012, 0.4); self.post = db(v[0] * 10.0) }
            "Feedback Killer" => { for (k, f) in [2100.0, 3300.0, 5200.0].into_iter().enumerate() { self.notch[k].set(Shape::Peak, f, 6.0, -v[0] * 1.2) } self.n = 3; self.squeeze(-4.0, 6.0, 6.0, 0.004, 0.1) }
            "DeEsser" => { self.squeeze(v[1], 5.0, 4.0, 0.001, 0.06); self.side.set(Shape::Band, v[0], 1.2, 0.0); self.band.set(Shape::HighShelf, v[0] * 0.75, 0.7, -12.0); self.use_side = true; self.split = true }
            "Noise Gate" => { self.gate = v[2]; self.gate_rel = slow(v[1] / 1000.0); self.att = slow(v[0] / 1000.0); self.slope = 0.0; self.thr = 0.0; self.knee = 0.01 }
            "Compander" => { let mode = v[3] as usize; self.squeeze(v[0].min(0.0), [12.0, 2.0, 4.0, 20.0][mode.min(3)], 6.0, 0.005, 0.12); self.gate = v[1]; self.gate_rel = slow(if mode == 3 { 0.03 } else { 0.15 }); self.floor = if mode == 3 { -80.0 } else { -24.0 }; self.post = db(v[2]); self.soft_clip = mode == 0 }
            "DIGI Comp" => self.squeeze(v[2], v[3], v[4], times(v[0]) / 1000.0, v[1] / 1000.0),
            "FBK Compressor" => { self.squeeze(-v[2] * 4.0, v[3], 8.0, v[0] / 1000.0, v[1] / 1000.0); self.post = db(v[4] + v[2] * 0.9) }
            "GTR Squeeze" => { self.squeeze(-8.0 - 3.0 * v[0], 10.0, 6.0, 0.006, 0.3); self.post = db(v[0] * 1.3) * knob(v[1]) }
            "BL 1176" => { self.squeeze(-18.0, [4.0, 8.0, 12.0, 20.0][(v[4] as usize).min(3)], 3.0, 0.0008 * 0.1f32.powf(v[2] / 10.0), 1.1 * 0.045f32.powf(v[3] / 10.0)); self.pre = db(v[0]); self.post = db(v[1] - v[0] * 0.35); self.soft_clip = true }
            "Vintage Limiter" => { self.squeeze(-8.0, 14.0, -v[3] + 1.0, 0.0006 + 0.02 * (1.0 - v[1] / 10.0), 0.03 + 0.09 * v[2]); self.pre = db(v[0]); self.post = db(v[5]); self.notch[0].set(Shape::HighShelf, 8000.0, 0.7, v[4]); self.n = 1; self.soft_clip = true }
            _ => {}
        }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for b in &mut self.notch[..self.n] { b.stereo(l, r) }
        let (gates, top) = (self.gate > -199.0, db(self.thr + 0.2));
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let (x, y) = (*a * self.pre, *b * self.pre);
            let peak = if self.use_side { let m = (x + y) * 0.5; self.side.run(0, m).abs() } else { x.abs().max(y.abs()) };
            self.env = peak.max(self.env * 0.9995);
            let level = to_db(self.env.max(peak));
            let want = self.curve(if self.hard { to_db(peak) } else { level });
            let k = if want < self.g { self.att } else { self.rel };
            self.g += (want - self.g) * k;
            let mut gain = self.g;
            if gates {
                if level > self.gate { self.held = 1200 } else { self.held = self.held.saturating_sub(1) }
                let open = if self.held > 0 { 0.0 } else { self.floor };
                let k = if open > self.gg { self.att.max(0.0005) } else { self.gate_rel };
                self.gg += (open - self.gg) * k;
                gain += self.gg;
            }
            let g = db(gain);
            if self.split {
                // Only the high part goes down.
                let (hx, hy) = (x - self.band.run(0, x), y - self.band.run(1, y));
                *a = x - hx * (1.0 - g); *b = y - hy * (1.0 - g);
                continue;
            }
            let (mut p, mut q) = (x * g, y * g);
            if self.hard { p = clip(p, top, self.soft_clip); q = clip(q, top, self.soft_clip) }
            else if self.soft_clip { p = p.tanh(); q = q.tanh() }
            *a = p * self.post; *b = q * self.post;
        }
    }
}
/// GTR Squeeze and BL 1176: gain, a detector, gain, and a hard end at 0 dBFS. No automatic make-up. The numbers come from recordings of BandLab.
/// The 1176 is a compressor with a threshold for each ratio. The pedal is a limiter at -7.5 dBFS for 1 kHz; it hears low tones louder and cuts the lowest ones.
struct Pedal { fet: bool, pre: f32, post: f32, thr: f32, slope: f32, att: f32, rel: f32, /** Control of the gain; 0 = open. */ c: f32, side: f32, low: [f32; 2], cut: f32, z: [[f32; 2]; 2] }
impl Pedal {
    fn new(fet: bool) -> Self {
        let pole = |hz: f32| slow(1.0 / (std::f32::consts::TAU * hz));
        Self { fet, pre: 1.0, post: 1.0, thr: db(-26.77), slope: 0.0, att: slow(0.001), rel: slow(0.37), c: 0.0, side: if fet { 1.0 } else { pole(110.0) }, low: [0.0; 2], cut: 1.0 - pole(if fet { 7.0 } else { 64.0 }), z: [[0.0; 2]; 2] }
    }
}
impl Fx for Pedal {
    fn set(&mut self, v: &Vals) {
        if !self.fet { (self.pre, self.post) = (db(2.4 * (v[0] - 5.0)), db(2.4 * (v[1] - 5.0))); return }
        let ratio = (v[4] as usize).min(4);
        (self.thr, self.slope) = ([-8.6, -8.1, -7.65, -6.65, -6.3][ratio], [0.84, 0.88, 0.9, 0.95, 0.957][ratio]);
        (self.pre, self.post) = (db(v[0]), db(v[1]));
        (self.att, self.rel) = (slow(0.000_09 * 8.9f32.powf(v[2] / 10.0)), slow(0.034 * 16.2f32.powf(v[3] / 10.0)));
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let x = [*a * self.pre, *b * self.pre];
            for (s, x) in self.low.iter_mut().zip(x) { *s += (x - *s) * self.side }
            let peak = self.low[0].abs().max(self.low[1].abs());
            let want = if self.fet { db((to_db(peak) - self.thr).max(0.0) * self.slope) - 1.0 } else { 1.0 - (self.thr / peak).min(1.0) };
            self.c += (want - self.c) * if want > self.c { self.att } else { self.rel };
            let g = if self.fet { 1.0 / (1.0 + self.c) } else { 1.0 - self.c };
            let mut out = [0.0; 2];
            for ((o, x), [was, y]) in out.iter_mut().zip(x).zip(&mut self.z) { let x = x * g; *y = self.cut * (*y + x - *was); *was = x; *o = (*y * self.post).clamp(-1.0, 1.0) }
            [*a, *b] = out;
        }
    }
}
/// DIGI Comp: the DynamicsCompressor of the browser (Web Audio, Chromium) without its delay. That is what BandLab uses, within 0.1 dB.
/// The knee lies above the threshold, the make-up comes from threshold, ratio and knee, and the release is slower for a small reduction.
struct Digi { v: [f32; 5], thr: f32, /** End of the knee in dB: input, output. */ end: (f32, f32), top: f32, k: f32, ratio: f32, make: f32, att: f32, rel: [f32; 5], det: f32, g: f32, most: f32, at: usize, want: f32, step: f32 }
impl Digi {
    const PART: usize = 32;
    fn new() -> Self { Self { v: [f32::NAN; 5], thr: 1.0, end: (0.0, 0.0), top: 1.0, k: 1.0, ratio: 1.0, make: 1.0, att: 1.0, rel: [1.0; 5], det: 1.0, g: 1.0, most: -1.0, at: 0, want: 1.0, step: 1.0 } }
    fn knee(&self, x: f32) -> f32 { if x < self.thr { x } else { self.thr - (-self.k * (x - self.thr)).exp_m1() / self.k } }
    #[inline]
    fn curve(&self, x: f32) -> f32 { if x < self.top { self.knee(x) } else { db(self.end.1 + (to_db(x) - self.end.0) / self.ratio) } }
}
impl Fx for Digi {
    fn set(&mut self, v: &Vals) {
        if self.v[..] == v[..5] { return }
        self.v.copy_from_slice(&v[..5]);
        let [att, rel, thr, ratio, knee] = self.v;
        let log = |x: f32| 20.0 * x.log10();
        self.thr = 10f32.powf(thr / 20.0); self.top = 10f32.powf((thr + knee) / 20.0); self.ratio = ratio.max(1.0);
        // The knee must end with the slope of the ratio.
        let (mut lo, mut hi) = (0.1f32, 10_000.0f32);
        self.k = 5.0;
        for _ in 0..15 {
            // Slope of the curve in dB there. This is the exact form of the small step of the browser.
            let d = self.k * (self.top - self.thr);
            let slope = self.top * (-d).exp() / self.knee(self.top);
            if slope < 1.0 / self.ratio { hi = self.k } else { lo = self.k }
            self.k = (lo * hi).sqrt();
        }
        self.end = (thr + knee, log(self.knee(self.top)));
        self.make = self.curve(1.0).powf(-0.6);
        self.att = (att / 1000.0).max(0.001) * FS;
        let y = [0.09, 0.16, 0.42, 0.98].map(|z| z * rel.max(1.0) / 1000.0 * FS);
        self.rel = [[1.0, 0.0, 0.0, 0.0], [-1.578_832, 2.330_583_7, -0.914_119_4, 0.162_367_75], [0.533_414_3, -1.272_736_8, 0.925_885_6, -0.186_563_1], [0.087_834_63, -0.169_416_3, 0.085_880_58, -0.004_298_914], [-0.042_416_88, 0.111_569_38, -0.097_646_76, 0.028_494_263]]
            .map(|c| c.iter().zip(&y).map(|(a, b)| a * b).sum());
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            if self.at == 0 {
                self.want = self.det.min(1.0).asin() * std::f32::consts::FRAC_2_PI;
                let far = 20.0 * (self.g / self.want.max(1e-6)).max(1e-6).log10();
                self.step = if far < 0.0 {
                    self.most = -1.0;
                    let (x, c) = (0.25 * (far.max(-12.0) + 12.0), self.rel);
                    10f32.powf(0.25 / (c[0] + x * (c[1] + x * (c[2] + x * (c[3] + x * c[4])))))
                } else { self.most = self.most.max(far); 1.0 - (0.25 / self.most.max(0.5)).powf(1.0 / self.att) };
            }
            self.at = (self.at + 1) % Self::PART;
            let x = a.abs().max(b.abs()).max(0.0);
            let to = if x < 1e-4 { 1.0 } else { self.curve(x) / x };
            let rate = if to > self.det { ((-to_db(to)).max(2.0) * (std::f32::consts::LN_10 / 20.0 / (0.0025 * FS))).exp_m1() } else { 1.0 };
            self.det = (self.det + (to - self.det) * rate).min(1.0);
            self.g = if self.step < 1.0 { self.g + (self.want - self.g) * self.step } else { (self.g * self.step).min(1.0) };
            let g = (self.g * std::f32::consts::FRAC_PI_2).sin() * self.make;
            *a = (*a * g).clamp(-1.0, 1.0); *b = (*b * g).clamp(-1.0, 1.0);
        }
    }
}
// The laws below follow recordings of BandLab from Dec 28 2026: a voice at 5 loudness steps, a 1 kHz tone from -40 to 0 dBFS, and a jump of 30 dB. All of them end hard at 0 dBFS.
/// Clean Limiter and Leveller: a fixed gain, and the highest peak of the last 25 ms holds the gain down. No sample goes over the ceiling.
/// BandLab hears the next 0.2 ms (Attack Slow: 1 ms). Here nothing is late, because a late sound does not fit to the dry one behind Blend.
struct Limit { knob: bool, pre: f32, top: f32, slow: bool, back: f32, mode: usize, real: bool, ear: Bq, was: [[f32; 3]; 2], peaks: [f32; 38], at: usize, n: usize, now: f32, most: f32, way: f32, g: f32 }
impl Limit {
    fn new(knob: bool) -> Self { Self { knob, pre: 1.0, top: 1.0, slow: false, back: slow(0.000_12), mode: 0, real: false, ear: Bq::default(), was: [[0.0; 3]; 2], peaks: [0.0; 38], at: 0, n: 0, now: 0.0, most: 0.0, way: 1.0, g: 1.0 } }
}
impl Fx for Limit {
    fn set(&mut self, v: &Vals) {
        if self.knob { (self.pre, self.top) = (db((12.0 * v[0] - 4.0).max(0.0)), db(-5.0 * (1.0 - (1.0 - v[0]).powi(4)))); return }
        (self.pre, self.top) = (db(v[0] + 8.0), db(v[1] + 4.0));
        (self.real, self.slow, self.back) = (v[3] > 0.5, v[4] > 0.5, slow(if v[5] < 0.5 { 0.000_12 } else { 0.0006 }));
        let mode = v[2] as usize;
        if mode == self.mode { return }
        self.mode = mode;
        // As it sounds in the recordings: with Bright the high peaks go over the ceiling, with Bassy the low ones.
        if mode == 1 { self.ear.set(Shape::Low, 2700.0, 1.6, 0.0) } else { self.ear.set(Shape::High, 400.0, 1.1, 0.0) }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let x = [*a * self.pre, *b * self.pre];
            for (c, x) in x.into_iter().enumerate() {
                let x = if self.mode == 0 { x } else { self.ear.run(c, x) };
                self.now = self.now.max(x.abs());
                if self.real { let w = &mut self.was[c]; self.now = self.now.max(((w[1] + w[0]) * 0.5625 - (w[2] + x) * 0.0625).abs()); *w = [x, w[0], w[1]] }
            }
            self.most = self.most.max(self.now);
            self.n += 1;
            if self.n == 32 { self.n = 0; self.peaks[self.at] = self.now; self.at = (self.at + 1) % self.peaks.len(); self.now = 0.0; self.most = self.peaks.iter().fold(0.0, |a, p| a.max(*p)) }
            let want = (self.top / self.most.max(1e-9)).min(1.0);
            if want > self.g { self.way += (want - self.way) * self.back; self.g = (self.g + (self.way - self.g) * self.back).min(want) }
            else { self.g = if self.slow { self.g + (want - self.g) * 0.08 } else { want }; self.way = self.g }
            for (o, x) in [a, b].into_iter().zip(x) { let end = self.top.max(x.abs() * want).min(1.0); *o = (x * self.g).clamp(-end, end) }
        }
    }
}
/// FBK Compressor and TecLab BA-2A: the detector hears the output, so more level always gives a bit more. The big slider makes the input louder and the threshold lower.
struct Loop { opto: bool, pre: f32, post: f32, thr: f32, slope: f32, knee: f32, att: f32, rel: f32, /** Reduction in dB. */ c: f32 }
impl Loop { fn new(opto: bool) -> Self { Self { opto, pre: 1.0, post: 1.0, thr: 0.0, slope: 0.0, knee: 1.0, att: 1.0, rel: 0.0, c: 0.0 } } }
impl Fx for Loop {
    fn set(&mut self, v: &Vals) {
        if self.opto {
            (self.pre, self.thr, self.post) = (db(0.15 * v[1]), 7.83 - 0.856 * v[1], db(0.3 * (v[0] - 60.0)));
            (self.slope, self.knee, self.att, self.rel) = (if v[2] < 0.5 { 0.901 } else { 0.911 }, if v[2] < 0.5 { 12.1 } else { 24.9 }, slow(0.0027), slow(0.24));
        } else {
            (self.pre, self.thr, self.post) = (db(1.5 * v[2] - 3.0), 5.74 - 8.46 * v[2], db(v[4]));
            (self.slope, self.knee, self.att, self.rel) = (0.522 + 0.41 * (1.0 - 1.0 / v[3].max(1.0)).powf(1.35), 9.1, slow(0.001_66 * (v[0] / 50.0).powf(0.874)), slow(0.000_22 * v[1]));
        }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let g = self.pre * db(-self.c);
            let (x, y) = (*a * g, *b * g);
            let over = (to_db(x.abs().max(y.abs())) - self.thr).max(0.0);
            let want = self.slope * over * over / (over + self.knee);
            self.c -= self.c * self.rel;
            if want > self.c { self.c += (want - self.c) * self.att }
            *a = (x * self.post).clamp(-1.0, 1.0); *b = (y * self.post).clamp(-1.0, 1.0);
        }
    }
}
/// Vintage Limiter: a soft bend up to the ceiling (Enhance). It starts at the level of Knee, in dB under the ceiling. Attack makes no difference in the recordings.
struct Vintage { pre: f32, post: f32, top: f32, from: f32, rel: f32, c: f32 }
impl Fx for Vintage {
    fn set(&mut self, v: &Vals) { (self.pre, self.post, self.top, self.from, self.rel) = (db(v[0]), db(v[5]), db(v[4]), db(v[4] + v[3].min(0.0)), slow(0.013 + 0.0205 * v[2])) }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let bend = self.top - self.from;
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let (x, y) = (*a * self.pre, *b * self.pre);
            let p = x.abs().max(y.abs());
            let want = if p <= self.from { 0.0 } else if p >= self.top + bend { 1.0 - self.top / p } else { (p - self.from).powi(2) / (4.0 * bend * p) };
            self.c = (self.c - self.c * self.rel).max(want);
            let g = (1.0 - self.c) * self.post;
            *a = (x * g).clamp(-1.0, 1.0); *b = (y * g).clamp(-1.0, 1.0);
        }
    }
}
/// Compander: under Expand the sound gets softer, over Compress it stays down, both with a soft bend. The level is that of the last 46 ms; Broken Speaker hears each single wave.
struct Expand { thr: [f32; 2], post: f32, mode: usize, parts: [f32; 69], at: usize, sum: f32, n: usize, loud: [f32; 14], env: f32, low: f32, want: f32, g: f32 }
impl Expand {
    /// Slope and bend (dB) of the compressor, then of the expander.
    const LAW: [[f32; 4]; 4] = [[0.99, 28.0, 11.6, 22.0], [0.8, 34.0, 1.04, 12.0], [0.865, 9.0, 2.25, 10.0], [0.95, 30.0, 3.03, 1.0]];
    fn new() -> Self { Self { thr: [0.0; 2], post: 1.0, mode: 2, parts: [0.0; 69], at: 0, sum: 0.0, n: 0, loud: [0.0; 14], env: 0.0, low: 0.0, want: 0.0, g: 0.0 } }
    fn bend(over: f32, slope: f32, wide: f32) -> f32 { let x = (over + wide / 2.0).max(0.0); if x < wide { slope * x * x / (2.0 * wide) } else { slope * over } }
}
impl Fx for Expand {
    fn set(&mut self, v: &Vals) { (self.thr, self.post, self.mode) = ([v[0], v[1]], db(v[2]), (v[3] as usize).min(3)) }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let [cs, cw, es, ew] = Self::LAW[self.mode];
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            if self.mode == 0 {
                self.env = a.abs().max(b.abs()).max(self.env * 0.989_64);
                let level = to_db(self.env) - 3.01;
                self.want = -Self::bend(level - self.thr[0], cs, cw) - Self::bend(self.thr[1] - level, es, ew).min(90.0);
                self.g += (self.want - self.g) * 0.5;
            } else {
                self.sum += (*a * *a + *b * *b) * 0.5;
                self.n = (self.n + 1) % 32;
                if self.n == 0 {
                    self.parts[self.at % 69] = self.sum; self.sum = 0.0;
                    let mean = self.parts.iter().sum::<f32>() / (69.0 * 32.0);
                    self.loud[self.at % 14] = mean; self.at = (self.at + 1) % (69 * 14);
                    let level = |x: f32| to_db(x.max(1e-14).sqrt());
                    // The compressor lets go 9 ms late, the expander closes slowly.
                    let low = Self::bend(self.thr[1] - level(mean), es, ew).min(90.0);
                    self.low += (low - self.low) * if low < self.low { 0.283 } else { 0.022 };
                    self.want = -self.low - Self::bend(level(self.loud.iter().fold(0.0, |a, x| a.max(*x))) - self.thr[0], cs, cw);
                }
                self.g += (self.want - self.g) / 16.0;
            }
            let g = db(self.g) * self.post;
            *a = (*a * g).clamp(-1.0, 1.0); *b = (*b * g).clamp(-1.0, 1.0);
        }
    }
}
/// Punchy: gain, a gentle compressor that comes in the upper half of the knob, and a hard one that is a bit late, so the start of a word stays.
#[derive(Default)]
struct Punch { pre: f32, slope: [f32; 2], thr: f32, c: [f32; 2] }
impl Fx for Punch {
    fn set(&mut self, v: &Vals) {
        let k = v[0].clamp(0.0, 1.0);
        (self.pre, self.slope, self.thr) = (db(k * (2.72 + k * (9.42 - 0.94 * k))), [0.62 * (k - 0.46).max(0.0), 0.95 * (1.0 - (1.0 - k).powi(5))], -9.0 - 2.6 * (1.0 - k));
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let (att, rel) = ([slow(0.004), slow(0.0015)], [slow(0.2), slow(0.06)]);
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let mut g = self.pre;
            for (k, thr) in [-20.0, self.thr].into_iter().enumerate() {
                let want = self.slope[k] * (to_db(a.abs().max(b.abs()) * g) - thr).max(0.0);
                self.c[k] -= self.c[k] * rel[k];
                if want > self.c[k] { self.c[k] += (want - self.c[k]) * att[k] }
                g *= db(-self.c[k]);
            }
            *a = (*a * g).clamp(-1.0, 1.0); *b = (*b * g).clamp(-1.0, 1.0);
        }
    }
}
fn clip(x: f32, top: f32, soft: bool) -> f32 { if soft { (x / top).tanh() * top } else { x.clamp(-top, top) } }

/// Four bands, each with its own compressor. Per band: threshold, crossover, attack, release, ratio, gain; then input and output.
pub struct Multi { b: [Band; 4], split: [[Bq; 2]; 3], keep: [[Bq; 2]; 3], pre: f32, post: f32, /** Up to version 0.1.17: the four bands together are neutral. */ old: bool, /** The bands of BandLab together: 2 dB up at the first crossover and between the last two, 2 dB down under the middle one, less air. */ tint: [Bq; 4] }
#[derive(Clone, Copy, Default)]
struct Band { thr: f32, slope: f32, att: f32, rel: f32, gain: f32, g: f32, env: f32 }
impl Default for Multi { fn default() -> Self { Self { b: Default::default(), split: Default::default(), keep: Default::default(), pre: 1.0, post: 1.0, old: false, tint: Default::default() } } }
impl Fx for Multi {
    fn set(&mut self, v: &Vals) {
        for k in 0..4 {
            let s = &v[k * 6..k * 6 + 6];
            let b = &mut self.b[k];
            b.thr = s[0]; b.slope = 1.0 - 1.0 / s[4].max(1.0); b.att = slow(s[2].max(0.1) / 1000.0); b.rel = slow(s[3].max(1.0) / 1000.0); b.gain = db(s[5]);
            if k < 3 { for j in 0..2 { self.split[k][j].set(Shape::Low, s[1], 0.707, 0.0); self.keep[k][j].set(Shape::High, s[1], 0.707, 0.0) } }
        }
        self.pre = db(v[24]); self.post = db(v[25]);
        if self.old { return }
        let [low, mid, high] = [v[1], v[7], v[13]];
        for (b, (shape, hz, q, gain)) in self.tint.iter_mut().zip([(Shape::Peak, 1.24 * low, 0.69, 4.75), (Shape::Peak, 0.77 * mid, 0.29, -4.46), (Shape::Peak, 1.16 * (mid * high).sqrt(), 0.58, 5.15), (Shape::HighShelf, (2.94 * high).min(20_000.0), 0.7, -8.22)]) { b.set(shape, hz, q, gain) }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let mut rest = [*a * self.pre, *b * self.pre];
            let mut out = [0.0f32; 2];
            for k in 0..4 {
                let mut part = rest;
                if k < 3 { for c in 0..2 {
                    part[c] = self.split[k][0].run(c, rest[c]); part[c] = self.split[k][1].run(c, part[c]);
                    rest[c] = self.keep[k][0].run(c, rest[c]); rest[c] = self.keep[k][1].run(c, rest[c]);
                } }
                let b = &mut self.b[k];
                b.env = part[0].abs().max(part[1].abs()).max(b.env * 0.9995);
                let over = (to_db(b.env) - b.thr).max(0.0);
                let want = -over * b.slope;
                b.g += (want - b.g) * if want < b.g { b.att } else { b.rel };
                let g = db(b.g) * b.gain;
                out[0] += part[0] * g; out[1] += part[1] * g;
            }
            *a = out[0] * self.post; *b = out[1] * self.post;
        }
        if !self.old { for b in &mut self.tint { b.stereo(l, r) } }
    }
    fn cut(&self) -> [f32; 4] { self.b.map(|b| -b.g) }
}

/// Louder or softer starts and tails of each hit.
#[derive(Default)]
pub struct Transient { start: f32, tail: f32, post: f32, quick: f32, late: f32, hold: f32, long: f32, g: f32 }
impl Fx for Transient {
    fn set(&mut self, v: &Vals) { self.start = v[0]; self.tail = v[1]; self.post = db(v[2]) }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let (fast, mid, hold, long) = (slow(0.001), slow(0.02), slow(0.06), slow(0.4));
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let x = a.abs().max(b.abs());
            self.quick = if x > self.quick { x } else { self.quick + (x - self.quick) * fast * 0.2 };
            self.late += (self.quick - self.late) * mid;
            self.hold = if x > self.hold { x } else { self.hold + (x - self.hold) * hold };
            self.long = if x > self.long { x } else { self.long + (x - self.long) * long };
            let hit = (to_db(self.quick) - to_db(self.late)).clamp(0.0, 18.0) * self.start;
            let tail = (to_db(self.long) - to_db(self.hold)).clamp(0.0, 24.0) * self.tail;
            self.g += ((hit + tail).clamp(-30.0, 15.0) - self.g) * 0.05;
            let g = db(self.g) * self.post;
            *a *= g; *b *= g;
        }
    }
}

// ---- time ----
pub struct Echo { name: &'static str, l: Line, r: Line, tl: f32, tr: f32, nl: f32, nr: f32, fb: f32, dry: f32, wet: f32, post: f32, cross: f32, wide: f32, lp: Bq, hp: Bq, fed: bool }
impl Echo { fn new(name: &'static str) -> Self { Self { name, l: Line::new(4.0), r: Line::new(4.0), tl: 0.0, tr: 0.0, nl: -1.0, nr: -1.0, fb: 0.0, dry: 1.0, wet: 0.0, post: 1.0, cross: 0.0, wide: 0.0, lp: Bq::default(), hp: Bq::default(), fed: true } } }
impl Fx for Echo {
    fn set(&mut self, v: &Vals) {
        let mix = |m: f32| ((2.0 * (1.0 - m)).min(1.0), (2.0 * m).min(1.0));
        let mut lo = 20.0f32;
        let hi;
        match self.name {
            "Echo" => { self.tl = 0.36; self.tr = 0.36; self.fb = 0.2 + v[0] * 0.35; self.dry = 1.0; self.wet = v[0] * 0.55; hi = 5000.0; lo = 180.0 }
            "Filter Echo +" => { (self.dry, self.wet) = mix(v[0] / 100.0); self.tl = v[1]; self.tr = v[1]; self.fb = v[2] / 100.0; hi = v[3] }
            "Ping Pong Delay" => { (self.dry, self.wet) = mix(v[0] / 100.0); self.tl = v[1]; self.tr = v[2]; self.fb = v[3] / 100.0; hi = v[4]; self.wide = v[5] / 100.0; self.cross = 1.0 }
            "D-Delay +" => { self.tl = v[0]; self.tr = v[0]; self.fb = v[1] / 100.0; lo = v[2]; hi = v[3]; self.dry = v[4] / 100.0; self.wet = v[5] / 100.0; self.post = db(v[6]); self.wide = v[7] / 100.0; self.tr = v[0] + 0.018 * self.wide }
            _ => { self.tl = 1.0 / v[0].max(0.25); self.tr = self.tl; self.fb = v[1] / 100.0; lo = v[2]; hi = v[3]; self.dry = v[4] / 100.0; self.wet = v[5] / 100.0; self.post = db(v[6]) }
        }
        self.fb = self.fb.min(0.98);
        self.tl = (self.tl * FS).clamp(1.0, self.l.max()); self.tr = (self.tr * FS).clamp(1.0, self.r.max());
        if self.nl < 0.0 { self.nl = self.tl; self.nr = self.tr }
        self.lp.set(Shape::Low, hi, 0.6, 0.0); self.hp.set(Shape::High, lo, 0.6, 0.0);
        let _ = self.fed;
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            self.nl += (self.tl - self.nl) * 0.0004; self.nr += (self.tr - self.nr) * 0.0004;
            let (dl, dr) = (self.l.read(self.nl), self.r.read(self.nr));
            let (fl, fr) = (self.hp.run(0, self.lp.run(0, dl)), self.hp.run(1, self.lp.run(1, dr)));
            if self.cross > 0.0 {
                let m = (*a + *b) * 0.5;
                self.l.push(m + fr * self.fb); self.r.push(fl);
            } else { self.l.push(*a + fl * self.fb); self.r.push(*b + fr * self.fb) }
            let (mut wl, mut wr) = (fl, fr);
            if self.cross > 0.0 { let w = (1.0 - self.wide) * 0.5; (wl, wr) = (fl * (1.0 - w) + fr * w, fr * (1.0 - w) + fl * w) }
            *a = (*a * self.dry + wl * self.wet) * self.post; *b = (*b * self.dry + wr * self.wet) * self.post;
        }
    }
}

pub struct Verb { name: &'static str, /** The loud law of version 0.1.8. */ old: bool, d: Box<DattorroReverbDsp>, pre: Line, early: f32, dry: f32, wet: f32, tone: Bq, cut: Bq, disp: [Bq; 6], n: usize, up: Granular, up_mix: f32, /** The octave moves each tone up and away, but not 0 Hz: that grew with each round until the track was silent. */ still: Bq, duck: f32, env: f32, wide: f32, size: f32, /** The last 128 samples, for blocks of every size. */ last: [f32; CHUNK], at: usize }
impl Verb {
    fn new(name: &'static str, old: bool) -> Self {
        // SAFETY: the type holds only numbers and arrays of numbers. Zero is valid. `init` sets the rest.
        let mut d: Box<DattorroReverbDsp> = unsafe { Box::<DattorroReverbDsp>::new_zeroed().assume_init() };
        d.init(FS);
        Self { name, old, d, pre: Line::new(0.25), early: 0.0, dry: 1.0, wet: 0.0, tone: Bq::new(Shape::Low, 12_000.0, 0.7, 0.0), cut: Bq::new(Shape::High, 120.0, 0.7, 0.0), disp: [Bq::default(); 6], n: 0, up: Granular::new(), up_mix: 0.0, still: Bq::new(Shape::High, 30.0, 0.7, 0.0), duck: 0.0, env: 0.0, wide: 1.0, size: 0.5, last: [0.0; CHUNK], at: 0 }
    }
    fn room(&mut self, size: f32, pre: f32, damp: f32, tone: f32, early: f32) {
        self.size = size;
        let d = &mut self.d;
        d.set_pre_delay_ms(pre); d.set_bandwidth(0.9995); d.set_input_diffusion1(0.75); d.set_input_diffusion2(0.625);
        d.set_decay((0.25 + 0.7 * size).min(0.97)); d.set_decay_diffusion1(0.7); d.set_decay_diffusion2(0.5); d.set_damping(damp);
        d.set_excursion_rate(0.35); d.set_excursion_depth(0.35); d.set_wet_gain(1.0); d.set_dry_gain(0.0);
        self.tone.set(Shape::Low, tone, 0.6, 0.0); self.early = early;
    }
}
impl Fx for Verb {
    fn set(&mut self, v: &Vals) {
        let old = self.old;
        // `full` = the level of the reverb alone. The levels come from recordings of BandLab.
        let mix = |m: f32, full: f32| if old { ((2.0 * (1.0 - m)).min(1.0), (2.0 * m).min(1.0)) } else { let (s, c) = (m * std::f32::consts::FRAC_PI_2).sin_cos(); (c, s * full) };
        match self.name {
            "Vocal Verb" => { let kind = (v[6] as usize).min(3); (self.dry, self.wet) = mix(v[0] / 100.0, 0.22);
                self.room(([0.12, 0.35, 0.5, 0.65][kind] + v[2] / 100.0 * 0.4).min(1.0), [4.0, 12.0, 18.0, 30.0][kind], [0.35, 0.3, 0.2, 0.25][kind], 11_000.0, v[1] / 100.0);
                self.duck = if v[5] > 0.5 { v[3] / 100.0 } else { 0.0 }; self.env = self.env.max(0.0); self.up_mix = 0.0 }
            "Shimmer" => { (self.dry, self.wet) = mix(v[0] / 100.0, 0.37); self.room(0.45 + v[2] / 200.0, 20.0, 0.12, 13_000.0, 0.0);
                self.d.set_excursion_depth(0.2 + v[1] / 100.0); let k = v[3] / 100.0; self.d.set_input_diffusion1(0.3 + 0.45 * k); self.d.set_input_diffusion2(0.25 + 0.4 * k); self.up_mix = 0.5; self.up.set(12.0) }
            "Studio Reverb" => { let m = v[0] / 100.0; (self.dry, self.wet) = if old { mix(m, 1.0) } else { (1.0 - m * 0.5, m * 0.5) };
                // Few low tones go into the room.
                if !old { self.disp[0].set(Shape::LowShelf, 400.0, 0.5, -18.0); self.n = 1 }
                let t = v[1] / 100.0; self.room(v[2] / 100.0, 8.0 + v[2] * 0.2, 0.6 - 0.5 * t, 1800.0 * 8f32.powf(t), 0.25) }
            "Room" => { (self.dry, self.wet) = if old { (1.0, v[0] * 0.6) } else { (1.0 - v[0] * 0.5, v[0] * 0.38) }; self.room(0.25 + v[0] * 0.2, 5.0, 0.35, 9000.0, 0.4) }
            "Space Maker" => { let k = (v[4] as usize).min(8); (self.dry, self.wet) = mix(v[0] / 100.0, if k == 8 { 0.35 } else { 1.0 }); self.wide = v[1] / 10.0;
                self.room((v[2] / 10.0 * [0.7, 0.4, 0.6, 0.25, 0.45, 0.95, 0.75, 1.0, 0.85][k]).min(1.0), [5.0, 6.0, 12.0, 2.0, 8.0, 35.0, 20.0, 45.0, 1.0][k], 0.2, v[3].min(16_000.0), [0.2, 0.5, 0.3, 0.6, 0.4, 0.1, 0.2, 0.05, 0.0][k]) }
            "Spring Reverb" => { let uk = v[1] > 0.5; self.dry = 1.0; self.wet = v[0] / 100.0 * if old { 1.4 } else { 0.39 }; self.room(if uk { 0.5 } else { 0.38 }, 28.0, 0.5, if uk { 3800.0 } else { 4600.0 }, 0.0); self.cut.set(Shape::High, 260.0, 0.7, 0.0);
                for (k, b) in self.disp.iter_mut().enumerate() { b.set(Shape::All, if uk { 900.0 } else { 1300.0 } * (1.0 + k as f32 * 0.07), 2.4, 0.0) } self.n = 6 }
            _ => { let k = (v[1] as usize).min(7); (self.dry, self.wet) = mix(v[0] / 100.0, 0.39); let s = [0.75, 0.3, 0.55, 0.4, 0.65, 0.5, 0.8, 0.6][k]; self.room(s, 6.0 + s * 30.0, [0.2, 0.5, 0.3, 0.45, 0.25, 0.35, 0.15, 0.3][k], [9000.0, 5200.0, 7500.0, 6000.0, 9500.0, 7000.0, 6500.0, 8000.0][k], 0.3) }
        }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        let (mut il, mut ir, mut ol, mut or) = ([0.0f32; CHUNK], [0.0f32; CHUNK], [0.0f32; CHUNK], [0.0f32; CHUNK]);
        for i in 0..n {
            let (mut a, mut b) = (self.cut.run(0, l[i]), self.cut.run(1, r[i]));
            for d in &mut self.disp[..self.n] { a = d.run(0, a); b = d.run(1, b) }
            if self.up_mix > 0.0 { let u = self.up.next((a + b) * 0.35 + self.still.run(0, self.last[(self.at + i) % CHUNK]) * 0.45) * self.up_mix; a += u; b += u }
            il[i] = a; ir[i] = b;
        }
        self.d.process(&il, &ir, &mut ol, &mut or, 0, n);
        let places = [[7.1, 13.7, 23.3, 37.9], [9.3, 17.1, 27.7, 33.1]].map(|side: [f32; 4]| side.map(|ms| self.pre.place(ms * 48.0 * (0.4 + self.size))));
        for i in 0..n {
            self.last[self.at] = (ol[i] + or[i]) * 0.5; self.at = (self.at + 1) % CHUNK;
            self.pre.push((il[i] + ir[i]) * 0.5);
            let early = |k: &[(usize, f32); 4], p: &Line| k.iter().zip([0.7, -0.55, 0.45, 0.35]).map(|(k, level)| p.at(*k) * level).sum::<f32>();
            let (mut a, mut b) = (ol[i], or[i]);
            if self.early > 0.0 { a += early(&places[0], &self.pre) * self.early; b += early(&places[1], &self.pre) * self.early }
            a = self.tone.run(0, a); b = self.tone.run(1, b);
            if self.wide < 1.0 { let (m, d) = ((a + b) * 0.5, (a - b) * 0.5 * self.wide); a = m + d; b = m - d }
            let x = l[i].abs().max(r[i].abs());
            self.env += (x - self.env) * if x > self.env { 0.01 } else { 0.0001 };
            let g = self.wet * (1.0 - self.duck * (self.env * 5.0).min(1.0));
            l[i] = l[i] * self.dry + a * g; r[i] = r[i] * self.dry + b * g;
        }
    }
}

// ---- movement ----
pub struct Chorus { name: &'static str, l: Line, r: Line, lfo: Lfo, slow_lfo: Lfo, hz: f32, depth: f32, base: f32, fb: f32, dry: f32, wet: f32, wide: f32, tone: [Bq; 2], voices: usize, y: [f32; 2] }
impl Chorus { fn new(name: &'static str) -> Self { Self { name, l: Line::new(0.1), r: Line::new(0.1), lfo: Lfo::default(), slow_lfo: Lfo::default(), hz: 0.5, depth: 0.0, base: 480.0, fb: 0.0, dry: 1.0, wet: 0.0, wide: 1.0, tone: [Bq::new(Shape::Peak, 1000.0, 1.0, 0.0); 2], voices: 2, y: [0.0; 2] } } }
impl Fx for Chorus {
    fn set(&mut self, v: &Vals) {
        let ms = 48.0;
        match self.name {
            "ST Chorus" => { self.hz = 0.1 * 50f32.powf(v[0] / 100.0); self.depth = v[1] / 100.0 * 3.2 * ms / (0.6 + self.hz * 0.6); self.base = 9.0 * ms; self.dry = 0.8; self.wet = 0.6 }
            "Chorus Ensemble" => { self.wet = v[0] / 10.0 * 0.9; self.dry = 0.85; self.depth = v[1] / 10.0 * 4.0 * ms; self.hz = 0.1 * 60f32.powf(v[2] / 10.0); self.base = 12.0 * ms; self.voices = 3;
                self.tone[0].set(Shape::LowShelf, 200.0, 0.7, (v[3] - 5.0) * 2.0); self.tone[1].set(Shape::HighShelf, 4000.0, 0.7, (v[4] - 5.0) * 2.0) }
            "Dimension B" => { let k = (v[0] as usize).min(3); self.hz = [0.25, 0.25, 0.5, 0.5][k]; self.depth = [1.2, 1.9, 2.0, 2.6][k] * ms; self.base = 11.0 * ms; self.dry = 0.85; self.wet = [0.45, 0.55, 0.6, 0.75][k] }
            "VibeToo" => { self.hz = 0.3 + v[0] * 0.8; self.depth = v[1] / 10.0 * 2.4 * ms; self.base = 6.0 * ms; self.dry = 0.0; self.wet = 1.0; self.wide = 0.0; self.voices = 1 }
            _ => { self.hz = 0.35; self.depth = (0.5 + v[0] / 100.0 * 3.0) * ms; self.base = 22.0 * ms; self.dry = 0.85; self.wet = 0.7; self.wide = v[1] / 100.0; self.voices = 1 }
        }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let doubler = self.name == "Vocal Doubler";
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let (p, q) = (self.lfo.next(self.hz), self.slow_lfo.next(self.hz * 0.37));
            self.l.push(*a + self.y[0] * self.fb); self.r.push(*b + self.y[1] * self.fb);
            let (mut wl, mut wr) = (0.0, 0.0);
            for k in 0..self.voices {
                let ph = k as f32 / self.voices.max(1) as f32;
                let shift = if self.wide == 0.0 && !doubler { 0.0 } else { 0.25 };
                let m = |x: f32| sine(p + x) * 0.8 + sine(q + x * 1.7) * 0.2;
                wl += self.l.read(self.base + self.depth * (1.0 + m(ph)));
                wr += self.r.read(self.base * if doubler { 1.37 } else { 1.0 } + self.depth * (1.0 + m(ph + shift)));
            }
            let g = 1.0 / (self.voices as f32).sqrt();
            wl *= g; wr *= g;
            self.y = [wl, wr];
            if doubler { let w = self.wide; let (x, y) = (wl, wr); wl = x * (0.5 + 0.5 * w) + y * (0.5 - 0.5 * w); wr = y * (0.5 + 0.5 * w) + x * (0.5 - 0.5 * w) }
            for t in &mut self.tone { wl = t.run(0, wl); wr = t.run(1, wr) }
            *a = *a * self.dry + wl * self.wet; *b = *b * self.dry + wr * self.wet;
        }
    }
}

pub struct Phaser { stages: usize, fb: f32, lfo: Lfo, hz: f32, z: [[f32; 8]; 2], y: [f32; 2], range: (f32, f32) }
impl Phaser { fn new(name: &'static str) -> Self { let (stages, fb, range) = match name { "Phase 45" => (2, 0.0, (300.0, 2400.0)), "Phase 72" => (4, 0.25, (200.0, 3600.0)), _ => (6, 0.45, (160.0, 4200.0)) }; Self { stages, fb, lfo: Lfo::default(), hz: 1.0, z: [[0.0; 8]; 2], y: [0.0; 2], range } } }
impl Fx for Phaser {
    fn set(&mut self, v: &Vals) { self.hz = 0.05 * 120f32.powf(v[0] / 10.0) }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let p = self.lfo.next(self.hz);
            let f = self.range.0 * (self.range.1 / self.range.0).powf(0.5 + 0.5 * sine(p));
            let t = std::f32::consts::PI * f / FS;
            let k = (t - 1.0) / (t + 1.0);
            for (c, s) in [a, b].into_iter().enumerate() {
                let mut x = *s + self.y[c] * self.fb;
                for z in &mut self.z[c][..self.stages] { let y = k * x + *z; *z = x - k * y; x = y }
                self.y[c] = x;
                *s = (*s + x) * 0.6;
            }
        }
    }
}

/// Level movement: tremolo, auto pan, gate steps and the "pump" after each kick.
pub struct Pulse { name: &'static str, lfo: Lfo, hz: f32, depth: f32, spread: f32, now: [f32; 2] }
impl Pulse { fn new(name: &'static str) -> Self { Self { name, lfo: Lfo::default(), hz: 2.0, depth: 0.0, spread: 0.0, now: [1.0; 2] } } }
impl Fx for Pulse {
    fn set(&mut self, v: &Vals) {
        match self.name {
            "ST Tremolo" => { self.hz = 0.4 * 30f32.powf(v[0] / 100.0); self.spread = v[1] / 360.0; self.depth = v[2] / 100.0 }
            "Auto Pan" => { self.hz = v[0]; self.depth = v[1] / 100.0; self.spread = 0.5 }
            "Gater" => { self.hz = 1.0 / v[0].max(0.01); self.depth = v[1]; self.spread = 0.0 }
            _ => { self.depth = v[0] / 100.0; self.hz = 1.0 / v[1].max(0.01); self.spread = v[2] / 360.0 }
        }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let p = self.lfo.next(self.hz);
            let want = match self.name {
                "Gater" => { let g = if p < 0.5 { 1.0 } else { 1.0 - self.depth }; [g, g] }
                "Pumper" => { let q = (p + self.spread + 1.0).fract(); let g = 1.0 - self.depth * (1.0 - (q * 1.35).min(1.0)).powi(2); [g, g] }
                _ => [1.0 - self.depth * (0.5 + 0.5 * sine(p)), 1.0 - self.depth * (0.5 + 0.5 * sine(p + self.spread))],
            };
            for k in 0..2 { self.now[k] += (want[k] - self.now[k]) * 0.02 }
            *a *= self.now[0]; *b *= self.now[1];
        }
    }
}

/// A filter that a slow wave or the loudness moves.
pub struct Sweep { name: &'static str, f: Svf, lfo: Lfo, hz: f32, base: f32, q: f32, sens: f32, depth: f32, drive: f32, mode: usize, post: f32, up: f32, rel: f32, env: f32 }
#[derive(Clone, Copy, Default)]
pub struct Svf { z: [[f32; 2]; 2] }
impl Svf {
    /// The tangent costs more than the filter itself, so both sides and all samples with the same frequency share it.
    #[inline]
    pub fn knobs(hz: f32, q: f32) -> [f32; 3] {
        let g = (std::f32::consts::PI * (hz / FS).clamp(0.0002, 0.46)).tan();
        let k = 1.0 / q.max(0.3);
        [g, k, 1.0 / (1.0 + g * (g + k))]
    }
    /// Low, band, high.
    #[inline]
    pub fn run(&mut self, c: usize, x: f32, [g, k, a1]: [f32; 3]) -> [f32; 3] {
        let z = &mut self.z[c];
        let v3 = x - z[1];
        let v1 = a1 * z[0] + g * a1 * v3;
        let v2 = z[1] + g * v1;
        z[0] = 2.0 * v1 - z[0]; z[1] = 2.0 * v2 - z[1];
        [v2, v1 * k, x - k * v1 - v2]
    }
}
impl Sweep { fn new(name: &'static str) -> Self { Self { name, f: Svf::default(), lfo: Lfo::default(), hz: 1.0, base: 800.0, q: 1.0, sens: 0.0, depth: 0.0, drive: 0.0, mode: 0, post: 1.0, up: 1.0, rel: 0.001, env: 0.0 } } }
impl Fx for Sweep {
    fn set(&mut self, v: &Vals) {
        if self.name == "Auto Filter" { self.base = v[0]; self.q = 0.6 + v[1] * 0.6; self.sens = v[2] * 0.8; self.depth = v[3] * 2.0; self.hz = v[4]; self.drive = v[5]; self.mode = v[6] as usize; self.rel = slow(0.12) }
        else { self.depth = v[0] / 100.0 * 1.5; self.sens = v[1] / 100.0 * (1.0 + v[4] / 100.0 * 6.0); self.post = db(v[2]); self.rel = slow(v[3] / 1000.0); self.hz = 0.2 + v[5] / 100.0 * 8.0; self.mode = v[6] as usize; self.up = if v[7] > 0.5 { 1.0 } else { -1.0 }; self.base = if self.up > 0.0 { 320.0 } else { 2400.0 }; self.q = 3.2 }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let x = a.abs().max(b.abs());
            self.env += (x - self.env) * if x > self.env { 0.01 } else { self.rel };
            let oct = sine(self.lfo.next(self.hz)) * self.depth + self.up * (self.env * self.sens * 4.0).min(4.0);
            let hz = (self.base * oct.exp2()).clamp(30.0, 16_000.0);
            let knobs = Svf::knobs(hz, self.q);
            for (c, s) in [a, b].into_iter().enumerate() {
                let x = if self.drive > 0.0 { let d = 0.5 + self.drive; (*s * d).tanh() / d.sqrt() } else { *s };
                let o = self.f.run(c, x, knobs);
                *s = match self.mode { 0 => o[0], 1 => o[1], 2 => o[2], _ => o[0] + o[2] } * self.post;
            }
        }
    }
}

// ---- color ----
#[derive(Clone, Copy, PartialEq)]
enum Curve { Soft, Tube, Hard, Fuzz, Fold }
pub struct Drive { name: &'static str, curve: Curve, amount: f32, now: f32, post: f32, mix: f32, pre: [Bq; 2], tone: [Bq; 6], n: usize, half: [Bq; 2], cab: Option<Box<Eq>>, wow: Option<Box<(Line, Line, Lfo, Lfo)>>, flutter: f32, speed: f32, last: [f32; 2], dc: [f32; 2], xy: [f32; 2], side: bool }
impl Drive {
    fn new(name: &'static str) -> Self {
        let flat = Bq::new(Shape::Peak, 1000.0, 1.0, 0.0);
        // The shaper runs at 96 kHz, so this filter is made for half of its real frequency.
        let half = Bq::new(Shape::Low, 9500.0, 0.6, 0.0);
        Self { name, curve: Curve::Soft, amount: 1.0, now: 1.0, post: 1.0, mix: 1.0, pre: [flat; 2], tone: [flat; 6], n: 0, half: [half; 2],
            cab: matches!(name, "Guitar Amp" | "Multi Amp Pro").then(|| Box::new(Eq::new("Guitar Cab"))),
            wow: (name == "Tape Simulator").then(|| Box::new((Line::new(0.1), Line::new(0.1), Lfo::default(), Lfo::default()))), flutter: 0.0, speed: 1.0, last: [0.0; 2], dc: [0.0; 2], xy: [0.0; 2], side: false }
    }
    #[inline]
    fn shape(&self, x: f32) -> f32 {
        match self.curve {
            Curve::Soft => x.tanh(),
            Curve::Tube => if x > 0.0 { 1.0 - (-x).exp() } else { (x * 0.8).tanh() * 0.95 },
            Curve::Hard => (x * 1.2).clamp(-0.95, 0.95),
            Curve::Fuzz => { let y = (x * 1.6 + 0.12).clamp(-0.7, 0.9); y - 0.1 }
            Curve::Fold => (x.tanh() * 1.5).clamp(-0.98, 0.98) * 0.9,
        }
    }
}
impl Fx for Drive {
    fn set(&mut self, v: &Vals) {
        self.n = 0;
        let tone = |t: f32| 700.0 * 12f32.powf(t / 10.0);
        let drive;
        let mut post = 1.0;
        match self.name {
            "Dirty" => { self.curve = Curve::Hard; drive = 1.0 + v[0] * 9.0; self.mix = 0.3 + v[0] * 0.7; self.tone[0].set(Shape::Low, 7500.0, 0.6, 0.0); self.n = 1 }
            "Toasty" => { self.curve = Curve::Tube; drive = 1.0 + v[0] * 4.0; self.tone[0].set(Shape::LowShelf, 220.0, 0.7, v[0] * 2.5); self.tone[1].set(Shape::HighShelf, 7000.0, 0.7, -v[0] * 3.0); self.n = 2 }
            "BL Driver" => { self.curve = Curve::Tube; drive = 1.0 + v[0] * v[0] * 0.5; post = knob(v[1]); self.pre[0].set(Shape::High, 130.0, 0.6, 0.0); self.tone[0].set(Shape::Low, v[2].max(250.0), 0.6, 0.0); self.n = 1 }
            "Buzz Face" => { self.curve = Curve::Fuzz; drive = 3.0 + v[0] * v[0] * 1.6; post = knob(v[1]) * 0.55; self.tone[0].set(Shape::Low, 5200.0, 0.6, 0.0); self.n = 1 }
            "Delta Driver" => { self.curve = Curve::Hard; post = knob(v[0]) * 0.6; drive = 1.0 + v[1] * v[1] * 0.8; self.pre[0].set(Shape::Peak, 750.0, 0.6, 5.0); self.tone[0].set(Shape::Low, tone(v[2]), 0.6, 0.0); self.n = 1 }
            "Distortion++" => { self.curve = Curve::Hard; drive = 1.0 + v[0] * v[0] * 1.2; post = knob(v[1]) * 0.6; self.pre[0].set(Shape::High, 60.0, 0.7, 0.0) }
            "Fuzz Screamer" => { self.curve = Curve::Fuzz; drive = 1.5 + v[0] * v[0] * 1.2; post = knob(v[1]) * 0.6; self.pre[0].set(Shape::High, 320.0, 0.6, 0.0); self.tone[0].set(Shape::Low, tone(v[2]), 0.6, 0.0); self.n = 1 }
            "House of Metal" => { self.curve = Curve::Fold; post = knob(v[0]) * 0.4; drive = 5.0 + v[3] * v[3] * 2.5; self.pre[0].set(Shape::High, 90.0, 0.8, 0.0); self.pre[1].set(Shape::Peak, 900.0, 0.8, 6.0);
                self.tone[0].set(Shape::LowShelf, 140.0, 0.8, (v[1] - 3.0) * 2.5); self.tone[1].set(Shape::HighShelf, 3000.0, 0.7, (v[2] - 5.0) * 2.0); self.tone[2].set(Shape::Peak, 600.0, 0.8, -6.0); self.tone[3].set(Shape::Low, 7000.0, 0.6, 0.0); self.n = 4 }
            "Mouse Pro" => { self.curve = Curve::Hard; drive = 2.0 + v[0] * v[0] * 1.8; post = knob(v[1]) * 0.5; self.tone[0].set(Shape::Low, 12_000.0 * 0.05f32.powf(v[2] / 10.0), 0.6, 0.0); self.n = 1 }
            "Puff Pie" => { self.curve = Curve::Fold; post = knob(v[0]) * 0.45; drive = 3.0 + v[2] * v[2] * 2.0; self.tone[0].set(Shape::Peak, 1000.0, 0.6, -7.0); self.tone[1].set(Shape::Low, tone(v[1]), 0.6, 0.0); self.n = 2 }
            "Valve Screamer" => { self.curve = Curve::Soft; drive = 1.5 + v[0] * v[0] * 0.5; post = knob(v[2]) * 0.55; self.pre[0].set(Shape::High, 500.0, 0.5, 0.0); self.tone[0].set(Shape::Low, tone(v[1]), 0.6, 0.0); self.n = 1; self.mix = 0.85 }
            "Guitar Amp" | "Multi Amp Pro" => {
                let multi = self.name != "Guitar Amp"; let k = v[6] as usize;
                let heat = if multi { [0.7, 1.0, 1.8, 2.6, 0.5, 0.4, 1.9, 1.1, 1.6, 0.8, 1.8, 1.0][k.min(11)] } else { [1.2, 1.5, 0.6, 0.8][k.min(3)] };
                self.curve = if heat > 1.7 { Curve::Fold } else { Curve::Tube }; drive = 0.8 + v[0] * v[0] * 0.55 * heat; post = knob(v[5]) * 0.6;
                self.pre[0].set(Shape::High, 60.0 + 60.0 * heat, 0.7, 0.0);
                self.tone[0].set(Shape::LowShelf, 130.0, 0.7, (v[1] - 5.0) * 2.4); self.tone[1].set(Shape::Peak, 650.0, 0.6, (v[2] - 5.0) * 2.2); self.tone[2].set(Shape::HighShelf, 2600.0, 0.7, (v[3] - 5.0) * 2.2); self.tone[3].set(Shape::HighShelf, 4500.0, 0.8, (v[4] - 5.0) * 1.6); self.n = 4;
                if let Some(c) = &mut self.cab { let mut w = [0.0; VALS]; w[0] = if multi { 20.0 + k as f32 } else { 5.0 + k as f32 }; c.set(&w) }
            }
            "Tape Simulator" => { self.curve = Curve::Soft; drive = 0.6 + v[0] / 100.0 * 3.4; post = db(v[4] + 1.0); self.speed = 0.4 + v[2] / 100.0 * 1.4; self.flutter = v[3] / 100.0;
                self.tone[0].set(Shape::Low, 7000.0 + v[2] * 90.0 + v[1] * 20.0, 0.6, 0.0); self.tone[1].set(Shape::Peak, 90.0, 0.8, 2.0 * v[0] / 100.0); self.n = 2 }
            "Exciter" => { self.curve = Curve::Tube; self.side = true; self.pre[0].set(Shape::High, v[0], 0.7, 0.0); self.pre[1].set(Shape::High, v[0], 0.7, 0.0); drive = db(-v[2]) * (1.0 + v[1] / 25.0); post = db(v[3] - 14.0) * (0.4 + v[1] / 100.0) }
            _ => { let k = (v[1] as usize).min(3); self.curve = Curve::Tube; self.side = true; self.pre[0].set(Shape::High, [250.0, 2500.0, 4000.0, 1200.0][k], 0.6, 0.0); drive = [2.0, 2.5, 3.5, 2.0][k]; post = v[0] / 100.0 * [0.35, 0.4, 0.45, 0.35][k]; self.tone[0].set(Shape::Low, [2500.0, 14_000.0, 16_000.0, 12_000.0][k], 0.6, 0.0); self.n = 1 }
        }
        self.amount = drive;
        // A louder drive must not only mean a louder sound.
        self.post = if self.side { post / drive.sqrt() } else { post / drive.powf(0.55).max(0.6) };
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        let idle = [0, 1].map(|k| self.pre[k].idle());
        for c in 0..2 {
            let mut now = self.now;
            for i in 0..n {
                now += (self.amount - now) * 0.002;
                let s = if c == 0 { &mut l[i] } else { &mut r[i] };
                let dry = *s;
                let mut x = dry;
                for (b, idle) in self.pre.iter_mut().zip(idle) { if !idle { x = b.run(c, x) } }
                let x = x * now;
                // Twice the rate: the middle sample first, then the sample itself.
                let mid = self.shape((x + self.last[c]) * 0.5);
                self.last[c] = x;
                let full = self.shape(x);
                self.half[0].run(c, mid);
                let mut y = self.half[0].run(c, full);
                // No constant offset.
                let hp = y - self.dc[c] + 0.9985 * self.xy[c]; self.dc[c] = y; self.xy[c] = hp; y = hp;
                for t in &mut self.tone[..self.n] { y = t.run(c, y) }
                y *= self.post;
                *s = if self.side { dry + y } else { dry * (1.0 - self.mix) + y * self.mix };
            }
            if c == 1 { self.now = now }
        }
        if let Some(c) = &mut self.cab { c.run(l, r) }
        if let Some(w) = &mut self.wow {
            let (a, b, x, y) = &mut **w;
            for i in 0..n {
                let d = 240.0 + self.flutter * (sine(x.next(0.7 * self.speed)) * 60.0 + sine(y.next(7.3 * self.speed)) * 6.0);
                a.push(l[i]); b.push(r[i]);
                l[i] = a.read(d); r[i] = b.read(d);
            }
        }
    }
}

pub struct Crush { name: &'static str, pre: f32, post: f32, mix: f32, levels: f32, hold: f32, clip: f32, at: f32, s: [f32; 2], smooth: bool, lp: Bq }
impl Crush { fn new(name: &'static str) -> Self { Self { name, pre: 1.0, post: 1.0, mix: 1.0, levels: 256.0, hold: 1.0, clip: 1.0, at: 0.0, s: [0.0; 2], smooth: false, lp: Bq::new(Shape::Low, 9000.0, 0.6, 0.0) } } }
impl Fx for Crush {
    fn set(&mut self, v: &Vals) {
        if self.name == "Bit Bandit" { self.pre = db(v[0]); self.post = db(v[1]); self.clip = (1.0 - v[2] * 0.85).clamp(0.05, 1.0); self.levels = (v[3] - 1.0).exp2(); self.hold = (1.0 + (-v[4] + 20.0) / 40.0 * 14.0).max(1.0); self.mix = v[5]; self.smooth = v[6] < 0.5 }
        else { self.levels = (v[0].max(1.5) - 1.0).exp2(); self.hold = 1.0 + (v[1] / 100.0).powi(2) * 40.0; self.mix = v[2] / 100.0 }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            self.at += 1.0;
            if self.at >= self.hold {
                self.at -= self.hold;
                for (c, s) in [*a, *b].into_iter().enumerate() { let x = (s * self.pre).clamp(-self.clip, self.clip) / self.clip.sqrt(); self.s[c] = (x * self.levels).round() / self.levels }
            }
            let (mut x, mut y) = (self.s[0], self.s[1]);
            if self.smooth { x = self.lp.run(0, x); y = self.lp.run(1, y) }
            *a = *a * (1.0 - self.mix) + x * self.post * self.mix; *b = *b * (1.0 - self.mix) + y * self.post * self.mix;
        }
    }
}

// ---- pitch ----
/// `window` from a table: a cosine for each sample is slow on a phone. The error is under -110 dB.
#[inline]
fn grain(p: f32) -> f32 {
    const N: usize = 1024;
    static TABLE: std::sync::OnceLock<[f32; N + 1]> = std::sync::OnceLock::new();
    let table = TABLE.get_or_init(|| std::array::from_fn(|i| window(i as f32 / N as f32)));
    let x = p * N as f32;
    let i = (x as usize).min(N - 1);
    table[i] + (table[i + 1] - table[i]) * (x - i as f32)
}
/// Changes the pitch of any sound: two read heads that fade into each other.
pub struct Granular { line: Line, p: f32, step: f32, size: f32 }
impl Granular {
    pub fn new() -> Self { grain(0.0); Self { line: Line::new(0.2), p: 0.0, step: 0.0, size: 2400.0 } }
    pub fn set(&mut self, semis: f32) { self.step = 1.0 - (semis / 12.0).exp2(); }
    pub fn grain(&mut self, seconds: f32) { self.size = seconds * FS }
    #[inline]
    pub fn next(&mut self, x: f32) -> f32 {
        self.line.push(x);
        self.p += self.step / self.size;
        self.p -= self.p.floor();
        let q = (self.p + 0.5).fract();
        let g = grain(self.p);
        self.line.read(self.p * self.size + 2.0) * g + self.line.read(q * self.size + 2.0) * (1.0 - g)
    }
}
pub struct Shift { name: &'static str, g: [[Granular; 2]; 6], level: [f32; 6], n: usize, dry: f32, tone: Bq }
impl Shift { fn new(name: &'static str) -> Self { Self { name, g: std::array::from_fn(|_| std::array::from_fn(|_| Granular::new())), level: [0.0; 6], n: 1, dry: 0.0, tone: Bq::new(Shape::Low, 14_000.0, 0.6, 0.0) } } }
impl Fx for Shift {
    fn set(&mut self, v: &Vals) {
        let kind;
        match self.name {
            "Multi Shifter" => { self.dry = v[0] / 100.0; self.n = 6; for (k, s) in [12.0, 7.0, 5.0, -5.0, -7.0, -12.0].into_iter().enumerate() { self.level[k] = v[k + 1] / 100.0; for g in &mut self.g[k] { g.set(s) } } kind = v[7] }
            "Pitch Shifter" => { let m = v[1] / 100.0; self.dry = (2.0 * (1.0 - m)).min(1.0); self.level[0] = (2.0 * m).min(1.0); self.n = 1; for g in &mut self.g[0] { g.set(v[0]) } kind = v[2] }
            _ => { let m = v[3] / 10.0; self.dry = 1.0 - m * 0.7; self.level[0] = v[0] / 10.0 * m * 1.4; self.level[1] = v[1] / 10.0 * m * 1.4; self.n = 2; for g in &mut self.g[0] { g.set(-12.0) } for g in &mut self.g[1] { g.set(-24.0) } self.tone.set(Shape::Low, 500.0 * 12f32.powf(v[2] / 10.0), 0.6, 0.0); kind = 1.0 }
        }
        let size = [0.05, 0.036, 0.022][(kind as usize).min(2)];
        for v in &mut self.g { for g in v { g.grain(size) } }
    }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (c, s) in [l, r].into_iter().enumerate() {
            for x in s.iter_mut() {
                let mut y = 0.0;
                for k in 0..self.n { if self.level[k] > 0.0 { y += self.g[k][c].next(*x) * self.level[k] } }
                *x = *x * self.dry + self.tone.run(c, y);
            }
        }
    }
}

/// Plays each piece of time backwards.
pub struct Reverse { l: Line, r: Line, at: f32, len: f32, mix: f32 }
impl Reverse { fn new() -> Self { Self { l: Line::new(5.0), r: Line::new(5.0), at: 0.0, len: 24_000.0, mix: 0.5 } } }
impl Fx for Reverse {
    fn set(&mut self, v: &Vals) { self.mix = v[0] / 100.0; self.len = (v[1] * FS).clamp(960.0, 110_000.0) }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            self.l.push(*a); self.r.push(*b);
            self.at += 1.0;
            if self.at >= self.len { self.at = 0.0 }
            let edge = (self.at.min(self.len - self.at) / 240.0).min(1.0);
            let (x, y) = (self.l.read(self.at * 2.0) * edge, self.r.read(self.at * 2.0) * edge);
            *a = *a * (1.0 - self.mix) + x * self.mix; *b = *b * (1.0 - self.mix) + y * self.mix;
        }
    }
}

/// Width of the low and the high part.
pub struct Wide { low: f32, high: f32, lp: Bq }
impl Default for Wide { fn default() -> Self { Self { low: 1.0, high: 1.0, lp: Bq::new(Shape::Low, 400.0, 0.707, 0.0) } } }
impl Fx for Wide {
    fn set(&mut self, v: &Vals) { let k = v[2] / 5.0; self.low = v[0] / 100.0 * k; self.high = v[1] / 100.0 * k }
    fn run(&mut self, l: &mut [f32], r: &mut [f32]) {
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let (m, s) = ((*a + *b) * 0.5, (*a - *b) * 0.5);
            let low = self.lp.run(0, s);
            let s = low * self.low + (s - low) * self.high;
            *a = m + s; *b = m - s;
        }
    }
}
