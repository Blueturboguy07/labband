# Notices

- `native/vendor/dsp` and `native/vendor/math` come from openDAW, https://github.com/andremichelle/openDAW, AGPL-3.0-or-later, copied 2026-12-23 without changes.
- This app links that code, so the whole app is AGPL-3.0-or-later. See `LICENSE`.
- Rust crates: `rtrb`, `serde_json` (MIT OR Apache-2.0), `libm` (MIT), `miniz_oxide` (MIT OR Zlib OR Apache-2.0).
- `native/vendor/lame` is LAME 3.100, https://lame.sourceforge.io, LGPL-2.0-or-later (compatible with AGPL-3.0-or-later). It writes the MP3 files. Its own files are not changed; `config.h` is ours.
- `native/vendor/vorbis` is libvorbis 1.3.7 and `native/vendor/ogg` is libogg 1.3.6, https://xiph.org, BSD-3-Clause, Copyright (c) 2002-2020 Xiph.org Foundation. They write the OGG files. One change: `vorbisenc.c` keeps only the tables for stereo at 40 to 50 kHz. `config_types.h` is ours.
- Rust crate for the build only: `cc` (MIT OR Apache-2.0).
- BandLab is a trademark of its owner. LabBand is not made by BandLab and has no connection to it.
- Android: Oboe 1.11.2, https://github.com/google/oboe, Apache-2.0.
- Android: ML Kit text recognition 16.0.1 by Google reads screenshots, https://developers.google.com/ml-kit. It is not open source: the ML Kit Terms of Service apply to it (https://developers.google.com/ml-kit/terms). Its modules that send reports to Google are left out.
- App shell: Capacitor (MIT), React (MIT).

## Real instruments

`native/sounds/*.pack` are recordings by other people. `scripts/sounds/make-packs.py` made the packs on 2026-12-31 and has the exact address and version of each source. All recordings are cut and converted: a part of the notes only, tuned to 440 Hz, the same loudness, loops for held notes, Ogg Vorbis.

- `real-grand`: Salamander Grand Piano V3 by Alexander Holm, https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html, CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/), cut and converted.
- `real-epiano`: jRhodes3c by Jeffrey Learman, https://github.com/sfzinstruments/jlearman.jRhodes3c, based on jRhodes3d, https://github.com/sfzinstruments/jlearman.jRhodes3d, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), cut and converted.
- `real-drums`: MuldjordKit by Lars Muldjord, FreePats version, https://github.com/freepats/muldjordkit, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), cut and converted. Side stick, hand clap, pedal hi-hat, tambourine, splash cymbal and cowbell are from MuseScore_General (below).
- `real-steel`, `real-choir`, the notes over D#2 of `real-bass` and six parts of `real-drums`: MuseScore_General by S. Christian Collins, https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/, MIT (text below), cut and converted.
- `real-violins`, `real-cellos`, `real-violin`, `real-pizzicato`, `real-harp`, `real-trumpet`, `real-horn`, `real-trombone`, `real-flute`: VSCO 2 Community Edition by Versilian Studios, https://github.com/sgossner/VSCO-2-CE, CC0 1.0, cut and converted.
- `real-sax`: Versilian Community Sample Library, https://github.com/sgossner/VCSL, CC0 1.0, cut and converted.
- `real-upright`: Upright Piano KW, FreePats project, https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html, CC0 1.0, cut and converted.
- `real-organ`: Drawbar Organ Emulation, FreePats project, recorded from the program setBfree, https://freepats.zenvoid.org/Organ/electric-organ.html, CC0 1.0, cut and converted.
- `real-nylon`: Spanish Classical Guitar, FreePats project, https://freepats.zenvoid.org/Guitar/acoustic-guitar.html, CC0 1.0, cut and converted.
- `real-bass` up to D#2: Finger Bass YR by Andrea Biasior, FreePats project, https://github.com/freepats/electric-bass-YR, CC0 1.0, cut and converted.
- `real-electric`: Electric Guitar FSBS (clean), FreePats project, https://github.com/freepats/electric-guitar-FSBS-clean, CC0 1.0, cut and converted.

MuseScore_General:

> FluidR3 (original version) by Frank Wen, Copyright (c) 2000-2002, 2008.
> Mono conversion (FluidR3Mono) by Michael Cowgill, Copyright (c) 2014-17.
> Adaptation for MuseScore_General by S. Christian Collins, Copyright (c) 2018-19.
> Temple Blocks instrument provided by Ethan Winer, Copyright (c) 2002.
> Drumline Cymbals provided by Michael Schorsch, Copyright (c) 2016.
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Splitter

`native/sounds/split-voice.net`, `split-drums.net`, `split-bass.net` and `split-other.net` are trained nets by other people. `scripts/sounds/make-nets.py` made the files on 2026-12-31 and has the exact address and check number of the source. The code that reads them is ours (`native/core/src/unet.rs`).

- Spleeter 4 stems model (weights changed to 8 bit). Copyright (c) 2019-present, Deezer SA. MIT License (https://github.com/deezer/spleeter). The repository says in `paper.md`: "source code and pre-trained models are available on github and distributed under a MIT license".

Spleeter:

> Spleeter 4 stems model (weights changed to 8 bit). Copyright (c) 2019-present, Deezer SA. MIT License.
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
