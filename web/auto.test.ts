// Report 80f32875: the effects of a track have automation, like in BandLab. The points go with their effect, are in the saved song, and the core gets them.
// The sound itself is tested in native/core/tests/lines.rs.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [store, spec, auto, state, keep, data] = await Promise.all(['/store.ts', '/spec.ts', '/auto.ts', '/packs/voice/state.ts', '/keep.ts', '/packs/voice/data.ts'].map(f => vite.ssrLoadModule(f)))
const { project, undo, redo, editTrack } = store, link = (uid: number, name: string, vals = {}, more = {}) => ({ uid, name, on: true, vals, ...more })
const track = (id: string, chain: unknown[]) => ({ id, name: id, kind: 'voice', color: 1, muted: false, solo: false, vol: .7, pan: .5, fx: 'Custom', regions: [], chain })
const open = (...chain: unknown[]) => project.set({ tracks: [track('a', chain), track('b', [])], selectedTrack: 'a', past: [], future: [], tempo: 120, beats: 4, note: 4 })
const t = () => project.get().tracks[0], core = () => spec.specOf(project.get()).tracks[0], keys = (name: string) => auto.settingsOf(name).map((s: { key: string }) => s.key)
const put = (lane: string, points: number[][]) => editTrack('a', auto.withPoints(t(), lane, points))

// The lists that were measured in BandLab.
is.deepEqual(keys('DIGI Comp'), ['Attack', 'Release', 'Threshold', 'Ratio', 'Knee'])
is.deepEqual(keys('Clean Limiter'), ['Input', 'Threshold'])
is.deepEqual(keys('Filter Echo +'), ['Mix', 'Feedback', 'Cutoff'], 'a time in beats has no lane')
is.deepEqual(keys('Room'), ['amount'])
is.deepEqual([keys('Visual EQ').length, keys('Visual EQ')[4], keys('Multi-Band Comp').length], [9, '2: Gain', 22])
// Each setting goes to its own number of the core, and the value of a place of the slider is the value that the knob gives there.
for (const name in data.FX) for (const s of auto.settingsOf(name)) for (const x of [0, .3, 1]) {
  const vals = { [s.key]: auto.valueOn(s, x) }, v = spec.numbers(link(1, name, vals), 120), plain = spec.numbers(link(1, name, { [s.key]: auto.valueOn(s, .77) }), 120)
  open(link(1, name)); put(`1/${s.key}`, [[0, x]])
  const { i, min, max, log } = core().fx[0].auto[0], is_ = log ? min * (max / min) ** x : min + x * (max - min)
  is.ok(Math.abs(v[i] - is_) <= .5 * 10 ** -s.p.dec + 1e-6 && plain.every((n: number, k: number) => k === i || n === v[k]), `${name} ${s.key} ${x}: ${v[i]} ${is_}`)
  is.ok(plain[i] !== v[i], `${name} ${s.key}`)
}

// A song without points of effects gives the core the same as before.
open(link(1, 'DIGI Comp'), link(2, 'Filter Echo +'))
is.ok(!/auto|blends/.test(JSON.stringify(core())))
is.equal(auto.knobOf(t(), '2/Cutoff').toFixed(2), '0.93'); is.equal(auto.laneText(t(), '2/Cutoff', .67345), '4367 Hz'); is.equal(auto.laneText(t(), '1/Ratio', 1), '20.0 : 1'); is.equal(auto.laneText(t(), 'blend', .5), '50 %')
put('volume', [[1, .5]])
is.deepEqual([core().volume, t().auto], [[[1, .5]], { volume: [[1, .5]] }])
put('2/Cutoff', [[3, .2], [1, .9]]); put('blend', [[2, .4]])
is.deepEqual(core().fx.map((f: { auto?: unknown }) => f.auto), [undefined, [{ i: 3, min: 300, max: 16000, log: true, points: [[1, .9], [3, .2]] }]])
is.deepEqual([core().blends, core().volume], [[[2, .4]], [[1, .5]]])
is.ok(auto.moves(t()) && !auto.moves(project.get().tracks[1]))
is.deepEqual([0, 1, 2, 3, 9].map(s => +auto.lineAt(auto.pointsOf(t(), '2/Cutoff'), s).toFixed(2)), [.9, .9, .55, .2, .2])
// The fader of the mixer goes with the points of Volume, not with its own value. After Undo of the points it is back at its place.
open(); editTrack('a', { vol: .3 }); is.equal(auto.faderAt(t(), 2), .3); put('volume', [[1, .5], [3, .9]])
is.deepEqual([0, 2, 9].map(s => +auto.faderAt(t(), s).toFixed(2)), [.5, .7, .9]); undo(); is.equal(auto.faderAt(t(), 2), .3)
open(link(1, 'DIGI Comp'), link(2, 'Filter Echo +')); put('volume', [[1, .5]]); put('2/Cutoff', [[3, .2], [1, .9]]); put('blend', [[2, .4]])
// Undo and Redo.
undo(); undo(); is.equal(core().fx[1].auto, undefined); is.deepEqual(core().volume, [[1, .5]]); redo(); is.equal(core().fx[1].auto.length, 1); redo()
// Moved in the chain, off, copied: the points stay with their effect. Out of the chain: they are gone, and never on another effect. Undo brings them back.
const chain = () => t().chain, set = (c: unknown[]) => state.vx.set({ chain: c })
set([...chain()].reverse()); is.deepEqual(core().fx.map((f: { name: string; auto?: unknown[] }) => [f.name, f.auto?.length ?? 0]), [['Filter Echo +', 1], ['DIGI Comp', 0]])
set(chain().map((l: object, i: number) => i ? l : { ...l, on: false })); is.deepEqual([core().fx[0].on, core().fx[0].auto.length], [false, 1])
store.duplicateTrack('a'); is.equal(spec.specOf(project.get()).tracks[1].fx[0].auto.length, 1); undo(); project.set({ selectedTrack: 'a' })
set(chain().slice(1)); is.deepEqual([core().fx.length, core().fx[0].auto, auto.laneIn(t(), '2/Cutoff')], [1, undefined, 'volume']); undo(); is.equal(core().fx[0].auto.length, 1)
// A preset brings new effects: the points of the old ones go, those of Blend and Volume stay. An own preset keeps no points.
is.ok(!JSON.stringify(state.kept(chain())).includes('0.9'))
set([link(9, 'Filter Echo +')]); is.deepEqual([core().fx[0].auto, core().blends, core().volume], [undefined, [[2, .4]], [[1, .5]]]); undo()
// All points away: the setting is as it was before.
put('2/Cutoff', []); is.ok(!('auto' in chain().find((l: { uid: number }) => l.uid === 2))); undo()
// The points keep their bar with a new tempo.
store.edit({ tempo: 60 }); is.deepEqual([core().fx[0].auto[0].points, core().blends, core().volume], [[[2, .9], [6, .2]], [[4, .4]], [[2, .5]]]); undo()
// Saved and opened again.
await keep.start(); open(...chain()); put('blend', [[2, .4]]); await keep.saveProject('Song'); const file = project.get().file, was = JSON.stringify(core())
open(); is.ok(await keep.openProject(file)); is.equal(JSON.stringify(core()), was)
// A band that is off, or silent because another one is solo, does not come back through its points.
open(link(1, 'Multi-Band Comp', { '2: On': 'Off', '3: Solo': 'On' })); for (const b of [1, 2, 3]) { put(`1/${b}: Gain`, [[0, .9]]); put(`1/${b}: Threshold`, [[0, .9]]) }
is.deepEqual(core().fx[0].auto.map((a: { i: number }) => a.i), [0, 12, 17])
await vite.close()
console.log('auto ok')
process.exit()
