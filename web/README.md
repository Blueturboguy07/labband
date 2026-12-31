# Studio UI

Run `npm run dev` for the look only. The sound needs a phone or `scripts/drive.mjs --sound` (see below).

## Files

| File | Content |
|---|---|
| `theme.css` | All colors. Change `--brand` to recolor the brand parts. |
| `ui/index.tsx`, `ui/ui.css` | Shared parts: Sheet, Toggle, Slider, Knob, Menu, Toast, Ask, Dialog, ListRow, Badge |
| `ui/icons.tsx` | Our icons. Add a path, then use `<Icon name="..." />`. |
| `feel.ts` | Haptics, holds, drags, motion curves and exit motion |
| `store.ts` | `project` (the song), `ui` (what is open), `clock` (the song position), undo and redo, transport |
| `spec.ts` | Turns the song into the text that the sound core reads |
| `engine.ts` | The sound for the screens. `native.ts` is the phone version. `source()` = the song that sounds now |
| `studio.ts` | The Capacitor plugin (`contracts/CONNECTOR.md`). `host.ts` = the same plugin for tests in a browser |
| `camera.ts`, `film.ts` | The plugin `Camera` for Video Mix, and the time of picture and sound. `host.ts` has a drawn camera |
| `late.ts` | A film that Android brings after it closed LabBand behind the photo picker. It waits until Video Mix can open |
| `overlay.ts` | Texts and stickers on the film of Video Mix: one function draws them for the page and for the video |
| `device.ts` | Headphones, monitoring, delay and the texts of all sound errors |
| `keep.ts` | Saves the open song and the project list on the phone |
| `folders.ts` | The folders of the Library, in a file of their own (`folders.json`). They only list songs, so a damaged file costs no song |
| `midi.ts` | Notes of patterns, MIDI export |
| `screens/` | Arrange, Mixer, TrackView, Bottom (chip bar, transport), Settings, Create, Sheets |
| `packs/voice` | AutoPitch, effects, Voice Cleaner, Voice Changer, Harmonizer, Retune |
| `packs/beats` | Drum Machine, instruments, sampler, looper, Midi Roll, sound browser |
| `packs/edit` | Region tools, automation, lyrics, mastering, save, export, latency test |
| `packs/move` | Songs from BandLab: the page at the first start, ZIP, stems and MIDI. The sound work is in `native/core/src/bring.rs` |
| `packs/tools` | The tools of the Create page. `deck.ts` = a player with its own song |
| `routes.tsx` | Which component opens in which slot |
| `refs.ts` | `#/ref/NAME` states that stand still, for the comparison |

## Add a screen

1. For an existing slot, write a component with the props `{ close }`.
2. Set it in `routes.tsx`: `fx: slot('Effects', FxScreen)`.
3. For a new slot, add one line to `slots`. Open it with `ui.set({ slot: 'name' })`.
4. Add its reference state in `refs.ts`.
5. Compare it with the reference.

## Rules

- Change the project with `edit()` or `editTrack()`. Then undo works.
- Use `project.set()` for transport and settings that have no undo.
- Use color variables only. Do not write a hex color in a screen.
- Design size is 402 x 874 CSS px. Positions use this size and stretch with the screen.
- Give each control the same text or `aria-label` as the reference. The compare script matches by this.
- The app sells nothing. Do not add crowns, "Get" buttons or paywalls.

## Use the app like a person

    npm run build
    (cd native/core && cargo build --release --example host)
    node scripts/drive.mjs start me --sound
    node scripts/drive.mjs me 'fresh; T(Record Audio); W(1); T(Record); W(3); T(Stop); T(Rewind); T(Play); W(1); hear(1); shot(take)'

The browser is hidden, has the size of an iPhone 17 and gets real touch events. The sound core is the real one, with a made-up microphone.
All actions are in the first lines of `scripts/drive.mjs`.

## Ref routes

`#/ref/arr-three-tracks`, `#/ref/set-timesig`, and so on. See the list in `refs.ts`.
An unknown name shows the demo project.

## Compare

    npm run build
    node scripts/compare.mjs set-top trm-menu

- The script uses the installed Google Chrome, headless. Set `CHROME` for a different path.
- It writes `../compare/NAME.png` (reference on the left, ours on the right).
- It prints each element with an offset larger than 2 px, then the median and worst offset.
- Waveforms, knobs and icons are not in the XML. Check them in the picture.
