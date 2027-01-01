// Since version 0.1.9 the reverbs are as soft as in BandLab. A song from before keeps its loud ones: "Studio Reverb 1" for the core.
// This opens, changes, copies and saves songs with the real files of the app.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const box = new Map<string, string>(), none = () => {}
const events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }),
  localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
// At each new start, Capacitor says that it knows the plugin of the app already.
console.warn = none
const put = (k: string, v: unknown) => box.set(`studio/${k}.json`, JSON.stringify(v)), get = (k: string) => JSON.parse(box.get(`studio/${k}.json`)!)

// A start ends the last run: its late save (600 ms) must not write over the files.
const wait = globalThis.setTimeout, late: unknown[] = []
globalThis.setTimeout = Object.assign((run: () => void, ms?: number) => { const t = wait(run, ms); if (ms === 600) late.push(t); return t }, wait) as typeof wait
/** The app starts: nothing of the last run is left but the files. */
async function app() {
  late.splice(0).forEach(t => clearTimeout(t as number))
  vite.moduleGraph.invalidateAll()
  const [keep, store, spec, state, data] = await Promise.all(['/keep.ts', '/store.ts', '/spec.ts', '/packs/voice/state.ts', '/packs/voice/data.ts'].map(f => vite.ssrLoadModule(f)))
  await keep.start()
  const chain = (i = 0) => store.project.get().tracks[i].chain
  return { ...keep, ...store, ...state, FX: data.FX, numbers: spec.numbers, chain, set: (c: unknown[], more = {}) => state.vx.set({ chain: c, ...more }),
    spec: () => spec.specOf(store.project.get()), /** The names that the core gets. */ core: (i = 0): string[] => spec.specOf(store.project.get()).tracks[i].fx.map((f: { name: string }) => f.name), master: (): string[] => spec.specOf(store.project.get()).masterFx.map((f: { name: string }) => f.name) }
}
const SEVEN = ['Vocal Verb', 'Shimmer', 'Studio Reverb', 'Room', 'Space Maker', 'Spring Reverb', 'Univerb'], LOUD = SEVEN.map(n => `${n} 1`)
let uid = 1
const chainOf = (...names: string[]) => names.map(name => ({ uid: uid++, name, on: true, vals: {} }))
const song = (...names: string[]) => ({ tempo: 120, beats: 4, note: 4, key: '-', master: .7, tracks: [{ id: 't', name: 'Voice', kind: 'voice', color: 1, muted: false, solo: false, vol: .7, pan: .5, fx: 'Custom', regions: [], chain: chainOf(...names) }] })
const saved = (id: string) => ({ id, name: id, date: 1, made: 1, revs: [{ id: `${id}1`, date: 1 }], tracks: 1, seconds: 1, tempo: 120, key: '-' })

// A file without the sign: all seven reverbs are old, the other effects are not. The pages still see the normal names.
put('library', [saved('old'), saved('new')])
put('song-old1', song('EQ3-M', ...SEVEN)); put('song-new1', { ...song('EQ3-M', ...SEVEN), verbs: 2 })
let a = await app()
is.deepEqual(Object.keys(a.FX).filter(n => a.FX[n].cat === 'Reverb').sort(), [...SEVEN].sort())
is.ok(await a.openProject('old'))
is.deepEqual(a.core(), ['EQ3-M', ...LOUD])
is.deepEqual(a.chain().map((l: { name: string }) => l.name), ['EQ3-M', ...SEVEN])
// A file with the sign: nothing is old.
is.ok(await a.openProject('new'))
is.deepEqual(a.core(), ['EQ3-M', ...SEVEN])
// A knob, a move, off and on, Undo, a copy of the track: old stays old.
await a.openProject('old')
a.set(a.chain().map((l: { vals: object }) => ({ ...l, vals: { ...l.vals, Mix: 33 } })))
is.equal(a.chain()[3].vals.Mix, 33)
a.set([...a.chain()].reverse())
is.deepEqual(a.core(), [...LOUD].reverse().concat('EQ3-M'))
a.undo()
is.deepEqual(a.core(), ['EQ3-M', ...LOUD])
a.duplicateTrack('t')
is.deepEqual(a.core(1), ['EQ3-M', ...LOUD])
// Out and in again: this one is new. Undo brings the old one back.
a.project.set({ selectedTrack: 't' })
a.set([...a.chain().filter((l: { name: string }) => l.name !== 'Studio Reverb'), a.link('Studio Reverb')])
is.deepEqual(a.core().filter((n: string) => /^Studio/.test(n)), ['Studio Reverb'])
a.undo()
is.deepEqual(a.core().filter((n: string) => /^Studio/.test(n)), ['Studio Reverb 1'])
a.redo()
// Saved, copied and opened again: the first track has one new reverb, its copy has none.
const mixed = [a.core(), a.core(1)]
await a.saveProject('old')
await a.duplicateProject('old')
await a.duplicateProject('new')
a = await app()
for (const s of a.library.get().filter((s: { name: string }) => /^old/.test(s.name))) { is.ok(await a.openProject(s.id)); is.deepEqual([a.core(), a.core(1)], mixed, s.name) }
is.ok(await a.openProject(a.library.get().find((s: { name: string }) => s.name === 'new (copy)').id))
is.deepEqual(a.core(), ['EQ3-M', ...SEVEN])
// The copy of an old file that nobody opened, and an old version of a project, are old too.
put('library', [saved('old')]); put('song-old1', song('Room'))
a = await app()
await a.duplicateProject('old')
is.ok(await a.openProject(a.library.get()[0].id))
is.deepEqual(a.core(), ['Room 1'])

// The song that was open during the update.
put('session', { song: song('Univerb', 'Gain'), changed: true, open: true, position: 0, zoom: 1, selected: 't' })
a = await app()
is.deepEqual(a.core(), ['Univerb 1', 'Gain'])
a.set([...a.chain(), a.link('Univerb')])
a.flush()
a = await app()
is.deepEqual(a.core(), ['Univerb 1', 'Gain', 'Univerb'])

// One of our presets is new, also in an old song. The name of the preset in an old song stays.
a.set(a.chainFor('Haze'), { preset: 'Haze' })
is.deepEqual(a.core(), ['Filter Echo +', 'Studio Reverb'])
a.flush() // no late save of this app into the next file
put('session', { song: song('Gain'), changed: true, open: true, position: 0, zoom: 1, selected: 't' })
const haze = get('session'); Object.assign(haze.song.tracks[0], { preset: 'Haze', fx: 'Haze', chain: [{ uid: 1, name: 'Filter Echo +', on: true, vals: { Mix: 34, Feedback: 46, Cutoff: 3400 } }, { uid: 2, name: 'Studio Reverb', on: true, vals: { Mix: 48, Size: 85, Tone: 60 } }] }); put('session', haze)
a = await app()
is.deepEqual([a.core(), a.vx.get().dirty], [['Filter Echo +', 'Studio Reverb 1'], false])

// The own presets of the user: those of the old version are old, a new one is new, also after the next start.
put('shelf', { favs: [], presets: [{ name: 'Mine', tab: 'My Presets', text: '', mine: true, chain: [['Studio Reverb', { Mix: 20 }], ['Room', { amount: .4 }, false], ['Gain', {}]] }], recentFx: [], favFx: [], extra: {} })
const own = (name: string, chain: unknown[]) => a.shelf.set({ presets: [{ name, tab: 'My Presets', text: '', mine: true, chain: a.kept(chain) }, ...a.shelf.get().presets] })
a = await app()
for (const round of [1, 2]) {
  a.set(a.chainFor('my/Mine'), { preset: 'my/Mine' })
  is.deepEqual(a.core(), ['Studio Reverb 1', 'Room 1', 'Gain'], `start ${round}`)
  is.deepEqual([a.chain()[1].on, a.vx.get().dirty], [false, false])
  if (round === 2) break
  own('Copy', a.chain()); own('Fresh', [a.link('Studio Reverb')])
  a = await app()
}
is.deepEqual(['Copy', 'Fresh'].map(n => (a.set(a.chainFor(`my/${n}`), { preset: `my/${n}` }), a.core())), [['Studio Reverb 1', 'Room 1', 'Gain'], ['Studio Reverb']])
// The same settings with a new reverb are a change that the person can save.
a.set([a.link('Studio Reverb', true, { Mix: 20 }), a.link('Room', false, { amount: .4 }), a.link('Gain')], { preset: 'my/Mine' })
is.ok(a.vx.get().dirty)

// Since version 0.1.17 three compressors have the level of BandLab. A song and an own preset up to 0.1.16 keep the old ones, also with a new setting.
const THREE = ['DIGI Comp', 'GTR Squeeze', 'BL 1176'], WERE = THREE.map(n => `${n} 1`)
a.flush(); put('library', [saved('s16'), saved('s9'), saved('s0'), saved('s17')])
for (const [id, verbs] of [['s16', 3], ['s9', 2], ['s0', undefined], ['s17', 4]] as const) put(`song-${id}1`, { ...song(...THREE, 'Room', 'Punchy'), verbs })
put('shelf', { favs: [], presets: [{ name: 'Mine', tab: 'My Presets', text: '', mine: true, chain: [['DIGI Comp', { Ratio: 3 }], ['BL 1176', {}, false], ['Room', {}]] }], recentFx: [], favFx: [], extra: {}, verbs: 2 })
a = await app()
for (const [id, names] of [['s16', [...WERE, 'Room']], ['s9', [...WERE, 'Room']], ['s0', [...WERE, 'Room 1']], ['s17', [...THREE, 'Room']]] as const) { is.ok(await a.openProject(id)); is.deepEqual(a.core(), [...names, 'Punchy 1'], id) }
await a.openProject('s16')
a.set(a.chain().map((l: { vals: object }) => ({ ...l, vals: { ...l.vals, Ratio: 5 } })))
is.deepEqual(a.core(), [...WERE, 'Room', 'Punchy 1'])
await a.saveProject('s16'); a.flush(); a = await app(); await a.openProject('s16')
is.deepEqual(a.core(), [...WERE, 'Room', 'Punchy 1'], 'saved and opened again')
a.set(a.chainFor('my/Mine'), { preset: 'my/Mine' })
is.deepEqual([a.core(), a.chain()[1].on, a.vx.get().dirty], [['DIGI Comp 1', 'BL 1176 1', 'Room'], false, false])
a.set(a.chainFor('Podcast'), { preset: 'Podcast' })
is.ok(!a.core().some((n: string) => / 1$/.test(n)), 'a preset of ours is new')

// Since version 0.1.18 the other eight have it too. Those of 0.1.17 stay, also behind the switch "Custom" and in an own preset.
const EIGHT = ['Clean Limiter', 'FBK Compressor', 'TecLab BA-2A', 'Vintage Limiter', 'Compander', 'Multi-Band Comp', 'Leveller', 'Punchy'], HAD = EIGHT.map(n => `${n} 1`)
a.flush(); put('library', [saved('s17'), saved('s18')])
const off = song(...EIGHT); Object.assign(off.tracks[0], { chain: [], aside: { chain: chainOf(...EIGHT, 'BL 1176'), preset: null } })
put('song-s171', { ...off, verbs: 4 }); put('song-s181', { ...song(...EIGHT), verbs: 5 })
put('shelf', { favs: [], presets: [{ name: 'Mine', tab: 'My Presets', text: '', mine: true, chain: [['Punchy', { amount: .4 }], ['BL 1176', {}]] }], recentFx: [], favFx: [], extra: {}, verbs: 4 })
a = await app()
await a.openProject('s17'); a.switchCustom()
is.deepEqual(a.core(), [...HAD, 'BL 1176'])
await a.openProject('s18')
is.deepEqual(a.core(), EIGHT)
is.deepEqual((a.set(a.chainFor('my/Mine'), { preset: 'my/Mine' }), a.core()), ['Punchy 1', 'BL 1176'])
// The old limiter has the old names of its modes.
is.deepEqual([undefined, true].map(old => ['Bassy', 'Loud'].map(Mode => a.numbers({ name: 'Clean Limiter', vals: { Mode }, old }, 120)[2])), [[2, 0], [0, 2]])

// A phone without any file: all is new, also after the next start.
box.clear()
a = await app()
a.newProject()
a.addTrack('Voice', 'voice')
a.set([a.link('Shimmer')])
own('First', a.chain())
a.project.set({ mastering: 'Fire' })
is.deepEqual([a.core(), a.master()[2]], [['Shimmer'], 'Stereowise'])
a.flush()
a = await app()
is.deepEqual([a.core(), a.chainFor('my/First').map((l: { old?: true }) => !!l.old)], [['Shimmer'], [false]])
// Report 01f49168: up to 0.1.19 the names of the used instruments stood in the list of My Kits. They leave it at the start, and the own kits stay.
const kit = { name: 'My Kit', pads: [null] }
box.clear(); put('shelf', { favs: [], presets: [], recentFx: [], favFx: [], extra: { kits: ['808', kit, 'Studio Grand'], sounds: ['Vox'] }, verbs: 5 })
a = await app()
is.deepEqual(a.shelf.get().extra, { kits: [kit], instruments: ['808', 'Studio Grand'], sounds: ['Vox'] })
// Exit asks about new words, a new tempo and a new key too, not only about the tracks. Before 0.1.20 the words were lost without a question.
{
  const quiet = song()
  quiet.tracks[0].regions = [{ id: 'r', start: 0, dur: 1, name: 'take' }] as never[]
  box.delete('studio/session.json'); put('library', [saved('words')]); put('song-words1', { ...quiet, verbs: 5, lyrics: 'one' })
  let b = await app()
  is.ok(await b.openProject('words')); is.equal(b.changed(), false)
  for (const [more, back] of [[{ lyrics: 'one two' }, { lyrics: 'one' }], [{ tempo: 90 }, { tempo: 120 }], [{ key: 'C' }, { key: '-' }], [{ beats: 3 }, { beats: 4 }], [{ master: .5 }, { master: b.project.get().master }]]) {
    b.project.set(more); is.equal(b.changed(), true, JSON.stringify(more))
    b.project.set(back); is.equal(b.changed(), false, JSON.stringify(back))
  }
  b.project.set({ lyrics: 'one two' }); b.flush()
  // A restart still knows that the words are not saved. After the save there is no question, also after one more restart.
  b = await app(); is.equal(b.project.get().lyrics, 'one two'); is.equal(b.changed(), true)
  await b.saveProject('words'); is.equal(b.changed(), false); is.equal(get(`song-${b.library.get()[0].revs[0].id}`).lyrics, 'one two')
  b.ui.set({ screen: 'studio' }); b.flush(); b = await app(); is.equal(b.changed(), false)
  // A new song with only words is worth a question. An empty one, or one with an empty lyrics page, is not.
  b.newProject(); is.equal(b.changed(), false); is.equal(b.canSave(), false); b.project.set({ lyrics: ' ' }); is.equal(b.changed(), false); b.project.set({ lyrics: 'la' }); is.equal(b.changed(), true)
  // An old version from the Version History: Save makes it the newest one again, also without a change and after a restart. Exit asks nothing.
  const [now, was] = b.library.get()[0].revs
  is.ok(await b.openProject('words')); is.equal(b.canSave(), false)
  is.ok(await b.openProject('words', was.id)); is.equal(b.changed(), false); is.equal(b.canSave(), true); b.ui.set({ screen: 'studio' }); b.flush()
  b = await app(); is.equal(b.canSave(), true); await b.saveProject('words'); is.equal(b.canSave(), false)
  is.deepEqual([b.library.get()[0].revs.length, get(`song-${b.library.get()[0].revs[0].id}`).lyrics, get(`song-${now.id}`).lyrics], [3, 'one', 'one two'])
}
// Since version 0.1.25 a low Intensity of AutoPitch is slow and soft, as in BandLab. A song from before keeps its tuning until the person takes another Intensity or style.
const tuned = (knob: number, effect = 'Classic', on = true) => { const s = song('EQ3-M'); Object.assign(s.tracks[0], { pitch: { tab: 0, effect, on, knob, keyRoot: 'C', scale: 'Major', harmony: 1, algo: 'Original' } }); return s }
box.clear(); put('library', ['p1', 'p2', 'p3', 'p4', 'p5'].map(saved))
put('song-p11', { ...tuned(.4), verbs: 5 }); put('song-p21', { ...tuned(.4), verbs: 6 }); put('song-p31', { ...tuned(1), verbs: 5 }); put('song-p41', tuned(1, 'Natural')); put('song-p51', { ...tuned(.4, 'Duet', false), verbs: 5 })
a = await app()
const sings = () => { const p = a.spec().tracks[0].pitch; return p && [p.effect, p.amount] }
const opened = []; for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) { await a.openProject(id); opened.push(sings()) }
is.deepEqual(opened, [['Classic 1', .4], ['Classic', .4], ['Classic', 1], ['Natural 1', 1], null])
a.vx.set({ on: true }); is.deepEqual(sings(), ['Duet 1', .4], 'it was off, and it comes back as it was')
await a.openProject('p1'); a.vx.set({ keyRoot: 'D' }); is.deepEqual(sings(), ['Classic 1', .4], 'another key is no new tuning')
await a.saveProject('p1'); a.flush(); a = await app(); await a.openProject('p1'); is.deepEqual(sings(), ['Classic 1', .4], 'saved and opened again')
is.equal(a.vx.get().effect, 'Classic', 'the pages see the normal name')
a.vx.set({ knob: .3, on: true }); is.deepEqual(sings(), ['Classic', .3]); a.undo(); is.deepEqual(sings(), ['Classic 1', .4], 'Undo brings the old tuning back')
a.vx.set({ effect: 'Duet' }); is.deepEqual(sings(), ['Duet', .4])
// Since version 0.1.31 the style Natural is softer than Classic. A song from 0.1.25 to 0.1.30 keeps the hard one, an older song its own, and a new choice is soft.
box.clear(); put('library', ['n1', 'n2', 'n3', 'n4'].map(saved)); const natural = tuned(.4, 'Natural'), first = tuned(.4, 'Natural'); Object.assign(first.tracks[0].pitch, { old: true })
put('song-n11', { ...natural, verbs: 5 }); put('song-n21', { ...natural, verbs: 6 }); put('song-n31', { ...natural, verbs: 7 }); put('song-n41', { ...first, verbs: 6 })
a = await app(); opened.length = 0; for (const id of ['n1', 'n2', 'n3', 'n4']) { await a.openProject(id); opened.push(sings()) }
is.deepEqual(opened, [['Natural 1', .4], ['Natural 2', .4], ['Natural', .4], ['Natural 1', .4]])
await a.openProject('n2'); is.deepEqual([a.vx.get().effect, a.changed()], ['Natural', false]); await a.saveProject('n2'); a.flush(); a = await app(); await a.openProject('n2'); is.deepEqual(sings(), ['Natural 2', .4], 'saved and opened again')
a.vx.set({ knob: .5, on: true }); is.deepEqual(sings(), ['Natural', .5]); a.undo(); is.deepEqual(sings(), ['Natural 2', .4])

// The settings of 0.1.33 know no Velocity slider: it is off, and the other switches stay as they were. Then its place stays over a new start and a new project.
put('prefs', { countInBars: 1, metVol: .3, settings: { sounds: false, overdub: true, quantize: true, safeMode: false } }); a = await app()
const soft = () => { const p = a.project.get(); return [p.settings.velocity, p.hard, p.settings.sounds, p.settings.quantize, p.countInBars] }
is.deepEqual(soft(), [false, 1, false, true, 1])
a.project.set({ hard: .35, settings: { ...a.project.get().settings, velocity: true } }); a.flush(); a = await app(); is.deepEqual(soft(), [true, .35, false, true, 1]); a.newProject(); is.deepEqual(soft(), [true, .35, false, true, 1])
await vite.close()
console.log('reverbs of old songs ok')
process.exit(0)
