// Merge: the chosen regions of a track become one, and the song sounds as before. The sound itself is measured in native/core/tests/merge.rs.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [store, sound, spec, midi, { merge, jobs }] = await Promise.all(['/store.ts', '/engine.ts', '/spec.ts', '/midi.ts', '/packs/edit/merge.ts'].map(f => vite.ssrLoadModule(f))), { project, ui, undo, redo } = store
type R = { id: string; start: number; dur: number; [k: string]: any }
let asked: { parts: any[]; from: number; to: number }[] = [], during = none
sound.engine.merge = async (parts: any[], from: number, to: number, tell: (x: number) => void) => { asked.push({ parts, from, to }); tell(1); during(); return { clip: `file-a-${asked.length}`, seconds: to - from, fadeIn: .3, fadeOut: 0 } }
const track = (id: string, kind: string, regions: R[]) => ({ id, name: id, kind, color: 1, muted: false, solo: false, vol: .7, pan: .5, regions })
const cut = (id: string, start: number, dur: number, more = {}): R => ({ id, start, dur, wave: 'loud', clip: 'take-a-1', offset: start, len: 60, ...more })
const open = (...tracks: any[]) => { asked = []; project.set({ tracks, past: [], future: [], tempo: 120, beats: 4, note: 4, selectedRegion: null }) }
const choose = (...ids: string[]) => { project.set({ selectedRegion: ids[0] }); ui.set({ also: ids.slice(1) }) }
const chosen = () => [project.get().selectedRegion, ...ui.get().also], list = (i: number): R[] => project.get().tracks[i].regions
const run = async (...ids: string[]) => { choose(...ids); await merge(ids, none) }

// A take in four parts: the two in the middle become one. Its neighbors go on in it without a short fade.
open(track('v', 'voice', [cut('a', 0, 2), cut('b', 2, 2, { gain: -6, fadeIn: .3 }), cut('c', 4, 1, { reversed: false }), cut('d', 5, 2)]))
await run('c', 'b')
is.deepEqual([asked.length, asked[0].from, asked[0].to, asked[0].parts.map(x => [x.at, x.gain, !!x.mine])], [1, 2, 5, [[0, 0, false], [2, -6, true], [4, 0, true], [5, 0, false]]])
is.deepEqual(list(0).map(r => [r.start, r.dur, r.clip, r.gain, r.fadeIn]), [[0, 2, 'take-a-1', undefined, undefined], [2, 3, 'file-a-1', undefined, .3], [5, 2, 'take-a-1', undefined, undefined]])
const [, one] = spec.specOf(project.get()).tracks[0].audio
is.deepEqual([one.from, one.rise, one.head.from, one.head.clip, one.tail.from, 'mine' in one.head], [0, .3, 2, 'take-a-1', 4, false])
is.deepEqual(chosen(), [list(0)[1].id], 'the new region is chosen')
is.equal(project.get().past.length, 1, 'one step')
undo(); is.deepEqual([list(0).map(r => r.id), chosen()], [['a', 'b', 'c', 'd'], ['c', 'b']], 'Undo brings all back, and they are chosen again')
redo(); is.deepEqual([list(0).length, chosen()], [3, [list(0)[1].id]])
// Again with the merged region: its ends are still the ends of the take.
await run(list(0)[1].id, 'a')
is.deepEqual([list(0).length, list(0)[0].edge.head, list(0)[0].edge.tail.clip, list(0)[0].edge.tail.from], [2, undefined, 'take-a-1', 4])

// A gap, and a region between two chosen ones: nothing gets lost. Two tracks at once: each one gets its own region. Drums stay.
open(track('v', 'voice', [cut('a', 1, 1), cut('x', 3, 1), cut('b', 8, 1)]), track('w', 'guitar', [cut('e', 0, 1), cut('f', 2, 1)]), track('d', 'drums', [{ id: 'p', start: 0, dur: 2, wave: 'beat', pattern: 0 }, { id: 'q', start: 2, dur: 2, wave: 'beat', pattern: 0 }]))
const drums = project.get().tracks[2]
await run('a', 'b', 'p', 'q', 'e', 'f')
is.deepEqual([0, 1].map(i => list(i).map(r => [r.start, r.dur, r.edge])), [[[1, 8, undefined]], [[0, 3, undefined]]])
is.equal(project.get().tracks[2], drums)
is.deepEqual([chosen(), project.get().past.length], [[list(0)[0].id, list(1)[0].id], 1])
// Without work there is no command: one region, patterns, one region on each of two tracks. A loop of sound has work.
undo()
is.deepEqual([['a'], ['p', 'q'], ['a', 'e'], []].map(ids => jobs(project.get(), ids).length), [0, 0, 0, 0])
open(track('v', 'voice', [cut('a', 0, 1, { loop: 2 }), cut('b', 6, 1, { loop: -1 })]), track('w', 'voice', [cut('e', 0, 9.5)]))
is.deepEqual(['a', 'b'].map(id => { const [j] = jobs(project.get(), [id]); return [j.from, j.to] }), [[0, 4], [6, 9.5]], 'a loop without an end stops with the song')
await run('b')
is.deepEqual([asked[0].parts.filter(x => x.mine).map(x => [x.at, x.dur]), list(0)[1].loop, store.songEnd(project.get())], [[[6, 1], [7, 1], [8, 1], [9, .5]], undefined, 9.5])
// The song changed during the work: it stays as it is.
open(track('v', 'voice', [cut('a', 0, 1), cut('b', 1, 1)]))
during = () => store.editTrack('v', { vol: .1 })
await run('a', 'b')
during = none
is.deepEqual(list(0).map(r => r.id), ['a', 'b'])

// Notes: the same hits before and after, also from a cut region with hidden notes, a loop and a note that is longer than its region.
const n = (t: number, d = .5) => ({ t, d, m: 60 + t, v: .8 }), hits = () => midi.hitsOf(project.get().tracks[0]).map((h: any) => [h.at.toFixed(6), h.dur.toFixed(6), h.m, h.v])
open(track('k', 'instrument', [{ id: 'a', start: 1, dur: 1, wave: 'silent', notes: [n(-1), n(0), n(1.5, 4), n(3)] }, { id: 'b', start: 4, dur: .75, wave: 'silent', loop: 1, notes: [n(1), n(0)] }]))
const before = hits()
await run('a', 'b')
is.deepEqual([asked.length, list(0).length, list(0)[0].start, list(0)[0].dur, list(0)[0].notes.length], [0, 1, 1, 5, 7])
is.deepEqual(hits(), before)
undo(); is.deepEqual([hits(), chosen()], [before, ['a', 'b']])
await vite.close()
console.log('merge ok')
