// AutoMix: listens to every track by itself, then sets volume and pan for the chosen genre and the words of the user.
import { dbFader, edit, faderDb, makeStore, project, ui, type Track } from '../../store'
import { engine, type Look } from '../../engine'
import type { IconName } from '../../ui'
import { runJob } from '../voice/job'
import { own } from '../../lang'
import { MIX, english } from '../../lang/words'

type Role = 'voice' | 'back' | 'drums' | 'bass' | 'rest'
/** Change of the wanted loudness of voice, drums, bass and the rest in dB, and how far the sides are from the middle. */
export type Genre = { name: string; icon: IconName; db: [number, number, number, number]; side: number }
export const GENRES: Genre[] = [
  { name: 'Hip Hop', icon: 'headphones', db: [0, 2, 2, -1], side: .25 },
  { name: 'R&B', icon: 'piano', db: [1, 0, 1, 0], side: .35 },
  { name: 'Pop', icon: 'mic', db: [1.5, 0, -.5, -1], side: .35 },
  { name: 'Rock', icon: 'guitar', db: [0, 1, 0, 1.5], side: .6 },
  { name: 'Indie', icon: 'keys', db: [.5, 0, 0, 1], side: .5 },
  { name: 'Metal', icon: 'flame', db: [-1, 2, 0, 2], side: .7 },
  { name: 'LoFi', icon: 'tape', db: [-1, -1, 0, 1], side: .3 },
  { name: 'Electronic', icon: 'sliders', db: [-1, 2, 1, 1], side: .5 },
  { name: 'House', icon: 'reel', db: [-1, 2.5, 1.5, 0], side: .4 },
  { name: 'Jazz', icon: 'notes', db: [1, -3, 0, 1], side: .5 },
  { name: 'Other', icon: 'note', db: [0, 0, 0, 0], side: .35 },
]
/** The suggestions under the text field. */
export const IDEAS = ['Soften the mix', 'Louder bass', 'Louder drums', 'Make it brighter', 'More prominent vocals', 'Less crowded', 'Wider stereo field', 'Make it more balanced']
const NOT = /\b(?:not|no|without)\b/, WANT_NOT = /\b(?:i )?(?:don'?t|do not) (?:want|like|need)\b/g, LEAVE = /\b(?:don'?t|do not|never)\b/, OTHER = /\b(?:reverb|echo|delay|auto-?tune|effects?|compress\w*|distort\w*|tempo|speed|faster|slower)\b/
/** What the words of the user ask for: dB for a part or for one track by its name, and the width. */
export type Wish = { db: [number, number, number, number]; tracks: Map<string, number>; bright: number; side: number; even: boolean }
const PARTS: [RegExp, number][] = [[/\b(vocals?|voices?|vox|sing(er|ing)?|rap|lead|hook|verse)\b/, 0], [/\b(drums?|beat|kick|snare|hats?|hi-?hats?|percussion|claps?|cymbals?)\b/, 1], [/\b(bass|808s?|sub|low end)\b/, 2], [/\b(guitars?|piano|keys|synths?|pads?|melod(y|ies)|instruments?|samples?|strings?|chords?|loops?|music)\b/, 3]]
const UP = /\b(louder|loud|more|up|raise|boost|increase|bring out|prominent|forward|upfront|stronger|heavier|bigger|turn up|punch(y|ier)?)\b/, DOWN = /\b(quieter|quiet|less|lower|down|reduce|decrease|softer|soften|pull back|back|cut|smaller|too loud|too much)\b/
/** False: no word of the text is known. */
export const heard = (w: Wish) => w.db.some(Boolean) || w.tracks.size > 0 || !!w.bright || w.side !== 1 || w.even
/** With an English app, a text in Spanish or Portuguese is heard too. */
export function wishOf(words: string, tracks: Pick<Track, 'id' | 'name'>[]): Wish { const w = read(words, tracks); return heard(w) ? w : read(words, tracks, true) }
function read(words: string, tracks: Pick<Track, 'id' | 'name'>[], any = false): Wish {
  const w: Wish = { db: [0, 0, 0, 0], tracks: new Map(), bright: 0, side: 1, even: false }
  for (const part of english(words, MIX, any).split(/[.,;\n]| and (?=[^,.]*\b(?:louder|quieter|more|less|lower|raise|boost|reduce|wider|softer)\b)| but /)) {
    // "not loud enough" is "more loud", "less quiet" is "louder", "I don't want" is "not". A line about a thing that AutoMix cannot change, or with "don't", changes nothing.
    const line = part.replace(WANT_NOT, 'not').replace(/\bnot (\w+ )?enough\b/, (_, w = '') => 'more ' + w).replace(/\bmore (quiet|soft)\b/, 'quieter').replace(/\bless (quiet|soft)\b/, 'louder')
    if (!line.trim() || LEAVE.test(line) || OTHER.test(line)) continue
    const slight = /\b(a bit|slightly|a little|little)\b/.test(line) ? .5 : /\b(much|a lot|way|very|really)\b/.test(line) ? 1.7 : 1
    const not = NOT.test(line), too = /\btoo (loud|much|strong)\b/.test(line), low = /\b(?:too|not so) (quiet|soft|low)\b/.test(line), soft = too || DOWN.test(line.replace(/\btoo loud\b/, ''))
    const by = (low || !too && UP.test(line) && !/\bless\b/.test(line) && !not ? 2.5 : soft || not && UP.test(line) ? -2.5 : 0) * slight
    // "less bright", "not so bright" and "too bright" ask for the other side.
    const turn = not || /\b(?:less|too)\b/.test(line) ? -1 : 1
    const own = tracks.filter(t => t.name.trim().length > 1 && line.includes(english(t.name.trim(), MIX)))
    if (by && own.length) { for (const t of own) w.tracks.set(t.id, (w.tracks.get(t.id) ?? 0) + by); continue }
    const parts = PARTS.filter(p => p[0].test(line))
    if (by && parts.length) { for (const [, i] of parts) w.db[i] += by; continue }
    if (/\b(wide|wider|width|spread|stereo|spacious|open)\b/.test(line)) w.side = Math.min(2.2, w.side * (turn < 0 || by < 0 || /\b(narrow|mono)\b/.test(line) ? .4 : 1 + .7 * slight))
    else if (/\b(narrow|narrower|mono|centered)\b/.test(line)) w.side = 0
    if (/\b(bright|brighter|crisp|airy|air|sparkle|clear|clearer)\b/.test(line)) w.bright += 1.5 * slight * turn
    if (/\b(dark|darker|warm|warmer|mellow)\b/.test(line)) w.bright -= 1.5 * slight * turn
    if (/\b(crowded|muddy|cluttered|busy|space|room|clean|cleaner)\b/.test(line)) { w.db[3] -= 2 * slight; w.side = Math.min(2.2, w.side * 1.3) }
    if (/\b(soften|softer|gentle|calm|smooth|smoother)\b/.test(line)) { w.db[1] -= 2 * slight * turn; w.db[3] -= 1 * slight * turn }
    if (/\b(punch|punchy|punchier|hard|harder|energy|energetic)\b/.test(line)) { w.db[1] += 1.5 * slight * turn; w.db[2] += 1 * slight * turn }
    if (/\b(balanced?|even|level|equal|flat)\b/.test(line)) w.even = true
  }
  return w
}
const NONE: Wish = { db: [0, 0, 0, 0], tracks: new Map(), bright: 0, side: 1, even: false }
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
export function plan(tracks: Track[], looks: (Look & { track: string })[], genre: Pick<Genre, 'db' | 'side'>, wish: Wish = NONE) {
  const solo = tracks.some(t => t.solo), look = new Map(looks.map(l => [l.track, l]))
  const on = tracks.filter(t => !t.muted && (!solo || t.solo) && (look.get(t.id)?.loud ?? -99) > -60)
  const leads: Track[] = [], roles = new Map<string, Role>()
  for (const t of on) {
    let r = role(t, look.get(t.id)!)
    if (r === 'voice') { if (leads.length && together(t, leads) > .5) r = 'back'; else leads.push(t) }
    roles.set(t.id, r)
  }
  const width = Math.min(1, genre.side * wish.side), [voice, drums, bass, rest] = genre.db.map((d, i) => (wish.even ? d * .4 : d) + wish.db[i]), more: Record<Role, number> = { voice, back: voice, drums, bass, rest }, many = (r: Role) => on.filter(t => roles.get(t.id) === r).length
  const out = on.map(t => {
    const r = roles.get(t.id)!, l = look.get(t.id)!, tilt = l.high - l.low, want = WANT[r] + more[r] - (r === 'voice' ? 0 : 7 * Math.log10(many(r))) + (wish.tracks.get(t.id) ?? 0) + (wish.bright ? wish.bright * Math.max(-1, Math.min(1, (tilt + 12) / 12)) : 0)
    return { id: t.id, r, db: want - l.loud, peak: want + l.punch, pan: .5 }
  })
  // The sides: the tracks of one kind go left and right by turns. The bass, the lead voice and wide sounds stay in the middle.
  for (const r of ['back', 'rest'] as const) {
    const some = out.filter(o => o.r === r && look.get(o.id)!.wide < .12)
    if (some.length > 1) some.forEach((o, i) => { o.pan = .5 + (i % 2 ? .5 : -.5) * width * (some.length === 2 || i < 2 ? .7 : 1) })
  }
  out.filter(o => o.r === 'drums' && /hat|perc|shaker|cymbal/i.test(tracks.find(t => t.id === o.id)!.name)).forEach((o, i) => { o.pan = .5 + (i % 2 ? -.2 : .2) * width })
  // The mix is as loud as it can be: the sum of the peaks comes just under full level.
  const top = 10 * Math.log10(out.reduce((s, o) => s + 10 ** (o.peak / 10), 0) || 1e-9), down = Math.max(top + 1, ...out.map(o => Math.min(6, o.db - 6)))
  return out.map(o => ({ id: o.id, db: Math.max(-40, Math.min(6, o.db - down)), pan: o.pan }))
}

/** What AutoMix changed, for the page "What's changed". */
export type Change = { id: string; name: string; kind: string; color: number; db: number; pan: number | null }
export const mixed = makeStore<{ text: string; list: Change[] }>({ text: '', list: [] })
const words = (names: string[]) => { const l = names.map(own); return l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` }
/** Tells in two sentences what happened to which track. */
export function story(list: Change[], still: string[]) {
  const up = list.filter(c => c.db > .4), down = list.filter(c => c.db < -.4), wide = list.filter(c => c.pan !== null && Math.abs(c.pan - .5) > .02), is = (l: unknown[]) => l.length > 1 ? 'are' : 'is'
  const one = down.length ? `${words(down.map(c => c.name))} ${is(down)} pulled back${up.length ? ` to give ${words(up.map(c => c.name))} more room` : ' so the mix has room to breathe'}.` : up.length ? `${words(up.map(c => c.name))} ${is(up)} brought forward.` : 'The levels already fit together.'
  const two = wide.length ? `${words(wide.map(c => c.name))} ${is(wide)} spread outward to clear space in the middle${still.length ? `, while ${words(still)} ${still.length > 1 ? 'remain' : 'remains'} untouched` : ''}.` : still.length ? `${words(still)} ${still.length > 1 ? 'remain' : 'remains'} untouched.` : ''
  return `${one} ${two}`.trim()
}
const half = (x: number) => Math.round(x * 2) / 2
export const autoMix = (genre: Genre, text: string) => runJob('AutoMix', () => engine.mix(), looks => {
  const p = project.get(), set = new Map(plan(p.tracks, looks, genre, wishOf(text, p.tracks)).map(o => [o.id, o])), list: Change[] = [], still: string[] = []
  if (!set.size) throw new Error('no_sound')
  const tracks = p.tracks.map(t => {
    const o = set.get(t.id), autoVol = !!t.auto?.volume?.length, autoPan = !!t.auto?.pan?.length
    if (!o || autoVol && autoPan) return t
    // A line of automation is the wish of the user: AutoMix does not touch it.
    const was = Math.max(-40, faderDb(t.vol)), db = autoVol ? 0 : half(o.db - was), pan = autoPan ? t.pan : Math.round(o.pan * 20) / 20
    const c: Change = { id: t.id, name: t.name, kind: t.kind, color: t.color, db: Math.abs(db) < .4 ? 0 : db, pan: Math.abs(pan - t.pan) < .02 ? null : pan }
    if (!c.db && c.pan === null) { still.push(t.name); return t }
    list.push(c)
    return { ...t, vol: c.db ? dbFader(was + c.db) : t.vol, pan }
  })
  mixed.set({ list, text: story(list, still) })
  if (list.length) edit({ tracks })
  return { text: 'AutoMix applied. Skipped muted, silent, or fully automated tracks.', label: 'View changes', run: () => ui.set({ slot: 'mixChanges' }) }
}, 'Mixing your project...')
