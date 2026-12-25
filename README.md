# LabBand

LabBand is a free music studio for iPhone and Android. You record your voice, play instruments, build beats and mix a song on the phone. The songs stay on the phone.

## What you can do

- Record voice and instruments on many tracks, with takes, count-in and metronome
- Tune the voice to the key of the song, live or after the recording
- Use drum machines, a drum pad, keys, bass, strings, a sampler and a looper
- Cut, copy, loop, stretch and automate each track, and change notes in the MIDI editor
- Add effects, mix the tracks, and choose a mastering style
- Export the song as WAV or M4A, and each track as MIDI

## Install

- **Android:** open `LabBand-<version>.apk` from the latest release on the phone.
- **iPhone:** the file `LabBand-<version>.ipa` has no Apple profile. An installer such as Iris signs it with your own Apple ID.

The app opens with Sign in with publik. publik gets the sign-in and the count of app opens. It gets no songs and no recordings.

## Not ready yet

This is an early version. Video, the splitter, automatic mixing, reference matching, collaboration and cloud copies are not in the app. The Android version is tested on an emulator only.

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
