# Connector contract (Capacitor plugin `Studio`)

The Swift and the Kotlin connector give the same plugin. The core owns the sound files and all sound work. The web side owns the project.
The C interface of the core is `native/core/include/studio_core.h`. The commands are in `native/core/src/control.rs`.

## Methods

| Method | Input | Result |
|---|---|---|
| `start` | `{mic: boolean, safe: boolean}` | Opens the audio stream, sends `route.set`, starts the live timer. With `mic: true` it asks for the microphone. Returns `{reply, mic, fault}`: `reply` is the text of `state.get`, `mic` says if the app can record. When the user says no, or the microphone does not start, the stream plays on and `mic` is false. `fault` (Android) says why the microphone did not start, else it is empty. `safe` (Android) = Audio Safe Mode: the plain mixer with large buffers. Safe to call again: it restarts a stopped stream. Rejects with `audio_failed` |
| `command` | `{json: string}` | `{reply: string}` = the exact text from `sc_command`. The first command creates the core in `<app private files>/project`, also before `start` |
| `pickAudio` | none | System file picker (audio, or a video with sound). Decodes to raw interleaved float32 little-endian at the file's own rate in a temp file, runs `clip.import` `{path, rate, channels, name}`, deletes the temp file. Returns `{reply}`, or `{cancelled: true}`. Rejects with `decode_failed` or `busy` |
| `pickFiles` | none | System file picker for many files at once: sound, video with sound, MIDI, ZIP. Copies them into `<project>/import/`. Returns `{files: [{file: "import/<own name>", name: "<name that the user knows>"}]}` or `{cancelled: true}`. Rejects with `disk_error` or `busy` |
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
| `incoming` | `{files}` like `pickFiles` | Another app sent files to LabBand. The event waits until the web side listens |
| `report` | `{}` | The person chose "Report a Bug" in the menu of the app's icon. The event waits until the web side listens |

On Android the back button runs `window.studioBack()`. When it returns false, the app goes to the back.

On Android, `window.studioFingers.touch(track, note, vel)` brings a finger on a pad to the core (`sc_touch`) without the queue. False = not taken, then the page sends `live.touch`.

## Core commands that a connector sends

- `{"cmd":"route.set","name":"<port type + name>","headphones":bool,"bluetooth":bool,"latencyMs":n}`: at start and at each route change. `headphones` is true for wired and USB headsets and for Bluetooth output. `latencyMs` is the best round-trip number that the phone reports (input + output + buffers). `outMs` is its part from the core to the loudspeaker.
- `{"cmd":"record.stop"}`: at an interruption, or when the stream dies during a take. Then send `state`. Its result is `{clip, seconds, firstMs}` of the saved take, or null. `firstMs`: see "The clock" in the part about the plugin `Camera`.
- `{"cmd":"clip.import", ...}`: from `pickAudio`.

The web side sends the `bring.*` commands (a song from another app). They work on files in `import/`. `bring.end` deletes this folder.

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
10. Each callback says when the microphone heard its first frame (`sc_input_time`), just before `sc_process` or `sc_hear`. This is one atomic number. On Android the callback never asks the phone for a time stamp: the command queue does it before a take (`look`).

# Connector contract (Capacitor plugin `Camera`)

Video Mix: a person films, and the core records the sound over a track. The types are in `web/camera.ts`. The formula is in `web/film.ts`. `web/host.ts` has a drawn camera for a browser.

- The camera never opens the microphone, and the film has no sound track. The core records the sound, so monitoring, effects, USB input and the delay correction are the same as in the Studio.
- iPhone: `automaticallyConfiguresApplicationAudioSession = false`, and no sound input in the `AVCaptureSession`. Android: no `RECORD_AUDIO` use in the camera code, and the camera feature is `required="false"`.
- The camera view and the encoder are native. All buttons, the countdown and all texts are in the web page.
- Films and videos are in `<app private files>/project/video/`. No backup takes them. The core does not know this folder.
- All methods go through one serial queue, but `cancel` and `mark` never wait for it.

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
| `pickFilm` | `{maxSeconds: number}` | Photo picker of the phone, videos only. `{film, sound, name}` or `{cancelled: true}`. `film` is a copy in the project folder without a sound track, with `firstMs: null`. `sound` = `{path, rate, channels}`: raw float32 for the core command `clip.import`, or null for a silent film. The connector puts silence before `sound` or cuts it, so its first sample belongs to the first picture. The page deletes `sound.path` with `drop`. Rejects with `too_long`, `decode_failed`, `disk_full`, `busy` |
| `join` | `{film, cutMs, sound, name, overlays?}` | Makes the video: `{path, seconds}`. See "Join" |
| `cancel` | none | `join` stops, deletes its file and rejects with `cancelled`. Without a `join` nothing happens |
| `save` | `{path}` | Puts the video into the photos of the phone. iPhone: "add only" permission. Android 10 and later: MediaStore without a question; Android 8 and 9: the old storage permission. Rejects with `photos_denied`, `not_found`, `disk_full` |
| `share` | `{path}` | System share sheet, type `video/mp4`. Answers when the sheet is open. Rejects with `not_found` |
| `drop` | `{paths?: string[]}` | Deletes files in `project/video/` and raw sounds of `pickFilm`. Without `paths`: all of them. The page calls it at the start of Video Mix and after Discard |

`path` must be in `project/video/`, else `not_found`. `sound` of `join` must be in the project folder.

## Events

| Event | Data | When |
|---|---|---|
| `progress` | `{part: 0..1}` | During `join`, at most 10 times a second |
| `ended` | `{reason, film}` | The film ended without `stop`. `reason`: `background`, `camera` (another app or a call took it, or a fault), `disk`, `limit` (`maxSeconds`), `heat`. `film` is null when nothing good is in it |
| `picked` | none | The person chose a film, and its import starts |

## Error codes

`camera_denied`, `photos_denied`, `no_camera`, `camera_failed`, `not_open`, `busy`, `disk_full`, `disk_error`, `encode_failed`, `decode_failed`, `too_long`, `bad_time`, `not_found`, `cancelled`.

## The film

H.264 (Baseline or Main), 720 x 1280, 30 pictures in 1 s, about 4 Mbit/s and never under 2, a key frame each second, MP4. A turn flag in the file is allowed: `width` and `height` are the numbers after the turn. The film looks exactly like the picture on the page (in BandLab too): the front camera shows a mirror, so its film is a mirror. The phone stays upright. Each picture keeps the time that the camera gave it: no fixed step of 33 ms.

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

## The edit page

The film is a `<video>` element with the address `Capacitor.convertFileSrc(path)`, `muted`, `playsinline`, without controls. The sound comes from the core. Why not a second native player: effects and volumes change with `session.set`, and this never stops the clock of the song. So only the film must follow, and one rule in the page does it for both systems and for the browser. Text and stickers can lie over it as normal elements. The film has no sound track, also after an import, so a web view has no reason to touch the sound session.

- The hidden song plays in a cycle from 0 to `seconds`. `engine.heardAt(performance.now())` is the place that the person hears now (the delay to the loudspeaker is in it).
- For each picture: `follow(video.currentTime, heard, cutMs)` in `web/film.ts`. Under 15 ms beside: nothing. Up to 250 ms: the film runs up to 10 % faster or slower. More, and at each new round: a seek.
- iPhone: `play()` can fail in Low Power Mode without a touch. Call it in the tap that opens the page, and again at the next tap.

## Join

- Input: a film, a WAV file of the core (48000 Hz, stereo, 24 bit) and `cutMs`. The length of the sound is the length of the video. Output: MP4, H.264 as in the film, AAC LC 48000 Hz stereo 192 kbit/s, `moov` in front when the system can do it. Its folder is `project/video/`, its name is `name`.
- The first sample of the sound and the picture at `cutMs` are at the same time in the output, to 10 ms. Test it with a made film that is white for one picture and a sound with one click.
- Copy the pictures and do not encode them again, when no overlay is there. A video must begin with a key frame. iPhone: begin at the key frame before `cutMs`, and `startSession(atSourceTime:)` hides the pictures before it. Android: begin at the last key frame before `cutMs`. When it is up to 300 ms before, the sound starts so much later, with silence in front. When it is further away, encode again from `cutMs` on.
- `cutMs` under 0 (the film starts later than the sound): the first picture stands from 0 on. The film ends before the sound: the last picture stays. `bad_time` when `cutMs` is under -1000 or behind the end of the film.
- An AAC encoder puts 1024 to 2112 samples of silence in front (21 to 44 ms). When the file does not say it (edit list), begin so many samples later in the sound.
- Before the start: free space for the size of the film and 50 MB more, else `disk_full`. A stop or a fault leaves no half file.
- `overlays` (a later version): `{png, x, y, w, h, turn?, from?, to?}`. `png` = base64 without a head. `x`, `y` = the middle, `w`, `h` = the size, all as parts 0..1 of the picture. `turn` in degrees with the clock. `from`, `to` in s of the new video. The list goes from below to above. With an overlay the pictures are encoded again. Until then: an empty list or no list; a connector that cannot do it rejects with `encode_failed`.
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
| The app closes in a take | The core offers the take with `take.recovered`. The hidden track has the id `video-mix`, and the Studio knows no track with this id, so it leaves it. `drop` removes the film |

The screen stays on: `turn {free: false, awake: true}` in the camera page.

## Commands of the core for the page (no work for a connector)

- `{"cmd":"clip.import","path":...,"wav":true,"name":...}`: a file of `export.render` becomes one sound. So a project of LabBand is one region on the track of the hidden song. Without `wav`: raw float32 from `pickAudio` and `pickFilm`, as before.
- `{"cmd":"clip.drop","clips":[...]}`: deletes these sounds (`take-...`, `file-...`) at once. The page calls it after Discard and when it closes, because `clip.clean` keeps each file for a day.
- `{"cmd":"file.write","name":"export/NAME.wav","text":null}` deletes the file of `export.render`.
