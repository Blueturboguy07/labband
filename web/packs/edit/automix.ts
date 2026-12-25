// AutoMix: listens to every track by itself, then sets volume and pan for the chosen genre.
import { dbFader, edit, faderDb, project, type Point, type Track } from '../../store'
import { engine, type Look } from '../../engine'
import type { IconName } from '../../ui'
import { runJob } from '../voice/job'

type Role = 'voice' | 'back' | 'drums' | 'bass' | 'rest'
/** Change of the wanted loudness of voice, drums, bass and the rest in dB, and how far the sides are from the middle. */
export const GENRES: { name: string; icon: IconName; db: [number, number, number, number]; side: number }[] = [
  { name: 'Hip Hop', icon: 'headphones', db: [0, 2, 2, -1], side: .25 },
  { name: 'R&B', icon: 'piano', db: [1, 0, 1, 0], side: .35 },
  { name: 'Pop', icon: 'mic', db: [1.5, 0, -.5, -1], side: .35 },
  { name: 'Electronic', icon: 'sliders', db: [-1, 2, 1, 1], side: .5 },
  { name: 'Rock', icon: 'guitar', db: [0, 1, 0, 1.5], side: .6 },
  { name: 'LoFi', icon: 'tape', db: [-1, -1, 0, 1], side: .3 },
  { name: 'House', icon: 'home', db: [-1, 2.5, 1.5, 0], side: .4 },
  { name: 'Jazz', icon: 'notes', db: [1, -3, 0, 1], side: .5 },
]
const WANT: Record<Role, number> = { voice: -18, back: -24, drums: -19, bass: -21, rest: -24 }

const role = (t: Track, l: Look): Role => {
  const n = t.name.toLowerCase(), inst = String((t.data as { inst?: string } | undefined)?.inst ?? '').toLowerCase()
  if (/\b(drum|kick|snare|hat|hihat|clap|perc|beat|break|cymbal|shaker|tom)/.test(n) || t.kind === 'drums' || t.kind === 'sampler' && l.punch > 9) return 'drums'
  if (t.kind === 'bass' || /bass|808|\bsub\b/.test(`${n} ${inst}`)) return 'bass'
  if (t.kind === 'voice' && /voice|vocal|vox|\brap\b|sing|verse|hook|choir|ad-?lib|up$|down$/.test(n)) return 'voice'
  // A file with a name that says nothing: a voice has most of its strength in the middle tones. A loop of the library is never a voice.
  if (t.kind === 'voice' && !t.regions.some(r => r.clip?.startsWith('lib:')) && !/guitar|piano|keys|synth|pad|pluck|lead|arp|organ|string|sax|flute|bell|brass|chord|melody|loop/.test(n) && l.mid > l.low + 3 && l.mid > l.high + 6) return 'voice'
  return l.low > l.mid + 6 ? 'bass' : 'rest'
}
/** The part of the time of `a` in which one of `others` plays too. */
const together = (a: Track, others: Track[]) => {
  const spans = others.flatMap(t => t.regions.map(r => [r.start, r.start + r.dur])), all = a.regions.reduce((s, r) => s + r.dur, 0) || 1
  return a.regions.reduce((s, r) => s + spans.reduce((m, [x, y]) => Math.max(m, Math.min(y, r.start + r.dur) - Math.max(x, r.start)), 0), 0) / all
}

/** Volume in dB and pan 0..1 of every track that changes. Muted and silent tracks stay as they are. */
export function plan(tracks: Track[], looks: (Look & { track: string })[], genre: (typeof GENRES)[number]) {
  const solo = tracks.some(t => t.solo), look = new Map(looks.map(l => [l.track, l]))
  const on = tracks.filter(t => !t.muted && (!solo || t.solo) && (look.get(t.id)?.loud ?? -99) > -60)
  const leads: Track[] = [], roles = new Map<string, Role>()
  for (const t of on) {
    let r = role(t, look.get(t.id)!)
    if (r === 'voice') { if (leads.length && together(t, leads) > .5) r = 'back'; else leads.push(t) }
    roles.set(t.id, r)
  }
  const [voice, drums, bass, rest] = genre.db, more: Record<Role, number> = { voice, back: voice, drums, bass, rest }, many = (r: Role) => on.filter(t => roles.get(t.id) === r).length
  const out = on.map(t => {
    const r = roles.get(t.id)!, l = look.get(t.id)!, want = WANT[r] + more[r] - (r === 'voice' ? 0 : 7 * Math.log10(many(r)))
    return { id: t.id, r, db: want - l.loud, peak: want + l.punch, pan: .5 }
  })
  // The sides: the tracks of one kind go left and right by turns. The bass, the lead voice and wide sounds stay in the middle.
  for (const r of ['back', 'rest'] as const) {
    const some = out.filter(o => o.r === r && look.get(o.id)!.wide < .12)
    if (some.length > 1) some.forEach((o, i) => { o.pan = .5 + (i % 2 ? .5 : -.5) * genre.side * (some.length === 2 || i < 2 ? .7 : 1) })
  }
  out.filter(o => o.r === 'drums' && /hat|perc|shaker|cymbal/i.test(tracks.find(t => t.id === o.id)!.name)).forEach((o, i) => { o.pan = .5 + (i % 2 ? -.2 : .2) * genre.side })
  // The mix is as loud as it can be: the sum of the peaks comes just under full level.
  const top = 10 * Math.log10(out.reduce((s, o) => s + 10 ** (o.peak / 10), 0) || 1e-9), down = Math.max(top + 1, ...out.map(o => Math.min(6, o.db - 6)))
  return out.map(o => ({ id: o.id, db: Math.max(-40, Math.min(6, o.db - down)), pan: o.pan }))
}

export const autoMix = (genre: (typeof GENRES)[number]) => runJob('AutoMix', () => engine.mix(), looks => {
  const p = project.get(), set = new Map(plan(p.tracks, looks, genre).map(o => [o.id, o]))
  if (!set.size) throw new Error('no_sound')
  edit({ tracks: p.tracks.map(t => {
    const o = set.get(t.id)
    if (!o) return t
    const { volume = [], pan = [] } = t.auto ?? {}, mean = (a: Point[], f: (v: number) => number) => a.reduce((s, x) => s + f(x[1]), 0) / a.length
    const db = volume.length ? o.db - mean(volume, v => Math.max(-40, faderDb(v))) : 0, side = pan.length ? o.pan - mean(pan, v => v) : 0
    return { ...t, vol: dbFader(o.db), pan: o.pan, ...(t.auto ? { auto: { ...t.auto,
      ...(volume.length ? { volume: volume.map(([at, v]): Point => [at, v <= .0005 ? v : dbFader(faderDb(v) + db)]) } : {}),
      ...(pan.length ? { pan: pan.map(([at, v]): Point => [at, Math.max(0, Math.min(1, v + side))]) } : {}) } } : {}) }
  }) })
  return 'AutoMix applied. Volumes and panning for unmuted tracks, including automation, have been adjusted.'
})
