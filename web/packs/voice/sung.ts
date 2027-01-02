// The notes of a voice for Retune: where they are, how high they were sung, and the key that they can go to.
import { engine } from '../../engine'
import { project, type Region, type Track } from '../../store'
import { pieces } from '../../spec'
import { NAMES, SCALES } from '../beats/song'

export type Cut = [from: number, to: number, semis: number]
/** One sung note: start and length in seconds of the region, and its pitch as a MIDI number with cents. */
export type Sung = [at: number, len: number, pitch: number]
/** What is known of a region until now: its notes between two places (s) in it. */
export type Known = { notes: Sung[]; from: number; to: number }
/** `root` 0 = C, `scale` = steps above it. */
export type Key = { root: number; scale: number[]; name: string }
export const MOST = 12, LEAST = .06
const speedOf = (r: Region) => r.speed ?? 1, round = (x: number) => Math.round(x * 100) / 100
/** The part of the sound file (s) that a region uses, and a place in it as song seconds. */
const range = (r: Region): [number, number] => { const a = r.offset ?? 0; return [a, a + r.dur * speedOf(r)] }
export const inSong = (r: Region, x: number) => { const [a, b] = range(r); return r.start + (r.reversed ? b - x : x - a) / speedOf(r) }
export const inFile = (r: Region, t: number) => { const [a, b] = range(r); return r.reversed ? b - (t - r.start) * speedOf(r) : a + (t - r.start) * speedOf(r) }

/** A part of a region, from one place (s) in it to another one: the same sound and nothing around it. */
export const part = (r: Region, from: number, to: number): Region => ({ ...r, start: r.start + from, dur: to - from, offset: (r.offset ?? 0) + (r.reversed ? r.dur - to : from) * speedOf(r), loop: undefined, fadeIn: undefined, fadeOut: undefined })
/** The sound of such a part as it was sung: without the moves, at the start of the time. */
const plain = (r: Region) => pieces(project.get(), { ...r, start: 0, shift: undefined, transpose: undefined, tunes: undefined, gain: Math.max(0, r.gain ?? 0) })

/** The core hears so many seconds in one piece. Between two pieces it can play, so a long take keeps nobody waiting. */
const PART = 30
const heard = new Map<string, Promise<Sung[]>>()
const listen = (id: string, r: Region, from: number): Promise<Sung[]> => {
  const to = from + PART > r.dur - .01 * PART ? r.dur : from + PART, a = Math.max(0, from - .5), sound = plain(part(r, a, Math.min(r.dur, to + 1))), name = JSON.stringify(sound), old = heard.get(name)
  if (old) return old
  if (!sound.length) return Promise.resolve([])
  // A note belongs to the piece where it starts.
  const now = engine.notes(id, sound).then(l => l.map(([at, len, m]): Sung => [a + at, len, m]).filter(n => (from === 0 || n[0] >= from) && (n[0] < to || to === r.dur)))
  if (heard.size > 99) heard.clear()
  heard.set(name, now)
  now.catch(() => heard.delete(name))
  return now
}
/** Finds the notes of these regions, first near the place `at` in the song. `tell` gets all notes that are known. */
export async function notesOf(id: string, regions: Region[], at: number, tell: (found: Map<string, Known>, first: boolean) => void, alive: () => boolean) {
  const all = regions.flatMap(r => Array.from({ length: Math.max(1, Math.ceil(r.dur / PART - .01)) }, (_, i) => ({ r, from: i * PART }))), found = new Map<string, Known>()
  const far = (x: { r: Region; from: number }) => { const a = x.r.start + x.from, b = Math.min(x.r.start + x.r.dur, a + PART); return at < a ? a - at : at > b ? at - b : 0 }
  for (const [i, { r, from }] of all.sort((x, y) => far(x) - far(y)).entries()) {
    const more = await listen(id, r, from)
    if (!alive()) return
    const was = found.get(r.id), to = from + PART > r.dur - .01 * PART ? r.dur : from + PART
    found.set(r.id, { notes: [...was?.notes ?? [], ...more].sort((x, y) => x[0] - y[0]), from: Math.min(from, was?.from ?? from), to: Math.max(to, was?.to ?? to) })
    tell(new Map(found), i === 0)
  }
}

/** A new block starts with each new note. A long rest ends the block in its middle. */
export const borders = (r: Region, notes: Sung[]) => notes.filter(n => n[0] + n[1] > .02 && n[0] < r.dur - .02).flatMap((n, i, own) => { const b = own[i - 1]; return b ? [inFile(r, r.start + (n[0] - (b[0] + b[1]) > .3 ? (n[0] + b[0] + b[1]) / 2 : n[0]))] : [] }).sort((x, y) => x - y)
/** Blocks without holes from one end of the region to the other: the saved moves, and between them the notes that were found. */
export function blocks(r: Region, found: number[]): Cut[] {
  const [a, b] = range(r), was = (r.tunes ?? []).filter(t => t[1] > a && t[0] < b), free = (x: number) => !was.some(t => t[0] - LEAST < x && t[1] + LEAST > x)
  const all = [a, ...was.flatMap(t => [t[0], t[1]]), ...found.filter(free), b].filter(x => x >= a && x <= b).sort((x, y) => x - y), some = all.filter((x, i) => i === 0 || x - all[i - 1] > .002)
  return some.slice(1).map((x, i) => [some[i], x, was.find(t => t[0] < (some[i] + x) / 2 && t[1] > (some[i] + x) / 2)?.[2] ?? 0])
}
/** The blocks that are final: at the ends of the known part, a block can still get another border. */
export const known = (r: Region, k: Known): Cut[] => blocks(r, borders(r, k.notes)).filter(c => { const [a, b] = [inSong(r, c[0]) - r.start, inSong(r, c[1]) - r.start].sort((x, y) => x - y); return (k.from === 0 || a >= k.from) && (k.to === r.dur || b <= k.to) })
/** The moves of a region with these blocks in the place of the block `c`. The other blocks stay as they are. */
export function withCuts(r: Region, c: Cut, make: (whole: Cut) => Cut[]): Cut[] {
  const mid = (c[0] + c[1]) / 2, was = r.tunes?.find(t => t[0] < mid && t[1] > mid)
  return [...(r.tunes ?? []).filter(t => t !== was), ...make(was ?? c)].sort((x, y) => x[0] - y[0])
}
/** The moves of a region after `to` gave each of these blocks a new one. null = nothing changes: a block that stays where it is gets no entry. */
export function withMoves(r: Region, list: Cut[], to: (semis: number, c: Cut) => number): Cut[] | null {
  const old = r.tunes ?? [], gone = new Set<Cut>(), put: Cut[] = []
  for (const c of list) {
    const mid = (c[0] + c[1]) / 2, was = old.find(t => t[0] < mid && t[1] > mid), [a, b, semis] = was ?? [c[0], c[1], 0], now = to(semis, c)
    if (now === semis || was && gone.has(was)) continue
    if (was) gone.add(was)
    put.push([a, b, now])
  }
  return put.length ? [...old.filter(t => !gone.has(t)), ...put].sort((x, y) => x[0] - y[0]) : null
}
/** How high a block was sung: the pitch of its longest note. null = there is no note in it, only breath or noise. */
export function pitchOf(r: Region, [from, to]: Cut, notes: Sung[]): number | null {
  const [a, b] = [inSong(r, from) - r.start, inSong(r, to) - r.start].sort((x, y) => x - y)
  let best = .02, pitch: number | null = null
  for (const [at, len, m] of notes) { const n = Math.min(b, at + len) - Math.max(a, at); if (n > best) { best = n; pitch = m + (r.transpose ?? 0) } }
  return pitch
}

const letter = (k: string) => { const i = NAMES.indexOf(k.replace('♭', '')); return i >= 0 && k.includes('♭') ? (i + 11) % 12 : i }
const of = (root: string, scale: string): Key | null => letter(root) >= 0 && SCALES[scale] ? { root: letter(root), scale: SCALES[scale], name: `${root} ${scale}` } : null
/** The key with this name: "E♭ Major". "-" is no key. */
export const keyNamed = (name: string) => { const [root, scale] = name.split(' '); return of(root, scale) }
/** The key of the song: from AutoPitch of the track, then from the project. */
export function keyOf(t: Track, project: string): Key | null {
  const v = t.pitch
  if (v?.on && v.scale === 'Custom') return { root: 0, scale: SCALES.Chromatic.filter(n => v.notes?.[n] !== '0'), name: 'Custom' }
  if (v?.on && v.scale !== 'Chromatic') return of(v.keyRoot.split('/')[0], v.scale)
  return keyNamed(project)
}
/** Nobody chose a key: the core hears it in at most a minute of the track. */
export async function hearKey(id: string, regions: Region[]): Promise<Key | null> {
  let at = 0
  const sound = regions.flatMap(r => { const l = plain(part(r, 0, Math.min(r.dur, Math.max(0, 60 - at)))).map(x => ({ ...x, at: x.at + at })); at += r.dur; return l })
  const k = sound.length ? await engine.key(id, sound).catch(() => null) : null, scale = k?.minor ? 'Minor' : 'Major'
  return k && { root: k.root, scale: SCALES[scale], name: `${NAMES[k.root]} ${scale}` }
}
export const inKey = (m: number, key: Key | null) => !key || key.scale.includes(((m - key.root) % 12 + 12) % 12)
/** The move that puts a note on the nearest note of the key. */
export function onKey(pitch: number, semis: number, key: Key | null): number {
  const now = pitch + semis, free = Array.from({ length: 2 * MOST + 1 }, (_, i) => Math.round(pitch) - MOST + i).filter(m => inKey(m, key) && Math.abs(m - pitch) <= MOST).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))
  return free.length ? round(free[0] - pitch) : semis
}
/** Nobody hears a smaller step: such a note is right already. */
const RIGHT = .05
/** The same for one of many notes. Without a key it is the nearest semitone. A note that is right stays as it was sung. */
export const toNote = (pitch: number, semis: number, key: Key | null) => { const to = onKey(pitch, semis, key); return Math.abs(to - semis) < RIGHT ? semis : to }
export const moveBy = (semis: number, by: number) => round(semis + together([semis], by))
/** So far can many notes go the same way: the first one at the end of its octave stops all. */
export const together = (all: number[], by: number) => round(Math.max(-MOST - Math.min(...all), Math.min(MOST - Math.max(...all), by)))
