// The library of sounds: names, tempos and keys, and the clip names that the sound core makes them from (native/core/src/loops.rs).
import { project } from '../../store'
import { DIALS, REAL, REAL_KIT } from './song'

export const DRUMS: [string, string][] = [['606', 'Drum Pads'], ['8 Bit Arcade', 'Drum Pads'], ['808', 'Drum Pads'], ['909', 'Drum Pads'], ['Abstract Hip Hop', 'Drum Pads'], ['Afro Latin Percussion', 'Drum Kit'], ['Memphis Hip Hop', 'Drum Pads'], ['Ballad', 'Drum Kit'], ['Bedroom', 'Drum Pads'], ['Blues', 'Drum Kit'], ['Boom Bap', 'Drum Pads'], ['Brush Jazz', 'Drum Kit'], ['Chicago House', 'Drum Pads'], ['Garage', 'Drum Kit']]
export const GROUPS: [string, string[], string][] = [['Featured', ['Glass 808', 'Radio Code', 'Suspended 5th', 'Rewind Bass'], '808s'], ['Essential Keyboards', ['Studio Grand', 'Grand Piano', 'Dark Grand', 'Bright Piano'], 'Piano'], ['Bass Stabs', ['Acid Bass', 'Round Bass', 'Grit Bass', 'Sub Drop'], 'Synth Basses'], ['Synth', ['Sine', 'Triangle', 'Square', 'Saw', 'Neon Saw', 'Soft Square', 'Night Lead', 'Glide Lead'], 'Synth Lead'], ['Strings', ['Warm Section', 'Solo Violin', 'Pizzicato', 'Cello Bed'], 'Strings'], ['Brass', ['Horn Stack', 'Muted Trumpet', 'Low Brass', 'Sax Lead'], 'Brass']]
/** The type of a sound under its name. */
export const KINDS: Record<string, string> = { 'Radio Code': 'Synth Lead', 'Suspended 5th': 'Synths', 'Rewind Bass': 'Synth Basses', Sine: 'Synths', Triangle: 'Synths', Square: 'Synths', Saw: 'Synths' }
export const PACK_LIST: [string, number, string, string, string][] = [['Concrete Looper', 110, 'G♯ Minor', 'Trap', 'Dark'], ['Hardcore & Rave Pocket', 147, 'E Minor', 'Electronic', 'Hard'], ['Real Keys: Sunline Plug Pocket', 140, 'C Minor', 'Trap', 'Bright'], ['Harbor Drill Pocket', 142, 'F Minor', 'Drill', 'Dark'], ['Velvet Soul Pocket', 90, 'A Minor', 'R&B', 'Warm'], ['Afrostep Pocket', 110, 'E Minor', 'Afro', 'Bright'], ['Night Bus Garage', 132, 'D Minor', 'House', 'Dark'], ['Paper Lofi Pocket', 82, 'F Major', 'Lofi', 'Warm']]
export const KIT_LIST: [string, number, string, string, string, string][] = [['Gumdrop Trap', 100, 'G Major', 'Trap', 'Bright', 'Candy-coated beats.'], ['Pocket Dub', 72, 'A Minor', 'Reggae', 'Warm', 'Mini dub reggae sounds.'], ['Lowstep', 140, 'F Minor', 'Electronic', 'Hard', 'Ready for the drop.'], ['Festival', 128, 'E Minor', 'House', 'Bright', 'Big room energy.'], ['Vinyl Soul', 88, 'D Minor', 'R&B', 'Warm', 'Dusty and warm.'], ['Attic Tapes', 80, 'C Major', 'Lofi', 'Warm', 'Soft drums and old keys.'], ['Red Light Drill', 142, 'C Minor', 'Drill', 'Dark', 'Cold and heavy.']]
export const packInfo = (name: string) => { const p = [...PACK_LIST, ...KIT_LIST].find(p => p[0] === name); return { tempo: p?.[1] ?? 110, key: p?.[2] ?? 'E Minor', genre: p?.[3] ?? '' } }
/** Name, genre, tempo. The name is a part of the clip name: never change it. A new beat stands at the end. */
export const BEATS = [['Daybreak', 'Hip Hop', 91], ['Lantern', 'Hip Hop', 86], ['Rooks', 'Trap', 135], ['Rooftops', 'R&B & Soul', 85], ['Basilica', 'Trap', 160], ['If You Stay', 'R&B & Soul', 115], ['Rosewater', 'Trap', 96], ['Say It Twice', 'Dance & EDM', 140], ['Turning Back', 'Rock', 116], ['Like Coming Home Again', 'Pop', 125], ['Small Hours', 'Lofi', 78], ['Lagoon Lights', 'Afro', 104], ['Sunday Market', 'Afro', 112]] as const
/** The names of these two hold "break" and "top", and with these words the core makes only drums. So their clip says "full"; a clip without it, in a song from before 0.1.25, sounds as it did. */
const FULL = ['Daybreak', 'Rooftops']
/** Bars of a sound; 0 = a single sound. */
export const barsOf = (n: string) => /loop|4bars|Guitar|Chord|Full|_155|Vox|Pad|Bass_84/i.test(n) ? 4 : 0

const here = () => { const p = project.get(); return { tempo: p.tempo, key: p.key === '-' ? '' : p.key } }
/** Clip of a sound of the library, in the tempo and the key of the song. */
export function libClip(name: string, bars = barsOf(name), more: { tempo?: number; key?: string; genre?: string } = {}) {
  const beat = BEATS.find(b => b[0] === name), h = here()
  return `lib:${name}|${bars}|${more.tempo ?? h.tempo}|${more.key ?? (beat ? '' : h.key)}|${more.genre ?? beat?.[1] ?? ''}${FULL.includes(name) ? '|full' : ''}`
}
/** The core makes bars of four beats. Length of the sound file in seconds. */
export const libSeconds = (bars: number, tempo: number) => bars ? bars * 240 / tempo : 1
/** What the round play button of a list plays. */
export function exampleOf(id: string): string {
  const beat = BEATS.find(b => b[0] === (id === 'hero' ? 'Rooftops' : id))
  if (beat) return libClip(beat[0], 8, { tempo: beat[2] })
  const pack = PACK_LIST.find(p => p[0] === id), kit = KIT_LIST.find(p => p[0] === id)
  if (pack || kit) { const i = packInfo(id); return `play:${pack ? 'pack' : 'kit'}|${id}|${i.tempo}|${i.key}|${i.genre}` }
  if (id === REAL_KIT || DRUMS.some(d => d[0] === id)) return `play:drums|${id}`
  if (REAL.some(r => r[0] === id) || GROUPS.some(g => g[1].includes(id))) return `play:keys|${id}|||${DIALS[id]?.map(d => d[1]) ?? ''}`
  return libClip(id, barsOf(id) || (/_|\d/.test(id) ? 0 : 4))
}

export const LOOPS = [['SNDDrums_Full_BoomBap_84', 'GLKP_Reverse_87_G#m_Key'], ['Extra_Bass_84_G#m', 'Extra_Pad_84_G#m', 'Extra_Vox_84_G#m']]
const EXTRA = ['Drums', 'Bass', 'Chord', 'Pluck', 'Pad', 'Vox']
/** Matching loops of the Palette: one drum loop, then parts in the same key. */
export const paletteLoops = (genre: string, bpm: string, key: string) => genre === 'Pop' && bpm === '84 BPM' && key === 'G♯ Minor' ? LOOPS.flat()
  : EXTRA.map(x => `${genre.replace(/\W/g, '')}_${x}_${parseInt(bpm)}_${key.replace('♯', '#').replace(/ (Major|Minor)/, (_, m) => m === 'Minor' ? 'm' : '')}`)
