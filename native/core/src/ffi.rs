use crate::Engine;
use std::ffi::{c_char, CStr, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::Ordering::*;

fn give(text: String) -> *mut c_char { CString::new(text).map_or(std::ptr::null_mut(), CString::into_raw) }

/// # Safety
/// `dir` is a valid C string.
#[no_mangle]
pub unsafe extern "C" fn sc_create(dir: *const c_char) -> *mut Engine {
    if dir.is_null() { return std::ptr::null_mut() }
    let Ok(dir) = CStr::from_ptr(dir).to_str() else { return std::ptr::null_mut() };
    match catch_unwind(|| Engine::open(dir.as_ref())) {
        Ok(Ok(engine)) => Box::into_raw(Box::new(engine)),
        _ => std::ptr::null_mut(),
    }
}

/// # Safety
/// `engine` came from `sc_create`, and no other call uses it now.
#[no_mangle]
pub unsafe extern "C" fn sc_destroy(engine: *mut Engine) {
    if !engine.is_null() { let _ = catch_unwind(AssertUnwindSafe(|| drop(Box::from_raw(engine)))); }
}

/// # Safety
/// `engine` came from `sc_create`. `json` is a valid C string.
#[no_mangle]
pub unsafe extern "C" fn sc_command(engine: *mut Engine, json: *const c_char) -> *mut c_char {
    if engine.is_null() || json.is_null() { return give(r#"{"ok":false,"error":"no_engine"}"#.into()) }
    let text = CStr::from_ptr(json).to_string_lossy();
    let reply = catch_unwind(AssertUnwindSafe(|| (*engine).command(&text)));
    give(reply.unwrap_or_else(|_| r#"{"ok":false,"error":"internal"}"#.into()))
}

/// # Safety
/// `engine` came from `sc_create`. `track` is a valid C string.
#[no_mangle]
pub unsafe extern "C" fn sc_touch(engine: *mut Engine, track: *const c_char, note: i32, vel: f32) -> bool {
    if engine.is_null() || track.is_null() { return false }
    (*engine).touch(&CStr::from_ptr(track).to_string_lossy(), note, vel)
}

/// # Safety
/// `engine` came from `sc_create`.
#[no_mangle]
pub unsafe extern "C" fn sc_poll(engine: *mut Engine) -> *mut c_char {
    if engine.is_null() { return give("{}".into()) }
    give(catch_unwind(AssertUnwindSafe(|| (*engine).poll())).unwrap_or_else(|_| "{}".into()))
}

/// # Safety
/// `text` came from this library and was not freed before.
#[no_mangle]
pub unsafe extern "C" fn sc_string_free(text: *mut c_char) {
    if !text.is_null() { drop(CString::from_raw(text)) }
}

/// # Safety
/// `input` is null or holds `frames` floats. `output` holds `frames * 2` floats. One caller at a time.
#[no_mangle]
pub unsafe extern "C" fn sc_process(engine: *mut Engine, input: *const f32, output: *mut f32, frames: u32) {
    if output.is_null() || frames == 0 { return }
    let out = std::slice::from_raw_parts_mut(output, frames as usize * 2);
    out.fill(0.0);
    if engine.is_null() { return }
    let input = if input.is_null() { None } else { Some(std::slice::from_raw_parts(input, frames as usize)) };
    let engine = &*engine;
    if engine.shared.panicked.load(Acquire) { return }
    if catch_unwind(AssertUnwindSafe(|| engine.process(input, out))).is_err() {
        engine.shared.panicked.store(true, Release);
        out.fill(0.0);
    }
}

/// # Safety
/// `input` holds `frames` floats. One caller at a time, together with `sc_process`.
#[no_mangle]
pub unsafe extern "C" fn sc_hear(engine: *mut Engine, input: *const f32, frames: u32) {
    if engine.is_null() || input.is_null() || frames == 0 { return }
    let (engine, input) = (&*engine, std::slice::from_raw_parts(input, frames as usize));
    if engine.shared.panicked.load(Acquire) { return }
    if catch_unwind(AssertUnwindSafe(|| engine.hear(input))).is_err() { engine.shared.panicked.store(true, Release) }
}

/// # Safety
/// `engine` came from `sc_create`.
#[no_mangle]
pub unsafe extern "C" fn sc_add_xruns(engine: *mut Engine, count: u32) {
    if !engine.is_null() { let engine = &*engine; engine.shared.xruns.fetch_add(count, Relaxed); }
}

/// # Safety
/// `engine` came from `sc_create`. `right` has `frames` numbers.
#[no_mangle]
pub unsafe extern "C" fn sc_input_right(engine: *mut Engine, right: *const f32, frames: u32) {
    if !engine.is_null() && !right.is_null() { (*engine).right(std::slice::from_raw_parts(right, frames as usize)) }
}

/// # Safety
/// `engine` came from `sc_create`.
#[no_mangle]
pub unsafe extern "C" fn sc_skip_input(engine: *mut Engine, frames: u32) {
    if !engine.is_null() { let engine = &*engine; engine.shared.padded.fetch_add(frames, Relaxed); }
}

/// # Safety
/// `engine` came from `sc_create`.
#[no_mangle]
pub unsafe extern "C" fn sc_input_time(engine: *mut Engine, nanos: i64) {
    if !engine.is_null() { let engine = &*engine; engine.shared.clock.store(nanos, Relaxed); }
}
