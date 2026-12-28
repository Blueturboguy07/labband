// Report c74cc14d: "you have to do it two or three times before it works". An import that the person stopped must not take the files of the next one.
// The page is the real one. The phone is a small copy of Studio.kt and control.rs: one queue for the commands, a decoder beside it, and the folder `import`.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, hears: Record<string, (d: unknown) => void> = {}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), GONE = 'No such file or directory (os error 2)'
const files = new Set<string>(), clips = new Set<string>(), ends: number[][] = [], took = { copy: 5, decode: 40, sound: 20 }
/** The number of the core stays at 100 until its next work. */
let done = 0, made = 0, picked = 'song.mp3', now = '', last: Promise<unknown> = Promise.resolve()
const there = (file: string) => { if (!files.has(file)) throw GONE }
const core: Record<string, (v: any) => unknown> = {
  'bring.list': ({ file }) => { there(file); return { zip: false, files: [] } },
  'bring.sound': async ({ file, rate, whole }) => {
    there(file)
    if (!rate && !file.endsWith('.wav')) throw 'not_wav'
    done = 0; await wait(took.sound / 2); done = 50; await wait(took.sound / 2); done = 100
    files.delete(file); clips.add(`file-${++made}`)
    return { n: whole ? null : made, seconds: 180, stereo: true, tempo: 120, parts: [{ clip: `file-${made}`, at: 0, seconds: 180 }] }
  },
  'bring.end': v => { if (v.files) v.files.forEach((f: string) => files.delete(f)); else files.clear(); v.drop?.forEach((c: string) => clips.delete(c)); ends.push(v.of ?? []) },
}
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: ({ json }) => last = last.then(async () => {
    const v = JSON.parse(json)
    now = v.cmd + (v.rate ? ' raw' : '')
    try { return { reply: JSON.stringify({ ok: true, result: await core[v.cmd]?.(v) ?? null, state }) } } catch (e) { return { reply: JSON.stringify({ ok: false, error: e }) } } finally { now = '' }
  }),
  pickFiles: async () => { hears.picked?.({}); const file = `import/${++made}-${picked}`; files.add(file); await wait(took.copy); return { files: [{ file, name: picked }] } },
  decode: async ({ file }) => {
    if (!files.has(file)) throw Object.assign(new Error('The file is not here'), { code: 'not_found' })
    const raw = file.replace(/\w+$/, 'f32')
    files.add(raw); now = 'decode'; for (let i = 0; i < 4; i++) { hears.decoding?.({ file, part: i / 4 }); await wait(took.decode / 4) } now = ''; files.delete(file)
    return { file: raw, rate: 44100, channels: 2 }
  },
}
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ importFile, choose, cancel, finish, dropRow, move, working }, { say, faults }, { project }, { levels }] = await Promise.all(['/packs/move/bring.ts', '/device.ts', '/store.ts', '/engine.ts'].map(f => vite.ssrLoadModule(f)))
const until = async (what: string, f: () => unknown) => { for (let i = 0; i < 400; i++) { if (f()) return; await wait(5) } throw new Error(`never: ${what}`) }
const live = setInterval(() => { levels.done = done }, 5) // 30 times a second on a phone
const rows = () => move.get().songs.flatMap((s: { rows: { state: string; error?: string }[] }) => s.rows.map(r => r.error ?? r.state))
const calm = async (what: string) => { await wait(150); is.deepEqual([...files], [], `${what}: files stay on the phone`); is.equal(move.get().busy, false, what) }
const missed: string[] = []
const check = async (what: string, f: () => Promise<void>) => { try { await f() } catch (e) { missed.push(`${what}: ${(e as Error).message.split('\n')[0]}`) } }
/** The bar "Importing...", closed with its X while the phone decodes. */
const stopped = async () => { let open = true; const p = importFile(none, () => open).catch(none); await until('the decoder', () => now === 'decode'); open = false; return p }

await check('the same file again after the X', async () => {
  void stopped(); await until('the decoder', () => now === 'decode'); await wait(15)
  const c = await importFile(none, () => true).catch((e: unknown) => { throw new Error(`${say(e)} [${faults.at(-1)}]`) })
  await calm('again'); is.deepEqual([...clips], [c.clip], 'only the sound of the second import stays')
})
clips.clear()
await check('the import page while the stopped file ends', async () => {
  void stopped(); await until('the decoder', () => now === 'decode'); await wait(15)
  await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok'], `${rows()} [${faults.at(-1)}]`)
  cancel(); await calm('the page'); is.equal(clips.size, 0, 'a sound that nobody has')
})
cancel(); await wait(50); clips.clear()
await check('Stop Import while the core works, then the same file', async () => {
  await choose(); await until('the core', () => now === 'bring.sound raw')
  cancel(); await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok'], `rows "${rows()}" [${faults.at(-1)}]`)
  await calm('stop'); is.equal(clips.size, 1, 'the sound of the stopped import')
  // Each import forgets its own sketches: the numbers of the other one stay good.
  const was = ends.flat().length; cancel(); await wait(50); is.equal(ends.flat().length, was + 1)
})
cancel(); await wait(50); clips.clear()
await check('Stop Import while the phone still copies', async () => {
  took.copy = 60
  const p = choose(); await wait(20); cancel()
  is.equal(await p, false, 'a stopped import goes on'); await calm('copy'); is.deepEqual(rows(), [], 'the stopped import comes back')
})
took.copy = 5
cancel(); await wait(50); clips.clear()
await check('the songs keep their sounds', async () => {
  picked = 'a.wav'; await choose(); picked = 'b.wav'; await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok', 'ok'], `the first file ends the work of both: ${rows()}`)
  const [a, b] = move.get().songs[0].rows
  dropRow(move.get().songs[0].id, a)
  await finish(); await calm('finish')
  is.deepEqual([...clips], b.parts.map((p: { clip: string }) => p.clip)); is.equal(project.get().tracks[0].regions[0].clip, [...clips][0])
})
await check('the bar goes on and shows no end before the end', async () => {
  picked = 'song.mp3'; took.decode = 400; took.sound = 300
  const seen: [string, number][] = [], c = await importFile((p: number) => seen.push([now, p]), () => true)
  const of = (what: string) => seen.filter(s => s[0] === what).map(s => s[1]), text = JSON.stringify(seen.map(([a, b]) => `${a} ${b.toFixed(2)}`))
  is.ok(c && seen.every(([, p], i) => !i || p >= seen[i - 1][1]), text)
  is.ok(of('decode').length > 3 && of('decode')[1] > 0 && Math.max(...of('decode')) < .7 && Math.max(...of('bring.sound raw')) > .7, text)
})
clearInterval(live)
await vite.close()
is.deepEqual(missed, [])
console.log('two imports ok')
process.exit(0)
