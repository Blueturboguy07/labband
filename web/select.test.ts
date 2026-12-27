// Many chosen regions: the box, the ends that move together, Paste, and Transpose of notes.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'
import { lineAfter, touched } from './rules.ts'

// The box touches a region: that is enough. The takes under a lane do not count.
const tracks = [
  { high: 84, size: 84, regions: [{ id: 'a', from: 0, to: 4 }, { id: 'b', from: 4, to: 8 }] },
  { high: 84, size: 168, regions: [{ id: 'c', from: 2, to: 3 }] },
  { high: 84, size: 84, regions: [{ id: 'd', from: 7, to: 9 }] },
]
is.deepEqual(touched(tracks, [7.5, 3.9], [300, 10]), ['a', 'b', 'd'])
is.deepEqual(touched(tracks, [0, 9], [-20, 5]), ['a', 'b'], 'from the ruler')
is.deepEqual(touched(tracks, [0, 9], [175, 250]), [], 'only over the takes')
is.deepEqual(touched(tracks, [5, 5], [40, 40]), ['b'])
is.deepEqual(touched(tracks, [9, 20], [0, 400]), [])

// The play line after a recording with the loop on.
is.deepEqual([lineAfter(6, 9.2, [4, 8]), lineAfter(6, 9.2, null), lineAfter(6, 1, [4, 8]), lineAfter(9, 5, [4, 8])].map(x => +x.toFixed(3)), [7.2, 15.2, 7, 14])

const none = () => {}, hear = new Map<string, Set<(e: unknown) => void>>()
const events = { addEventListener: (n: string, f: () => void) => { if (!hear.has(n)) hear.set(n, new Set()); hear.get(n)!.add(f) }, removeEventListener: (n: string, f: () => void) => hear.get(n)?.delete(f) }
Object.assign(globalThis, events, { window: globalThis, innerWidth: 402, innerHeight: 874, location: { hash: '' }, DOMRect: class { left = 0; right = 402; width = 402 }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, document: { addEventListener: none, removeEventListener: none, hidden: false, querySelector: () => null, documentElement: { style: {}, classList: { toggle: none } } }, matchMedia: () => ({ matches: false, addEventListener: none }), localStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [store, { dragRegion, fits, toggle, picked, PPS }] = await Promise.all(['/store.ts', '/screens/Timeline.tsx'].map(f => vite.ssrLoadModule(f))), { project, ui, undo, pick } = store
const cut = (id: string, start: number, dur: number, more = {}) => ({ id, start, dur, wave: 'loud', clip: 'x', offset: 1, len: 60, ...more })
const track = (id: string, kind: string, regions: object[]) => ({ id, name: id, kind, color: 1, muted: false, solo: false, vol: .7, pan: .5, regions })
const open = () => { project.set({ tracks: [track('v', 'voice', [cut('a', 0, 8), cut('b', 8, 8), cut('c', 20, 4)]), track('d', 'drums', [{ id: 'p', start: 4, dur: 8, wave: 'beat', pattern: 0 }])], past: [], future: [], selectedRegion: null }); ui.set({ zoom: 1 }) }
const list = (i = 0) => project.get().tracks[i].regions.map((r: { id: string; start: number; dur: number }) => [r.id, r.start, r.dur])
/** A finger that goes `s` seconds to the side. */
const drag = (id: string, edge: string, s: number) => {
  const at = (x: number, type = 'pointermove') => ({ pointerId: 1, clientX: x, clientY: 100, timeStamp: x, type, stopPropagation: none }), say = (n: string, x: number) => [...hear.get(n) ?? []].forEach(f => f(at(x, n)))
  dragRegion(at(200), id, edge)
  say('pointermove', 200 + s * PPS); say('pointerup', 200 + s * PPS)
}

open(); pick(['a', 'b'])
drag('b', 'end', -4)
is.deepEqual(list(), [['c', 20, 4], ['a', 0, 4], ['b', 8, 4]], 'each chosen region gets shorter')
is.equal(project.get().past.length, 1, 'one step')
undo(); is.deepEqual(list(), [['a', 0, 8], ['b', 8, 8], ['c', 20, 4]])
drag('b', 'end', 2)
is.deepEqual(list().slice(1), [['a', 0, 8], ['b', 8, 10]], 'a region stops at the next chosen one')
open(); pick(['b', 'p'])
drag('p', 'loop', 8); is.deepEqual([list(1), project.get().past.length], [[['p', 4, 8]], 0], 'a loop handle does nothing with sound in the choice')
drag('b', 'move', 2); is.deepEqual([list().at(-1), list(1)], [['b', 10, 8], [['p', 6, 8]]])
// A hold adds and takes away. The last one closes the bar.
open(); pick(['a']); toggle('p'); is.deepEqual([picked(), ui.get().slot], [['a', 'p'], 'regionToolbar'])
toggle('a'); is.deepEqual(picked(), ['p']); toggle('p'); is.deepEqual([picked(), ui.get().slot], [[], null])
// Paste shows only on a track that can have the copies: sound on sound tracks, notes on tracks of notes.
const [voice, bass, keys] = ['voice', 'bass', 'instrument'].map(k => track(k, k, [])), copied = (...kinds: string[]) => ui.set({ clip: cut('x', 0, 1), clips: kinds.map(kind => ({ track: kind, kind, region: cut('x', 0, 1) })) }), can = () => [voice, bass, keys].map(fits)
ui.set({ clip: null, clips: null }); is.deepEqual(can(), [false, false, false])
copied('voice', 'voice'); is.deepEqual(can(), [true, true, false]); copied('instrument'); is.deepEqual(can(), [false, false, true]); copied('voice', 'instrument'); is.deepEqual(can(), [true, true, true])
await vite.close()
console.log('selection ok')
process.exit(0)
