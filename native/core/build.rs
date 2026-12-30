//! LAME (MP3) and libvorbis (OGG) for the export. Both are small C libraries in `native/vendor`.
//! Android: scripts/android-rust.sh names the C compiler of the NDK.
fn main() {
    let folder = |lib: &str| std::path::Path::new("../vendor").join(lib);
    for lib in ["lame", "vorbis", "ogg"] { println!("cargo:rerun-if-changed={}", folder(lib).display()) }
    println!("cargo:rerun-if-changed=src/encode.c");
    // The finished sound of a track (print.rs) is good only for the effects that made it: any change here gives another number.
    let mut sources: Vec<_> = ["src", "../vendor/dsp/src", "../vendor/math/src"].iter().flat_map(|d| { println!("cargo:rerun-if-changed={d}"); std::fs::read_dir(d).unwrap() }).map(|f| f.unwrap().path()).filter(|p| p.is_file()).collect();
    sources.sort();
    let mut all = std::hash::DefaultHasher::new();
    for f in sources { std::hash::Hash::hash(&std::fs::read(f).unwrap(), &mut all) }
    println!("cargo:rustc-env=CORE_HASH={:x}", std::hash::Hasher::finish(&all));
    let c_files = |lib: &str| {
        let mut files: Vec<_> = std::fs::read_dir(folder(lib)).unwrap().map(|f| f.unwrap().path()).filter(|p| p.extension().is_some_and(|e| e == "c")).collect();
        files.sort();
        files
    };
    // -O2: -O3 makes the app larger and saves no time that a person feels.
    let build = || { let mut c = cc::Build::new(); c.opt_level(2).warnings(false).define("NDEBUG", None).flag_if_supported("-fvisibility=hidden"); c };
    build().define("HAVE_CONFIG_H", None).include(folder("lame")).files(c_files("lame")).compile("lb_lame");
    build().define("HAVE_ALLOCA_H", None).include(folder("vorbis")).include(folder("ogg")).include(folder("lame")).file("src/encode.c").files(c_files("vorbis")).files(c_files("ogg")).compile("lb_vorbis");
}
