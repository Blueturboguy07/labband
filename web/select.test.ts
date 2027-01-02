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
const [store, { dragRegion, fits, toggle, picked, timeline, PPS }] = await Promise.all(['/store.ts', '/screens/Timeline.tsx'].map(f => vite.ssrLoadModule(f))), { project, ui, undo, pick } = store
const cut = (id: string, start: number, dur: number, more = {}) => ({ id, start, dur, wave: 'loud', clip: 'x', offset: 1, len: 60, ...more })
const track = (id: string, kind: string, regions: object[]) => ({ id, name: id, kind, color: 1, muted: false, solo: false, vol: .7, pan: .5, regions })
const open = () => { project.set({ tracks: [track('v', 'voice', [cut('a', 0, 8), cut('b', 8, 8), cut('c', 20, 4)]), track('d', 'drums', [{ id: 'p', start: 4, dur: 8, wave: 'beat', pattern: 0 }])], past: [], future: [], selectedRegion: null }); ui.set({ zoom: 1 }) }
const list = (i = 0) => project.get().tracks[i].regions.map((r: { id: string; start: number; dur: number }) => [r.id, r.start, r.dur])
/** A finger that goes `s` seconds to the side. */
const drag = (id: string, edge: string, s: number) => {
  const at = (x: number, type = 'pointermove') => ({ pointerId: 1, clientX: x, clientY: 100, timeStamp: x, type, target: { closest: () => null }, stopPropagation: none }), say = (n: string, x: number) => [...hear.get(n) ?? []].forEach(f => f(at(x, n)))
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
// Two fingers on a chosen region zoom. Before, each finger moved the region, and nothing zoomed.
open(); pick(['b'])
{
  const at = (pointerId: number, x: number, type = '') => ({ pointerId, clientX: x, clientY: 100, timeStamp: x, type, target: { closest: () => null }, stopPropagation: () => { up = false } }), say = (n: string, id: number, x: number) => [...hear.get(n) ?? []].forEach(f => f(at(id, x, n)))
  /** The region gets the finger first, then the timeline, as on the page. */
  let up = true; const down = (id: number, x: number) => { up = true; dragRegion(at(id, x), 'b', 'move'); if (up) timeline.onPointerDown(at(id, x)) }, raf = globalThis.requestAnimationFrame
  down(1, 100); say('pointermove', 1, 100 + 2 * PPS); is.equal(list().at(-1)[1], 10, 'one finger moves it')
  down(2, 380); is.deepEqual([list(), project.get().past.length], [[['a', 0, 8], ['b', 8, 8], ['c', 20, 4]], 0], 'the second finger puts it back')
  globalThis.requestAnimationFrame = (f: any) => { f(0); return 1 }
  say('pointermove', 1, 80); say('pointermove', 2, 390); say('pointerup', 2, 390); say('pointerup', 1, 80); globalThis.requestAnimationFrame = raf
  is.equal(+ui.get().zoom.toFixed(3), +(310 / 210).toFixed(3)); is.deepEqual([list(), picked()], [[['a', 0, 8], ['b', 8, 8], ['c', 20, 4]], ['b']])
  drag('b', 'move', 2 * 310 / 210); is.equal(list().at(-1)[1], 10, 'and the next finger moves it again'); ui.set({ zoom: 1 })
}
// A hold adds and takes away. The last one closes the bar.
open(); pick(['a']); toggle('p'); is.deepEqual([picked(), ui.get().slot], [['a', 'p'], 'regionToolbar'])
toggle('a'); is.deepEqual(picked(), ['p']); toggle('p'); is.deepEqual([picked(), ui.get().slot], [[], null])
// Paste shows only on a track that can have the copies: sound on sound tracks, notes on tracks of notes.
const [voice, bass, keys] = ['voice', 'bass', 'instrument'].map(k => track(k, k, [])), copied = (...kinds: string[]) => ui.set({ clip: cut('x', 0, 1), clips: kinds.map(kind => ({ track: kind, kind, region: cut('x', 0, 1) })) }), can = () => [voice, bass, keys].map(fits)
ui.set({ clip: null, clips: null }); is.deepEqual(can(), [false, false, false])
copied('voice', 'voice'); is.deepEqual(can(), [true, true, false]); copied('instrument'); is.deepEqual(can(), [false, false, true]); copied('voice', 'instrument'); is.deepEqual(can(), [true, true, true])
// Slice (report f4c36bdf): one place for all chosen regions. As measured in BandLab 11.39.2.
const { sliceRegions, cuts, redo } = store, all = () => [0, 1, 2].flatMap(i => project.get().tracks[i]?.regions ?? []), brief = () => all().map((r: any) => [r.clip ?? (r.notes ? 'notes' : 'pattern'), +r.start.toFixed(3), +r.dur.toFixed(3), +(r.offset ?? 0).toFixed(3)]), sel = () => picked().map((id: string) => { const r = all().find((r: any) => r.id === id); return [r.clip ?? (r.notes ? 'notes' : 'pattern'), +r.start.toFixed(3)] })
const three = () => { project.set({ tracks: [track('v', 'voice', [cut('a', 0, 8, { fadeOut: 1 }), cut('far', 20, 4, { clip: 'far' })]), track('w', 'voice', [cut('b', 2, 8, { clip: 'y', offset: 0 }), cut('no', 12, 4, { clip: 'not chosen' })]), track('m', 'instrument', [{ id: 'n', start: 0, dur: 8, notes: [{ t: 0, len: 1, m: 60, v: 1 }, { t: 12, len: 1, m: 62, v: 1 }] }, { id: 'p', start: 0, dur: 8, wave: 'beat', pattern: 0 }])], past: [], future: [], tempo: 120, beats: 4, note: 4, selectedRegion: null }) }
three(); pick(['b', 'a', 'far', 'n', 'p']); sliceRegions(picked(), 5)
is.deepEqual(brief(), [['x', 0, 5, 1], ['x', 5, 3, 6], ['far', 20, 4, 1], ['y', 2, 3, 0], ['y', 5, 5, 3], ['not chosen', 12, 4, 1], ['notes', 0, 5, 0], ['notes', 5, 3, 5], ['pattern', 0, 8, 0]], 'the pattern and the regions that the playhead does not touch stay whole')
is.deepEqual(sel(), [['y', 5], ['x', 5], ['far', 20], ['notes', 5], ['pattern', 0]], 'the right parts and the whole regions are chosen')
is.deepEqual(all()[1].fadeOut, 1); is.equal(project.get().past.length, 1, 'one step')
undo(); is.deepEqual([all().length, picked()], [6, ['b', 'a', 'far', 'n', 'p']], 'one Undo brings all back')
redo(); is.deepEqual([all().length, sel().length], [9, 5])
// Where the button shows: in one of the regions is enough, a drum pattern alone never.
three(); const can2 = (id: string, at: number) => cuts(project.get(), all().find((r: any) => r.id === id), at)
is.deepEqual([can2('a', 5), can2('b', 1), can2('a', .004), can2('p', 4)], [true, false, false, false])
// A loop of 4.5 s that sounds two times: a cut in the first round gives three parts, one in the last round two.
const loop = (at: number) => { project.set({ tracks: [track('v', 'voice', [cut('l', 0, 4.5, { loop: 4.5 })])], past: [], future: [] }); pick(['l']); sliceRegions(['l'], at); return [all().map((r: any) => [+r.start.toFixed(3), +r.dur.toFixed(3), +(r.offset).toFixed(3), +(r.loop ?? 0).toFixed(3)]), sel().map((x: any) => x[1])] }
is.deepEqual(loop(2), [[[0, 2, 1, 0], [2, 2.5, 3, 0], [4.5, 4.5, 1, 0]], [2, 4.5]])
is.deepEqual(loop(6.5), [[[0, 4.5, 1, 3.25], [6.5, 2.5, 3, 0]], [6.5]])
is.deepEqual(loop(4.497), [[[0, 4.5, 1, 0], [4.5, 4.5, 1, 0]], [4.5]], 'no gap next to the seam')
// Report 0f462014: a plosive (5 to 40 ms) out of a long take. Two cuts 5 ms apart, and the gain of the middle part. The sound stays complete.
const ms = (x: number) => Math.round(x * 1e4) / 10, { pieces } = await vite.ssrLoadModule('/spec.ts'), rows = () => all().map((r: any) => [ms(r.start), ms(r.dur), ms(r.offset), r.gain ?? 0])
const take = (...more: unknown[]) => { project.set({ tempo: 120, tracks: [track('v', 'voice', [cut('a', 0, 8), ...more])], past: [], future: [] }); pick(['a']) }
take(); sliceRegions(picked(), 2); sliceRegions(picked(), 2.0052); const [, pop] = all(); store.editRegion(pop.id, { gain: -18 })
is.deepEqual(rows(), [[0, 2000, 1000, 0], [2000, 5.2, 3000, -18], [2005.2, 5994.8, 3005.2, 0]])
is.deepEqual(all().flatMap((r: any) => pieces(project.get(), r)).map((x: any) => [ms(x.at), ms(x.dur), ms(x.from), x.gain]), [[0, 2000, 1000, 0], [2000, 5.2, 3000, -18], [2005.2, 5994.8, 3005.2, 0]], 'the core plays the short piece')
is.equal(ms(store.trim(pop, 'end', -1, store.shortest(pop)).dur), 5, 'an end of it stops at 5 ms')
// A short piece that moves over the next one takes only what it covers. The small rest of a long region still goes away.
const over = (own: unknown, from: number, to: number) => store.carve([own], from, to).map((r: any) => [ms(r.start), ms(r.dur)])
is.deepEqual([over(cut('q', 2, .03), 1.99, 2.01), over(cut('q', 2, 4), 1.9, 5.97)], [[[2010, 20]], []])
// A very short loop "until next" does not get more copies than a region of 50 ms in the longest song.
project.set({ tracks: [track('v', 'voice', [cut('l', 0, .005, { loop: -1 })])] }); is.equal(store.loopSeconds(project.get(), all()[0]), 90)
project.set({ tracks: [track('v', 'voice', [cut('l', 0, .05, { loop: -1 })])] }); is.equal(store.loopSeconds(project.get(), all()[0]), 900)
await vite.close()
console.log('selection ok')
process.exit(0)
