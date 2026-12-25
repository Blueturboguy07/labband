// The sound side of the app. The phone uses the Rust core through the Studio plugin (native.ts).
// A browser has no sound: it only runs the clock, so every screen can be tested there.
import type { Project, Transport } from './store'

export type Take = { clip?: string; seconds: number }
export type Clip = { clip: string; name: string; seconds: number }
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
  play(at: number): void
  seek(at: number): void
  record(track: string, at: number, lead: number): Promise<void> | void
  stop(was: Transport): Promise<Take | null>
  /** Records a sound for a sampler pad. The song stands still. `false` ends it and gives the sound. */
  sample(on: boolean): Promise<Take | null>
  /** Opens the system file picker. null = the user closed it. */
  pick(progress: (part: number) => void): Promise<Clip | null>
  /** Loudness curve of a sound file: `rate` values each second, 0..1. */
  peaks(clip: string): Promise<{ rate: number; values: Uint8Array } | null>
  /** A finger plays a drum, a key or a pad: `v` 0..1 = how hard, 0 = up. */
  touch(track: string, note: number, v: number): void
  /** Plays one drum pattern again and again, without the song. null = stop. */
  loop(track: string, pattern: number | null): void
  /** Live effects of the looper: a field with two values 0..1, or no values = off. */
  live(track: string, effect: string, x?: number, y?: number): void
  /** Plays a sound of the library by its clip name. null = stop. Gives its length in seconds. */
  preview(clip: string | null): Promise<number | void> | void
  /** Musical key of a track: root 0 = C. null = no notes found. */
  key(track: string): Promise<{ root: number; minor: boolean } | null>
  /** The player hears the microphone. Fails without wired headphones. */
  monitor(on: boolean): Promise<void>
  /** Notes of a track with sound: start (s), length (s), MIDI number, 0..1. */
  notes(track: string): Promise<[number, number, number, number][]>
  /** Mixes the song, or one track, into a file and opens the share sheet. */
  share(name: string, m4a: boolean, track?: string): Promise<void>
  /** Plays beeps and measures the delay between loudspeaker and microphone in ms. */
  delay(): Promise<number>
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
export const levels = { input: 0, left: 0, right: 0, take: [] as number[], round: 0 }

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
  loop() {}
  live() {}
  preview() {}
  play(at: number) { this.counting = false; this.run(at) }
  seek(at: number) { this.at = at }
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
  async share() { throw new Error('only_phone') }
  async delay() { await new Promise(r => setTimeout(r, 2500)); return 38 }
  async monitor() { throw new Error('monitor_needs_headphones') }
  async key() { await new Promise(r => setTimeout(r, 1500)); return { root: 5, minor: true } }
  async pick(progress: (part: number) => void) { for (let i = 1; i <= 8; i++) { progress(i / 8); await new Promise(r => setTimeout(r, 90)) } return { clip: 'beat', name: 'beat120.wav', seconds: 20 } }
  async peaks(clip: string) { return this.shapes.get(clip) ?? (clip === 'beat' ? { rate: 40, values: Uint8Array.from({ length: 800 }, (_, i) => 250 * Math.exp(-(i % 20) / 6) + 3) } : null) }
}

let sound: Sound = new Silent()
export const useSound = (s: Sound) => { sound = s }
export const engine: Sound & { on: (l: Listener) => void; tell: () => Listener } = {
  on: l => { to = l }, tell: () => to,
  sync: p => sound.sync(p), play: at => sound.play(at), seek: at => sound.seek(at), record: (t, at, lead) => sound.record(t, at, lead), stop: was => sound.stop(was),
  sample: on => sound.sample(on), pick: f => sound.pick(f), peaks: c => sound.peaks(c), key: t => sound.key(t), monitor: on => sound.monitor(on), notes: t => sound.notes(t), share: (n, m, t) => sound.share(n, m, t), delay: () => sound.delay(),
  touch: (t, n, v) => sound.touch(t, n, v), loop: (t, n) => sound.loop(t, n), preview: n => sound.preview(n), live: (t, e, x, y) => sound.live(t, e, x, y),
}
