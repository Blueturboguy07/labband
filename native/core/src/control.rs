//! The control side: commands, the project file, the take writer and export.
use crate::audio::{Audio, Msg, RecFlags, Recording, Shared, Trash};
use crate::render::{warm_tuner, Master, Mix, Renderer, Take, Tune, Tuner, CHUNK};
use crate::{calibrate, resample, wav, SR};
use rtrb::{Consumer, Producer, RingBuffer};
use serde_json::{json, Value};
use std::cell::UnsafeCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::*;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }

#[derive(Clone)]
struct BeatInfo { file: String, name: String }
#[derive(Clone)]
struct TakeInfo { file: String, rec_pos: i64, latency: i64 }

struct Writer { thread: JoinHandle<Result<(), String>>, flags: Arc<RecFlags>, info: TakeInfo }

struct Control {
    dir: PathBuf,
    outbox: Producer<Msg>,
    returns: Consumer<Trash>,
    calibration: Option<Box<crate::audio::Calibration>>,
    stale: bool, // the audio thread missed a message: send everything again
    revision: u64,
    beat: Option<BeatInfo>,
    beat_audio: Option<Arc<Vec<f32>>>,
    take: Option<TakeInfo>,
    take_audio: Option<Arc<Take>>,
    writer: Option<Writer>,
    tune: Tune,
    beat_db: f32, voice_db: f32, beat_muted: bool, voice_muted: bool,
    monitor: bool,
    headphones: bool, bluetooth: bool, route: String,
    reported_ms: f64,
    measured_ms: Option<f64>,
    measured_route: String,
    offset_ms: f64,
    notice: Option<String>,
}

pub struct Engine { audio: UnsafeCell<Audio>, control: Mutex<Control>, pub shared: Arc<Shared> }
// SAFETY: only the audio callback touches `audio` (one thread at a time, see the C header). The rest is Sync.
unsafe impl Sync for Engine {}
unsafe impl Send for Engine {}

impl Engine {
    pub fn open(dir: &Path) -> Res<Self> {
        fs::create_dir_all(dir.join("audio")).map_err(err)?;
        let (outbox, inbox) = RingBuffer::new(256);
        let (trash, returns) = RingBuffer::new(1024);
        let shared = Arc::new(Shared::default());
        let mut control = Control {
            dir: dir.into(), outbox, returns, calibration: None, stale: false, revision: 0,
            beat: None, beat_audio: None, take: None, take_audio: None, writer: None,
            tune: Tune::default(), beat_db: -3.0, voice_db: 0.0, beat_muted: false, voice_muted: false,
            monitor: false, headphones: false, bluetooth: false, route: "unknown".into(),
            reported_ms: 0.0, measured_ms: None, measured_route: String::new(), offset_ms: 0.0, notice: None,
        };
        control.load()?;
        let audio = Audio {
            inbox, trash, shared: shared.clone(),
            renderer: Renderer::new(control.beat_audio.clone(), control.take_audio.clone(), control.tune, control.mix(), 0),
            monitor_tuner: Tuner::boxed(&control.tune),
            master: Master::new(), recording: None, calibration: None,
            playing: false, monitor: false, monitor_gain: 0.0, wet: 1.0, pos: 0,
        };
        Ok(Self { audio: UnsafeCell::new(audio), control: Mutex::new(control), shared })
    }

    /// The audio callback. The caller keeps to one thread at a time.
    pub fn process(&self, input: Option<&[f32]>, output: &mut [f32]) {
        // SAFETY: see `Sync` above.
        unsafe { (*self.audio.get()).process(input, output) }
    }

    pub fn command(&self, text: &str) -> String {
        let reply = serde_json::from_str::<Value>(text).map_err(err).and_then(|v| {
            let mut c = self.control.lock().unwrap_or_else(|p| p.into_inner());
            c.collect();
            if c.stale { c.resend() }
            let extra = c.run(&v, &self.shared)?;
            Ok((extra, c.state()))
        });
        match reply {
            Ok((result, state)) => json!({"ok": true, "result": result, "state": state}),
            Err(e) => json!({"ok": false, "error": e}),
        }.to_string()
    }

    pub fn poll(&self) -> String {
        let s = &self.shared;
        let take = |cell: &std::sync::atomic::AtomicU32| f32::from_bits(cell.swap(0, Relaxed));
        json!({
            "position": s.position.load(Relaxed) as f64 / SR as f64,
            "playing": s.playing.load(Relaxed), "recording": s.recording.load(Relaxed), "monitor": s.monitor.load(Relaxed),
            "inputPeak": take(&s.input_peak), "outputPeak": take(&s.output_peak),
            "tuner": {"voiced": s.voiced.load(Relaxed), "sung": f32::from_bits(s.sung.load(Relaxed)), "target": f32::from_bits(s.target.load(Relaxed))},
            "xruns": s.xruns.load(Relaxed), "callbacks": s.callbacks.load(Relaxed), "bufferFrames": s.frames_max.load(Relaxed),
            "fault": s.panicked.load(Relaxed), "progress": s.progress.load(Relaxed),
        }).to_string()
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let c = self.control.get_mut().unwrap_or_else(|p| p.into_inner());
        if c.writer.is_some() { let _ = c.finish_recording(); }
    }
}

fn num(v: &Value, key: &str) -> Res<f64> { v[key].as_f64().filter(|n| n.is_finite()).ok_or(format!("missing_{key}")) }
fn text<'a>(v: &'a Value, key: &str) -> Res<&'a str> { v[key].as_str().ok_or(format!("missing_{key}")) }
fn gain(db: f32, muted: bool) -> f32 { if muted || db <= -60.0 { 0.0 } else { 10f32.powf(db / 20.0) } }
fn frames(ms: f64) -> i64 { (ms * SR as f64 / 1000.0).round() as i64 }

/// The highest peak in each of `count` equal parts.
fn peaks(audio: &[f32], channels: usize, count: usize) -> Vec<f32> {
    let total = audio.len() / channels;
    if total == 0 { return vec![] }
    (0..count).map(|i| {
        let (a, b) = (i * total / count, ((i + 1) * total / count).max(i * total / count + 1).min(total));
        let p = audio[a * channels..b * channels].iter().fold(0.0f32, |p, s| p.max(s.abs()));
        (p * 1000.0).round() / 1000.0
    }).collect()
}

impl Control {
    fn mix(&self) -> Mix { Mix { beat: gain(self.beat_db, self.beat_muted), voice: gain(self.voice_db, self.voice_muted) } }
    fn send(&mut self, msg: Msg) { if self.outbox.push(msg).is_err() { self.stale = true } }
    fn collect(&mut self) {
        while let Ok(item) = self.returns.pop() { if let Trash::Calibration(c) = item { self.calibration = Some(c) } }
    }
    fn resend(&mut self) {
        if self.outbox.slots() < 16 { return }
        self.stale = false;
        self.send(Msg::Beat(self.beat_audio.clone()));
        self.send_take();
        self.send(Msg::Tune(self.tune));
        self.send(Msg::Mix(self.mix()));
        self.send(Msg::Monitor(self.monitor));
    }
    fn send_take(&mut self) {
        let tuner = warm_tuner(&self.tune, self.take_audio.as_deref(), 0);
        self.send(Msg::Take(self.take_audio.clone(), tuner));
    }
    fn latency(&self) -> i64 { frames(self.measured_ms.unwrap_or(self.reported_ms)) }

    // ---- project file ----
    fn save(&mut self) -> Res<()> {
        self.revision += 1;
        let take = |t: &TakeInfo| json!({"file": t.file, "recPos": t.rec_pos, "latency": t.latency});
        let doc = json!({
            "version": 1, "revision": self.revision,
            "beat": self.beat.as_ref().map(|b| json!({"file": b.file, "name": b.name})),
            "take": self.take.as_ref().map(take),
            "recording": self.writer.as_ref().map(|w| take(&w.info)),
            "tune": self.tune_json(), "mix": self.mix_json(),
            "measuredMs": self.measured_ms, "measuredRoute": self.measured_route, "offsetMs": self.offset_ms,
        });
        let temp = self.dir.join("project.tmp");
        fs::write(&temp, doc.to_string()).map_err(err)?;
        fs::rename(temp, self.dir.join("project.json")).map_err(err)
    }
    fn load(&mut self) -> Res<()> {
        let path = self.dir.join("project.json");
        let Ok(text) = fs::read_to_string(&path) else { return Ok(()) };
        let Ok(doc) = serde_json::from_str::<Value>(&text) else {
            let _ = fs::rename(&path, self.dir.join("project.damaged.json"));
            self.notice = Some("project_damaged".into());
            return Ok(());
        };
        self.revision = doc["revision"].as_u64().unwrap_or(0);
        self.set_tune(&doc["tune"]);
        self.set_mix(&doc["mix"]);
        self.measured_ms = doc["measuredMs"].as_f64();
        self.measured_route = doc["measuredRoute"].as_str().unwrap_or("").into();
        self.offset_ms = doc["offsetMs"].as_f64().unwrap_or(0.0);
        if let (Some(file), Some(name)) = (doc["beat"]["file"].as_str(), doc["beat"]["name"].as_str()) {
            if let Ok(audio) = wav::read_float(&self.dir.join(file)) {
                self.beat = Some(BeatInfo { file: file.into(), name: name.into() });
                self.beat_audio = Some(Arc::new(audio));
            }
        }
        let info = |v: &Value| Some(TakeInfo { file: v["file"].as_str()?.into(), rec_pos: v["recPos"].as_i64()?, latency: v["latency"].as_i64()? });
        // A take that was open when the app closed.
        if let Some(open) = info(&doc["recording"]) {
            if self.use_take(open).is_ok() {
                self.notice = Some("take_recovered".into());
                return self.save();
            }
        }
        if let Some(take) = info(&doc["take"]) { let _ = self.use_take(take); }
        Ok(())
    }
    fn use_take(&mut self, info: TakeInfo) -> Res<()> {
        let audio = wav::read_float(&self.dir.join(&info.file)).map_err(err)?;
        if audio.is_empty() { return Err("empty_take".into()) }
        let start = info.rec_pos - info.latency - frames(self.offset_ms);
        self.take_audio = Some(Arc::new(Take { audio, start }));
        self.take = Some(info);
        Ok(())
    }

    // ---- state for the screen ----
    fn tune_json(&self) -> Value {
        let t = &self.tune;
        json!({"on": t.on, "key": t.key, "scale": t.scale, "amount": t.amount, "retune": t.retune, "smooth": t.smooth, "shift": t.shift})
    }
    fn mix_json(&self) -> Value {
        json!({"beatDb": self.beat_db, "voiceDb": self.voice_db, "beatMuted": self.beat_muted, "voiceMuted": self.voice_muted})
    }
    fn state(&mut self) -> Value {
        json!({
            "revision": self.revision,
            "beat": self.beat.as_ref().zip(self.beat_audio.as_ref()).map(|(b, a)| json!({"name": b.name, "seconds": a.len() as f64 / 2.0 / SR as f64})),
            "take": self.take_audio.as_ref().map(|t| json!({"start": t.start as f64 / SR as f64, "seconds": t.audio.len() as f64 / SR as f64})),
            "recording": self.writer.is_some(), "monitor": self.monitor,
            "tune": self.tune_json(), "mix": self.mix_json(),
            "route": {"name": self.route, "headphones": self.headphones, "bluetooth": self.bluetooth},
            "latency": {"reportedMs": self.reported_ms, "measuredMs": self.measured_ms, "offsetMs": self.offset_ms,
                        "usedMs": self.measured_ms.unwrap_or(self.reported_ms), "tunerMs": crate::TUNER_DELAY as f64 * 1000.0 / SR as f64},
            "notice": self.notice.take(),
        })
    }
    fn set_tune(&mut self, v: &Value) {
        let f = |key: &str, old: f32, lo: f32, hi: f32| v[key].as_f64().map_or(old, |n| (n as f32).clamp(lo, hi));
        let t = self.tune;
        self.tune = Tune {
            on: v["on"].as_bool().unwrap_or(t.on),
            key: v["key"].as_i64().map_or(t.key, |n| n.clamp(0, 11) as i32),
            scale: v["scale"].as_i64().map_or(t.scale, |n| n.clamp(0, 7) as i32),
            amount: f("amount", t.amount, 0.0, 1.0), retune: f("retune", t.retune, 0.0, 1.0),
            smooth: f("smooth", t.smooth, 0.0, 1.0), shift: f("shift", t.shift, -12.0, 12.0),
        };
    }
    fn set_mix(&mut self, v: &Value) {
        let f = |key: &str, old: f32| v[key].as_f64().map_or(old, |n| (n as f32).clamp(-60.0, 12.0));
        self.beat_db = f("beatDb", self.beat_db);
        self.voice_db = f("voiceDb", self.voice_db);
        self.beat_muted = v["beatMuted"].as_bool().unwrap_or(self.beat_muted);
        self.voice_muted = v["voiceMuted"].as_bool().unwrap_or(self.voice_muted);
    }

    // ---- commands ----
    fn run(&mut self, v: &Value, shared: &Shared) -> Res<Value> {
        let cmd = text(v, "cmd")?;
        if self.writer.is_some() && matches!(cmd, "beat.load" | "transport.play" | "transport.seek" | "latency.calibrate" | "export.render" | "record.start") {
            return Err("recording".into());
        }
        match cmd {
            "state.get" => {}
            "peaks.get" => {
                let n = v["count"].as_u64().unwrap_or(300).clamp(1, 4000) as usize;
                return Ok(json!({"beat": self.beat_audio.as_ref().map(|a| peaks(a, 2, n)), "take": self.take_audio.as_ref().map(|t| peaks(&t.audio, 1, n))}));
            }
            "beat.load" => {
                let (path, rate, channels) = (text(v, "path")?, num(v, "rate")? as u32, num(v, "channels")? as usize);
                if !(8_000..=192_000).contains(&rate) || !(1..=8).contains(&channels) { return Err("bad_format".into()) }
                let raw = wav::read_raw(&mut fs::File::open(path).map_err(err)?).map_err(err)?;
                if raw.len() < channels { return Err("empty_beat".into()) }
                let audio = resample::to_stereo_48k(&raw, channels, rate);
                drop(raw);
                let file = format!("audio/beat-{}.wav", self.revision + 1);
                let mut w = wav::FloatWriter::create(&self.dir.join(&file), 2).map_err(err)?;
                for part in audio.chunks(1 << 16) { w.write(part).map_err(err)?; }
                w.commit().map_err(err)?;
                self.beat = Some(BeatInfo { file, name: v["name"].as_str().unwrap_or("Beat").into() });
                self.beat_audio = Some(Arc::new(audio));
                self.send(Msg::Stop);
                self.send(Msg::Beat(self.beat_audio.clone()));
                self.save()?;
            }
            "transport.play" | "transport.seek" => {
                let pos = v["position"].as_f64().map_or(shared.position.load(Relaxed), |s| (s.max(0.0) * SR as f64) as i64);
                let tuner = warm_tuner(&self.tune, self.take_audio.as_deref(), pos);
                self.send(Msg::Play { pos, tuner });
                if cmd == "transport.seek" && !shared.playing.load(Relaxed) { self.send(Msg::Stop) }
            }
            "transport.stop" => if self.writer.is_some() { self.finish_recording()? } else { self.send(Msg::Stop) },
            "record.start" => {
                let pos = v["position"].as_f64().map_or(0, |s| (s.max(0.0) * SR as f64) as i64);
                self.start_recording(pos, shared)?;
            }
            // Connectors send this at an interruption, so it stops plain playback too.
            "record.stop" => if self.writer.is_some() { self.finish_recording()? } else { self.send(Msg::Stop) },
            "monitor.set" => {
                let on = v["on"].as_bool().ok_or("missing_on")?;
                if on && self.bluetooth { return Err("monitor_bluetooth".into()) }
                if on && !self.headphones { return Err("monitor_needs_headphones".into()) }
                self.monitor = on;
                self.send(Msg::Monitor(on));
            }
            "tune.set" => { self.set_tune(v); self.send(Msg::Tune(self.tune)); self.save()?; }
            "mix.set" => { self.set_mix(v); self.send(Msg::Mix(self.mix())); self.save()?; }
            "route.set" => {
                let had = self.headphones;
                self.headphones = v["headphones"].as_bool().unwrap_or(false);
                self.bluetooth = v["bluetooth"].as_bool().unwrap_or(false);
                let name = v["name"].as_str().unwrap_or("unknown").to_string();
                // A measured delay belongs to one route only.
                if name != self.measured_route { self.measured_ms = None }
                self.route = name;
                self.reported_ms = v["latencyMs"].as_f64().unwrap_or(0.0).clamp(0.0, 1000.0);
                if self.monitor && (!self.headphones || self.bluetooth) { self.monitor = false; self.send(Msg::Monitor(false)) }
                if had && !self.headphones {
                    if self.writer.is_some() {
                        self.finish_recording()?;
                        self.notice = Some("headphones_removed".into());
                    } else { self.send(Msg::Stop) }
                }
            }
            "latency.offset" => {
                self.offset_ms = num(v, "ms")?.clamp(-500.0, 500.0);
                self.move_take();
                self.save()?;
            }
            "latency.calibrate" => {
                self.calibration = None;
                self.send(Msg::Calibrate(Box::new(calibrate::new())));
                let limit = Instant::now() + Duration::from_secs(6);
                while self.calibration.is_none() {
                    if Instant::now() > limit { return Err("audio_not_running".into()) }
                    std::thread::sleep(Duration::from_millis(20));
                    self.collect();
                }
                let c = self.calibration.take().ok_or("internal")?;
                let mut ms: Vec<f64> = calibrate::analyse(&c)?.iter().map(|l| *l as f64 * 1000.0 / SR as f64).collect();
                ms.sort_by(f64::total_cmp);
                let spread = ms[ms.len() - 1] - ms[0];
                if spread > 5.0 { return Err("unsteady".into()) }
                self.measured_ms = Some(ms[ms.len() / 2]);
                self.measured_route = self.route.clone();
                self.save()?;
                return Ok(json!({"runsMs": ms, "spreadMs": spread, "medianMs": self.measured_ms}));
            }
            "export.render" => return self.export(shared),
            _ => return Err("unknown_command".into()),
        }
        Ok(Value::Null)
    }

    fn move_take(&mut self) {
        let Some((info, old)) = self.take.clone().zip(self.take_audio.clone()) else { return };
        let start = info.rec_pos - info.latency - frames(self.offset_ms);
        self.take_audio = Some(Arc::new(Take { audio: old.audio.clone(), start }));
        self.send_take();
    }

    fn start_recording(&mut self, pos: i64, shared: &Shared) -> Res<()> {
        let before = shared.callbacks.load(Relaxed);
        std::thread::sleep(Duration::from_millis(60));
        if shared.callbacks.load(Relaxed) == before { return Err("audio_not_running".into()) }
        let info = TakeInfo { file: format!("audio/take-{}.wav", self.revision + 1), rec_pos: pos, latency: self.latency() };
        let mut file = wav::FloatWriter::create(&self.dir.join(&info.file), 1).map_err(err)?;
        let (sink, mut source) = RingBuffer::<f32>::new(SR as usize * 10);
        let flags = Arc::new(RecFlags::default());
        let thread_flags = flags.clone();
        let thread = std::thread::Builder::new().name("take-writer".into()).spawn(move || {
            let mut block = Vec::with_capacity(48_000);
            let mut turns = 0u32;
            loop {
                let done = thread_flags.done.load(Acquire);
                block.clear();
                while let Ok(s) = source.pop() { block.push(s); if block.len() == 48_000 { break } }
                if !block.is_empty() { file.write(&block).map_err(err)?; }
                turns += 1;
                if turns % 5 == 0 || done { file.commit().map_err(err)?; }
                if done && source.is_empty() { return Ok(()) }
                if block.len() < 48_000 { std::thread::sleep(Duration::from_millis(50)) }
            }
        }).map_err(err)?;
        self.writer = Some(Writer { thread, flags: flags.clone(), info });
        self.save()?;
        self.send(Msg::Record { pos, recording: Box::new(Recording { sink, flags }) });
        Ok(())
    }

    fn finish_recording(&mut self) -> Res<()> {
        let Some(w) = self.writer.take() else { return Ok(()) };
        self.send(Msg::Stop);
        // The phone can close the stream first (a call). Then nobody answers, so do not wait for ever.
        let limit = Instant::now() + Duration::from_millis(500);
        while !w.flags.done.load(Acquire) && Instant::now() < limit { std::thread::sleep(Duration::from_millis(5)) }
        w.flags.done.store(true, Release);
        let written = w.thread.join().map_err(|_| "writer_failed".to_string())?;
        if w.flags.dropped.load(Relaxed) > 0 { self.notice = Some("take_has_gaps".into()) }
        if written.is_err() { self.notice = Some("disk_error".into()) }
        let used = self.use_take(w.info);
        self.save()?;
        used?;
        self.send_take();
        Ok(())
    }

    fn export(&mut self, shared: &Shared) -> Res<Value> {
        if self.beat_audio.is_none() && self.take_audio.is_none() { return Err("nothing_to_export".into()) }
        self.send(Msg::Stop);
        let mut r = Renderer::new(self.beat_audio.clone(), self.take_audio.clone(), self.tune, self.mix(), 0);
        let mut master = Master::new();
        let end = r.end();
        let path = self.dir.join("mix.wav");
        let mut out = wav::Pcm24Writer::create(&path, 2).map_err(err)?;
        let (mut pos, mut peak) = (0i64, 0.0f32);
        while pos < end {
            let n = CHUNK.min((end - pos) as usize);
            let (mut left, mut right) = ([0.0f32; CHUNK], [0.0f32; CHUNK]);
            r.render(pos, &mut left[..n], &mut right[..n]);
            master.run(&mut left[..n], &mut right[..n]);
            for i in 0..n {
                peak = peak.max(left[i].abs()).max(right[i].abs());
                out.push(left[i]).map_err(err)?;
                out.push(right[i]).map_err(err)?;
            }
            pos += n as i64;
            shared.progress.store((pos * 100 / end) as u32, Relaxed);
        }
        out.finish().map_err(err)?;
        Ok(json!({"path": path.to_string_lossy(), "seconds": end as f64 / SR as f64, "peak": peak}))
    }
}
