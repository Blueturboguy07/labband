// Since version 0.1.16 the mastering styles and the loudness of our presets are like in BandLab. A song from before keeps its sound.
import { strict as is } from 'node:assert'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'

const box = new Map<string, string>(), none = () => {}
const events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }),
  localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const put = (k: string, v: unknown) => box.set(`studio/${k}.json`, JSON.stringify(v))
/** The app starts: nothing of the last run is left but the files. */
async function app() {
  vite.moduleGraph.invalidateAll()
  const [keep, store, spec, state, data, sound, reference, presets] = await Promise.all(['/keep.ts', '/store.ts', '/spec.ts', '/packs/voice/state.ts', '/packs/voice/data.ts', '/packs/edit/master-sound.ts', '/packs/edit/reference.tsx', '/packs/voice/presets.ts'].map(f => vite.ssrLoadModule(f)))
  await keep.start()
  const get = () => store.project.get()
  return { ...keep, ...store, ...state, ...data, ...sound, ...reference, ...presets, get, core: () => spec.specOf(get()).tracks[0].fx, master: () => spec.specOf(get()).masterFx,
    /** What the core got from version 0.1.15 for a style, and what it gets now. */ was: (n: string, m: object) => spec.specOf({ ...get(), mastering: n, masterMix: { ...m, old: true } }).masterFx, now: (n: string, m: object) => spec.specOf({ ...get(), mastering: n, masterMix: m }).masterFx }
}
const track = (chain: unknown[] = [], more = {}) => ({ id: 't', name: 'Voice', kind: 'voice', color: 1, muted: false, solo: false, vol: .7, pan: .5, fx: 'Custom', regions: [], chain, ...more })
const song = (more = {}, t = track()) => ({ tempo: 120, beats: 4, note: 4, key: '-', master: .7, tracks: [t], ...more })
const saved = (id: string) => ({ id, name: id, date: 1, made: 1, revs: [{ id: `${id}1`, date: 1 }], tracks: 1, seconds: 1, tempo: 120, key: '-' })
const mix = { eq: null, level: .5 }, STYLES = ['Universal', 'Fire', 'Clarity', 'Tape', 'Natural', 'Spatial', 'Cinematic', 'Punch']

// Old files (with and without the sign of 0.1.9) keep the sound, also without a stored mix. A new file does not.
put('library', ['v15', 'v8', 'bare', 'dry', 'new'].map(saved))
put('song-v151', song({ verbs: 2, mastering: 'Fire', masterMix: { eq: [.2, .5, .9], level: .3, gain: 6 } })); put('song-v81', song({ mastering: 'Cinematic', masterMix: mix }))
put('song-bare1', song({ verbs: 2, mastering: 'Tape' })); put('song-dry1', song({ verbs: 2 })); put('song-new1', song({ verbs: 3, mastering: 'Tape', masterMix: mix }))
let a = await app()
// All styles, four intensities, with and without the knobs: the same settings as in version 0.1.15. The hash is from that version.
const all = STYLES.flatMap(n => [0, .3, .5, 1].flatMap(level => [{ eq: null, level }, { eq: [.2, .5, .9], level, gain: 6 }].map(m => a.masterChain(n, { ...m, old: true }))))
// Since 0.1.18 the two effects at the end say that they are the old ones.
const settings = JSON.stringify(all).replace(/("name":"(?:Multi-Band Comp|Clean Limiter)"),"old":true/g, '$1')
is.equal(createHash('sha256').update(settings).digest('hex'), '42c55b2db694cf172370c0c8417cffd9cbc0f4bcbf72573a61385ac821901281')
const open = async (id: string) => { is.ok(await a.openProject(id)); return a.master() }
const fire = a.was('Fire', { eq: [.2, .5, .9], level: .3, gain: 6 })
is.deepEqual(await open('v15'), fire)
is.deepEqual(await open('v8'), a.was('Cinematic', mix))
is.deepEqual(await open('bare'), a.was('Tape', mix))
is.deepEqual([await open('dry'), a.get().masterMix], [[], undefined])
is.deepEqual(await open('new'), a.now('Tape', mix))
is.notDeepEqual(a.now('Tape', mix), a.was('Tape', mix))
// Saved, copied and opened again: still the old sound.
await open('v15'); await a.saveProject('v15'); await a.duplicateProject('v15'); a.flush()
a = await app()
for (const s of a.library.get().filter((s: { name: string }) => /^v15/.test(s.name))) is.deepEqual(await open(s.id), fire, s.name)
// The song that was open during the update.
a.flush(); put('session', { song: song({ verbs: 2, mastering: 'Punch', masterMix: mix }), changed: true, open: true, position: 0, zoom: 1, selected: 't' })
a = await app()
is.deepEqual(a.master(), a.was('Punch', mix))

// No two styles are the same, and more intensity is more level into the limiter.
for (const n of STYLES) { const [l, m, h] = [0, .5, 1].map(level => a.now(n, { eq: null, level }).at(-1).v[0]); is.ok(l < m && m < h, n) }
// No style rings after the song: a click has no reverb. In BandLab the end of Fire is silent within a second (recordings of Dec 27).
for (const n of STYLES) is.ok(!a.now(n, mix).some((f: { name: string }) => /Reverb|Verb|Room|Shimmer|Space|Delay|Echo/i.test(f.name)), `${n} has no reverb`)
// Reference Matching finds each style again: a song that differs from the own one like the style does.
const own = { loud: -20, low: -22, mid: -20, high: -34, punch: 14, wide: .02, peak: -5 }
is.deepEqual(STYLES.map(n => { const [low, high, loud, flat, wide] = a.LOOK[n].does; return a.match(own, { ...own, low: own.low + low, high: own.high + high, loud: own.loud + loud, punch: own.punch - flat, wide: own.wide + wide / 10 }).preset }), STYLES)

// A preset with make-up: an old song keeps its chain and the name of the preset. Chosen again, it gets the make-up of today.
const rap = [{ uid: 1, name: 'Noise Gate', on: true, vals: { Threshold: -42 } }, { uid: 2, name: 'EZ EQ', on: true, vals: { 'High Pass': 100, Frequency: 4200, Gain: 3, 'Low Pass': 10000 } }, { uid: 3, name: 'DIGI Comp', on: true, vals: { Threshold: -22, Ratio: 6 } }, { uid: 4, name: 'DeEsser', on: true, vals: { Threshold: -24 } }, { uid: 5, name: 'Clean Limiter', on: true, vals: { Input: 3, Threshold: -1 } }]
const limiter = () => { const f = a.core().at(-1); return [a.core().length, f.name, f.v[0], a.vx.get().dirty] }
a.flush(); put('session', { song: song({ verbs: 2 }, track(rap, { preset: 'Clear Rap', fx: 'Clear Rap' })), changed: true, open: true, position: 0, zoom: 1, selected: 't' })
a = await app()
is.deepEqual(limiter(), [5, 'Clean Limiter 1', 3, false])
// The same preset from version 0.1.16: other make-up, same name.
rap[4].vals.Input = 10; a.flush(); put('session', { song: song({ verbs: 3 }, track(rap, { preset: 'Clear Rap', fx: 'Clear Rap' })), changed: true, open: true, position: 0, zoom: 1, selected: 't' })
a = await app()
is.deepEqual([limiter(), a.core()[2].name], [[5, 'Clean Limiter 1', 10, false], 'DIGI Comp 1'])
// And from version 0.1.17.
rap[4].vals.Input = -2; a.flush(); put('session', { song: song({ verbs: 4 }, track(rap, { preset: 'Clear Rap', fx: 'Clear Rap' })), changed: true, open: true, position: 0, zoom: 1, selected: 't' })
a = await app()
is.deepEqual([limiter(), a.core()[2].name], [[5, 'Clean Limiter 1', -2, false], 'DIGI Comp'])
a.vx.set({ chain: a.chainFor('Clear Rap'), preset: 'Clear Rap' })
is.deepEqual(limiter(), [5, 'Clean Limiter', -10, false])
a.vx.set({ chain: a.chainFor('Podcast'), preset: 'Podcast' })
is.deepEqual(limiter(), [5, 'Clean Limiter', -9, false])
a.vx.set({ chain: a.chainFor('Podcast').slice(1) })
is.ok(a.vx.get().dirty)
// A new Clean Limiter starts at 0 dB as in BandLab. The effect itself is 8 dB louder.
is.deepEqual([a.link('Clean Limiter').vals, a.standard('Clean Limiter', 'Input')], [{}, 0])
await vite.close()
console.log('styles and old songs ok')
process.exit(0)
