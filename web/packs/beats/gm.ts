// General MIDI: which sound and which level an imported track gets, and what our own MIDI files say. Tracks that are in a song already never come here.
import { VOL0 } from '../../store'
import { KIT_LIST } from './library'
import { REAL_KIT, isDrum, type Keys, type Sampler } from './song'

/** The real instruments and their programs, 0 to 127. The first program goes into a MIDI file of a track that brought none. A program that is not here (synths, pads, bells, effects) has no real instrument that fits: `INST` in packs/move/bring.ts. */
export const GM: [inst: string, programs: number[]][] = [
  ['Real Grand Piano', [0, 1, 2]], ['Real Upright Piano', [3]], ['Real Electric Piano', [4, 5]],
  ['Real Organ', [16, 17, 18, 19, 20, 21, 22, 23]],
  ['Real Nylon Guitar', [24]], ['Real Steel Guitar', [25, 104, 105, 106]], ['Real Electric Guitar', [27, 26, 28, 29, 30, 31]],
  ['Real Electric Bass', [33, 32, 34, 35, 36, 37]],
  ['Real Solo Violin', [40, 41, 110]], ['Real Cellos', [42, 43]], ['Real Violins', [48, 44, 49]], ['Real Pizzicato', [45]], ['Real Harp', [46, 107]],
  ['Real Choir', [52, 53]],
  ['Real Trumpet', [56, 59, 61]], ['Real Trombone', [57, 58]], ['Real French Horn', [60]],
  ['Real Saxophone', [65, 64, 66, 67, 68, 69, 70, 71]], ['Real Flute', [73, 72, 74, 75, 76, 77, 78, 79]],
]
/** Programs for high and for low parts. The recordings of these three begin at note 52 or 55, so a part that is lower than that in its middle gets the larger instrument. */
const DEEP: Record<string, string> = { 'Real Violins': 'Real Cellos', 'Real Solo Violin': 'Real Cellos', 'Real Trumpet': 'Real Trombone' }, MIDDLE = 55
/** The program of a track by its name, for a file that has no programs. -1 = a computed sound. The first one that fits counts. */
const WORDS: [RegExp, number][] = [[/808|synth|\bsub\b|\bpads?\b/i, -1], [/\b(e|electric)[ .-]*piano|rhodes/i, 4], [/piano/i, 0], [/bass/i, 33], [/violins/i, 48], [/violin|viola|fiddle/i, 40], [/cello/i, 42], [/pizz/i, 45], [/\bharp\b/i, 46], [/choir/i, 52], [/string/i, 48], [/trumpet/i, 56], [/trombone|tuba/i, 57],
  [/horn/i, 60], [/brass/i, 61], [/sax/i, 65], [/flute/i, 73], [/organ/i, 16], [/nylon|classical/i, 24], [/acoustic|steel/i, 25], [/guitar/i, 27], [/lead/i, -1]]
/** The real instrument for a track, and its program. `keys`: its notes. No `inst` = none fits. */
export function realOf(title: string, program: number, keys: number[]): { inst?: string; gm?: number } {
  const gm = program || (WORDS.find(([x]) => x.test(title))?.[1] ?? 0), inst = GM.find(([, p]) => p.includes(gm))?.[0], middle = keys.reduce((a, b) => a + b, 0) / keys.length
  return { inst: inst && middle < MIDDLE ? DEEP[inst] ?? inst : inst, gm: gm < 0 ? undefined : gm }
}
/** The drums of a real kit: all keys have a recording, and the file does not ask for an electronic kit (24 to 31), an orchestra (48) or effects (56). */
export const kitFits = (program: number, keys: number[]) => (program < 24 || program > 31 && program < 48) && keys.every(isDrum)
/** The program of a track in a MIDI file. */
export const programOf = (k: Keys) => k.gm ?? GM.find(([inst]) => inst === k.inst)?.[1][0] ?? (k.inst === REAL_KIT ? 0 : undefined)

/** The computed drums of an imported track. */
export const OLD_KIT = 'Boom Bap Pocket'
/** The computed drums are 9 dB louder than the Real Drum Kit: one track of them alone went over the full level. An imported track begins that much lower. */
export const KIT_LEVEL = .6
/** The drums of our ready kits (`voice` of a pad) as General MIDI notes. The other voices are no drums. `PAD` in packs/move/bring.ts brings them back. */
const VOICES: Record<number, number> = { 0: 36, 1: 37, 2: 38, 3: 39, 8: 42, 9: 46, 10: 49, 11: 63 }
/** The General MIDI drums of a sampler track with these notes. None when a note plays a sound of the person, or a voice that is no drum. */
export function drumNotes({ pads }: Sampler, notes: number[]): Map<number, number> | undefined {
  const all = new Map(notes.map(m => { const p = pads[m - 36]; return [m, p && !p.clip ? VOICES[p.voice ?? -1] : undefined] as const }))
  return all.size && ![...all.values()].includes(undefined) ? all as Map<number, number> : undefined
}
/** The ready kit that a MIDI file of LabBand names. */
export const kitNamed = (name = '') => name === OLD_KIT || KIT_LIST.some(k => k[0] === name) ? name : undefined

type Turned = { volume?: number | null; expression?: number | null; pan?: number | null; /** Out of a MIDI file of LabBand. */ own?: boolean }
/** The start levels of all lines that come in together. MIDI has 100 as the usual volume, and half the number is 12 dB less. No line is louder than our 0 dB, and many lines together get less, so that their sum stays under full level. A track of LabBand gets its fader back. `off`: the file plays this line with the volume 0. */
export function levelsOf(lines: Turned[]): { vol: number; pan: number; off: boolean }[] {
  const loud = lines.map(l => (l.volume ?? 100) * (l.expression ?? 127) / 127), top = Math.max(100, ...loud), all = Math.min(1, (MANY / lines.length) ** .25)
  return lines.map((l, i) => {
    // 90 is our 0 dB.
    const p = l.pan ?? 64, v = loud[i] || (l.own ? 90 : 100)
    return { vol: !l.own ? VOL0 * v / top * all : v === 90 ? VOL0 : v / 127, pan: p < 64 ? p / 128 : .5 + (p - 64) / 126, off: !loud[i] }
  })
}
/** So many lines keep the usual level. With more of them each one gets 3 dB less for twice the number. */
const MANY = 3
