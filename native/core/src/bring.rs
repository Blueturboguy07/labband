//! Brings a song from another app: ZIP files, WAV and raw sound, MIDI files, and the check of the tracks against the finished mix.
use crate::disk::Samples;
use crate::resample::{channel, Resampler};
use crate::wav::FloatWriter;
use miniz_oxide::inflate::stream::{inflate, InflateState};
use miniz_oxide::{DataFormat, MZFlush, MZStatus};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }
fn u16_at(b: &[u8], i: usize) -> u16 { b.get(i..i + 2).map_or(0, |x| u16::from_le_bytes([x[0], x[1]])) }
fn u32_at(b: &[u8], i: usize) -> u32 { b.get(i..i + 4).map_or(0, |x| u32::from_le_bytes([x[0], x[1], x[2], x[3]])) }
fn u64_at(b: &[u8], i: usize) -> u64 { u32_at(b, i) as u64 | (u32_at(b, i + 4) as u64) << 32 }

// ---- ZIP ----
#[derive(Clone, Debug)]
pub struct Entry { pub name: String, pub size: u64, packed: u64, at: u64, method: u16, crc: u32, locked: bool }
pub fn is_zip(path: &Path) -> bool { let mut b = [0u8; 4]; File::open(path).and_then(|mut f| f.read_exact(&mut b)).is_ok() && (b == *b"PK\x03\x04" || b == *b"PK\x05\x06") }
/// True when the file begins like a MIDI file. Some programs put the notes into a RIFF file (.rmi).
pub fn is_midi(path: &Path) -> bool { let mut b = [0u8; 12]; File::open(path).and_then(|mut f| f.read_exact(&mut b)).is_ok() && (b.starts_with(b"MThd") || riff_midi(&b)) }
fn riff_midi(b: &[u8]) -> bool { b.starts_with(b"RIFF") && b.get(8..12) == Some(b"RMID") }
/// The files of a ZIP archive, without folders and without the notes of a Mac.
pub fn zip_list(path: &Path) -> Res<Vec<Entry>> {
    let mut f = File::open(path).map_err(err)?;
    let len = f.metadata().map_err(err)?.len();
    let mut read = |at: u64, n: u64| -> Res<Vec<u8>> { let mut b = vec![0; n.min(len.saturating_sub(at)) as usize]; f.seek(SeekFrom::Start(at)).map_err(err)?; f.read_exact(&mut b).map_err(err)?; Ok(b) };
    // The table is at the end, before a comment of at most 64 kB.
    let tail_at = len.saturating_sub(66_000);
    let tail = read(tail_at, 66_000)?;
    let end = (0..tail.len().saturating_sub(21)).rev().find(|i| tail[*i..].starts_with(b"PK\x05\x06")).ok_or("zip_damaged")?;
    let (mut count, mut size, mut at) = (u16_at(&tail, end + 10) as u64, u32_at(&tail, end + 12) as u64, u32_at(&tail, end + 16) as u64);
    // A large archive has a second end with longer numbers.
    if (count == 0xffff || size == 0xffff_ffff || at == 0xffff_ffff) && end >= 20 && tail[end - 20..].starts_with(b"PK\x06\x07") {
        let big = read(u64_at(&tail, end - 20 + 8), 56)?;
        if big.starts_with(b"PK\x06\x06") { count = u64_at(&big, 32); size = u64_at(&big, 40); at = u64_at(&big, 48) }
    }
    if size > 64 << 20 { return Err("zip_damaged".into()) }
    let table = read(at, size)?;
    let (mut out, mut i) = (vec![], 0usize);
    for _ in 0..count.min(100_000) {
        if !table.get(i..).is_some_and(|t| t.starts_with(b"PK\x01\x02")) { return Err("zip_damaged".into()) }
        let (flags, name_len, extra_len, note_len) = (u16_at(&table, i + 8), u16_at(&table, i + 28) as usize, u16_at(&table, i + 30) as usize, u16_at(&table, i + 32) as usize);
        let raw = table.get(i + 46..i + 46 + name_len).ok_or("zip_damaged")?;
        let mut e = Entry { name: String::from_utf8_lossy(raw).into_owned(), size: u32_at(&table, i + 24) as u64, packed: u32_at(&table, i + 20) as u64, at: u32_at(&table, i + 42) as u64, method: u16_at(&table, i + 10), crc: u32_at(&table, i + 16), locked: flags & 1 != 0 };
        // Longer numbers and a name in UTF-8 can be in the extra fields.
        let extra = table.get(i + 46 + name_len..i + 46 + name_len + extra_len).ok_or("zip_damaged")?;
        let mut k = 0;
        while k + 4 <= extra.len() {
            let (id, n) = (u16_at(extra, k), u16_at(extra, k + 2) as usize);
            let field = extra.get(k + 4..k + 4 + n).unwrap_or(&[]);
            if id == 1 { let mut j = 0; for slot in [&mut e.size, &mut e.packed, &mut e.at] { if *slot == 0xffff_ffff { *slot = u64_at(field, j); j += 8 } } }
            if id == 0x7075 && field.len() > 5 { e.name = String::from_utf8_lossy(&field[5..]).into_owned() }
            k += 4 + n;
        }
        i += 46 + name_len + extra_len + note_len;
        let last = e.name.rsplit(['/', '\\']).next().unwrap_or("");
        if last.is_empty() || last.starts_with('.') || e.name.contains("__MACOSX") { continue }
        out.push(e);
    }
    Ok(out)
}
pub(crate) struct Crc { table: [u32; 256], now: u32 }
impl Crc {
    pub fn new() -> Self { let mut table = [0u32; 256]; for (i, t) in table.iter_mut().enumerate() { let mut c = i as u32; for _ in 0..8 { c = if c & 1 != 0 { 0xedb8_8320 ^ c >> 1 } else { c >> 1 } } *t = c } Self { table, now: !0 } }
    pub fn add(&mut self, b: &[u8]) { for x in b { self.now = self.table[((self.now ^ *x as u32) & 255) as usize] ^ self.now >> 8 } }
    pub fn end(&self) -> u32 { !self.now }
}
/// Writes one file of the archive to `to` and checks it.
pub fn zip_take(path: &Path, e: &Entry, to: &Path) -> Res<()> {
    if e.locked { return Err("zip_locked".into()) }
    let mut f = File::open(path).map_err(err)?;
    let mut head = [0u8; 30];
    f.seek(SeekFrom::Start(e.at)).map_err(err)?;
    f.read_exact(&mut head).map_err(|_| "zip_damaged")?;
    if !head.starts_with(b"PK\x03\x04") { return Err("zip_damaged".into()) }
    f.seek(SeekFrom::Current(u16_at(&head, 26) as i64 + u16_at(&head, 28) as i64)).map_err(err)?;
    let mut from = f.take(e.packed);
    let mut out = BufWriter::new(File::create(to).map_err(err)?);
    let (mut crc, mut done) = (Crc::new(), 0u64);
    let mut buf = vec![0u8; 1 << 17];
    match e.method {
        0 => loop { let n = from.read(&mut buf).map_err(err)?; if n == 0 { break } crc.add(&buf[..n]); done += n as u64; out.write_all(&buf[..n]).map_err(err)? },
        8 => {
            let mut state = InflateState::new_boxed(DataFormat::Raw);
            let mut open = vec![0u8; 1 << 18];
            let (mut have, mut at) = (0usize, 0usize);
            loop {
                if at == have { have = from.read(&mut buf).map_err(err)?; at = 0 }
                let r = inflate(&mut state, &buf[at..have], &mut open, MZFlush::None);
                at += r.bytes_consumed;
                crc.add(&open[..r.bytes_written]); done += r.bytes_written as u64;
                out.write_all(&open[..r.bytes_written]).map_err(err)?;
                match r.status { Ok(MZStatus::StreamEnd) => break, Ok(_) if r.bytes_written > 0 || r.bytes_consumed > 0 || at < have => {} Ok(_) if have > 0 => {} _ => return Err("zip_damaged".into()) }
                if done > e.size { return Err("zip_damaged".into()) }
            }
        }
        _ => return Err("zip_method".into()),
    }
    out.flush().map_err(err)?;
    if done != e.size || crc.end() != e.crc { return Err("zip_damaged".into()) }
    Ok(())
}

// ---- sound files ----
/// A sound file without compression. Reads the first two channels.
pub struct Pcm { file: BufReader<File>, start: u64, pub frames: u64, /** So many bytes of sound can still come: after them a WAV file has names and pictures. */ left: u64, pub channels: usize, pub rate: u32, bits: usize, float: bool, /** Tempo that some programs write into a loop file. */ pub tempo: Option<f32> }
impl Pcm {
    /// Numbers as the phone decodes them (M4A, MP3 …): floats, or whole numbers with 16 bits.
    pub fn raw(path: &Path, rate: u32, channels: usize, bits: usize) -> Res<Self> {
        if !matches!(bits, 16 | 32) { return Err("bad_format".into()) }
        let file = File::open(path).map_err(err)?;
        let frames = file.metadata().map_err(err)?.len() / (bits / 8 * channels) as u64;
        Ok(Self { file: BufReader::with_capacity(1 << 18, file), start: 0, frames, left: 0, channels, rate, bits, float: bits == 32, tempo: None })
    }
    /// None = not a WAV file that we read here.
    pub fn wav(path: &Path) -> Res<Option<Self>> { Self::head(File::open(path).map_err(err)?, false) }
    /// A WAV file of another app, without a copy. None also for all that the decoder of the phone does better or says better: a cut file,
    /// RF64, more than 2 GB or 1 hour, float 64, 8 bits, more than two channels.
    pub fn straight(file: File) -> Res<Option<Self>> { Self::head(file, true) }
    fn head(mut file: File, straight: bool) -> Res<Option<Self>> {
        file.seek(SeekFrom::Start(0)).map_err(err)?;
        let len = file.metadata().map_err(err)?.len();
        let mut head = [0u8; 12];
        if file.read_exact(&mut head).is_err() || !(head.starts_with(b"RIFF") || head.starts_with(b"RF64")) || &head[8..] != b"WAVE" { return Ok(None) }
        let (mut at, mut fmt, mut data, mut long, mut tempo, mut cut) = (12u64, None, None, 0u64, None, false);
        while at <= len - 8 {
            let mut h = [0u8; 8];
            file.seek(SeekFrom::Start(at)).map_err(err)?;
            file.read_exact(&mut h).map_err(err)?;
            let size = u32_at(&h, 4) as u64;
            let mut body = |n: u64| -> Res<Vec<u8>> { let mut b = vec![0; size.min(n).min(len - at - 8) as usize]; file.read_exact(&mut b).map_err(err)?; Ok(b) };
            match &h[..4] {
                b"ds64" => long = u64_at(&body(28)?, 8),
                b"fmt " => fmt = Some(body(40)?),
                b"acid" => { let b = body(24)?; let t = f32::from_bits(u32_at(&b, 20)); if (30.0..400.0).contains(&t) { tempo = Some(t) } }
                // The first one is the sound, as for every player. What stands behind it can be anything, also 100 MB of zeros that look like empty parts.
                b"data" if data.is_none() => { let room = len - at - 8;
                    // Some recorders, and programs that write into a stream, never write the size: the sound goes to the end of the file. An empty sound has other parts behind it.
                    let size = match size { 0xffff_ffff if long > 0 => long, 0xffff_ffff => room, 0 if room > 8 => { file.read_exact(&mut h).map_err(err)?; if h[..4].iter().all(|c| matches!(c, b' '..=b'~')) && u32_at(&h, 4) as u64 <= room - 8 { 0 } else { room } } _ => size };
                    cut = size > room; data = Some((at + 8, size.min(room))); if fmt.is_some() && size > 0 { at = at.saturating_add(size).saturating_add(8 + (size & 1)); continue } }
                [0, 0, 0, 0] if data.is_some() && fmt.is_some() => break,
                _ => {}
            }
            at += 8 + size + (size & 1);
        }
        let (Some(f), Some((start, size))) = (fmt, data) else { return Ok(None) };
        let (mut tag, channels, rate, bits) = (u16_at(&f, 0), u16_at(&f, 2) as usize, u32_at(&f, 4), u16_at(&f, 14) as usize);
        if tag == 0xfffe { tag = u16_at(&f, 24) }
        let ok = matches!((tag, bits), (1, 8 | 16 | 24 | 32) | (3, 32 | 64)) && (1..=8).contains(&channels) && (8_000..=192_000).contains(&rate);
        if !ok { return Ok(None) }
        let step = (channels * bits / 8) as u64;
        if straight && (cut || size < step || !head.starts_with(b"RIFF") || len > i32::MAX as u64 || channels > 2 || !matches!((tag, bits), (1, 16 | 24 | 32) | (3, 32))
            || u16_at(&f, 12) as u64 != step || size / step > rate as u64 * 3_600) { return Ok(None) }
        file.seek(SeekFrom::Start(start)).map_err(err)?;
        Ok(Some(Self { file: BufReader::with_capacity(1 << 18, file), start, frames: size / (channels * bits / 8) as u64, left: 0, channels, rate, bits, float: tag == 3, tempo }))
    }
    pub(crate) fn seek(&mut self, frame: u64) -> Res<()> {
        let (frame, step) = (frame.min(self.frames), (self.channels * self.bits / 8) as u64);
        self.left = (self.frames - frame) * step;
        self.file.seek(SeekFrom::Start(self.start + frame * step)).map(|_| ()).map_err(err)
    }
    /// The next frames, left and right.
    pub(crate) fn read(&mut self, frames: usize, l: &mut Vec<f32>, r: &mut Vec<f32>) -> Res<usize> {
        let width = self.bits / 8; let step = width * self.channels;
        let mut b = vec![0u8; ((frames * step) as u64).min(self.left) as usize];
        self.left -= b.len() as u64;
        let mut have = 0;
        while have < b.len() { let n = self.file.read(&mut b[have..]).map_err(err)?; if n == 0 { break } have += n }
        // The sizes come from the file, so all of it must be there. Another app can stop in the middle.
        if have < b.len() { return Err("file_unread".into()) }
        let n = have / step;
        let right = if self.channels > 1 { width } else { 0 };
        let one: fn(&[u8]) -> f32 = match (self.float, self.bits) {
            (true, 32) => |b| { let v = f32::from_le_bytes([b[0], b[1], b[2], b[3]]); heal(v) },
            (true, _) => |b| { let v = f64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]) as f32; heal(v) },
            (_, 8) => |b| (b[0] as f32 - 128.0) / 128.0,
            (_, 16) => |b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32_768.0,
            (_, 24) => |b| (i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8) as f32 / 8_388_608.0,
            _ => |b| (i32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64 / 2_147_483_648.0) as f32,
        };
        for f in b[..n * step].chunks_exact(step) { l.push(one(f)); r.push(one(&f[right..])) }
        Ok(n)
    }
}

/// A broken file can hold any number. No sound is 96 dB over the top, and numbers near the end of the range made each effect of the track silent until the song opened again.
fn heal(v: f32) -> f32 { if v.is_finite() { v.clamp(-65_536.0, 65_536.0) } else { 0.0 } }

/// Every so many samples of the file one goes into the sketch. A mix is the sum of its tracks at each of these places too.
const EVERY: usize = 24;
const SKETCH: usize = 400_000;
pub struct Sketch { pub rate: u32, pub at: Vec<[f32; 2]> }
/// One part with sound: file name, start and length in s.
pub struct Stem { pub parts: Vec<(String, f64, f64)>, pub seconds: f64, pub stereo: bool, pub peak: f32, pub sketch: Sketch }
/// Sound under -84 dB for this long (s) splits a track into two regions.
const GAP: f64 = 4.0;
const EDGE: f64 = 0.15;
/// Takes a sound file apart into the regions that sound. The silence between them needs no room on the phone.
/// `whole`: one file from the start to the end.
pub fn stem(src: &mut Pcm, whole: bool, name: &mut dyn FnMut() -> (String, PathBuf), tell: &mut dyn FnMut(f32)) -> Res<Stem> {
    const QUIET: f32 = 2.0 / 32_768.0;
    if src.frames < 64 { return Err("empty_file".into()) }
    // First look: loud places, one or two channels, peak, sketch.
    // About 0.01 s. The true length: at 22,050 Hz the places were 0.5 s off at the end of a song.
    let cell = src.rate as usize / 100; let time = cell as f64 / src.rate as f64;
    let (mut loud, mut stereo, mut peak, mut sketch): (Vec<bool>, bool, f32, Vec<[f32; 2]>) = (vec![], false, 0.0, vec![]);
    let (mut l, mut r, mut at) = (Vec::new(), Vec::new(), 0u64);
    src.seek(0)?;
    loop {
        l.clear(); r.clear();
        let n = src.read(cell * 256, &mut l, &mut r)?;
        if n == 0 { break }
        stereo |= l != r;
        for (a, b) in l.chunks(cell).zip(r.chunks(cell)) { let top = a.iter().chain(b).fold(0.0f32, |m, s| m.max(s.abs())); peak = peak.max(top); loud.push(top > QUIET) }
        let mut i = (EVERY - (at % EVERY as u64) as usize) % EVERY;
        while i < n && sketch.len() < SKETCH { sketch.push([l[i], r[i]]); i += EVERY }
        at += n as u64;
        tell(0.25 * at as f32 / src.frames as f32);
    }
    let frames = at; // the header can promise more
    let mut spans: Vec<(f64, f64)> = vec![];
    for (i, _) in loud.iter().enumerate().filter(|x| *x.1) {
        let (a, b) = (i as f64 * time, (i + 1) as f64 * time);
        match spans.last_mut() { Some(s) if a - s.1 < GAP => s.1 = b, _ => spans.push((a, b)) }
    }
    let re = Resampler::new(src.rate);
    let total = re.as_ref().map_or(frames, |r| r.out(frames));
    let sr = crate::SR as f64;
    let spans: Vec<(u64, u64)> = spans.iter().map(|(a, b)| (((a - EDGE).max(0.0) * sr) as u64, (((b + EDGE) * sr) as u64).min(total))).filter(|(a, b)| b > a).collect();
    let spans = if whole { vec![(0, total)] } else { spans };
    let all: u64 = spans.iter().map(|(a, b)| b - a).sum::<u64>().max(1);
    let mut parts = vec![];
    let mut done = 0u64;
    let mut files: Vec<PathBuf> = vec![];
    let result = (|| -> Res<()> {
        for (a, b) in &spans {
            let (id, path) = name();
            files.push(path.clone());
            let mut w = FloatWriter::create(&path, if stereo { 2 } else { 1 }).map_err(err)?;
            let mut i = *a;
            while i < *b {
                let n = (b - i).min(1 << 18) as usize;
                l.clear(); r.clear();
                let (x, y) = if let Some(re) = &re {
                    let base = re.first(i).max(0);
                    let last = re.first(i + n as u64 - 1) + 2 * re.reach() as i64;
                    src.seek(base as u64)?;
                    src.read((last - base).max(1) as usize, &mut l, &mut r)?;
                    (channel(re, &l, base, i, n), if stereo { channel(re, &r, base, i, n) } else { vec![] })
                } else { src.seek(i)?; src.read(n, &mut l, &mut r)?; l.resize(n, 0.0); r.resize(n, 0.0); (std::mem::take(&mut l), std::mem::take(&mut r)) };
                if stereo { let both: Vec<f32> = x.iter().zip(&y).flat_map(|(a, b)| [*a, *b]).collect(); w.write(&both).map_err(err)? } else { w.write(&x).map_err(err)? }
                i += n as u64; done += n as u64;
                tell(0.25 + 0.75 * done as f32 / all as f32);
            }
            w.commit().map_err(err)?;
            parts.push((id, *a as f64 / sr, (b - a) as f64 / sr));
        }
        Ok(())
    })();
    if let Err(e) = result { for f in files { let _ = std::fs::remove_file(f); } return Err(e) }
    Ok(Stem { parts, seconds: total as f64 / sr, stereo, peak, sketch: Sketch { rate: src.rate, at: sketch } })
}

// ---- the mix ----
pub struct Match { /** Place of the finished mix in the list. */ pub mix: usize, /** Left and right level of every file in the mix. */ pub gains: Vec<[f32; 2]>, /** What stays when the tracks are taken away from the mix, in dB of the mix. */ pub rest: f32 }
/// Finds the file that is the sum of the others, and how loud each of the others is in it.
pub fn matching(all: &[Option<&Sketch>]) -> Option<Match> {
    let rate = all.iter().flatten().next()?.rate;
    let on: Vec<usize> = (0..all.len()).filter(|i| all[*i].is_some_and(|s| s.rate == rate && s.at.iter().any(|x| x[0] != 0.0 || x[1] != 0.0))).collect();
    if on.len() < 3 { return None }
    let n = on.len();
    let long = on.iter().map(|i| all[*i].unwrap().at.len()).max()?;
    let get = |i: usize| &all[on[i]].unwrap().at;
    // How much each pair has in common, for the left and the right side.
    let mut g = vec![[0.0f64; 2]; n * n];
    for i in 0..n { for j in i..n { let mut s = [0.0f64; 2]; for (a, b) in get(i).iter().zip(get(j)) { s[0] += (a[0] * b[0]) as f64; s[1] += (a[1] * b[1]) as f64 } g[i * n + j] = s; g[j * n + i] = s } }
    let _ = long;
    let mut best: Option<Match> = None;
    for m in 0..n {
        let rows: Vec<usize> = (0..n).filter(|i| *i != m).collect();
        let mut gains = vec![[0.0f32; 2]; all.len()];
        let (mut rest, mut whole) = (0.0, 0.0);
        for c in 0..2 {
            let x = solve(&rows.iter().map(|i| rows.iter().map(|j| g[i * n + j][c]).collect()).collect::<Vec<Vec<f64>>>(), &rows.iter().map(|i| g[i * n + m][c]).collect::<Vec<f64>>());
            let gone: f64 = rows.iter().zip(&x).map(|(i, x)| x * g[i * n + m][c]).sum();
            whole += g[m * n + m][c]; rest += (g[m * n + m][c] - gone).max(0.0);
            for (i, x) in rows.iter().zip(&x) { gains[on[*i]][c] = *x as f32 }
        }
        // In a mix (almost) every track sounds. Two equal tracks explain each other, but not the rest.
        let heard = rows.iter().filter(|i| { let v = gains[on[**i]]; let top = v[0].max(v[1]); (0.03..8.0).contains(&top) && v[0].min(v[1]) > -0.05 }).count();
        let db = (10.0 * (rest / whole.max(1e-12)).max(1e-14).log10()) as f32;
        if heard * 10 < rows.len() * 8 || heard < 2 || db > -10.0 { continue }
        if best.as_ref().is_none_or(|b| db < b.rest) { best = Some(Match { mix: on[m], gains, rest: db }) }
    }
    best
}
/// Solves the equations with the best row first. Unknowns that nothing decides become 0.
fn solve(a: &[Vec<f64>], b: &[f64]) -> Vec<f64> {
    let n = b.len();
    let top = (0..n).map(|i| a[i][i]).fold(1e-12, f64::max);
    let mut m: Vec<Vec<f64>> = a.iter().zip(b).enumerate().map(|(i, (r, b))| { let mut r = r.clone(); r[i] += top * 1e-10; r.push(*b); r }).collect();
    for k in 0..n {
        let p = (k..n).max_by(|x, y| m[*x][k].abs().total_cmp(&m[*y][k].abs())).unwrap();
        m.swap(k, p);
        if m[k][k].abs() < top * 1e-12 { continue }
        for i in k + 1..n { let f = m[i][k] / m[k][k]; for j in k..=n { let v = m[k][j]; m[i][j] -= f * v } }
    }
    let mut x = vec![0.0; n];
    for k in (0..n).rev() { let s: f64 = (k + 1..n).map(|j| m[k][j] * x[j]).sum(); x[k] = if m[k][k].abs() < top * 1e-12 { 0.0 } else { (m[k][n] - s) / m[k][k] } }
    x
}

// ---- MIDI ----
#[derive(Default, Debug)]
pub struct Midi { pub tempo: f64, pub beats: u8, pub note: u8, pub tracks: Vec<Line>, /** LabBand wrote this file (web/midi.ts). */ pub own: bool }
/// One line of notes. Places and lengths are in quarter notes. `sound`: the name of the instrument in the file. `turned`: volume, expression and pan (0..127) at the first note, None = the file does not say it.
#[derive(Default, Debug)]
pub struct Line { pub name: String, pub sound: String, pub channel: u8, pub program: u8, pub turned: [Option<u8>; 3], pub notes: Vec<(f64, f64, u8, u8)> }
/// A length from a file. With 32 bits a wrong one could turn the place in the file back to an earlier one, and then the reading has no end.
fn length(n: usize) -> usize { if cfg!(target_pointer_width = "32") { n.min(1 << 30) } else { n } }
pub fn midi(b: &[u8]) -> Res<Midi> {
    let b = if riff_midi(b) { &b[b.windows(4).position(|w| w == b"MThd").ok_or("not_midi")?..] } else { b };
    let be = |i: usize, n: usize| length(b.get(i..i + n).map_or(0usize, |x| x.iter().fold(0, |s, v| s << 8 | *v as usize)));
    if !b.starts_with(b"MThd") { return Err("not_midi".into()) }
    let split = be(12, 2);
    // Files with film time have frames instead of beats: count one beat as half a second.
    let quarter = if split & 0x8000 != 0 { ((256 - (split >> 8)) * (split & 255)) as f64 / 2.0 } else { split as f64 }.max(1.0);
    let mut out = Midi { beats: 4, note: 4, ..Midi::default() };
    let (mut at, mut signed) = (8 + be(4, 4), false);
    // All turns of a volume, an expression and a pan: track of the file, place, channel, which one, value. And the track of the file of each line.
    let (mut turns, mut from): (Vec<(usize, u64, u8, usize, u8)>, Vec<usize>) = (vec![], vec![]);
    while at + 8 <= b.len() {
        let (size, body) = (be(at + 4, 4), at + 8);
        let end = (body + size).min(b.len());
        if &b[at..at + 4] == b"MTrk" {
            let (mut i, mut tick, mut status, mut name, mut sound) = (body, 0u64, 0u8, String::new(), String::new());
            let words = |data: &[u8]| String::from_utf8_lossy(data).trim_matches(['\0', ' ']).to_string();
            let mut lines: Vec<Line> = (0..16).map(|c| Line { channel: c, ..Line::default() }).collect();
            let mut open: Vec<Vec<(u64, u8)>> = vec![vec![]; 16 * 128];
            let number = |i: &mut usize| { let mut n = 0u64; while *i < end { let v = b[*i]; *i += 1; n = n << 7 | (v & 127) as u64; if v < 128 { break } } n };
            while i < end {
                tick += number(&mut i);
                if i >= end { break }
                if b[i] >= 0x80 { status = b[i]; i += 1 }
                let c = (status & 15) as usize;
                let get = |i: usize| b.get(i).copied().unwrap_or(0) & 127;
                match status & 0xf0 {
                    0x80 | 0x90 => {
                        let (n, v) = (get(i), get(i + 1)); i += 2;
                        let held = &mut open[c * 128 + n as usize];
                        // A second start of the same note ends the first one.
                        if !held.is_empty() && (status & 0xf0 == 0x80 || v == 0 || held[0].0 < tick) { let (from, vel) = held.remove(0); lines[c].notes.push((from as f64 / quarter, (tick - from).max(1) as f64 / quarter, n, vel)) }
                        if status & 0xf0 == 0x90 && v > 0 { held.push((tick, v)) }
                    }
                    0xb0 => { if let Some(k) = [7, 11, 10].iter().position(|n| *n == get(i)) { turns.push((at, tick, c as u8, k, get(i + 1))) } i += 2 }
                    0xa0 | 0xe0 => i += 2,
                    0xc0 => { if lines[c].notes.is_empty() { lines[c].program = get(i) } i += 1 }
                    0xd0 => i += 1,
                    _ if status == 0xff => {
                        let kind = b.get(i).copied().unwrap_or(0); i += 1;
                        let n = length(number(&mut i) as usize);
                        let data = b.get(i..(i + n).min(end)).unwrap_or(&[]);
                        match kind {
                            1 if data == b"LabBand" => out.own = true,
                            3 if name.is_empty() => name = words(data),
                            4 if sound.is_empty() => sound = words(data),
                            0x51 if data.len() == 3 && out.tempo == 0.0 => out.tempo = 6e7 / (((data[0] as u32) << 16 | (data[1] as u32) << 8 | data[2] as u32).max(1) as f64),
                            0x58 if data.len() >= 2 && !signed => { out.beats = data[0].max(1); out.note = 1u8.checked_shl(data[1] as u32).unwrap_or(4); signed = true }
                            0x2f => break,
                            _ => {}
                        }
                        i += n;
                    }
                    _ if status == 0xf0 || status == 0xf7 => { let n = length(number(&mut i) as usize); i += n }
                    _ => i += 1,
                }
            }
            for (k, held) in open.iter().enumerate() { for (from, vel) in held { lines[k / 128].notes.push((*from as f64 / quarter, (tick - from).max(1) as f64 / quarter, (k % 128) as u8, *vel)) } }
            for mut l in lines.into_iter().filter(|l| !l.notes.is_empty()) { l.notes.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.2.cmp(&b.2))); l.name = name.clone(); l.sound = sound.clone(); from.push(at); out.tracks.push(l) }
        }
        at = body + size;
    }
    for (l, from) in out.tracks.iter_mut().zip(from) {
        let first = (l.notes[0].0 * quarter).round() as u64;
        l.turned = std::array::from_fn(|k| {
            let all = || turns.iter().filter(|t| (t.2, t.3) == (l.channel, k));
            // The own track of the line counts first: many lines can have the same channel.
            let (home, _, _, _, v) = *all().filter(|t| t.1 <= first).max_by_key(|t| (t.0 == from, t.1))?;
            // A part that comes in from silence would have no sound at all.
            if v == 0 && k < 2 { all().filter(|t| t.0 == home).map(|t| t.4).max() } else { Some(v) }
        });
    }
    Ok(out)
}

/// The words of a whole file, for a check in the tests.
#[doc(hidden)]
pub fn floats(path: &Path) -> Vec<f32> { Samples::map(path).map_or(vec![], |s| s.0.to_vec()) }
