// Report 67390d0a: "why your app freeze for some minutes". Two waits at the start: for publik on a weak connection, and for the files of the whole Library.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }
const files = new Map<string, string>(), asked: any[] = []
let open = 0, most = 0
/** The answer of publik for each question, and after how many ms it comes. */
let wallet: (() => Promise<object>) = async () => ({}), install: object | null = null
const at = (ms: number, status: number, data: object) => async () => { await wait(ms); return { status, data, headers: {}, url: '' } }
const calls: Record<string, Record<string, (o: any) => Promise<unknown>>> = {
  Studio: { command: async ({ json }) => {
    const v = JSON.parse(json); asked.push(v); most = Math.max(most, ++open); await wait(1); open--
    if (v.cmd === 'file.write') { if (v.text == null) files.delete(v.name); else files.set(v.name, v.text) }
    return { reply: JSON.stringify({ ok: true, result: v.cmd === 'file.read' ? { text: files.get(v.name) ?? null } : null, state }) }
  } },
  Camera: { drop: async () => {} },
  Publik: { read: async ({ name }) => ({ value: name === 'install' ? install && JSON.stringify(install) : '0' }), write: async ({ name, value }) => { if (name === 'install') install = JSON.parse(value) }, signIn: async () => ({ done: true }), about: async () => ({ name: 'a phone' }) },
  CapacitorHttp: { request: async ({ url }) => url.endsWith('/wallet') ? wallet() : { status: 200, data: {} } },
}
Object.assign(globalThis, events, { window: globalThis, innerWidth: 360, location: { hash: '' }, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: Object.entries(calls).map(([name, all]) => ({ name, methods: [...Object.keys(all).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] })),
  nativePromise: (plugin: string, name: string, o: unknown) => calls[plugin][name](o), nativeCallback: () => '1' },
  document: { ...events, hidden: false, documentElement: {}, querySelector: () => null }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ ensureSignedIn }, keep, { shelf, ui, project }] = await Promise.all(['/publik.ts', '/keep.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))

// ---- the sign-in ----
const me = { key: 'pk_test', installId: 'i', embedUrl: null, claimed: true }, no = { error: { type: 'x', message: 'The key does not count.' } }
/** Starts the app. Answers the time (ms) until it opens, or the text that the person reads first. */
const begin = async (claimed: boolean, answer: typeof wallet) => { install = { ...me, claimed }; wallet = answer; const t = Date.now(); return Promise.race([ensureSignedIn((s: { text: string }) => new Promise(() => { said(s.text) })).then(() => Date.now() - t), new Promise<string>(r => { said = r })]) }
let said: (text: string) => void = none
is.ok(await begin(true, at(20, 200, { claim_state: 'claimed' })) < 1000, 'a quick answer opens at once')
const took = await begin(true, at(3_000, 200, { claim_state: 'claimed' })); is.ok(took > 1_500 && took < 2_700, `a phone that signed in before waits 2 s and not for the answer: ${took}`)
await wait(1_300); is.deepEqual(install, me)
// The late answer counts for the next start, and only for the same sign-in.
is.equal(typeof await begin(true, at(2_300, 401, no)), 'number'); is.deepEqual(install, me); await wait(500); is.equal(install, null, 'the next start asks')
is.equal(typeof await begin(true, at(2_300, 200, { claim_state: 'unclaimed' })), 'number'); await wait(500); is.deepEqual(install, { ...me, claimed: false })
is.equal(typeof await begin(true, at(2_300, 401, no)), 'number'); install = { ...me, key: 'pk_new' }; await wait(500); is.deepEqual(install, { ...me, key: 'pk_new' }, 'a newer sign-in stays')
is.equal(typeof await begin(true, async () => { await wait(2_300); throw new Error('no connection') }), 'number'); await wait(500); is.deepEqual(install, me, 'no answer changes nothing')
// Without an earlier sign-in the page waits as before, and a quick "no" asks the person.
is.match(String(await begin(false, at(2_500, 200, { claim_state: 'unclaimed' }))), /Tap Sign in with publik/)
is.match(String(await begin(true, at(20, 200, { claim_state: 'unclaimed' }))), /Tap Sign in with publik/)

// ---- the sounds that nobody uses ----
const song = (n: number) => ({ id: `p${n}`, name: `Song ${n}`, date: 1, made: 1, revs: [1, 2, 3, 4, 5].map(r => ({ id: `${n}x${r}`, date: 1 })), tracks: 1, seconds: 5, tempo: 120, key: '-' })
const songs = Array.from({ length: 12 }, (_, n) => song(n)), take = (id: string) => `take-${[...id].map(c => c.charCodeAt(0).toString(16)).join('')}-1`
files.set('library.json', JSON.stringify(songs)); files.set('session.json', '{"x":"file-a1-1"}'); files.set('shelf.json', '{"x":"file-b2-2"}')
for (const s of songs) for (const r of s.revs) files.set(`song-${r.id}.json`, JSON.stringify({ tracks: [{ clip: take(r.id) }], tempo: 120 }))
await keep.start(); await wait(50); asked.length = most = 0
await keep.tidy()
const clean = () => asked.filter(a => a.cmd === 'clip.clean').map(a => a.keep.sort())
is.deepEqual(clean(), [['file-a1-1', 'file-b2-2', ...songs.flatMap(s => s.revs.map(r => take(r.id)))].sort()], 'every sound of every version stays')
is.ok(most <= 2, `Play waits for one file, not for the Library: ${most} at once`)
// A song that comes in while the files are read keeps its sounds too.
asked.length = 0; const end = keep.tidy(); await wait(20); await keep.duplicateProject('p3'); await end
is.equal(new Set(asked.filter(a => a.cmd === 'file.read' && a.name.startsWith('song-')).map(a => a.name)).size, 61, 'the new song is read too'); is.equal(clean().length, 1)
// A song goes for good while the files are read. An own kit, the copied region and the undo steps still have sounds of it.
asked.length = 0; const last = keep.tidy(); await wait(5)
shelf.set({ extra: { kits: [{ pads: [{ clip: take('11x1') }] }] } }); ui.set({ clip: { clip: take('11x2') } })
project.set({ past: [{ tracks: [{ clip: take('11x3') }] }], future: [{ tracks: [{ clip: take('11x4') }] }] }); await keep.deleteForever('p11'); await last
is.deepEqual(clean()[0].filter((c: string) => songs[11].revs.some(r => take(r.id) === c)), [1, 2, 3, 4].map(r => take(`11x${r}`)), 'what the person still has stays')
// A file that does not open: nothing goes.
files.delete('song-7x3.json'); asked.length = 0; await keep.tidy(); is.deepEqual(clean(), [], 'an unknown file: nothing is deleted')
await vite.close()
console.log('slow start ok')
process.exit()
