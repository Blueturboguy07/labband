// Two exports at the same time: each file has its own song, track, name and format.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }, reply = (result: unknown) => JSON.stringify({ ok: true, result, state })
/** The core of the test does one command after the other, and an export takes 200 ms. It exports the song that it has. */
let queue: Promise<unknown> = Promise.resolve(), has = '', broken = 0, renders = 0
const heards: number[][] = [], stops: number[][] = [], files: string[] = [], songs: string[] = [], beats: Record<string, number[]> = {}, kept = new Map<string, string>()
const work = async (json: string) => {
  const v = JSON.parse(json)
  if (v.cmd === 'session.set') { has = v.song.tracks.map((t: { id: string }) => t.id).join(); songs.push(has); heards.push([v.song.heard, v.song.end]); stops.push([Math.max(0, ...v.song.tracks.flatMap((t: { audio: { at: number; dur: number }[] }) => t.audio.map(a => Math.round((a.at + a.dur) * 1e3) / 1e3))), Math.max(0, ...v.song.tracks.flatMap((t: { hits: number[][] }) => t.hits.map(h => h[0] + h[1])))]); beats[has] = v.song.tracks.flatMap((t: { hits: number[][] }) => t.hits.map(h => h[0])) }
  if (v.cmd === 'file.write') { kept.set(v.name, v.text); return reply({ path: v.name }) }
  if (v.cmd === 'file.read') return reply({ text: kept.get(v.name) ?? null })
  if (v.cmd !== 'export.render') return reply(null)
  renders++
  await wait(200)
  if (broken && broken--) return JSON.stringify({ ok: false, error: 'encode_failed' })
  return reply({ path: `${has}/${v.track ?? 'all'}/${v.name}.${v.format}` })
}
/** The events of the phone. */
const hear: Record<string, (d: unknown) => void> = {}
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: ({ json }: { json: string }) => { const done = queue.then(() => work(json)); queue = done; return done.then(reply => ({ reply })) },
  share: async ({ path, m4a }: { path: string; m4a?: boolean }) => { files.push(path + (m4a ? ' as m4a' : '')) }, start: async () => ({ reply: reply(null), mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, __: string, o: { eventName: string }, f: (d: unknown) => void) => { hear[o.eventName] = f; return '1' } }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ heardEnd, project, songEnd, track, ui }, native, { engine, stage, useSound }, keep, midi] = await Promise.all(['/store.ts', '/native.ts', '/engine.ts', '/keep.ts', '/midi.ts'].map(f => vite.ssrLoadModule(f)))
useSound(native.phone)
await native.open()
const open = (...ids: string[]) => project.set({ tracks: ids.map(id => track(id, id, 1, [])) }), made = () => files.splice(0)
open('v', 'd')

await Promise.all([engine.share('Vocals', 'wav', 'v'), engine.share('Drums', 'mp3', 'd')])
is.deepEqual(made(), ['v,d/v/Vocals.wav', 'v,d/d/Drums.mp3'], 'another track and format gives another file')

renders = 0
await Promise.all([engine.share('Song', 'm4a'), engine.share('Song', 'm4a'), engine.share('Song', 'wav'), engine.share('Song', 'm4a'), engine.share('Song', 'wav')])
is.deepEqual(made(), ['v,d/all/Song.wav as m4a', 'v,d/all/Song.wav'], 'the same request twice gives one file')
is.equal(renders, 2)
await engine.share('Song', 'wav')
is.equal(made().length, 1, 'later the same request makes a new file')

broken = 1
const [one, two] = await Promise.allSettled([engine.share('Vocals', 'wav', 'v'), engine.share('Drums', 'mp3', 'd')])
is.deepEqual([one.status, two.status, made()], ['rejected', 'fulfilled', ['v,d/d/Drums.mp3']], 'a failed export does not block the next one')

// Another project opens while the second export waits. Then the phone plays the open project again.
const first = engine.share('Vocals', 'wav', 'v'), second = engine.share('Song', 'mp3')
open('other')
await wait(80)
const third = engine.share('Song', 'mp3')
await Promise.all([first, second, third]); await wait(80)
is.deepEqual(made(), ['v,d/v/Vocals.wav', 'v,d/all/Song.mp3', 'other/all/Song.mp3'], 'each file has the song of its tap')
is.equal(has, 'other')
// The same with a tool that closes: its song is gone, the project is back.
stage({ ...project.get(), tracks: [track('stem0', 'Vocals', 1, []), track('stem1', 'Drums', 1, [])] })
const stems = [engine.share('Vocals', 'wav', 'stem0'), engine.share('Drums', 'mp3', 'stem1')]
stage(null)
await Promise.all(stems); await wait(80)
is.deepEqual(made(), ['stem0,stem1/stem0/Vocals.wav', 'stem0,stem1/stem1/Drums.mp3'])
is.equal(has, 'other', 'the phone has the open project again')

// A recording that started in between goes on: no other song comes into the core.
const late = [engine.share('Song', 'wav'), engine.share('Song', 'mp3')], held = is.rejects(late[1], /recording/), sent = songs.length
await wait(50); open('third'); project.set({ transport: 'recording' })
await late[0]; await held
is.deepEqual(made(), ['other/all/Song.wav'])
is.ok(!songs.slice(sent).includes('other'))
project.set({ transport: 'stopped' })

// Reports da96ce86 and f1cfb398: nobody found an exported file. Android writes a copy into Downloads, and the page says so when the share sheet is closed.
const says = (fault: string) => { ui.set({ toast: null }); hear.saved({ fault }); return ui.get().toast }
is.deepEqual(['', 'files_denied', 'disk_full'].map(says), ['File saved to Downloads', 'Allow storage in the phone settings to save files to Downloads', 'The phone is full. Free some space and try again'])

// The mix of a saved project goes out from its page in the Library. As in BandLab the person stays there, and the song that is open and not saved stays open.
open('old'); await keep.saveProject('Old song')
open('old', 'more'); await keep.saveProject('Old song')
const [saved] = keep.library.get(), older = saved.revs[1].id
keep.newProject(); open('mine'); ui.set({ screen: 'create', slot: 'library' }); made()
const before = project.get(), out = [keep.exportSaved(saved.id, undefined, 'wav'), keep.exportSaved(saved.id, older, 'm4a')]
await Promise.all(out); await wait(80)
is.deepEqual(made().sort(), ['old,more/all/Old song.wav', 'old/all/Old song.wav as m4a'], 'the newest version, and an older one')
is.deepEqual([project.get() === before, ui.get().screen, ui.get().slot, has], [true, 'create', 'library', 'mine'])
is.deepEqual(['', 'disk_full'].map(says), ['Audio saved', 'The phone is full. Free some space and try again'], 'the words of BandLab, only for a file that is there')
await midi.exportMidi(project.get().tracks[0])
is.equal(says(''), 'File saved to Downloads', 'the next file is no mix')
await is.rejects(keep.exportSaved('gone', undefined, 'wav'), /song_gone/)
// The notes and beats of the saved song keep its own tempo, also when a song with another tempo is open.
const keysAt = (tempo: number, id: string) => { keep.newProject(); project.set({ tempo, tracks: [track(id, id, 1, [{ id: 'r', name: 'r', start: 0, dur: 8, len: 8, notes: [0, 1, 2, 3].map(t => ({ t, d: 1, m: 60, v: 1 })) }], { kind: 'instrument', data: {} })] }) }
keysAt(120, 'slow'); await keep.saveProject('Slow song'); keysAt(150, 'fast')
await keep.exportSaved(keep.library.get().find((s: { name: string }) => s.name === 'Slow song').id, undefined, 'wav')
is.deepEqual(beats.slow, [0, .5, 1, 1.5], 'a beat at 120 has half a second')

// Report 3aed7f46: a muted track that goes on after the others does not make the file of the mix longer. One track alone has the length of the song, as before.
const long = (id: string, dur: number, more = {}) => track(id, id, 1, [{ id: `r${id}`, start: 0, dur, wave: 'silent' }], more), ends = (...tracks: unknown[]) => { const s = { ...project.get(), tempo: 120, tracks }; return [heardEnd(s), songEnd(s)] }
is.deepEqual(ends(long('a', 90), long('b', 200)), [200, 200])
is.deepEqual(ends(long('a', 90), long('b', 200, { muted: true })), [90, 200])
is.deepEqual(ends(long('a', 90, { solo: true }), long('b', 200)), [90, 200], 'another track is solo')
is.deepEqual(ends(long('a', 90, { muted: true, solo: true }), long('b', 200), long('c', 60, { solo: true })), [60, 200])
is.deepEqual(ends(long('a', 90, { muted: true }), long('b', 200, { muted: true })), [200, 200], 'all are silent: as before')
is.deepEqual(ends(long('a', 90), { ...long('b', 200, { muted: true }), regions: [{ id: 'x', start: 0, dur: 2, loop: 100, wave: 'beat' }] }), [90, 200])
keep.newProject(); project.set({ tempo: 120, tracks: [long('a', 90), long('b', 200, { muted: true })] }); heards.length = 0
await engine.share('Mix', 'wav')
is.deepEqual(heards.at(-1), [90, 200], 'the core gets the end of the mix and the end of the song')
// A loop "until next" with nothing after it goes on to minute 15 in the Studio. In the file it ends with the last other sound: 5 copies of 4 s, one of 2 s, and 11 bars of the beat.
const pair = [long('a', 22), track('c', 'c', 1, [{ id: 'rc', start: 0, dur: 4, len: 4, offset: 0, clip: 'take-1-1', loop: -1, wave: 'silent' }]), track('d', 'd', 1, [{ id: 'rd', start: 0, dur: 2, wave: 'beat', loop: -1, notes: [{ id: 1, m: 60, t: 0, d: 1, v: 1 }] }], { kind: 'instrument' })]
/** The end of the last sound and of the last note in the song that the core exported. */
const ofFile = async (name: string, id?: string) => { stops.length = 0; await engine.share(name, 'wav', id); await new Promise(r => setTimeout(r, 50)); is.deepEqual(stops.at(-1), [900, 898.5], 'after it, the core has the open song again'); return stops.at(-2) }
project.set({ tempo: 120, tracks: [...pair, long('b', 200, { muted: true })] })
is.deepEqual(await ofFile('Loop'), [22, 20.5], 'the mix ends with the last other sound that a person can hear')
is.deepEqual(await ofFile('Loop track', 'c'), [200, 198.5], 'one track alone ends with the song')
project.set({ tracks: [long('a', 90), long('b', 200, { muted: true })] })
await keep.saveProject('Muted end')
is.equal(keep.library.get().find((s: { name: string }) => s.name === 'Muted end').seconds, 90, 'the Library shows the length of the file')

await vite.close()
console.log('exports ok')
process.exit(0)
