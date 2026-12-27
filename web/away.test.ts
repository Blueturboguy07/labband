// A take that the phone ends by itself (home, power key, a call) stays in the song. The report "not playing" can come before the take.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>(), hears: Record<string, (d: unknown) => void> = {}
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }, reply = (result: unknown) => JSON.stringify({ ok: true, result, state })
/** What the core answers to `record.stop` of the page: nothing, because the phone was faster. */
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => { if (JSON.parse(json).cmd === 'record.stop') await order.shift()?.(); return { reply: reply(null) } }, start: async () => ({ reply: reply(null), mic: true }), volume: async () => ({ volume: 1 }) }
const order: (() => unknown)[] = []
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) }, sessionStorage: { getItem: () => null, setItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [store, native, sound] = await Promise.all(['/store.ts', '/native.ts', '/engine.ts'].map(f => vite.ssrLoadModule(f))), { project, record, addTrack } = store
sound.useSound(native.phone)
await native.open()
addTrack('Voice', 'voice')
const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), clips = () => project.get().tracks[0].regions.map((r: { clip: string }) => r.clip)
const quiet = () => hears.live({ json: JSON.stringify({ position: 5, playing: false, recording: false, counting: 0, monitor: false, rounds: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 100 }) })
const take = (clip: string) => hears.state({ reply: reply({ clip, seconds: 5 }) })
const go = async () => { store.clock.set(project.get().tracks[0].regions.length * 10); await record(); await wait(300); is.equal(project.get().transport, 'recording') }

await go(); take('one'); quiet(); await wait(20)
is.deepEqual(clips(), ['one'], 'the take comes first')
await go(); order.push(() => take('two')); quiet(); await wait(20)
is.deepEqual(clips(), ['one', 'two'], '"not playing" comes first')
is.equal(project.get().transport, 'stopped')
// The take of the phone is used only once.
await go(); quiet(); await wait(20)
is.deepEqual(clips(), ['one', 'two'])
await vite.close()
console.log('takes ok')
process.exit(0)
