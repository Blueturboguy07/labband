// Updates on Android. PublikUpdate.java asks publik, downloads and installs. The page shows its state, and tells it when the app must not close.
// The iPhone has none of this: Iris installs its updates (screens/NewVersion.tsx).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { onDisk, settle } from './keep'
import { late } from './late'
import { job } from './packs/voice/job'
import { tx } from './packs/tools/parts'
import { report } from './report'
import { makeStore, project, ui } from './store'
import { words, work } from './studio'

export type News = {
  /** False: the app came from a store. */ offered: boolean
  /** The card shows on the main page. */ card: boolean
  /** The same for a page where the person asked. */ settings: boolean
  /** `checking`: the file is here and goes to Android. `asking`: the question of Android. */
  step: 'none' | 'ready' | 'allow' | 'loading' | 'checking' | 'asking' | 'installing' | 'failed' | 'updated'
  version: string | null; detail: string; /** `detail` says why the update waits or stopped. */ why: boolean; /** In percent. */ progress: number; /** Nobody knows how long this part takes. */ moving: boolean
  /** The answer to "Check for updates", or the version. */ line: string
  automatic: boolean; automaticDetail: string
}
type Answer = Promise<News>
const phone = registerPlugin<{
  state(): Answer; update(): Answer; later(): Answer; ok(): Answer; check(): Answer
  automatic(o: { on: boolean }): Answer
  free(o: { free: boolean }): Answer
  addListener(event: 'change', cb: (s: News) => void): Promise<PluginListenerHandle>
}>('Update')

export const isAndroid = Capacitor.getPlatform() === 'android'
/** `told`: the settings said that Update is on the Create page. `done`: the notes of the version that is new since this start. `wait`: Update was pressed, and the song goes to the disk first. */
export const news = makeStore<News & { told: boolean; done: string | null; wait: boolean }>({ offered: false, card: false, settings: false, step: 'none', version: null, detail: '', why: false, progress: 0, moving: false, line: '', automatic: true, automaticDetail: '', told: false, done: null, wait: false })
/** Does the card show on Create and on Library? */
export const shows = (n = news.get()) => n.offered && (n.done !== null || n.card || n.told && n.settings)

/** Something runs or stands open that ends when Android closes the app. Only Create and the list of songs are free. My Profile is not: Sign out starts the page again.
 *  Video Mix is a slot: it is not free from its camera page to its end, and before it while a film waits for it. */
export const runs = () => {
  const u = ui.get(), r = report.get(), l = late.get()
  return u.screen !== 'create' || !!u.slot && u.slot !== 'library' || u.slot === 'library' && (/^(settings|me|add)$/.test(tx.get().page) || !!tx.get().ask)
    || project.get().transport !== 'stopped' || !!job.get().text || work.open() > 0 || !!words
    || r.open || r.state === 'sending' || !!r.text.trim() || r.pictures.length > 0
    || !!l.film || l.coming
}

let told: boolean | null = null, timer = 0
/** The phone hears "not free" in the same moment, and "free" only after a short calm. */
const tell = (free: boolean) => { if (free === told) return; told = free; phone.free({ free }).catch(() => { told = null }) }
const look = () => {
  clearTimeout(timer)
  if (runs()) return tell(false)
  if (!onDisk()) tell(false)
  timer = window.setTimeout(() => onDisk() ? tell(true) : look(), 300)
}

const hear = (s: News) => news.set(s)
const act = (what: 'update' | 'later' | 'ok' | 'check') => phone[what]().then(hear, () => {})
export async function watch() {
  if (!isAndroid) return
  for (const s of [ui, project, job, report, tx, work, late]) s.on(look)
  look()
  phone.addListener('change', hear).catch(() => {})
  await phone.state().then(hear, () => {})
}
/** Update, and Open settings. Android can close the app from here on: Android 11 does it while the person allows the installation. */
export async function update() {
  news.set({ wait: true })
  try {
    await settle()
    look()
    if (!runs() && onDisk()) tell(true)
    await act('update')
  } finally { news.set({ wait: false }) }
}
export const later = () => { news.set({ told: false }); return act('later') }
/** "Updated to X" is on the screen now. It stays until the person takes it away, and it does not come again after the next start. */
export const seen = () => { const { done, detail } = news.get(); news.set({ done: done ?? detail }); return act('ok') }
export const ok = () => news.get().done !== null ? news.set({ done: null }) : void act('ok')
export const check = () => act('check')
export const automatic = (on: boolean) => phone.automatic({ on }).then(hear, () => {})
