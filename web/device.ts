// What the phone says about its sound: headphones, monitoring, delay. It is not a part of the song.
import { makeStore, ui } from './store'
import { engine } from './engine'
import { isPhone, plugin, type Inputs, type State } from './studio'

export const device = makeStore({
  /** The sound runs. */
  on: false,
  /** null = the user was not asked yet. */
  mic: null as boolean | null,
  /** The user allows the microphone, but it did not start: what the phone said. */
  fault: '',
  route: '', headphones: false, bluetooth: false, speaker: false, port: '', monitor: false,
  /** The question before the person hears the microphone with Bluetooth is open (app.tsx). */
  asks: false,
  latency: { reportedMs: 0, measuredMs: null, offsetMs: 0, usedMs: 0, outMs: 0 } as State['latency'],
})
/** The microphones of the phone, and the one that the user chose ('' = the phone decides). */
export const inputs = makeStore<Inputs>({ list: [], chosen: '', channels: 1, channel: 1 })
export const lookInputs = () => (isPhone ? plugin.inputs() : Promise.resolve({ ...inputs.get(), list: [{ key: '15', name: 'Phone Microphone', kind: 'Built–in' }] })).then(r => inputs.set(r), () => { /* the list stays as it was */ })
export const chooseInput = (key: string) => (isPhone ? plugin.setInput({ key }) : Promise.resolve({ ...inputs.get(), chosen: key })).then(r => inputs.set(r), e => ui.set({ toast: say(e) }))
/** Which socket of a box LabBand hears. */
export const chooseChannel = (channel: number) => plugin.setChannel({ channel }).then(r => { inputs.set(r); if (r.channels > 1 && r.channel !== channel) ui.set({ toast: TEXT.first_channel }) }, e => ui.set({ toast: say(e) }))
/** -1 = the first two as left and right. The phone itself has no numbers on its microphones. */
export const channelName = (channel: number, phone = false) => phone ? channel < 0 ? 'Stereo' : 'Mono' : channel < 0 ? 'Stereo (1 + 2)' : channel ? `Channel ${channel}` : 'Channel 1 + 2'
/** The real instruments (packs/beats/library.ts `REAL`) that this app has, and who wants to be named for each. A browser has none. `loading`: one of them needs time to load. */
export const real = makeStore({ list: [] as { name: string; credit: string }[], loading: false })
export const LOADING = 'Loading real instruments'
/** Newest note of the microphone. Read it in an animation frame. */
export const ear = { voiced: false, sung: 0, target: 0 }

/** Texts for the codes of the core and the connector. */
const TEXT: Record<string, string> = {
  mic_denied: 'Allow the microphone in the phone settings to record',
  mic_silent: 'The microphone gives no sound. Turn on microphone access in the phone settings, or close other apps that use it',
  mic_failed: 'The microphone did not start. Close other apps that use it and try again',
  audio_failed: 'The phone did not start the sound. Close other sound apps',
  audio_not_running: 'The sound does not run. Open the app again',
  monitor_needs_headphones: 'Track monitoring has been disabled to prevent audio feedback. Plug in your headphones to enable monitoring.',
  monitor_bluetooth: 'Your headphones changed. Try again',
  not_heard: 'No beeps heard. Unplug headphones and turn the volume up, or use Advanced Settings',
  unsteady: 'The results were not steady. Find a quiet place',
  latency_again: 'Please do the test in Latency Fix again: this phone now plays the sound in another way',
  take_has_gaps: 'This recording has gaps. The phone was too slow',
  take_full: 'The phone is full. A part of the recording is not saved',
  take_unsaved: 'The phone did not save a part of the recording',
  disk_error: 'The phone did not save the file. Try again',
  nothing_to_export: 'There is nothing to export yet',
  decode_failed: 'This file does not open. Change it to MP3, WAV or M4A and try again',
  film_unread: 'This video does not open. Choose another one',
  file_unread: 'LabBand cannot get this file from the other app. Save it on the phone first and try again',
  file_long: 'This file is longer than 60 minutes. Cut it first',
  only_phone: 'This works in the app on a phone',
  busy: 'Another window is open',
  no_files: 'This phone has no window for files. Turn on the app “Files” in the phone settings',
  camera_failed: 'The camera did not start. Close other apps that use it and try again',
  no_camera: 'This phone has no other camera',
  files_denied: 'Allow storage in the phone settings to save files to Downloads',
  photos_denied: 'Allow photos in the phone settings to save the video',
  disk_full: 'The phone is full. Free some space and try again',
  sound_full: 'The phone is too full to load a real instrument. Free some space and try again',
  sound_broken: 'A real instrument did not load, so it is silent. Try again, or update LabBand',
  freeze_full: 'No room for another frozen track. Unfreeze one to make room',
  heat: 'The phone is too hot, so the recording stopped',
  film_lost: 'The video did not work. Record it again',
  bad_time: 'The video did not work. Record it again',
  take_short: 'A recording needs at least 1 second',
  film_short: 'A video needs at least 1 second',
  film_cut: 'The video is longer than 3 minutes. LabBand uses its start',
  recording: 'Stop the recording first',
  first_channel: 'This device gives LabBand only its first channel',
  encode_failed: 'The file could not be made',
  no_notes: 'No notes found in this sound',
  no_sound: 'There is no sound to mix yet',
  track_empty: 'There is no sound on this track yet',
  clip_missing: 'A sound file of this song is missing, so its part is silent',
  zip_damaged: 'This ZIP is damaged. Download it again',
  zip_locked: 'This ZIP has a password. Unpack it first',
  zip_method: 'LabBand cannot unpack this ZIP. Unpack it first',
  project_damaged: 'This project file is damaged. Export it again on the other phone',
  project_newer: 'This project comes from a newer LabBand. Update LabBand and try again',
  project_large: 'This project is too large for one file. Delete some tracks first',
  not_midi: 'This is not a MIDI file',
  midi_empty: 'This MIDI file has no notes',
  midi_file: 'This is a MIDI file. Use Import in a song to bring in its notes',
  empty_file: 'This file has no sound',
  not_found: 'The file is gone. Choose it again',
  song_gone: 'This project does not open',
  phone_full: 'The phone is full. Free some space and try again',
  too_long: 'This song is too long for so many tracks. Choose fewer tracks',
  split_failed: 'The split did not work. Try again',
  no_split: 'The split did not work. Try again',
}
export const say = (e: unknown) => {
  const x = e as { code?: string; message?: string; cmd?: string }, k = /os error 28|No (storage )?space/i.test(x?.message ?? '') ? 'phone_full' : /os error 2\b/.test(x?.message ?? '') ? 'not_found' : x?.code ?? x?.message ?? String(e)
  // "No such file" says nothing without the command that looked for it.
  faults.push([/os error/.test(x?.message ?? '') && x.cmd, k, (x?.code || k === 'not_found') && x.message !== k && x.message, k === 'mic_failed' && device.get().fault].filter(Boolean).join(': ').slice(0, 160))
  if (faults.length > 5) faults.shift()
  if (k === 'no_decoder') return `This phone cannot open ${x.message?.split(',')[0]} files. Change it to MP3, WAV or M4A first`
  return TEXT[k] ?? `Something went wrong (${k})`
}
/** The newest problems by their code, for a bug report. */
export const faults: string[] = []
/** The last split: its engine, its time and its end, for a bug report. */
export const lastSplit = { text: '' }
/** Why there is no microphone. */
export const noMic = () => new Error(device.get().fault ? 'mic_failed' : 'mic_denied')
/** The Bluetooth devices with a yes of the person. Only for this run of the app. */
const agreed = new Set<string>()
/** Most phones cannot tell Bluetooth headphones from a Bluetooth speaker, and with a speaker the microphone howls. So the person answers a question for each device first. */
export const unasked = () => { const { bluetooth, port } = device.get(); return bluetooth && !agreed.has(port) }
/** The headphones buttons and the switch in the settings. */
export function toggleMonitor() {
  const { headphones, bluetooth, speaker, monitor } = device.get()
  if (!headphones || speaker) return ui.set({ toast: TEXT.monitor_needs_headphones })
  if (!monitor && unasked()) return device.set({ asks: true })
  // It stays off when the person left the Studio in between.
  engine.monitor(!monitor).then(() => { if (device.get().monitor !== monitor) ui.set({ toast: monitor ? 'Monitoring disabled' : bluetooth ? 'Monitoring enabled. You hear yourself late with Bluetooth' : 'Monitoring enabled' }) }, e => ui.set({ toast: say(e) }))
}
/** "Turn On" under the question. A second fast tap finds it closed. */
export function agree() {
  const { asks, port } = device.get()
  if (!asks) return
  agreed.add(port)
  device.set({ asks: false })
  toggleMonitor()
}
