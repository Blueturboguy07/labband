// A take that is almost silent gets one short line. A take with a real signal gets none.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, __core: true, innerWidth: 384, innerHeight: 832, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, requestAnimationFrame: () => 0, cancelAnimationFrame: none })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ stop, project, ui, lastTake }, { engine, levels }] = await Promise.all(['/store.ts', '/engine.ts'].map(f => vite.ssrLoadModule(f)))
project.set({ tracks: [{ id: 'v', kind: 'voice', name: 'Voice', regions: [], chain: [], vol: .8 }] })
/** One take of 3 s whose highest sample is `top` of 255. `zeros`: the microphone gave nothing at all. */
const take = async (top: number, zeros = false) => {
  engine.stop = async () => ({ clip: 'take-1', seconds: 3 })
  engine.peaks = async () => ({ rate: 50, values: Uint8Array.from({ length: 150 }, (_, i) => i === 70 ? top : 0) })
  levels.take = Array(90).fill(zeros ? 0 : .001)
  Object.assign(lastTake, { start: 0, track: 'v' }); ui.set({ toast: null }); project.set({ transport: 'recording' })
  await stop(); await new Promise(r => setTimeout(r, 10))
  return ui.get().toast
}
const LINE = 'That take is almost silent. Check the microphone.'
is.equal(await take(0), LINE); is.equal(await take(1), LINE, 'under -42 dB')
is.equal(await take(2), null, 'a real signal, even a very low one'); is.equal(await take(200), null)
is.equal(await take(0, true), null, 'only zeros: the line about the microphone has come during the recording')
console.log('quiet ok')
await vite.close()
process.exit()
