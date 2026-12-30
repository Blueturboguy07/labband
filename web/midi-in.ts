// A MIDI keyboard (USB or Bluetooth) plays the chosen track of the open Studio, like a finger on its page. The plugin `Midi` only brings the bytes and the names (Midi.kt, MidiPlugin.swift).
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { lastTake, makeStore, project, ui, type Track } from './store'
import { sampler, touchNote, touchWheel } from './packs/beats/song'
import { engine } from './engine'
import { isPhone } from './studio'

/** `id`: the keyboard, or one of its plugs ("12/0"). `at`: the clock of the phone (ms, as Date.now) when these bytes came. */
export type Bytes = { id: string; at: number; bytes: number[] }
export interface MidiPlugin {
  /** From now on the plugin listens to all keyboards. */
  open(): Promise<{ list: { id: string; name: string }[] }>
  /** The list of the phone for Bluetooth keyboards. `found` = the person chose one. */
  bluetooth(): Promise<{ found: boolean }>
  addListener(event: 'bytes', cb: (data: { list: Bytes[] }) => void): Promise<PluginListenerHandle>
  /** A keyboard came or went. */
  addListener(event: 'keyboards', cb: (data: { list: { id: string; name: string }[] }) => void): Promise<PluginListenerHandle>
}
const plugin = registerPlugin<MidiPlugin>('Midi', typeof window !== 'undefined' && window.__core ? { web: () => import('./host').then(m => m.midi) } : {})
export const keyboards = makeStore({ list: [] as { id: string; name: string }[] })

/** Reads the bytes of one keyboard. They can stop in the middle of a message, and the next part begins there. Gives only messages with two values: notes, controllers and the bend. */
export function reader(tell: (kind: number, channel: number, a: number, b: number) => void) {
  let status = 0, first = -1
  return (bytes: ArrayLike<number>) => {
    for (const b of Array.from(bytes)) {
      // The clock and "I am here" can stand in the middle of another message.
      if (b >= 0xf8) continue
      if (b >= 0x80) { status = b < 0xf0 ? b : 0; first = -1; continue }
      // A part of a long message for one maker, or we came in late. And programs and the pressure of a channel have one value.
      if (!status || status >> 4 === 0xc || status >> 4 === 0xd) continue
      if (first < 0) { first = b; continue }
      // The status stays for the next values ("running status").
      tell(status >> 4, status & 15, first, b)
      first = -1
    }
  }
}

/** General MIDI drums, for the twelve sounds of the Drum Machine. */
const DRUM: Record<number, number> = { 35: 0, 36: 0, 37: 1, 38: 2, 39: 3, 40: 4, 41: 5, 43: 5, 42: 6, 44: 6, 45: 7, 47: 7, 48: 7, 50: 7, 46: 8, 49: 10, 51: 10, 52: 10, 55: 10, 57: 10, 59: 10, 56: 11 }
/** The note of the track for a key, or -1. The pads of the Sampler begin at C2 (36), as on most pad controllers. */
function noteOf(t: Track, m: number) {
  if (t.kind === 'instrument') return m
  if (t.kind === 'sampler') return sampler(t).pads[m - 36] ? m : -1
  if (t.kind === 'looper') return m >= 36 && m < 60 ? m : -1
  return t.kind === 'drums' ? DRUM[m] ?? -1 : -1
}
const target = () => { const p = project.get(); return ui.get().screen === 'create' ? undefined : p.tracks.find(t => t.id === p.selectedTrack) }

/** The key or the pad on the page shows that it is down. */
const lit = new Map<string, Element[]>()
function show(note: string, t: Track, m: number, on: boolean) {
  for (const e of lit.get(note) ?? []) { e.classList.remove('lit'); e.removeAttribute('data-lit') }
  lit.delete(note)
  if (!on || typeof document === 'undefined' || !document.querySelectorAll) return
  const pad = t.kind === 'sampler', all = [...document.querySelectorAll(pad ? `[data-pad="${m - 36}"]` : `.bx-inst [data-m="${m}"]`)]
  for (const e of all) if (pad) e.toggleAttribute('data-lit', true); else e.classList.add('lit')
  lit.set(note, all)
}

type Keyboard = { read: (bytes: ArrayLike<number>) => void; /** The notes that sound: where they play. `held` = the finger is still on the key. */ on: Map<string, { t: Track; m: number; held: boolean }>; /** The channels whose pedal is down. */ pedal: Set<number>
  /** Pitch bend -1..1 and modulation 0..1, and which of them the track does not know yet. */ wheel: [number, number]; moved: Set<0 | 1>; /** The time of these bytes. */ when: number }
const all = new Map<string, Keyboard>(), WHEELS = [0, 1] as const
/** The track that has the wheels now. */
let aimed: Track | undefined
const end = (k: Keyboard, id: string, key: string) => {
  const n = k.on.get(key)
  if (!n) return
  k.on.delete(key)
  show(`${id} ${key}`, n.t, n.m, false)
  // Another keyboard or another channel still holds the same note.
  for (const o of all.values()) for (const x of o.on.values()) if (x.t.id === n.t.id && x.m === n.m) return
  if (n.t.kind === 'drums') engine.touch(n.t.id, n.m, 0); else touchNote(n.t, n.m, 0, k.when)
}
/** The wheels go to the track that is chosen now. The track before gets its own back at rest. */
function aim(when = performance.now()) {
  const t = target()
  if (aimed?.id === t?.id) { aimed = t; return }
  for (const w of WHEELS) if ([...all.values()].some(k => k.wheel[w])) { if (aimed) touchWheel(aimed, w, 0, when); for (const k of all.values()) if (k.wheel[w]) k.moved.add(w) }
  aimed = t
}
function turn(k: Keyboard) {
  aim(k.when)
  // Only the voices of an instrument and of the Sampler have a pitch.
  if (aimed && ['instrument', 'sampler'].includes(aimed.kind)) for (const w of k.moved) touchWheel(aimed, w, k.wheel[w], k.when)
  k.moved.clear()
}
function keyboard(id: string): Keyboard {
  const got = all.get(id)
  if (got) return got
  const k: Keyboard = { on: new Map(), pedal: new Set(), wheel: [0, 0], moved: new Set(), when: 0, read: reader((kind, channel, a, b) => {
    const key = `${channel}:${a}`
    if (kind === 9 && b) {
      const t = target(), m = t ? noteOf(t, a) : -1
      end(k, id, key)
      // A wheel that stands somewhere since before the recording belongs to the first note of the take.
      if (project.get().transport === 'recording') for (const w of WHEELS) if (k.wheel[w] && !lastTake.wheels.some(x => x.k === w)) k.moved.add(w)
      turn(k)
      if (!t || m < 0) return
      k.on.set(key, { t, m, held: true })
      show(`${id} ${key}`, t, m, true)
      if (t.kind === 'drums') engine.touch(t.id, m, b / 127); else touchNote(t, m, b / 127, k.when)
    } else if (kind === 8 || kind === 9) {
      const n = k.on.get(key)
      if (n) { n.held = false; if (!k.pedal.has(channel)) end(k, id, key) }
    } else if (kind === 14) { const x = a + b * 128 - 8192; k.wheel[0] = x / (x < 0 ? 8192 : 8191); k.moved.add(0) }
    else if (kind === 11 && a === 1) { k.wheel[1] = b / 127; k.moved.add(1) }
    else if (kind === 11 && a === 64) {
      if (b >= 64) k.pedal.add(channel)
      else if (k.pedal.delete(channel)) for (const [x, n] of [...k.on]) if (!n.held && x.startsWith(`${channel}:`)) end(k, id, x)
    }
    // All sound off, all notes off, and the four modes behind them. 121: the pedal and the wheels go to rest.
    else if (kind === 11 && a >= 120) {
      if (a === 121) { k.pedal.delete(channel); k.wheel = [0, 0]; k.moved.add(0).add(1) }
      for (const [x, n] of [...k.on]) if (x.startsWith(`${channel}:`) && (a !== 121 || !n.held)) end(k, id, x)
    }
  }) }
  all.set(id, k)
  return k
}
/** Bytes of a keyboard. `when`: the time of an event (performance.now) when they came. */
export function play(id: string, bytes: ArrayLike<number>, when = performance.now()) {
  const k = keyboard(id)
  k.when = when
  k.read(bytes)
  // Many turns in one part: the last one counts.
  turn(k)
}
/** All notes of a keyboard end, and its pedal and wheels are at rest: it is gone, or nobody hears its keys go up. */
export function rest(id: string) {
  const k = all.get(id)
  if (!k) return
  k.when = performance.now()
  k.pedal.clear()
  for (const key of [...k.on.keys()]) end(k, id, key)
  if (k.wheel.some(x => x)) { k.wheel = [0, 0]; k.moved.add(0).add(1); turn(k) }
}
const here = (id: string, list = keyboards.get().list) => list.some(x => x.id === id.split('/')[0])
const known = (list: { id: string; name: string }[]) => {
  for (const id of [...all.keys()]) if (!here(id, list)) { rest(id); all.delete(id) }
  keyboards.set({ list })
}

/** "Bluetooth MIDI Devices": the phone shows its own list. */
export const findBluetooth = () => plugin.bluetooth().catch(e => { ui.set({ toast: e?.code === 'bluetooth_denied' ? 'Allow nearby devices in the phone settings to connect a Bluetooth keyboard' : 'Turn on Bluetooth and try again' }) })
export async function openMidi() {
  if (!isPhone) return
  await plugin.addListener('keyboards', d => known(d.list))
  // The bytes wait for this code while the page is busy, so they tell when they came.
  await plugin.addListener('bytes', d => { const now = performance.now(), clock = Date.now(); for (const x of d.list) if (here(x.id)) play(x.id, x.bytes, now - Math.max(0, Math.min(500, clock - x.at))) })
  // An iPhone tells an app behind another one nothing: a key that goes up there would hang.
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const id of all.keys()) rest(id) })
  // Another track, or the way out of the Studio.
  for (const s of [ui, project]) s.on(() => { if (aimed) aim() })
  known((await plugin.open()).list)
}
