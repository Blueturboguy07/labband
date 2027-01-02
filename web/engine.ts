// The sound side of the app. The phone uses the Rust core through the Studio plugin (native.ts).
// A browser has no sound: it only runs the clock, so every screen can be tested there.
import type { Incoming } from './studio'
import type { Format } from './formats'
import type { Project, Transport } from './store'

export type Take = { clip?: string; seconds: number; /** The clock of the phone (ms) when the microphone heard the first sample, for Video Mix. null = the phone does not know it. */ firstMs?: number | null }
export type Clip = { clip: string; name: string; seconds: number }
/** Work on a part of a sound file (s). "soft": Denoise. "clean": the switches of the Voice Cleaner. "voice": another singer (native/core/src/lab.rs). */
export type Print = { from: number; to: number; quiet?: boolean; soft?: boolean; clean?: { noise: boolean; echo: boolean; tone: boolean }; voice?: Partial<Record<'semis' | 'throat' | 'air' | 'grit' | 'bright' | 'double', number>> }
/** Loudness, low, middle and high tones, distance to the peaks (dB) and width 0..1. */
export type Look = { loud: number; low: number; mid: number; high: number; punch: number; wide: number; /** The highest peak (dB). */ peak: number }
export type Listener = {
  time: (t: number) => void
  /** The count-in is over. */
  recording: () => void
  /** The phone stopped the sound (a call, the end of the disk). */
  stopped: () => void
}
export interface Sound {
  /** The song changed. */
  sync(p: Project): void
  /** A tool takes the loudspeaker, or gives it back. */
  guest?(): void
  play(at: number): void
  seek(at: number): void
  /** The next song is the same one at another speed: its place times `k` is the same sound. */
  retime(k: number): void
  /** The microphone runs. When it does not start, a message says why. */
  ready(): Promise<boolean>
  record(track: string, at: number, lead: number): Promise<void> | void
  stop(was: Transport): Promise<Take | null>
  /** Records a sound for a sampler pad. The song stands still. `false` ends it and gives the sound. */
  sample(on: boolean): Promise<Take | null>
  /** Opens the system file picker. null = the user closed it. */
  /** `archive`: with `track` the person can also choose a ZIP or a project file. */
  pick(progress: (part: number) => void, how?: { track?: true; late?: true }, archive?: (files: Incoming[]) => void): Promise<Clip | null>
  /** Loudness curve of a sound file: `rate` values each second, 0..1. `seconds`: its exact length, because the last value can be of a shorter part. */
  peaks(clip: string): Promise<{ rate: number; values: Uint8Array; seconds?: number } | null>
  /** The real top and bottom (-1..1) of `count` equal parts between two places (s) of a sound file: top, bottom, top, ... null = only `peaks` knows it. */
  ends(clip: string, from: number, to: number, count: number): Promise<Float32Array | null>
  /** A finger plays a drum, a key or a pad: `v` 0..1 = how hard, 0 = up. */
  touch(track: string, note: number, v: number): void
  /** The place in the song that the person heard at this moment (the time of an event). */
  heardAt(when: number): number
  /** Plays one drum pattern again and again, without the song. null = stop. */
  loop(track: string, pattern: number | null): void
  /** Live effects of the looper: a field with two values 0..1, or no values = off. */
  live(track: string, effect: string, x?: number, y?: number): void
  /** The picture of an effect is open: `levels.tones` shows the sound behind it. null = closed. */
  scope(track: string | null, slot?: number): void
  /** The wave of a pad is open: `levels.pad` shows where its sound is. null = closed. */
  watch(track: string | null, note?: number): void
  /** Plays a sound of the library by its clip name. null = stop. Gives its length in seconds. */
  preview(clip: string | null): Promise<number | void> | void
  /** The sound of a file at one place (s), for as long as a finger rests there. Without `file`: the finger moves. `preview(null)` ends it. */
  hand(at: number, file?: { clip: string; semis: number }): void
  /** How loud each note from C1 to C7 is at one place (s) of a file, in dB. */
  tones(clip: string, at: number, semis: number): Promise<number[]>
  /** Musical key of a track: root 0 = C. null = no notes found. `parts`: only this sound (spec.ts). */
  key(track: string, parts?: object[]): Promise<{ root: number; minor: boolean } | null>
  /** The player hears the microphone. Fails without headphones, and with Bluetooth before the yes of the person (device.ts). */
  monitor(on: boolean): Promise<void>
  /** Notes of a track with sound: start (s), length (s), MIDI number, 0..1. With `parts`: the notes of this sound (spec.ts), and their numbers have the cents that were sung. */
  notes(track: string, parts?: object[]): Promise<[number, number, number, number][]>
  /** The notes of a voice, or the hits of a drum recording as drum numbers of our kits. */
  midi(track: string): Promise<{ kind: 'drums' | 'voice'; notes: [number, number, number, number][] }>
  /** Makes a new sound file from a part of another one. `progress` 0..1. */
  print(clip: string, how: Print, progress?: (part: number) => void): Promise<{ clip: string; seconds: number; /** There is only silence, so there is no new file. */ silent?: boolean }>
  /** How a sound file sounds. */
  /** Takes a part of a sound apart. One new sound for each name; together they are the part again. `alive` false stops the work. */
  split(clip: string, how: { from: number; to: number; quiet?: boolean }, names: string[], progress: (part: number, left?: number) => void, alive: () => boolean): Promise<{ clips: string[]; seconds: number }>
  measure(clip: string): Promise<Look>
  /** Writes what the parts with `mine` sound like between two places of the song into one new file. `parts` = all sound of the track (spec.ts). A fade at an outer end is not in the file. */
  merge(parts: object[], from: number, to: number, progress?: (part: number) => void): Promise<{ clip: string; seconds: number; fadeIn: number; fadeOut: number }>
  /** How each track sounds by itself, or how all tracks sound together without the mastering. */
  mix(whole: true): Promise<Look>
  mix(whole?: false): Promise<(Look & { track: string })[]>
  /** The places (s) in a part of a sound file where something new starts, with their force 0..1. */
  hits(clip: string, from: number, to: number): Promise<[number, number][]>
  /** Mixes the song, or one track, into a file and opens the share sheet. `saved`: a project of the Library, not the open one. */
  share(name: string, format: Format, track?: string, saved?: Project): Promise<void>
  /** Mixes the song from its start to `seconds` into a file and gives its path. For Video Mix. */
  render(name: string, seconds: number, progress: (part: number) => void): Promise<string>
  /** Makes one sound of the project from such a file, and the file goes away. With `raw`: from the sound of a film (`Camera.pickFilm`), and the caller deletes the file. */
  bring(path: string, name: string, raw?: { rate: number; channels: number }): Promise<Clip>
  /** Deletes these sounds of the project and files of `render`. No song may use them. */
  forget(names: string[]): Promise<void>
  /** Plays beeps and measures the delay between loudspeaker and microphone in ms. */
  delay(): Promise<number>
  /** The delay that the user typed, or null: the number of the phone counts again. */
  setDelay(ms: number | null): Promise<void>
}

let song: () => Project = () => { throw new Error('no song') }
export const setSong = (f: () => Project) => { song = f }
let scene: Project | null = null
/** The song that sounds now: the project, or the song of a tool. */
export const source = () => scene ?? song()
/** A tool plays its own song. It hears the position. null = back to the project. */
export function stage(p: Project | null) { scene = p; sound.sync(source()) }
let to: Listener = { time() {}, recording() {}, stopped() {} }
/** Newest levels, 0..1. Screens read them in an animation frame. `round`: where the newest cycle round starts in `take`. */
export const levels = { input: 0, left: 0, right: 0, take: [] as number[], round: 0,
  /** The running take: top and bottom of each 5 ms, and where (s) its newest cycle round starts. */
  wave: [] as number[], since: 0,
  /** The sound behind the open effect: dB of 121 tones from 20 Hz to 20 kHz, 40 in each decade. */
  tones: null as number[] | null,
  /** The loudness in dB at the open effect: left and right before it, left and right behind it. And how many dB each of its bands is held down. */
  bars: null as number[] | null, cut: null as number[] | null,
  /** The sound of the pad whose wave is open: `at` (ms) the part `x` (0..1) of its cut was over, and one second takes the part `pace`. `start`: a new number is a new start. */
  pad: null as { note: number; x: number; pace: number; at: number; start: number } | null,
  /** Part of slow work that is done, 0..100. */
  done: 0 }

class Silent implements Sound {
  private shapes = new Map<string, { rate: number; values: Uint8Array }>()
  private frame = 0
  private last = 0
  private at = 0
  private from = 0
  private counting = false
  private length = 0
  private tick = (now: number) => {
    const p = source(), dt = Math.min(.25, (now - this.last) / 1000)
    this.last = now
    this.at += dt
    if (this.counting && this.at >= this.from) { this.counting = false; to.recording() }
    const bar = p.beats * (60 / p.tempo) * (4 / p.note)
    if (p.transport === 'recording' && !this.counting) this.length += dt
    if ((p.transport === 'playing' || p.transport === 'recording' && !this.counting) && p.cycle && this.at >= p.cycleTo * bar && this.at - dt < p.cycleTo * bar) { this.at = p.cycleFrom * bar; levels.round = levels.take.length }
    if (p.transport === 'recording') levels.take.push(.35 + .3 * Math.abs(Math.sin(this.at * 9)))
    levels.left = levels.right = p.transport === 'playing' ? .4 + .3 * Math.abs(Math.sin(this.at * 7)) : 0
    to.time(this.at)
    this.frame = requestAnimationFrame(this.tick)
  }
  private run(at: number) { cancelAnimationFrame(this.frame); this.at = at; this.last = performance.now(); this.frame = requestAnimationFrame(this.tick) }
  sync() {}
  touch() {}
  heardAt() { return this.at }
  loop() {}
  live() {}
  scope() {}
  watch() {}
  preview() {}
  hand() {}
  async tones() { return [] }
  play(at: number) { this.counting = false; this.run(at) }
  seek(at: number) { this.at = at }
  retime(k: number) { this.at *= k }
  async ready() { return true }
  record(_: string, at: number, lead: number) { levels.take = []; levels.round = 0; this.length = 0; this.from = at; this.counting = lead > 0; this.run(at - lead) }
  async stop(was: Transport) {
    cancelAnimationFrame(this.frame)
    levels.left = levels.right = 0
    if (was !== 'recording') return null
    const seconds = this.length, clip = `take-${this.shapes.size}`
    this.shapes.set(clip, { rate: levels.take.length / Math.max(.01, seconds), values: Uint8Array.from(levels.take, v => v * 255) })
    return { seconds, clip }
  }
  async sample(on: boolean) { if (on) { this.last = performance.now(); return null } return { clip: 'beat', seconds: (performance.now() - this.last) / 1000 } }
  async notes() { return [[0, .4, 57, .8], [.5, .4, 60, .8], [1, .4, 64, .8], [1.5, .4, 62, .8]] as [number, number, number, number][] }
  async midi() { return { kind: 'voice' as const, notes: await this.notes() } }
  async print(clip: string, how: Print, progress?: (part: number) => void) { for (let i = 1; i <= 10; i++) { await new Promise(r => setTimeout(r, 90)); progress?.(i / 10) } return { clip, seconds: how.to - how.from } }
  async merge(parts: object[], from: number, to: number, progress?: (part: number) => void) { const all = parts as { mine?: boolean; clip: string }[]; return { ...await this.print(all.find(x => x.mine)!.clip, { from, to }, progress), fadeIn: 0, fadeOut: 0 } }
  async split(clip: string, how: { from: number; to: number }, names: string[], progress: (part: number, left?: number) => void, alive: () => boolean) { for (let i = 1; i <= 20; i++) { await new Promise(r => setTimeout(r, 90)); if (!alive()) throw new Error('stopped'); progress(i / 20, (20 - i) * .09) } return { clips: names.map(() => clip), seconds: how.to - how.from } }
  async measure() { return { loud: -14, low: -20, mid: -18, high: -30, punch: 10, wide: .1, peak: -3 } }
  mix(whole: true): Promise<Look>
  mix(whole?: false): Promise<(Look & { track: string })[]>
  async mix(whole?: boolean): Promise<never> { const one = await this.measure(); await new Promise(r => setTimeout(r, 900)); return (whole ? one : source().tracks.map(t => ({ ...one, track: t.id }))) as never }
  async hits(_: string, from: number, to: number) { return Array.from({ length: 8 }, (_, i) => [from + (to - from) * i / 8, 1] as [number, number]) }
  async share() { throw new Error('only_phone') }
  async render(_: string, seconds: number, progress: (part: number) => void) { await this.print('', { from: 0, to: seconds }, progress); return 'mix.wav' }
  async bring(_: string, name: string) { return { clip: 'beat', name, seconds: 20 } }
  async forget(names: string[]) { for (const n of names) this.shapes.delete(n) }
  async delay() { await new Promise(r => setTimeout(r, 2500)); return 38 }
  async setDelay() { throw new Error('only_phone') }
  async monitor() { throw new Error('monitor_needs_headphones') }
  async key() { await new Promise(r => setTimeout(r, 1500)); return { root: 5, minor: true } }
  async pick(progress: (part: number) => void) { for (let i = 1; i <= 8; i++) { progress(i / 8); await new Promise(r => setTimeout(r, 90)) } return { clip: 'beat', name: 'beat120.wav', seconds: 20 } }
  async ends() { return null }
  async peaks(clip: string) { return this.shapes.get(clip) ?? (clip === 'beat' ? { rate: 40, values: Uint8Array.from({ length: 800 }, (_, i) => 250 * Math.exp(-(i % 20) / 6) + 3) } : null) }
}

let sound: Sound = new Silent()
export const useSound = (s: Sound) => { sound = s }
export const engine: Sound & { on: (l: Listener) => void; tell: () => Listener } = {
  on: l => { to = l; sound.guest?.() }, tell: () => to,
  sync: p => sound.sync(p), play: at => sound.play(at), seek: at => sound.seek(at), retime: k => sound.retime(k), ready: () => sound.ready(), record: (t, at, lead) => sound.record(t, at, lead), stop: was => sound.stop(was),
  sample: on => sound.sample(on), pick: (f, how, more) => sound.pick(f, how, more), peaks: c => sound.peaks(c), ends: (c, a, b, n) => sound.ends(c, a, b, n), key: (t, l) => sound.key(t, l), monitor: on => sound.monitor(on), notes: (t, l) => sound.notes(t, l), midi: t => sound.midi(t), print: (c, h, f) => sound.print(c, h, f), split: (c, h, n, f, a) => sound.split(c, h, n, f, a), merge: (l, a, b, f) => sound.merge(l, a, b, f), measure: c => sound.measure(c), mix: ((w: true) => sound.mix(w)) as Sound['mix'], hits: (c, a, b) => sound.hits(c, a, b), share: (n, m, t, p) => sound.share(n, m, t, p), render: (n, s, f) => sound.render(n, s, f), bring: (p, n, r) => sound.bring(p, n, r), forget: l => sound.forget(l), delay: () => sound.delay(), setDelay: ms => sound.setDelay(ms),
  touch: (t, n, v) => sound.touch(t, n, v), heardAt: when => sound.heardAt(when), loop: (t, n) => sound.loop(t, n), preview: n => sound.preview(n), hand: (at, file) => sound.hand(at, file), tones: (c, at, semis) => sound.tones(c, at, semis), live: (t, e, x, y) => sound.live(t, e, x, y), scope: (t, slot) => sound.scope(t, slot), watch: (t, note) => sound.watch(t, note),
}
