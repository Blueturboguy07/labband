// A MIDI file that comes in plays the real instruments, a file that goes out keeps its programs, and Play waits for the sounds.
import { strict as is } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), hears: Record<string, (d: unknown) => void> = {}
/** The core: the file that comes in, how often it says "not ready", and the instruments that have no room. */
type Line = { name: string; channel: number; program: number; notes: number[][] }
let lines: Line[] = [], slow = 0, full: string[] = []
const sent: any[] = [], state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: { outMs: 0 } }
const core: Record<string, (c: any) => unknown> = { 'bring.list': () => ({ zip: false }), 'bring.notes': () => ({ tempo: 120, beats: 4, note: 4, tracks: lines }), 'sounds.ready': () => slow-- <= 0, 'sounds.fit': c => c.names.filter((n: string) => !full.includes(n)) }
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => { const c = JSON.parse(json); sent.push(c); return { reply: JSON.stringify({ ok: true, result: core[c.cmd]?.(c) ?? null, state }) } }, start: async () => ({ reply: JSON.stringify({ ok: true, result: null, state }), mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, { CapacitorCustomPlatform: { name: 'android', plugins: {} }, requestAnimationFrame: () => 1, cancelAnimationFrame: none, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } } })
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ add, finish }, { REAL, REAL_KIT, instData, setData }, { real }, { project, ui, play, stop, track }, { midiFile }, sound, native] = await Promise.all(['/packs/move/bring.ts', '/packs/beats/song.ts', '/device.ts', '/store.ts', '/midi.ts', '/engine.ts', '/native.ts'].map(f => vite.ssrLoadModule(f)))
const line = (program: number, keys = [72], name = '', channel = 0): Line => ({ name, channel, program, notes: keys.map((k, i) => [i, 1, k, 100]) })
const bring = async (...l: Line[]) => { lines = l; ui.set({ toast: null }); await add([{ file: 'import/1-song.mid', name: 'song.mid' }]); await finish(); return project.get().tracks.map((t: any) => t.data.inst ?? t.data.kit) }
/** The programs in the MIDI file of a track. */
const programs = (t: unknown) => { const b = [...midiFile(t)]; return b.flatMap((x, i) => (x & 0xf0) === 0xc0 && b[i - 1] === 0 && i > 22 && i < 90 ? [[x & 15, b[i + 1]]] : []) }
const all = Array.from({ length: 128 }, (_, p) => line(p, [72, 76], `x${p}`))

// Without packs all is as before: these are the sounds of 0.1.32.
const was = (p: number) => p >= 32 && p < 40 ? 'Round Bass' : p === 40 || p === 41 ? 'Solo Violin' : p === 42 || p === 43 ? 'Cello Bed' : p === 45 || p === 46 ? 'Pizzicato' : p >= 44 && p < 56 ? 'Warm Section' : p === 56 ? 'Muted Trumpet' : p > 56 && p < 64 ? 'Horn Stack' : p >= 64 && p < 72 ? 'Sax Lead' : p >= 80 && p < 88 ? 'Neon Saw' : 'Studio Grand'
is.deepEqual(await bring(...all), all.map((_, p) => was(p)))
is.deepEqual(await bring(line(0, [36, 38], 'Drums', 9)), ['Boom Bap Pocket'])

// With them: one row for each family of 8 programs. A dot = the computed sound from before.
real.set({ list: REAL.map(([name]: [string]) => ({ name, credit: '' })) })
const G = 'Grand Piano', O = 'Organ', S = 'Steel Guitar', E = 'Electric Guitar', B = 'Electric Bass', V = 'Solo Violin', C = 'Cellos', W = 'Violins', T = 'Trumpet', X = 'Saxophone', F = 'Flute', _ = '.'
const want = [G, G, G, 'Upright Piano', 'Electric Piano', 'Electric Piano', _, _, ...Array(8).fill(_), ...Array(8).fill(O), 'Nylon Guitar', S, E, E, E, E, E, E, B, B, B, B, B, B, _, _, V, V, C, C, W, 'Pizzicato', 'Harp', _,
  W, W, _, _, 'Choir', 'Choir', _, _, T, 'Trombone', 'Trombone', T, 'French Horn', T, _, _, ...Array(8).fill(X), ...Array(8).fill(F), ...Array(24).fill(_), S, S, S, 'Harp', _, _, V, _, ...Array(16).fill(_)]
is.equal(want.length, 128)
is.deepEqual(await bring(...all), want.map((n, p) => n === _ ? was(p) : `Real ${n}`))
// Each file that goes out has the program that came in, until the person takes another instrument.
is.deepEqual(project.get().tracks.map((t: unknown) => programs(t)), all.map((_, p) => [[0, p]]))
const first = project.get().tracks[26]; setData(first.id, instData('Real Harp', { inst: 'Real Electric Guitar' })); is.deepEqual(programs(project.get().tracks[26]), [[0, 46]])
is.deepEqual(programs(track('n', 'x', 1, [], { kind: 'instrument', data: instData('Saw') })), [], 'a sound that no program names')
// Low strings and low brass. A file without programs: the names of its tracks. One name for all is the name of the song.
is.deepEqual(await bring(line(48, [43, 50]), line(61, [41, 48]), line(48, [48, 67])), ['Real Cellos', 'Real Trombone', 'Real Violins'])
is.deepEqual(await bring(line(0, [72], 'Violins'), line(0, [40], 'Bass'), line(0, [40], '808'), line(0, [60], 'Synth Strings'), line(0, [60], 'Acoustic Piano'), line(0, [60], 'Lead')), ['Real Violins', 'Real Electric Bass', 'Round Bass', 'Warm Section', 'Real Grand Piano', 'Neon Saw'])
is.deepEqual(await bring(line(0, [72], 'Violin Song'), line(33, [40], 'Violin Song')), ['Real Grand Piano', 'Real Electric Bass'])

// Channel 10: the real kit when it has all drums of the track. Its keys are those of the pack.
const drums = async (program: number, ...keys: number[]) => (await bring(line(program, keys, 'x', 9)))[0], pack = `${import.meta.dirname}/../native/sounds/real-drums.pack`
is.deepEqual([await drums(0, 36, 38, 42, 46, 49, 41, 54), await drums(40, 38), await drums(0, 36, 63), await drums(0, 58), await drums(25, 36), await drums(48, 41)], [REAL_KIT, REAL_KIT, ...Array(4).fill('Boom Bap Pocket')])
if (existsSync(pack)) { const b = readFileSync(pack), has = new Set([...b.toString('latin1', 12, 12 + b.readUInt32LE(8)).matchAll(/^zone (\d+) /gm)].map(m => +m[1])); for (let k = 27; k < 88; k++) is.equal(await drums(0, k) === REAL_KIT, has.has(k), `key ${k}`) }
await bring(line(8, [36, 38], 'x', 9)); is.deepEqual([programs(project.get().tracks[0]), project.get().tracks[0].regions[0].notes.map((n: { m: number }) => n.m)], [[[9, 8]], [36, 38]])

// The phone is nearly full: the others play their computed sound, and the person reads it. The program stays.
full = ['Real Grand Piano']; is.deepEqual(await bring(line(0), line(73)), ['Studio Grand', 'Real Flute']); is.match(String(ui.get().toast), /nearly full/); is.deepEqual(programs(project.get().tracks[0]), [[0, 0]])
full = []; await bring(line(0)); is.equal(ui.get().toast, null)

// Play waits until the core has the instruments, and a Stop ends that. The word comes when it takes long.
sound.useSound(native.phone); await native.open()
const names = () => sent.splice(0).map(c => c.cmd).filter(c => /^(sounds.ready|transport|record)/.test(c)), live = (loading: number) => hears.live({ json: JSON.stringify({ position: 0, playing: false, recording: false, counting: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 100, loading }) })
await wait(120); names(); slow = 2; play(); await wait(250)
is.deepEqual([sent.filter(c => c.cmd === 'sounds.ready').map(c => c.again), names()], [[true, false, false], ['sounds.ready', 'sounds.ready', 'sounds.ready', 'transport.play']])
await stop(); names(); slow = 99; live(1); await wait(320); live(1); ui.set({ toast: null }); play(); await wait(100); is.equal(ui.get().toast, 'Loading real instruments', 'also when the word was here before Play')
is.equal(project.get().transport, 'playing'); await stop(); await wait(150); is.ok(!names().includes('transport.play')); live(0)
slow = 2; void native.phone.record(project.get().tracks[0].id, 0, 0); await wait(250); is.deepEqual(names(), ['sounds.ready', 'sounds.ready', 'sounds.ready', 'record.start']); slow = 0; await native.phone.stop('recording'); names()
project.set({ tracks: [track('s', 'Saw', 1, [], { kind: 'instrument', data: instData('Saw') })] }); play(); await wait(80); is.deepEqual(names(), ['transport.play'], 'a song without them asks nothing'); await stop()

await vite.close()
console.log('gm ok')
process.exit(0)
