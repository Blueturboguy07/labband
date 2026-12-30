// Merge: the chosen regions of a track become one region. The sound core writes their sound into a new file, with gain, fades, speed, pitch and loops.
// The effects of the track stay on the track. Notes go into one list. Drum patterns stay as they are.
import { barSeconds, beatSeconds, choose, edit, freshId, loopSeconds, project, songEnd, type Note, type Project, type Region, type Track } from '../../store'
import { engine } from '../../engine'
import { pieces } from '../../spec'
import { wheelsOf } from '../../midi'

const sound = (r: Region) => !!r.clip && !r.notes && r.pattern === undefined, midi = (r: Region) => !!r.notes && r.pattern === undefined
/** A loop "until next" with nothing after it plays on and on. Here it ends with the song. */
const long = (p: Project, r: Region) => r.loop ? Math.max(r.dur, Math.min(loopSeconds(p, r), songEnd(p) - r.start)) : r.dur
type Job = { t: Track; own: Region[]; from: number; to: number }
/** The work for each track. A region between two chosen ones goes with them. A region alone has work only when it is a loop of sound. */
export const jobs = (p: Project, ids: string[]): Job[] => p.tracks.flatMap(t => [sound, midi].flatMap(kind => {
  const all = t.regions.filter(kind), chosen = all.filter(r => ids.includes(r.id)), from = Math.min(...chosen.map(r => r.start))
  let own = chosen, to = 0
  for (let n = -1; n !== own.length;) { n = own.length; to = Math.max(...own.map(r => r.start + long(p, r))); own = all.filter(r => r.start > from - .001 && r.start < to - .001) }
  return own.length > 1 || kind === sound && own[0]?.loop ? [{ t, own: [...own].sort((a, b) => a.start - b.start), from, to }] : []
}))

/** The notes as they sound: what a cut region hides stays out, and each loop copy has its own notes. */
function notesOf(p: Project, { own, from }: Job): Note[] {
  const beat = beatSeconds(p), out: Note[] = []
  for (const r of own) for (let base = r.start, end = base + long(p, r); base < end - .001; base += r.dur) for (const n of r.notes!) {
    const at = base + n.t * beat, stop = Math.min(base + r.dur, end)
    if (n.t > -.01 && at < stop - .001) out.push({ ...n, t: (at - from) / beat, d: Math.min(n.d, (stop - at) / beat) })
  }
  return out.sort((a, b) => a.t - b.t)
}
/** The wheels too: a region ends with its wheels at rest. */
function turnsOf(p: Project, { own, from, to }: Job): Partial<Region> {
  const list = wheelsOf(own.map(r => r.loop ? { ...r, loop: long(p, r) / barSeconds(p) } : r), p).filter(w => w.at < to - .001)
  return list.length ? { wheels: list.map(({ at, k, v }) => ({ t: (at - from) / beatSeconds(p), k, v })) } : {}
}
async function soundOf(p: Project, { t, own, from, to }: Job, tell: (part: number) => void): Promise<Partial<Region>> {
  const parts = t.regions.map(r => pieces(p, r.loop === -1 && own.includes(r) ? { ...r, loop: long(p, r) / barSeconds(p) } : r))
  const m = await engine.merge(parts.flatMap((l, i) => own.includes(t.regions[i]) ? l.map(x => ({ ...x, mine: true })) : l), from, to, tell)
  // The region before or after can go on in the merged sound. Then it has no short fade there, as before. A part that is a merged sound itself knows its own ends.
  const first = t.regions.indexOf(own[0]), last = t.regions.indexOf(own.at(-1)!), a = parts[first][0], b = parts[last].at(-1), plain = (x: typeof a) => x.speed === 1 && !x.semis && !x.back && !x.quiet
  const head = a && t.regions.slice(0, first).some(r => Math.abs(r.start + loopSeconds(p, r) - from) < .001) ? plain(a) && !a.from && a.head || a : undefined
  const tail = b && t.regions.slice(last + 1).some(r => Math.abs(r.start - to) < .001) ? plain(b) && b.from + b.dur > (own.at(-1)!.len ?? Infinity) - .001 && b.tail || b : undefined
  return { clip: m.clip, dur: m.seconds, len: m.seconds, fadeIn: m.fadeIn || undefined, fadeOut: m.fadeOut || undefined, ...(head || tail ? { edge: { of: m.clip, head, tail } } : {}) }
}
/** One undo step for all tracks. The new regions are chosen, and after an Undo the old ones. */
export async function merge(ids: string[], tell: (part: number) => void) {
  const p = project.get(), todo = jobs(p, ids), made: Region[] = []
  for (const [i, j] of todo.entries()) made.push({ id: freshId(), start: j.from, dur: j.to - j.from, wave: j.own[0].wave, ...(j.own[0].notes ? { notes: notesOf(p, j), ...turnsOf(p, j) } : await soundOf(p, j, x => tell((i + x) / todo.length))) })
  // The song changed in the meantime: the new sound does not belong to it.
  const now = project.get().tracks
  if (!todo.length || !todo.every(j => now.includes(j.t))) return
  edit({ tracks: now.map(t => ({ t, mine: todo.flatMap((j, i) => j.t === t ? [{ own: j.own, one: made[i] }] : []) })).map(({ t, mine }) => mine.length ? { ...t, regions: t.regions.flatMap(r => { const m = mine.find(m => m.own.includes(r)); return !m ? [r] : r === m.own[0] ? [m.one] : [] }) } : t) })
  choose(made.map(r => r.id), ids)
}
