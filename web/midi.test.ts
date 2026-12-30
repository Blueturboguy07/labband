// A MIDI keyboard: the reader of its bytes, the notes and wheels that play and that a recording keeps, and no note that hangs.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}
Object.assign(globalThis, { window: globalThis, addEventListener: none, removeEventListener: none, innerWidth: 402, innerHeight: 874, document: { addEventListener: none, removeEventListener: none, hidden: false, querySelectorAll: () => [] }, requestAnimationFrame: () => 0, cancelAnimationFrame: none })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [store, sound, { reader, play, rest }, { newKeys, newSampler, kitPads, setData }, { specOf }, { midiFile, wheelsOf }] = await Promise.all(['/store.ts', '/engine.ts', '/midi-in.ts', '/packs/beats/song.ts', '/spec.ts', '/midi.ts'].map(f => vite.ssrLoadModule(f)))
const { project, ui, lastTake, part, trim } = store

// ---- the reader ----
const read = (...parts: number[][]) => { const got: number[][] = [], r = reader((...m: number[]) => got.push(m)); parts.forEach(p => r(p)); return got }
is.deepEqual(read([0x90, 60, 100, 0x80, 60, 0]), [[9, 0, 60, 100], [8, 0, 60, 0]])
is.deepEqual(read([0x91, 60, 100, 64, 90, 60, 0, 64, 0]), [[9, 1, 60, 100], [9, 1, 64, 90], [9, 1, 60, 0], [9, 1, 64, 0]], 'running status, and note on with velocity 0')
is.deepEqual(read([0x90, 0xf8, 60, 0xfe, 100, 0xf8, 62, 0xf8, 99]), [[9, 0, 60, 100], [9, 0, 62, 99]], 'clock bytes in the middle of a message')
is.deepEqual(read([0x90, 60], [100, 0xb0], [64], [127, 0xe0, 0], [96]), [[9, 0, 60, 100], [11, 0, 64, 127], [14, 0, 0, 96]], 'a message in two parts')
is.deepEqual(read([0x90, 60, 100, 0xf0, 0x7e, 1, 2, 3, 0xf7, 50, 51, 0x90, 61, 90]), [[9, 0, 60, 100], [9, 0, 61, 90]], 'a message for one maker, and nothing without a status')
is.deepEqual(read([5, 6, 0xc0, 12, 0xd0, 80, 90, 0x80, 60, 64]), [[8, 0, 60, 64]], 'programs and pressure have one value')
is.deepEqual(read([0x90, 60, 0x91, 61, 100]), [[9, 1, 61, 100]], 'a new status in the middle: the old message is lost, the next one is right')

// ---- the instrument ----
const touches: [string, number, number][] = [], place = { now: 0 }
sound.useSound({ sync: none, touch: (t: string, n: number, v: number) => touches.push([t, n, +v.toFixed(3)]), heardAt: () => place.now, record: none, play: none, seek: none, stop: async () => ({ seconds: 4 }), ready: async () => true })
const heard = () => touches.splice(0).map(([, n, v]) => [n, v])
/** The keys that are down in the sound. */
const down = new Set<number>(), follow = () => { for (const [n, v] of heard()) if (n >= 0) v ? down.add(n) : down.delete(n) }
newKeys('Saw')
const keys = project.get().selectedTrack
play('usb', [0x90, 60, 127, 60, 0])
is.deepEqual(heard(), [[60, 1], [60, 0]], 'the velocity goes to the sound')

// The pedal holds the notes. A key that is still down stays after the pedal goes up.
play('usb', [0xb0, 64, 127, 0x90, 60, 100, 64, 100, 60, 0])
follow(); is.deepEqual([...down], [60, 64])
play('usb', [0xb0, 64, 0])
follow(); is.deepEqual([...down], [64], 'the pedal goes up: only the key that is down sounds')
// The cable goes out while a key and the pedal are down and the wheel is up.
play('usb', [0xb0, 64, 127, 0x90, 67, 100, 67, 0, 0xe0, 127, 127])
rest('usb')
const last = heard()
last.forEach(([n, v]: number[]) => { if (n >= 0) v ? down.add(n) : down.delete(n) })
is.deepEqual([...down], [], 'a keyboard that is gone leaves no note')
is.deepEqual(last.slice(-2), [[-1, 2], [-2, 2]], 'and its wheels are at rest')
// Two keyboards hold one note: it ends with the last one.
play('usb', [0x90, 60, 100]); play('ble', [0x90, 60, 80]); play('usb', [0x80, 60, 0])
is.deepEqual(heard().filter(([, v]: number[]) => !v), []); play('ble', [0x80, 60, 0]); is.deepEqual(heard(), [[60, 0]])
// Many turns of a wheel in one part give one touch.
play('usb', [0xe0, 0, 80, 0xe0, 0, 90, 0xe0, 0, 64 + 32])
is.deepEqual(heard(), [[-1, 2.5]])
play('usb', [0xe0, 0, 64]); heard()

// The key goes up after the person chose another track: its note ends where it began, and the wheel goes along.
play('usb', [0x90, 60, 100, 0xb0, 1, 127]); touches.length = 0
newSampler()
const pads = project.get().selectedTrack
setData(pads, { pads: [...kitPads().slice(0, 15), null] })
play('usb', [0x80, 60, 0, 0x90, 36, 100, 35, 100, 51, 100])
is.deepEqual(touches.splice(0), [[keys, 60, 0], [keys, -2, 2], [pads, -2, 3], [pads, 36, .787]], 'pads from 36 on; an empty pad and other keys are silent')
rest('usb'); touches.length = 0
// On the first pages nothing plays.
ui.set({ screen: 'create' }); play('usb', [0x90, 60, 100, 60, 0]); is.deepEqual(heard(), []); ui.set({ screen: 'studio' })

// ---- the recording ----
project.set({ selectedTrack: keys, tempo: 120, countInBars: 0 }); place.now = 0
play('usb', [0xb0, 1, 64])
await store.record()
const at = (s: number, ...b: number[]) => { place.now = s; play('usb', b) }
at(.5, 0x90, 60, 100); at(.75, 0xb0, 64, 127); at(1, 0x80, 60, 0); at(1.2, 0xe0, 0, 96); at(1.4, 0xe0, 0, 64); at(2, 0xb0, 64, 0); at(2.5, 0xb0, 1, 0); at(3, 0x90, 64, 127); at(3.5, 0x90, 64, 0)
await store.stop()
const r = project.get().tracks.find((t: any) => t.id === keys).regions[0], round = (l: any[]) => l.map(w => [+w.t.toFixed(3), w.k, +w.v.toFixed(3)])
is.deepEqual(r.notes.map((n: any) => [n.t, n.d, n.m, +n.v.toFixed(3)]), [[1, 3, 60, .787], [6, 1, 64, 1]], 'beats at 120: the note lasts as long as the pedal')
is.deepEqual(round(r.wheels), [[1, 1, .504], [2.4, 0, .5], [2.8, 0, 0], [5, 1, 0]], 'the wheel that stood somewhere before the take, and all turns')

// The core gets the wheels as notes below all keys, in seconds, and the export writes them.
const hits = () => (specOf(project.get()).tracks as any[]).find(t => t.id === keys).hits.filter((h: number[]) => h[2] < 0).map((h: number[]) => [+h[0].toFixed(3), h[2], +h[3].toFixed(3)])
is.deepEqual(hits(), [[.5, -2, 2.504], [1.2, -1, 2.5], [1.4, -1, 2], [2.5, -2, 2]])
const file = [...midiFile(project.get().tracks.find((t: any) => t.id === keys))].join(' ')
is.ok(file.includes('176 1 64') && file.includes('224 0 96') && file.includes('224 0 64'), 'the MIDI file has both wheels')

// A cut: the right part begins with the wheel where it stands, and each copy of a loop too. Behind a region it is at rest.
const right = part(r, r.start + 1.3, r.start + r.dur), song = (x: any) => wheelsOf([x]).map((w: any) => [+w.at.toFixed(3), w.k, +w.v.toFixed(3)])
is.deepEqual(song(right), [[1.3, 0, .5], [1.3, 1, .504], [1.4, 0, 0], [2.5, 1, 0]])
is.deepEqual(song(part(r, r.start, r.start + 1.3)), [[.5, 1, .504], [1.2, 0, .5], [1.3, 0, 0], [1.3, 1, 0]])
is.deepEqual(song(trim(trim(r, 'start', 1.3, .1), 'start', -1.3, .1)), song(r), 'a trim and back is the same')
is.deepEqual(song({ ...part(r, r.start, r.start + 1.3), start: 0, loop: 2 }).slice(0, 8).map((x: number[]) => x[0]), [.5, 1.2, 1.3, 1.3, 1.8, 2.5, 2.6, 2.6])

// Overdub: new turns take the place of the old ones, the other wheel stays.
project.set({ settings: { ...project.get().settings, overdub: true } }); place.now = 0
await store.record()
at(1.3, 0xe0, 0, 0); at(1.5, 0xe0, 0, 64)
await store.stop()
const both = project.get().tracks.find((t: any) => t.id === keys).regions
is.equal(both.length, 1); is.deepEqual(round(both[0].wheels), [[1, 1, .504], [2.4, 0, .5], [2.6, 0, -1], [3, 0, 0], [5, 1, 0]])

// In a cycle, a key of the second round that comes before the start of the recording keeps its place.
project.set({ tracks: project.get().tracks.map((t: any) => ({ ...t, regions: [] })), cycle: true, cycleFrom: 0, cycleTo: 2 }); sound.levels.round = 0; store.seek(2); place.now = 2
await store.record()
at(3, 0x90, 60, 100, 60, 0); at(3.9, 0x90, 62, 100); sound.levels.round = 1; at(.5, 0x90, 62, 0); at(1, 0x90, 64, 100); at(1.5, 0x90, 64, 0)
await store.stop()
is.deepEqual(project.get().tracks.find((t: any) => t.id === keys).regions[0].notes.map((n: any) => [n.m, +n.t.toFixed(2), +n.d.toFixed(2)]).sort((a: number[], b: number[]) => a[1] - b[1]), [[64, 2, 1], [60, 6, .05], [62, 7.8, .2]])
console.log('midi ok')
await vite.close()
process.exit(0)
