// The beat tracks: what they hold and how their parts get into the song. The settings live in Track.data, so undo and save cover them.
import { addTrack, barSeconds, beatSeconds, carve, clock, edit, editRegion, freshId, lastTake, makeStore, placeRegion, project, seek, ui, type Note, type Project, type Region, type Track } from '../../store'
import { engine, levels } from '../../engine'

const data = <T,>(t: Track, base: T): T => ({ ...base, ...t.data as Partial<T> })
/** `quiet` changes make no undo step (octave, keyboard layout). */
export function setData(id: string, patch: Record<string, unknown>, quiet = false) {
  const tracks = project.get().tracks.map(t => t.id === id ? { ...t, data: { ...t.data, ...patch } } : t)
  if (quiet) project.set({ tracks }); else edit({ tracks })
}

// Drum machine: eight patterns, eight rows. A pattern bar always has 16 steps of 1/16, also in 3/4.
export const LETTERS = [...'ABCDEFGH']
export const STEPS = 16
/** A row holds one character for each step: 0 = off, 1..z = how hard (base 36). */
export type Pattern = { bars: number; rows: string[] }
export type Drums = { kit: string; swing: number; sounds: number[]; patterns: Pattern[] }
export const HIT = 'q'
export const force = (c: string) => parseInt(c, 36) / 35
export const strength = (v: number) => Math.max(1, Math.min(35, Math.round(v * 35))).toString(36)
const OFF = '0'.repeat(STEPS), blank: Pattern = { bars: 1, rows: Array(8).fill(OFF) }
const DRUMS: Drums = { kit: '808', swing: 0, sounds: [10, 8, 6, 9, 7, 2, 5, 0], patterns: Array(8).fill(blank) }
export const drums = (t: Track): Drums => data(t, DRUMS)
export const DRUM_NAMES = ['Kick', 'Rim', 'Snare', 'Clap', 'Snare 2', 'Low Tom', 'Closed Hat', 'Mid Tom', 'Open Hat', 'Percussion', 'Cymbal', 'Cowbell']
export const isEmpty = (p: Pattern) => p.rows.every(r => !/[^0]/.test(r))
export const stepSeconds = (p: Pick<Project, 'tempo'>) => 15 / p.tempo
export const patternSeconds = (p: Pick<Project, 'tempo'>, x: Pattern) => x.bars * STEPS * stepSeconds(p)
export const setPattern = (t: Track, n: number, patch: Partial<Pattern>) => setData(t.id, { patterns: drums(t).patterns.map((p, i) => i === n ? { ...p, ...patch } : p) })
export const clearPattern = (t: Track, n: number) => setPattern(t, n, { rows: drums(t).patterns[n].rows.map(r => '0'.repeat(r.length)) })
/** More bars repeat what is there. */
export const setBars = (t: Track, n: number, bars: number) => { const p = drums(t).patterns[n]; setPattern(t, n, { bars, rows: p.rows.map(r => r.repeat(Math.ceil(bars / p.bars)).slice(0, bars * STEPS)) }) }
/** Patterns with steps, or with a place in the song. */
export const usedPatterns = (t: Track) => { const d = drums(t); return LETTERS.map((_, i) => i).filter(i => !isEmpty(d.patterns[i]) || t.regions.some(r => r.pattern === i)) }

/** What the panel of a drum track shows. The letter stays when the panel closes. */
export const drumView = makeStore<{ letter: Record<string, number>; copied: Pattern | null; loop: { track: string; from: number } | null }>({ letter: {}, copied: null, loop: null })
export const letterOf = (id: string) => drumView.get().letter[id] ?? 0
export function pickLetter(id: string, n: number) {
  drumView.set({ letter: { ...drumView.get().letter, [id]: n } })
  if (drumView.get().loop) { drumView.set({ loop: { track: id, from: performance.now() } }); engine.loop(id, n) }
}
/** Plays one pattern again and again. The song does not move. */
export function loopPattern(t: Track | null) {
  if (!t && !drumView.get().loop) return
  drumView.set({ loop: t && { track: t.id, from: performance.now() } })
  engine.loop(t?.id ?? '', t ? letterOf(t.id) : null)
}

/** Puts a pattern into the song at the playhead. It cuts what is there. The playhead goes to its end. */
export function insertPattern(t: Track, n: number) {
  const p = project.get(), start = clock.get(), dur = patternSeconds(p, drums(t).patterns[n])
  placeRegion(t.id, { id: freshId(), start, dur, wave: 'silent', pattern: n })
  seek(start + dur)
  ui.set({ toast: `Pattern ${LETTERS[n]} added to arrangement` })
}
const nextLetter = (t: Track) => { const used = usedPatterns(t); return LETTERS.findIndex((_, i) => !used.includes(i)) }
/** "New Pattern": the next free letter goes into the song (or into the chosen region) and its grid opens. */
export function newPattern(t: Track, region?: string) {
  const n = nextLetter(t)
  if (n < 0) return void ui.set({ slot: null, toast: 'All 8 patterns are in use' })
  if (region) editRegion(region, { pattern: n })
  else insertPattern(t, n)
  openPattern(t, n)
}
export function openPattern(t: Track, n: number) { pickLetter(t.id, n); project.set({ selectedTrack: t.id }); ui.set({ slot: 'drumMachine', trackView: null, panel: null }) }
/** The "+" of the transport on a drum track. */
export const addPattern = (t: Track) => { if (ui.get().slot === 'drumMachine') insertPattern(t, letterOf(t.id)); else ui.set({ slot: 'insertPattern', mixer: false, trackView: null }) }

const lines = (bars: number, rows: Record<number, string>): Pattern => ({ bars, rows: Array.from({ length: 8 }, (_, i) => (rows[i] ?? '').replace(/ /g, '').replace(/x/g, HIT).replace(/-/g, '0').padEnd(bars * STEPS, '0')) })
/** Rows from the top: cymbal, open hat, closed hat, percussion, mid tom, snare, low tom, kick. x = normal, h = soft, z = hard. */
export const STARTERS: { name: string; tempo: number; swing: number; a: Pattern; b: Pattern }[] = [
  { name: 'Basic', tempo: 120, swing: 0,
    a: lines(1, { 1: '-x', 2: 'x-x-x-x-x-x-x-x-', 5: '----x-------x', 7: 'x------xx-x---x' }),
    b: lines(1, { 2: 'x-x-x-x-x-x-x-x-', 4: '-------x', 5: '----x-------x', 6: '--x', 7: 'x-------x------x' }) },
  { name: 'Dusk Trap', tempo: 150, swing: 15,
    a: lines(4, { 0: 'x', 1: '---------------- ------------x--- ---------------- --------------x-', 2: 'x-x-x-x-x-x-x-x- x-x-xhxhx-x-x-x- x-x-x-x-x-x-x-x- x-x-x-x-xhhxhhxh', 3: '---------------- ----------x--x-- ---------------- ------x---x-----', 5: '--------x------- --------x------- --------x------- --------x-----h-', 7: 'x-----x--------- --x-------x----- x-----x------x-- ----------x-----' }),
    b: lines(4, { 0: 'x', 1: '------x--------- ---------------- ------x--------- ------------x---', 2: 'x-x-x---x-xhxhx- x-x-x-x-xxx-x-x- x-x-x---x-xhxhx- xhxhxhxhx---x-x-', 5: '--------x------- --------x-----x- --------x------- --------x---h-h-', 6: '---------------- ---------------- ---------------- ------------x-x-', 7: 'x--x------x----- x-----x--------- x--x------x----- x-----x---x-----' }) },
  { name: 'Classic House', tempo: 125, swing: 8,
    a: lines(2, { 1: '--x---x---x---x- --x---x---x---x-', 2: 'h--hh--hh--hh--h h--hh--hh--hh-hh', 3: '---x------x----- ---x------x--x--', 5: '----x-------x--- ----x-------x---', 7: 'x---x---x---x--- x---x---x---x---' }),
    b: lines(2, { 0: 'x', 1: '--x---x---x---x- --x---x---x---x-', 2: 'hhhhhhhhhhhhhhhh hhhhhhhhhhhhhhhh', 3: 'x--x--x---x-x--- x--x--x---x-x---', 5: '----x-------x--h ----x-------x-xx', 7: 'x---x---x---x--- x---x---x-------' }) },
  { name: 'Break Beat', tempo: 130, swing: 0,
    a: lines(2, { 0: 'x', 2: 'x-x-x-x-x-x-x-x- x-x-x-x-x-x-x-x-', 5: '----x--h-h--x--h ----x--h-h----x-', 7: 'x-x-------xx---- x-x-------x-----' }),
    b: lines(2, { 1: '--------------x- ---------------- ', 2: 'x-x-x-x-x-x-x--- x-x-x-x-x-x-x-x-', 5: '----x--h-h--x-xh -h--x--h-h--xhxh', 6: '---------------- ----------x-x---', 7: 'x-x-------x----- --x-------x---x-' }) },
  { name: 'Lofi Jam', tempo: 85, swing: 35,
    a: lines(2, { 2: 'x-h-x-h-x-h-x-h- x-h-x-h-x-h-xhh-', 3: '-------h-------- -------h------h-', 5: '----x-------x--- ----x-------x--h', 7: 'x------h--x----- x------h--x-h---' }),
    b: lines(2, { 1: '--------------h- --------------h-', 2: 'x-h-x-h-x-h-x--- x-h-x-h-x-h-x---', 4: '---------------- ----------h-----', 5: '----x--h----x--- ----x--h-h--x---', 7: 'x-----x---x----- x-----x--x-----h' }) },
]
/** A starter fills the patterns A and B, sets the swing, and puts A (4 bars) and then B (4 bars) at the start of the song. */
export function useStarter(t: Track, n: number) {
  const s = STARTERS[n], p = project.get(), bar = barSeconds(p)
  if (!s) return
  const make = (x: Pattern, i: number): Region => ({ id: freshId(), start: i * 4 * bar, dur: patternSeconds(p, x), wave: 'silent', pattern: i, ...(x.bars < 4 ? { loop: 4 } : {}) })
  const both = [make(s.a, 0), make(s.b, 1)]
  edit({ tracks: p.tracks.map(x => x.id !== t.id ? x : { ...x, data: { ...x.data, swing: s.swing, patterns: DRUMS.patterns.map((q, i) => i === 0 ? s.a : i === 1 ? s.b : q) }, regions: [...carve(x.regions, 0, 8 * bar), ...both] }) })
  project.set({ selectedRegion: null })
  pickLetter(t.id, 0)
}
export const newDrums = () => { addTrack('Drum Machine', 'drums', { data: { ...DRUMS } }); ui.set({ screen: 'studio', slot: 'drumMachine', trackView: null, mixer: false }) }

// Notes: a finger on a key or pad sounds at once. While the song records, it is also written down, at the place that the person heard when the finger came down.
const down = new Map<string, Note>()
/** Beats from the start of the recording. In a later round of the cycle, a place before that start counts too. */
const heardBeat = (when: number) => Math.max(levels.round ? -Infinity : 0, engine.heardAt(when) - lastTake.start) / beatSeconds(project.get())
export function touchNote(t: Track, m: number, v: number, when = performance.now()) {
  engine.touch(t.id, m, v)
  const k = `${t.id}:${m}`, rec = project.get().transport === 'recording' && lastTake.track === t.id, at = () => heardBeat(when)
  // The same key again, without an "up" between: the note before ends here.
  const n = down.get(k)
  down.delete(k)
  // The cycle went around while the key was down: the note goes to the end of the cycle (0, see `stop`).
  if (n) { const end = at(); n.d = end < n.t && levels.round ? 0 : Math.max(.05, end - n.t) }
  if (v > 0 && rec) { const next = { t: at(), d: 0, m, v }; lastTake.notes.push(next); down.set(k, next) }
}
/** How hard a finger plays, with the Velocity slider (Settings). At its left end a fifth is left, so each note still sounds. A MIDI keyboard tells its own velocity. */
export const byHand = (v: number) => { const { hard, settings } = project.get(); return settings.velocity ? v * (.2 + .8 * hard) : v }
/** The two wheels of a keyboard as the core knows them (`WHEELS` in native/core/src/synth.rs): a note below all keys, and its place + 2. 0 = up, so at rest. */
export const wheelTouch = (k: 0 | 1, v: number): [note: number, vel: number] => [-1 - k, 2 + v]
/** A wheel moves. `k`: 0 = pitch bend, `v` -1..1; 1 = modulation, `v` 0..1. While the song records, its way is written down, one place each 10 ms. */
export function touchWheel(t: Track, k: 0 | 1, v: number, when = performance.now()) {
  engine.touch(t.id, ...wheelTouch(k, v))
  if (project.get().transport !== 'recording' || lastTake.track !== t.id) return
  const x = +heardBeat(when).toFixed(4), own = lastTake.wheels.filter(w => w.k === k), last = own.at(-1), next = { t: x, k, v: +v.toFixed(4) }
  if (last && Math.abs(x - last.t) * beatSeconds(project.get()) < .01) { last.v = next.v; return }
  // In a cycle the newest round counts: it takes the older turns away on its way.
  if (last && x > last.t) lastTake.wheels = lastTake.wheels.filter(w => w.k !== k || w.t <= last.t || w.t > x)
  lastTake.wheels.push(next)
}

// Virtual instrument
export type Keys = { inst: string; key: string; scale: string; oct: number; mode: 'keys' | 'grid' | 'smart'; /** The knobs of the instrument (DIALS). */ dials?: number[]; /** The General MIDI program that an imported track came with, until the person takes another instrument. */ gm?: number; /** The key and the scale from before the real kit. */ kept?: [key: string, scale: string] }
const KEYS: Keys = { inst: 'Studio Grand', key: 'C', scale: 'Chromatic', oct: 3, mode: 'keys' }
export const keys = (t: Track): Keys => data(t, KEYS)
export const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const SCALES: Record<string, number[]> = { Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], Major: [0, 2, 4, 5, 7, 9, 11], Minor: [0, 2, 3, 5, 7, 8, 10], 'Major Pentatonic': [0, 2, 4, 7, 9], 'Minor Pentatonic': [0, 3, 5, 7, 10], Blues: [0, 3, 5, 6, 7, 10] }
export const noteName = (m: number) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`
export const LOW = 21, HIGH = 108
/** The plain waves: at the start they are only the wave. */
const WAVE: [string, number][] = [['Cutoff', 1], ['Resonance', 0], ['Attack', 0], ['Release', .2], ['Detune', 0]]
/** The drum kit of the real instruments. On keys and pads each note is its drum of a MIDI file. */
export const REAL_KIT = 'Real Drum Kit'
/** The real instruments: recordings in the app (native/sounds; the core has the same names, native/core/src/sampler.rs). The lists show those that this app has: `real` in device.ts. */
export const REAL: [string, string][] = [['Real Grand Piano', 'Piano'], ['Real Upright Piano', 'Piano'], ['Real Electric Piano', 'Piano'], ['Real Organ', 'Organ'], ['Real Electric Bass', 'Bass'], ['Real Nylon Guitar', 'Guitar'], ['Real Steel Guitar', 'Guitar'], ['Real Electric Guitar', 'Guitar'], ['Real Violins', 'Strings'], ['Real Cellos', 'Strings'], ['Real Solo Violin', 'Strings'], ['Real Pizzicato', 'Strings'], ['Real Harp', 'Strings'], ['Real Trumpet', 'Brass'], ['Real French Horn', 'Brass'], ['Real Trombone', 'Brass'], ['Real Flute', 'Woodwinds'], ['Real Saxophone', 'Woodwinds'], ['Real Choir', 'Choir'], [REAL_KIT, 'Drum Kit']]
/** Its drums from note 36 on. */
export const REAL_PADS = ['Kick', 'Rim', 'Snare', 'Clap', 'Snare 2', 'Low Tom', 'Closed Hat', 'Low Tom 2', 'Pedal Hat', 'Mid Tom', 'Open Hat', 'Mid Tom 2', 'High Tom', 'Crash', 'High Tom 2', 'Ride', 'China', 'Ride Bell', 'Tambourine', 'Splash', 'Cowbell', 'Crash 2', 'Kick 2', 'Ride 2']
/** The drum of a pad. The recordings have no note 58, so its pad has the second kick, 35. */
export const padNote = (m: number) => m === 58 ? 35 : m
/** The kit has a drum for this note. For another one it would play the next drum, so no pad and no key has it. */
export const isDrum = (m: number) => m >= 35 && m <= 59 && m !== 58
/** The knobs of the other real instruments. The core starts with the same numbers (`REAL_DIALS` in synth.rs). */
const REAL_DIALS: [string, number][] = [['Tone', 1], ['Attack', 0], ['Release', .5]]
/** The instruments with knobs, and where the knobs start. native/core/src/synth.rs `dialed` gives them their sound. */
export const DIALS: Record<string, [string, number][]> = {
  'Glass 808': [['Air', .35], ['Attack', 0], ['Release', .57], ['Glide', .43]], 'Radio Code': [['Noise', 1], ['Tone', .83], ['Release', 0], ['Glide', 0]],
  'Suspended 5th': [['Tone', .8], ['Swell', .17], ['Mod Amount', 1], ['Mod Speed', .67]], 'Rewind Bass': [['Tone', .31], ['Dirt', 0], ['Speed', .31], ['Glide', 0]],
  Sine: WAVE, Triangle: WAVE, Square: WAVE, Saw: WAVE,
  ...Object.fromEntries(REAL.filter(r => r[0] !== REAL_KIT).map(r => [r[0], REAL_DIALS])),
}
const OCTAVES: [RegExp, number][] = [[/808|Rewind|Sub Drop/, 1], [/Bass|Cello|Real (Trombone|Drum)/, 2], [/Code|5th|Lead|Saw|Square|Sine|Triangle|Violin|Real (Trumpet|Flute)/, 4]]
/** A new instrument brings its knobs, and the keyboard goes to its octave. The real kit has pads with the names of its drums; after it the keys come back, with the key and the scale from before. `was`: what the track had. */
export const instData = (inst: string, was: Partial<Keys> = {}): Partial<Keys> & { inst: string } => ({ inst, gm: undefined, dials: DIALS[inst]?.map(d => d[1]), oct: OCTAVES.find(([x]) => x.test(inst))?.[1] ?? 3, ...inst === REAL_KIT ? { mode: 'grid', key: 'C', scale: 'Chromatic', kept: was.inst === REAL_KIT ? was.kept : was.key && was.scale ? [was.key, was.scale] : undefined } : was.inst === REAL_KIT ? { mode: 'keys', kept: undefined, ...was.kept && { key: was.kept[0], scale: was.kept[1] } } : {} })
export const keysData = (inst: string): Keys => ({ ...KEYS, ...instData(inst) })
export const newKeys = (inst: string) => { addTrack('Instrument', 'instrument', { data: keysData(inst) }); ui.set({ screen: 'studio', slot: 'virtualInstruments', trackView: null, mixer: false }) }

// Sampler
export type Pad = { name: string; clip?: string; voice?: number; start: number; end: number; trig: 'Gate' | 'One–Shot' | 'Loop'; group: string; color: number; knobs: number[]; /** One bit for each knob that has the way of BandLab (dials.ts). A pad from before 0.1.19 has none, so its song keeps its sound; a knob gets its bit when somebody turns it. */ law?: number; reversed?: boolean; loud?: boolean; range?: [number, number] }
export type Sampler = { kit: string | null; /** The kit comes from My Kits. A ready kit can have the same name. */ own?: boolean; edited: boolean; pads: (Pad | null)[] }
/** Knobs: volume, pan, pitch, attack, release, tone. */
export const KNOBS = [.7, .5, .5, 0, .195, .5]
export const newPad = (name: string, more: Partial<Pad> = {}): Pad => ({ name, start: 0, end: 1, trig: 'Gate', group: 'None', color: 0, knobs: KNOBS, law: 63, ...more })
export const sampler = (t: Track): Sampler => data(t, { kit: null, edited: false, pads: Array(16).fill(null) } as Sampler)
const KIT_COLORS = [2, 2, 2, 2, 1, 1, 1, 2, 3, 3, 0, 0, 1, 1, 1, 1]
/** The pads of a ready kit play drum and synth voices of our own sound code. */
export const kitPads = (): Pad[] => KIT_COLORS.map((color, i) => newPad(['Kick', 'Rim', 'Snare', 'Clap', 'Chop 1', 'Chop 2', 'Chop 3', 'Bell', 'Closed Hat', 'Open Hat', 'Cymbal', 'Percussion', 'Stab C', 'Stab F', 'Stab G', 'Stab A'][i], { voice: i, color, trig: 'One–Shot' }))
export const newSampler = () => { addTrack('Sampler', 'sampler', { data: {} }); ui.set({ screen: 'studio', slot: 'sampler', trackView: null, mixer: false }) }
/** A changed kit shows "(edited)". */
export const setPad = (t: Track, i: number, patch: Partial<Pad> | null) => { const s = sampler(t); setData(t.id, { edited: !!s.kit, pads: s.pads.map((p, k) => k !== i ? p : patch && { ...(p ?? newPad('Sample')), ...patch }) }) }

// Looper
export const loopPack = (t: Track) => data(t, { pack: 'Afrostep Pocket' }).pack
export const newLooper = (pack: string) => { addTrack('Looper', 'looper', { data: { pack } }); ui.set({ screen: 'studio', slot: 'looper', trackView: null, mixer: false }) }
