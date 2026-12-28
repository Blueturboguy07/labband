//! The files that the export makes: WAV, FLAC, MP3 (LAME) and OGG (libvorbis). The sound goes in block by block, so a long song needs little memory.
use crate::{flac, wav::Pcm24Writer, SR};
use std::ffi::{c_int, c_void, CString};
use std::fs::{self, File};
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

pub struct Tags<'a> { pub title: &'a str, pub artist: &'a str }

enum Kind { Wav(Pcm24Writer), Flac(flac::Writer), Mp3(Mp3), Ogg(Ogg) }
/// The file gets its name only when it is complete. So a new export never changes a file that another app reads now.
pub struct Out { kind: Option<Kind>, part: PathBuf, path: PathBuf }

impl Out {
    pub fn create(folder: &Path, name: &str, format: &str, tags: &Tags) -> io::Result<Self> {
        let (path, part) = (folder.join(format!("{name}.{format}")), folder.join(format!(".part.{format}")));
        let mut out = Self { kind: None, part, path };
        out.kind = Some(match format {
            "wav" => Kind::Wav(Pcm24Writer::create(&out.part, 2)?),
            "flac" => Kind::Flac(flac::Writer::create(&out.part, tags)?),
            "mp3" => Kind::Mp3(Mp3::create(&out.part, tags)?),
            "ogg" => Kind::Ogg(Ogg::create(&out.part, tags)?),
            _ => return Err(io::Error::new(io::ErrorKind::InvalidInput, "bad_format")),
        });
        Ok(out)
    }
    pub fn write(&mut self, l: &[f32], r: &[f32]) -> io::Result<()> {
        match self.kind.as_mut().expect("open") {
            Kind::Wav(w) => { for (l, r) in l.iter().zip(r) { w.push(*l)?; w.push(*r)? } Ok(()) }
            Kind::Flac(w) => w.write(l, r),
            Kind::Mp3(w) => w.write(l, r),
            Kind::Ogg(w) => w.write(l, r),
        }
    }
    pub fn finish(mut self) -> io::Result<PathBuf> {
        match self.kind.take().expect("open") { Kind::Wav(w) => w.finish()?, Kind::Flac(w) => w.finish()?, Kind::Mp3(w) => w.finish()?, Kind::Ogg(w) => w.finish()? }
        fs::rename(&self.part, &self.path)?;
        Ok(self.path.clone())
    }
}
/// An export that ended early leaves nothing behind. A complete file has its own name now, so nothing is there.
impl Drop for Out { fn drop(&mut self) { let _ = fs::remove_file(&self.part); } }

fn failed(what: &'static str) -> io::Error { io::Error::new(io::ErrorKind::Other, what) }
/// Like the numbers in a WAV file: no louder than full scale.
fn clamp<const N: usize>(x: &[f32]) -> [f32; N] { let mut y = [0.0; N]; for (y, x) in y.iter_mut().zip(x) { *y = x.clamp(-1.0, 1.0) } y }
const BLOCK: usize = 1152;

type Put = extern "C" fn(*mut c_void, *const u8, usize) -> c_int;
extern "C" fn put(file: *mut c_void, bytes: *const u8, n: usize) -> c_int {
    // SAFETY: `file` is the writer of the call below, and `bytes` holds `n` bytes.
    let (file, bytes) = unsafe { (&mut *(file as *mut BufWriter<File>), std::slice::from_raw_parts(bytes, n)) };
    file.write_all(bytes).is_err() as c_int
}
extern "C" {
    fn lb_ogg_open(rate: c_int, quality: f32, serial: c_int, title: *const std::ffi::c_char, artist: *const std::ffi::c_char, put: Put, file: *mut c_void) -> *mut c_void;
    fn lb_ogg_write(o: *mut c_void, l: *const f32, r: *const f32, n: c_int, put: Put, file: *mut c_void) -> c_int;
    fn lb_ogg_close(o: *mut c_void);
    fn lb_mp3_open(rate: c_int, kbps: c_int) -> *mut c_void;
    fn lame_encode_buffer_ieee_float(g: *mut c_void, l: *const f32, r: *const f32, n: c_int, out: *mut u8, size: c_int) -> c_int;
    fn lame_encode_flush(g: *mut c_void, out: *mut u8, size: c_int) -> c_int;
    fn lame_get_lametag_frame(g: *mut c_void, out: *mut u8, size: usize) -> usize;
    fn lame_close(g: *mut c_void) -> c_int;
}

struct Ogg { state: *mut c_void, file: BufWriter<File> }
impl Ogg {
    fn create(path: &Path, tags: &Tags) -> io::Result<Self> {
        let mut file = BufWriter::new(File::create(path)?);
        let text = |s: &str| CString::new(s.replace('\0', "")).unwrap_or_default();
        let (title, artist) = (text(tags.title), text(tags.artist));
        // Quality 8 is about 256 kbit/s.
        let state = unsafe { lb_ogg_open(SR as c_int, 0.8, 0x4c42, title.as_ptr(), artist.as_ptr(), put, &mut file as *mut _ as *mut c_void) };
        if state.is_null() { Err(failed("ogg")) } else { Ok(Self { state, file }) }
    }
    fn send(&mut self, l: &[f32], r: &[f32]) -> io::Result<()> {
        if unsafe { lb_ogg_write(self.state, l.as_ptr(), r.as_ptr(), l.len() as c_int, put, &mut self.file as *mut _ as *mut c_void) } == 0 { Ok(()) } else { Err(failed("ogg")) }
    }
    fn write(&mut self, l: &[f32], r: &[f32]) -> io::Result<()> {
        for (l, r) in l.chunks(BLOCK).zip(r.chunks(BLOCK)) { let (a, b): ([f32; BLOCK], [f32; BLOCK]) = (clamp(l), clamp(r)); self.send(&a[..l.len()], &b[..r.len()])? }
        Ok(())
    }
    fn finish(mut self) -> io::Result<()> { self.send(&[], &[])?; self.file.flush()?; self.file.get_mut().sync_all() }
}
impl Drop for Ogg { fn drop(&mut self) { unsafe { lb_ogg_close(self.state) } } }

struct Mp3 { state: *mut c_void, file: BufWriter<File>, head: u64 }
impl Mp3 {
    fn create(path: &Path, tags: &Tags) -> io::Result<Self> {
        let mut file = BufWriter::new(File::create(path)?);
        let head = id3(tags);
        file.write_all(&head)?;
        let state = unsafe { lb_mp3_open(SR as c_int, 320) };
        if state.is_null() { Err(failed("mp3")) } else { Ok(Self { state, file, head: head.len() as u64 }) }
    }
    fn keep(&mut self, bytes: &[u8], n: c_int) -> io::Result<()> { if n < 0 { Err(failed("mp3")) } else { self.file.write_all(&bytes[..n as usize]) } }
    fn write(&mut self, l: &[f32], r: &[f32]) -> io::Result<()> {
        let mut out = [0u8; BLOCK * 5 / 4 + 7200];
        for (l, r) in l.chunks(BLOCK).zip(r.chunks(BLOCK)) {
            let (a, b): ([f32; BLOCK], [f32; BLOCK]) = (clamp(l), clamp(r));
            let n = unsafe { lame_encode_buffer_ieee_float(self.state, a.as_ptr(), b.as_ptr(), l.len() as c_int, out.as_mut_ptr(), out.len() as c_int) };
            self.keep(&out, n)?;
        }
        Ok(())
    }
    /// The first frame holds the exact length and the gap at the start. A player cuts both off.
    fn finish(mut self) -> io::Result<()> {
        let mut out = [0u8; 7200];
        let n = unsafe { lame_encode_flush(self.state, out.as_mut_ptr(), out.len() as c_int) };
        self.keep(&out, n)?;
        let n = unsafe { lame_get_lametag_frame(self.state, out.as_mut_ptr(), out.len()) };
        if n > out.len() { return Err(failed("mp3")) }
        self.file.seek(SeekFrom::Start(self.head))?;
        self.file.write_all(&out[..n])?;
        self.file.flush()?;
        self.file.get_mut().sync_all()
    }
}
impl Drop for Mp3 { fn drop(&mut self) { unsafe { lame_close(self.state); } } }

/// ID3v2.3 with UTF-16: every player reads it.
fn id3(tags: &Tags) -> Vec<u8> {
    let mut frames = vec![];
    for (id, text) in [(b"TIT2", tags.title), (b"TPE1", tags.artist)] {
        if text.is_empty() { continue }
        let body: Vec<u8> = [1, 0xff, 0xfe].into_iter().chain(text.encode_utf16().flat_map(u16::to_le_bytes)).collect();
        frames.extend_from_slice(id); frames.extend_from_slice(&(body.len() as u32).to_be_bytes()); frames.extend_from_slice(&[0, 0]); frames.extend_from_slice(&body);
    }
    if frames.is_empty() { return frames }
    let n = frames.len();
    [&[b'I', b'D', b'3', 3, 0, 0, (n >> 21 & 127) as u8, (n >> 14 & 127) as u8, (n >> 7 & 127) as u8, (n & 127) as u8][..], &frames].concat()
}
