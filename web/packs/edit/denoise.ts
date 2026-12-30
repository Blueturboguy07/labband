// Denoise: the sound core writes the sound of a region again without its steady noise (native/core/src/lab.rs), and the region takes the new file.
// Songs from before 0.1.24 have the mark `denoised` in place of a new file. It keeps its old sound. A new press starts from the take without the mark.
import { edit, makeStore, project, ui, type Region } from '../../store'
import { say } from '../../device'
import { printed, withPrint, type Made } from '../voice/print'

/** The part of the work that is done, 0..1. null = no work. */
export const cleaning = makeStore<{ part: number | null }>({ part: null })
async function work(list: Region[]) {
  cleaning.set({ part: 0 })
  try {
    const made = new Map<string, { of: string; now: Made }>()
    for (const [i, r] of list.entries()) made.set(r.id, { of: r.clip!, now: await printed({ ...r, denoised: undefined }, { soft: true }, x => cleaning.set({ part: (i + x) / list.length })) })
    // A region that is gone or has another take in the meantime stays as it is. One undo step for all.
    if (list.length && [...made.values()].every(m => m.now.silent)) return ui.set({ toast: 'There is no sound to clean here' })
    const fits = (r: Region) => !!r.clip && made.get(r.id)?.of === r.clip && !made.get(r.id)!.now.silent, { tracks } = project.get()
    if (!tracks.some(t => t.regions.some(fits))) return
    edit({ tracks: tracks.map(t => t.regions.some(fits) ? { ...t, regions: t.regions.map(r => fits(r) ? { ...r, ...withPrint(r, made.get(r.id)!.now) } : r) } : t) })
    ui.set({ toast: { text: 'Success', good: true } })
  } catch (e) { ui.set({ toast: say(e) }) } finally { cleaning.set({ part: null }) }
}
let last = Promise.resolve()
/** A second press waits for the first one. */
export const denoise = (list: Region[]) => last = last.then(() => work(list.filter(r => r.clip)))
