// Android can close LabBand behind the photo picker of Video Mix. The chosen film then comes to the new page, which did not ask for it (contracts/CONNECTOR.md, "The picker").
// It waits here until no other page needs the person. Then Video Mix opens and takes it.
import { camera, type Brought } from './camera'
import { job } from './packs/voice/job'
import { tx } from './packs/tools/parts'
import { report } from './report'
import { makeStore, project, ui } from './store'

/** `coming`: the phone still makes the film ready. */
export const late = makeStore<{ film: Brought | null; coming: boolean }>({ film: null, coming: false })
/** Not over the first pages ("Got it", "Skip"), another tool, a dialog, a report, a recording, and not in the back. An open Video Mix takes the film itself. */
const clear = () => {
  const u = ui.get()
  return !document.hidden && (!u.slot || u.slot === 'library' && !tx.get().page && !tx.get().ask) && !u.sheet && !u.menu && !u.rename && !report.get().open && !job.get().text && !/recording|countin/.test(project.get().transport)
}
const look = () => { if (late.get().film && clear()) ui.set({ slot: 'videoMix', panel: null }) }

/** For a page that opens by itself. Video Mix deletes its film and its sound when it closes, so the page waits until the person leaves it. */
export function afterVideo(open: () => void) {
  if (ui.get().slot !== 'videoMix') return open()
  const off = ui.on(() => { if (ui.get().slot !== 'videoMix') { off(); open() } })
}

/** Call it after the sign-in. The phone keeps the film for the first one who listens. */
export function waitForFilm() {
  let timer = 0
  for (const s of [late, ui, project, job, report, tx]) s.on(look)
  document.addEventListener('visibilitychange', look)
  camera.addListener('brought', film => late.set({ film, coming: false })).catch(() => {})
  // Without Video Mix, only such an import tells its progress. After an error nothing comes, so this ends by itself.
  camera.addListener('progress', () => {
    if (ui.get().slot === 'videoMix') return
    clearTimeout(timer)
    timer = window.setTimeout(() => late.set({ coming: false }), 30_000)
    if (!late.get().coming) late.set({ coming: true })
  }).catch(() => {})
}
