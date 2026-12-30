// A beat starts a song: LabBand asks for its tempo, and the beat keeps its speed.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ project, ui, edit, undo, track }, { engine }, { askTempo, takeTempo }] = await Promise.all(['/store.ts', '/engine.ts', '/packs/edit/project.tsx'].map(f => vite.ssrLoadModule(f)))
/** A drum hit on each half beat, or hits at any time. */
let hits: [number, number][] = []
engine.hits = async () => hits
const beat = (bpm: number) => Array.from({ length: 60 }, (_, i): [number, number] => [i * 30 / bpm, i % 2 ? .4 : 1])
const region = (id: string) => ({ id, start: 0, dur: 30, len: 30, offset: 0, clip: 'file-1', wave: 'silent' })
const ask = async (bpm: number, name = 'beat.mp3', more: unknown[] = []) => {
  if (bpm) hits = beat(bpm)
  ui.set({ slot: null, panel: null, screen: 'studio' }); project.set({ tempo: 120, tracks: [track('t', 'beat', 1, [region('r')]), ...more], past: [], future: [], transport: 'stopped' })
  await askTempo({ clip: 'file-1', name, seconds: 30 }, 'r'); return ui.get().slot && Number(ui.get().panel.slice(1))
}
is.deepEqual([await ask(140), await ask(95)], [140, 95])
is.deepEqual([await ask(120), await ask(0, 'Dark 60 bpm.wav')], [null, null], 'the grid fits already')
is.equal(await ask(0, 'Dark Trap 148bpm.wav'), 148, 'the name tells it')
is.equal(await ask(140, 'beat.mp3', [track('v', 'voice', 2, [region('s')])]), null, 'a new tempo stretches the other sounds')
let seed = 7, at = 0
hits = Array.from({ length: 60 }, () => { seed = seed * 16807 % 2147483647; at += .2 + seed / 2147483647 * .6; return [at, 1] }); is.equal(await ask(0), null, 'no beat')
// The song takes the tempo, the beat stays as it is, and one Undo brings the old tempo back.
await ask(140); const was = JSON.stringify(project.get().tracks)
takeTempo(140); is.deepEqual([project.get().tempo, JSON.stringify(project.get().tracks), project.get().past.length], [140, was, 1])
undo(); is.deepEqual([project.get().tempo, JSON.stringify(project.get().tracks)], [120, was])
edit({ tempo: 140 }); is.ok(JSON.stringify(project.get().tracks) !== was, 'by hand it stretches, as before')
await vite.close()
console.log('tempo ok')
