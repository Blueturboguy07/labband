# Connector contract (Capacitor plugin `Studio`)

The Swift and the Kotlin connector give the same plugin. The core owns the sound files and all sound work. The web side owns the project.
The C interface of the core is `native/core/include/studio_core.h`. The commands are in `native/core/src/control.rs`.

## Methods

| Method | Input | Result |
|---|---|---|
| `start` | `{mic: boolean, safe: boolean}` | Opens the audio stream, sends `route.set`, starts the live timer. With `mic: true` it asks for the microphone. Returns `{reply, mic, fault}`: `reply` is the text of `state.get`, `mic` says if the app can record. When the user says no, or the microphone does not start, the stream plays on and `mic` is false. `fault` (Android) says why the microphone did not start, else it is empty. `safe` = Audio Safe Mode, with large buffers: Android takes the plain mixer, an iPhone asks for 21 ms. A new value opens the sound again; on an iPhone a take that runs ends first. Safe to call again: it restarts a stopped stream. Rejects with `audio_failed` |
| `command` | `{json: string}` | `{reply: string}` = the exact text from `sc_command`. The first command creates the core in `<app private files>/project`, also before `start` |
| `pickAudio` | `{track?: true, late?: true}` | System file picker (audio, or a video with sound). `track`: the sound becomes a track of the open song. The person can then also choose a ZIP, a project file or a MIDI file: it is copied like in `pickFiles`, and the result is `{files}`. The first bytes say that it is a MIDI file (`MThd`, or `RIFF` … `RMID`), not its name or its type. Without `track` a MIDI file rejects with `midi_file`: Android would play its notes as a sound. A file with the ending of MIDI that is no sound and no MIDI rejects with `not_midi`. `late` (Android): no picker, but the file of the event `late`. Android: a WAV file of 16, 24 or 32 bits with one or two channels goes to the core as it is, `clip.import` `{fd, name}` (`fd` = the open file; no copy, no decoder); the core says `not_wav` or an error and the way below takes it. Else: decodes to raw interleaved float32 little-endian at the file's own rate in a temp file, runs `clip.import` `{path, rate, channels, name}`, deletes the temp file. Returns `{reply}`, or `{cancelled: true}` (Android: also for a second call while the picker is open). Rejects with `decode_failed`, `busy` or `no_files` (Android: no app with a picker is on) |
| `pickFiles` | none | System file picker for many files at once: sound, video with sound, MIDI, ZIP, and the project file of LabBand (`.labband`). Copies them into `<project>/import/`. Returns `{files: [{file: "import/<own name>", name: "<name that the user knows>"}]}` or `{cancelled: true}`. Rejects with `disk_error`, `busy` or `no_files` |
| `decode` | `{file: "import/…"}` | For a file that the core does not read (M4A, MP3, FLAC …): makes raw interleaved float32 next to it (Android: 16 bits, with `bits: 16`, when the decoder gives them) and deletes the file. Returns `{file, rate, channels, bits?}` for `bring.sound`. `bring.sound` and `clip.import` can run on a thread of their own: the other commands do not wait. Rejects with `decode_failed` or `not_found` |
| `inputs` | none | `{list: [{key, name, kind}], chosen, channels, channel}`: the microphones of the phone, without Bluetooth. `kind` is `""` for a type without a name of ours. `chosen` = the key of the one that the user chose, or `""` when the phone decides. `channels` = the channels of the microphone in use (at most 8). It is 1 for the microphones of the phone and of a headset, and while the microphone is not open. `channel` = the one that the core hears: 1, 2 …, or 0 = the first two together, each with half of its level. An iPhone lists nothing until the app may use the microphone |
| `setInput` | `{key}` | Takes this microphone now and at each start, as long as it is connected. `""` = the phone decides. Same result as `inputs`. Android rejects with `recording` in a take |
| `setChannel` | `{channel}` | The core hears this channel of the microphone in use. The choice belongs to this microphone and stays. A box that comes back with fewer channels gives channel 1. Same result as `inputs`. `channel` is what the core really hears: a phone that opens only the first channel answers 1. iPhone: from the next block on, also in a take when the unit has the channel. Android: the stream opens again. Both reject with `recording` in a take that would have to stop. Android: a USB microphone or a box opens with two channels. Until the user chooses, `channel` is 0: both together, so a voice in the second socket is not lost. BandLab takes only the left one. The phone itself, and an iPhone, open more than one channel only for a choice other than 1 |
| `card` | `{title?, play, pause, close, song}` | Before each Play. `title` = the song that may play on behind another app, and the words of its card on Android. Without `title` it is the sound of a tool: it ends when the app leaves the front |
| `facts` | none | `{text}` = one line for a bug report. iPhone: the types of the devices without their names, the channels, the chosen channel, the rate, the permission of the microphone, the error of the last input block and the newest failure. Android: the open streams, the media volume, the kind and name of both devices (a Bluetooth device without its name), the loudest sample of the last seconds and since the start of the app, the permission of the microphone, the load and the newest failure |
| `volume` | none | Android: `{volume}` = the media volume of the phone. `0` = nobody hears the song |
| `share` | `{path: string, m4a?: boolean}` | System share sheet for a file in the project folder. With `m4a` the connector first makes an AAC copy (256 kbit/s) of the WAV file. Android first writes a copy into the public folder `Download`: `<name> <yyyy-MM-dd HH_mm>.<ending>`. A file with the same name stays, and the new one gets a number. Android 8 and 9 ask for the storage permission, once for each start of the app. The sheet also opens when there is no copy. On iPhone it waits while another window is open. Rejects with `not_found` or `encode_failed` |
| `haptic` | `{kind: "hold" \| "switch"}` | `hold`: one strong click (iPhone: heavy impact, Android: `EFFECT_HEAVY_CLICK`). `switch`: one light impact on the iPhone, nothing on Android |
| `turn` | `{free: boolean}` | `free`: the open page has a layout for a phone on its side, so the phone turns with the hand (Android: with the auto rotate setting). Else the phone stays upright. The app starts upright. A turn restarts nothing |

## Events

| Event | Data | When |
|---|---|---|
| `live` | `{json}` = the exact text from `sc_poll` | 30 times per second while the stream runs and the app is in front |
| `card` | `{playing, at}` | A song began or ended without the page: on the card of the phone, with a headset, or behind another app. `at` = its place in seconds. The core did it already, so the page sends no command |
| `state` | `{reply}` = the text of a command that the connector started itself | Each route change or interruption |
| `stream` | `{running: boolean, reason: string, mic?: boolean}` | The stream starts, stops or restarts. `mic: false` with `running: true` (Android) = the microphone is not open |
| `inputs` | like the result of `inputs` | iPhone: a microphone came or went |
| `picked` | none | The user chose a file, and its import starts |
| `decoding` | `{file, part}` | `decode` is at work: 0..1 of this file. At most 50 for each file |
| `incoming` | `{files}` like `pickFiles` | Another app sent files to LabBand (share list or "Open with"), or Android closed the app while the window of `pickFiles` was open. The event waits until the web side listens |
| `saved` | `{fault}` | Android: the person is back from the share sheet of `share`. `""` = the copy is in `Download`. Else `files_denied`, `disk_full` or `disk_error` |
| `late` | `{}` | Android closed the app while the window of `pickAudio({track})` was open, and the person chose a file. The event waits until the web side listens. Then the web side calls `pickAudio({late})` |
| `report` | `{}` | The person chose "Report a Bug" in the menu of the app's icon. The event waits until the web side listens |

On Android a WAV file of `pickFiles` or `incoming` stays in the other app. The connector keeps it open and puts an empty file into the folder. It adds `fd` to `bring.sound` for this file. It copies the file only when the core does not take it like this. A file of `incoming` comes one time, also when Android makes the window of the app again. An iPhone gives the WAV file of `pickAudio` to the core like Android, with `fd`.

On Android the back button runs `window.studioBack()`. When it returns false, the app goes to the back.

On Android, `window.studioFingers.touch(track, note, vel)` brings a finger on a pad to the core (`sc_touch`) without the queue. False = not taken, then the page sends `live.touch`.

## Core commands that a connector sends

- `{"cmd":"route.set","name":"<port type + name>","headphones":bool,"bluetooth":bool,"latencyMs":n}`: at start and at each route change. `headphones` is true for wired and USB headsets and for Bluetooth output. `port` names the one device that plays, and it stays the same over a new stream. `speaker: true` = Bluetooth, and the phone says that it is a loudspeaker. Android knows that for a Bluetooth LE speaker, and from the class of the device when the app may read it; an iPhone never says it. `latencyMs` is the best round-trip number that the phone reports (input + output + buffers). `outMs` is its part from the core to the loudspeaker. Android also sends `ownMs`, the part of the delay that the app makes itself (only with Bluetooth and on the plain mixer; there a measured delay moves only with it), and `path`, the way of the sound: `"0"`, or `"1 4096"` on the plain mixer with the frames that it takes at once. A measured delay belongs to one `path`. For another one the core keeps the nearest number and sends the notice `latency_again` one time. The speaker and headphones with a cable have one number.
- `{"cmd":"sounds.set","cache":"<folder>","packs":[{"id","path","at","size"}]}`: one time, when the core is new. It says where the real instruments are: `native/sounds/<id>.pack`, in the APK without compression (`path` = the APK, `at` and `size` = the place in it). The iPhone sends `"dir":"<folder>"` in place of `packs`. `cache` is a folder for the opened recordings (up to 400 MB; the system may empty it). An app without packs works too, only without these instruments. The nets of the Splitter come the same way: `native/sounds/split-voice.net`, `split-drums.net`, `split-bass.net` and `split-other.net`, `id` = the name without `.net`. Without them the Splitter uses its older engine.
- `{"cmd":"record.stop"}`: at an interruption, or when the stream dies during a take. Then send `state`. Its result is `{clip, seconds, firstMs}` of the saved take, or null. `firstMs`: see "The clock" in the part about the plugin `Camera`.
- `{"cmd":"clip.import", ...}`: from `pickAudio`.
- `{"cmd":"live.preview","clip":...,"at":seconds,"semis":n}`: the sound of the file stands at this place, under a finger. `{"cmd":"live.hand","at":seconds}` moves it, `{"cmd":"live.preview","clip":null}` ends it.
- `{"cmd":"clip.tones","clip":...,"at":seconds,"semis":n}`: how loud each of the 73 notes from C1 to C7 is there, in dB.

The web side sends the `bring.*` commands (a song from another app). They work on files in `import/`. `bring.end` deletes only the files that it names: another import can be at work. The connector empties the folder when the app starts, before the first file comes in.

The web side sends `split.start` `{clip, from, to, quiet, stems: [names]}` for the Splitter (result `{part, id}`). The work has a thread of its own in the core, so other commands, Play and a recording go on. `split.step` `{id}` answers at once: `{part, left, engine}` (`left` = seconds, null before the core measured the phone), and at the end `{part: 1, seconds, engine, clips}`. `engine`: `nets`, `voice` (only the net of the voice, for a slow phone) or `plain` (no net). `split.stop` `{id}` ends the work, and its files go. A new `split.start` ends the work before. Errors: `no_split` (there is no work with this `id`), `split_failed`, `disk_full`.

The web side also sends `project.pack` `{name, text, clips}` ("Export Project"; result `{path}`, a file for `share`) and `project.open` `{file: "import/…"}` (result `{text, sounds: {old name: new name}}`). They need seconds for a long song. On Android they have a thread of their own, like `bring.sound`. The file is a ZIP without compression: `labband.json` (`format` = its version, `sounds`, `project` = the text of the web side) and `sounds/<name>.wav`. Errors: `project_damaged`, `project_newer`, `project_large`, `disk_full`. After an error nothing of the file stays.

`route.set` with headphones gone stops a take in the core. The connector does nothing extra.

The web side sends `monitor.set` `{on, port}`. With Bluetooth the core wants the `port` of the device in use (else `monitor_bluetooth`): the page asks the person once for each device, because most phones cannot tell Bluetooth headphones from a loudspeaker. A loudspeaker gives `monitor_needs_headphones`. `route.set` ends the monitoring when a Bluetooth device comes, goes, or gives its place to another one. On Android a new stream plays for 1 to 4 s before its `route.set` comes, so the connector sends `monitor.set` `{on: false}` before that stream when the devices are not the same (`Route.hush`).

The web side asks `sounds.list` (result `[{name, credit}]`, the real instruments of this app) and `sounds.load` `{name, again?}` (result `{ready, fault?}`, does not wait; ask again until it is ready). `again` tries again after a fault. Faults: `sound_full`, `sound_broken`. An export waits for the instruments of the song, or ends with such a fault. `live` has `loading` (instruments that load now), `missing` (counts each note or song that asked for an instrument with a fault) and `full` (the fault is a full phone).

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
   A song plays on behind another app and behind a dark screen (a planned difference to BandLab). There the microphone is closed and the stream has large blocks; back in the front the old way opens again. The song goes down to silence and up again at each change, and no part of it is lost. Android holds it with a card (`Card.kt`), the iPhone with the background mode `audio`. At Pause, at the end of the song (`over` of `sc_poll`, and 3 s for the echoes), at a call, when another app plays and when the headphones come out, the stream closes. After Pause on the card or on the lock screen the card waits for Play: on Android 5 minutes.
9. When the microphone opens after a stream without it, playback goes on in the new stream.
10. Each callback says when the microphone heard its first frame (`sc_input_time`), just before `sc_process` or `sc_hear`. This is one atomic number. On Android the callback never asks the phone for a time stamp: the command queue does it before a take (`look`).

# Connector contract (Capacitor plugin `Midi`)

MIDI keyboards (USB, Bluetooth, other apps). The connector does not read the bytes: `web/midi-in.ts` does it for both systems, and it plays, lights and records the notes.

| Method | Answer | Meaning |
|---|---|---|
| `open()` | `{list: [{id, name}]}` | Listens to all keyboards from now on |
| `bluetooth()` | `{found}` | Opens the list of the phone for Bluetooth keyboards. Rejects with `bluetooth_off` or `bluetooth_denied` (Android) |

| Event | Data | Meaning |
|---|---|---|
| `bytes` | `{list: [{id, at, bytes}]}` | Bytes as a cable has them, in their order. A part can end in the middle of a message. `id`: the keyboard, or one of its plugs (`12/0`). `at`: the clock of the phone (ms) when the bytes came |
| `keyboards` | `{list}` | A keyboard came or went. When one is gone, the page ends its notes |

For the core, a wheel is a note below all keys, in `live.touch` and in the `hits` of a track: -1 = pitch bend, -2 = modulation. Its `vel` is 2 + its place: -1..1 is two semitones down or up, 0..1 is a vibrato of up to half a semitone. `vel` 0 puts it at rest.

# Connector contract (Capacitor plugin `Camera`)

Video Mix: a person films, and the core records the sound over a track. The types are in `web/camera.ts`. The formula is in `web/film.ts`. `web/host.ts` has a drawn camera for a browser.

- The camera never opens the microphone, and the film has no sound track. The core records the sound, so monitoring, effects, USB input and the delay correction are the same as in the Studio.
- iPhone: `automaticallyConfiguresApplicationAudioSession = false`, and no sound input in the `AVCaptureSession`. Android: no `RECORD_AUDIO` use in the camera code, and the camera feature is `required="false"`.
- The camera view and the encoder are native. All buttons, the countdown and all texts are in the web page.
- Films and videos are in `<app private files>/project/video/`. No backup takes them. The core does not know this folder.
- All methods go through one serial queue, but `cancel` and `mark` never wait for it. `pickFilm` takes its place in the queue when the person chose a film: an open picker stops no other method.

## Methods

| Method | Input | Result |
|---|---|---|
| `permission` | `{ask: boolean}` | `{camera: "granted" \| "denied" \| "ask"}`. With `ask: true` the system asks, when it still can. `ask` = nobody asked yet. The microphone question stays in `Studio.start` |
| `open` | `{facing: "front" \| "back", place}` | Shows the camera behind the web view and makes the web view transparent. `place` = `{x, y, w, h, radius?}` in CSS px of the page. The picture fills it and what is too much is cut off. Returns `{facing, both, flash}`: the camera that is open (the other one, when the phone does not have `facing`), if the phone has both, if this one has a light. Safe to call again. Rejects with `camera_denied`, `no_camera`, `camera_failed` |
| `place` | `{place}` | Another place for the picture |
| `flip` | none | The other camera, light off. Same result as `open`. Rejects with `busy` during a film, `no_camera`, `not_open` |
| `flash` | `{on: boolean}` | The light stays on or goes off (torch). `{on}` = how it is now. A camera without a light gives `{on: false}` |
| `record` | `{maxSeconds: number}` | Starts the film and answers when its first picture is encoded: `{firstMs}`. Rejects with `not_open`, `busy`, `disk_full`, `camera_failed` |
| `mark` | none | `{nowMs}` = the clock now. The next picture becomes a key frame (Android: `PARAMETER_KEY_REQUEST_SYNC_FRAME`; the iPhone needs nothing) |
| `stop` | `{discard: boolean}` | Ends the film: `{film}` = `{path, seconds, firstMs, width, height}`. With `discard: true` the file goes away and `film` is null. A second call, and a call after `ended`, gives the same film. Rejects with `not_open` when there was no film |
| `close` | none | Closes the camera and its view, and the web view is not transparent any more. A film that runs goes away. A ready film stays |
| `pickFilm` | `{maxSeconds: number}` | Photo picker of the phone, one video. `{film, sound, name, cut}` or `{cancelled: true}`. See "An imported film". Rejects with `film_unread`, `disk_full`, `busy`, `cancelled` |
| `join` | `{film, cutMs, sound, name, overlays?}` | Makes the video: `{path, seconds}`. See "Join" |
| `cancel` | none | `join`, or the import of `pickFilm` after `picked`, stops, deletes its files and rejects with `cancelled`. Without one of them nothing happens |
| `save` | `{path}` | Puts the video into the photos of the phone. iPhone: "add only" permission. Android 10 and later: MediaStore without a question; Android 8 and 9: the old storage permission. Rejects with `photos_denied`, `not_found`, `disk_full` |
| `share` | `{path}` | System share sheet, type `video/mp4`. Answers when the sheet is open. Rejects with `not_found` |
| `drop` | `{paths?: string[]}` | Deletes files in `project/video/` and raw sounds of `pickFilm`. Without `paths`: all of them. The page calls it at the start of Video Mix and after Discard |

`path` must be in `project/video/`, else `not_found`. `sound` of `join` must be in the project folder.

## Events

| Event | Data | When |
|---|---|---|
| `progress` | `{part: 0..1}` | During `join`, and during `pickFilm` after `picked`. At most 10 times a second. The two never run at the same time |
| `ended` | `{reason, film}` | The film ended without `stop`. `reason`: `background`, `camera` (another app or a call took it, or a fault), `disk`, `limit` (`maxSeconds`), `heat`. `film` is null when nothing good is in it |
| `picked` | none | The person chose a film, and its import starts |
| `brought` | the result of `pickFilm` | Android only: the system closed the app behind the picker, and the app started again with the film. It waits for the first listener. See "The picker" |

## Error codes

`camera_denied`, `photos_denied`, `no_camera`, `camera_failed`, `not_open`, `busy`, `disk_full`, `disk_error`, `encode_failed`, `decode_failed`, `film_unread`, `bad_time`, `not_found`, `cancelled`.

`disk_full` = no space. `disk_error` = the file was not saved for another reason. A connector looks at the error before it says `disk_full`.

## The film

H.264 (Baseline or Main), 720 x 1280, 30 pictures in 1 s, about 4 Mbit/s and never under 2, a key frame each second, MP4. A turn flag in the file is allowed: `width` and `height` are the numbers after the turn. The film looks exactly like the picture on the page (in BandLab too): the front camera shows a mirror, so its film is a mirror. The phone stays upright. Each picture keeps the time that the camera gave it: no fixed step of 33 ms.

This is the film of the camera. An imported film can have another size: "An imported film". So `join` never counts on 720 x 1280.

## The clock

All times of a Video Mix are ms (a number with a fraction) on one clock:

| | Android | iPhone |
|---|---|---|
| The clock | `CLOCK_MONOTONIC` = `System.nanoTime()` | Host time = `mach_absolute_time` = `CMClockGetHostTimeClock` |
| Sound | Oboe `getTimestamp(CLOCK_MONOTONIC)` of the input stream | `mHostTime` of the cycle, minus the block, minus `inputLatency` |
| Picture | The time stamp of the camera, see below | The time of the sample buffer, changed with `CMSyncConvertTime` from the `synchronizationClock` of the session to the host clock |

**`firstMs` of a take** comes from the core, in the result of `record.stop`: the moment when the microphone heard the first sample of the file. The core gets the time of each input block (`sc_input_time`) and counts the samples that a take leaves out: the count-in, the delay correction and the silence that waits for late input (`sc_skip_input`). So this time needs no more correction.

- Android: some phones give no time stamp (OpenSL ES never does), or one that cannot be true (later than the frame came, or more than 500 ms before it). Then the newest frame counts as heard when it came. This is late by the way from the microphone to the app, most times 5 to 20 ms. `facts` shows it as "stamp": the way in ms, or -1 for a phone without good times.
- `null` = not known. Then the page uses `mark` and `usedMs` of `latency`.

**`firstMs` of a film** comes from the connector: the time of the first picture that is in the file. Not the time of the call, and not of an event of a library. Android: `presentationTimeUs` of the encoder has the time of the camera when the camera or OpenGL writes straight into its input surface.

**Android has two camera clocks.** `SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME` = `CLOCK_BOOTTIME`, `UNKNOWN` = near `CLOCK_MONOTONIC`. But the camera service itself changes the times to `CLOCK_MONOTONIC` for the surface of an encoder, and not for a `SurfaceTexture`. So look at the number `t` of the first picture and do not trust the flag alone:

    as it is:       age1 = MONOTONIC now - t
    from BOOTTIME:  age2 = MONOTONIC now - (t - (BOOTTIME now - MONOTONIC now))

Take the one with an age from 0 to 1000 ms. When both fit, take the flag for a `SurfaceTexture` and `age1` for the surface of an encoder. When none fits, the time is the moment when the picture came, minus 50 ms. Decide once for each film.

**The formula** (`cut` in `web/film.ts`):

    cutMs = take.firstMs - film.firstMs

A picture with the time `p` in the film (ms, the first one is 0) stands in the video at `p - cutMs`. Sample `n` of the sound stands at `n / 48`. The backing track needs no number of its own: the core put the take at its place in the song with the delay correction, so the song at the place `at` is the first sample of the take.

The target is under 40 ms. A clap film on a real phone can show a constant rest (exposure time, sensor). Then it goes into `firstMs` of the film, in the connector, for all phones of this system. A USB interface has its own clock: 0.01 % is 18 ms in 3 min, and nobody corrects it.

## Who starts first

| Step | The page does |
|---|---|
| 1 | `Studio.start {mic: true}`, `permission`, `open`. The song of the take is a hidden song with one empty voice track and the backing track. It is not a project |
| 2 | Tap on Record: `record` at once, then the countdown 3-2-1. So the encoder is warm. A tap in the countdown: `stop {discard: true}` |
| 3 | At 0: `mark`, then the core command `record.start` with `lead: 0`. The time on the page counts from its answer. When it fails: `stop {discard: true}` |
| 4 | Stop: first `record.stop`, then `stop {discard: false}`. So the film is longer than the sound at both ends |
| 5 | Edit page: `close`, then the film in a `<video>` |
| 6 | Download or Share: `export.render {from: 0, to: seconds}`, `join`, then `save` or `share`. The bar: 0 to 0.3 is `progress` of the live event, 0.3 to 1 is `progress` of `join` |

`maxSeconds` of `record` is 190: the sound ends at 180 s, and the page ends it.

## An imported film

`pickFilm` gives a film that the edit page plays and `join` copies, without a look at where it came from. All work on the file is in `pickFilm`, once.

**The picker.** Android: `PickVisualMedia` with `VideoOnly` (it opens the file window by itself on an old phone). iPhone: `PHPickerViewController`, filter `videos`, limit 1, `preferredAssetRepresentationMode = .current`, no permission. The person closes it: `{cancelled: true}`. The person chooses: event `picked`, then `progress`. Android: a file of another app can be a pipe, and `MediaExtractor` cannot read it. Then copy it into `project/video/` first.

**Android closes the app behind the picker** (little memory). The page that called `pickFilm` is gone. The app starts again, the connector imports the film and sends `brought` with the result. The new page listens to it at its start (`web/late.ts`) and opens the edit page with the film: at once, or after the page that stands open ("Got it", another tool, a recording). It asks for the camera only after Discard. Until the app closes, `drop` without `paths` leaves this film and its sound (`tidy` would delete them); `drop` with `paths` deletes them. After an error nothing comes.

**The camera.** Its view stays under the picker, so `cancelled` and an error bring the person back to the same picture without a call. Phones with one decoder: the connector may stop the camera after `picked`. When no film comes out, it runs again before the answer.

**`film`** = `{path, seconds, firstMs: null, width, height}`, a new file in `project/video/` without a sound track:

| The chosen file | The new file |
|---|---|
| H.264, 8 bit, not HDR, short side up to 720, long side up to 1280 | The pictures are copied. The turn flag stays, and 60 pictures a second stay |
| All others: HEVC, VP9, AV1, HDR, 10 bit, larger | New pictures like "The film": H.264, 4 Mbit/s, a key frame each second, at most 30 pictures a second (each keeps its own time, the others go away), upright without a turn flag |

- Some H.264 films in this size are not copied but encoded again, because a copy would look wrong or play at the wrong time. iPhone: pixels that are not square; an edit list that hides the start of the pictures, that has more than one part, or that changes the speed; more than one picture format in the track; a turn flag that is not a multiple of 90 degrees. Android: pixels that are not square, a hidden start that is not at a key frame, and a phone whose muxer writes other times than the file has. The result is the same for the page: only the import takes longer.
- New size: `scale = min(1, 720 / short side, 1280 / long side)`, both sides rounded to an even number. Nothing is cut off, and there are no black bars. `width` and `height` are what a person sees: after the turn, and with the pixel shape of the file.
- HDR (HLG, PQ, Dolby Vision) becomes BT.709: a white wall stays white and a face does not look grey. Android 12 and later: `KEY_COLOR_TRANSFER_REQUEST`; when the decoder refuses it, and on older phones: a shader.
- The first picture has the time 0 in the new file and is a key frame. A start of the file that an edit list hides does not come along.
- Longer than `maxSeconds`: only the start up to `maxSeconds` is read, and `cut` is true. Else `cut` is false. A long film is never an error.
- `name` = the name of the file without its ending, or "" .
- Space first: 250 MB must be free, else `disk_full`. `film_unread` = no picture track, DRM, a damaged file, or no decoder. After an error or `cancelled` no file stays.

**`sound`** = `{path, rate, channels}`: raw interleaved float32, little-endian, in `project/video/`, made by the decoder that `pickAudio` has. The rate and the channels are those of the file (8000 to 192000 Hz, 1 to 8). `null` = the film has no sound track, or one that the phone cannot decode.

- Its first sample belongs to the first picture. When the sound of the file starts later, silence goes in front; when it starts earlier, that part goes away.
- It is as long as the film, to 1 ms: silence at the end, or cut. So the page has one length for both.

**The page then does:**

| Step | What |
|---|---|
| 1 | Import is on the camera page only. Before `pickFilm` it sets `adding`, so that nothing opens the camera again when the app comes back from the picker (`again` in `web/mix.ts`), and `drop` without `paths` never runs in that time |
| 2 | `picked`: the bar shows "Importing..." with `progress`, and Cancel calls `cancel` |
| 3 | `engine.bring(sound.path, name, sound)` makes the sound of the hidden track, then `drop {paths: [sound.path]}` |
| 4 | `close`, then the edit page with `film`, `cutMs` = 0 (`cut` gives 0 for `firstMs: null`) and `take` = `{clip, seconds: film.seconds}`. No trim page |
| 5 | `sound: null`: the hidden voice track has no region. Its slider "Video" and Open FX are not shown. `export.render` with `to` gives silence, so `join` always gets a sound file |
| 6 | `cut: true`: the message `film_cut` ("The video is longer than 3 minutes. LabBand uses its start"). Under 1 s: the message `film_short` ("A video needs at least 1 second"), `drop`, and the camera page stays. `take_short` is only for a recording. The texts are in `web/device.ts`; a connector never sends these two codes |
| 7 | Discard deletes the film and its sound and opens the camera, like after a take |

**On the page** a film stands whole and in the middle of its box: `inside(film, box)` in `web/film.ts`. The rest is black.

## Text and stickers

- The page draws all texts and stickers with one function on a canvas: for the edit page, and for the video. For the video the canvas is exactly `width` x `height` of the film and transparent. So `overlays` has **one** entry, `whole(png)` in `web/camera.ts`: `{png, x: 0.5, y: 0.5, w: 1, h: 1}`. Without a text or sticker there is no list.
- The place of a text or sticker is saved in parts (0..1) of the picture of the film (`inside`), and its size in parts of the width of the picture. So it does not depend on the phone.
- `png` is the base64 text without `data:image/png;base64,`. PNG has straight alpha: `out = png * a + film * (1 - a)`, on the numbers of the pixels. Android: `Bitmap` multiplies by alpha when it loads, so blend with `ONE, ONE_MINUS_SRC_ALPHA`.
- The PNG lies on the picture as a person sees it: after the turn flag, not mirrored, also over a film of the front camera.
- Test: a film of one color and a PNG with a red square of 100 x 100 at a known place. In the video its edges are within 2 pixels at 720 x 1280, its color within 12 of 255, half alpha too. Do it for 720 x 1280, 1280 x 720 and a film with a turn flag of 90.

## Part of the track

No work for a connector. `Backing.from` in `web/mix.ts` is the second of the track at which the video begins. It is the `offset` of the region `track` in the hidden song (`songOf` in `web/packs/video/sound.ts`).

- After a take: `0 <= from <= max(0, track.seconds - take.seconds)`, so the track reaches the end of the video when it is long enough. Before a take nobody knows the length: each start up to 1 s before the end of the track is allowed (`latest` in `web/mix.ts`). A track that began later than the first rule allows keeps its place. The window on the page is as long as the take, or 3:00 before a take, and never longer than the rest of the track.
- A track of a project is made in its full length for this, at most 15 min. Today `fromSong` ends at 3:00.
- The wave comes from `engine.peaks(clip)`. To play from a place, the page gives the hidden song this `from` and plays from 0.
- In a recording the core plays the region from its offset, and the first sample of the take stays at the place 0 of the hidden song. So `firstMs`, `cutMs`, the take and the film do not change with `from`: only `export.render` and `join` run again. After a take only the track moves; the voice and the picture stay together.

## The edit page

The film is a `<video>` element with the address `Capacitor.convertFileSrc(path)`, `muted`, `playsinline`, without controls. The sound comes from the core. Why not a second native player: effects and volumes change with `session.set`, and this never stops the clock of the song. So only the film must follow, and one rule in the page does it for both systems and for the browser. Text and stickers can lie over it as normal elements. The film has no sound track, also after an import, so a web view has no reason to touch the sound session.

- The hidden song plays in a cycle from 0 to `seconds`. `engine.heardAt(performance.now())` is the place that the person hears now (the delay to the loudspeaker is in it).
- For each picture: `follow(video.currentTime, heard, cutMs)` in `web/film.ts`. Under 15 ms beside: nothing. Up to 250 ms: the film runs up to 10 % faster or slower. More, and at each new round: a seek.
- A seek takes time, and the sound goes on (`pilot` in `web/film.ts`). So the first seek waits for the length of the film (`loadedmetadata`), and each seek aims ahead by the time of the one before. A seek that does not end after 2 s starts again, and after 6 s more the film loads again; each next help waits 3 times longer. The sound never waits for the film.
- iPhone: `play()` can fail in Low Power Mode without a touch. Call it in the tap that opens the page, and again at the next tap.

## Join

- Input: a film, a WAV file of the core (48000 Hz, stereo, 24 bit) and `cutMs`. The length of the sound is the length of the video. Output: MP4, H.264 as in the film, AAC LC 48000 Hz stereo 192 kbit/s, `moov` in front when the system can do it. Its folder is `project/video/`, its name is `name`.
- The first sample of the sound and the picture at `cutMs` are at the same time in the output, to 10 ms. Test it with a made film that is white for one picture and a sound with one click.
- Copy the pictures and do not encode them again, when no overlay is there. A video must begin with a key frame. iPhone: begin at the key frame before `cutMs`, and `startSession(atSourceTime:)` hides the pictures before it. Android: begin at the last key frame before `cutMs`. When it is up to 300 ms before, the sound starts so much later, with silence in front. When it is further away, encode again from `cutMs` on.
- `cutMs` under 0 (the film starts later than the sound): the first picture stands from 0 on. The film ends before the sound: the last picture stays. `bad_time` when `cutMs` is under -1000 or behind the end of the film.
- An AAC encoder puts 1024 to 2112 samples of silence in front (21 to 44 ms). When the file does not say it (edit list), begin so many samples later in the sound.
- Before the start: free space for the size of the film and 50 MB more, else `disk_full`. A stop or a fault leaves no half file.
- `overlays`: `{png, x, y, w, h, turn?, from?, to?}`. The type can say more than this version needs. The page sends no list, an empty list, or one entry over the whole picture and the whole time: see "Text and stickers". A connector rejects any other list with `encode_failed`.
- With an overlay the pictures are encoded again from `cutMs` on, like "The film" and in the size of the film. The size, the times of the pictures and the rules above stay. `progress` counts this work too, and `cancel` stops it within 1 s. The space for this is 2 times the film and 50 MB.
- A start offset of the backing track is not a part of `join`: it is the `offset` of its region in the hidden song, and `export.render` writes it.

## When something happens

| Case | What happens |
|---|---|
| A call, or another app takes the sound | The core ends the take, and `state` brings its result. The page calls `stop {discard: false}` and opens the edit page with this part |
| Another app takes the camera, heat | `ended`. The page sends `record.stop` and opens the edit page |
| App to the background | The Studio connector ends the take, the camera connector ends the film by itself (`ended`, `background`) and closes the camera. The iPhone asks for background time to finish the file. The page has both when it is back. On the camera page without a film: the connector opens the same camera again when the app is back, without a call |
| Background in `join` | iPhone: background time, and when it is not enough `join` rejects with `cancelled`. Android: it goes on |
| Headphones out | The core turns the monitor off (`headphones_removed`). The page ends the take and the film, like the Studio, and keeps them |
| The disk is full | `record` needs 250 MB free (film, take, mix and video of 3 min), else `disk_full`. In a film: at 50 MB free it ends with `ended`, `disk` |
| Sound under 1 s, or no sound | The page calls `stop {discard: true}` and stays on the camera page |
| 3:00 | The page ends both. `limit` is only for a page that hangs |
| Countdown and a call | No take is there: `stop {discard: true}` |
| Home, another app, the share sheet or a file window, and back | On the edit page the film and the take stay, and the sound plays again. The page opens the camera again only from the camera page and from the pages about a permission. The connector deletes nothing by itself |
| The phone stops the sound on the edit page (headphones, Siri, an alarm) | The page plays again from the start, at most once a second |
| The app closes in a take or on the edit page | The core offers the take with `take.recovered`. The hidden track has the id `video-mix`, and the Studio knows no track with this id, so it leaves it. At the next start of the app `tidy` in `web/keep.ts` calls `drop` without `paths`. So `drop` works before `open` and asks for no permission |

The screen stays on: `turn {free: false, awake: true}` in the camera page.

## Commands of the core for the page (no work for a connector)

- `{"cmd":"clip.import","path":...,"wav":true,"name":...}`: a file of `export.render` becomes one sound. So a project of LabBand is one region on the track of the hidden song. Without `wav`: raw float32 with `rate` and `channels` from `pickAudio` and `pickFilm`. The page sends it with `engine.bring`.
- `{"cmd":"clip.drop","clips":[...]}`: deletes these sounds (`take-...`, `file-...`) at once. The page calls it after Discard and when it closes, because `clip.clean` keeps each file for a day.
- `{"cmd":"file.write","name":"export/NAME.wav","text":null}` deletes the file of `export.render`.

## The fake camera of a browser

`web/host.ts`, for tests of the page: `npm run build`, then `node scripts/drive.mjs start NAME --sound`, or any browser without sound. The hooks are in `window.__camera`:

| Hook | What it does |
|---|---|
| `allow`, `only`, `fail: {method, code}`, `end(reason)` | The answer about the camera, a phone with one camera, the next error of a method, the film ends by itself |
| `pick: {width, height, seconds, sound, cut, name}` | What `pickFilm` gives. All are optional: 720 x 1280, 3 s, with sound, not cut, "beach". `null` = the person closes the picker. It needs as long as the film is, sends `picked` and `progress`, and `cancel` stops it |
| `bring()` | A film like `pick` comes as the event `brought`: Android closed the app behind the picker |
| `joined` | The last order of `join`. `joined.overlays[0].png` is the PNG to compare with the edit page. A PNG that is not as large as the film rejects with `encode_failed` |
| `saved`, `shared` | The videos that went out |

With `--sound` the sound of an imported film is a tone of 440 Hz at -20 dBFS, and the core reads it.

# Connector contract (Capacitor plugin `Shots`)

"From Screenshots" in My Presets: a person chooses screenshots of effects, and the phone reads their text. The types are in `web/shots.ts`. The page makes the settings from the text (`web/packs/voice/fromshots.ts`).

- Nothing leaves the phone. No picture goes into a file, and `read` forgets the picture. The plugin loads nothing and opens no link.
- iPhone: `PHPickerViewController` (no permission) and Vision.
- Android: the photo picker of the phone (no permission; without a picker the files of the phone open) and ML Kit in the version that is inside the app. The modules of ML Kit that send reports to Google are not in the app. The release has no reader for x86_64, so `MainActivity` does not add the plugin there and the page does not show the button (`canRead`).

| Method | Input | Result |
|---|---|---|
| `pick` | `{most: number}` | Photo picker of the phone, only pictures. `{count}`, in the order in which the person chose them. 0 = the person closed it. Rejects with `busy` |
| `read` | `{index: number}` | `{width, height, lines, picture}`. One time for each picture. Rejects with `not_found`, `unread` |

- `lines`: `{t, x, y, w, h}` for each line of text. The place is a part of the width and of the height (0 to 1), from the left top corner. No language correction: numbers and names stay as they are.
- `picture`: a JPEG as a data address, at most 720 px wide. The page looks at the switches and the sliders in it, and shows it next to the values.

A browser (`web/host.ts`): `window.__shots` = a list with the answers of `read`. The page then shows the button there too.
