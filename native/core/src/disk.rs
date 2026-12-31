//! Sound that stays on the disk. The phone brings in the parts that play, so a song with many long tracks needs almost no memory.
use std::fs::{self, File};
use std::io;
use std::ops::Deref;
use std::os::fd::AsRawFd;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

use crate::clip::Moved;
use crate::wav::{FloatWriter, HEADER};

mod sys {
    use std::ffi::c_void;
    extern "C" {
        pub fn mmap(at: *mut c_void, len: usize, prot: i32, flags: i32, fd: i32, offset: isize) -> *mut c_void;
        pub fn munmap(at: *mut c_void, len: usize) -> i32;
        pub fn statvfs(path: *const std::ffi::c_char, out: *mut Space) -> i32;
    }
    /// The first fields of the answer of the phone, with room for the rest of it.
    #[repr(C)]
    #[cfg(target_vendor = "apple")]
    pub struct Space { pub size: usize, pub part: usize, pub all: u32, pub free: u32, pub ours: u32, pub rest: [u64; 32] }
    #[repr(C)]
    #[cfg(not(target_vendor = "apple"))]
    pub struct Space { pub size: usize, pub part: usize, pub all: usize, pub free: usize, pub ours: usize, pub rest: [u64; 32] }
    pub const READ: i32 = 1;
    pub const PRIVATE: i32 = 2;
}
/// Free bytes for the app on the disk with this folder. None = the phone does not say it.
pub fn free(dir: &Path) -> Option<u64> {
    let dir = std::ffi::CString::new(dir.as_os_str().as_encoded_bytes()).ok()?;
    let mut s = std::mem::MaybeUninit::<sys::Space>::zeroed();
    // SAFETY: `Space` begins with the fields of the system, is longer than its struct, and zeros are good numbers in it.
    let s = unsafe { if sys::statvfs(dir.as_ptr(), s.as_mut_ptr()) != 0 { return None } s.assume_init() };
    Some(s.ours as u64 * s.part as u64)
}
enum Owner { Memory(Vec<f32>), File { at: *mut std::ffi::c_void, bytes: usize, /** Only this sound keeps the file. */ own: bool }, /** The slice is empty: `Clip::at` makes the numbers. */ Moved(Box<Moved>) }
/// A file of 16-bit numbers, read only. `sampler.rs` writes it.
pub struct Shorts { at: *const i16, len: usize }
// SAFETY: nobody writes to a finished file, and the view stays until the end.
unsafe impl Send for Shorts {}
unsafe impl Sync for Shorts {}
impl Shorts {
    /// None = the phone says no.
    pub fn map(file: &File) -> Option<Self> {
        let bytes = usize::try_from(file.metadata().ok()?.len()).ok()?;
        if bytes < 2 { return None }
        // SAFETY: as in `Samples::map`. The view begins at a page, so the numbers have a good address.
        let at = unsafe { sys::mmap(std::ptr::null_mut(), bytes, sys::READ, sys::PRIVATE, file.as_raw_fd(), 0) };
        (at as isize != -1 && !at.is_null()).then(|| Self { at: at.cast(), len: bytes / 2 })
    }
}
impl Deref for Shorts {
    type Target = [i16];
    #[inline]
    // SAFETY: `at` and `len` are the view of `map`.
    fn deref(&self) -> &[i16] { unsafe { std::slice::from_raw_parts(self.at, self.len) } }
}
impl Drop for Shorts { fn drop(&mut self) { unsafe { sys::munmap(self.at as *mut _, self.len * 2); } } }
/// Reads like a slice of numbers. The numbers are in memory or in a file of floats.
pub struct Samples { at: *const f32, len: usize, owner: Owner }
// SAFETY: nobody writes to the numbers after they are made, and the owner keeps them until the end.
unsafe impl Send for Samples {}
unsafe impl Sync for Samples {}

impl From<Vec<f32>> for Samples { fn from(v: Vec<f32>) -> Self { Self { at: v.as_ptr(), len: v.len(), owner: Owner::Memory(v) } } }
impl Deref for Samples {
    type Target = [f32];
    #[inline]
    // SAFETY: `at` and `len` come from the owner that lives in the same struct.
    fn deref(&self) -> &[f32] { unsafe { std::slice::from_raw_parts(self.at, self.len) } }
}
impl Drop for Samples { fn drop(&mut self) { if let Owner::File { at, bytes, .. } = self.owner { unsafe { sys::munmap(at, bytes); } } } }
impl Samples {
    /// A WAV file of floats with our own 44-byte header. None = another kind of file, or the phone says no.
    pub fn map(path: &Path) -> Option<(Self, u16)> {
        use std::io::Read;
        let mut file = File::open(path).ok()?;
        let mut head = [0u8; HEADER as usize];
        file.read_exact(&mut head).ok()?;
        let n = |i: usize| u16::from_le_bytes([head[i], head[i + 1]]);
        if n(20) != 3 || n(34) != 32 || !(1..=2).contains(&n(22)) { return None }
        let bytes = usize::try_from(file.metadata().ok()?.len()).ok()?;
        let len = (bytes - HEADER as usize) / 4;
        if len == 0 { return None }
        // SAFETY: a new read-only view of a whole file. The app never makes a finished sound file shorter; it only deletes it, and then the view stays good.
        let at = unsafe { sys::mmap(std::ptr::null_mut(), bytes, sys::READ, sys::PRIVATE, file.as_raw_fd(), 0) };
        if at as isize == -1 || at.is_null() { return None }
        // SAFETY: the header has 44 bytes, so the floats begin at a multiple of 4 inside of the view.
        let first = unsafe { at.cast::<u8>().add(HEADER as usize) }.cast::<f32>();
        Some((Self { at: first, len, owner: Owner::File { at, bytes, own: false } }, n(22)))
    }
    pub fn moved(m: Moved) -> Self { Self { at: std::ptr::NonNull::dangling().as_ptr(), len: 0, owner: Owner::Moved(Box::new(m)) } }
    #[inline]
    pub fn as_moved(&self) -> Option<&Moved> { if let Owner::Moved(m) = &self.owner { Some(m) } else { None } }
    /// A sound that `make` writes part by part into a file. The file has no name any more when this comes back, so it goes with the sound, also when the app ends by a fault.
    /// None = the disk says no.
    pub fn nameless(dir: &Path, stereo: bool, make: impl FnOnce(&mut dyn FnMut(&[f32]) -> io::Result<()>) -> io::Result<()>) -> Option<Self> {
        static COUNT: AtomicU64 = AtomicU64::new(0);
        // `print::list` takes a file with such a name away at the next start.
        let path = dir.join(format!("new-{}.half", COUNT.fetch_add(1, Relaxed)));
        let made = FloatWriter::create(&path, if stereo { 2 } else { 1 }).and_then(|mut w| { make(&mut |p| w.write(p))?; w.commit() });
        let mut sound = made.ok().and_then(|_| Self::map(&path)).map(|s| s.0);
        let _ = fs::remove_file(&path);
        if let Some(Self { owner: Owner::File { own, .. }, .. }) = &mut sound { *own = true }
        sound
    }
    /// The numbers to change them. A sound from the disk becomes a copy in memory first.
    pub fn edit(&mut self) -> &mut [f32] {
        if !matches!(self.owner, Owner::Memory(_)) { *self = self.to_vec().into() }
        let Owner::Memory(v) = &mut self.owner else { unreachable!() };
        self.at = v.as_mut_ptr();
        v
    }
    pub fn on_disk(&self) -> bool { match &self.owner { Owner::Memory(_) => false, Owner::File { .. } => true, Owner::Moved(m) => m.on_disk() } }
    /// Bytes of memory that this sound holds, or of the disk when only this sound keeps the file. With 32 bits the app has only 3 GB of addresses, and a sound on the disk takes them too.
    pub fn room(&self) -> usize { match &self.owner { Owner::Moved(m) => m.room(), Owner::File { own: false, .. } if cfg!(target_pointer_width = "64") => 1 << 12, _ => self.len * 4 } }
    /// Brings a part from the disk, so the audio thread does not wait for it.
    pub fn touch(&self, from: usize, to: usize) {
        if !self.on_disk() { return }
        if let Some(m) = self.as_moved() { return m.touch(from, to) }
        let mut x = 0.0f32;
        for i in (from.min(self.len)..to.min(self.len)).step_by(1024) { x += self[i] }
        std::hint::black_box(x);
    }
}
