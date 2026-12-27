// A key must stop when the finger goes up, also when the track changed after the finger came down. Runs web/native.ts with a fake phone.
// From the main folder: node android/app/src/hostTest/touch.test.ts
import { strict as is } from 'node:assert'
import { tmpdir } from 'node:os'
import { createServer } from 'vite'

const queue: [number, number][] = [], short: [number, number][] = [], keys = new Set<number>()
let space = true
/** One block of sound, like `work` in native/core/src/audio.rs: first the queue, then the short way. */
const block = () => { for (const [note, vel] of [...queue.splice(0), ...short.splice(0)]) vel ? keys.add(note) : keys.delete(note) }
const fingers = { touch: (_: string, note: number, vel: number) => { if (space) short.push([note, vel]); return space } }
/** The commands come here through web/host.ts. */
const core = async (_: string, { body }: { body: string }) => { const c = JSON.parse(body); if (c.cmd === 'live.touch') queue.push([c.note, c.vel]); return { text: async () => '{"ok":true,"result":null,"state":{}}' } }
const store = new Map<string, string>()
const g = globalThis as any
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }
g.window = Object.assign(g, { __core: true, fetch: core, studioFingers: fingers, addEventListener() {} })

const vite = await createServer({ configLoader: 'runner', cacheDir: `${tmpdir()}/labband-touch`, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' })
try {
  const { project } = await vite.ssrLoadModule('/store.ts')
  const { newKeys, setData } = await vite.ssrLoadModule('/packs/beats/song.ts')
  const { phone } = await vite.ssrLoadModule('/native.ts')
  const rest = () => new Promise(r => setTimeout(r, 100))
  newKeys('Studio Grand')
  const track = project.get().tracks.at(-1).id, knob = (x: number) => { setData(track, { dials: [x, .5, .5, .5] }); phone.sync() }
  phone.sync(); await rest()

  phone.touch(track, 60, .8); block()
  is.deepEqual([...keys], [60], 'the key sounds')
  phone.touch(track, 60, 0); block()
  is.equal(keys.size, 0, 'the key stops')

  phone.touch(track, 60, .8); knob(.1); phone.touch(track, 60, 0); await rest(); block()
  is.equal(keys.size, 0, 'a knob turned while the key was down: the key hangs')

  // The other way round: down in the queue, so the up must not pass it.
  knob(.2); phone.touch(track, 62, .8); phone.touch(track, 62, 0)
  is.equal(short.length, 0, 'the up passes the down'); await rest(); block()
  is.equal(keys.size, 0, 'the key stops')

  // Two fingers on one key, and a knob between them: the first is on the short way, the second in the queue.
  phone.touch(track, 63, .8); knob(.3); phone.touch(track, 63, .8); phone.touch(track, 63, 0); phone.touch(track, 63, 0); await rest(); block()
  is.equal(keys.size, 0, 'two fingers on one key: the key hangs')

  phone.touch(track, 64, .8); block(); space = false; phone.touch(track, 64, 0); await rest(); block()
  is.equal(keys.size, 0, 'the short way is full: the up takes the queue')
  console.log('touches ok')
} finally { await vite.close() }
