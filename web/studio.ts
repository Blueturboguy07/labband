// The link to the phone: the Capacitor plugin `Studio` (contracts/CONNECTOR.md). Only native.ts, keep.ts and midi.ts use it.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/** Comes back with every command. */
export type State = {
  recording: boolean; monitor: boolean
  /** `speaker`: a Bluetooth loudspeaker, when the phone knows it. `port` names the one device that plays: only for this run of the app, never for a report. */
  route: { name: string; headphones: boolean; bluetooth: boolean; speaker: boolean; port: string }
  latency: { reportedMs: number; measuredMs: number | null; offsetMs: number; usedMs: number; /** From the core to the loudspeaker. */ outMs: number }
  notice: string | null
}
/** 30 times a second while the sound runs. */
export type Live = {
  position: number; playing: boolean; recording: boolean; counting: number; monitor: boolean; rounds: number
  input: number; left: number; right: number
  tuner: { voiced: boolean; sung: number; target: number }
  xruns: number; callbacks: number; bufferFrames: number; fault: boolean; progress: number; /** So many times a frozen track got no finished sound. `tight`: the phone was full. */ refused?: number; tight?: boolean
  /** Real instruments that load now. `missing` goes up when a song or a note wants one that did not load; `full`: the phone was full. */ loading?: number; missing?: number; full?: boolean
  /** Only while the watched pad sounds (`pad.watch`): its note, the part 0..1 of its cut that is over, the part of one second, and a number that is new for each start. */ pad?: [number, number, number, number]
  /** Only while the picture of an effect is open (`scope.set`). */ tones?: number[]; bars?: number[]; cut?: number[]
}
type Reply<T> = { ok: true; result: T; state: State } | { ok: false; error: string }
/** `file`: its place for the core. `name`: what the user sees. */
export type Incoming = { file: string; name: string }
export type Haptic = 'hold' | 'switch'
/** `chosen`: a key of the list, or '' when the phone decides. `channels`: so many has the microphone in use, 1 = there is nothing to choose.
 *  `channel`: 1, 2 … = only this one. 0 = the first two together. -1 = stereo. `phone`: it is the microphone of the phone itself. */
export type Inputs = { list: { key: string; name: string; kind: string }[]; chosen: string; channels: number; channel: number; phone?: boolean }

export interface StudioPlugin {
  /** `mic: false` = only listen, no question for the microphone. `safe` = Audio Safe Mode. `fault` = why the microphone did not start; the song plays then too. */
  start(options: { mic: boolean; safe: boolean }): Promise<{ reply: string; mic?: boolean; fault?: string }>
  command(options: { json: string }): Promise<{ reply: string }>
  /** `track`: the sound becomes a track of the open song. The person can also choose a ZIP, a project or a MIDI file: then `files`, like `pickFiles`. Without `track` a MIDI file gives the error `midi_file`. `late`: no window, but the file of the event `late`. */
  pickAudio(options?: { track?: true; late?: true }): Promise<{ reply?: string; files?: Incoming[]; cancelled?: boolean }>
  /** Many files at once (sound, MIDI, ZIP). They are now in the folder `import` of the core. */
  pickFiles(): Promise<{ files?: Incoming[]; cancelled?: boolean }>
  /** A file of the folder `import` that the core does not read: raw numbers next to it. */
  decode(options: { file: string }): Promise<{ file: string; rate: number; channels: number; /** Of each number. Without it: 32 = floats. */ bits?: number }>
  /** Opens the share sheet. Android also writes a copy into the folder Downloads, see the event `saved`. */
  share(options: { path: string; m4a?: boolean }): Promise<void>
  /** The microphones of the phone. */
  inputs(): Promise<Inputs>
  setInput(options: { key: string }): Promise<Inputs>
  /** Belongs to the microphone in use, and stays. */
  setChannel(options: { channel: number }): Promise<Inputs>
  /** One line about the sound, for a bug report. */
  facts(): Promise<{ text: string }>
  /** Android: the media volume of the phone. 0 = nobody hears the song. */
  volume(): Promise<{ volume: number }>
  haptic(options: { kind: Haptic }): Promise<void>
  /** The song that the next Play may take behind another app and behind a dark screen, and the words of its card there. No `title` = the sound of a tool: it ends with the page. */
  card(options: { title?: string; play: string; pause: string; close: string; song: string }): Promise<void>
  /** Android: the back gesture takes no touch in this strip of the page. Parts of the height of the page, 0..1. `high: 0` = no strip. */
  strip(options: { top: number; high: number }): Promise<void>
  /** `free`: the open page has a layout for a phone on its side, so the phone may turn. Else it stays upright. `awake`: the screen of the phone does not go off. */
  turn(options: { free: boolean; awake: boolean }): Promise<void>
  addListener(event: 'live', cb: (data: { json: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'state', cb: (data: { reply: string }) => void): Promise<PluginListenerHandle>
  /** `mic: false` = only the sound came back, not the microphone. */
  addListener(event: 'stream', cb: (data: { running: boolean; reason: string; mic?: boolean }) => void): Promise<PluginListenerHandle>
  /** The song began or ended without the page: on the card of the phone, with a headset, or behind another app. `at`: its place in seconds. */
  addListener(event: 'card', cb: (data: { playing: boolean; at: number }) => void): Promise<PluginListenerHandle>
  /** iPhone: a microphone came or went. */
  addListener(event: 'inputs', cb: (data: Inputs) => void): Promise<PluginListenerHandle>
  /** Another app sent files to LabBand. */
  addListener(event: 'incoming', cb: (data: { files: Incoming[] }) => void): Promise<PluginListenerHandle>
  /** Android closed the app while the window of `pickAudio({ track })` was open. The person chose a file, and it waits. */
  addListener(event: 'late', cb: () => void): Promise<PluginListenerHandle>
  /** The person chose "Report a Bug" in the menu of the app's icon. */
  addListener(event: 'report', cb: () => void): Promise<PluginListenerHandle>
  /** Android: the person is back from the share sheet. The file is also in the folder Downloads, or `fault` says why not. */
  addListener(event: 'saved', cb: (data: { fault: string }) => void): Promise<PluginListenerHandle>
  /** The file is chosen, its import starts. */
  addListener(event: 'picked', cb: () => void): Promise<PluginListenerHandle>
  /** `decode` is at work: 0..1 of this file. On Android also the file of `pickAudio`, without a name. */
  addListener(event: 'decoding', cb: (data: { file: string; part: number }) => void): Promise<PluginListenerHandle>
}

declare global { interface Window { __core?: boolean; /** Android: a touch without the queue of the commands. False = not taken. */ studioFingers?: { touch(track: string, note: number, vel: number): boolean } } }
/** The core is there: on a phone, or in a test browser with scripts/drive.mjs --sound. */
export const isPhone = Capacitor.isNativePlatform() || !!window.__core
export const isIphone = Capacitor.getPlatform() === 'ios'
export const plugin = registerPlugin<StudioPlugin>('Studio', window.__core ? { web: () => import('./host').then(m => m.host) } : {})

export function read<T = unknown>(text: string): { result: T; state: State } {
  const reply = JSON.parse(text) as Reply<T>
  if (!reply.ok) throw new Error(reply.error)
  return reply
}
/** Work of the phone that has no answer yet: a command, an import, an export. An update waits for it (web/update.ts). */
let open = 0
const hear = new Set<() => void>()
export const work = { open: () => open, on: (f: () => void) => { hear.add(f) } }
export async function during<T>(answer: Promise<T>): Promise<T> {
  open++
  hear.forEach(f => f())
  try { return await answer } finally { open--; hear.forEach(f => f()) }
}
/** What the page says when the person is back from the share sheet and the file is in Downloads (the event `saved`, only Android). While it stands here, the sheet is open. */
export let words = ''
export const shareOut = (file: { path: string; m4a?: boolean }, say = 'File saved to Downloads') => { words = say; return plugin.share(file).catch(e => { words = ''; throw e }) }
export const back = () => { const said = words; words = ''; return said }
export async function run<T = unknown>(cmd: string, args: object = {}) {
  const { reply } = await during(plugin.command({ json: JSON.stringify({ cmd, ...args }) }))
  try { return read<T>(reply) } catch (e) { throw Object.assign(e as Error, { cmd }) }
}
