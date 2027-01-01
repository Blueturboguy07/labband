// A MIDI file that comes in plays the real instruments, a file that goes out keeps its programs, and Play waits for the sounds.
import { strict as is } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), hears: Record<string, (d: unknown) => void> = {}
/** The core: the file that comes in, how often it says "not ready", and the instruments that have no room. */
type Line = { name: string; sound?: string; channel: number; program: number; volume?: number; expression?: number; pan?: number; notes: number[][] }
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
const [{ add, finish }, { REAL, REAL_KIT, instData, kitPads, setData }, { real }, { project, ui, play, stop, track, VOL0 }, { midiFile }, sound, native] = await Promise.all(['/packs/move/bring.ts', '/packs/beats/song.ts', '/device.ts', '/store.ts', '/midi.ts', '/engine.ts', '/native.ts'].map(f => vite.ssrLoadModule(f)))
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

// The drums of a ready kit go out as drums (channel 10) with the notes of General MIDI, and the same kit comes in again. A pad that is no drum plays its own note, as before.
const read = (t: any): Line => { const b = [...midiFile(t)], sound = b.findIndex((x, i) => x === 0xff && b[i + 1] === 4), on = b.flatMap((x, i) => (x & 0xf0) === 0x90 && i > 22 && b[i + 2] === 127 ? [[x & 15, b[i + 1]]] : [])
  return { ...line(0, on.map(x => x[1]), t.name, on[0][0]), sound: sound < 0 ? '' : String.fromCharCode(...b.slice(sound + 3, sound + 3 + b[sound + 2])) } }
const kitTrack = (kit: string, on: number[], pads = kitPads(), more = {}) => track('k', 'Beat', 1, [{ id: 'r', start: 0, dur: 8, wave: 'silent', notes: on.map((p, i) => ({ t: i, d: .5, m: 36 + p, v: 1 })) }], { kind: 'sampler', data: { kit, pads, ...more } }), beat = [0, 1, 2, 3, 8, 9, 10, 11]
for (const kit of ['Boom Bap Pocket', 'Gumdrop Trap']) {
  const t = kitTrack(kit, beat); project.set({ tracks: [t], tempo: 120 }); const out = read(t)
  is.deepEqual([out.channel, out.notes.map(n => n[2])], [9, [36, 37, 38, 39, 42, 46, 49, 63]], 'drums of General MIDI')
  is.deepEqual([await bring(out), project.get().tracks[0].regions[0].notes.map((n: { m: number }) => n.m - 36)], [[kit], beat], 'the same kit again')
}
for (const t of [kitTrack('Boom Bap Pocket', [0, 12]), kitTrack('Boom Bap Pocket', [0], kitPads().map((p: object) => ({ ...p, clip: 'x' })))]) { project.set({ tracks: [t] }); is.equal(read(t).channel, 0) }

// The volume, the expression and the pan of each channel. Many tracks begin lower, so that they do not reach the full level together.
const loud = async (...l: Partial<Line>[]) => { await bring(...l.map(x => ({ ...line(0), ...x }))); return project.get().tracks.map((t: any) => [t.vol / VOL0, t.pan].map(x => +x.toFixed(3))) }
is.deepEqual(await loud({}, { volume: 50, pan: 0 }, { volume: 100, expression: 63.5, pan: 127 }), [[1, .5], [.5, 0], [.5, 1]])
is.deepEqual(await loud({ volume: 127, pan: 64 }, { volume: 63.5, pan: 32 }), [[1, .5], [.5, .25]], 'no track is louder than 0 dB')
const sixteen = await loud(...Array(16).fill({})); is.ok(sixteen.every((x: number[]) => x[0] ** 2 < .45 && x[0] ** 2 > .4), `each of 16 has 7 dB less: ${sixteen[0]}`)
is.deepEqual((await loud({ channel: 9, program: 25, notes: [[0, 1, 36, 100]] }))[0], [.6, .5], 'the computed drums are louder than the real ones')
// A track that goes out as a MIDI file and comes in again keeps its fader and its pan knob, also over 0 dB and a computed kit. Other programs read controller 7 and 10.
const turns = (t: unknown) => { const b = [...midiFile(t)], at = (k: number) => b.findIndex((x, i) => (x & 0xf0) === 0xb0 && b[i - 1] === 0 && b[i + 1] === k); return { volume: b[at(7) + 2], pan: b[at(10) + 2], own: String.fromCharCode(...b).includes('\xff\x01\x07LabBand') } }
for (const [vol, pan] of [[VOL0, .5], [1, 0], [.9, 1], [.3, .25], [.05, .8]]) for (const [what, from] of [['keys', track('n', 'Lead', 1, [{ id: 'r', start: 0, dur: 2, wave: 'silent', notes: [{ t: 0, d: 1, m: 60, v: 1 }] }], { kind: 'instrument', data: instData('Saw') })], ['kit', kitTrack('Boom Bap Pocket', beat)]] as const) {
  const t = { ...from, vol, pan }; project.set({ tracks: [t] }); const out = { ...read(t), ...turns(t) }
  await bring(out); const [back] = project.get().tracks; is.ok(Math.abs(back.vol - vol) < .005 && Math.abs(back.pan - pan) < .005 && !back.muted, `${what} ${vol} ${pan} -> ${back.vol} ${back.pan}`)
}
// A volume of 0 in the file: the track is muted at the usual level, and a word says it. Before, its fader was at the bottom without a word.
await bring({ ...line(0), volume: 0 }, line(0)); is.deepEqual(project.get().tracks.map((t: any) => [t.muted, t.vol === VOL0]), [[true, true], [false, true]]); is.match(String(ui.get().toast), /volume 0/)
// One name for all lines is the name of the song: each track has the name of its instrument.
await bring(line(0, [72], 'Night'), line(33, [40], 'Night'), line(4, [72], 'Night'), line(4, [72], 'Night'), line(0, [36, 38], 'Night', 9)); const named = () => project.get().tracks.map((t: { name: string }) => t.name)
is.deepEqual(named(), ['Grand Piano', 'Electric Bass', 'Electric Piano', 'Electric Piano 2', 'Drum Kit'])
await bring(line(0), line(33, [40])); is.deepEqual(named(), ['Grand Piano', 'Electric Bass'], 'and without any name'); await bring(line(0, [72], 'Night'), line(33, [40], 'Low')); is.deepEqual(named(), ['Night', 'Low']); await bring(line(0, [72], 'Night')); is.deepEqual(named(), ['song'])
// Notes beside their sound are muted and play alone: they keep their level.
core['bring.sound'] = () => ({ n: 0, seconds: 8, stereo: false, tempo: 120, parts: [{ clip: 'c', at: 0, seconds: 8 }] })
lines = Array(8).fill(line(0)); await add([{ file: 'import/1-song.wav', name: 'song.wav' }, { file: 'import/2-song.mid', name: 'song.mid' }]); await finish()
is.deepEqual(project.get().tracks.map((t: any) => [t.muted, t.vol === VOL0]), [[false, true], ...Array(8).fill([true, true])])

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
