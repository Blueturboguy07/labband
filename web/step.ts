// The step "Found a bug? Have an idea?": the last of the first pages, and once after an update. Here is when it may show.
import { makeStore, project, shelf, ui } from './store'
import { openReport, report } from './report'
import { news, shows } from './update'
import { newerShown } from './screens/NewVersion'
import { job } from './packs/voice/job'
import { late } from './late'

/** `ready`: the app has started, and the phone has said what it has to say, like the card of an update. */
export const step = makeStore({ ready: false })

/** Only on a quiet Create page: the first pages, sheets, the Studio, a report and the notes of an update all come before it. */
export const stepDue = () => {
  const u = ui.get(), l = late.get()
  return step.get().ready && !shelf.get().extra.feedback && u.screen === 'create' && !u.slot && !u.sheet && !u.menu && !u.rename
    && !report.get().open && project.get().transport === 'stopped' && !job.get().text && !l.film && !l.coming && !shows(news.get()) && !newerShown()
}
export const closeStep = () => shelf.set({ extra: { ...shelf.get().extra, feedback: Date.now() } })
export const sendFeedback = () => { closeStep(); openReport() }
