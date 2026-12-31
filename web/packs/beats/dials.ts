// The six dials of a sampler pad, measured in BandLab 11.39: how far the finger goes, the steps and the text of each value.
// native/core/src (control.rs `Pad`, synth.rs `Tint`) makes the sound with the same laws.
import { dbText, faderDb, panText } from '../../rules.ts'
import type { Pad } from './song'

/** px of the finger for the full way of a dial, and of Pitch (Fine). */
export const WAY = 170, FINE = 447
/** Pitch goes in whole semitones, or in steps of 0.01 semitone. */
export const notch = (v: number, fine: boolean) => { const n = fine ? 2400 : 24; return Math.round(v * n) / n }
const hz = (f: number) => f < 1000 ? `${f.toFixed(2)}Hz` : `${(f / 1000).toFixed(2)}kHz`
const time = (s: number) => s < .9995 ? `${Math.round(s * 1000)}ms` : s === 1 ? '1s' : `${s.toFixed(2)}s`
/** Volume, Pan, Pitch, Attack, Release, Tone. */
export function dialText(dial: number, v: number) {
  const x = Math.abs(v * 2 - 1)
  switch (dial) {
    case 0: return dbText(faderDb(v))
    case 1: return panText(v)
    case 2: return `${(v * 24 - 12).toFixed(2)} st`
    case 3: return time(v * v)
    case 4: return time(v * v * 5)
    default: return x < .006 ? 'Normal' : v < .5 ? `${hz(100 + 23900 * (1 - x) ** 2)} LP` : `${hz(20 + 7980 * x * x)} HP`
  }
}

/** The part of a sound that the editor shows: `z` = how many times wider it is, `x` = how far it is moved to the left, in widths of the box. */
export type Zoom = { z: number; x: number }
/** The largest zoom of a sound of `seconds`: 20 ms fill the box, or an eighth of a short sound. (A box of more than some million px has no exact places in a web view.) */
export const widest = (seconds: number) => Math.min(20_000, Math.max(8, seconds / .02))
export const zoomed = (z: number, x: number, most = 8): Zoom => { const n = Math.min(most, Math.max(1, z)); return { z: n, x: Math.min(n - 1, Math.max(0, x)) } }
/** Two fingers `d` apart with their middle at `mid` (parts of the box). `from` is the picture when the second finger came down. The place between the fingers stays between them. */
export const pinched = (from: Zoom & { d: number; mid: number }, d: number, mid: number, most = 8) => { const { z } = zoomed(from.z * d / from.d, 0, most); return zoomed(z, (from.mid + from.x) / from.z * z - mid, most) }

/** The two markers in the picture of the sound (0..1). A pad that plays backwards has its picture turned around, and its markers too: the same part sounds, from the left to the right. */
export const marks = ({ start, end, reversed }: Pick<Pad, 'start' | 'end' | 'reversed'>): [number, number] => reversed ? [1 - end, 1 - start] : [start, end]
/** Puts the left (0) or the right (1) marker to a place in the picture. They stay `gap` apart: 2 % of the box, so less of the sound in a large zoom. */
export function marked(p: Pick<Pad, 'start' | 'end' | 'reversed'>, side: 0 | 1, x: number, gap = .02) {
  let [a, b] = marks(p)
  if (side) b = Math.min(1, Math.max(a + gap, x)); else a = Math.max(0, Math.min(b - gap, x))
  return p.reversed ? { start: 1 - b, end: 1 - a } : { start: a, end: b }
}
/** The other pads with a sound take the value of dial `k` from pad `i`, with its law (`Pad.law`). */
export const copied = (pads: (Pad | null)[], i: number, k: number) => { const from = pads[i]!, bit = 1 << k; return pads.map((p, j) => !p || j === i ? p : { ...p, knobs: p.knobs.map((v, n) => n === k ? from.knobs[k] : v), law: (p.law ?? 0) & ~bit | (from.law ?? 0) & bit }) }
