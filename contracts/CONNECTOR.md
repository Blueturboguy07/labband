# Connector contract (Capacitor plugin `Studio`)

The Swift and the Kotlin connector give the same plugin. The core owns the project and all sound work.
The core API is `native/core/include/studio_core.h`. Do not change the core or this file. Report a problem instead.

## Methods

| Method | Input | Result |
|---|---|---|
| `start` | none | Asks for the mic, creates the core (once) in `<app private files>/project`, opens the audio stream, sends `route.set`, starts the live timer. Returns `{reply}` from `state.get`. Safe to call again: it restarts a stopped stream. Rejects with code `mic_denied` or `audio_failed` |
| `command` | `{json: string}` | `{reply: string}` = the exact text from `sc_command` |
| `pickBeat` | none | System file picker (audio). Decodes to raw interleaved float32 little-endian at the file's own rate in a temp file, runs `beat.load` `{path, rate, channels, name}`, deletes the temp file. Returns `{reply}`, or `{cancelled: true}`. Rejects with `decode_failed` |
| `share` | `{path: string}` | System share sheet for a file in the project folder |

## Events

| Event | Data | When |
|---|---|---|
| `live` | `{json}` = the exact text from `sc_poll` | 30 times per second while the stream runs and the app is in front |
| `state` | `{reply}` = the text of a command that the connector started itself | Each route change or interruption |
| `stream` | `{running: boolean, reason: string}` | The stream starts, stops or restarts |

## Core commands that a connector sends

- `{"cmd":"route.set","name":"<port type + name>","headphones":bool,"bluetooth":bool,"latencyMs":n}`: at start and at each route change. `headphones` is true for wired and USB headsets and for Bluetooth output. `latencyMs` is the best round-trip number that the phone reports (input + output + buffers).
- `{"cmd":"record.stop"}`: at an interruption, or when the stream dies during a take. Then send `state`.
- `{"cmd":"beat.load", ...}`: from `pickBeat`.

`route.set` with headphones gone stops a take in the core. The connector does nothing extra.

## Rules

1. All `sc_command` calls go through one serial background queue. A command can block for 6 seconds.
2. The audio callback calls `sc_process` only. No lock, no allocation, no log, no Swift/Kotlin/JNI object work.
3. The core runs at 48000 Hz. The connector asks the phone for 48000 Hz and lets the system convert if the phone uses another rate.
4. Input and output stay in one steady relation: a missing input block becomes silence of the same length and adds 1 to `sc_add_xruns`. The round-trip delay must not drift during a take.
5. Turn off the phone's voice processing (echo cancel, noise suppression, automatic gain).
6. The lowest stable delay is the target: ask for 128-frame buffers on iPhone, and the low-latency exclusive path on Android.
7. After an interruption ends, the stream restarts. It does not start a new take.
8. The app does not record in the background: when the app leaves the front during a take, the take continues only if the system allows it; else it stops cleanly and stays.
