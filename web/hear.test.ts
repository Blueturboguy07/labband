// Report 14cc5e36: a person wants to hear the own voice with Bluetooth headphones. It works after one question for each device. The core here has the rules of control.rs.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, hears: Record<string, (d: unknown) => void> = {}, files = new Map<string, string>()
const wire = { name: 'wired Phone', headphones: true, bluetooth: false, speaker: false, port: 'wire' }, buds = { ...wire, name: 'bluetooth Buds', bluetooth: true, port: 'Buds 1' }, others = { ...buds, port: 'Buds 2' }
const box = { ...buds, name: 'bluetooth Box', port: 'Box', speaker: true }, phone = { ...wire, name: 'speaker Phone', headphones: false, port: 'phone' }
const core = { recording: false, monitor: false, notice: null as string | null, route: wire, latency: {} }
const reply = (result: unknown) => JSON.stringify({ ok: true, result, state: core })
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: async ({ json }) => {
    const v = JSON.parse(json), r = core.route
    if (v.cmd === 'monitor.set') {
      if (v.on && (!r.headphones || r.speaker)) return { reply: '{"ok":false,"error":"monitor_needs_headphones"}' }
      if (v.on && r.bluetooth && v.port !== r.port) return { reply: '{"ok":false,"error":"monitor_bluetooth"}' }
      core.monitor = v.on
    }
    if (v.cmd === 'record.start') core.recording = true
    if (v.cmd === 'record.stop') { core.recording = false; return { reply: reply({ clip: 'take-a-1', seconds: 3 }) } }
    if (v.cmd === 'file.write') { files.set(v.name, v.text); return { reply: reply(null) } }
    return { reply: reply(v.cmd === 'file.read' ? { text: files.get(v.name) ?? null } : null) }
  },
  start: async ({ mic }) => ({ reply: reply(null), mic }), volume: async () => ({ volume: 1 }),
}
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [store, native, sound, { device, toggleMonitor, agree }, keep, sounds] = await Promise.all(['/store.ts', '/native.ts', '/engine.ts', '/device.ts', '/keep.ts', '/packs/video/sound.ts'].map(f => vite.ssrLoadModule(f))), { ui } = store
const wait = (ms = 20) => new Promise(r => setTimeout(r, ms))
const OLD = 'Track monitoring has been disabled to prevent audio feedback. Plug in your headphones to enable monitoring.', LATE = 'Monitoring enabled. You hear yourself late with Bluetooth'
/** The sound moves to another device. The rule of `route.set`. */
const move = (to: typeof wire) => { if (!to.headphones || to.speaker || (core.route.bluetooth || to.bluetooth) && to.port !== core.route.port) core.monitor = false; core.route = to; hears.state({ reply: reply(null) }) }
/** A press on the button: [the question is open, the person hears the microphone, the message]. */
const now = () => { const all = [device.get().asks, core.monitor && device.get().monitor, ui.get().toast]; ui.set({ toast: null }); return all }
const press = async () => { toggleMonitor(); await wait(); return now() }

sound.useSound(native.phone); ui.set({ screen: 'create' }); await native.open(); await wait()
keep.newProject(); store.addTrack('Voice', 'voice'); await wait(); ui.set({ toast: null })

is.deepEqual(await press(), [false, true, 'Monitoring enabled'], 'a cable has no question')
move(buds)
is.deepEqual(now(), [false, false, null], 'Bluetooth comes: nobody asked yet')
is.deepEqual(await press(), [true, false, null], 'the question')
device.set({ asks: false }); await wait()
is.deepEqual(now(), [false, false, null], 'Cancel')
await press(); agree(); agree(); await wait()
is.deepEqual(now(), [false, true, LATE], 'Turn On, with two fast taps')
move({ ...buds }); await wait()
is.deepEqual(now(), [false, true, null], 'a new stream on the same device')
is.deepEqual(await press(), [false, false, 'Monitoring disabled'])
is.deepEqual(await press(), [false, true, LATE], 'the second time has no question')
move(others)
is.deepEqual(now(), [false, false, null], 'another device')
is.deepEqual(await press(), [true, false, null], 'has its own question')
move(box); agree(); await wait()
is.deepEqual(now(), [false, false, null], 'the question closes when another device plays')
is.deepEqual(await press(), [false, false, OLD], 'a Bluetooth speaker')
move(phone)
is.deepEqual(await press(), [false, false, OLD], 'the speaker of the phone')
// The headphones changed, and the page did not hear of it yet.
move(wire); core.route = others
is.deepEqual(await press(), [false, false, 'Your headphones changed. Try again'])

// The person leaves while the question is open (another app sends a song).
move(others); await press(); keep.leaveStudio(); await wait(); agree(); await wait()
is.deepEqual(now(), [false, false, null], 'the first pages have no question')

// Video Mix stops it under the finished take and begins it again by itself. In between, the sound moves from the cable to Bluetooth.
move(wire); ui.set({ slot: 'videoMix' }); let v = sounds.voice({ time: none, quiet: none }); await v.enter()
const mix = { take: null as unknown, track: null, volume: { video: .7, track: .7 }, chain: { links: [] } }
await press(); v.song({ ...mix, take: { clip: 'a', seconds: 1 } }); await wait(); is.equal(core.monitor, false); move(others); v.song(mix); await wait()
is.deepEqual(now(), [false, false, null], 'Video Mix does not switch it on without the question')
is.deepEqual(await press(), [true, false, null]); agree(); await wait(); is.deepEqual(now(), [false, true, LATE], 'Video Mix has the same question')
v.song({ ...mix, take: { clip: 'a', seconds: 1 } }); await wait(); is.equal(core.monitor, false); v.song(mix); await wait(); is.equal(core.monitor, true, 'and the next recording has it again')
v.leave(); ui.set({ slot: null }); await wait(); is.equal(core.monitor, false)
// From the Studio with a cable into Video Mix, and back with Bluetooth.
keep.newProject(); store.addTrack('Voice', 'voice'); await wait(); move(wire); await press(); ui.set({ slot: 'videoMix' }); v = sounds.voice({ time: none, quiet: none }); await v.enter(); await press(); move(buds); move({ ...buds, port: 'Buds 3' }); v.leave(); ui.set({ slot: null }); await wait()
is.deepEqual(now(), [false, false, null], 'the switch of the Studio does not come back on another device')

await vite.close()
console.log('hearing yourself with Bluetooth ok')
process.exit(0)
