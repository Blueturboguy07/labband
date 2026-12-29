// A page that breaks: the person gets a way back, and the bug report names the error (report 01f49168: the app went blank, and only a restart helped).
import { strict as is } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ Safe }, { details, report }, { ui }] = await Promise.all(['/broken.tsx', '/report.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))

ui.set({ screen: 'studio', slot: 'sampler' })
const said: string[] = [], page = new Safe({ children: 'the page', back: async () => { said.push('back') } })
page.setState = (s: object) => { Object.assign(page.state, s); said.push('page') }
is.equal(page.render(), 'the page')
is.doesNotMatch(details(), /Broken page/)

// As React does it.
const fault = Object.assign(new TypeError("Cannot read properties of undefined (reading 'filter')"), { stack: 'TypeError: x\n    at http://localhost/assets/index-BVTT8k_a.js:1775:16639\n    at Array.map (<anonymous>)' })
page.state = Safe.getDerivedStateFromError(); page.componentDidCatch(fault)
is.match(details(), /Broken page: TypeError: Cannot read properties of undefined \(reading 'filter'\), studio\/sampler, index-BVTT8k_a\.js:1775:16639/)
// The long text about the sound does not push the error out.
report.set({ phone: 'Google Pixel 10a, Android 17', sound: 'x'.repeat(500) })
is.match(details(), /js:1775:16639/)

const { buttons, onClose } = page.render().props
is.deepEqual(buttons.map((b: [string]) => b[0]), ['Report a Bug', 'Go Back'])
buttons[0][1](); is.equal(report.get().open, true)
// First the broken page closes, then the rest is drawn again. The back button of the phone does the same.
await buttons[1][1](); is.deepEqual(said, ['back', 'page']); is.equal(page.render(), 'the page')
is.equal(onClose, buttons[1][1])
// Each page of the app is inside.
const app = readFileSync(`${import.meta.dirname}/app.tsx`, 'utf8')
is.match(app, /<Safe key=\{u\.slot\} back=\{shut\}><SlotHost /)
is.match(app, /<Safe back=\{flee\}>\s*\{u\.screen === 'create' \? <Create \/> : <Studio \/>\}/)
await vite.close()
console.log('broken page ok')
process.exit()
