// The bug report: the text and the pictures of the person go to publik, for the people who build LabBand.
// Nothing of a song goes with it. The page shows everything that is sent.
import { clock, lastRecorded, makeStore, project, shelf, ui, type Region } from './store'
import { engine } from './engine'
import { aboutPhone, sendReport } from './publik'
import { faults } from './device'
import { isPhone, plugin } from './studio'

export const MOST = 4000, LEAST = 10, PICTURES = 3
type Report = { open: boolean; text: string; email: string; pictures: string[]; phone: string; take: string; sound: string; state: '' | 'sending' | 'sent'; error: string; /** The report that was sent has a mail address. */ answer?: boolean }
/** The text stays here when the page closes, until it is sent. */
export const report = makeStore<Report>({ open: false, text: '', email: '', pictures: [], phone: '', take: '', sound: '', state: '', error: '' })

const pages: string[] = [], messages: string[] = []
const keep = (list: string[], text: string, most: number) => { if (text && list.at(-1) !== text) list.push(text.slice(0, 160)); if (list.length > most) list.shift() }
ui.on(() => {
  const u = ui.get(), said = typeof u.toast === 'string' ? u.toast : ''
  // The tools of a region are one slot: the panel says which one the person used.
  keep(pages, [u.screen, u.slot ?? (u.mixer ? 'mixer' : u.trackView && 'track') ?? u.sheet, u.slot === 'regionToolbar' && u.panel?.replace(/:.*/, '')].filter(Boolean).join('/'), 8)
  if (/could not|cannot|failed|not open|error/i.test(said)) keep(messages, said, 5)
})
window.addEventListener('error', e => keep(messages, e.message, 5))
window.addEventListener('unhandledrejection', e => keep(messages, String(e.reason?.message ?? e.reason), 5))

let broken = ''
/** A page broke (broken.tsx): the error, the page, and the place in the app file. */
export const broke = (e: unknown) => { broken = [String(e), pages.at(-1), e instanceof Error && /[\w-]+\.js:\d+:\d+/.exec(e.stack ?? '')?.[0]].filter(Boolean).join(', ').slice(0, 240) }

/** Why a person may not hear the last take. No names of songs or tracks, and no sound. */
async function takeFacts() {
  const last = lastRecorded
  if (!last) return 'none'
  const long = `${last.seconds.toFixed(1)} s`
  if (last.notes) return `${long}, notes of an instrument, no microphone`
  if (!last.clip) return `${long}, no sound file`
  const peak = await engine.measure(last.clip).then(m => m.peak > -119 ? `peak ${Math.round(m.peak)} dB` : 'only zeros', () => 'peak unknown')
  // After an exit the song is closed, but it is still in the memory.
  const closed = ui.get().screen === 'create' && 'no song open', { tracks } = project.get(), has = (r: Region) => r.clip === last.clip || !!r.takes?.some(k => k.clip === last.clip)
  // Denoise and Merge write the sound into a new file: then the region in the place of the take counts.
  const there = (r: Region) => !!r.clip && r.start < last.start + last.seconds - .05 && r.start + r.dur > last.start + .05
  const own = tracks.find(t => t.regions.some(has)), track = own ?? tracks.find(t => t.id === last.track && t.regions.some(there))
  if (!track) return `${long}, ${peak}, ${closed || 'not in the song now'}`
  const r = track.regions.find(own ? has : there)!
  return [long, peak, closed, !own && 'other sound in its place', track.muted && 'track muted', !track.solo && tracks.some(t => t.solo) && 'another track solo', track.vol === 0 && 'track volume 0',
    !closed && clock.get() >= r.start + r.dur - .05 && 'play line after it'].filter(Boolean).join(', ')
}

// The last take comes early: the text is cut at its end.
export const details = () => [report.get().phone, broken && `Broken page: ${broken}`, report.get().take && `Last take: ${report.get().take}`, report.get().sound && `Sound: ${report.get().sound}`, `Pages: ${pages.join(' > ')}`, faults.length && `Problems: ${faults.join(' | ')}`, messages.length && `Messages: ${messages.join(' | ')}`].filter(Boolean).join('\n').slice(0, 950)

export function openReport() {
  report.set({ open: true, error: '', state: report.get().state === 'sending' ? 'sending' : '' })
  aboutPhone().then(phone => report.set({ phone }))
  takeFacts().then(take => report.set({ take }))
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
    report.set({ state: 'sent', text: '', pictures: [], answer: !!email.trim() })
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
