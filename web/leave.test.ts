// Report 1858f0c5: the person leaves the Studio, and the headphones still play the microphone. The core here only keeps the switch.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>(), hears: Record<string, (d: unknown) => void> = {}, asked: string[] = [], files = new Map<string, string>()
const core = { recording: false, monitor: true, notice: null, route: { name: 'usb', headphones: true, bluetooth: false }, latency: {} }, reply = (result: unknown) => JSON.stringify({ ok: true, result, state: core })
/** The person did not answer the question for the microphone yet. */
let question = Promise.resolve(), busy = Promise.resolve()
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: async ({ json }) => {
    const v = JSON.parse(json)
    if (v.cmd === 'monitor.set') { asked.push(`monitor ${v.on}`); await busy; core.monitor = v.on }
    if (v.cmd === 'record.start') core.recording = true
    if (v.cmd === 'record.stop') { core.recording = false; asked.push('record.stop'); return { reply: reply({ clip: 'take-a-1', seconds: 3 }) } }
    if (v.cmd === 'file.write') { files.set(v.name, v.text); return { reply: reply(null) } }
    return { reply: reply(v.cmd === 'file.read' ? { text: files.get(v.name) ?? null } : null) }
  },
  start: async ({ mic }) => { if (mic) await question; return { reply: reply(null), mic } }, volume: async () => ({ volume: 1 }),
}
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) }, sessionStorage: { getItem: () => null, setItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [store, native, sound, { device, toggleMonitor }, keep, sounds] = await Promise.all(['/store.ts', '/native.ts', '/engine.ts', '/device.ts', '/keep.ts', '/packs/video/sound.ts'].map(f => vite.ssrLoadModule(f))), { ui, project } = store
const wait = (ms = 20) => new Promise(r => setTimeout(r, ms)), faults: string[] = []
const check = (name: string, now: unknown, want: unknown) => { try { is.deepEqual(now, want) } catch { faults.push(`${name}: ${JSON.stringify(now)}, not ${JSON.stringify(want)}`) } }
const now = () => [core.monitor, device.get().monitor]
/** A person in the Studio who hears the microphone. */
const inside = async () => { keep.newProject(); store.addTrack('Voice', 'voice'); await wait(); if (!device.get().monitor) toggleMonitor(); await wait(); check('the switch works in the Studio', now(), [true, true]); ui.set({ toast: null }) }

// The page starts again (an update, a low memory), and the core still has the switch on.
sound.useSound(native.phone)
ui.set({ screen: 'create' })
await native.open(); await wait()
check('the app starts on the first page', now(), [false, false])

await inside(); keep.leaveStudio(); await wait()
check('exit', now(), [false, false])
check('exit says nothing', ui.get().toast, null)
keep.newProject(); await wait()
check('the next song starts without it', now(), [false, false])

await inside(); await keep.saveProject('One'); const { file } = project.get(); ui.set({ screen: 'create', slot: 'library' }); await wait(); await keep.openSaved(file); await wait()
check('a song of the Library', [ui.get().screen, ...now()], ['studio', false, false])
await inside(); await keep.openSaved(file); await wait()
check('another song opens over the open one (an import)', now(), [false, false])

await inside()
for (const screen of ['settings', 'lyrics', 'studio']) { ui.set({ screen }); await wait(); check(`the tab ${screen} is in the Studio`, now(), [true, true]) }

// The question for the microphone is open, and the person leaves.
toggleMonitor(); await wait(); device.set({ mic: null })
let answer = none
question = new Promise<void>(r => { answer = r }); toggleMonitor(); await wait(); keep.leaveStudio(); await wait(); ui.set({ toast: null }); answer(); await wait()
check('the answer comes after the exit', now(), [false, false])
check('and says nothing', ui.get().toast, null)

// Off and on again, and out at once: the answers of the core come late.
await inside(); toggleMonitor(); await Promise.resolve(); toggleMonitor(); keep.leaveStudio(); await wait()
check('two fast taps and the exit', now(), [false, false])

// Video Mix has its own headphones button. On the first pages it ends with Video Mix, and from the Studio the switch of the Studio comes back.
ui.set({ slot: 'videoMix' }); let v = sounds.voice({ time: none, quiet: none }); await v.enter(); toggleMonitor(); await wait()
check('Video Mix', now(), [true, true])
v.leave(); ui.set({ slot: null }); await wait()
check('Video Mix is closed', now(), [false, false])
await inside(); ui.set({ slot: 'videoMix' }); v = sounds.voice({ time: none, quiet: none }); await v.enter(); await wait(); v.leave(); ui.set({ slot: null }); await wait()
check('Video Mix over the Studio', now(), [true, true])

// A recording never loses its sound: only the switch of the headphones goes.
asked.length = 0; store.clock.set(0); await store.record(); await wait(300); toggleMonitor(); await wait(); check('the take runs without it', [core.recording, core.monitor], [true, false])
check('nobody leaves a recording', [keep.mayLeave?.(), ui.get().toast], [false, 'Stop recording first'])
ui.set({ toast: null })
await store.stop(); await wait(); check('after it the way is free', keep.mayLeave?.(), true); keep.leaveStudio(); await wait()
check('the take is in the song', project.get().tracks[0].regions.map((r: { clip: string }) => r.clip), ['take-a-1'])

// The core is busy, and an older report of the phone ("on") waits before the answer to the exit. Then Video Mix opens: its button tells the truth.
await inside(); const old = reply(null); let free = none
busy = new Promise<void>(r => { free = r }); keep.leaveStudio(); await wait(); ui.set({ slot: 'videoMix' }); hears.state({ reply: old }); free(); await wait()
check('Video Mix after a late report', now(), [false, false])
ui.set({ slot: null }); await wait()

await vite.close()
is.deepEqual(faults, [])
console.log('leaving the Studio ok')
process.exit(0)
