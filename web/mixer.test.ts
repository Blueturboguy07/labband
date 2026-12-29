// The mixer and the mastering as measured in BandLab 11.39: the level of the master, the order of the tracks, and the gain before the mastering.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'
import { limiterBars, meterOf, placeOf } from './rules.ts'
import { GAIN0, autoGain, masterChain } from './packs/edit/master-sound.ts'

// The green part is as long as the sound is high, and 0 dB is its full length. The red part is on only over 0 dB: 300 ms longer than the sound, and 200 ms to go out.
is.deepEqual([0, .1, .5, .989, 1].map(v => meterOf(v, 1e9).green), [0, .1, .5, .989, 1])
is.deepEqual([0, 300, 400, 500, 1e9].map(ms => meterOf(1, ms).red), [1, 1, .5, 0, 0])

// Clean Limiter, filmed in BandLab with a tone of -12 dB (left) and -14 dB (right), so -15 and -17 dB of loudness: the bars before it stand at .75 and .717, and behind it (8 dB louder) at .95 and .917.
const over = [-1e9, -1e9], bars = (l: number, r: number, now: number) => limiterBars([l, r, l + 8, r + 8], over, now)
is.deepEqual(bars(-15, -17, 0).map(b => +b.high.toFixed(3)), [.75, .717, .95, .917])
is.deepEqual([null, [-100, -100, -100, -100]].map(db => limiterBars(db, over, 0).map(b => b.high)), [[0, 0, 0, 0], [0, 0, 0, 0]], 'no sound')
// -8 dB on the left goes over the top, -10 dB on the right does not. The red stays for 1.5 s, and again 1.5 s when it is still too loud then.
is.deepEqual([[-11, 0], [-11, 1499], [-11, 1500], [-90, 2999], [-90, 3000]].map(([l, now]) => bars(l, -13, now).map(b => +b.red).join('')), ['0010', '0010', '0010', '0010', '0000'])

// A held card: the other cards go out of its way when its middle passes their border. Rows can have different heights.
const rows = [84, 84, 32, 84]
is.deepEqual([0, 41, 43, 125, 127, 159].map(dy => placeOf(rows, 0, dy)), [0, 0, 1, 1, 2, 3])
is.deepEqual([0, -41, -43, -73, -75, -500].map(dy => placeOf(rows, 3, dy)), [3, 3, 2, 2, 1, 0])

// Without a gain nothing changes, so old songs keep their sound. -4.5 dB is the start value of BandLab.
const mix = { eq: null, level: .5 }, gains = (gain?: number) => masterChain('Universal', { ...mix, gain }).filter(f => f.name === 'Gain').map(f => f.vals.Gain)
is.equal(GAIN0, -4.5)
is.deepEqual([undefined, 20, -20].map(gains), [[], [24.5], [-15.5]])
is.deepEqual(masterChain(undefined, { ...mix, gain: 20 }), [], 'no gain without mastering')
// Auto: measured with tones of -20, -8, -12.3 and -40 dB, and with silence.
is.deepEqual([-20, -8, -12.3, -40, -120].map(autoGain), [15.5, 3.5, 7.8, 20, -4.5])

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [store, spec] = await Promise.all(['/store.ts', '/spec.ts'].map(f => vite.ssrLoadModule(f)))
const track = (id: string) => ({ id, name: id, kind: 'voice', color: 1, muted: false, solo: false, vol: .7, pan: .5, regions: [], chain: [] })
store.project.set({ tracks: ['a', 'b', 'c', 'd'].map(track), past: [], future: [], mastering: 'Universal', masterMix: { ...mix, gain: 0 } })
const order = () => store.project.get().tracks.map((t: { id: string }) => t.id).join('')
// A card goes over many places in one step. The others keep their order, and one Undo brings all back.
store.moveTrack('a', 2); is.equal(order(), 'bcad')
store.undo(); is.equal(order(), 'abcd')
store.moveTrack('d', -3); is.equal(order(), 'dabc')
store.moveTrack('d', -1); store.moveTrack('c', 1); store.moveTrack('x', 1); is.equal(order(), 'dabc')
// The page of a track opens: a chosen region of another track is not chosen any more. The tools of the page deleted it too.
const region = (id: string) => ({ id, start: 0, dur: 1, clip: 'x', from: 0 })
const view = (selectedRegion: string, also: string[]) => { store.project.set({ tracks: ['a', 'b'].map(t => ({ ...track(t), regions: [region(`${t}1`), region(`${t}2`)] })), selectedRegion }); store.ui.set({ also }); store.chooseOnly('a'); return [store.project.get().selectedRegion, ...store.ui.get().also] }
is.deepEqual([view('a1', ['b1', 'a2']), view('b1', ['a1']), view('a2', [])], [['a1', 'a2'], [null], ['a2']])
// The core gets the gain in front of the limiter.
const [gain, limiter] = spec.specOf(store.project.get()).masterFx.slice(-2)
is.deepEqual([gain.name, gain.v.includes(4.5), limiter.name], ['Gain', true, 'Clean Limiter 1'])
await vite.close()
console.log('mixer ok')
