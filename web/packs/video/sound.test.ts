// The phone stops the sound of Video Mix. It plays a hidden song, so the project says nothing about it. From the main folder: node web/packs/video/sound.test.ts
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const state = { recording: false, monitor: false, notice: null as string | null, route: { name: '', headphones: true, bluetooth: false }, latency: { outMs: 10, usedMs: 40 } }, reply = (result: unknown) => JSON.stringify({ ok: true, result, state })
const dropped: string[] = [], asked: any[] = []
let take: object | null = null
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => { const v = JSON.parse(json); asked.push(v); return { reply: reply(v.cmd === 'record.stop' || v.cmd === 'take.recovered' ? take : v.cmd === 'file.read' ? { text: null } : v.cmd === 'clip.import' ? { clip: 'file-9', name: v.name, seconds: 5 } : null) } }, start: async () => ({ reply: reply(null), mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'ios', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }, { name: 'Camera', methods: [{ name: 'drop', rtype: 'promise' }] }],
  nativePromise: async (plugin: string, name: string, o: unknown) => plugin === 'Camera' ? void dropped.push(JSON.stringify(o)) : calls[name](o), nativeCallback: () => '1' }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [native, { useSound }, sounds, { tidy }, { ui }] = await Promise.all(['/native.ts', '/engine.ts', '/packs/video/sound.ts', '/keep.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))
useSound(native.phone)
await native.open()
let quiet = 0
const v = sounds.voice({ time: none, quiet: () => { quiet++ } }), m = { step: 'record', preset: null, track: null, volume: { video: .5, track: .5 }, take: null }
const pull = () => native.phone.state({ ...state, notice: 'headphones_removed', route: { ...state.route, headphones: false } })
const live = (playing: boolean) => native.phone.heard({ playing, position: 1, input: .1, left: 0, right: 0, progress: 0, counting: 0, rounds: 0, tuner: {} })
await v.enter()
pull(); is.equal(quiet, 0, 'the camera page has nothing to end')
await v.record(m)
pull(); is.equal(quiet, 1, 'the headphones come out: the take ends')
await v.stop(true)
v.song({ ...m, take: { clip: 'take-1', seconds: 5 } }); v.play(); await wait(300)
live(true); is.equal(quiet, 1)
live(false); is.equal(quiet, 2, 'the edit page hears that the sound stopped')
v.leave()

// The hidden song: the region of the track begins at the chosen second, and the take stays at 0. A silent film has an empty track with a cycle as long as the film.
const mix = { ...m, take: { clip: 'take-1', seconds: 12 }, track: { name: 'song', clip: 'file-1', seconds: 60, from: 41.5 } }, regions = (x: object) => sounds.songOf(x, 'stopped').tracks.map((t: any) => t.regions.map((r: any) => [r.clip, r.start, r.offset, r.dur]))
is.deepEqual(regions(mix), [[['take-1', 0, 0, 12]], [['file-1', 0, 41.5, 18.5]]])
is.deepEqual(regions({ ...mix, take: null, track: { ...mix.track, seconds: 600, from: 200 } }), [[], [['file-1', 0, 200, 180]]], 'at most 3:00')
const silent = { ...mix, take: { clip: null, seconds: 12 }, track: null }; is.deepEqual(regions(silent), [[]]); is.deepEqual([sounds.songOf(silent, 'stopped').cycle, sounds.songOf(silent, 'stopped').cycleTo], [true, 6])

// The sound of a film comes in from the folder of the films, and at the end only this sound goes, by its name. The folder `import` and `bring.end` belong to the import of songs, which can be at work at the same time.
asked.length = 0
const { clip } = await v.bring({ path: '/project/video/a.f32', rate: 44100, channels: 2 }, 'beach'); await v.forget([clip])
is.deepEqual(asked.filter(a => a.cmd !== 'session.set'), [{ cmd: 'clip.import', path: '/project/video/a.f32', name: 'beach', rate: 44100, channels: 2 }, { cmd: 'clip.drop', clips: ['file-9'] }])

// The app closed on the edit page: the next start deletes its film and video. An open Video Mix keeps its new one.
ui.set({ slot: 'videoMix' }); await tidy(); await wait(20); is.deepEqual(dropped, [])
ui.set({ slot: null }); await tidy(); await wait(20); is.deepEqual(dropped, ['{}'], 'all films are gone')
// The clean-up comes 8 s after the start. A take that just ended has no name in the song until the edit page: it stays. Without Video Mix, a take of Video Mix belongs to nobody.
const gone = () => asked.filter(a => a.cmd === 'clip.drop').flatMap(a => a.clips)
ui.set({ slot: 'videoMix' }); await v.enter(); await v.record(m); take = { clip: 'take-7', track: 'video-mix', at: 0, seconds: 3, firstMs: 1 }
is.equal((await v.stop(true)).clip, 'take-7'); asked.length = 0
await tidy(); is.deepEqual(gone(), [], 'the new take stays')
v.leave(); ui.set({ slot: null }); asked.length = 0; await tidy(); is.deepEqual(gone(), ['take-7'], 'the take of a Video Mix that is gone')
await vite.close()
console.log('sound of video mix ok')
process.exit(0)
