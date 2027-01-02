// The own picture of the person (report 87ffe074): it shows at once in three places, stays after a restart, and another sign-in never sees it.
import { strict as is } from 'node:assert'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, files = new Map<string, string>(), secret = new Map<string, string>(), asked: string[] = []
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }
let full = false
const calls: Record<string, Record<string, (o: any) => Promise<unknown>>> = {
  Studio: { command: async ({ json }) => {
    const v = JSON.parse(json)
    if (v.cmd === 'file.write') { if (v.text === null) files.delete(v.name); else if (full) return { reply: '{"ok":false,"error":"full"}' }; else files.set(v.name, v.text) }
    return { reply: JSON.stringify({ ok: true, result: v.cmd === 'file.read' ? { text: files.get(v.name) ?? null } : null, state }) }
  } },
  Publik: { read: async ({ name }) => ({ value: secret.get(name) ?? null }), write: async ({ name, value }) => { if (value === null) secret.delete(name); else secret.set(name, value) } },
  CapacitorHttp: { request: async o => { asked.push(o.url); throw new Error('no connection') } },
  Camera: { drop: async () => {} },
}
Object.assign(globalThis, events, { window: globalThis, innerWidth: 390, innerHeight: 844, location: { hash: '' }, document: { ...events, hidden: false, documentElement: {}, querySelector: () => null }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none },
  CapacitorCustomPlatform: { name: 'ios', plugins: {} }, Capacitor: { PluginHeaders: Object.entries(calls).map(([name, all]) => ({ name, methods: [...Object.keys(all).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] })), nativePromise: (plugin: string, name: string, o: unknown) => calls[plugin][name](o), nativeCallback: () => '1' } })
console.warn = none
createRequire(import.meta.url)('react').useSyncExternalStore = (_: unknown, get: () => unknown) => get()
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
const [{ me, openMe, keepMe }, keep, { Library }, { tx }, { signOut }] = await Promise.all(['/me.ts', '/keep.ts', '/packs/tools/library.tsx', '/packs/tools/parts.tsx', '/publik.ts'].map(f => vite.ssrLoadModule(f)))

const A = 'data:image/jpeg;base64,AAAA', B = 'data:image/jpeg;base64,BBBB'
const signIn = (name: string) => secret.set('install', JSON.stringify({ key: `pk_${name}`, installId: name, embedUrl: null, claimed: true }))
const restart = async () => { me.set({ picture: null }); await openMe() }
/** What the Library, the page of a song and My Profile show of the person. */
const faces = () => ['', 'project', 'me'].map(page => { tx.reset({ page, id: 's' }); const html = renderToStaticMarkup(createElement(Library, { close: none } as never)); return /base64,(\w)/.exec(html)?.[1] ?? (html.includes('linear-gradient(160deg') ? '-' : '?') }).join('')
const off = () => { tx.reset({ page: 'me' }); return renderToStaticMarkup(createElement(Library, { close: none } as never)).includes('Remove picture') }

files.set('library.json', JSON.stringify([{ id: 's', name: 'Song', date: 1, made: 1, revs: [{ id: 'r', date: 1 }], tracks: 0, seconds: 1, tempo: 120, key: '-' }])); files.set('song-r.json', '{"tracks":[],"tempo":120}')
signIn('a'); await keep.start()
is.equal(faces(), '---'); is.equal(off(), false)
await keepMe(A); is.equal(faces(), 'AAA', 'at once, in each place'); is.equal(off(), true)
await restart(); is.equal(faces(), 'AAA', 'after a restart')
await keep.tidy(); await restart(); is.equal(faces(), 'AAA', 'the clean-up of the sounds leaves it')
full = true; await is.rejects(keepMe(B)); is.equal(faces(), 'AAA', 'a full phone keeps the old one'); full = false; await restart(); is.equal(faces(), 'AAA')
await keepMe(null); is.equal(faces(), '---'); is.equal(files.has('me.json'), false); await restart(); is.equal(faces(), '---', 'Remove picture')

// Another person. Also when the app stopped between the sign-out and the delete.
await keepMe(A); await signOut(); await restart(); is.equal(faces(), '---', 'nobody is signed in')
signIn('b'); await restart(); is.equal(files.has('me.json'), true); is.equal(faces(), '---', 'the picture of a stays hidden')
await keepMe(B); is.equal(faces(), 'BBB'); is.doesNotMatch(files.get('me.json')!, /AAAA/, 'the picture of a is gone')

for (const bad of ['', '{', 'null', '7', '[]', '{"of":"b"}', '{"of":"b","picture":7}', '{"of":"b","picture":"https://example.com/x.jpg"}', '{"of":"b","picture":"data:image/jpeg;base64,AA) red, url(x"}']) { files.set('me.json', bad); await restart(); is.equal(faces(), '---', `a damaged file: ${bad}`) }
is.deepEqual(asked, [], 'nothing goes out')
await vite.close()
console.log('me ok')
process.exit(0)
