# Notices

- `native/vendor/dsp` and `native/vendor/math` come from openDAW, https://github.com/andremichelle/openDAW, AGPL-3.0-or-later, copied 2026-12-23 without changes.
- This app links that code, so the whole app is AGPL-3.0-or-later. See `LICENSE`.
- Rust crates: `rtrb`, `serde_json` (MIT OR Apache-2.0), `libm` (MIT), `miniz_oxide` (MIT OR Zlib OR Apache-2.0).
- `native/vendor/lame` is LAME 3.100, https://lame.sourceforge.io, LGPL-2.0-or-later (compatible with AGPL-3.0-or-later). It writes the MP3 files. Its own files are not changed; `config.h` is ours.
- `native/vendor/vorbis` is libvorbis 1.3.7 and `native/vendor/ogg` is libogg 1.3.6, https://xiph.org, BSD-3-Clause, Copyright (c) 2002-2020 Xiph.org Foundation. They write the OGG files. One change: `vorbisenc.c` keeps only the tables for stereo at 40 to 50 kHz. `config_types.h` is ours.
- Rust crate for the build only: `cc` (MIT OR Apache-2.0).
- BandLab is a trademark of its owner. LabBand is not made by BandLab and has no connection to it.
- Android: Oboe 1.11.2, https://github.com/google/oboe, Apache-2.0.
- App shell: Capacitor (MIT), React (MIT).
