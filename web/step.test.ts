// The step "Found a bug? Have an idea?" shows one time, on a quiet Create page only.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, __core: true, innerWidth: 384, innerHeight: 832, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ ui, shelf, project }, { news }, { report }, { step, stepDue, closeStep, sendFeedback }] = await Promise.all(['/store.ts', '/update.ts', '/report.ts', '/step.ts'].map(f => vite.ssrLoadModule(f)))

// A new install and an update from 0.1.24: nothing says that the step was seen.
shelf.set({ extra: { warned: 1, moved: 1 } })
is.equal(stepDue(), false, 'not before the app has started')
ui.set({ screen: 'create' }); step.set({ ready: true })
is.equal(stepDue(), true)
/** Something is in the way: the step waits, and it comes after. */
const waits = (what: string, begin: () => void, end: () => void) => { begin(); is.equal(stepDue(), false, what); end(); is.equal(stepDue(), true, `after ${what}`) }
waits('a first page', () => ui.set({ slot: 'hello' }), () => ui.set({ slot: null }))
waits('a sheet', () => ui.set({ sheet: 'new' }), () => ui.set({ sheet: null }))
waits('the Studio', () => ui.set({ screen: 'studio' }), () => ui.set({ screen: 'create' }))
waits('a recording', () => project.set({ transport: 'recording' }), () => project.set({ transport: 'stopped' }))
waits('the report page', () => report.set({ open: true }), () => report.set({ open: false }))
waits('the card of an update', () => news.set({ offered: true, card: true }), () => news.set({ offered: false, card: false }))
closeStep()
is.equal(stepDue(), false, 'one time only')
is.ok(shelf.get().extra.warned, 'the other marks stay')
shelf.set({ extra: {} })
sendFeedback()
is.equal(report.get().open, true, 'Send Feedback opens the page')
report.set({ open: false })
is.equal(stepDue(), false)
console.log('step ok')
await vite.close()
process.exit()
