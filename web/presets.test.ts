// Effects that are off, and own presets: "Save" on a preset of another person brings a copy into My Presets, and there it can be edited, renamed and deleted.
import { strict as is } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

// An effect that is off is dimmed. The dimmed part lies over the switch and the trash and took all taps, so they must stand above it.
const css = readFileSync(`${import.meta.dirname}/packs/voice/voice.css`, 'utf8')
is.match(css, /\.vx-fx\.off \.vx-off \{ opacity/)
is.match(css, /\n\.vx-fx > button \{ z-index: 1; \}/, 'the switch and the trash of an effect that is off take the taps')

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ shelf, project, addTrack, undo, redo }, s] = await Promise.all(['/store.ts', '/packs/voice/state.ts'].map(f => vite.ssrLoadModule(f))), names = () => shelf.get().presets.map((p: { name: string }) => p.name)
addTrack('Voice', 'voice')
const load = (id: string) => s.vx.set({ preset: id, chain: s.chainFor(id) })

const id = s.savePreset('Soul')
is.equal(id, 'my/Soul'); is.deepEqual(names(), ['Soul']); is.equal(s.savedOf('Soul').tab, 'My Presets'); is.equal(s.cover(id), s.cover('Soul'), 'the same picture')
load(id); is.equal(s.vx.get().dirty, false)
s.vx.set({ chain: s.vx.get().chain.map((l: object, i: number) => i ? l : { ...l, on: false }) }); is.equal(s.vx.get().dirty, true, 'its effects can be edited')
s.renamePreset(id, { ...s.presetOf(id), chain: s.kept(s.vx.get().chain) }); is.equal(s.vx.get().dirty, false, 'and saved again')
is.equal(s.chainFor(id)[0].on, false); is.equal(s.chainFor('Soul')[0].on, true, 'the preset of the other person stays as it was')
s.renamePreset(id, { ...s.presetOf(id), name: 'Mine' }); is.deepEqual([s.vx.get().preset, s.savedOf('Soul').name, s.cover('my/Mine')], ['my/Mine', 'Mine', s.cover('Soul')])
s.dropPreset('my/Mine'); is.deepEqual([names(), s.savedOf('Soul'), s.vx.get().preset, s.vx.get().chain.length], [[], undefined, null, 3])

// Until 0.1.12 "Save" made a favorite. Those come into My Presets one time. Favorites of our own tabs stay as they are.
shelf.set({ favs: ['Haze', 'Clear Rap', 'Soul'], presets: [{ ...s.presetOf('Haze'), chain: [['Gain', {}]], mine: true }] })
const steps = project.get()
s.bringSaved(); s.bringSaved()
is.deepEqual([names(), shelf.get().favs], [['Haze (1)', 'Soul', 'Haze'], ['my/Haze (1)', 'Clear Rap', 'my/Soul']])
is.equal(project.get(), steps, 'the song does not change')

// A new Noise Gate starts at -44 dB, so it keeps a quiet voice (BandLab: -30 dB). An old one without a value keeps -30 dB.
const { START, standard } = await vite.ssrLoadModule('/packs/voice/data.ts')
is.deepEqual([START['Noise Gate'], standard('Noise Gate', 'Threshold')], [{ Threshold: -44 }, -30])
is.deepEqual([START['Clean Limiter'], standard('Clean Limiter', 'Input')], [undefined, 0], 'the Clean Limiter starts as in BandLab')

// The tile "Custom" is a switch: off, and the same effects with the same Blend again. Undo knows both steps.
const own = [s.link('Noise Gate', true, { Threshold: -40 }), s.link('Room', false)], track = () => s.current()
s.vx.set({ preset: null, chain: own, blend: .3 })
s.switchCustom(); is.deepEqual([track().chain, track().preset, track().blend, track().fx], [[], null, .3, null], 'the effects are off')
s.switchCustom(); is.deepEqual([track().chain, track().blend, track().aside], [own, .3, undefined])
undo(); is.equal(track().chain.length, 0); undo(); is.deepEqual(track().chain, own); redo(); is.equal(track().chain.length, 0)
s.switchCustom(); is.deepEqual(track().chain, own, 'also after Undo and Redo')
// A changed preset comes back as this changed preset. Another preset takes its place, and then nothing waits any more.
load('Haze'); s.vx.set({ chain: s.vx.get().chain.slice(1) }); s.switchCustom(); s.switchCustom()
is.deepEqual([track().preset, s.vx.get().dirty, track().chain.length], ['Haze', true, s.chainFor('Haze').length - 1])
s.switchCustom(); is.ok(s.vx.get().aside); load('Soul'); is.deepEqual([s.vx.get().aside, track().preset, track().blend], [undefined, 'Soul', .3])
// "louder" is never softer: the limiter gets 3 dB more. "rap", "trap" and "punchy" made a loud voice 10 dB softer.
const { fromWords, refine } = await vite.ssrLoadModule('/packs/voice/presets.ts'), one = (name: string, vals: object) => refine([s.link(name, true, vals)], 'louder', (n: string, v: object) => s.link(n, true, v)).find((l: { name: string }) => l.name === name).vals
is.deepEqual([one('Clean Limiter', { Input: 4, Threshold: -7 }), one('Clean Limiter', { Input: 23 }).Input], [{ Input: 7, Threshold: -7 }, 24])
is.deepEqual(['rap', 'trap', 'punchy', 'rap with space'].map(w => fromWords(w).find(([n]: [string]) => n === 'BL 1176')[1].Output), [-2.5, -2.5, -2.5, -.5])
// AutoDetect Key found a key: AutoPitch goes on, as in BandLab. The knob stays where it is, but not at zero.
for (const knob of [.5, 0]) { s.vx.set({ on: false, knob }); s.tuneTo('C', false); const { on, keyRoot, scale, knob: now } = s.vx.get(); is.deepEqual([on, keyRoot, scale, now], [true, 'C', 'Major', knob || 1]) }
await vite.close()
console.log('presets ok')
