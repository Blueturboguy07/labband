// Brings songs from BandLab (or another app): ZIP files, stems and MIDI files become projects that sound the same.
// The heavy work is in native/core/src/bring.rs. This file reads the names, puts each track in its place and checks the levels.
import { beatSeconds, edit, emptyProject, freshId, makeStore, nextColor, project, shelf, stop, takeTempo, track, ui, VOL0, type Note, type Region, type Track } from '../../store'
import { changed, deleteForever, importProject, load, openSaved, saveProject } from '../../keep'
import { engine, levels, type Clip } from '../../engine'
import { plugin, run, type Incoming } from '../../studio'
import { real, say } from '../../device'
import { own as asIs, t as inWords } from '../../lang'
import { REAL_KIT, keysData, kitPads } from '../beats/song'
import { KIT_LEVEL, OLD_KIT, kitFits, kitNamed, levelsOf, realOf } from '../beats/gm'
import { tempoOf } from '../tools/split'
import { bare, doneSong, DRUMS, last, level, numbers, pairs, plain, shortNames, songFolders, songName, tempoIn, unnumbered } from './names'

type Part = { clip: string; at: number; seconds: number }
type Line = { name: string; /** The name of the instrument in the file. */ sound?: string; channel: number; program: number; /** At the first note, 0 to 127. */ volume?: number | null; expression?: number | null; pan?: number | null; /** LabBand wrote the file. */ own?: boolean; notes: [at: number, len: number, m: number, v: number][] }
/** One file of the user. A file with sound becomes a track, a MIDI file one track for each line. */
export type Row = {
  id: string; /** The name of the file, and the short name of the track. */ name: string; title: string; kind: 'sound' | 'notes'; state: 'wait' | 'work' | 'ok' | 'bad'; error?: string
  /** Number of the sound in the core, for the check of the levels. */
  n?: number; seconds: number; parts: Part[]; lines: Line[]; stereo?: boolean; bpm?: number; beats?: number; note?: number
  muted: boolean; vol: number; pan: number; gain: number
}
export type Song = {
  id: string; name: string; /** The user or the ZIP gave the name. */ named: boolean; zip: boolean; rows: Row[]; tempo: number; beats: number; note: number
  /** Where the tempo comes from. */
  from: 'notes' | 'file' | 'name' | 'guess' | 'hand' | ''
  /** The finished song among the files, and what the check says. */
  mix: string | null; check: 'same' | 'levels' | 'other' | null
}
export const move = makeStore({ songs: [] as Song[], busy: false, copying: false, part: 0 })
/** The questions of the first start are over. */
export const seen = () => !!shelf.get().extra.moved
export const markSeen = () => { if (!seen()) shelf.set({ extra: { ...shelf.get().extra, moved: Date.now() } }) }

const SOUND = /\.(wav|wave|bwf|aif|aiff|aifc|caf|flac|m4a|mp4|mov|aac|mp3|mpga|mpeg|mpg|ogg|oga|opus|wma|amr|3gp|webm|mkv)$/i, NOTES = /\.(mid|midi|kar)$/i, PROJECT = /\.labband$/i
const MIX = /\b(mix ?down|final ?mix|full ?(mix|song)|master(ed)?|stereo ?(mix|out))\b/i

const patch = (song: string, f: (s: Song) => Song) => move.set({ songs: move.get().songs.map(s => s.id === song ? f(s) : s) })
const patchRow = (song: string, row: string, p: Partial<Row>) => patch(song, s => ({ ...s, rows: s.rows.map(r => r.id === row ? { ...r, ...p } : r) }))
const find = (id: string) => move.get().songs.find(s => s.id === id)
const newSong = (name: string, zip: boolean): Song => ({ id: freshId(), name, named: !!name, zip, rows: [], tempo: 0, beats: 4, note: 4, from: '', mix: null, check: null })
const newRow = (name: string, midi = NOTES.test(name)): Row => ({ id: freshId(), name, title: bare(name), kind: midi ? 'notes' : 'sound', state: 'wait', seconds: 0, parts: [], lines: [], muted: false, vol: VOL0, pan: .5, gain: 0 })

/** What one import has on the phone: files in the folder `import`, sketches and sounds in the core. Its end removes these and nothing else: the next import can be at work already. */
type Own = { files: string[]; of: number[]; clips: string[]; /** Projects from project files. */ whole: string[]; /** The person stopped it. */ over: () => boolean; /** Start of the file in work, and 0..1 of it. */ from: number; part: () => number }
const own = (over: () => boolean): Own => ({ files: [], of: [], clips: [], whole: [], over, from: performance.now(), part: () => 0 })
/** What comes later (a decoder does not stop) goes with the next call. */
async function clear(o: Own) {
  const [files, of, drop] = [o.files.splice(0), o.of.splice(0), o.clips.splice(0)]
  if (files.length + of.length + drop.length) await run('bring.end', { files, of, drop }).catch(() => {})
  for (const id of o.whole.splice(0)) await deleteForever(id).catch(() => {})
}

/** Files of an import that the person stopped before it began. */
export const forget = (files: Incoming[]) => { void clear({ ...own(() => true), files: files.map(f => f.file) }) }

/** What a file is. `midi`: it begins like one. Many file apps give a MIDI file no ending, and Android would play its notes as a sound. */
const look = async (file: string) => (await run<{ zip: boolean; midi?: boolean; files: { i: number; name: string; size: number }[] }>('bring.list', { file })).result

/** A fault of one file, with the name of the file. The table of the languages has only the fault. */
const blame = (name: string, e: unknown) => ui.set({ toast: `${asIs(last(name))}: ${inWords(say(e))}` })

type Job = { song: string; row: string; get: (row: string) => Promise<string> }
let queue: Promise<void> = Promise.resolve(), stopped = 0
const fresh = () => { const mine = stopped; return own(() => mine !== stopped) }
/** The import of the page. More files can come until its end. */
let page = fresh()
/** Takes the files that the user chose, or that another app sent. The rows show at once, then the work goes from file to file. */
export function add(files: Incoming[]) {
  const o = page
  o.files.push(...files.map(f => f.file))
  move.set({ busy: true })
  // More files can wait behind these. Only the last ones end the work: before, "Open in Studio" left the others out.
  const mine: Promise<void> = queue.then(() => take(files, o, () => queue === mine)).catch(e => { if (!o.over()) ui.set({ toast: say(e) }) }).then(() => { if (o.over()) void clear(o); else if (queue === mine) move.set({ busy: false, part: 0 }) })
  return queue = mine
}
/** `end`: no more files wait behind these. */
async function take(files: Incoming[], o: Own, end: () => boolean) {
  const off = o.over
  const jobs: Job[] = [], touched = new Set<string>()
  const put = (song: string, name: string, get: Job['get'], midi?: boolean) => { const row = newRow(name, midi); patch(song, s => ({ ...s, rows: [...s.rows, row] })); jobs.push({ song, row: row.id, get }); touched.add(song) }
  let bad = false
  for (const f of files) {
    if (off()) return
    const wrong = (e: unknown) => { if (!off()) blame(f.name, e) }, take = () => importProject(f.file, off).then(id => { if (id) o.whole.push(id) }, e => { bad = true; wrong(e); void run('bring.end', { files: [f.file], of: [], drop: [] }).catch(() => {}) })
    if (PROJECT.test(f.name)) { await take(); continue }
    const result = await look(f.file).catch(e => { wrong(e); return null })
    if (off()) return
    if (!result) continue
    // A chat app can change the name of a project file.
    if (result.files?.some(e => e.name === 'labband.json')) { await take(); continue }
    if (!result.zip) {
      if (!result.midi && !SOUND.test(f.name) && !NOTES.test(f.name) && /\.\w{1,5}$/.test(f.name)) { ui.set({ toast: `${last(f.name)} is not a sound, MIDI or ZIP file` }); continue }
      let loose = move.get().songs.find(s => !s.zip)
      if (!loose) { loose = newSong('', false); move.set({ songs: [...move.get().songs, loose] }) }
      put(loose.id, f.name, async () => f.file, result.midi || undefined)
      continue
    }
    const good = result.files.filter(e => SOUND.test(e.name) || NOTES.test(e.name))
    if (!good.length) { ui.set({ toast: `${last(f.name)} has no tracks` }); continue }
    // An archive with one folder for each song gives one project for each folder.
    const home = songFolders(good.map(e => e.name))
    for (const d of new Set(home)) {
      const s = newSong(songName(d ? `${last(d)}.zip` : f.name) || 'Imported Song', true)
      move.set({ songs: [...move.get().songs, s] })
      for (const [k, e] of good.entries()) if (home[k] === d) put(s.id, e.name, async row => {
        const { file } = (await run<{ file: string }>('bring.take', { file: f.file, i: e.i })).result
        o.files.push(file)
        // The name can be wrong here too: notes with the name of a sound.
        if (!NOTES.test(e.name) && (await look(file).catch(() => null))?.midi && !off()) { patchRow(s.id, row, { kind: 'notes' }); rename(s.id) }
        return file
      })
    }
  }
  if (off()) return
  // The last files tell where the person goes. The first project file closed the import, and the files behind it got lost without a word.
  if (o.whole.length && end()) { if (!move.get().songs.length) return arrived(o, end); o.whole = []; ui.set({ toast: 'Project imported' }) }
  // A project file that does not open changes nothing: the page from before is back.
  else if (bad && end() && !move.get().songs.length) return ui.set({ slot: ui.get().panel === 'library' ? 'library' : null, panel: null })
  touched.forEach(rename)
  let done = 0
  for (const j of jobs) {
    if (off()) return
    const there = () => find(j.song)?.rows.some(r => r.id === j.row)
    if (!there()) { done++; continue }
    patchRow(j.song, j.row, { state: 'work' })
    o.from = performance.now()
    o.part = () => 0
    try {
      const file = await j.get(j.row), more = find(j.song)!.rows.find(r => r.id === j.row)!.kind === 'notes' ? await notes(file) : await sound(file, o)
      if (off()) return
      if (there()) patchRow(j.song, j.row, { ...more, state: 'ok' })
    } catch (e) {
      if (off()) return // the user stopped the import, so its files are gone
      patchRow(j.song, j.row, { state: 'bad', error: say(e) })
    }
    move.set({ part: ++done / jobs.length })
  }
  for (const id of touched) if (!off() && find(id)) await check(id)
}
/** The decoder of the phone needs about this part of the time. */
const DECODE = .6
/** The core takes the file in. Its number still shows the end of the work before, until this work begins. */
function taking(o: Own, from: number) { let old = levels.done; o.part = () => { if (levels.done !== old) old = -1; return from + (old < 0 ? (1 - from) * levels.done / 100 : 0) } }
/** 0..1 for the bar. It moves from the first moment on, also while the phone copies and opens the file.
 *  In 25 steps: each paint takes time from the decoder. A bar that moved all the time made it 4 times slower on an emulator. */
const bar = (o: Own) => Math.round(25 * (.1 * (1 - Math.exp((o.from - performance.now()) / 1000)) + .9 * o.part())) / 25
export const working = () => bar(page)
async function sound(file: string, o: Own, whole = false): Promise<Partial<Row>> {
  type Made = { n: number | null; seconds: number; stereo: boolean; tempo: number | null; parts: Part[] }
  taking(o, 0)
  const r = (await run<Made>('bring.sound', { file, whole }).catch(async e => {
    if (e?.message !== 'not_wav' || o.over()) throw e
    let part = 0
    o.part = () => DECODE * part
    const heard = await plugin.addListener('decoding', d => { if (d.file === file) part = d.part })
    const raw = await plugin.decode({ file }).finally(() => heard.remove())
    o.files.push(raw.file)
    if (o.over()) throw e
    taking(o, DECODE)
    return run<Made>('bring.sound', { ...raw, whole })
  })).result
  if (r.n !== null) o.of.push(r.n)
  o.clips.push(...r.parts.map(p => p.clip))
  return { n: r.n ?? undefined, seconds: r.seconds, stereo: r.stereo, parts: r.parts, bpm: r.tempo ?? undefined }
}
async function notes(file: string): Promise<Partial<Row>> {
  const r = (await run<{ tempo: number; beats: number; note: number; tracks: Line[] }>('bring.notes', { file })).result
  if (!r.tracks.length) throw new Error('midi_empty')
  const end = Math.max(...r.tracks.flatMap(t => t.notes.map(n => n[0] + n[1])))
  return { lines: r.tracks, bpm: r.tempo || undefined, beats: r.beats, note: r.note, seconds: end * 60 / (r.tempo || 120), muted: true }
}

/** The notes of a track come right under its sound, other notes at the end. */
function withNotes(sounds: Row[], notes: Row[]): [Row | null, Row[]][] {
  const to = pairs(sounds.map(r => r.title), notes.map(r => r.title)), of = (i: number) => notes.filter((_, k) => to[k] === i)
  return [...sounds.map((r, i): [Row, Row[]] => [r, of(i)]), [null, of(-1)]]
}
/** Short names for the rows, the order of BandLab, and the name of the song when no ZIP tells it. */
function rename(id: string) {
  patch(id, s => {
    const sounds = s.rows.filter(r => r.kind === 'sound'), order = numbers(sounds.map(r => bare(r.name)))
    const long = s.rows.map(r => order && r.kind === 'sound' ? unnumbered(bare(r.name)) : bare(r.name)), [head, ...tail] = long[0]?.split(' - ') ?? []
    // One track can already tell both: "My Song - Vocals".
    const alone = new Set(long).size === 1 && tail.length > 0
    const short = alone ? { names: long.map(() => tail.join(' - ')), song: head } : shortNames(long, s.named ? s.name : '')
    const rows = s.rows.map((r, i) => ({ ...r, title: short.names[i] }))
    // The order of the tracks in BandLab. The finished song stays at the end.
    const list = order ? sounds.map((r, i) => [order[i] || 100, r.id] as const).sort((a, b) => a[0] - b[0]).map(([, id]) => rows.find(r => r.id === id)!) : rows.filter(r => r.kind === 'sound')
    const done = s.rows.map(r => doneSong(r.name)).find(Boolean)
    return { ...s, name: s.named ? s.name : done || short.song || (rows.length === 1 ? rows[0].title : ''), rows: withNotes(list, rows.filter(r => r.kind === 'notes')).flatMap(([r, notes]) => r ? [r, ...notes] : notes) }
  })
}

/** A name without the words for the kind of file: "Loop MIDI.mid" has the notes of "Loop.wav". */
const of = (title: string) => plain(title.replace(/\b(midi|notes?|audio|wave?|stem)\b/gi, ' '))
/** Finds the finished song among the files, the level of each track in it, and the tempo. */
async function check(id: string) {
  const s = find(id)!, ok = s.rows.filter(r => r.state === 'ok'), sounds = ok.filter(r => r.kind === 'sound' && r.parts.length)
  let mix: Row | undefined, state: Song['check'] = null
  if (sounds.length > 2) {
    const { result: m } = await run<{ mix: number; gains: [number, number][]; rest: number } | null>('bring.match', { of: sounds.map(r => r.n) })
    if (m) {
      mix = sounds.find(r => r.n === m.mix)
      const others = sounds.filter(r => r !== mix), g = (r: Row) => m.gains[r.n!].map(x => Math.max(0, x)) as [number, number]
      if (m.rest < -25) {
        const same = others.every(r => g(r).every(x => Math.abs(x - 1) < .02))
        state = same ? 'same' : 'levels'
        if (!same) for (const r of others) patchRow(id, r.id, level(g(r)))
      } else state = 'other'
    }
  }
  const song = (r: Row) => !!doneSong(r.name) || MIX.test(r.title) || !!s.name && plain(bare(r.name)) === plain(s.name)
  if (!mix && sounds.length > 1) { mix = sounds.find(song); if (mix) state = 'other' }
  // Notes are silent when a sound here plays them already: a track with their name, the whole song in one sound, or tracks that make the whole mix.
  const heard = sounds.filter(r => r !== mix), names = new Set(heard.map(r => of(r.title)).filter(Boolean)), whole = state === 'same' || state === 'levels' || heard.some(song)
  const here = (r: Row) => heard.length > 0 && (whole || heard.length === 1 && !of(r.title) || [r.title, ...r.lines.map(l => l.name)].some(n => names.has(of(n))))
  patch(id, s => ({ ...s, mix: mix?.id ?? null, check: state, rows: s.rows.map(r => ({ ...r, muted: r.id === mix?.id || r.kind === 'notes' && here(r) })) }))
  if (s.from !== 'hand') {
    const midi = ok.find(r => r.kind === 'notes' && r.bpm), acid = ok.find(r => r.bpm), named = [s.name, ...s.rows.map(r => r.name)].map(tempoIn).find(Boolean)
    const known = midi ?? acid, beat = midi ? { beats: midi.beats!, note: midi.note! } : {}
    if (known) patch(id, s => ({ ...s, ...beat, tempo: Math.round(known.bpm! * 100) / 100, from: midi ? 'notes' : 'file' }))
    else if (named) patch(id, s => ({ ...s, tempo: named, from: 'name' }))
    else { const bpm = await guess(sounds.filter(r => r !== mix), mix); patch(id, s => ({ ...s, tempo: bpm || 120, from: bpm ? 'guess' : '' })) }
  }
}
async function guess(sounds: Row[], mix?: Row) {
  const from = sounds.find(r => DRUMS.test(r.title)) ?? mix ?? [...sounds].sort((a, b) => sum(b) - sum(a))[0], part = from && [...from.parts].sort((a, b) => b.seconds - a.seconds)[0]
  return part ? measure(part) : 0
}
/** The tempo of a sound from its hits, 0 = not sure. */
async function measure(part: { clip: string; seconds: number }) {
  const hits = await engine.hits(part.clip, 0, Math.min(90, part.seconds)).catch(() => []), bpm = Math.round(tempoOf(hits)), all = hits.reduce((n, h) => n + Math.min(1, h[1]), 0)
  // Hits all over the beat are no proof: then the user types the tempo.
  const on = (m: number) => Math.hypot(...[Math.cos, Math.sin].map(f => hits.reduce((n, [t, v]) => n + Math.min(1, v) * f(Math.PI * t * bpm * m / 30), 0))) / all
  return hits.length > 15 && Math.max(on(1), on(2), on(4)) > .4 ? bpm : 0
}
/** The tempo of the sounds that came in together: a name can tell it, else the drums or the longest one. A single hit has no tempo. 0 = not sure. */
export async function tempoOfBeat(list: Clip[]) {
  const long = list.filter(c => c.seconds >= 4).sort((a, b) => b.seconds - a.seconds), of = long.find(c => DRUMS.test(c.name)) ?? long[0]
  return long.map(c => tempoIn(c.name)).find(Boolean) || (of ? measure(of) : 0)
}
const sum = (r: Row) => r.parts.reduce((n, p) => n + p.seconds, 0)

export const setTempo = (id: string, tempo: number) => patch(id, s => ({ ...s, tempo: Math.round(tempo * 100) / 100, from: 'hand' }))
export const setName = (id: string, name: string) => patch(id, s => ({ ...s, name, named: true }))
export const toggleRow = (song: string, r: Row) => patchRow(song, r.id, { muted: !r.muted })
export function dropRow(song: string, r: Row) {
  patch(song, s => ({ ...s, rows: s.rows.filter(x => x.id !== r.id), ...s.mix === r.id ? { mix: null, check: null } : {} }))
  move.set({ songs: move.get().songs.filter(s => s.rows.length) })
}
const reset = () => { stopped++; page = fresh(); queue = Promise.resolve(); move.set({ songs: [], busy: false, copying: false, part: 0 }) }
export function cancel() {
  const o = page
  reset()
  void clear(o)
}
export const ready = (songs: Song[]) => songs.filter(s => s.rows.some(r => r.state === 'ok' && (r.parts.length || r.lines.length)))
/** Bytes on the phone: floats at 48 kHz. */
export const room = (s: Song) => s.rows.reduce((n, r) => n + sum(r) * 48_000 * 4 * (r.stereo ? 2 : 1), 0)
export const lengthOf = (s: Song) => Math.max(0, ...s.rows.map(r => r.seconds))

/** General MIDI drums on the pads of our kits. */
const PAD: Record<number, number> = { 35: 0, 36: 0, 37: 1, 38: 2, 40: 2, 39: 3, 42: 8, 44: 8, 46: 9, 49: 10, 51: 10, 52: 10, 55: 10, 57: 10, 59: 10 }
/** Our computed instrument that comes closest, by the name of the track or by the General MIDI number. */
const INST: [RegExp, number, number, string][] = [[/bass|808/i, 32, 39, 'Round Bass'], [/violin/i, 40, 41, 'Solo Violin'], [/cello/i, 42, 43, 'Cello Bed'], [/pizz/i, 45, 46, 'Pizzicato'], [/string|pad|choir/i, 44, 55, 'Warm Section'], [/trumpet/i, 56, 56, 'Muted Trumpet'], [/sax/i, 64, 71, 'Sax Lead'], [/brass|horn/i, 57, 63, 'Horn Stack'], [/lead|synth/i, 80, 87, 'Neon Saw']]
const known = (title: string, program: number) => (INST.find(([x]) => x.test(title)) ?? INST.find(([, a, b]) => program >= a && program <= b))?.[3] ?? 'Studio Grand'
const isDrums = (r: Row, l: Line) => l.channel === 9 || DRUMS.test(r.title) && l.notes.every(n => n[2] >= 27 && n[2] <= 87)
const titleOf = (r: Row, l: Line) => r.lines.length > 1 && l.name ? l.name : r.title.slice(0, 60)
/** A file with many lines and one name (format 0) has the name of the song, not of its tracks. */
const oneName = (r: Row) => r.lines.length > 1 && r.lines.every(l => l.name === r.lines[0].name)
/** The sound of a line of notes. `have`: the real instruments that this phone can play. `inst` null = drums on the pads of our `kit`. */
function soundOf(r: Row, l: Line, have: Set<string>): { inst: string | null; gm?: number; kit?: string } {
  const keys = l.notes.map(n => n[2]), title = titleOf(r, l)
  const kit = kitNamed(l.sound)
  if (isDrums(r, l)) return !kit && have.has(REAL_KIT) && kitFits(l.program, keys) ? { inst: REAL_KIT, gm: l.program } : { inst: null, kit: kit ?? OLD_KIT }
  // A name that all lines share, or the name of the file, is the name of the song and not of an instrument.
  const { inst, gm } = realOf(r.lines.length < 2 || l.name && r.lines.some(x => x.name !== l.name) ? title : '', l.program, keys)
  return { inst: inst && have.has(inst) ? inst : known(title, l.program), gm }
}
/** The real instruments that this song can have here. They need room on the phone the first time (`sounds.fit` in the core). `less`: some have no room. */
async function realFor(s: Song): Promise<{ have: Set<string>; less: boolean }> {
  const app = new Set(real.get().list.map(x => x.name)), names = [...new Set(s.rows.filter(r => r.state === 'ok').flatMap(r => r.lines.map(l => soundOf(r, l, app).inst)))].filter(n => n && app.has(n)) as string[]
  if (!names.length) return { have: new Set(), less: false }
  const fit = await run<string[]>('sounds.fit', { names }).then(r => r.result, () => names)
  return { have: new Set(fit), less: fit.length < names.length }
}
/** `into`: the open song. The notes get its beats. Beside sounds they keep their place in seconds, so they stay with them. Without a sound they keep their beats: the song has its own tempo, and the notes stay on its grid. */
function tracksOf(s: Song, have: Set<string>, into?: Pick<Song, 'tempo' | 'beats' | 'note'>): Track[] {
  const time = into ?? { tempo: s.tempo || 120, beats: s.beats, note: s.note }, beat = beatSeconds(time), quarter = 60 / (into && !s.rows.some(r => r.state === 'ok' && r.kind === 'sound') ? into.tempo : s.tempo || 120), bar = beat * time.beats, out: Track[] = []
  let colors = 0
  const name = (r: Row) => r.title.slice(0, 60)
  const make = (r: Row, title: string, regions: Region[], extra: Partial<Track> = {}, color = into ? nextColor() : colors++ % 7 + 1) => track(freshId(), title, color, regions, { muted: r.muted, vol: r.vol, pan: r.pan, ...extra })
  const lines = (r: Row, near?: Track) => { const same: Record<string, number> = {}; return r.lines.map(l => {
    const { inst, gm, kit } = soundOf(r, l, have), kind = inst?.replace(/^Real /, '') ?? 'Drums', n = same[kind] = (same[kind] ?? 0) + 1
    const title = !oneName(r) ? titleOf(r, l) : n > 1 ? `${kind} ${n}` : kind
    const start = Math.floor(l.notes[0][0] * quarter / bar + 1e-6) * bar, end = Math.max(...l.notes.map(n => n[0] + n[1])) * quarter
    const list: Note[] = l.notes.map(([at, len, m, v]) => ({ t: (at * quarter - start) / beat, d: len * quarter / beat, m: inst ? m : 36 + (PAD[m] ?? 11), v: v / 127 }))
    const region: Region = { id: freshId(), start, dur: Math.max(bar, Math.ceil((end - start) / bar - 1e-6) * bar), wave: 'silent', notes: list }
    const { vol, pan, off } = at.get(l)!
    return make(r, near ? `MIDI ${title}` : title, [region], { pan, muted: r.muted || off, ...inst ? { vol, kind: 'instrument', data: { ...keysData(inst), gm } } : { vol: l.own ? vol : vol * KIT_LEVEL, kind: 'sampler', data: { kit, pads: kitPads() } } }, near?.color)
  }) }
  const good = s.rows.filter(r => r.state === 'ok'), sounds = good.filter(r => r.kind === 'sound')
  // Muted notes beside their sounds play alone, one or two of them: they keep the usual level.
  const heard = good.filter(r => !r.muted).flatMap(r => r.lines), start = levelsOf(heard), at = new Map(heard.map((l, i) => [l, start[i]]))
  for (const l of good.flatMap(r => r.muted ? r.lines : [])) at.set(l, levelsOf([l])[0])
  for (const [r, notes] of withNotes([...sounds.filter(r => r.id !== s.mix), ...sounds.filter(r => r.id === s.mix)], good.filter(r => r.kind === 'notes'))) {
    const t = r && make(r, r.id === s.mix ? 'Finished Song' : name(r), r.parts.map(p => ({ id: freshId(), start: p.at, dur: p.seconds, len: p.seconds, offset: 0, clip: p.clip, wave: 'silent' as const, ...r.gain ? { gain: r.gain } : {} })))
    if (t) out.push(t)
    for (const n of notes) out.push(...lines(n, t ?? undefined))
  }
  return out
}

/** The open project of the user is safe first. */
async function putAway() {
  await stop()
  if (ui.get().screen !== 'create' && changed()) await saveProject(project.get().name ?? 'Untitled')
}
/** Project files are in the Library already. One opens in the Studio. */
async function arrived(o: Own, end: () => boolean) {
  await putAway()
  if (!end()) return
  const ids = o.whole.splice(0)
  reset()
  markSeen()
  if (ids.length > 1) ui.set({ screen: 'create', slot: 'library', panel: null, toast: `${ids.length} projects imported` }); else await openSaved(ids[0])
  await clear(o)
}
/** The open song has no sound and no tempo of its own yet: it takes the tempo of the ZIP. */
export const plainSong = (p = project.get()) => p.tracks.every(t => !t.regions.length) && p.tempo === emptyProject.tempo && !p.metronome
/** The tracks of one ZIP, for the open song. One Undo takes them out. */
function addTo(s: Song, have: Set<string>) {
  const p = project.get(), own = plainSong(p) && s.tempo ? { tempo: s.tempo, beats: s.beats, note: s.note } : null, made = tracksOf(s, have, own ?? p), tracks = [...p.tracks, ...made]
  if (own && own.tempo !== p.tempo) { takeTempo(own.tempo, tracks); project.set({ beats: own.beats, note: own.note }) } else edit({ tracks, ...own })
  project.set({ selectedTrack: made[0].id, selectedRegion: null })
}
/** Makes the projects and saves them. One song opens in the Studio. From the Studio, one song comes into the open project. */
export async function finish() {
  const o = page, songs = ready(move.get().songs), into = ui.get().panel === 'into' && songs.length === 1, used = new Set(songs.flatMap(s => s.rows.filter(r => r.state === 'ok').flatMap(r => r.parts.map(p => p.clip))))
  let less = false
  const has = async (s: Song) => { const r = await realFor(s); less ||= r.less; return r.have }
  if (into) { await stop(); addTo(songs[0], await has(songs[0])) } else await putAway()
  for (const s of into ? [] : songs) {
    const have = await has(s)
    load({ tempo: s.tempo || 120, beats: s.beats, note: s.note, tracks: tracksOf(s, have) })
    await saveProject(s.name.trim() || 'Imported Song')
  }
  // The other sounds belong to rows that the person took out. The core deletes them.
  o.clips = o.clips.filter(c => !used.has(c))
  reset()
  markSeen()
  ui.set(songs.length > 1 ? { screen: 'create', slot: 'library', panel: null, toast: `${songs.length} projects imported` } : { screen: 'studio', slot: null, panel: null, from: null, mixer: false, trackView: null, zoom: 1 })
  if (less) ui.set({ toast: 'The phone is nearly full, so some tracks have a simpler sound. Free some space and import again' })
  // The person sees why a track has no sound, and one tap on M brings it.
  else if (songs.some(s => s.rows.some(r => r.state === 'ok' && !r.muted && levelsOf(r.lines).some(l => l.off)))) ui.set({ toast: 'The MIDI file has a track with the volume 0. That track is muted' })
  await clear(o)
}

/** Opens the file window of the phone. Returns false when the user chose nothing. `begin`: there are files. */
export async function choose(begin?: () => void): Promise<boolean> {
  const o = page, heard = await plugin.addListener('picked', () => { if (!o.over()) { move.set({ copying: true }); begin?.() } })
  try {
    const r = await plugin.pickFiles()
    if (r.cancelled || !r.files?.length) return false
    // Stopped while the phone copied the files.
    if (o.over()) { o.files.push(...r.files.map(f => f.file)); void clear(o); return false }
    void add(r.files)
    return true
  } catch (e) { if (!o.over()) ui.set({ toast: say(e) }); return false } finally { heard.remove(); if (!o.over()) move.set({ copying: false }) }
}

/** Tracks of the BandLab app have the number of the track or of the finished song in the name. */
const ofBandLab = (names: string[]) => names.length > 1 && (!!numbers(names.map(bare)) || names.some(doneSong))
/** The files of this song can come from BandLab. Loose files of another program get no advice about BandLab. */
export const fromBandLab = (s: Pick<Song, 'zip' | 'rows'>) => s.zip || ofBandLab(s.rows.map(r => r.name))
/** Import File of the Create page. Sounds are a new project at once: each one is a track from the start of the song. A ZIP, notes or the tracks of BandLab go to the import page. `open` says no when the person closed the import. */
export async function importFile(progress: (part: number) => void, open: () => boolean): Promise<Clip[] | 'many' | null> {
  let timer = 0, at = 0, count = 1, fault: unknown
  const list: Clip[] = []
  const o = own(() => !open()), heard = await plugin.addListener('picked', () => { o.from = performance.now(); progress(0); timer = window.setInterval(() => progress((at + bar(o)) / count), 60) })
  try {
    const r = await plugin.pickFiles()
    if (r.cancelled || !r.files?.length) return null
    const page = r.files.some(f => !SOUND.test(f.name)) || ofBandLab(r.files.map(f => f.name)) || (await Promise.all(r.files.map(f => look(f.file).catch(() => null)))).some(x => x?.midi)
    if (open() && page) { void add(r.files); return 'many' }
    o.files.push(...r.files.map(f => f.file))
    count = r.files.length
    for (const f of r.files) {
      if (!open()) return null
      // One file that does not open does not stop the others.
      try { const { clip, seconds } = (await sound(f.file, o, true)).parts![0]; list.push({ clip, name: last(f.name), seconds }) } catch (e) { fault = e; if (open() && count > 1) blame(f.name, e) }
      at++; o.from = performance.now(); o.part = () => 0
    }
    if (!open()) return null
    if (!list.length) throw fault
    o.clips = [] // the song has them now
    return list
  } catch (e) { if (!open()) return null; throw e } finally { clearInterval(timer); heard.remove(); void clear(o) }
}
