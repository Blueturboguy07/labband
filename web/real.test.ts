// The real instruments: the page and the core have the same names and knobs, and a load or a fault gets words.
import { strict as is } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
/** The core: `slow` = so many times it says that the instrument is not ready. */
const sent: any[] = [], hears: Record<string, (d: unknown) => void> = {}
let slow = 0, fault: string | undefined, list: { name: string; credit: string }[] = []
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: { outMs: 0 } }
const answer = (c: any) => c.cmd === 'sounds.list' ? list : c.cmd === 'sounds.load' ? { ready: !fault && --slow < 0, fault } : c.cmd === 'live.preview' ? { seconds: 4 } : null
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => { const c = JSON.parse(json); sent.push(c); return { reply: JSON.stringify({ ok: true, result: answer(c), state }) } }, start: async () => ({ reply: JSON.stringify({ ok: true, result: null, state }), mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, { CapacitorCustomPlatform: { name: 'android', plugins: {} }, requestAnimationFrame: () => 1, cancelAnimationFrame: none, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } } })
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ REAL, REAL_KIT, REAL_PADS, padNote, isDrum, DIALS, keysData, instData }, { GROUPS, DRUMS, exampleOf }, { real }, { specOf }, { emptyProject, project, track, ui }, { midiFile }] =
  await Promise.all(['/packs/beats/song.ts', '/packs/beats/library.ts', '/device.ts', '/spec.ts', '/store.ts', '/midi.ts'].map(f => vite.ssrLoadModule(f)))
const core = (file: string) => readFileSync(`${import.meta.dirname}/../native/core/src/${file}.rs`, 'utf8'), names: string[] = REAL.map((r: string[]) => r[0])

// The same names and knobs as the core, and none of them is the name of an older sound.
is.deepEqual(names, [.../const REAL: .*?= \[([\s\S]*?)\];/.exec(core('sampler'))![1].matchAll(/\("([^"]+)", "[^"]+"\)/g)].map(m => m[1]))
is.equal(names.length, 20)
is.deepEqual(names.filter(n => DRUMS.some((d: string[]) => d[0] === n) || GROUPS.some((g: [string, string[]]) => g[1].includes(n))), [])
const start = /REAL_DIALS: \[f32; 3\] = \[(.*?)\]/.exec(core('synth'))![1].split(',').map(Number)
for (const n of names.filter(n => n !== REAL_KIT)) {
  is.deepEqual(DIALS[n].map((d: [string, number]) => d[1]), start, n)
  is.deepEqual(specOf({ ...emptyProject, tracks: [track('t', n, 1, [], { kind: 'instrument', data: keysData(n) })] }).tracks[0].sound, { k: 'keys', inst: n, dials: start })
  is.equal(exampleOf(n), `play:keys|${n}|||${start}`)
}
// The kit: pads with the names of its drums from the kick on, no knobs, and the keys come back after it. Its notes are those of a MIDI file.
is.equal(exampleOf(REAL_KIT), `play:drums|${REAL_KIT}`)
is.deepEqual([instData(REAL_KIT).mode, instData(REAL_KIT).oct, DIALS[REAL_KIT], REAL_PADS.length, REAL_PADS[38 - 36], REAL_PADS[46 - 36]], ['grid', 2, undefined, 24, 'Snare', 'Open Hat'])
// Each pad plays a drum that the pack of the app has, and no two pads play the same one.
const sounds = `${import.meta.dirname}/../native/sounds/real-drums.pack`
if (existsSync(sounds)) {
  const b = readFileSync(sounds), has = new Set([...b.toString('latin1', 12, 12 + b.readUInt32LE(8)).matchAll(/^zone (\d+) (\d+) /gm)].map(m => (is.equal(m[1], m[2]), +m[1]))), pads = REAL_PADS.map((_: string, i: number) => padNote(36 + i))
  is.deepEqual([[...Array(128).keys()].filter(m => isDrum(m) !== has.has(m)), new Set(pads).size, REAL_PADS.filter((n: string) => !n)], [[], 24, []])
}
is.deepEqual([instData('Real Harp', { inst: REAL_KIT }).mode, instData('Real Harp', { inst: 'Saw' }).mode], ['keys', undefined])
// The key and the scale of the track come back after the kit, also when the person chose the kit two times or turned its pads.
{ let k = { ...keysData('Saw'), key: 'F♯', scale: 'Minor' }; for (const [inst, turn] of [[REAL_KIT, { key: 'D' }], [REAL_KIT, {}], ['Real Harp', {}]] as const) k = { ...k, ...instData(inst, k), ...turn }
  is.deepEqual([k.inst, k.mode, k.key, k.scale, k.kept], ['Real Harp', 'keys', 'F♯', 'Minor', undefined]); is.deepEqual([keysData(REAL_KIT).key, instData(REAL_KIT, k).key, instData('Saw', k).key], ['C', 'C', undefined]) }
// No pad and no key of the kit plays another drum than its own.
for (let m = 0; m < 128; m++) is.equal(isDrum(m), m >= 35 && m < 60 && m !== 58, `note ${m}`)
const channel = (inst: string) => { const t = track('t', 'x', 1, [{ id: 'r', start: 0, dur: 4, notes: [{ t: 0, d: 1, m: 38, v: .5 }], wave: 'silent' }], { kind: 'instrument', data: keysData(inst) }); project.set({ tracks: [t] }); return [...midiFile(t)].some((b, i, a) => b === 0x99 && a[i + 1] === 38) }
is.deepEqual([channel(REAL_KIT), channel('Real Harp')], [true, false], 'channel 10 has the drums'); project.set({ tracks: [] })

// The page "Sounds" has the license texts of NOTICE.md: a person with the app does not see the repository.
const { LICENSES } = await vite.ssrLoadModule('/screens/Credits.tsx'), shown: string = (LICENSES ?? []).flat(2).join('\n'), notice = readFileSync(`${import.meta.dirname}/../NOTICE.md`, 'utf8').split('## Real instruments')[1]
is.deepEqual([...notice.matchAll(/^> (.+)$/gm)].map(m => m[1]).filter(l => !shown.includes(l)), [])
is.deepEqual([...new Set(notice.split('\n').filter(l => /CC BY|MIT/.test(l) && l.startsWith('- ')).flatMap(l => l.match(/https:[^\s),]+/g)!))].filter(l => !shown.includes(l)), ['https://github.com/sfzinstruments/jlearman.jRhodes3c'])

const { phone, open } = await vite.ssrLoadModule('/native.ts')
list = [{ name: REAL_KIT, credit: '' }]
await open(); await wait(120)
is.deepEqual(real.get().list, list, 'the lists know what the app has')

// A preview waits on the page, so the core stays free for other commands. Pause ends the wait.
const play = async (clip: string | null) => { sent.length = 0; const s = await phone.preview(clip); return [s, sent.map(c => c.cmd).join(' ')] }
slow = 2; is.deepEqual(await play('play:keys|Real Harp|||1,0,0.5'), [4, 'sounds.load sounds.load sounds.load live.preview'])
is.deepEqual(sent.filter(c => c.cmd === 'sounds.load').map(c => [c.name, c.again]), [['Real Harp', true], ['Real Harp', false], ['Real Harp', false]])
is.deepEqual(await play('play:keys|Saw|||1'), [4, 'live.preview'])
slow = 9; const late = phone.preview('play:drums|Real Drum Kit'); await wait(20); is.equal(await phone.preview(null), 4); is.equal(await late, undefined, 'the person stopped it')
fault = 'sound_full'; await is.rejects(phone.preview('play:keys|Real Harp')); fault = undefined

// A short load says nothing. A long one shows, until it ends. An instrument that is missing gets a word each time, but not when the page only starts again.
const live = (more: object) => { ui.set({ toast: null }); hears.live({ json: JSON.stringify({ position: 0, playing: false, recording: false, counting: 0, input: 0, left: 0, right: 0, tuner: {}, progress: 100, ...more }) }); return [ui.get().toast, real.get().loading] }
is.deepEqual(live({ missing: 3 }), [null, false])
is.deepEqual(live({ loading: 1, missing: 3 }), [null, false]); await wait(320)
is.deepEqual(live({ loading: 1, missing: 3 }), ['Loading real instruments', true]); is.deepEqual(live({ loading: 2, missing: 3 }), [null, true]); is.deepEqual(live({ missing: 3 }), [null, false])
is.match(live({ missing: 4 })[0], /did not load/); is.match(live({ missing: 5, full: true })[0], /too full/); is.equal(live({ missing: 5, full: true })[0], null)

await vite.close()
console.log('real ok')
process.exit(0)
