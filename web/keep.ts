// Projects on the phone. The open project is written after each change, so a restart opens the Studio where you left it.
// Text files live in the app folder (Rust core); a browser uses localStorage.
import { useEffect } from 'react'
import { clock, countTracks, emptyProject, freshId, makeStore, heardEnd, project, shelf, TRACK_COLORS, ui, unmark, type Link, type Project, type Shelf, type Track } from './store'
import { engine, source } from './engine'
import { camera } from './camera'
import { device, say } from './device'
import { isPhone, run, shareOut } from './studio'
import { clipsIn, specOf } from './spec'
import { fileName, type Format } from './formats'
import { REAL } from './packs/beats/song'
import { FX } from './packs/voice/data'
import { besideSong, openFolders, takeOut } from './folders'
import { openMe } from './me'

const web = { read: (k: string) => localStorage.getItem('studio/' + k), write: (k: string, v: string | null) => v === null ? localStorage.removeItem('studio/' + k) : localStorage.setItem('studio/' + k, v) }
const read = async (k: string): Promise<string | null> => isPhone ? (await run<{ text: string | null }>('file.read', { name: k })).result.text : web.read(k)
const writing = new Set<Promise<void>>()
const write = (k: string, v: string | null) => {
  const w = (async () => isPhone ? void await run('file.write', { name: k, text: v }) : web.write(k, v))().finally(() => writing.delete(w))
  writing.add(w)
  return w
}
export { read as readText, write as writeText }
const parse = <T,>(s: string | null): T | null => { try { return s ? JSON.parse(s) as T : null } catch { return null } }

/** Every save is a version with its own file. */
export type Saved = { id: string; name: string; date: number; made: number; revs: { id: string; date: number }[]; tracks: number; seconds: number; tempo: number; key: string; genre?: string; about?: string; forks?: boolean; explicit?: boolean; /** Date of the user's own cover picture. It has its own file. */ cover?: number; /** Date of the deletion. The files stay for 30 days. */ gone?: number }
const KEEP = 20
type Song = Pick<Project, 'tracks' | 'tempo' | 'beats' | 'note' | 'key' | 'lyrics' | 'name' | 'mastering' | 'masterMix' | 'master' | 'file' | 'cycle' | 'cycleFrom' | 'cycleTo'> & { /** 2: written since version 0.1.9, when the reverbs became as soft as in BandLab. 3: since 0.1.16, when the mastering styles got the size of those in BandLab. 4: since 0.1.17, when three compressors got the level of those in BandLab. 5: since 0.1.18, when the other eight got it. 6: since 0.1.25, when a low Intensity of AutoPitch got slow and soft as in BandLab. 7: since 0.1.31, when the AutoPitch style Natural got softer than Classic. */ verbs?: 2 | 3 | 4 | 5 | 6 | 7 | typeof REAL_SIGN }
/** The sign that this version writes. A project file with a higher one is newer than this LabBand. */
const SIGN = 7
/** Only in a project file: 7, and a real instrument is in the song. LabBand 0.1.31 would play Electric Keys for it, so there the file must be a newer one. */
const REAL_SIGN = 7.5
const hasReal = (s: Song) => s.tracks.some(t => REAL.some(([n]) => n === (t.kind === 'instrument' ? t.data?.inst : t.kind === 'drums' ? t.data?.kit : '')))
type Session = { song: Song; changed: boolean; older?: boolean; open: boolean; position: number; zoom: number; selected: string | null }
type Prefs = Pick<Project, 'countInBars' | 'metronome' | 'metVol' | 'hard' | 'snap' | 'settings'>
const songOf = (p: Project): Song => ({ verbs: SIGN, tracks: p.tracks, tempo: p.tempo, beats: p.beats, note: p.note, key: p.key, lyrics: p.lyrics, name: p.name, mastering: p.mastering, masterMix: p.masterMix, master: p.master, file: p.file, cycle: p.cycle, cycleFrom: p.cycleFrom, cycleTo: p.cycleTo })
const PRESSED = ['DIGI Comp', 'GTR Squeeze', 'BL 1176'], LIMITED = ['Clean Limiter', 'FBK Compressor', 'TecLab BA-2A', 'Vintage Limiter', 'Compander', 'Multi-Band Comp', 'Leveller', 'Punchy']
/** Does this effect of a file with that sign keep the sound that it had? The reverbs without a sign do, three compressors up to 3, the other eight up to 4. */
const aged = (name: string, sign = 0) => !sign && FX[name]?.cat === 'Reverb' || sign < 4 && PRESSED.includes(name) || sign < 5 && LIMITED.includes(name)
/** The mastering of a song from before 0.1.16 keeps its sound. */
const styled = (s: Song, now: boolean): Song => now || !s.mastering ? s : { ...s, masterMix: { eq: null, level: .5, ...s.masterMix, old: true } }
const songFrom = (s: Song): Song => {
  if (s.verbs === SIGN) return s
  if (s.verbs === 6) return { ...s, tracks: s.tracks?.map(t => t.pitch?.effect === 'Natural' && !t.pitch.old ? { ...t, pitch: { ...t.pitch, old: 2 } } : t) }
  // At 100 % the tuning is the same as before, but not in the style Natural.
  const tuned = (t: Track): Track => t.pitch && (t.pitch.knob < 1 || t.pitch.effect === 'Natural') ? { ...t, pitch: { ...t.pitch, old: true } } : t
  const older = <T extends { chain?: Link[] }>(t: T): T => t.chain ? { ...t, chain: t.chain.map(l => aged(l.name, s.verbs) ? { ...l, old: true } : l) } : t
  return styled({ ...s, tracks: s.tracks?.map(t => tuned(older(t.aside ? { ...t, aside: older(t.aside) } : t))) }, (s.verbs ?? 0) >= 3)
}
const shelfFrom = (s: Shelf): Shelf => s.verbs === 5 ? s : { ...s, presets: s.presets?.map(p => ({ ...p, chain: p.chain.map(c => aged(c[0], s.verbs) ? [c[0], c[1], c[2], true] : c) })) ?? [], verbs: 5 }
/** Up to version 0.1.19 the names of the used instruments stood in the list of My Kits, and that page broke. */
const kitsApart = (s: Shelf): Shelf => {
  const all = s.extra?.kits, used = Array.isArray(all) ? all.filter(k => typeof k === 'string') : []
  return used.length ? { ...s, extra: { ...s.extra, kits: (all as unknown[]).filter(k => typeof k !== 'string'), instruments: used } } : s
}
const prefsOf = (p: Project): Prefs => ({ countInBars: p.countInBars, metronome: p.metronome, metVol: p.metVol, hard: p.hard, snap: p.snap, settings: p.settings })

let saved: Saved[] = []
const watchers = new Set<() => void>()
let live: Saved[] = [], bin: Saved[] = []
const sort = () => { live = saved.filter(s => !s.gone); bin = saved.filter(s => s.gone).sort((a, b) => b.gone! - a.gone!) }
const DAYS30 = 30 * 864e5
export const library = { get: () => live, deleted: () => bin, on: (f: () => void) => { watchers.add(f); return () => { watchers.delete(f) } } }
const setLibrary = (l: Saved[]) => { saved = l; sort(); watchers.forEach(f => f()); return write('library.json', JSON.stringify(l)) }

/** What a song has beside its tracks. */
const restOf = (p: Project) => JSON.stringify([p.lyrics ?? '', p.tempo, p.beats, p.note, p.key, p.master])
const asSaved = (p: Project) => ({ savedTracks: p.tracks, savedRest: restOf(p) })
/** True when the song differs from its last save. A new project without any sound or words is not worth a question. */
export const changed = (p = project.get()) => (p.tracks !== (p.savedTracks ?? NONE) || restOf(p) !== p.savedRest) && (!!p.file || !!p.lyrics?.trim() || p.tracks.some(t => t.regions.length > 0))
const NONE: never[] = []
/** The open song is an old one from the Version History. Save makes it the newest version, also when nothing in it is new. */
let older = false
export const canSave = () => older || changed()

export async function saveProject(name: string, more: Partial<Saved> = {}) {
  const id = project.get().file ?? freshId(), rev = freshId(), date = Date.now(), old = saved.find(s => s.id === id)
  project.set({ name, file: id })
  const p = project.get(), revs = [{ id: rev, date }, ...old?.revs ?? []]
  await write(`song-${rev}.json`, JSON.stringify(songOf(p)))
  await setLibrary([{ made: date, ...old, id, name, date, revs: revs.slice(0, KEEP), tracks: p.tracks.length, seconds: heardEnd(p), tempo: p.tempo, key: p.key, gone: undefined, ...more }, ...saved.filter(s => s.id !== id)])
  for (const r of revs.slice(KEEP)) write(`song-${r.id}.json`, null).catch(() => {})
  project.set(asSaved(p))
  older = false
  flush()
  return id
}
export async function openProject(id: string, rev = saved.find(s => s.id === id)?.revs[0]?.id) {
  const song = parse<Song>(await read(`song-${rev}.json`)), own = saved.find(s => s.id === id), name = own?.name
  if (!song) return false
  load({ ...songFrom(song), file: id, name: name ?? song.name })
  project.set(asSaved(project.get()))
  older = !!own && rev !== own.revs[0].id
  return true
}
/** A saved project for a tool that plays it. The open project stays as it is. */
export async function readProject(id: string, rev?: string): Promise<Project | null> {
  const old = saved.find(s => s.id === id), song = parse<Song>(await read(`song-${rev ?? old?.revs[0]?.id}.json`))
  return song && { ...emptyProject, ...songFrom(song), tracks: songFrom(song).tracks.map(settled), name: old!.name }
}
/** The mix of a saved project as a file, from its page in the Library. As in BandLab the person stays there. */
export async function exportSaved(id: string, rev: string | undefined, format: Format) {
  const song = await readProject(id, rev)
  if (!song) throw new Error('song_gone')
  await engine.share(song.name!, format, undefined, song)
}
/** What stands in a project file beside its sounds. */
type Whole = Pick<Saved, 'name' | 'about' | 'genre'> & { cover?: string; song: Song }
let packing: { of: string; done: Promise<void> } | null = null
/** "Export Project": the song with all its sounds in one file (native/core/src/pack.rs). Another phone opens it as the same song. Without `id` the open song. A second tap waits for the same file, another song comes after it. */
export const exportProject = (id?: string, rev?: string) => {
  const of = `${id} ${rev}`, before = packing
  if (before?.of === of) return before.done
  const now = packing = { of, done: (before?.done.catch(() => {}) ?? Promise.resolve()).then(() => packed(id, rev)).finally(() => { if (packing === now) packing = null }) }
  return now.done
}
async function packed(id?: string, rev?: string) {
  const open = project.get(), old = saved.find(s => s.id === (id ?? open.file))
  if (/recording|countin/.test(open.transport)) throw new Error('recording')
  if (!isPhone) throw new Error('only_phone')
  const song = id ? parse<Song>(await read(`song-${rev ?? old?.revs[0]?.id}.json`)) : songOf(open)
  if (!song) throw new Error('song_gone')
  if (song.verbs === SIGN && hasReal(song)) song.verbs = REAL_SIGN
  const name = (id ? old?.name : open.name) ?? 'Untitled', whole: Whole = { name, about: old?.about, genre: old?.genre, cover: old && await loadPicture(old), song }
  const { result } = await run<{ path: string }>('project.pack', { name: fileName(name), text: JSON.stringify(whole), clips: [...new Set(clipsIn(JSON.stringify(song)))] })
  // A share sheet does not open while another app is on the screen.
  if (document.hidden) await new Promise<void>(r => document.addEventListener('visibilitychange', () => r(), { once: true }))
  await shareOut({ path: result.path })
}
/** The same with the words on the screen. */
export async function sendProject(id?: string, rev?: string) {
  ui.set({ toast: 'Exporting...' })
  try { await exportProject(id, rev); ui.set({ toast: null }) } catch (e) { ui.set({ toast: say(e) }) }
}
export const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
/** The parts that the Studio cannot live without. A file with other things in them does not open. Without an end for the bars and the loops, the timeline would never be ready. */
const sound = (w: Whole | null): w is Whole => {
  const text = (...x: unknown[]) => x.every(v => typeof v === 'string'), number = (...x: unknown[]) => x.every(v => typeof v === 'number'), list = (x: unknown, each: (v: any) => unknown) => x === undefined || Array.isArray(x) && x.every(v => v && each(v))
  const s = w?.song, links = (x: unknown) => list(x, l => text(l.name) && typeof l.vals === 'object' && l.vals)
  return !!s && text(w.name, s.key) && [w.about, w.genre, s.lyrics, s.mastering].every(x => x === undefined || text(x)) && number(s.tempo, s.beats, s.note, s.master) && s.tempo >= 20 && s.tempo <= 400 && s.beats >= 1 && s.beats <= 255 && s.note >= 1 && s.note <= 128
    && Array.isArray(s.tracks) && list(s.tracks, t => text(t.id, t.name, t.kind) && TRACK_COLORS.includes(t.color) && number(t.vol, t.pan) && links(t.chain) && links(t.aside?.chain) && Array.isArray(t.regions) && list(t.regions, r => text(r.id, r.wave) && number(r.start, r.dur) && r.start >= 0 && r.dur > 0 && (!r.loop || r.dur >= .001)
      && (r.clip === undefined || text(r.clip)) && list(r.takes, l => text(l.clip)) && list(r.notes, n => number(n.t, n.d, n.m, n.v)))) && plays(s)
}
/** The core gets the song in this form when it opens. */
const plays = (s: Song) => { try { return !!specOf({ ...emptyProject, ...songFrom(s) }) } catch { return false } }
/** Opens a project file. It is always a new project, so no other one can get lost. After a fault nothing of it stays. `over`: the person stopped it. */
export async function importProject(file: string, over = () => false): Promise<string | null> {
  const { text, sounds } = (await run<{ text: string; sounds: Record<string, string> }>('project.open', { file })).result, id = freshId(), rev = freshId(), date = Date.now()
  try {
    // The sounds have new names here. A sound that was not in the file must not become a sound of another song on this phone.
    const got = parse<{ project: Whole }>(text.replace(/"((?:take|file)-[0-9a-f]+-\d+(?:-\d+)?)"/g, (_, c: string) => `"${sounds[c] ?? 'file-0-0'}"`))?.project ?? null
    if (got?.song?.verbs === REAL_SIGN) got.song.verbs = SIGN
    if ((got?.song?.verbs ?? 0) > SIGN) throw new Error('project_newer')
    if (!sound(got)) throw new Error('project_damaged')
    if (over()) throw new Error('over')
    const { song, name, about, genre, cover } = got
    await write(`song-${rev}.json`, JSON.stringify(song))
    await setLibrary([{ id, name, about, genre, date, made: date, revs: [{ id: rev, date }], tracks: song.tracks.length, seconds: heardEnd({ ...emptyProject, ...song }), tempo: song.tempo, key: song.key }, ...saved])
    if (cover && PICTURE.test(cover)) await keepPicture(id, cover)
    return id
  } catch (e) {
    if (saved.some(s => s.id === id)) await deleteForever(id).catch(() => {})
    await run('bring.end', { files: [], of: [], drop: Object.values(sounds) }).catch(() => {})
    if (over()) return null
    throw e
  }
}
export const editSaved = (id: string, patch: Partial<Saved>) => setLibrary(saved.map(s => s.id === id ? { ...s, ...patch } : s))
// The user's own covers, project id -> data address. One file per project. They load when a page shows them.
const pictures = makeStore<Record<string, string>>({}), asked = new Set<string>()
export async function loadPicture(p: Pick<Saved, 'id' | 'cover'>) {
  if (p.cover && !asked.has(p.id)) {
    asked.add(p.id)
    const picture = parse<string>(await read(`cover-${p.id}.json`).catch(() => null))
    if (picture) pictures.set({ [p.id]: picture }); else asked.delete(p.id)
  }
  return pictures.get()[p.id] as string | undefined
}
export function usePicture(p: Pick<Saved, 'id' | 'cover'>) {
  useEffect(() => { void loadPicture(p) }, [p.id, p.cover])
  return pictures.use(s => s[p.id]) as string | undefined
}
export async function keepPicture(id: string, picture: string) {
  await write(`cover-${id}.json`, JSON.stringify(picture))
  asked.add(id)
  pictures.set({ [id]: picture })
  await editSaved(id, { cover: Date.now() })
}
/** To the Deleted Projects. `forever` also deletes the files. */
export const deleteProject = (id: string) => editSaved(id, { gone: Date.now() })
export const restoreProject = (id: string) => editSaved(id, { gone: undefined })
export async function deleteForever(id: string) {
  const old = saved.find(s => s.id === id)
  await setLibrary(saved.filter(s => s.id !== id))
  for (const r of old?.revs ?? []) await write(`song-${r.id}.json`, null)
  if (old?.cover) await write(`cover-${id}.json`, null)
  await takeOut([id])
}
export async function duplicateProject(id: string) {
  const from = saved.find(s => s.id === id), text = from && await read(`song-${from.revs[0].id}.json`)
  if (!text || !from) return
  const rev = freshId(), date = Date.now(), copy = freshId(), picture = await loadPicture(from)
  await write(`song-${rev}.json`, text)
  await setLibrary([{ ...from, id: copy, cover: undefined, name: `${from.name} (copy)`, date, made: date, revs: [{ id: rev, date }] }, ...saved])
  await besideSong(id, copy)
  if (picture) await keepPicture(copy, picture)
}
/** Puts a song on the desk. The page stays. */
/** Up to version 0.1.7, Shift moved the sound and not the region. Now the region is where its sound is. The few ms of a harmony stay. */
const settled = (t: Track): Track => !t.regions.some(r => r.clip && Math.abs(r.shift ?? 0) > 25) ? t : { ...t, regions: t.regions.map(r => {
  if (!r.clip || Math.abs(r.shift ?? 0) <= 25) return r
  const at = r.start + r.shift! / 1000, cut = Math.max(0, -at)
  const skip = r.reversed ? 0 : cut * (r.speed ?? 1), from = <L extends { offset?: number }>(l: L): L => ({ ...l, offset: (l.offset ?? 0) + skip })
  return { ...from(r), start: at + cut, dur: r.dur - cut, shift: undefined, ...r.takes && { takes: r.takes.map(from) } }
}) }
export function load(song: Partial<Song>) {
  const p = project.get()
  // An import can open its song over the open one. Like after an exit, the person switches Monitoring on again.
  if (device.get().monitor) engine.monitor(false).catch(() => {})
  project.set({ ...emptyProject, ...prefsOf(p), ...song, ...song.tracks && { tracks: song.tracks.map(settled) }, selectedTrack: song.tracks?.[0]?.id ?? null })
  clock.set(0)
  older = false
  unmark()
}
const page = () => ui.get().slot === 'library' ? 'library' : null
export const newProject = () => { load({}); ui.set({ screen: 'studio', mixer: false, trackView: null, from: page(), slot: null, zoom: 1 }) }
export const openSaved = async (id: string, rev?: string) => { ui.set(await openProject(id, rev) ? { screen: 'studio', from: page(), slot: null, mixer: false, trackView: null, panel: null, zoom: 1 } : { toast: 'This project does not open' }) }
/** As in BandLab: a recording must stop before the person can leave the Studio. */
export const mayLeave = () => {
  const now = project.get().transport
  if (now !== 'recording' && now !== 'countin') return true
  ui.set({ toast: 'Stop recording first' })
  return false
}
export const leaveStudio = () => ui.set({ screen: 'create', slot: ui.get().from, panel: null, sheet: null, menu: null, trackView: null, mixer: false })

let timer = 0, wrote = '', wrotePrefs = '', off = false
/** Writes the open song now. */
export function flush() {
  clearTimeout(timer)
  timer = 0
  if (off) return
  const p = project.get(), u = ui.get()
  const text = JSON.stringify({ song: songOf(p), changed: changed(p), older, open: u.screen !== 'create', position: clock.get(), zoom: u.zoom, selected: p.selectedTrack } satisfies Session), prefs = JSON.stringify(prefsOf(p))
  if (text !== wrote) { wrote = text; write('session.json', text).catch(() => { wrote = '' }) }
  if (prefs !== wrotePrefs) { wrotePrefs = prefs; write('prefs.json', prefs).catch(() => { wrotePrefs = '' }) }
}
const later = () => { if (!timer) timer = window.setTimeout(flush, 600) }
/** Every change is on the disk. */
export const onDisk = () => !!wrote && !timer && !writing.size
/** Writes the open song now and waits until all of it is on the disk. */
export async function settle() {
  flush()
  while (writing.size) await Promise.allSettled(writing)
}

/** The language that the user chose. The sign-in page needs it before the rest is read. */
export const language = () => read('shelf.json').then(s => parse<Shelf>(s)?.extra?.language, () => undefined)

/** Reads the saved work at the start. Returns true when the Studio must open again. */
export async function start(): Promise<boolean> {
  const [session, prefs, list, own] = await Promise.all(['session.json', 'prefs.json', 'library.json', 'shelf.json'].map(k => read(k).catch(() => null)))
  const mine = parse<Shelf>(own)
  if (mine) shelf.set(kitsApart(shelfFrom(mine)))
  shelf.on(() => { write('shelf.json', JSON.stringify(shelf.get())).catch(() => {}) })
  saved = parse<Saved[]>(list) ?? []
  sort()
  await openFolders()
  void openMe()
  for (const s of bin) if (Date.now() - s.gone! > DAYS30) deleteForever(s.id).catch(() => {})
  const was = parse<Prefs>(prefs)
  // A switch that is new in this version is not in the file.
  project.set({ ...was, settings: { ...project.get().settings, ...was?.settings } })
  const s = parse<Session>(session), again = !!s?.open && !!s.song
  if (s && again) {
    load(songFrom(s.song))
    countTracks(s.song.tracks.length)
    if (!s.changed) project.set(asSaved(project.get()))
    older = !!s.older
    if (s.selected) project.set({ selectedTrack: s.selected })
    clock.set(s.position)
    ui.set({ zoom: s.zoom || 1 })
  }
  project.on(later)
  ui.on(later)
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })
  window.addEventListener('pagehide', flush)
  return again
}
/** Sound files that no project uses any more. Runs once, a while after the start. */
export async function tidy() {
  // The app closed in Video Mix: its films and its take belong to nobody. An open Video Mix needs its new ones: a take has no name in the song before the edit page shows.
  if (ui.get().slot !== 'videoMix') {
    camera.drop({}).catch(() => {})
    const { result: take } = await run<{ clip: string; track: string } | null>('take.recovered')
    if (take?.track === 'video-mix' && ui.get().slot !== 'videoMix' && !JSON.stringify(source().tracks).includes(take.clip)) await engine.forget([take.clip])
  }
  const named = new Set<string>(), done = new Set<string>(), note = (text: string) => { for (const c of clipsIn(text)) named.add(c) }
  note(await read('session.json') ?? '')
  note(await read('shelf.json') ?? '')
  // One file after the other. All of them at once filled the line of the core: with 600 saved versions Play waited 13 s on a slow phone. A song that is saved in this time is in the list too.
  for (let id; (id = saved.flatMap(s => s.revs).find(r => !done.has(r.id))?.id); done.add(id)) {
    const text = await read(`song-${id}.json`)
    // A file that does not open could name sounds that we do not know: then nothing is deleted.
    if (text === null) return
    note(text)
  }
  // What the person works with now. When a song went away in this time, only an own kit, a copied region or an undo step can still name its sounds.
  const p = project.get(), u = ui.get()
  note(JSON.stringify([p.tracks, source().tracks, shelf.get(), u.clip, u.clips, [...new Set([...p.past, ...p.future].flatMap(d => d.tracks))]]))
  await run('clip.clean', { keep: [...named] })
}
/** For tests: forget everything. */
export function wipe() {
  off = true
  for (const k of Object.keys(localStorage)) if (k.startsWith('studio/')) localStorage.removeItem(k)
}
