// SongStarter: writes a short song idea (16 bars) with our own sounds. No server: chords, bass, drums and a melody from simple rules.
import { barSeconds, emptyProject, freshId, track, VOL0, type Note, type Project } from '../../store'
import { keysData } from '../beats/song'

type Style = { tempo: number; kit: string; bass: string; chords: string; lead: string; beat: string; scale?: 'minor' }
const S = (tempo: number, kit: string, bass: string, chords: string, lead: string, beat: string, scale?: 'minor'): Style => ({ tempo, kit, bass, chords, lead, beat, scale })
const STYLES: Record<string, Style> = {
  'Acoustic Pop': S(96, 'Brush Jazz', 'Round Bass', 'Bright Piano', 'Pizzicato', 'soft'), Ambient: S(74, 'Bedroom', 'Cello Bed', 'Warm Section', 'Glass Sim', 'thin'), 'Drift Phonk': S(138, 'Memphis Hip Hop', 'Sub Drop', 'Dark Grand', 'Night Lead', 'phonk', 'minor'),
  'Hip Hop': S(88, 'Boom Bap', 'Round Bass', 'Studio Grand', 'Muted Trumpet', 'boom', 'minor'), House: S(124, 'Chicago House', 'Acid Bass', 'Suspended 5th', 'Soft Square', 'four'), Latin: S(102, 'Afro Latin Percussion', 'Round Bass', 'Grand Piano', 'Horn Stack', 'latin'),
  Lofi: S(78, 'Abstract Hip Hop', 'Round Bass', 'Studio Grand', 'Glass Sim', 'boom'), Pop: S(112, '909', 'Grit Bass', 'Bright Piano', 'Neon Saw', 'four'), 'R&B': S(72, '808', 'Sub Drop', 'Radio Code', 'Sax Lead', 'slow'), Retrowave: S(104, '606', 'Acid Bass', 'Warm Section', 'Neon Saw', 'rock', 'minor'), Trap: S(142, '808', 'Sub Drop', 'Dark Grand', 'Glide Lead', 'trap', 'minor'),
}
/** One bar of 16 steps for kick, snare, closed hat, open hat. */
const BEATS: Record<string, [string, string, string, string]> = {
  soft: ['q000000000q00000', '0000l0000000l000', 'c0a0c0a0c0a0c0a0', '0000000000000000'], thin: ['q000000000000000', '00000000l0000000', '0000a0000000a000', '0000000000000000'],
  phonk: ['q00q00q000q00q00', '0000q0000000q000', 'l0f0l0f0l0f0l0ff', '00l0000000l00000'], boom: ['q000000q00q00000', '0000q0000000q00a', 'l0g0l0g0l0g0l0g0', '00000000000000l0'],
  four: ['q000q000q000q000', '0000q0000000q000', 'c0c0c0c0c0c0c0c0', '00l000l000l000l0'], latin: ['q00q00q0q00q00q0', '000l00l0000l0l00', 'l0ggl0ggl0ggl0gg', '0000000000000000'],
  slow: ['q00000q000q00000', '00000000q0000000', 'lgggl0g0lgggl0gg', '0000000000000000'], rock: ['q0000000q0q00000', '0000q0000000q000', 'l0l0l0l0l0l0l0l0', '0000000000000000'], trap: ['q00000q00000q000', '00000000q0000000', 'l0l0l0llfff0l0l0', '000000000000l000'],
}
const PROG: Record<string, number[][]> = { Bright: [[0, 4, 5, 3], [0, 3, 0, 4], [3, 4, 0, 5]], Chill: [[1, 4, 0, 5], [0, 5, 1, 4], [3, 2, 1, 0]], Moody: [[5, 3, 0, 4], [5, 1, 3, 4], [0, 5, 3, 4]] }
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10], NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const GENRE_NAMES = Object.keys(STYLES)
export const styleTempo = (genre: string) => STYLES[genre]?.tempo ?? 120
const dice = (seed: number) => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }

export function idea(genre: string, seed: number, mood: string, pitch: number, tempo: number): Project {
  const st = STYLES[genre] ?? STYLES.Pop, rnd = dice(seed * 7919 + genre.length * 131), pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)]
  const minor = st.scale === 'minor' || mood === 'Moody', scale = minor ? MINOR : MAJOR, root = (Math.floor(rnd() * 12) + pitch + 120) % 12, chords = pick(PROG[mood] ?? PROG.Bright)
  const tone = (deg: number, base: number) => base + root + 12 * Math.floor(deg / 7) + scale[(deg % 7 + 7) % 7]
  const long = genre === 'Ambient' || genre === 'R&B', stab = genre === 'House' || genre === 'Latin'
  const bass: Note[] = [], pad: Note[] = [], lead: Note[] = [], kick = BEATS[st.beat][0]
  // The melody: a phrase of two bars that comes back, with a new end each second time.
  const rhythm = pick([[0, .75, 1.5, 2, 3, 4, 5.5, 6], [0, 1, 1.5, 2.5, 4, 4.5, 6], [.5, 1, 2, 3.5, 4, 5, 5.5, 6.5], [0, 1.5, 3, 4, 5.5]]), walk: number[] = []
  let deg = pick([0, 2, 4])
  for (const _ of rhythm) { walk.push(deg); deg = Math.max(-2, Math.min(9, deg + pick([-2, -1, -1, 1, 1, 2, 3]))) }
  for (let bar = 0; bar < 16; bar++) {
    const c = chords[bar % 4], b = bar * 4
    ;[0, 2, 4].forEach(k => { for (const at of stab ? [.5, 1.5, 2.5, 3.5] : [0]) pad.push({ t: b + at, d: stab ? .4 : 3.9, m: tone(c + k, 48) + (k === 4 && root > 5 ? -12 : 0), v: long ? .45 : .55 }) })
    ;[...kick].forEach((x, i) => { if (x !== '0') bass.push({ t: b + i / 4, d: long ? 1.5 : .7, m: tone(c, 36) - (tone(c, 36) > 45 ? 12 : 0), v: .8 }) })
    if (bar >= 2 && bar % 2 === 0) rhythm.forEach((at, i) => {
      const step = walk[i] + (bar % 4 === 2 && i > rhythm.length / 2 ? 1 : 0), under = chords[(bar + Math.floor(at / 4)) % 4], near = at % 2 === 0 ? [0, 2, 4, 7, 9].map(k => k + under % 7).reduce((x, y) => Math.abs(y - step) < Math.abs(x - step) ? y : x) : step
      lead.push({ t: b + at, d: Math.min(1.2, ((rhythm[i + 1] ?? 8) - at) * .9), m: tone(near, 60), v: .5 + rnd() * .2 })
    })
  }
  const base: Project = { ...emptyProject, tempo, key: `${NAMES[root]} ${minor ? 'Minor' : 'Major'}`, name: undefined }, dur = 16 * barSeconds(base), off = '0'.repeat(16), [k, sn, ch, oh] = BEATS[st.beat]
  const rows = (parts: [string, string, string, string]) => [off, parts[3], parts[2], off, off, parts[1], off, parts[0]], fill = (sn.slice(0, 12) + 'lnqs')
  const patterns = [{ bars: 1, rows: rows([k, sn, ch, oh]) }, { bars: 1, rows: rows([k, fill, ch, oh]) }, { bars: 1, rows: rows([off, off, ch, off]) }, ...Array.from({ length: 5 }, () => ({ bars: 1, rows: Array(8).fill(off) as string[] }))]
  const keys = (name: string, color: number, inst: string, notes: Note[], vol: number, pan = .5) => track(freshId(), name, color, [{ id: freshId(), start: 0, dur, wave: 'silent', notes }], { kind: 'instrument', data: keysData(inst), vol: VOL0 * vol * .74, pan })
  const bar = barSeconds(base)
  const drums = track(freshId(), 'Drums', 2, Array.from({ length: 16 }, (_, i) => ({ id: freshId(), start: i * bar, dur: bar, wave: 'silent' as const, pattern: i % 4 === 3 ? 1 : 0 })), { kind: 'drums', vol: VOL0 * .74, data: { kit: st.kit, swing: genre === 'Lofi' || genre === 'Hip Hop' ? 25 : 0, patterns } })
  return { ...base, tracks: [drums, keys('Bass', 3, st.bass, bass, .95), keys('Chords', 4, st.chords, pad, .75, .42), keys('Melody', 5, st.lead, lead, .72, .58)] }
}
