# Connector contract (Capacitor plugin `Studio`)

The Swift and the Kotlin connector give the same plugin. The core owns the sound files and all sound work. The web side owns the project.
The C interface of the core is `native/core/include/studio_core.h`. The commands are in `native/core/src/control.rs`.

## Methods

| Method | Input | Result |
|---|---|---|
| `start` | `{mic: boolean, safe: boolean}` | Opens the audio stream, sends `route.set`, starts the live timer. With `mic: true` it asks for the microphone. Returns `{reply, mic, fault}`: `reply` is the text of `state.get`, `mic` says if the app can record. When the user says no, or the microphone does not start, the stream plays on and `mic` is false. `fault` (Android) says why the microphone did not start, else it is empty. `safe` (Android) = Audio Safe Mode: the plain mixer with large buffers. Safe to call again: it restarts a stopped stream. Rejects with `audio_failed` |
| `command` | `{json: string}` | `{reply: string}` = the exact text from `sc_command`. The first command creates the core in `<app private files>/project`, also before `start` |
| `pickAudio` | `{track?: true, late?: true}` | System file picker (audio, or a video with sound). `track`: the sound becomes a track of the open song. `late` (Android): no picker, but the file of the event `late`. Decodes to raw interleaved float32 little-endian at the file's own rate in a temp file, runs `clip.import` `{path, rate, channels, name}`, deletes the temp file. Returns `{reply}`, or `{cancelled: true}` (Android: also for a second call while the picker is open). Rejects with `decode_failed`, `busy` or `no_files` (Android: no app with a picker is on) |
| `pickFiles` | none | System file picker for many files at once: sound, video with sound, MIDI, ZIP. Copies them into `<project>/import/`. Returns `{files: [{file: "import/<own name>", name: "<name that the user knows>"}]}` or `{cancelled: true}`. Rejects with `disk_error`, `busy` or `no_files` |
| `decode` | `{file: "import/…"}` | For a file that the core does not read (M4A, MP3, FLAC …): makes raw interleaved float32 next to it and deletes the file. Returns `{file, rate, channels}` for `bring.sound`. Rejects with `decode_failed` or `not_found` |
| `inputs` | none | `{list: [{key, name, kind}], chosen}`: the microphones of the phone, without Bluetooth. `chosen` = the key of the one that the user chose, or `""` when the phone decides |
| `setInput` | `{key}` | Takes this microphone now and at each start, as long as it is connected. `""` = the phone decides. Same result as `inputs`. Android rejects with `recording` in a take |
| `facts` | none | Android: `{text}` = one line for a bug report: the open streams, the media volume, the kind and name of both devices (a Bluetooth device without its name), the loudest sample of the last seconds and since the start of the app, the permission of the microphone, the load and the newest failure |
| `volume` | none | Android: `{volume}` = the media volume of the phone. `0` = nobody hears the song |
| `share` | `{path: string, m4a?: boolean}` | System share sheet for a file in the project folder. With `m4a` the connector first makes an AAC copy (256 kbit/s) of the WAV file. On iPhone it waits while another window is open. Rejects with `not_found` or `encode_failed` |
| `haptic` | `{kind: "hold" \| "switch"}` | `hold`: one strong click (iPhone: heavy impact, Android: `EFFECT_HEAVY_CLICK`). `switch`: one light impact on the iPhone, nothing on Android |
| `turn` | `{free: boolean}` | `free`: the open page has a layout for a phone on its side, so the phone turns with the hand (Android: with the auto rotate setting). Else the phone stays upright. The app starts upright. A turn restarts nothing |

## Events

| Event | Data | When |
|---|---|---|
| `live` | `{json}` = the exact text from `sc_poll` | 30 times per second while the stream runs and the app is in front |
| `state` | `{reply}` = the text of a command that the connector started itself | Each route change or interruption |
| `stream` | `{running: boolean, reason: string, mic?: boolean}` | The stream starts, stops or restarts. `mic: false` with `running: true` (Android) = the microphone is not open |
| `picked` | none | The user chose a file, and its import starts |
| `decoding` | `{file, part}` | `decode` is at work: 0..1 of this file. At most 50 for each file |
| `incoming` | `{files}` like `pickFiles` | Another app sent files to LabBand, or Android closed the app while the window of `pickFiles` was open. The event waits until the web side listens |
| `late` | `{}` | Android closed the app while the window of `pickAudio({track})` was open, and the person chose a file. The event waits until the web side listens. Then the web side calls `pickAudio({late})` |
| `report` | `{}` | The person chose "Report a Bug" in the menu of the app's icon. The event waits until the web side listens |

On Android the back button runs `window.studioBack()`. When it returns false, the app goes to the back.

On Android, `window.studioFingers.touch(track, note, vel)` brings a finger on a pad to the core (`sc_touch`) without the queue. False = not taken, then the page sends `live.touch`.

## Core commands that a connector sends

- `{"cmd":"route.set","name":"<port type + name>","headphones":bool,"bluetooth":bool,"latencyMs":n}`: at start and at each route change. `headphones` is true for wired and USB headsets and for Bluetooth output. `latencyMs` is the best round-trip number that the phone reports (input + output + buffers). `outMs` is its part from the core to the loudspeaker.
- `{"cmd":"record.stop"}`: at an interruption, or when the stream dies during a take. Then send `state`. Its result is `{clip, seconds}` of the saved take, or null.
- `{"cmd":"clip.import", ...}`: from `pickAudio`.

The web side sends the `bring.*` commands (a song from another app). They work on files in `import/`. `bring.end` deletes only the files that it names: another import can be at work. The connector empties the folder when the app starts, before the first file comes in.

`route.set` with headphones gone stops a take in the core. The connector does nothing extra.

## Automation in the song

The web side writes the song for the core (`web/spec.ts`). A track in it can hold lines of points. A point is `[seconds, place]`, with the place of the slider from 0 to 1. Between two points the slider moves in a straight line. Before the first and after the last point it stays.

- `volume`, `pans`: Volume and Pan of the track.
- `blends`: the Blend of the effects. It is there only when it has points.
- `auto` in an entry of `fx`: `[{"i":n,"min":a,"max":b,"log":bool,"points":[...]}]`. `i` is the place of the setting in `v`, `min` and `max` are the ends of its slider, and `log` is true for a slider in Hz. It is there only when a setting has points. The points are a part of the effect, so they move and go away with it.

A song without points gives the core the same text as before version 0.1.13. The core moves the values inside `sc_process`, and the export uses the same code.

## Rules

1. All `sc_command` calls go through one serial background queue. A command can block for 12 seconds (the delay test needs 4, or 8 when the microphone gives nothing).
2. The audio callback calls `sc_process` only. No lock, no allocation, no log, no Swift/Kotlin/JNI object work.
3. The core runs at 48000 Hz. The connector asks the phone for 48000 Hz and lets the system convert if the phone uses another rate.
4. Input and output stay in one steady relation: a missing input block becomes silence of the same length and adds 1 to `sc_add_xruns`. The round-trip delay must not drift during a take. On Android, silence that waits for late input is not in the take: `sc_skip_input` says so before `sc_process`. So the take has no hole and stays in time.
5. Turn off the phone's voice processing (echo cancel, noise suppression, automatic gain).
6. The lowest stable delay is the target: ask for 128-frame buffers on iPhone, and the low-latency exclusive path on Android. Android tries three ways to open the streams (`studio_jni.cpp`): low latency, the plain mixer, OpenSL ES. It keeps the first one that gives sound. The output buffer grows by one burst when it ran empty, but not during a take. When gaps come again and again and a larger buffer does not help, the app goes to the next way between two takes (exclusive, then shared, then the plain mixer) and keeps it for this phone until Android gets an update.
7. After an interruption ends, the stream restarts. It does not start a new take.
8. The app does not record in the background: when the app leaves the front during a take, the take ends cleanly and stays.
9. When the microphone opens after a stream without it, playback goes on in the new stream.
