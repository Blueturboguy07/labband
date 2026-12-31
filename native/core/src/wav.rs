//! Small WAV reader and writers. Only the formats this app writes.
use std::fs::File;
use std::io::{self, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

pub const HEADER: u64 = 44;

pub(crate) fn header(tag: u16, channels: u16, bits: u16, data_bytes: u32) -> [u8; HEADER as usize] {
    let rate = crate::SR as u32;
    let align = channels * bits / 8;
    let mut h = [0u8; HEADER as usize];
    h[0..4].copy_from_slice(b"RIFF");
    h[4..8].copy_from_slice(&(36 + data_bytes).to_le_bytes());
    h[8..16].copy_from_slice(b"WAVEfmt ");
    h[16..20].copy_from_slice(&16u32.to_le_bytes());
    h[20..22].copy_from_slice(&tag.to_le_bytes());
    h[22..24].copy_from_slice(&channels.to_le_bytes());
    h[24..28].copy_from_slice(&rate.to_le_bytes());
    h[28..32].copy_from_slice(&(rate * align as u32).to_le_bytes());
    h[32..34].copy_from_slice(&align.to_le_bytes());
    h[34..36].copy_from_slice(&bits.to_le_bytes());
    h[36..40].copy_from_slice(b"data");
    h[40..44].copy_from_slice(&data_bytes.to_le_bytes());
    h
}

/// Float WAV that stays readable after a crash: samples go straight to the file,
/// and `commit` writes the sizes into the header.
pub struct FloatWriter { file: File, channels: u16, samples: u64, bytes: Vec<u8> }

impl FloatWriter {
    pub fn create(path: &Path, channels: u16) -> io::Result<Self> {
        let mut file = File::create(path)?;
        file.write_all(&header(3, channels, 32, 0))?;
        Ok(Self { file, channels, samples: 0, bytes: Vec::new() })
    }
    pub fn write(&mut self, samples: &[f32]) -> io::Result<()> {
        self.bytes.clear();
        for s in samples { self.bytes.extend_from_slice(&s.to_le_bytes()); }
        self.file.write_all(&self.bytes)?;
        self.samples += samples.len() as u64;
        Ok(())
    }
    pub fn commit(&mut self) -> io::Result<()> {
        self.file.seek(SeekFrom::Start(0))?;
        self.file.write_all(&header(3, self.channels, 32, (self.samples * 4) as u32))?;
        self.file.seek(SeekFrom::End(0))?;
        Ok(())
    }
}

/// 16-bit PCM in half the room of floats, for the stems of a song.
pub struct Pcm16Writer { file: BufWriter<File>, channels: u16, bytes: u64 }
impl Pcm16Writer {
    pub fn create(path: &Path, channels: u16) -> io::Result<Self> {
        let mut file = BufWriter::new(File::create(path)?);
        file.write_all(&header(1, channels, 16, 0))?;
        Ok(Self { file, channels, bytes: 0 })
    }
    pub fn write(&mut self, samples: &[f32]) -> io::Result<()> {
        for s in samples { self.file.write_all(&((s.clamp(-1.0, 1.0) * 32_767.0).round() as i16).to_le_bytes())? }
        self.bytes += samples.len() as u64 * 2;
        Ok(())
    }
    pub fn commit(&mut self) -> io::Result<()> {
        self.file.flush()?;
        let file = self.file.get_mut();
        file.seek(SeekFrom::Start(0))?;
        file.write_all(&header(1, self.channels, 16, self.bytes as u32))?;
        file.seek(SeekFrom::End(0))?;
        Ok(())
    }
}

/// Reads the raw floats (or 16-bit numbers) after the 44-byte header, and the number of channels. Ignores the header sizes, so an interrupted take loads too.
pub fn read_float(path: &Path) -> io::Result<(Vec<f32>, u16)> {
    let mut file = File::open(path)?;
    let mut head = [0u8; HEADER as usize];
    file.read_exact(&mut head)?;
    let channels = u16::from_le_bytes([head[22], head[23]]);
    if u16::from_le_bytes([head[34], head[35]]) == 16 {
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        return Ok((bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32_767.0).collect(), channels));
    }
    Ok((read_raw(&mut file)?, channels))
}

pub fn read_raw(file: &mut File) -> io::Result<Vec<f32>> {
    let left = file.metadata()?.len().saturating_sub(file.stream_position()?);
    // With 32 bits a long sound can find no room. That is an error of this sound and not the end of the app.
    let mut out = if cfg!(target_pointer_width = "32") {
        let mut v = Vec::new();
        v.try_reserve_exact(usize::try_from(left / 4).unwrap_or(usize::MAX)).map_err(|_| io::ErrorKind::OutOfMemory)?;
        v
    } else { Vec::with_capacity((left / 4) as usize) };
    let mut buf = vec![0u8; 1 << 16];
    let mut held = 0;
    loop {
        let n = file.read(&mut buf[held..])?;
        if n == 0 { break; }
        let have = held + n;
        let whole = have - have % 4;
        for b in buf[..whole].chunks_exact(4) {
            let v = f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
            out.push(if v.is_finite() { v } else { 0.0 });
        }
        buf.copy_within(whole..have, 0);
        held = have - whole;
    }
    Ok(out)
}

/// The number with 24 bits, the same in a WAV and in a FLAC file.
pub fn pcm24(sample: f32) -> i32 { (sample.clamp(-1.0, 1.0) as f64 * 8_388_607.0).round() as i32 }

/// 24-bit PCM for export.
pub struct Pcm24Writer { file: BufWriter<File>, channels: u16, bytes: u64 }

impl Pcm24Writer {
    pub fn create(path: &Path, channels: u16) -> io::Result<Self> {
        let mut file = BufWriter::new(File::create(path)?);
        file.write_all(&header(1, channels, 24, 0))?;
        Ok(Self { file, channels, bytes: 0 })
    }
    pub fn push(&mut self, sample: f32) -> io::Result<()> {
        self.file.write_all(&pcm24(sample).to_le_bytes()[..3])?;
        self.bytes += 3;
        Ok(())
    }
    pub fn finish(mut self) -> io::Result<()> {
        self.file.flush()?;
        let file = self.file.get_mut();
        file.seek(SeekFrom::Start(0))?;
        file.write_all(&header(1, self.channels, 24, self.bytes as u32))?;
        file.sync_all()
    }
}
