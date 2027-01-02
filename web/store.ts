// The song (what you can undo), the view state, and the clock. Sound comes from engine.ts.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { engine, levels, setSong } from './engine'
import { rewindTo, silent, withCopy } from './rules'
export { dbText, faderDb } from './rules'

export type Wave = 'silent' | 'beat' | 'melody' | 'loud'
export type Note = { t: number; d: number; m: number; v: number }   // beats from the region start, beats, MIDI number, 0..1
/** A wheel of a MIDI keyboard moved. `k`: 0 = pitch bend, `v` -1..1; 1 = modulation, `v` 0..1. */
export type Wheel = { t: number; k: 0 | 1; v: number }
/** One recording of a part. `offset`: where the part starts in the sound file (below 0 = before the file starts). */
export type Layer = Pick<Region, 'offset' | 'len' | 'gain' | 'tunes' | 'denoised'> & { clip: string }
export type Region = { id: string; start: number; dur: number; wave: Wave
  /** Sound file, where the region starts in it (s) and its full length (s). Regions of the reference pictures have none. */
  clip?: string; offset?: number; len?: number
  notes?: Note[]; pattern?: number; wheels?: Wheel[]
  gain?: number; fadeIn?: number; fadeOut?: number; transpose?: number; shift?: number; speed?: number; loop?: number; reversed?: boolean; denoised?: boolean; take?: boolean
  /** All recordings of this part, the used one too. `used` is its place in the list. */
  takes?: Layer[]; used?: number
  /** Retune: parts of the sound file (from s, to s) that are moved by semitones. */
  tunes?: [from: number, to: number, semis: number][]
  /** A merged sound: the first and the last part in it (as in spec.ts) when a region next to them goes on in the same recording. */
  edge?: { of: string; head?: object; tail?: object } }
export type Point = [time: number, value: number]
export type Link = { uid: number; name: string; on: boolean; vals: Record<string, number | string>; /** Points of its settings, by their names in `vals`. The value is the place of the slider 0..1. */ auto?: Record<string, Point[]>; /** A reverb from before version 0.1.9, one of three compressors from before 0.1.17 or of eight others from before 0.1.18 (keep.ts). It keeps its sound until the user takes it out. */ old?: true }
/** AutoPitch of one track. When it is off, the effect and the knob keep their place. */
export type Pitch = { tab: number; effect: string; on: boolean; knob: number; keyRoot: string; scale: string; harmony: number; algo: string; /** Custom scale: '1' = free to use, from C to B. */ notes?: string; /** Tuned before version 0.1.25 (keep.ts): a low Intensity is quick and corrects a part. It stays until the user takes another Intensity or style. 2: the style Natural from 0.1.25 to 0.1.30, which was as hard as Classic. */ old?: true | 2 }
export type Track = { id: string; name: string; kind: string; color: number; muted: boolean; solo: boolean; vol: number; pan: number; fx: string | null; collapsed: boolean; frozen: boolean; regions: Region[]; auto?: { volume?: Point[]; pan?: Point[]; blend?: Point[] }
  /** `preset` is the loaded effect preset, `fx` the name that the track shows ("Custom" after a change). */
  pitch?: Pitch; preset?: string | null; chain?: Link[]; blend?: number
  /** Own effects that a tap on the tile "Custom" took off. The next tap brings them back; every other chain takes their place. */
  aside?: { preset: string | null; chain: Link[] }
  /** Settings of an instrument, drum machine, sampler or looper track. */
  data?: Record<string, unknown> }
/** The undoable part. */
export type Doc = { tracks: Track[]; tempo: number; beats: number; note: number; key: string }
export type Transport = 'stopped' | 'playing' | 'countin' | 'recording'
export type Project = Doc & {
  past: Doc[]; future: Doc[]
  transport: Transport
  lyrics?: string; savedTracks?: Track[]; /** The words, the tempo, the key and the master volume of the last save (keep.ts). */ savedRest?: string; name?: string; mastering?: string; masterMix?: { eq: [number, number, number] | null; level: number; gain?: number; /** The style sounds as in version 0.1.15 (master-sound.ts). */ old?: true }; file?: string
  /** The song of a tool: the core changes speed and pitch while it plays. */
  live?: boolean
  countInBars: number; metronome: boolean; metVol: number; /** The place of the Velocity slider 0..1. 1 = the fingers play as hard as without it. */ hard: number; snap: boolean; cycle: boolean; cycleFrom: number; cycleTo: number
  selectedTrack: string | null; selectedRegion: string | null; master: number
  settings: { sounds: boolean; overdub: boolean; quantize: boolean; /** The keys and the pads have the Velocity slider. */ velocity: boolean; safeMode: boolean }
}
export type UI = {
  screen: 'studio' | 'settings' | 'lyrics' | 'create'
  mixer: boolean; trackView: string | null
  /** The mixer card inside an open editor. */
  mini: boolean
  sheet: null | 'new' | 'color' | 'timesig' | 'key' | 'countin' | 'language' | 'appearance' | 'sounds'
  rename: string | null; menu: string | null; menuAt?: { left: number; top: number } | null; target: string | null
  slot: string | null; toast: string | { text: string; label: string; run: () => void } | { text: string; good: true } | null; warning: boolean
  settingsScroll: number; zoom: number; createFilter: string
  /** A full page covers the studio, only the transport shows (effect chain). */
  full: boolean
  /** The page that opened the Studio. The Studio goes back to it. */
  from: string | null
  /** Sub-state of the open slot (region panel, form page). */
  panel?: string | null; clip?: Region | null; /** `kind`: the kind of its track. */ clips?: { track: string; kind?: string; region: Region }[] | null
  /** More chosen regions. A hold on a region or a box adds them. */
  also: string[]; pasteAt?: { track: string | null; x: number; y: number } | null; tip?: 'vol' | 'pan' | null
}

const same = (a: unknown, b: unknown) => {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const k = Object.keys(a), l = Object.keys(b)
  return k.length === l.length && k.every(x => Object.is((a as never)[x], (b as never)[x]))
}
export function makeStore<T extends object>(initial: T) {
  let state = initial
  const subs = new Set<() => void>()
  const on = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
  return {
    get: () => state,
    set: (patch: Partial<T>) => { state = { ...state, ...patch }; subs.forEach(f => f()) },
    on,
    /** Give `pick` and the component draws again only when the picked values change. */
    use: function use<S = T>(pick?: (s: T) => S): S {
      const last = useRef<{ v: S } | null>(null)
      return useSyncExternalStore(on, () => {
        const v = pick ? pick(state) : state as unknown as S
        if (last.current && same(last.current.v, v)) return last.current.v
        last.current = { v }
        return v
      })
    },
  }
}

/** Fader position of 0 dB. */
export const VOL0 = 10 ** (-6 / 40)
export const emptyProject: Project = {
  tracks: [], tempo: 120, beats: 4, note: 4, key: '-', past: [], future: [],
  transport: 'stopped', countInBars: 0, metronome: false, metVol: .5, hard: 1, snap: true, cycle: false, cycleFrom: 0, cycleTo: 1,
  lyrics: undefined, savedTracks: undefined, savedRest: undefined, name: undefined, mastering: undefined, masterMix: undefined, file: undefined,
  selectedTrack: null, selectedRegion: null, master: VOL0,
  settings: { sounds: true, overdub: true, quantize: false, velocity: false, safeMode: false },
}
export const emptyUI: UI = { screen: 'studio', mixer: false, mini: false, trackView: null, sheet: null, rename: null, menu: null, menuAt: null, target: null, slot: null, panel: null, clip: null, clips: null, also: [], pasteAt: null, tip: null, toast: null, warning: false, settingsScroll: 0, zoom: 1, createFilter: 'All', full: false, from: null }
/** Things of the user that belong to no project: favorites, own presets, what was used last. Kept on the phone. */
export type OwnPreset = { name: string; tab: string; text: string; chain: [name: string, vals: Link['vals'], on?: false | null, old?: true][]; mine?: boolean; tile?: number; photo?: string; /** The preset of another person of which this one is a copy. */ from?: string }
export type Shelf = { favs: string[]; presets: OwnPreset[]; recentFx: string[]; favFx: string[]; extra: Record<string, unknown>; /** The sign of a song (keep.ts). */ verbs?: 2 | 4 | 5 }
export const shelf = makeStore<Shelf>({ favs: [], presets: [], recentFx: [], favFx: [], extra: {}, verbs: 5 })
export const project = makeStore<Project>(emptyProject)
export const ui = makeStore<UI>(emptyUI)
// The extra chosen regions belong to the main one.
{ let was: string | null = null; project.on(() => { const now = project.get().selectedRegion; if (now === was) return; was = now; if (ui.get().also.length) ui.set({ also: [] }) }) }
setSong(project.get)

/** The song position in seconds. It changes 60 times a second, so it is not a part of the project store. */
let now = 0
const listeners = new Set<(t: number) => void>()
export const clock = {
  get: () => now,
  set: (t: number) => { if (t !== now) { now = t; listeners.forEach(f => f(t)) } },
  on: (f: (t: number) => void) => { listeners.add(f); f(now); return () => { listeners.delete(f) } },
}
/** Draws again only when the picked value changes, for example the bar number. */
export const useClock = <T extends string | number | boolean>(pick: (t: number) => T): T =>
  useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f) } }, () => pick(now))

let serial = 0
export const freshId = () => `${Date.now().toString(36)}${(serial++).toString(36)}`
export const track = (id: string, name: string, color: number, regions: Region[] = [], extra: Partial<Track> = {}): Track =>
  ({ id, name, kind: 'voice', color, muted: false, solo: false, vol: VOL0, pan: .5, fx: null, collapsed: false, frozen: false, regions, ...extra })

/** dB to fader position, see faderDb. */
export const dbFader = (db: number) => Math.min(1, 10 ** ((db - 6) / 40))

type Time = Pick<Doc, 'tempo' | 'beats' | 'note'>
export const beatSeconds = (p: Time) => (60 / p.tempo) * (4 / p.note)
export const barSeconds = (p: Time) => p.beats * beatSeconds(p)
export const songEnd = (p: Pick<Doc, 'tracks' | 'tempo' | 'beats' | 'note'>) => Math.max(0, ...p.tracks.flatMap(t => t.regions.map(r => r.start + (r.loop && r.loop > 0 ? loopSeconds(p, r) : r.dur))))
/** The end of the last track that a person can hear: as long is a file of the whole mix. A muted track, or one that is silent because another track is solo, does not make it longer. When all are silent, it is the end of the song. */
export const heardEnd = (p: Parameters<typeof songEnd>[0]) => songEnd({ ...p, tracks: p.tracks.filter(t => !silent(t, p.tracks)) }) || songEnd(p)
/** The longest song. A loop "until next" with nothing after it goes on to here. Such a loop does not make the export longer (songEnd). */
const LONGEST = 900
/** The loop whose end is under the finger. Its copies lie over the next region; when the finger goes up, they cut it. */
export const pulled = { id: '' }
/** How far a region cuts the others when it gets a new place or a new loop. A loop "until next" cuts nothing. */
export const reach = (p: Time, r: Region) => r.loop && r.loop > 0 ? Math.max(r.dur, r.loop * barSeconds(p)) : r.dur
/** Length with the loop copies. -1 = to the next region or to the longest song. A copy never covers the next region. */
export function loopSeconds(p: Pick<Doc, 'tracks' | 'tempo' | 'beats' | 'note'>, r: Region): number {
  if (!r.loop) return r.dur
  if (pulled.id === r.id) return reach(p, r)
  const own = p.tracks.find(t => t.regions.some(q => q.id === r.id))?.regions ?? [], next = Math.min(...own.filter(q => q.start > r.start + .001).map(q => q.start)) - r.start
  if (r.loop > 0) return Math.max(r.dur, Math.min(next, r.loop * barSeconds(p), r.dur * COPIES))
  return Math.max(r.dur, Math.min(Number.isFinite(next) ? next : LONGEST - r.start, r.dur * COPIES))
}

const doc = ({ tracks, tempo, beats, note, key }: Doc): Doc => ({ tracks, tempo, beats, note, key })
// One drag is one undo step: while a finger is down, only the first change adds a step. Two hands at the same time make one step together.
/** How many fingers change something. */
let held = 0, stepped = false
const less = () => { held = Math.max(0, held - 1) }
export const gesture = { start() { if (!held++) stepped = false }, end: less, /** The next change belongs to the last step. */ join() { held++; stepped = true },
  /** Takes back what the finger changed, as if it never came down. */
  drop() { const { past } = project.get(); if (held && stepped) project.set({ ...past.at(-1), past: past.slice(0, -1) }); stepped = false; less() },
  /** The first finger comes down: nothing is held any more, also when the phone lost the end of an old finger. */ clear() { held = 0 } }
/** The song counts in beats: with a new tempo every region keeps its bars, and sound is stretched to fit. */
function retime(tracks: Track[], k: number): Track[] {
  const moved = (auto: Record<string, Point[] | undefined>) => Object.fromEntries(Object.entries(auto).map(([n, l]) => [n, l?.map(([t, v]): Point => [t * k, v]) ?? []]))
  const later = (chain: Link[]) => chain.map(l => l.auto ? { ...l, auto: moved(l.auto) } : l)
  return tracks.map(t => ({ ...t, ...(t.auto ? { auto: moved(t.auto) } : {}), ...(t.chain?.some(l => l.auto) ? { chain: later(t.chain) } : {}), ...(t.aside ? { aside: { ...t.aside, chain: later(t.aside.chain) } } : {}),
    regions: t.regions.map(r => ({ ...r, start: r.start * k, dur: r.dur * k, ...(r.fadeIn ? { fadeIn: r.fadeIn * k } : {}), ...(r.fadeOut ? { fadeOut: r.fadeOut * k } : {}), ...(r.clip || r.len !== undefined ? { speed: (r.speed ?? 1) / k } : {}) })) }))
}
/** The playhead keeps its bar too. The core gets the new place together with the song of the new tempo: a place that came alone was seconds old when the song was ready, and the sound went back to it. A take does not move. */
const follow = (from: number, to: number) => { if (from !== to) { const at = clock.get() * from / to; clock.set(at); if (/recording|countin/.test(project.get().transport)) engine.seek(at); else engine.retime(from / to) } }
/** A frozen track plays its finished sound (native/core/src/print.rs). Only things that are not in this sound can change. */
const LOOSE = new Set(['name', 'color', 'muted', 'solo', 'vol', 'pan', 'collapsed', 'frozen', 'auto'])
const alike = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const locked = (old: Track[], next: Track[]) => old.some(t => {
  const n = t.frozen && next.find(x => x.id === t.id)
  return !!n && n !== t && n.frozen && (!alike(t.auto?.blend, n.auto?.blend) || (Object.keys({ ...t, ...n }) as (keyof Track)[]).some(k => !LOOSE.has(k) && !alike(t[k], n[k])))
})
export const FROZEN = 'Unfreeze the track to edit it'
/** Every undoable change goes through here. */
export function edit(patch: Partial<Doc>) {
  const p = project.get()
  // A new tempo or bar changes the whole song, so a frozen track goes with it.
  if (patch.tracks && !patch.tempo && !patch.beats && !patch.note && locked(p.tracks, patch.tracks)) return ui.set({ toast: FROZEN })
  if (patch.tempo && patch.tempo !== p.tempo) { patch = { ...patch, tracks: retime(patch.tracks ?? p.tracks, p.tempo / patch.tempo) }; follow(p.tempo, patch.tempo!) }
  project.set({ ...patch, past: held && stepped ? p.past : [...p.past.slice(-99), doc(p)], future: [] })
  stepped = true
}
/** The song takes the tempo of a sound, and the tracks keep their speed. The tempo goes first: a tempo that comes later, or in the same step, stretches them. */
export function takeTempo(tempo: number, tracks = project.get().tracks) {
  gesture.start(); edit({ tempo }); edit({ tracks }); gesture.end()
}
const settle = () => {
  const p = project.get()
  project.set({
    selectedTrack: p.tracks.some(t => t.id === p.selectedTrack) ? p.selectedTrack : p.tracks.at(-1)?.id ?? null,
    selectedRegion: p.tracks.some(t => t.regions.some(r => r.id === p.selectedRegion)) ? p.selectedRegion : null,
  })
}
/** An open panel has its own undo: it goes back only to the state in which the panel opened. */
export const scope = makeStore<{ past?: Doc; future?: Doc }>({})
export function useUndoScope() {
  useLayoutEffect(() => {
    const was = scope.get(), p = project.get()
    scope.set({ past: p.past.at(-1), future: p.future[0] })
    return () => scope.set({ past: undefined, future: undefined, ...was })
  }, [])
}
export const canUndo = (p: Project) => p.past.length > 0 && p.past.at(-1) !== scope.get().past
export const canRedo = (p: Project) => p.future.length > 0 && p.future[0] !== scope.get().future
/** Some steps also bring back the chosen regions: which ones a state of the song had. */
const chosen = new WeakMap<Doc, string[]>()
const chosenNow = () => { const m = project.get().selectedRegion; return m ? [m, ...ui.get().also] : [] }
export const pick = ([main, ...also]: string[]) => { project.set({ selectedRegion: main ?? null }); ui.set({ also }) }
/** After an edit: these regions are chosen now. Undo chooses the regions of before again. */
export function choose(ids: string[], before: string[]) { const was = project.get().past.at(-1); if (was) chosen.set(was, before); pick(ids) }
/** The step goes to the other list. */
const step = (from: Doc, to: Doc) => { const ids = chosen.get(from); if (ids) chosen.set(to, chosenNow()); return ids }
export function undo() {
  const p = project.get(), last = p.past.at(-1)
  if (!last || !canUndo(p)) return
  follow(p.tempo, last.tempo)
  const here = doc(p), ids = step(last, here)
  project.set({ ...last, past: p.past.slice(0, -1), future: [here, ...p.future] })
  settle()
  if (ids) pick(ids)
}
export function redo() {
  const p = project.get(), next = p.future[0]
  if (!next || !canRedo(p)) return
  follow(p.tempo, next.tempo)
  const here = doc(p), ids = step(next, here)
  project.set({ ...next, past: [...p.past, here], future: p.future.slice(1) })
  settle()
  if (ids) pick(ids)
}

export const editTrack = (id: string, patch: Partial<Track>) => edit({ tracks: project.get().tracks.map(t => t.id === id ? { ...t, ...patch } : t) })
export function addTrack(name: string, kind: string, extra: Partial<Track> = {}) {
  const p = project.get(), id = freshId()
  edit({ tracks: [...p.tracks, track(id, name, nextColor(), [], { kind, ...extra })] })
  project.set({ selectedTrack: id, selectedRegion: null })
  return id
}
/** The colors of web/theme.css that a person can choose: the seven of BandLab, and ours after them. A new track takes one of the seven. */
export const TRACK_COLORS = Array.from({ length: 21 }, (_, i) => i + 1)
/** Colors go on over all projects of one app run: 1, 1, 2, 3, 4, 5, 6, 7, 1... like the reference. */
let made = 0
export const nextColor = () => (Math.max(1, made++) - 1) % 7 + 1
export const countTracks = (n: number) => { made = Math.max(made, n) }
export function duplicateTrack(id: string) {
  const { tracks, selectedTrack } = project.get(), t = tracks.find(x => x.id === id), copy = freshId()
  if (!t) return
  edit({ tracks: withCopy(tracks, id, selectedTrack, { id: copy, color: nextColor(), regions: t.regions.map(r => ({ ...r, id: freshId() })) }) })
  project.set({ selectedTrack: copy, selectedRegion: null })
}
/** The page of one track opens: only its own regions stay chosen. Its tools must not change a region that nobody sees. */
export function chooseOnly(trackId: string) {
  const own = project.get().tracks.find(t => t.id === trackId)?.regions.map(r => r.id) ?? [], main = project.get().selectedRegion
  if (main && !own.includes(main)) return project.set({ selectedRegion: null })
  if (ui.get().also.some(r => !own.includes(r))) ui.set({ also: ui.get().also.filter(r => own.includes(r)) })
}
export function moveTrack(id: string, by: number) {
  const t = [...project.get().tracks]
  const i = t.findIndex(x => x.id === id), j = i + by
  if (i < 0 || j < 0 || j >= t.length) return
  t.splice(j, 0, ...t.splice(i, 1))
  edit({ tracks: t })
}

export const regionOf = (p: Doc, id: string | null) => p.tracks.flatMap(t => t.regions).find(r => r.id === id)
export const editRegion = (id: string, patch: Partial<Region>) => edit({ tracks: withRegion(project.get().tracks, id, patch) })
/** One change for many regions = one undo step. */
export const editRegions = (ids: string[], patch: Partial<Region>) => edit({ tracks: project.get().tracks.map(t => t.regions.some(r => ids.includes(r.id)) ? { ...t, regions: t.regions.map(r => ids.includes(r.id) ? { ...r, ...patch } : r) } : t) })
export const withRegion = (tracks: Track[], id: string, patch: Partial<Region>) => tracks.map(t => t.regions.some(r => r.id === id) ? { ...t, regions: t.regions.map(r => r.id === id ? { ...r, ...patch } : r) } : t)
const SHORT = .05
/** The shortest region (s). A plosive has 5 to 40 ms, and a person cuts it out to make it quiet. Notes and patterns keep the old limit. */
export const shortest = (r: Region) => r.clip ? .005 : SHORT
/** No loop has more copies: as many as a region of 50 ms in the longest song. */
const COPIES = 18_000
/** The other recordings move with the start of the region. */
const takesBy = (r: Region, d: number) => r.takes?.map(t => ({ ...t, offset: (t.offset ?? 0) + d }))
const layer = (r: Partial<Region>): Layer => ({ clip: r.clip!, offset: r.offset ?? 0, len: r.len, gain: r.gain, tunes: r.tunes, denoised: r.denoised })
/** All recordings of a region with the newest settings of the used one. */
export const takesOf = (r: Region): Layer[] => r.takes?.map((t, i) => i === r.used ? layer(r) : t) ?? (r.clip ? [layer(r)] : [])
const HEARD = .3
const heard = (t: Layer, dur: number) => Math.min(dur, (t.len ?? 0) - t.offset!) - Math.max(0, -t.offset!) >= HEARD
const alikeTake = (a: Layer, b: Layer) => a.clip === b.clip && Math.abs(a.offset! - b.offset!) < .01
/** The recordings under a time range. A new recording there keeps them as takes. */
function takesUnder(regions: Region[], from: number, dur: number): Layer[] {
  const out: Layer[] = []
  for (const r of regions) {
    if (!r.clip || r.reversed || (r.speed ?? 1) !== 1 || Math.min(r.start + r.dur, from + dur) - Math.max(r.start, from) < HEARD) continue
    for (const t of takesOf(r).map(t => ({ ...t, offset: t.offset! + from - r.start }))) if (heard(t, dur) && !out.some(o => alikeTake(o, t))) out.push(t)
  }
  return out
}
export const pickTake = (id: string, i: number) => { const r = regionOf(project.get(), id), t = r?.takes?.[i]; if (r && t && i !== r.used) editRegion(id, { ...layer(t), takes: takesOf(r), used: i }) }
/** Removes one recording. When it is the used one, the newest other one takes its place. */
export function dropTake(id: string, i: number) {
  const r = regionOf(project.get(), id)
  if (!r?.takes || r.takes.length < 2) return
  const left = takesOf(r).filter((_, k) => k !== i), used = i === r.used ? left.length - 1 : r.used! - (i < r.used! ? 1 : 0)
  editRegion(id, { ...(i === r.used ? layer(left[used]) : {}), ...(left.length > 1 ? { takes: left, used } : { takes: undefined, used: undefined, take: undefined }) })
}
/** Only the recording in use stays. */
const alone = (r: Region): Region => r.takes ? { ...r, takes: undefined, used: undefined, take: undefined } : r
export const dropTakes = (id: string) => editRegion(id, { takes: undefined, used: undefined, take: undefined })
export const dropAllTakes = (track: string) => edit({ tracks: project.get().tracks.map(t => t.id === track ? { ...t, regions: t.regions.map(alone) } : t) })
/** The same turns of the wheels, `by` beats later. A turn before the start of a region stays: it says where the wheel stands at the start. */
const later = (list: Wheel[] | undefined, by: number) => (list ?? []).map(w => ({ ...w, t: w.t + by }))
/** The part of a region between two song times. The sound stays where it is. */
export function part(r: Region, from: number, to: number): Region {
  const a = Math.max(0, from - r.start), b = Math.max(0, r.start + r.dur - to), k = r.speed ?? 1
  return { ...r, start: r.start + a, dur: r.dur - a - b, offset: (r.offset ?? 0) + (r.reversed ? b : a) * k, takes: takesBy(r, (r.reversed ? b : a) * k), fadeIn: a ? 0 : r.fadeIn, fadeOut: b ? 0 : r.fadeOut,
    notes: r.notes?.map(n => ({ ...n, t: n.t - a / beatSeconds(project.get()) })).filter(n => n.t > -.01), ...(r.wheels && { wheels: later(r.wheels, -a / beatSeconds(project.get())) }) }
}
/** Moves one end of a region. It cannot go past the end of its sound. */
export function trim(r: Region, end: 'start' | 'end', d: number, least: number): Region {
  const k = r.speed ?? 1, off = (r.offset ?? 0) / k, left = r.len === undefined ? r.notes ? Infinity : 0 : (r.len - (r.offset ?? 0)) / k - r.dur
  const before = r.reversed ? left : r.notes ? Infinity : off, after = r.reversed ? off : left
  if (end === 'end') { const add = Math.min(after, Math.max(least - r.dur, d)); return { ...r, dur: r.dur + add, offset: r.reversed ? (r.offset ?? 0) - add * k : r.offset, takes: r.reversed ? takesBy(r, -add * k) : r.takes } }
  const cut = Math.max(-r.start, -before, Math.min(r.dur - least, d))
  return { ...r, start: r.start + cut, dur: r.dur - cut, offset: r.reversed ? r.offset : (r.offset ?? 0) + cut * k, takes: r.reversed ? r.takes : takesBy(r, cut * k), notes: r.notes?.map(n => ({ ...n, t: n.t - cut / beatSeconds(project.get()) })), ...(r.wheels && { wheels: later(r.wheels, -cut / beatSeconds(project.get())) }) }
}
/** Slice can cut this region at `at`, also in a copy of its loop. The reference app never cuts a drum pattern. */
export const cuts = (p: Pick<Doc, 'tracks' | 'tempo' | 'beats' | 'note'>, r: Region, at: number) => r.pattern === undefined && at > r.start + shortest(r) && at < r.start + loopSeconds(p, r) - shortest(r)
/** Slice: all these regions at one place, in one undo step. Then the right parts are chosen, and the regions that the place does not touch stay whole and chosen. */
export function sliceRegions(ids: string[], at: number) {
  const p = project.get(), now = new Map(ids.map(id => [id, [id]]))
  const slice = (r: Region): Region[] => {
    if (!ids.includes(r.id) || !cuts(p, r, at)) return [r]
    // A loop gives up to three parts: before the place, the end of this copy, and the copies after it. Next to the seam of two copies the cut is at the seam.
    const seam = r.start + Math.round((at - r.start) / r.dur) * r.dur, to = Math.abs(at - seam) > shortest(r) ? at : seam
    const parts = r.loop ? carve([r], to, to, shortest(r)) : [part(r, r.start, at), { ...part(r, at, r.start + r.dur), id: freshId() }]
    now.set(r.id, parts.slice(1).map(q => q.id))
    return parts
  }
  edit({ tracks: p.tracks.map(t => t.regions.some(r => ids.includes(r.id)) ? { ...t, regions: t.regions.flatMap(slice) } : t) })
  choose([...now.values()].flat(), ids)
}
/** Takes a time range out of a track. Used when a recording or a pasted region covers old ones. What is left of an old one goes away when it is shorter than `least`: 50 ms, and less for a short piece. */
export const carve = (regions: Region[], from: number, to: number, least?: number) => regions.flatMap(r => {
  const SHORT = least ?? Math.max(shortest(r), Math.min(.05, r.dur / 10))
  const p = project.get(), bar = barSeconds(p), whole = r.loop ? loopSeconds(p, r) : r.dur, end = r.start + whole
  if (r.start >= to - .001 || end <= from + .001) return [r]
  // The copies of a loop that are not covered stay.
  const copies = (c: Region, long: number): Region[] => long <= SHORT ? [] : long < r.dur - .001 ? [{ ...part(c, c.start, c.start + long), loop: undefined }] : [{ ...c, loop: long > r.dur + .001 ? long / bar : undefined }]
  const next = r.start + Math.ceil((to - r.start) / r.dur - .001) * r.dur
  return [
    ...(from - r.start > SHORT ? copies(r, from - r.start) : []),
    ...(to > r.start && next < end + r.dur && next - to > SHORT && end - to > SHORT ? [{ ...part({ ...r, start: next - r.dur }, to, Math.min(next, end)), id: freshId(), loop: undefined }] : []),
    ...(next < end ? copies({ ...r, start: next, id: freshId() }, end - next).map(c => r.loop === -1 && c.loop ? { ...c, loop: -1 } : c) : []),
  ]
})
export function placeRegion(trackId: string, r: Region) {
  const p = project.get()
  edit({ tracks: p.tracks.map(t => t.id === trackId ? { ...t, regions: [...carve(t.regions, r.start, r.start + reach(p, r)), r] } : t) })
  project.set({ selectedTrack: trackId, selectedRegion: r.id })
}
export const removeRegion = (...ids: string[]) => {
  edit({ tracks: project.get().tracks.map(t => t.regions.some(r => ids.includes(r.id)) ? { ...t, regions: t.regions.filter(r => !ids.includes(r.id)) } : t) })
  project.set({ selectedRegion: null })
}

/** A take never gets lost: a track that somebody froze while it recorded plays live again. */
const thaw = (t: Track) => { if (t.frozen) editTrack(t.id, { frozen: false }) }
/** A recording of notes. With overdub it joins the note regions that it touches. */
function placeNotes(t: Track, r: Region, join: boolean) {
  thaw(t)
  const own = join ? t.regions.filter(q => q.notes && !q.loop && q.start < r.start + r.dur - .001 && q.start + q.dur > r.start + .001) : []
  if (!own.length) return placeRegion(t.id, r)
  const beat = beatSeconds(project.get()), all = [...own, r], start = Math.min(...all.map(q => q.start)), end = Math.max(...all.map(q => q.start + q.dur))
  // Hidden notes (before the start or after the end of a cut region) stay out.
  const notes = all.flatMap(q => q.notes!.filter(n => n.t > -.01 && n.t * beat < q.dur - .001).map(n => ({ ...n, t: n.t + (q.start - start) / beat }))).sort((x, y) => x.t - y.t)
  // The new turns of a wheel take the place of the old ones from the first to the last.
  const fresh = r.wheels ?? [], span = [0, 1].map(k => { const t = fresh.filter(w => w.k === k).map(w => w.t + (r.start - start) / beat); return [Math.min(...t), Math.max(...t)] })
  const wheels = [...own.flatMap(q => later(q.wheels, (q.start - start) / beat)).filter(w => w.t < span[w.k][0] || w.t > span[w.k][1]), ...later(fresh, (r.start - start) / beat)].sort((x, y) => x.t - y.t)
  const one = { ...own[0], start, dur: end - start, notes, ...(wheels.length && { wheels }) }
  edit({ tracks: project.get().tracks.map(x => x.id === t.id ? { ...x, regions: [...x.regions.filter(q => !own.includes(q)), one] } : x) })
  project.set({ selectedTrack: t.id, selectedRegion: one.id })
}

// Transport
/** The start mark: where Play or Record was pressed last. */
let playFrom = 0, tapped = -1e9
export const unmark = () => { playFrom = 0; tapped = -1e9 }
export const lastTake = { start: 0, track: null as string | null, notes: [] as Note[], wheels: [] as Wheel[] }
/** These tracks record notes, not sound. */
const NOTES: Record<string, string> = { instrument: 'virtualInstruments', sampler: 'sampler', looper: 'looper' }
/** The pad that records now. With the lock closed it goes on without the finger. */
export const taping = makeStore<{ pad: number; from: number; locked: boolean; near: boolean } | { pad: -1 }>({ pad: -1 })
export function play() {
  const p = project.get()
  if (p.transport !== 'stopped') return
  // The core refuses to play now, and the stop after that would take the sound away from the pad.
  if (taping.get().pad >= 0) return ui.set({ toast: 'Stop the recording first' })
  playFrom = now
  tapped = -1e9
  // The tools of a region go away. The region stays chosen. An open panel (volume, pitch) stays: you hear its change.
  const u = ui.get()
  if (u.slot === 'regionToolbar' && (!u.panel || u.panel === 'menu' || u.panel === 'paste')) ui.set({ slot: null, panel: null })
  project.set({ transport: 'playing' })
  engine.play(now)
}
export function seek(t: number) {
  const at = Math.max(0, t)
  clock.set(at)
  engine.seek(at)
}
export function rewind(line: number, at = performance.now()) {
  const p = project.get(), to = rewindTo(playFrom, p.snap ? line : 0, p.transport === 'playing', now, at - tapped)
  tapped = at
  if (!to) playFrom = 0
  seek(to)
}
let arming = false
/** The last recording of this app run, for a bug report. */
export let lastRecorded: { seconds: number; clip?: string; notes: boolean; track: string; start: number } | null = null
export async function record() {
  const p = project.get()
  if (!p.tracks.length || p.transport !== 'stopped' || arming) return
  const id = p.selectedTrack ?? p.tracks[0].id, lead = p.countInBars * barSeconds(p)
  if (p.tracks.find(t => t.id === id)?.frozen) return ui.set({ toast: FROZEN })
  const panel = NOTES[p.tracks.find(t => t.id === id)!.kind] ?? null
  // The red button shows when the microphone runs. Before, a microphone that did not start looked like a recording that stands still.
  if (!panel) {
    arming = true
    const on = await engine.ready().finally(() => { arming = false }), q = project.get()
    if (!on || q.transport !== 'stopped' || !q.tracks.some(t => t.id === id)) return
  }
  Object.assign(lastTake, { start: now, track: id, notes: [], wheels: [] })
  playFrom = now
  // A singer reads the lyrics during the take (report 6242933d). An instrument needs its own page.
  const reads = !panel && [ui.get().screen, ui.get().slot].includes('lyrics')
  ui.set(reads ? { trackView: null, mixer: false } : { trackView: panel ? null : id, slot: panel, screen: 'studio', mixer: false })
  project.set({ transport: lead ? 'countin' : 'recording', selectedTrack: id, selectedRegion: null })
  await engine.record(id, now, lead)
}
/** Puts a recording on its track. The recordings under it and the other rounds stay as its takes. */
function placeTake(t: Track, r: Region, rounds: number[] = []) {
  thaw(t)
  const own = rounds.map(offset => layer({ clip: r.clip, offset, len: r.len })).filter(k => heard(k, r.dur))
  const all = r.clip ? [...takesUnder(t.regions, r.start, r.dur), ...own.length ? own : [layer(r)]] : []
  placeRegion(t.id, all.length > 1 ? { ...r, take: true, takes: all, used: Math.max(0, all.findIndex(k => alikeTake(k, layer(r)))) } : r)
}
/** A recording of sound that ended, from `start` on. Also one that comes back after the app closed. */
export function endTake(target: Track, clip: string | undefined, start: number, dur: number, p = project.get()) {
  // With the cycle on, the recording goes around. The last full round is the region, all rounds are takes.
  const bar = barSeconds(p), a = p.cycleFrom * bar, long = (p.cycleTo - p.cycleFrom) * bar, first = a + long - start
  if (p.cycle && start < a + long && dur > first + .05) {
    const rounds = Math.floor((dur - first) / long + .02), whole = rounds > 0 || first >= long * .98
    return placeTake(target, { id: freshId(), start: a, dur: whole ? long : dur - first, wave: 'silent', clip, len: dur, offset: rounds > 0 ? first + (rounds - 1) * long : whole ? first - long : first }, Array.from({ length: rounds + 2 }, (_, k) => first + (k - 1) * long))
  }
  placeTake(target, { id: freshId(), start, dur, wave: 'silent', clip, len: dur, offset: 0 })
}
export async function stop() {
  const p = project.get(), was = p.transport
  if (was === 'stopped') return
  const at = now
  project.set({ transport: 'stopped' })
  ui.set({ warning: false })
  const take = await engine.stop(was)
  if (was === 'countin') return clock.set(lastTake.start)
  if (was !== 'recording' || !lastTake.track) return
  const dur = take?.seconds ?? (levels.round ? barSeconds(p) : at - lastTake.start)
  const target = project.get().tracks.find(t => t.id === lastTake.track)
  lastRecorded = { seconds: dur, clip: take?.clip, notes: !!NOTES[target?.kind ?? ''], track: lastTake.track, start: lastTake.start }
  if (dur < .1 || !target) return
  const bar = barSeconds(p), a = p.cycleFrom * bar, long = (p.cycleTo - p.cycleFrom) * bar
  if (NOTES[target.kind]) {
    const beat = beatSeconds(p), q = (t: number) => p.settings.quantize ? Math.round(t * 4) / 4 : t, round = p.cycle && lastTake.start < a + long && levels.round > 0
    // In a cycle all rounds play together, from the start of the cycle.
    const start = round ? a : lastTake.start, len = round ? long : dur, shift = (lastTake.start - start) / beat
    const notes = lastTake.notes.map(n => ({ ...n, t: q(n.t + shift), d: n.d || Math.max(.05, len / beat - n.t - shift) })).filter(n => n.t > -.01)
    return placeNotes(target, { id: freshId(), start, dur: len, wave: 'silent', notes, ...(lastTake.wheels.length && { wheels: later(lastTake.wheels, shift) }) }, p.settings.overdub)
  }
  if (!take) return
  endTake(target, take.clip, lastTake.start, dur, p)
  if (take.clip && dur >= 1) quietTake(take.clip)
}
/** One short line after a take that is almost silent: no sample of it is as high as -42 dB (2 of 255 in the picture of the sound). A voice or an instrument near the phone is 15 dB and more above that. */
async function quietTake(clip: string) {
  // Only zeros: the recording has said why (`mic_silent` in native.ts).
  if (levels.take.length >= 30 && !levels.take.some(x => x > 0)) return
  let shape = null
  try { shape = await engine.peaks(clip) } catch { return }
  if (shape?.values.length && shape.values.every(v => v < 2)) ui.set({ toast: 'That take is almost silent. Check the microphone.' })
}
engine.on({
  time: t => clock.set(t),
  recording: () => { if (project.get().transport === 'countin') project.set({ transport: 'recording' }) },
  stopped: () => { if (project.get().transport !== 'stopped') stop() },
})
