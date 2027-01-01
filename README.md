# LabBand

LabBand is a free music studio for iPhone and Android. You record your voice, play instruments, build beats and mix a song on the phone. The songs stay on the phone.

## What you can do

- Record voice and instruments on many tracks, with takes, count-in and metronome
- Tune the voice to the key of the song, live or after the recording
- Use drum machines, a drum pad, keys, bass, strings, a sampler with AutoSlice and a looper with live effects
- Cut, copy, loop, stretch and automate each track, and change notes in the MIDI editor
- Add effects, describe a sound in words to get a preset, and change a preset with words
- Clean a voice, change the voice, add harmony voices, and move single notes with Retune
- Split a song into voice, drums, bass and more, turn a sound into MIDI, and find similar sounds
- Mix all tracks with AutoMix, choose a mastering style, or match the sound of another song
- Export the song as WAV or M4A, and each track as MIDI
- Bring your songs from BandLab: stems or a ZIP become a project that sounds the same, and MIDI files add the notes

## Bring a song from BandLab

LabBand asks at the first start. Later you find it under Import File on the Create page and in the Settings.

1. **On a computer:** open bandlab.com, go to your Library, click the three dots next to a song, then Download Stems. Choose WAV. Download the finished song too.
2. **Or in the BandLab app:** open the song, tap Mix View, tap the three dots of a track, then Export as WAV. Choose LabBand in the list of apps. Do this for each track.
3. Choose all files of the song in LabBand. A ZIP is fine.

LabBand puts each track in its place. With the finished song it measures how loud each track is in the mix, and sets the faders and pan knobs. BandLab prints its effects into the stems, so the old effects stay in the sound and you cannot switch them off. MIDI files become tracks with notes.

## Install

- **Android:** open `LabBand-<version>.apk` from the latest release on the phone. It works on Android 8 or newer, on phones with 64 bits and with 32 bits (ARMv7).
- **iPhone:** the file `LabBand-<version>.ipa` has no Apple profile. An installer such as Iris signs it with your own Apple ID.

The app opens with Sign in with publik. publik gets the sign-in, the count of app opens, and the bug reports that you send with the round button at the top right. It gets no songs and no recordings.

## Not ready yet

This is an early version. Video, collaboration and cloud copies are not in the app. The Android version is tested on an emulator only.

All tools work on the phone, and no song goes to a server. The Splitter uses four trained nets that are files of the app (Spleeter by Deezer, MIT). All other tools are plain signal processing. The Splitter is good with a lead voice, drums and bass. A voice with a lot of autotune can stay a little in the music. Guitar, piano and strings are only a rough guess. You need the rights for a song that you split and publish.

## Build

You need Node 24, Rust, and Xcode or the Android SDK with NDK 29.

```sh
npm ci
npm run build
scripts/ios-ipa.sh                                    # iPhone, signed with your team
npx cap sync android && cd android && ./gradlew :app:assembleDebug   # Android
```

One web app (`web/`) runs in Capacitor on both phones. The sound is one Rust core (`native/core`). `contracts/CONNECTOR.md` describes the link between the two. `web/README.md` explains the screens.

## License

AGPL-3.0-or-later, see `LICENSE`. The sound core uses the `dsp` and `math` code of openDAW. `NOTICE.md` lists the other parts.
