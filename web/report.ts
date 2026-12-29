// The bug report: the text and the pictures of the person go to publik, for the people who build LabBand.
// Nothing of a song goes with it. The page shows everything that is sent.
import { makeStore, shelf, ui } from './store'
import { aboutPhone, sendReport } from './publik'
import { faults } from './device'
import { isPhone, plugin } from './studio'

export const MOST = 4000, LEAST = 10, PICTURES = 3
type Report = { open: boolean; text: string; email: string; pictures: string[]; phone: string; sound: string; state: '' | 'sending' | 'sent'; error: string }
/** The text stays here when the page closes, until it is sent. */
export const report = makeStore<Report>({ open: false, text: '', email: '', pictures: [], phone: '', sound: '', state: '', error: '' })

const pages: string[] = [], messages: string[] = []
const keep = (list: string[], text: string, most: number) => { if (text && list.at(-1) !== text) list.push(text.slice(0, 160)); if (list.length > most) list.shift() }
ui.on(() => {
  const u = ui.get(), said = typeof u.toast === 'string' ? u.toast : ''
  keep(pages, [u.screen, u.slot ?? (u.mixer ? 'mixer' : u.trackView && 'track') ?? u.sheet].filter(Boolean).join('/'), 8)
  if (/could not|cannot|failed|not open|error/i.test(said)) keep(messages, said, 5)
})
window.addEventListener('error', e => keep(messages, e.message, 5))
window.addEventListener('unhandledrejection', e => keep(messages, String(e.reason?.message ?? e.reason), 5))

let broken = ''
/** A page broke (broken.tsx): the error, the page, and the place in the app file. */
export const broke = (e: unknown) => { broken = [String(e), pages.at(-1), e instanceof Error && /[\w-]+\.js:\d+:\d+/.exec(e.stack ?? '')?.[0]].filter(Boolean).join(', ').slice(0, 240) }

export const details = () => [report.get().phone, broken && `Broken page: ${broken}`, report.get().sound && `Sound: ${report.get().sound}`, `Pages: ${pages.join(' > ')}`, faults.length && `Problems: ${faults.join(' | ')}`, messages.length && `Messages: ${messages.join(' | ')}`].filter(Boolean).join('\n').slice(0, 950)

export function openReport() {
  report.set({ open: true, error: '', state: report.get().state === 'sending' ? 'sending' : '' })
  aboutPhone().then(phone => report.set({ phone }))
  if (isPhone) plugin.facts().then(r => report.set({ sound: r.text.slice(0, 500) }), () => { /* the report goes without it */ })
}
/** From the menu of the app's icon: a text field below the page must not keep the keyboard. */
export function reportFromIcon() {
  (document.activeElement as HTMLElement | null)?.blur()
  openReport()
}
export const closeReport = () => report.set({ open: false })

export async function send() {
  const { text, email, pictures, state } = report.get()
  if (state) return
  report.set({ state: 'sending', error: '' })
  try {
    await sendReport(`${text.trim()}\n\n${details()}`, email.trim(), pictures)
    report.set({ state: 'sent', text: '', pictures: [] })
  } catch (e) { report.set({ state: '', error: `${e instanceof Error ? e.message : e} Your text stays here.` }) }
}

/** A picture as JPEG in base64, at most 1600 px long. */
export async function shrink(file: File) {
  const pic = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(pic.width, pic.height)), c = document.createElement('canvas')
  c.width = Math.round(pic.width * k); c.height = Math.round(pic.height * k)
  c.getContext('2d')!.drawImage(pic, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', .8).split(',')[1]
}

/** The page after the sign-in that says "LabBand can have bugs". It shows once. */
export const warned = () => !!shelf.get().extra.warned
export const markWarned = () => shelf.set({ extra: { ...shelf.get().extra, warned: Date.now() } })
