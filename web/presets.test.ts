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
const [{ shelf, project, addTrack }, s] = await Promise.all(['/store.ts', '/packs/voice/state.ts'].map(f => vite.ssrLoadModule(f))), names = () => shelf.get().presets.map((p: { name: string }) => p.name)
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

// A new Noise Gate lets a quiet voice through. Songs and presets without a stored Threshold keep -30 dB.
const { START, standard } = await vite.ssrLoadModule('/packs/voice/data.ts'), { dropCustom } = await vite.ssrLoadModule('/packs/voice/fx.tsx')
is.deepEqual([START['Noise Gate']?.Threshold, standard('Noise Gate', 'Threshold')], [-44, -30])
// A tap on the tile "Custom" must not take unsaved effects away without a question.
s.vx.set({ preset: null, chain: [s.link('Noise Gate', true, START['Noise Gate'])] })
dropCustom(); is.equal(s.vx.get().chain.length, 1, 'the effects stay until the user answers')
await vite.close()
console.log('presets ok')
