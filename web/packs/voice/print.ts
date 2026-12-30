// Regions with new sound: the part of the file that a region uses goes through the sound core and comes back as a new file.
import { engine, type Print } from '../../engine'
import { picked } from '../../screens/Timeline'
import { project, type Region, type Track } from '../../store'
import { current } from './state'

/** Seconds of sound that stay on each side, so the ends of the new region can still be pulled out a little. Denoise takes a normal recording as a whole: its parts stay parts of one sound. */
const MORE = 2, WHOLE = 300
export type Made = { clip: string; from: number; seconds: number; silent?: boolean }
const kept = new Map<string, Promise<Made>>()
/** Asks the core one time for the same work on the same part. */
export function printed(r: Region, how: Pick<Print, 'soft' | 'clean' | 'voice'>, tell?: (part: number) => void): Promise<Made> {
  const more = how.soft ? WHOLE : MORE
  const off = r.offset ?? 0, end = off + r.dur * (r.speed ?? 1), long = r.len ?? end, from = Math.max(0, off - more), to = Math.min(long, end + more), quiet = !!r.denoised
  const key = JSON.stringify([r.clip, from, to, quiet, how])
  const old = kept.get(key)
  if (old) return old
  const now = engine.print(r.clip!, { from, to, quiet, ...how }, tell).then(m => m.silent ? { ...m, from: 0, seconds: long } : { ...m, from }) // silence keeps its file, at the same place
  kept.set(key, now)
  now.catch(() => kept.delete(key))
  return now
}
/** The same region with the new file. Moved notes keep their places. */
export const withPrint = (r: Region, m: Made): Partial<Region> => ({ clip: m.clip, offset: (r.offset ?? 0) - m.from, len: m.seconds, denoised: undefined, tunes: r.tunes?.map(([a, b, s]) => [a - m.from, b - m.from, s]) })
/** The regions with sound and their new files. Silence stays as it is. */
export function loud(list: Region[], made: Made[]): [Region[], Made[]] { const has = (_: unknown, i: number) => !made[i].silent; return [list.filter(has), made.filter(has)] }
/** Prints many regions one after the other. */
export async function printAll(list: Region[], how: Pick<Print, 'clean' | 'voice'>, tell: (part: number) => void) {
  const out: Made[] = []
  for (const [i, r] of list.entries()) out.push(await printed(r, how, p => tell((i + p) / list.length)))
  return out
}
/** A copy for a new track: no takes and no effects of the first track. */
export const copyOf = (r: Region): Region => ({ ...r, takes: undefined, used: undefined, take: undefined })
/** The chosen regions of one track. Without a choice: all sound of the open track. */
export function target(): { t: Track | undefined; own: Region[] } {
  const ids = picked(), p = project.get(), t = p.tracks.find(t => t.regions.some(r => r.id === p.selectedRegion)) ?? current(), all = t?.regions.filter(r => r.clip) ?? []
  const some = all.filter(r => ids.includes(r.id))
  return { t, own: some.length ? some : all }
}
