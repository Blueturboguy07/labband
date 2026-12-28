// The phone stops the sound of Video Mix. It plays a hidden song, so the project says nothing about it. From the main folder: node web/packs/video/sound.test.ts
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const state = { recording: false, monitor: false, notice: null as string | null, route: { name: '', headphones: true, bluetooth: false }, latency: { outMs: 10, usedMs: 40 } }, reply = (result: unknown) => JSON.stringify({ ok: true, result, state })
const dropped: string[] = []
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => ({ reply: reply(JSON.parse(json).cmd === 'file.read' ? { text: null } : null) }), start: async () => ({ reply: reply(null), mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'ios', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }, { name: 'Camera', methods: [{ name: 'drop', rtype: 'promise' }] }],
  nativePromise: async (plugin: string, name: string, o: unknown) => plugin === 'Camera' ? void dropped.push(JSON.stringify(o)) : calls[name](o), nativeCallback: () => '1' }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [native, { useSound }, sounds, { tidy }, { ui }] = await Promise.all(['/native.ts', '/engine.ts', '/packs/video/sound.ts', '/keep.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))
useSound(native.phone)
await native.open()
let quiet = 0
const v = sounds.voice({ time: none, quiet: () => { quiet++ } }), m = { step: 'record', preset: null, track: null, volume: { video: .5, track: .5 }, take: null }
const pull = () => native.phone.state({ ...state, notice: 'headphones_removed', route: { ...state.route, headphones: false } })
const live = (playing: boolean) => native.phone.heard({ playing, position: 1, input: .1, left: 0, right: 0, progress: 0, counting: 0, rounds: 0, tuner: {} })
await v.enter()
pull(); is.equal(quiet, 0, 'the camera page has nothing to end')
await v.record(m)
pull(); is.equal(quiet, 1, 'the headphones come out: the take ends')
await v.stop(true)
v.song({ ...m, take: { clip: 'take-1', seconds: 5 } }); v.play(); await wait(300)
live(true); is.equal(quiet, 1)
live(false); is.equal(quiet, 2, 'the edit page hears that the sound stopped')
v.leave()

// The app closed on the edit page: the next start deletes its film and video. An open Video Mix keeps its new one.
ui.set({ slot: 'videoMix' }); await tidy(); await wait(20); is.deepEqual(dropped, [])
ui.set({ slot: null }); await tidy(); await wait(20); is.deepEqual(dropped, ['{}'], 'all films are gone')
await vite.close()
console.log('sound of video mix ok')
process.exit(0)
