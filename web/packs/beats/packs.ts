// The packs, and the order of the lists of sounds and beats.
import { still } from '../../feel'
import { shelf } from '../../store'
import { BEATS } from './library'
import { SAMPLES } from './samples'

/** A pack is a rule for the sounds of the app, so its sounds and its number are always true. `tags` shows under the name. */
export type Pack = { name: string; by: 'char' | 'inst' | 'genre'; tags: string[]; list: string[] }
/** The newest pack stands at the end. The packs by genre hold each sample one time. */
export const PACKS: Pack[] = ([
  ['Clean Slate', 'char', 'Clean'], ['Hard Hitters', 'char', 'Hard', 'Distorted'], ['Unplugged', 'char', 'Acoustic'], ['Soft Focus', 'char', 'Dreamy'],
  ['Strings & Brass', 'inst', 'Strings', 'Brass'], ['Voices', 'inst', 'Vocal', 'Choir'], ['Six Strings', 'inst', 'Guitar', 'Electric Guitar'], ['Black & White Keys', 'inst', 'Piano', 'Electric Piano', 'Keys'], ['Low End', 'inst', '808s', 'Bass', 'Bass Guitar'], ['Drum Hits', 'inst', 'Kick', 'Snare', 'Clap', 'Hi-Hat'],
  ['Open Road', 'genre', 'Folk', 'Country'], ['Wide Screen', 'genre', 'Cinematic', 'Bollywood'], ['Blue Hour', 'genre', 'Blues', 'Jazz'], ['Distortion Room', 'genre', 'Rock', 'Metal'], ['Sun & Sand', 'genre', 'Reggae', 'Latin'], ['Night Heat', 'genre', 'Afrobeats', 'Dancehall'], ['Quiet Hours', 'genre', 'Lofi', 'Chillwave'], ['Pop Colors', 'genre', 'Pop', 'K-Pop', 'Indie'],
  ['Drop Zone', 'genre', 'Dubstep', 'DnB'], ['Club Floor', 'genre', 'House', 'Techno', 'Disco'], ['Circuit Board', 'genre', 'EDM', 'Electronic'], ['Soul & Groove', 'genre', 'R&B', 'Funk'], ['Block Party', 'genre', 'Hip Hop', 'Boom Bap'], ['Trap & Drill', 'genre', 'Trap', 'Drill'],
] as [string, Pack['by'], ...string[]][]).map(([name, by, ...tags]) => ({ name, by, tags, list: SAMPLES.filter(s => tags.includes(s[by])).map(s => s.n) }))
export const packOf = (sample: string) => PACKS.find(p => p.by === 'genre' && p.list.includes(sample))

type Beat = typeof BEATS[number]
export const BEAT_PACKS = ([['Winter Block', 'Hip Hop', 'Trap'], ['Late Night Soul', 'R&B & Soul', 'Lofi'], ['Main Stage', 'Pop', 'Rock', 'Dance & EDM'], ['Afro Sun', 'Afro']] as [string, ...string[]][])
  .map(([name, ...genres]) => ({ name, list: BEATS.filter(b => genres.includes(b[1])) as Beat[] }))

/** How often this person put a sound or a beat into a song. It stays on the phone. */
export const uses = () => (shelf.get().extra.uses ?? {}) as Record<string, number>
export const count = (n: string) => { const all = uses(); shelf.set({ extra: { ...shelf.get().extra, uses: { ...all, [n]: (all[n] ?? 0) + 1 } } }) }
/** The ten beats that this person used most. */
export const topBeats = () => { const u = uses(); return order(BEATS.filter(b => u[b[0]]), 'Most used', b => [b[0]]).slice(0, 10) }
const plain = (genre: string) => genre.split(' & ').map(w => w.toLowerCase().replace(/[^a-z]/g, '').replace(/^afro$/, 'afrobeats'))
/** The packs in the genres of this person, the most used first: `songs` are the genres of the saved songs, and each sound and beat that went into a song counts too. Nothing known = no pack. */
export const madeFor = (songs: (string | undefined)[]) => {
  const u = uses(), all: Record<string, number> = {}, add = (genre = '', n = 0) => { for (const w of plain(genre)) if (w && n) all[w] = (all[w] ?? 0) + n }
  songs.forEach(g => add(g, 1)); SAMPLES.forEach(s => add(s.genre, u[s.n])); BEATS.forEach(b => add(b[1], u[b[0]]))
  const sum = (p: Pack) => p.tags.reduce((n, t) => n + (all[plain(t)[0]] ?? 0), 0)
  return PACKS.filter(p => p.by === 'genre' && sum(p)).sort((a, b) => sum(b) - sum(a)).slice(0, 6)
}

let seed = Math.random()
export const shuffle = () => { seed = Math.random() }
const mix = (s: string) => { let h = seed * 2 ** 32 | 0; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 0x5bd1e995) ^ h >>> 15; return h }
/** `names`: the name first, then all that counts for "Most used". A list has its newest thing at the end. */
export function order<T>(list: readonly T[], by: string, names: (x: T) => string[]): T[] {
  const u = uses(), sum = (x: T) => names(x).reduce((n, s) => n + (u[s] ?? 0), 0), name = (a: T, b: T) => names(a)[0].localeCompare(names(b)[0])
  if (by === 'Newest') return [...list].reverse()
  if (by === 'Random' && still()) return [...list]
  return [...list].sort(by === 'Random' ? (a, b) => mix(names(a)[0]) - mix(names(b)[0]) : by === 'Most used' ? (a, b) => sum(b) - sum(a) || name(a, b) : name)
}
