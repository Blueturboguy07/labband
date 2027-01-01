// The pads of the sampler as measured in BandLab 11.39: the text and the steps of the dials, the zoom of the waveform, and which pads have the new sound of the dials.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'
import { dialText, marked, marks, notch, pinched, widest, zoomed } from './packs/beats/dials.ts'

// Volume, Pan, Pitch, Attack, Release, Tone at both ends.
is.deepEqual([0, 1, 2, 3, 4, 5].map(k => [dialText(k, 0), dialText(k, 1)]), [['-∞ dB', '+6.0 dB'], ['100% L', '100% R'], ['-12.00 st', '12.00 st'], ['0ms', '1s'], ['0ms', '5.00s'], ['100.00Hz LP', '8.00kHz HP']])
is.deepEqual([.5, .25, .75, .05].map(v => dialText(5, v)), ['Normal', '6.08kHz LP', '2.02kHz HP', '339.00Hz LP'])
is.equal(dialText(2, .5), '0.00 st')
is.deepEqual([.51, .53, .97, 1].map(v => dialText(2, notch(v, false))), ['0.00 st', '1.00 st', '11.00 st', '12.00 st'])
is.equal(dialText(2, notch(.5 + 100 / 447, true)), '5.37 st')

// Two fingers at the middle of the box, 4 times further apart: the middle stays, and the sound never ends inside the box.
is.deepEqual(pinched({ z: 1, x: 0, d: .2, mid: .5 }, .8, .5), { z: 4, x: 1.5 })
is.deepEqual([zoomed(20, 99), zoomed(.3, 4), zoomed(2, -1)], [{ z: 8, x: 7 }, { z: 1, x: 0 }, { z: 2, x: 0 }])

// A long sound goes on until 20 ms fill the box, a short one at least to 8 times.
is.deepEqual([widest(14), widest(.1), widest(0)].map(Math.round), [700, 8, 8])
is.deepEqual(pinched({ z: 350, x: 100, d: .2, mid: .5 }, .8, .5, 700), { z: 700, x: 200.5 })
is.deepEqual(marked({ start: .5, end: .6 }, 1, 0, .001), { start: .5, end: .501 })

// Reverse turns the markers around with the picture: the same part sounds. The start marker stays at the left.
const half = { start: 0, end: .5, reversed: true }
is.deepEqual([marks({ ...half, reversed: false }), marks(half)], [[0, .5], [.5, 1]])
is.deepEqual([marked(half, 0, .75), marked(half, 1, .75), marked(half, 0, 2)], [{ start: 0, end: .25 }, { start: .25, end: .5 }, { start: 0, end: 1 - .98 }])
is.deepEqual([marked({ start: .2, end: .6 }, 0, -1), marked({ start: .2, end: .6 }, 1, 0)], [{ start: 0, end: .6 }, { start: .2, end: .2 + .02 }])

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, innerWidth: 411, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
try {
  const [store, spec, song, { padAt }] = await Promise.all(['/store.ts', '/spec.ts', '/packs/beats/song.ts', '/native.ts'].map(f => vite.ssrLoadModule(f)))
  const pad = song.newPad('My sound', { clip: 'a' }), old = { name: 'Old', clip: 'a', start: 0, end: 1, trig: 'One–Shot', group: 'None', color: 0, knobs: [.7, .2, .5, 0, .22, 1] }
  is.equal(pad.trig, 'Gate', 'a new pad stops when the finger goes up')
  is.ok(song.kitPads().every((p: { trig: string }) => p.trig === 'One–Shot'), 'a ready kit plays its sounds to the end')
  song.newSampler()
  const t = store.project.get().tracks.at(-1), sent = () => spec.specOf(store.project.get()).tracks.at(-1).sound.pads
  song.setData(t.id, { pads: [pad, old, ...Array(14).fill(null)] })
  // The line of the pad that sounds: reports that shake by 20 ms move it by 2 ms, a new start or the next round moves it at once, and silence takes it away.
  const first = padAt(null, [38, .1, .25, 1], 1000)
  is.deepEqual(first, { note: 38, x: .1, pace: .25, at: 1000, start: 1 })
  is.ok(Math.abs(padAt(first, [38, .125 + .005, .25, 1], 1100).x - .1255) < 1e-9)
  is.deepEqual([padAt(first, [38, .09, .25, 2], 1100).x, padAt(first, [38, .13, .5, 1], 1100).x, padAt(first, [39, .13, .25, 1], 1100).x, padAt(first, undefined, 1100)], [.09, .13, .13, null])
  is.deepEqual(sent().slice(0, 2).map((p: { law?: number }) => p.law), [63, undefined], 'a pad of an old song keeps its sound')
} finally { await vite.close() }
console.log('pads: ok')
process.exit()
