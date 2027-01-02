// Report b0cc6d58: "the audio splitter often runs way too fast or way too slow". The button to the Studio stretched the parts to the measured tempo.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

/** The Splitter of the core: each split has a number, a part takes one step, and another number has no split. */
let serial = 0, job: { id: number; part: number; names: string[] } | null = null, broken = false
const asked: string[] = []
let awake: boolean | undefined
const core = (v: any) => {
  asked.push(v.cmd + (v.id ?? v.clips ?? ''))
  if (v.cmd === 'split.start') { job = { id: ++serial, part: 0, names: v.stems }; return { part: 0, id: serial } }
  if (v.cmd === 'split.stop') { if (job?.id === v.id) job = null; return null }
  if (v.cmd !== 'split.step') return null
  if (!job || job.id !== v.id) throw new Error('no_split')
  if (broken) { job = null; throw new Error('split_failed') }
  job.part += .25
  return job.part < 1 ? { part: job.part, left: job.part < .5 ? null : 200 * (1 - job.part), engine: 'nets' } : { part: 1, seconds: 30, engine: 'nets', clips: job.names.map(n => `file-${v.id}-${n}`) }
}
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }
const command = async ({ json }: { json: string }) => { try { return { reply: JSON.stringify({ ok: true, result: core(JSON.parse(json)), state }) } } catch (e) { return { reply: JSON.stringify({ ok: false, error: (e as Error).message }) } } }
const none = () => {}, events = { addEventListener: none, removeEventListener: none }, store = { getItem: () => null, setItem: none, removeItem: none }
Object.assign(globalThis, events, { CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: { PluginHeaders: [{ name: 'Studio', methods: ['command', 'turn'].map(name => ({ name, rtype: 'promise' })) }], nativePromise: async (_: string, name: string, o: any) => name === 'turn' ? void (awake = o.awake) : command(o) }, window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: store, sessionStorage: store })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ project, track, undo }, { songOfParts, takeApart, timeLeft }, { phone }, { say }, { addPage, watchTurn, SPLITTING }, { useSound }] = await Promise.all(['/store.ts', '/packs/tools/split.tsx', '/native.ts', '/device.ts', '/wide.ts', '/engine.ts'].map(f => vite.ssrLoadModule(f)))

/** Two parts of 30 s of the file, played at this speed. */
const parts = (speed: number) => ['Vocals', 'Others'].map((name, i) => track(`t${i}`, name, i, [{ id: `r${i}`, start: 0, dur: 30 / speed, len: 30, offset: 0, clip: `c${i}`, wave: 'silent', speed }]))
for (const [tempo, speed] of [[140, 1], [90, 1], [120, 1], [70, .5], [200, 1.6], [0, 1]]) {
  songOfParts(tempo, parts(speed))
  const p = project.get(), name = `${tempo} BPM at ${speed}x`
  is.equal(p.tempo, tempo || 120, name)
  is.deepEqual(p.tracks.map((t: any) => [t.regions[0].start, t.regions[0].dur, t.regions[0].speed]), [[0, 30 / speed, speed], [0, 30 / speed, speed]], `${name}: the parts keep their speed`)
  is.equal(p.selectedTrack, 't0', name)
  undo(); is.equal(project.get().tracks.length, 0, `${name}: one step back is the empty song`)
}

// Report ea4c1b6f: the work runs on a thread of its own. The page asks for its state, and the core says how long it takes.
is.deepEqual([undefined, .1, 59.9, 60, 89, 91, 200].map(s => timeLeft(s)), ['', 'Less than a minute remaining', 'Less than a minute remaining', 'About 1 minute remaining', 'About 1 minute remaining', 'About 2 minutes remaining', 'About 3 minutes remaining'])
const seen: [number, number | undefined][] = [], two = ['Vocals', 'Others'], split = (tell: (part: number, left?: number) => void, alive: () => boolean) => phone.split('c', { from: 0, to: 30 }, two, tell, alive)
const { details } = await vite.ssrLoadModule('/report.ts'), told = () => details().split('\n').find((l: string) => l.startsWith('Splitter'))
is.equal(told(), undefined)
is.deepEqual(await split((p, l) => seen.push([p, l]), () => true), { clips: ['file-1-Vocals', 'file-1-Others'], seconds: 30 })
is.deepEqual(seen, [[.25, undefined], [.5, 100], [.75, 50], [1, undefined]], 'the page knows the time after the core measured it')
is.equal(told(), 'Splitter: nets, 2 tracks, 30 s of sound in 0 s', 'a bug report names the engine and the time')
// Cancel, and a second split at once: the first one ends, and it does not stop the second one.
let alive = true
const first = split(() => { alive = false }, () => alive).catch((e: Error) => e.message)
await new Promise(r => setTimeout(r, 20))
const second = split(none, () => true)
is.equal(await first, 'stopped'); is.equal(told(), 'Splitter: nets, 2 tracks, stopped after 0 s'); is.deepEqual((await second).clips, ['file-3-Vocals', 'file-3-Others'])
is.ok(asked.includes('split.stop2') && !asked.includes('split.stop3'))
// Cancel while the page says "Saving": the tracks are ready, and nobody has them. Their files go.
useSound(phone); let over = false
is.equal(await takeApart('c', { from: 0, to: 30 }, 0, (w: { step: number }) => { if (w.step === 3) over = true }, () => !over).catch((e: Error) => e.message), 'stopped')
await new Promise(r => setTimeout(r, 20))
is.ok(asked.includes('clip.dropfile-4-Vocals,file-4-Others'), 'no files stay')
// The screen stays on while a split runs, and not for the whole time that its page is open.
Object.assign(globalThis, { ResizeObserver: class { observe() {} }, innerWidth: 360, screen: { width: 360, height: 740 } }); Object.assign(document, { documentElement: { clientWidth: 360, clientHeight: 740 } })
const turned = async () => { await new Promise(r => setTimeout(r, 10)); return awake }
watchTurn(() => ({ screen: 'create', slot: 'splitter', trackView: null, sheet: null }), [])
is.equal(await turned(), false, 'the page is open')
const end = addPage(SPLITTING); is.equal(await turned(), true, 'a split runs'); end(); is.equal(await turned(), false, 'the split is over')
broken = true
is.equal(await split(none, () => true).catch(say), 'The split did not work. Try again')
is.match(told(), /2 tracks, failed after 0 s/)
// The phone got full at the end of a file: the core has no number for it then, only these words.
for (const full of ['disk_full', 'No space left on device (os error 28)', 'no storage space']) is.equal(say(new Error(full)), 'The phone is full. Free some space and try again')
await vite.close(); console.log('split ok'); process.exit()
