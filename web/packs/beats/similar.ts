// Similar Sounds: compares how sounds are built (low, middle, high, hits, width) and their tags. All work runs on the phone.
import { engine, type Look } from '../../engine'
import { barsOf, libClip } from './library'
import { SAMPLES, type Sample } from './samples'

/** What the search starts from: a sample of the library, or a sound of the user with its clip. */
export type Like = { label: string; sample?: string; clip?: string; seconds?: number; region?: boolean }
const looks = new Map<string, Look>()
const look = async (clip: string) => { const old = looks.get(clip); if (old) return old; const l = await engine.measure(clip); looks.set(clip, l); return l }
/** The loudness does not count: only the balance of the tones, the hits and the width. */
const shape = (l: Look) => [Math.max(-40, l.low - l.mid) / 9, Math.max(-40, l.high - l.mid) / 9, l.punch / 6, l.wide * 3]
const far = (a: Look, b: Look) => { const x = shape(a), y = shape(b); return Math.sqrt(x.reduce((n, v, i) => n + (v - y[i]) ** 2, 0)) }
const DRY = /^(808s|Clap|Cymbal|Drums|FX|Hi-Hat|Kick|Percussion|Rim|Snare|Top Loop)$/
const tags = (a: Sample, b: Sample) => (a.inst === b.inst ? 0 : DRY.test(a.inst) === DRY.test(b.inst) ? 2.5 : 4) + (a.loop === b.loop ? 0 : 2) + (a.genre === b.genre ? 0 : 1) + (a.char === b.char ? 0 : .7) + (a.bpm && b.bpm ? Math.min(1, Math.abs(a.bpm - b.bpm) / 40) : 0) + (a.key === b.key ? 0 : .3)
/** The names of the library sounds, the nearest first. */
export async function similar(to: Like): Promise<string[]> {
  const name = to.sample ?? /^lib:([^|]+)\|/.exec(to.clip ?? '')?.[1], own = SAMPLES.find(s => s.n === name), clip = own ? libClip(own.n, barsOf(own.n)) : to.clip
  const goal = clip ? await look(clip) : null, loop = (to.seconds ?? 3) > 1.5, all: [string, number][] = []
  for (const s of SAMPLES) if (s !== own) {
    const l = goal && await look(libClip(s.n, barsOf(s.n)))
    all.push([s.n, (goal && l ? far(goal, l) : 0) + (own ? tags(own, s) : s.loop === loop ? 0 : 3)])
  }
  return all.sort((a, b) => a[1] - b[1]).slice(0, 30).map(a => a[0])
}
