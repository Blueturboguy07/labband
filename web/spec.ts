// The song as the sound core wants it: seconds, plain numbers, no loops and no patterns (native/core/src/control.rs).
import { barSeconds, beatSeconds, heardEnd, loopSeconds, songEnd, type Link, type Project, type Region, type Track } from './store'
import { hitsOf, wheelsOf } from './midi'
import { BANDS, BEATS, FX, ONE_KNOB, dropsOf, standard } from './packs/voice/data'
import { drums, keys, loopPack, sampler, wheelTouch } from './packs/beats/song'
import { packInfo } from './packs/beats/library'
import { masterChain } from './packs/edit/master-sound'
import { settingsOf } from './auto'

/** Parts of a whole note, in the order of BEATS. */
const PART = BEATS.map(b => { const [, n, more] = /^1\/(\d+)(.?)$/.exec(b)!; return 1 / +n * (more === 'T' ? 2 / 3 : more === '.' ? 1.5 : 1) })
const SHAPES = ['Lowshelf', 'Peak', 'Highshelf', 'Highpass', 'Lowpass', 'Notch', 'Bandpass']

/** The settings of an effect as a row of numbers: first the sliders from top to bottom, then the lists. */
export function numbers(l: Pick<Link, 'name' | 'vals' | 'old'>, tempo: number): number[] {
  const f = FX[l.name], get = (k: string) => l.vals[k] ?? standard(l.name, k) ?? 0
  if (ONE_KNOB.has(l.name)) return [Number(get('amount'))]
  if (l.name === 'Visual EQ') return [1, 2, 3].flatMap(b => get(`${b}: On`) === 'Off' ? [1000, 0, .5, 1] : [+get(`${b}: Frequency`), +get(`${b}: Gain`), +get(`${b}: Width`), Math.max(0, SHAPES.indexOf(String(get(`${b}: Type`))))])
  if (BANDS[l.name]) {
    const solo = [1, 2, 3, 4].some(b => get(`${b}: Solo`) === 'On')
    return [...[1, 2, 3, 4].flatMap(b => {
      const [thr, cross, att, rel, ratio, gain] = ['Threshold', 'Crossover', 'Attack', 'Release', 'Ratio', 'Gain'].map(k => +get(`${b}: ${k}`)), off = get(`${b}: On`) === 'Off'
      return [off ? 0 : thr, cross, att, rel, off ? 1 : ratio, solo && get(`${b}: Solo`) !== 'On' ? -90 : off ? 0 : gain]
    }), +get('Input'), +get('Output')]
  }
  return [...f.params.map(p => {
    if (p.u !== 'beat') return +get(p.n)
    const rate = p.n.endsWith('Rate'), unit = l.vals[`${p.n} unit`]
    if (unit === 'Hz' || unit === 'ms') { const v = +(l.vals[`${p.n} ${unit}`] ?? (rate ? 2 : 500)); return rate ? v : v / 1000 }
    const s = 240 / tempo * PART[Math.max(0, Math.min(8, Math.round(+get(p.n))))]
    return rate ? 1 / s : s
  }), ...dropsOf(l).map(d => Math.max(0, d.o.findIndex(o => o[0] === get(d.n))))]
}
/** The settings that move along points: the place in the numbers above, the ends of the slider, and the points. A band that is off, or silent because another one is solo, stays silent. */
function lines(l: Omit<Link, 'uid'>) {
  const solo = [1, 2, 3, 4].some(b => l.vals[`${b}: Solo`] === 'On')
  return settingsOf(l.name).flatMap(({ key, p, i, part = 1 }) => {
    const points = l.auto?.[key], band = /^\d: /.test(key) && key[0]
    if (!points?.length || band && (l.vals[`${band}: On`] === 'Off' || solo && key.endsWith('Gain') && l.vals[`${band}: Solo`] !== 'On')) return []
    return [{ i, min: p.min * part, max: p.max * part, ...(p.log ? { log: true } : {}), points }]
  })
}
/** The core knows the effects with the sound of an older version as "Studio Reverb 1". */
const chain = (list: Omit<Link, 'uid'>[] | undefined, tempo: number) => (list ?? []).filter(l => FX[l.name]).map(l => ({ name: l.old ? `${l.name} 1` : l.name, on: l.on, v: numbers(l, tempo), ...(l.auto ? { auto: lines(l) } : {}) }))

const TRIG = { Gate: 0, 'One–Shot': 1, Loop: 2 }, GROUPS = ['None', '1', '2', '3', '4']
const letter = (s: string) => ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'].indexOf(s.split('/')[0])
/** A cropped pad uses a part of its file. */
const inside = (x: { range?: [number, number] }, at: number) => { const [a, b] = x.range ?? [0, 1]; return a + (b - a) * at }
function sound(t: Track, p: Project) {
  switch (t.kind) {
    case 'instrument': { const k = keys(t); return { k: 'keys', inst: k.inst, ...(k.dials ? { dials: k.dials } : {}) } }
    case 'drums': return { k: 'drums', kit: drums(t).kit }
    case 'looper': { const pack = loopPack(t), i = packInfo(pack); return { k: 'loops', pack, tempo: p.tempo, key: i.key, genre: i.genre } }
    case 'sampler': { const s = sampler(t); return { k: 'pads', kit: s.kit ?? '', key: packInfo(s.kit ?? '').key, pads: s.pads.map(x => x && { ...(x.clip ? { clip: x.clip } : { voice: x.voice ?? 0 }), from: inside(x, x.start), to: inside(x, x.end), trig: TRIG[x.trig], group: Math.max(0, GROUPS.indexOf(x.group)), knobs: x.knobs, ...(x.law ? { law: x.law } : {}), back: !!x.reversed, loud: !!x.loud }) } }
    default: return null
  }
}
type Piece = { at: number; dur: number; from: number; speed: number; semis: number; rise: number; fall: number; back: boolean; /** The fades of the whole region: start, fade in, end, fade out. */ long?: number[]; /** The whole moved note, when the region has only a part of it. */ wide?: number[] }
/** Retune: the piece is cut at the borders of the moved notes. Short crossfades hide the cuts. A part that sounds backwards has its first cut at its end. */
function tuned<P extends Piece>(x: P, tunes: [number, number, number][]): P[] {
  const end = x.from + x.dur * x.speed, X = .006, cuts = [...new Set([x.from, end, ...tunes.flatMap(t => [t[0], t[1]])].filter(c => c >= x.from && c <= end))].sort((a, b) => a - b)
  // A fade that ends in the first or in the last part stays there.
  const side = (i: number) => (cuts[i + 1] - cuts[i]) / x.speed, ends = [side(0), side(cuts.length - 2)], [head, tail] = x.back ? ends.reverse() : ends, over = x.rise > head || x.fall > tail
  return cuts.slice(1).flatMap((b, i) => {
    const a = cuts[i], t = tunes.find(t => t[0] < b - .001 && t[1] > a + .001), semis = x.semis + (t?.[2] ?? 0), first = i === 0, last = i === cuts.length - 2
    if (b - a < .002) return []
    const more = last ? 0 : X, dur = (b - a) / x.speed + more, at = x.back ? x.at + (end - b) / x.speed - more : x.at + (a - x.from) / x.speed
    return [{ ...x, at, dur, from: a, semis, rise: (x.back ? last : first) ? over ? 0 : x.rise : X, fall: (x.back ? first : last) ? over ? 0 : x.fall : X, ...(over ? { long: [x.at, x.rise, x.at + x.dur, x.fall] } : {}), ...(t && (t[0] < a - .001 || t[1] > b + .001) ? { wide: [t[0], t[1]] } : {}) }]
  })
}
/** A region with all its loop copies. */
export function pieces(p: Project, r: Region) {
  if (!r.clip) return []
  const out = [], edge = r.edge?.of === r.clip ? { head: r.edge.head, tail: r.edge.tail } : {}, speed = r.speed ?? 1, whole = loopSeconds(p, r), off = r.offset ?? 0
  for (let at = 0; at < whole - .001; at += r.dur) {
    const dur = Math.min(r.dur, whole - at)
    // A take can begin after the start of the region or end before its end: the rest is silent.
    const low = r.reversed ? off + (r.dur - dur) * speed : off, a = Math.max(0, -low), b = Math.max(0, low + dur * speed - (r.takes ? r.len ?? Infinity : Infinity))
    if (r.dur < .001) break
    if (a + b >= dur * speed - .001) continue
    const one = { clip: r.clip, at: r.start + at + (r.shift ?? 0) / 1000 + (r.reversed ? b : a) / speed, dur: dur - (a + b) / speed, from: low + a, speed, semis: r.transpose ?? 0, gain: r.gain ?? 0, rise: r.fadeIn ?? 0, fall: dur < r.dur ? 0 : r.fadeOut ?? 0, back: !!r.reversed, quiet: !!r.denoised, ...edge }
    const tunes = r.tunes?.filter(t => t[2])
    out.push(...tunes?.length ? tuned(one, tunes) : [one])
  }
  return out
}
/** The song as a file that ends at `end`. A loop "until next" with nothing after it goes on to minute 15, and nothing else in the song does: in a file it ends there too. */
export function ended(p: Project, end: number): Project {
  const far = (r: Region) => !!r.loop && r.loop < 0 && r.start + loopSeconds(p, r) > end + .001
  return p.tracks.some(t => t.regions.some(far)) ? { ...p, tracks: p.tracks.map(t => t.regions.some(far) ? { ...t, regions: t.regions.map(r => far(r) ? { ...r, loop: Math.max(r.dur, end - r.start) / barSeconds(p) } : r) } : t) } : p
}
// A drag changes one track many times: the other tracks keep their finished part.
let kept = new WeakMap<Track, { p: string; v: object }>()
const body = (p: Project, t: Track) => {
  const sign = `${p.tempo} ${p.beats} ${p.note}`, old = kept.get(t)
  if (old?.p === sign) return old.v
  const x = t.pitch, v = {
    id: t.id, vol: t.vol, pan: t.pan, volume: t.auto?.volume ?? [], pans: t.auto?.pan ?? [], sound: sound(t, p),
    audio: t.regions.flatMap(r => pieces(p, r)), // For the core, a wheel is a note below all keys.
    hits: [...wheelsOf(t.regions, p).map(w => [w.at, .001, ...wheelTouch(w.k, w.v)]), ...hitsOf(t, true, p).map(h => [h.at, h.dur, h.m, h.v])],
    pitch: x?.on && x.knob > 0 ? { key: x.scale === 'Custom' ? 0 : Math.max(0, letter(x.keyRoot)), scale: x.scale === 'Custom' ? `Custom:${x.notes ?? '1'.repeat(12)}` : x.scale, amount: x.knob, effect: x.old ? `${x.effect} ${+x.old}` : x.effect, harmony: x.harmony, algo: x.algo } : null,
    fx: chain(t.chain, p.tempo), blend: t.blend ?? 1, ...(t.auto?.blend?.length ? { blends: t.auto.blend } : {}), ...(t.frozen ? { frozen: true } : {}),
  }
  kept.set(t, { p: sign, v })
  return v
}
export function specOf(p: Project) {
  const solo = p.tracks.some(t => t.solo), end = songEnd(p), bar = barSeconds(p)
  return {
    ...(p.live ? { live: true } : {}), tracks: p.tracks.map(t => ({ ...body(p, t), silent: t.muted || solo && !t.solo })),
    beat: beatSeconds(p), beats: p.beats, click: p.metronome, clickGain: p.metVol, cycle: p.cycle ? [p.cycleFrom * bar, p.cycleTo * bar] : null, end, heard: heardEnd(p),
    master: p.master, masterFx: chain(masterChain(p.mastering, p.masterMix), p.tempo), armed: p.selectedTrack ?? '',
  }
}
/** Sound files that a text (a saved song) names. */
export const clipsIn = (text: string) => text.match(/\b(?:take|file)-[0-9a-f]+-\d+(?:-\d+)?/g) ?? []
