// The mastering presets as effects on the whole mix. All settings are our own.
import type { Link } from '../../store'

/** `gain`: the input gain (dB). Without it, GAIN0 counts. */
export type MasterMix = { eq: [low: number, mid: number, high: number] | null; level: number; gain?: number }
/** The start value of the input gain, like in the reference. The presets are made for it. */
export const GAIN0 = -4.5
/** "Auto": the highest peak of the mix (dB) comes to the start value. Silence changes nothing. */
export const autoGain = (peak: number) => peak < -100 ? GAIN0 : Math.round(Math.min(20, Math.max(-20, GAIN0 - peak)) * 10) / 10
type Fx = Omit<Link, 'uid'>
/** low, mid, high in dB (EQ3-M), punch 0..1 (Multi-Band Comp), push dB into the limiter, more effects. */
export const LOOK: Record<string, { eq: [number, number, number, number]; squeeze: number; push: number; more?: Omit<Fx, 'on'>[] }> = {
  Universal: { eq: [1, 0, 1.2, 2500], squeeze: .5, push: 5 },
  Fire: { eq: [2.2, -.5, 1.5, 700], squeeze: .9, push: 8, more: [{ name: 'BL Driver', vals: { Drive: 1.2, Volume: 5, Tone: 14000 } }] },
  Clarity: { eq: [-.8, .8, 2.6, 3200], squeeze: .4, push: 4.500 },
  Tape: { eq: [1.500, .3, -1, 900], squeeze: .5, push: 4.500, more: [{ name: 'Tape Simulator', vals: { Drive: 30, Bias: 75, Speed: 60, Flutter: 6, Volume: 0 } }] },
  Natural: { eq: [.4, 0, .5, 2000], squeeze: .25, push: 3 },
  Spatial: { eq: [.5, -.8, 1.8, 1200], squeeze: .4, push: 4.500, more: [{ name: 'Stereowise', vals: { Low: 100, High: 100, Spread: 7.500 } }] },
  Cinematic: { eq: [2.500, -1.2, 1, 600], squeeze: .45, push: 5, more: [{ name: 'Studio Reverb', old: true, vals: { Mix: 6, Tone: 70, Size: 60 } }] },
  Punch: { eq: [1.8, 0, .8, 1800], squeeze: .7, push: 6, more: [{ name: 'Shaper', vals: { Transient: .35, Sustain: -.1, 'Makeup Gain': 0 } }] },
}
export function masterChain(name?: string, mix: MasterMix = { eq: null, level: .5 }): Fx[] {
  const m = name && LOOK[name]
  if (!m) return []
  const k = .5 + mix.level, own = mix.eq ? mix.eq.map(v => (v - .5) * 12) : [0, 0, 0], on = true
  const band = (b: number, thr: number, ratio: number) => ({ [`${b}: Threshold`]: thr * m.squeeze * k, [`${b}: Ratio`]: 1 + (ratio - 1) * m.squeeze * k, [`${b}: Attack`]: b < 3 ? 25 : 8, [`${b}: Release`]: 120, [`${b}: Gain`]: 0 })
  return [
    { name: 'EQ3-M', on, vals: { Low: m.eq[0] * k + own[0], Mid: m.eq[1] * k + own[1], High: m.eq[2] * k + own[2], 'Mid Sweep': m.eq[3] } },
    ...(m.more ?? []).map(x => ({ ...x, on })),
    { name: 'Multi-Band Comp', on, vals: { ...band(1, -18, 3.500), ...band(2, -20, 2.500), ...band(3, -22, 2.500), ...band(4, -24, 2.500), Input: 0, Output: 1.500 * m.squeeze * k } },
    // Measured with a drum beat: here, in front of the limiter, the loudness goes with the gain more like in the reference than at the start of the chain.
    ...(mix.gain === undefined ? [] : [{ name: 'Gain', on, vals: { Gain: mix.gain - GAIN0 } }]),
    { name: 'Clean Limiter', on, vals: { Input: m.push * k, Threshold: -.5, Mode: 'Smooth', 'True Peak': 'On', Attack: 'Fast', Release: 'Slow' } },
  ]
}
