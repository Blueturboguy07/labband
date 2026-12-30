// Freeze: the track plays its finished sound, so its regions, notes and effects cannot change until it is unfrozen.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}
Object.assign(globalThis, { window: globalThis, addEventListener: none, removeEventListener: none, innerWidth: 402, innerHeight: 874, location: { hash: '' }, requestAnimationFrame: () => 0, cancelAnimationFrame: none,
  document: { addEventListener: none, removeEventListener: none, querySelector: () => null, documentElement: { style: { setProperty: none }, dataset: {} } }, matchMedia: () => ({ matches: false, addEventListener: none }), localStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ project, ui, edit, editTrack, editRegion, undo, record, stop, lastTake }, { specOf }, { openPanel }, { engine }] = await Promise.all(['/store.ts', '/spec.ts', '/screens/Panel.tsx', '/engine.ts'].map(f => vite.ssrLoadModule(f)))
const track = (id: string, more = {}) => ({ id, name: id, kind: 'voice', color: 1, muted: false, solo: false, vol: .7, pan: .5, collapsed: false, frozen: false, regions: [{ id: `${id}1`, start: 0, dur: 4, wave: 'loud', clip: 'x', offset: 0, len: 60 }], chain: [{ uid: 'c', name: 'Gain', on: true, vals: {} }], ...more })
project.set({ tracks: [track('a'), track('b')], selectedTrack: 'a', past: [], future: [] })
const a = () => project.get().tracks[0], toast = () => { const t = ui.get().toast; ui.set({ toast: null }); return t }

editTrack('a', { frozen: true })
is.deepEqual(specOf(project.get()).tracks.map((t: { frozen?: boolean }) => t.frozen), [true, undefined], 'the core gets the mark')

// Its sound stays.
const was = a(), steps = project.get().past.length
editRegion('a1', { start: 2 }); is.equal(toast(), 'Unfreeze the track to edit it')
editTrack('a', { chain: [] }); is.ok(toast())
edit({ tracks: project.get().tracks.map((t: typeof was) => ({ ...t, auto: { blend: [[0, 1]] } })) }); is.ok(toast())
// A region that goes to another track would leave a copy behind.
edit({ tracks: [{ ...a(), regions: [] }, { ...project.get().tracks[1], regions: [...project.get().tracks[1].regions, ...a().regions] }] }); is.ok(toast())
is.equal(a(), was); is.equal(project.get().past.length, steps, 'no undo step that changes nothing')

// Fader, pan, mute, name and the other tracks go on.
editTrack('a', { vol: .2, pan: .1, muted: true, name: 'Lead', auto: { volume: [[0, .5]] } }); editRegion('b1', { start: 1 })
is.deepEqual([a().vol, a().name, project.get().tracks[1].regions[0].start, toast()], [.2, 'Lead', 1, null])
// The song gets faster with all of its tracks.
edit({ tempo: 60 }); is.equal(a().regions[0].dur, 8); undo()

// No panel of this track opens, and it takes no recording.
for (const u of [{ slot: 'fx' }, { slot: 'autopitch' }, { trackView: 'a' }]) { ui.set({ slot: null, trackView: null, ...u }); is.equal(openPanel(), null); is.ok(toast()) }
await record(); is.equal(project.get().transport, 'stopped'); is.ok(toast())
ui.set({ slot: 'automation' }); is.equal(ui.get().slot, 'automation'); ui.set({ slot: null })

editTrack('a', { frozen: false }); editRegion('a1', { start: 2 })
is.deepEqual([a().regions[0].start, toast()], [2, null])
ui.set({ slot: 'fx' }); is.equal(openPanel(), 'fx')

// Frozen in the small mixer while it records: the take is not lost, and the track plays live again.
ui.set({ slot: null }); engine.stop = async () => ({ clip: 'take-1', seconds: 2 }); engine.peaks = async () => null
for (const kind of ['voice', 'instrument']) {
  project.set({ tracks: [track('a', { kind })], transport: 'recording' }); Object.assign(lastTake, { track: 'a', start: 6, notes: [{ t: 0, d: 1, m: 60, v: 1 }], wheels: [] })
  editTrack('a', { frozen: true }); await stop()
  is.deepEqual([a().regions.length, a().frozen, toast()], [2, false, null], kind)
}
console.log('freeze: ok'); await vite.close(); process.exit(0)
