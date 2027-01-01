// A take that the phone ends by itself (home, power key, a call) stays in the song. The report "not playing" can come before the take.
// A take that comes back after the app closed lies in the song like after a normal recording.
// A song plays on behind a dark screen (report b60a4c58). The card of the phone plays and pauses it there, and the page follows without a command.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>(), hears: Record<string, (d: unknown) => void> = {}
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }, reply = (result: unknown) => JSON.stringify({ ok: true, result, state })
/** What the core answers to `record.stop` of the page: nothing, because the phone was faster. */
const said: string[] = []
const calls: Record<string, (o: any) => Promise<unknown>> = { card: async o => { said.push(`card ${o.title} ${o.play}`) }, command: async ({ json }: { json: string }) => { const { cmd, name, text } = JSON.parse(json); if (/^transport/.test(cmd)) said.push(cmd); if (cmd === 'record.stop') await order.shift()?.(); if (name === 'session.json') session = text; return { reply: reply(cmd === 'take.recovered' ? back : null) } }, start: async () => ({ reply: reply(null), mic: true }), volume: async () => ({ volume: 1 }) }
const order: (() => unknown)[] = []
const frames: ((t: number) => void)[] = []
let back: unknown = null, session = ''
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false, documentElement: {} }, requestAnimationFrame: (f: (t: number) => void) => { frames.push(f); return 0 }, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) }, sessionStorage: { getItem: () => null, setItem: none } })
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
// Report 6242933d: a singer reads the lyrics during the take. From the other pages, a recording opens its track. An instrument opens its own page.
const page = async (kind: string, from: object) => { store.ui.set({ trackView: null, slot: null, ...from }); project.set({ tracks: project.get().tracks.map((t: object) => ({ ...t, kind })) }); await go(); const { screen, slot, trackView } = store.ui.get(); quiet(); await wait(20); return [screen, slot, !!trackView] }
is.deepEqual(await page('voice', { screen: 'lyrics' }), ['lyrics', null, false])
is.deepEqual(await page('voice', { screen: 'studio', slot: 'lyrics' }), ['studio', 'lyrics', false])
is.deepEqual(await page('voice', { screen: 'studio' }), ['studio', null, true])
is.deepEqual(await page('sampler', { screen: 'lyrics' }), ['studio', 'sampler', false])
project.set({ tracks: project.get().tracks.map((t: object) => ({ ...t, kind: 'voice' })) })

// The app closed during a recording over old sound: the same song as after a normal stop, also with the cycle on.
const old = { id: 'r', start: 0, dur: 10, len: 10, offset: 0, wave: 'silent', clip: 'take-a-1' }, id = project.get().tracks[0].id
const song = () => JSON.parse(JSON.stringify(project.get().tracks[0].regions, (k, v) => k === 'id' ? undefined : v))
for (const cycle of [false, true]) {
  const fresh = () => project.set({ cycle, cycleFrom: 1, cycleTo: 2, tracks: [{ ...project.get().tracks[0], regions: [old] }] })
  fresh(); store.clock.set(2); await record(); await wait(300); hears.state({ reply: reply({ clip: 'take-b-2', seconds: 5 }) }); await wait(20)
  const normal = song()
  is.ok(normal.some((r: { takes?: { clip: string }[] }) => r.takes?.some(t => t.clip === 'take-a-1')), 'the old sound is a take')
  is.ok(session.includes('"take-b-2"'), 'the song with the take is written at once')
  fresh(); session = ''; back = { clip: 'take-b-2', track: id, at: 2, seconds: 5 }; await native.rescue()
  is.deepEqual(song(), normal, `the take that came back, cycle ${cycle}`)
  is.equal(store.clock.get(), cycle ? 3 : 7, 'the play line stands inside the loop')
  is.ok(session.includes('"take-b-2"'))
  // The app closed again before the core forgot the take.
  await native.rescue()
  is.deepEqual(song(), normal, 'the take comes back only once')
}
// The card.
project.set({ name: 'Play' }); store.clock.set(3); said.length = 0
store.play(); await wait(50)
is.deepEqual(said, ['card Play Play', 'transport.play'], 'the phone knows the name before the song plays')
hears.card({ playing: false, at: 42 }); await wait(20)
is.equal(project.get().transport, 'stopped'); is.equal(store.clock.get(), 42, 'the line stands where the song ended')
hears.card({ playing: true, at: 42 }); await wait(20)
is.equal(project.get().transport, 'playing')
is.equal(said.length, 2, 'the core did it already')
hears.card({ playing: false, at: 50 }); await wait(20)
// Another language: the words change, the name of the song does not.
const { speak } = await vite.ssrLoadModule('/lang/index.ts'); speak('es'); said.length = 0
store.play(); await wait(50); is.equal(said[0], 'card Play Reproducir'); await store.stop(); speak('en')
// The sound of a tool ends with the page, as before. The button of a headset has no song while a tool is open.
const deck = await vite.ssrLoadModule('/packs/tools/deck.ts'); said.length = 0
await deck.enter(); is.deepEqual(said, ['card undefined Play'])
deck.put(deck.fileSong({ clip: 'x', name: 'x', seconds: 5 })); deck.toggle(); await wait(50)
is.deepEqual(said, ['card undefined Play', 'card undefined Play', 'transport.play'])
// The phone ends it (Home, a call). The line of the tool must not run on in the Studio.
await wait(300)
hears.live({ json: JSON.stringify({ position: 1, playing: false, recording: false, counting: 0, rounds: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 0 }) })
is.equal(deck.deck.get().playing, false); deck.leave()
store.clock.set(3); frames.splice(0).forEach(f => f(performance.now() + 1000)); is.equal(store.clock.get(), 3, 'the line of the Studio stands')
await vite.close()
console.log('takes ok')
process.exit(0)
