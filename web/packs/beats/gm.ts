// General MIDI: which real instrument an imported track gets, and which program our own MIDI files say. Tracks that are in a song already never come here.
import { REAL_KIT, type Keys } from './song'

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
/** The drums of a real kit: these keys have a recording (a note between them or outside would play another drum), and the file does not ask for an electronic kit (24 to 31), an orchestra (48) or effects (56). */
export const kitFits = (program: number, keys: number[]) => (program < 24 || program > 31 && program < 48) && keys.every(k => k >= 35 && k <= 59 && k !== 58)
/** The program of a track in a MIDI file. */
export const programOf = (k: Keys) => k.gm ?? GM.find(([inst]) => inst === k.inst)?.[1][0] ?? (k.inst === REAL_KIT ? 0 : undefined)
