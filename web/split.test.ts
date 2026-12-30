// Report b0cc6d58: "the audio splitter often runs way too fast or way too slow". The button to the Studio stretched the parts to the measured tempo.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, store = { getItem: () => null, setItem: none, removeItem: none }
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: store, sessionStorage: store })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ project, track, undo }, { songOfParts }] = await Promise.all(['/store.ts', '/packs/tools/split.tsx'].map(f => vite.ssrLoadModule(f)))

/** Two parts of 30 s of the file, played at this speed. */
const parts = (speed: number) => ['Vocals', 'Others'].map((name, i) => track(`t${i}`, name, i, [{ id: `r${i}`, start: 0, dur: 30 / speed, len: 30, offset: 0, clip: `c${i}`, wave: 'silent', speed }]))
for (const [tempo, speed] of [[140, 1], [90, 1], [120, 1], [70, .5], [200, 1.6], [0, 1]]) {
  songOfParts(tempo, parts(speed))
  const p = project.get(), name = `${tempo} BPM at ${speed}x`
  is.equal(p.tempo, tempo || 120, name)
  is.deepEqual(p.tracks.map((t: any) => [t.regions[0].start, t.regions[0].dur, t.regions[0].speed]), [[0, 30 / speed, speed], [0, 30 / speed, speed]], `${name}: the parts keep their speed`)
  is.equal(p.selectedTrack, 't0', name)
  undo(); is.equal(project.get().tracks.length, 0, `${name}: one step back is the empty song`)
}
await vite.close(); console.log('split ok'); process.exit()
