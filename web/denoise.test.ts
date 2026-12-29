// Report 4c171906: Denoise. The box stays until the core is ready, then the green bar shows. Old songs keep the old sound. And Play waits for a busy core without the wrong sign.
// The sound itself is measured in native/core/tests/lab.rs. The core here does one command after the other, like the real one, and `slow` makes the next one long.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>(), hears: Record<string, (d: unknown) => void> = {}
let asked: any[] = [], queue: Promise<unknown> = Promise.resolve(), slow: Promise<void> | null = null, broken = '', files = 0, playing = false, at = 0
const state = { recording: false, monitor: false, notice: null, route: { name: 'speaker', headphones: false, bluetooth: false }, latency: { outMs: 0 } }, wait = (ms = 20) => new Promise(r => setTimeout(r, ms))
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: ({ json }) => queue = queue.then(async () => {
    const v = JSON.parse(json), hold = slow
    slow = null
    await hold
    asked.push(v)
    if (v.cmd === 'transport.play') { playing = true; at = v.at }
    if (v.cmd === 'transport.stop' || v.cmd === 'record.stop') playing = state.recording = false
    if (v.cmd === 'record.start') playing = state.recording = true
    if (v.cmd !== 'clip.print') return { reply: JSON.stringify({ ok: true, result: null, state }) }
    return { reply: JSON.stringify(broken ? { ok: false, error: broken } : { ok: true, result: { clip: `take-b-${++files}`, seconds: v.to - v.from }, state }) }
  }),
  start: async ({ mic }) => ({ reply: JSON.stringify({ ok: true, result: null, state }), mic }), volume: async () => ({ volume: 1 }),
}
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) }, sessionStorage: { getItem: () => null, setItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [store, native, sound, spec, { denoise, cleaning }] = await Promise.all(['/store.ts', '/native.ts', '/engine.ts', '/spec.ts', '/packs/edit/denoise.ts'].map(f => vite.ssrLoadModule(f))), { ui, project, undo, clock } = store
type R = { id: string; [k: string]: any }
const cut = (id: string, start: number, dur: number, more = {}): R => ({ id, start, dur, wave: 'loud', clip: 'take-a-1', offset: start, len: 60, ...more }), list = (): R[] => project.get().tracks[0].regions
const open = (...regions: R[]) => { asked = []; clock.set(0); ui.set({ toast: null }); project.set({ tracks: [{ id: 'v', name: 'v', kind: 'voice', color: 1, muted: false, solo: false, vol: .7, pan: .5, regions }], past: [], future: [], tempo: 120, beats: 4, note: 4, transport: 'stopped', selectedTrack: 'v', selectedRegion: null }) }
const prints = () => asked.filter(v => v.cmd === 'clip.print'), hold = () => { let go = none; slow = new Promise<void>(r => { go = r }); return go }
sound.useSound(native.phone)
await native.open()

// Two parts of one take: the core works one time on the whole take, and the parts stay parts of one sound.
open(cut('a', 0, 2, { takes: [{ clip: 'take-a-0', offset: 0, len: 9 }, { clip: 'take-a-1', offset: 0, len: 60 }], used: 1 }), cut('b', 2, 2, { gain: -3 }), cut('c', 4, 2))
await wait(80)
let go = hold(), done = denoise(list().slice(0, 2))
await wait()
is.deepEqual([cleaning.get().part, ui.get().toast, list()[0].clip], [0, null, 'take-a-1'], 'the box stays while the core works, and nothing changed yet')
denoise(list().slice(0, 1)) // a second press
await wait(1700)
is.equal(cleaning.get().part !== null, true, 'also after 1.5 s')
go(); await done; await wait()
is.deepEqual(prints().map(({ cmd, ...v }) => v), [{ clip: 'take-a-1', from: 0, to: 60, quiet: false, soft: true }], 'the second press does not work again and does not hang')
is.deepEqual([cleaning.get().part, ui.get().toast], [null, { text: 'Success', good: true }])
is.deepEqual(list().map(r => [r.clip, r.offset, r.dur, r.len, r.gain, r.denoised]), [['take-b-1', 0, 2, 60, undefined, undefined], ['take-b-1', 2, 2, 60, -3, undefined], ['take-a-1', 4, 2, 60, undefined, undefined]])
is.deepEqual([store.takesOf(list()[0]).map((t: R) => t.clip), project.get().past.length], [['take-a-0', 'take-b-1'], 1], 'the other take stays, and it is one step')
undo(); is.deepEqual(list().map(r => r.clip), ['take-a-1', 'take-a-1', 'take-a-1'])

// A song from before: the mark goes to the core as it did. A new press starts from the take without the old way.
open(cut('a', 0, 2, { clip: 'take-c-1', denoised: true }), cut('b', 2, 2, { clip: 'take-c-1', denoised: true }))
is.deepEqual(spec.specOf(project.get()).tracks[0].audio.map((x: R) => [x.clip, x.quiet]), [['take-c-1', true], ['take-c-1', true]])
await denoise(list().slice(0, 1))
is.deepEqual([prints()[0].quiet, prints()[0].soft], [false, true])
is.deepEqual(spec.specOf(project.get()).tracks[0].audio.map((x: R) => [x.clip, x.quiet]), [['take-b-2', false], ['take-c-1', true]])
// A long file: only the part around the region.
open(cut('a', 0, 10, { clip: 'file-l-1', offset: 1000, len: 3600 })); await denoise(list())
is.deepEqual([prints()[0].from, prints()[0].to, list()[0].offset, list()[0].len], [700, 1310, 300, 610])
// The core fails: a message, and the region stays. A region that went away during the work stays away.
broken = 'os error 28'; open(cut('a', 0, 2, { clip: 'take-d-1', denoised: true })); await denoise(list()); broken = ''
is.deepEqual([ui.get().toast, list()[0].clip, list()[0].denoised, cleaning.get().part], ['The phone is full. Free some space and try again', 'take-d-1', true, null])
await wait(80); go = hold(); ui.set({ toast: null }); done = denoise(list()); await wait(); project.set({ tracks: [] }); go(); await done
is.deepEqual([project.get().tracks.length, ui.get().toast], [0, null])

// Play while the core is busy. The live reports go on and say "not playing". Before, the app believed them after 250 ms, and the sound started behind the sign Play.
const live = setInterval(() => hears.live?.({ json: JSON.stringify({ position: at, playing, recording: state.recording, counting: 0, monitor: false, rounds: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 0 }) }), 33)
const sign = () => project.get().transport, commands = () => asked.map(v => v.cmd).filter(c => /^(transport|record)/.test(c))
open(cut('a', 0, 60)); go = hold(); store.seek(3); store.play()
await wait(700)
is.deepEqual([sign(), clock.get(), playing], ['playing', 3, false], 'the sign says that it comes, and the line waits')
go(); await wait(400)
is.deepEqual([sign(), playing, at], ['playing', true, 3])
await store.stop(); await wait(); is.deepEqual([sign(), playing], ['stopped', false])
// Stop during the waiting: nothing sounds later. The same for Record: no hidden recording.
for (const start of ['play', 'record'] as const) {
  open(cut('a', 0, 60)); await wait(80); asked = []; go = hold(); store.editTrack('v', { vol: .3 }); await wait(80); void store[start](); await wait(300)
  void store.stop(); await wait(300); go(); await wait(300)
  is.deepEqual([sign(), playing, commands().at(-1)?.endsWith('.stop')], ['stopped', false, true], start)
}
clearInterval(live)
await vite.close()
console.log('denoise ok')
process.exit(0)
