// A beat starts a song: LabBand asks for its tempo, and the beat keeps its speed. At the end: a new tempo while the song plays and while it stands still, and a frozen track without room.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
/** The core: it writes down what it gets, and `hold` keeps back its answer to a song. */
const sent: { cmd: string; scale?: number; at?: number; song?: { beat: number } }[] = [], hears: Record<string, (d: unknown) => void> = {}
let hold: Promise<void> | null = null, frame: () => void = none
const reply = JSON.stringify({ ok: true, result: null, state: { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: { outMs: 0 } } })
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => { const c = JSON.parse(json); if (/^(session.set|transport)/.test(c.cmd)) sent.push(c); if (c.cmd === 'session.set') await hold; return { reply } }, start: async () => ({ reply, mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, { CapacitorCustomPlatform: { name: 'android', plugins: {} }, requestAnimationFrame: (f: () => void) => { frame = f; return 1 }, cancelAnimationFrame: () => { frame = none }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } } })
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ project, ui, edit, undo, track, takeTempo }, { engine }, { askTempo }] = await Promise.all(['/store.ts', '/engine.ts', '/packs/edit/project.tsx'].map(f => vite.ssrLoadModule(f)))
/** A drum hit on each half beat, or hits at any time. */
let hits: [number, number][] = []
engine.hits = async () => hits
const beat = (bpm: number) => Array.from({ length: 60 }, (_, i): [number, number] => [i * 30 / bpm, i % 2 ? .4 : 1])
const region = (id: string) => ({ id, start: 0, dur: 30, len: 30, offset: 0, clip: 'file-1', wave: 'silent' })
const ask = async (bpm: number, name = 'beat.mp3', more: unknown[] = []) => {
  if (bpm) hits = beat(bpm)
  ui.set({ slot: null, panel: null, screen: 'studio' }); project.set({ tempo: 120, tracks: [track('t', 'beat', 1, [region('r')]), ...more], past: [], future: [], transport: 'stopped' })
  await askTempo([{ clip: 'file-1', name, seconds: 30 }], ['r']); return ui.get().slot && Number(ui.get().panel.slice(1))
}
is.deepEqual([await ask(140), await ask(95)], [140, 95])
is.deepEqual([await ask(120), await ask(0, 'Dark 60 bpm.wav')], [null, null], 'the grid fits already')
is.equal(await ask(0, 'Dark Trap 148bpm.wav'), 148, 'the name tells it')
is.equal(await ask(140, 'beat.mp3', [track('v', 'voice', 2, [region('s')])]), null, 'a new tempo stretches the other sounds')
// The person has a tempo or the click already, or the sound is one hit: no question.
const chose = async (what: object, seconds = 30) => { hits = beat(140); ui.set({ slot: null, panel: null, screen: 'studio' }); project.set({ tempo: 120, metronome: false, tracks: [track('t', 'beat', 1, [region('r')])], past: [], future: [], transport: 'stopped', ...what }); await askTempo([{ clip: 'file-1', name: 'Beat 140 bpm.mp3', seconds }], ['r']); project.set({ metronome: false }); return ui.get().slot }
is.deepEqual([await chose({}), await chose({ tempo: 95 }), await chose({ metronome: true }), await chose({ past: [{ tempo: 95 }] }), await chose({}, 2)], ['beatTempo', null, null, null, null], 'free, a tempo, the click, 120 again by hand, a short sound')
let seed = 7, at = 0
hits = Array.from({ length: 60 }, () => { seed = seed * 16807 % 2147483647; at += .2 + seed / 2147483647 * .6; return [at, 1] }); is.equal(await ask(0), null, 'no beat')
// The song takes the tempo, the beat stays as it is, and one Undo brings the old tempo back.
await ask(140); const was = JSON.stringify(project.get().tracks)
takeTempo(140); is.deepEqual([project.get().tempo, JSON.stringify(project.get().tracks), project.get().past.length], [140, was, 1])
undo(); is.deepEqual([project.get().tempo, JSON.stringify(project.get().tracks)], [120, was])
edit({ tempo: 140 }); is.ok(JSON.stringify(project.get().tracks) !== was, 'by hand it stretches, as before')

// The song plays: the core gets the new place together with the new song. A place that came alone was old when the sounds were ready, and the song went back to it.
const [native, sound, { clock, play, stop }] = await Promise.all(['/native.ts', '/engine.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))
sound.useSound(native.phone); await native.open()
const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), names = () => sent.splice(0).map(c => c.cmd + (c.scale && c.scale !== 1 ? ` x${+c.scale.toFixed(3)}` : ''))
const report = (position: number) => { hears.live({ json: JSON.stringify({ position, playing: true, recording: false, counting: 0, monitor: false, rounds: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 100 }) }); frame() }
const near = (at: number, why: string) => is.ok(Math.abs(clock.get() - at) < .25, `${why}: ${clock.get()}, not ${at}`)
project.set({ tempo: 120, tracks: [track('t', 'beat', 1, [region('r')])], past: [], future: [] }); clock.set(10)
play(); await wait(60); report(10); names()
let done = none; hold = new Promise(r => { done = r })
edit({ tempo: 100 }); await wait(400)
is.deepEqual(names(), ['session.set x1.2'], 'one command with the song and the place')
report(10.4); near(12.4, 'until the core has the new song, its reports count in the old time')
done(); hold = null; await wait(300)
// The line goes to the sound in half a second.
const from = performance.now(), truth = () => 13 + (performance.now() - from) / 1000
for (let i = 0; i < 16; i++) { report(truth()); await wait(33) }
report(truth()); is.ok(Math.abs(clock.get() - truth()) < .05, `then they count again: ${clock.get()}, not ${truth()}`)
undo(); await wait(100); is.deepEqual(names(), ['session.set x0.833']); near(truth() / 1.2, 'Undo')
await stop(); names()
// It stands still: a held + gives the core one song, when the finger has stopped. Play does not wait for that.
clock.set(10); await wait(100); names()
for (let i = 1; i <= 6; i++) { edit({ tempo: 120 + i }); await wait(100) }
is.deepEqual(names(), [], 'the + is still down'); await wait(400); is.deepEqual(names(), ['session.set x0.952'])
edit({ tempo: 60 }); play(); await wait(60)
is.equal(sent[0]?.song?.beat, 1, 'Play has the new tempo'); is.ok(Math.abs(sent[1]?.at! - 20) < .01, 'and starts at the same bar'); is.deepEqual(names(), ['session.set x2.1', 'transport.play'])
await stop()
// The core has no room for the finished sound of a frozen track: the person who froze it reads it, one time. A song that opens with frozen tracks says nothing.
const full = (refused: number, tight = false) => { ui.set({ toast: null }); hears.live({ json: JSON.stringify({ position: 0, playing: false, recording: false, counting: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 100, refused, tight }) }); return ui.get().toast }
project.set({ tracks: [track('u', 'open', 1, [region('q')], { frozen: true })] }); await wait(100); is.equal(full(1), null)
const freeze = async (frozen: boolean) => { project.set({ tracks: project.get().tracks.map((t: object) => ({ ...t, frozen })) }); await wait(100) }
await freeze(false); is.equal(full(1), null); await freeze(true); is.equal(full(1), null)
is.equal(full(2), 'No room for another frozen track. Unfreeze one to make room'); is.equal(full(3), null, 'one time')
await freeze(false); await freeze(true); is.equal(full(4, true), 'The phone is full. Free some space and try again')
await vite.close()
console.log('tempo ok')
process.exit(0)
