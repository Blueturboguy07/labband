// The mastering presets as effects on the whole mix. All settings are our own.
import type { Link } from '../../store'

/** `gain`: the input gain (dB). Without it, GAIN0 counts. `old`: a song from version 0.1.15 or older keeps the sound of its style until the user chooses a style again. */
export type MasterMix = { eq: [low: number, mid: number, high: number] | null; level: number; gain?: number; old?: true }
/** The start value of the input gain, like in the reference. The presets are made for it. */
export const GAIN0 = -4.5
/** "Auto": the highest peak of the mix (dB) comes to the start value. Silence changes nothing. */
export const autoGain = (peak: number) => peak < -100 ? GAIN0 : Math.round(Math.min(20, Math.max(-20, GAIN0 - peak)) * 10) / 10
type Fx = Omit<Link, 'uid'>
/** The size and the direction of each change are as measured in BandLab 11.39; the settings are our own.
 *  `eq`: low, mid, high in dB and the place of the middle (EQ3-M). `sub`: dB under 50 Hz. `wide`: Spread (Stereowise), 5 = no change. `squeeze` 0..1 (Multi-Band Comp).
 *  `push`: dB into the limiter at Light, Normal and Heavy. As in BandLab, the intensity is mainly loudness. `soft`: the part of the tones that is left at Light.
 *  `does`: how Reference Matching hears the style at Normal, measured with our core: low and high against the middle, loudness, less peaks (dB), and the width in tenths. */
type Style = { eq: [number, number, number, number]; sub?: number; wide: number; squeeze: number; push: [number, number, number]; soft?: number; more?: Omit<Fx, 'on'>[]; does: [low: number, high: number, loud: number, flat: number, wide: number] }
export const LOOK: Record<string, Style> = {
  Universal: { eq: [.5, .4, 2.2, 1400], wide: 5.8, squeeze: .43, push: [-2.3, .6, 1.2], does: [.1, 1.4, 1, .2, 0] },
  Fire: { eq: [2.6, -3.4, 3.1, 420], sub: 10, wide: 4.4, squeeze: 0, push: [-1.1, -.4, 8.6], soft: .4, more: [{ name: 'Studio Reverb', vals: { Mix: 26, Tone: 90, Size: 88 } }], does: [3.3, .9, .3, .5, 0] },
  Clarity: { eq: [-1.2, -2.4, 1.9, 1100], wide: 4.9, squeeze: .15, push: [-1, .8, 3.1], does: [-.1, 2.7, 0, -.3, 0] },
  Tape: { eq: [-.5, 2.1, 3.4, 370], wide: 5.2, squeeze: 0, push: [-.1, 2, 6.4], more: [{ name: 'Exciter', vals: { Tune: 4000, Harmonics: 30, Threshold: -10, Mix: 0 } }], does: [-.6, 3.5, 2, .4, 0] },
  Natural: { eq: [.3, -1.8, -.7, 2600], wide: 6.1, squeeze: .48, push: [1, 2.2, 10.5], does: [.1, -.9, 1.8, 1, 0] },
  Spatial: { eq: [-1.7, 1, 2.8, 320], wide: 8.4, squeeze: .21, push: [-.7, 1.1, 4.5], more: [{ name: 'Studio Reverb', vals: { Mix: 8, Tone: 90, Size: 45 } }], does: [-.7, 3.2, .6, 0, 2] },
  Cinematic: { eq: [-1.7, -1.2, 1.1, 1100], wide: 5.4, squeeze: .17, push: [-2, -.4, 1.3], does: [-.3, 2.2, -1.3, -.3, 0] },
  Punch: { eq: [.3, -2.1, 7.9, 450], sub: 6, wide: 10, squeeze: 0, push: [4.8, 8.3, 20], more: [{ name: 'Visual EQ', vals: { '1: Type': 'Peak', '1: Frequency': 3500, '1: Gain': 5.2, '1: Width': .75 } }], does: [1.6, 6.7, 5.8, 1.8, 2] },
}
/** dB into the limiter at an intensity 0..1. */
export const pushAt = ({ push: [light, normal, heavy] }: Style, level: number) => level < .5 ? light + (normal - light) * level * 2 : normal + (heavy - normal) * (level - .5) * 2
/** The styles up to version 0.1.15. Never change them: old songs use them. */
const OLD: Record<string, { eq: [number, number, number, number]; squeeze: number; push: number; more?: Omit<Fx, 'on'>[] }> = {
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
  if (!name || !LOOK[name]) return []
  const own = mix.eq ? mix.eq.map(v => (v - .5) * 12) : [0, 0, 0], on = true
  if (mix.old) return oldChain(OLD[name], mix, own)
  const m = LOOK[name], k = m.soft && mix.level < .5 ? m.soft + (1 - m.soft) * mix.level * 2 : 1
  return [
    { name: 'EQ3-M', on, vals: { Low: m.eq[0] * k + own[0], Mid: m.eq[1] * k + own[1], High: m.eq[2] * k + own[2], 'Mid Sweep': m.eq[3] } },
    ...(m.sub ? [{ name: 'Visual EQ', on, vals: { '1: Type': 'Lowshelf', '1: Frequency': 50, '1: Gain': m.sub * k } }] : []),
    ...(m.more ?? []).map(x => ({ ...x, on })),
    { name: 'Stereowise', on, vals: { Low: 100, High: 100, Spread: m.wide } },
    ...end(m.squeeze, pushAt(m, mix.level), mix, on),
  ]
}
function oldChain(m: typeof OLD[string], mix: MasterMix, own: number[]): Fx[] {
  const k = .5 + mix.level, on = true
  return [
    { name: 'EQ3-M', on, vals: { Low: m.eq[0] * k + own[0], Mid: m.eq[1] * k + own[1], High: m.eq[2] * k + own[2], 'Mid Sweep': m.eq[3] } },
    ...(m.more ?? []).map(x => ({ ...x, on })),
    ...end(m.squeeze, m.push * k, mix, on, k),
  ]
}
/** Four bands, the input gain and the limiter. `old`: the sizes above were measured with the band compressor and the limiter of version 0.1.17, so the styles keep these. */
function end(squeeze: number, push: number, mix: MasterMix, on: boolean, k = 1): Fx[] {
  const band = (b: number, thr: number, ratio: number) => ({ [`${b}: Threshold`]: thr * squeeze * k, [`${b}: Ratio`]: 1 + (ratio - 1) * squeeze * k, [`${b}: Attack`]: b < 3 ? 25 : 8, [`${b}: Release`]: 120, [`${b}: Gain`]: 0 })
  return [
    { name: 'Multi-Band Comp', old: true, on, vals: { ...band(1, -18, 3.500), ...band(2, -20, 2.500), ...band(3, -22, 2.500), ...band(4, -24, 2.500), Input: 0, Output: 1.500 * squeeze * k } },
    // Measured with a drum beat: here, in front of the limiter, the loudness goes with the gain more like in the reference than at the start of the chain.
    ...(mix.gain === undefined ? [] : [{ name: 'Gain', on, vals: { Gain: mix.gain - GAIN0 } }]),
    { name: 'Clean Limiter', old: true, on, vals: { Input: push, Threshold: -.5, Mode: 'Smooth', 'True Peak': 'On', Attack: 'Fast', Release: 'Slow' } },
  ]
}
