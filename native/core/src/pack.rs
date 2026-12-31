//! "Export Project": one ZIP file with a song and all its sounds, and the way back on another phone.
//! `labband.json` is first: `format`, the song as the app writes it, `sounds` (names) and `room` (bytes of the sounds on a phone). Each sound is a WAV file in `sounds/`.
use crate::bring::{is_zip, zip_list, zip_take, Crc, Entry, Pcm};
use crate::disk::{self, Samples};
use crate::wav::{header, read_float, FloatWriter};
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }
/// A newer LabBand can write a file that this one does not understand. Then it counts one more here.
pub const FORMAT: u64 = 1;
const SONG: &str = "labband.json";
/// The numbers in a plain ZIP end at 4 GB.
const LARGEST: u64 = 0xffff_0000;
/// So much stays free on the phone.
const SPARE: u64 = 50_000_000;
/// The name of a sound of the user, as `fresh` in control.rs makes it.
fn named(n: &str) -> bool { n.len() < 80 && (n.starts_with("file-") || n.starts_with("take-")) && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }

/// The smallest WAV that has exactly these numbers: 16 or 24 bits when all of them are steps of it, else floats. Many recordings and files are.
fn bits(x: &[f32]) -> u16 {
    let steps = |k: f32| x.iter().all(|v| { let y = v * k; y.fract() == 0.0 && y >= -k && y < k });
    if steps(32_768.0) { 16 } else if steps(8_388_608.0) { 24 } else { 32 }
}

struct Zip { file: BufWriter<File>, at: u64, table: Vec<u8>, count: u16 }
impl Zip {
    /// One file of the archive. Its size and its check come after its content. 1980-01-01 is its date.
    fn put(&mut self, name: &str, fill: &mut dyn FnMut(&mut dyn FnMut(&[u8]) -> Res<()>) -> Res<()>) -> Res<()> {
        let start = self.at;
        let mut head = [0u8; 30];
        head[..4].copy_from_slice(b"PK\x03\x04");
        for (i, v) in [(4, 20u16), (6, 0x800), (12, 33), (26, name.len() as u16)] { head[i..i + 2].copy_from_slice(&v.to_le_bytes()) }
        self.file.write_all(&head).map_err(err)?;
        self.file.write_all(name.as_bytes()).map_err(err)?;
        let (mut crc, mut n) = (Crc::new(), 0u64);
        let file = &mut self.file;
        fill(&mut |b| { crc.add(b); n += b.len() as u64; file.write_all(b).map_err(err) })?;
        self.at += 30 + name.len() as u64 + n;
        if self.at > LARGEST { return Err("project_large".into()) }
        let mut sums = vec![];
        for v in [crc.end(), n as u32, n as u32] { sums.extend(v.to_le_bytes()) }
        self.file.seek(SeekFrom::Start(start + 14)).map_err(err)?;
        self.file.write_all(&sums).map_err(err)?;
        self.file.seek(SeekFrom::Start(self.at)).map_err(err)?;
        self.table.extend(b"PK\x01\x02\x14\0");
        self.table.extend(&head[4..14]);
        self.table.extend(&sums);
        self.table.extend(&head[26..28]);
        self.table.extend([0u8; 12]);
        self.table.extend((start as u32).to_le_bytes());
        self.table.extend(name.as_bytes());
        self.count += 1;
        Ok(())
    }
    fn end(mut self) -> Res<()> {
        self.file.write_all(&self.table).map_err(err)?;
        self.file.write_all(b"PK\x05\x06\0\0\0\0").map_err(err)?;
        for _ in 0..2 { self.file.write_all(&self.count.to_le_bytes()).map_err(err)? }
        for v in [self.table.len() as u32, self.at as u32] { self.file.write_all(&v.to_le_bytes()).map_err(err)? }
        self.file.write_all(&[0, 0]).map_err(err)?;
        self.file.into_inner().map_err(err)?.sync_all().map_err(err)
    }
}

/// Writes the text `project` and its sounds into `folder/name.labband`. A sound that the phone has lost stays out: its part is silent here too.
pub fn pack(clips: &Path, folder: &Path, name: &str, project: &str, names: &[&str], tell: &mut dyn FnMut(f32)) -> Res<PathBuf> {
    let place = |n: &str| clips.join(format!("{n}.wav"));
    let mut sounds: Vec<(&str, u64)> = names.iter().filter(|n| named(n)).filter_map(|n| Some((*n, fs::metadata(place(n)).ok()?.len()))).collect();
    sounds.sort(); sounds.dedup();
    let room: u64 = sounds.iter().map(|s| s.1).sum();
    if sounds.len() > 60_000 { return Err("project_large".into()) }
    fs::create_dir_all(folder).map_err(err)?;
    // The files of old exports. The other app has its own copy by now.
    for f in fs::read_dir(folder).map_err(err)?.flatten() { if f.path().extension().is_some_and(|e| e == "labband") && f.metadata().ok().and_then(|m| m.modified().ok()?.elapsed().ok()).is_some_and(|e| e.as_secs() > 3_600) { let _ = fs::remove_file(f.path()); } }
    if disk::free(folder).is_some_and(|free| free < room + SPARE) { return Err("disk_full".into()) }
    // The song stays the text that the app wrote: a number that is read and written again can change in its last place.
    let text = format!("{{\"format\":{FORMAT},\"room\":{room},\"sounds\":{},\"project\":{project}}}", json!(sounds.iter().map(|s| s.0).collect::<Vec<_>>()));
    let (part, path) = (folder.join(".part.labband"), folder.join(format!("{name}.labband")));
    let mut write = || -> Res<()> {
        let mut zip = Zip { file: BufWriter::with_capacity(1 << 17, File::create(&part).map_err(err)?), at: 0, table: vec![], count: 0 };
        zip.put(SONG, &mut |out| out(text.as_bytes()))?;
        let mut done = 0;
        for (n, size) in &sounds {
            let (x, channels) = match Samples::map(&place(n)) { Some(x) => x, None => { let (x, c) = read_float(&place(n)).map_err(err)?; (x.into(), c) } };
            let bits = bits(&x);
            zip.put(&format!("sounds/{n}.wav"), &mut |out| {
                out(&header(if bits == 32 { 3 } else { 1 }, channels.max(1), bits, (x.len() * bits as usize / 8) as u32))?;
                let mut b = Vec::with_capacity(1 << 18);
                for (k, part) in x.chunks(1 << 16).enumerate() {
                    b.clear();
                    match bits {
                        16 => for v in part { b.extend(((v * 32_768.0) as i16).to_le_bytes()) },
                        24 => for v in part { b.extend(&((v * 8_388_608.0) as i32).to_le_bytes()[..3]) },
                        _ => for v in part { b.extend(v.to_le_bytes()) },
                    }
                    out(&b)?;
                    tell((done + ((k as u64) << 18)) as f32 / room.max(1) as f32);
                }
                Ok(())
            })?;
            done += size;
        }
        zip.end()?;
        fs::rename(&part, &path).map_err(err)
    };
    write().inspect_err(|_| { let _ = fs::remove_file(&part); })?;
    Ok(path)
}

/// Reads such a file. Gives its text and the new names of its sounds: a sound never takes the place of another one. After a fault nothing stays.
/// Only the names of `sounds` count, and each file gets a name of ours: no name in the archive becomes a path on the phone.
pub fn open(path: &Path, clips: &Path, fresh: &mut dyn FnMut() -> String, tell: &mut dyn FnMut(f32)) -> Res<(String, Vec<(String, String)>)> {
    // The person reads one sentence for all that is broken in the file. A full phone has its own one.
    let bad = |e: String| if e.contains("os error 28") || e == "disk_full" || e == "project_newer" { e } else { "project_damaged".to_string() };
    let none = || "project_damaged".to_string();
    if !is_zip(path) { return Err(none()) }
    let list = zip_list(path).map_err(bad)?;
    let find = |name: &str| list.iter().find(|e| e.name == name);
    let half = path.with_extension("half");
    let take = |e: &Entry| zip_take(path, e, &half).map_err(bad);
    let mut made: Vec<(String, String)> = vec![];
    let mut read = || -> Res<String> {
        let e = find(SONG).filter(|e| e.size < 64 << 20).ok_or_else(none)?;
        take(e)?;
        let text = fs::read_to_string(&half).map_err(|_| none())?;
        let song: Value = serde_json::from_str(&text).map_err(|_| none())?;
        if song["format"].as_u64().ok_or_else(none)? > FORMAT { return Err("project_newer".into()) }
        let mut names: Vec<&str> = song["sounds"].as_array().ok_or_else(none)?.iter().filter_map(Value::as_str).collect();
        names.sort(); names.dedup();
        let sounds = names.iter().map(|n| find(&format!("sounds/{n}.wav")).filter(|_| named(n))).collect::<Option<Vec<&Entry>>>().ok_or_else(none)?;
        let (all, top) = (sounds.iter().fold(0u64, |s, e| s.saturating_add(e.size)), sounds.iter().map(|e| e.size).max().unwrap_or(0));
        if all > LARGEST { return Err(none()) }
        // 16 bits become 32 on the phone: at most double. `room` tells it better, when it can be true.
        let need = song["room"].as_u64().filter(|r| (all..=all * 2).contains(r)).unwrap_or(all * 2) + top + SPARE;
        if disk::free(clips).is_some_and(|free| free < need) { return Err("disk_full".into()) }
        let mut done = 0;
        for (n, e) in names.iter().zip(&sounds) {
            take(e)?;
            let mut pcm = Pcm::wav(&half).map_err(bad)?.filter(|p| p.rate == crate::SR as u32 && p.channels <= 2).ok_or_else(none)?;
            let new = fresh();
            let to = clips.join(format!("{new}.wav"));
            made.push((n.to_string(), new));
            let mut w = FloatWriter::create(&to, pcm.channels as u16).map_err(err)?;
            let (mut l, mut r, mut both) = (vec![], vec![], vec![]);
            pcm.seek(0)?;
            loop {
                l.clear(); r.clear();
                let got = pcm.read(1 << 16, &mut l, &mut r).map_err(bad)?;
                if got == 0 { break }
                if pcm.channels == 2 { both.clear(); both.extend(l.iter().zip(&r).flat_map(|(a, b)| [*a, *b])); w.write(&both) } else { w.write(&l) }.map_err(err)?;
            }
            w.commit().map_err(err)?;
            done += e.size;
            tell(done as f32 / all as f32);
        }
        Ok(text)
    };
    let text = read();
    let _ = fs::remove_file(&half);
    match text { Ok(text) => Ok((text, made)), Err(e) => { for (_, new) in made { let _ = fs::remove_file(clips.join(format!("{new}.wav"))); } Err(e) } }
}
