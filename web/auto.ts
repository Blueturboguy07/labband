// Automation: the settings of a track that can move along points, like in the reference: Volume, Pan, Blend, then each slider of each effect.
// Points of an effect lie on the effect itself (Link.auto). So they go with it when it moves, and go away with it.
import { BANDS, FX, ONE_KNOB, place, standard, valueAt, valueText, type Param } from './packs/voice/data'
import { pointText } from './rules'
import type { Link, Point, Track } from './store'

/** What a lane shows: "volume", "pan", "blend", or the effect and its setting: "123/Cutoff". */
export type Lane = string
/** `key`: its name in Link.vals. `i`: its place in the row of numbers for the core (spec.ts). `part`: the value of one step of the slider for the core. */
export type Setting = { key: string; p: Param; i: number; part?: number }
const AMOUNT: Param = { n: 'Amount', d: 0, u: '%', min: 0, max: 100, dec: 0, plus: false, suf: '', y: 0 }
const known = new Map<string, Setting[]>()
/** The settings of an effect with a slider and a free value. Lists, switches and times in beats have no lane. */
export function settingsOf(name: string): Setting[] {
  const old = known.get(name)
  if (old) return old
  const f = FX[name], bands = BANDS[name], params = f?.params.map((p, i) => ({ key: p.n, p, i })).filter(s => s.p.u !== 'beat') ?? []
  const all: Setting[] = ONE_KNOB.has(name) ? [{ key: 'amount', p: AMOUNT, i: 0, part: .01 }] : !bands ? params : [
    ...bands.flatMap((_, b) => ['Frequency', 'Gain', 'Width', 'Threshold', 'Crossover', 'Attack', 'Release', 'Ratio'].flatMap(k => {
      const p = f.params.find(p => p.n === `1: ${k}`), i = name === 'Visual EQ' ? ['Frequency', 'Gain', 'Width'].indexOf(k) + b * 4 : ['Threshold', 'Crossover', 'Attack', 'Release', 'Ratio', 'Gain'].indexOf(k) + b * 6
      return p && k !== 'Crossover' ? [{ key: `${b + 1}: ${k}`, p: { ...p, n: `${b + 1}: ${k}` }, i }] : []
    }).sort((x, y) => x.p.y - y.p.y)),
    ...params.filter(s => !/^\d: /.test(s.key)).map((s, k) => ({ ...s, i: bands.length * 6 + k })),
  ]
  known.set(name, all)
  return all
}
export const laneOf = (l: Pick<Link, 'uid'>, key: string): Lane => `${l.uid}/${key}`
/** The effect and the setting of a lane. Volume, Pan and Blend have none. */
export function find(t: Pick<Track, 'chain'>, lane: Lane) {
  const k = lane.indexOf('/'), link = k < 0 ? undefined : t.chain?.find(l => l.uid === +lane.slice(0, k)), set = link && settingsOf(link.name).find(s => s.key === lane.slice(k + 1))
  return link && set ? { link, set } : null
}
/** The lane that this track shows: without the effect it is Volume again. */
export const laneIn = (t: Track, lane: Lane): Lane => lane === 'volume' || lane === 'pan' || lane === 'blend' && t.chain?.length || find(t, lane) ? lane : 'volume'
const NONE: Point[] = []
export function pointsOf(t: Track, lane: Lane): Point[] {
  const f = find(t, lane)
  return (f ? f.link.auto?.[f.set.key] : t.auto?.[lane as 'volume']) ?? NONE
}
export function withPoints(t: Track, lane: Lane, next: Point[]): Partial<Track> {
  const points = [...next].sort((a, b) => a[0] - b[0]), f = find(t, lane)
  if (!f) return { auto: { ...t.auto, [lane]: points } }
  const { [f.set.key]: _, ...rest } = f.link.auto ?? {}, auto = points.length ? { ...rest, [f.set.key]: points } : rest
  return { chain: t.chain!.map(l => { if (l !== f.link) return l; const { auto: _, ...plain } = l; return Object.keys(auto).length ? { ...plain, auto } : plain }) }
}
export const anyPoints = (l: Pick<Link, 'auto'>) => Object.values(l.auto ?? {}).some(p => p.length > 0)
/** Something on this track moves along points. */
export const moves = (t: Pick<Track, 'auto' | 'chain'>) => Object.values(t.auto ?? {}).some(p => !!p?.length) || !!t.chain?.some(anyPoints)

/** The line at a time, like the core does it (native/core/src/song.rs): flat before the first point and after the last one. */
export function lineAt(points: Point[], time: number): number {
  const i = points.findIndex(p => p[0] > time)
  if (i < 0) return points.at(-1)![1]
  if (!i) return points[0][1]
  const [a, b] = [points[i - 1], points[i]]
  return a[1] + (b[1] - a[1]) * (time - a[0]) / (b[0] - a[0])
}
/** The place of the volume fader at a time: the points replace the fader, they do not multiply. */
export const faderAt = (t: Pick<Track, 'vol' | 'auto'>, time: number) => t.auto?.volume?.length ? lineAt(t.auto.volume, time) : t.vol
/** The value of the slider at a place 0..1, as Link.vals keeps it. */
export const valueOn = (s: Setting, x: number) => s.part ? valueAt(s.p, x) * s.part : valueAt(s.p, x)
/** Without points the line stands at the knob. */
export function knobOf(t: Track, lane: Lane): number {
  const f = find(t, lane)
  return f ? place(f.set.p, Number(f.link.vals[f.set.key] ?? standard(f.link.name, f.set.key) ?? 0) / (f.set.part ?? 1)) : lane === 'volume' ? t.vol : lane === 'pan' ? t.pan : t.blend ?? 1
}
export const laneName = (t: Track, lane: Lane) => lane === 'volume' ? 'Volume' : lane === 'pan' ? 'Pan' : find(t, lane)?.set.p.n ?? 'Blend'
/** What a point does, as in the value box of the slider: "4367 Hz", "5.5 : 1". */
export function laneText(t: Track, lane: Lane, x: number): string {
  if (lane === 'volume' || lane === 'pan') return pointText(lane, x)
  const p = find(t, lane)?.set.p ?? AMOUNT
  return `${valueText(p, valueAt(p, x))}${p.u && ` ${p.u}`}`
}
