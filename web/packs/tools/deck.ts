// The player of the tools: one file (or one made song) plays without touching the project of the Studio.
import type { Format } from '../../formats'
import { engine, stage, type Clip, type Listener } from '../../engine'
import { say } from '../../device'
import { emptyProject, freshId, makeStore, stop as stopSong, track, ui, type Project, type Region } from '../../store'

type Deck = { file: Clip | null; peaks: { rate: number; values: Uint8Array } | null; playing: boolean; /** A finger holds the sound at `at`. */ held: boolean; at: number; end: number; loop: [number, number] | null; importing: boolean; /** 0..1 of the import. */ part: number }
const empty: Deck = { file: null, peaks: null, playing: false, held: false, at: 0, end: 0, loop: null, importing: false, part: 0 }
export const deck = makeStore<Deck>(empty)
let was: Listener | null = null

/** The tool takes the loudspeaker. */
async function take() {
  if (was) return
  was = engine.tell()
  engine.on({ time: moved, recording() {}, stopped: () => deck.set({ playing: false }) })
}
export async function enter() { await stopSong(); await take() }
export function leave() {
  if (!was) return
  if (deck.get().playing) engine.stop('playing')
  engine.on(was)
  was = null
  stage(null)
  engine.preview(null)
  deck.set(empty)
}
function moved(t: number) {
  const { end, loop, playing } = deck.get()
  if (!playing) return
  if (!loop && end && t >= end) { pause(); deck.set({ at: 0 }); return engine.seek(0) }
  deck.set({ at: t })
}
export function pause() { if (!deck.get().playing) return; deck.set({ playing: false }); engine.stop('playing') }
export function toggle() { if (deck.get().playing) return pause(); deck.set({ playing: true }); engine.play(deck.get().at) }
/** A finger can still be down when the tool closes. It does not move the song of the Studio. */
export function seek(t: number) { if (!was) return; const at = Math.max(0, Math.min(deck.get().end || Infinity, t)); deck.set({ at }); engine.seek(at) }
/** Another speed: the same sound has another time. The next `put` brings the song with this speed. */
export function retime(k: number) { const { at, end } = deck.get(); deck.set({ at: at * k, end: end * k }); engine.retime(k) }
/** Puts a song under the player. Seconds are the seconds of this song. */
export function put(song: Project) {
  const end = Math.max(0, ...song.tracks.flatMap(t => t.regions.map(r => r.start + r.dur))), { loop } = deck.get()
  deck.set({ end })
  // A tool with a speed and a pitch stretches while it plays: a change needs no waiting.
  stage({ ...song, live: song.tracks.some(t => t.regions.some(r => r.speed !== undefined)), ...(loop && loop[1] > loop[0] + .05 ? { cycle: true, cycleFrom: loop[0] / 2, cycleTo: loop[1] / 2 } : {}) })
}
/** One file as a song. */
export function fileSong(file: Clip, region: Partial<Region> = {}, more: Partial<Project> = {}): Project {
  return { ...emptyProject, ...more, tracks: [track('tool', file.name, 1, [{ id: 'tool', start: 0, dur: file.seconds / (region.speed ?? 1), len: file.seconds, offset: 0, wave: 'silent', clip: file.clip, ...region }])] }
}
/** The file picker of the phone. Gives false when the user closed it. */
export async function load(): Promise<boolean> {
  if (deck.get().importing) { ui.set({ toast: 'Importing...' }); return false }
  pause()
  try {
    const file = await engine.pick(part => deck.set({ importing: true, part }))
    deck.set({ importing: false })
    if (!file) return false
    const name = file.name.replace(/\.[^.]*$/, '')
    deck.set({ file: { ...file, name }, at: 0, loop: null, peaks: null, end: file.seconds })
    engine.peaks(file.clip).then(peaks => deck.set({ peaks }), () => {})
    return true
  } catch (e) { deck.set({ importing: false }); ui.set({ toast: say(e) }); return false }
}
export async function shareFile(name: string, format: Format, track?: string) {
  pause()
  ui.set({ toast: 'Exporting...' })
  try { await engine.share(name, format, track); ui.set({ toast: null }) } catch (e) { ui.set({ toast: say(e) }) }
}
export const clockText = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
export const newId = freshId
