// Report 23d032c7: with a Bluetooth headset the whole note editor shook while the song played. The play line stands in the middle, and the page moves from the clock: so each step of the clock must be even.
// A false phone with its own time sends the reports as Android does: blocks of 20 ms that come late and in groups, 30 reports a second, a page that is busy now and then.
import { strict as is } from 'node:assert'
import * as React from 'react'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, hears: Record<string, (d: unknown) => void> = {}
let frame: (at: number) => void = none, time = 1000, seed = 7
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
/** The core. `todo`: when its next blocks come (ms). `told`: the places in its reports against the time, for the mean. */
const core = { pos: 0, on: false, rec: false, count: 0, cycle: null as null | [number, number], jitter: 0, drift: 0, block: .02, last: 0, n: 0, from: 0, todo: [] as number[], rounds: 0, told: [] as [number, number][] }
const begin = () => { core.from = core.last = time; core.n = 0; core.todo = []; core.told = [] }
function blocks() {
  for (;;) {
    if (!core.todo.length) { core.n++; core.last = Math.max(core.last, core.from + core.n * core.block * 1000 / (1 + core.drift) + core.jitter * (rnd() < .15 ? 1.4 : rnd())); core.todo.push(core.last) }
    if (core.todo[0] > time) return
    core.todo.shift()
    if (!core.on) continue
    const was = core.pos
    core.pos += core.block
    if (core.count > 0) core.count = Math.max(0, core.count - core.block)
    else if (core.cycle && was < core.cycle[1] && core.pos >= core.cycle[1]) { core.pos -= core.cycle[1] - core.cycle[0]; core.rounds++ }
  }
}
const reply = JSON.stringify({ ok: true, result: null, state: { recording: false, monitor: false, notice: null, route: { name: '', headphones: true, bluetooth: true }, latency: { outMs: 0 } } })
const take = (c: any) => {
  blocks()
  if (c.cmd === 'session.set') { core.cycle = c.song.cycle; core.pos *= c.scale ?? 1 }
  if (c.cmd === 'transport.play') { Object.assign(core, { pos: c.at, on: true, rounds: 0 }); begin() }
  if (c.cmd === 'record.start') { Object.assign(core, { pos: c.at - c.lead, count: c.lead, on: true, rec: true, rounds: 0 }); begin() }
  if (c.cmd === 'transport.seek') late.push(() => { core.pos = c.at })
  if (/stop$/.test(c.cmd)) core.on = core.rec = false
}
/** The core takes a seek with its next block. */
const late: (() => void)[] = []
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }: { json: string }) => { take(JSON.parse(json)); return { reply } }, start: async () => ({ reply, mic: true }), volume: async () => ({ volume: 1 }) }
Object.assign(globalThis, { CapacitorCustomPlatform: { name: 'android', plugins: {} }, requestAnimationFrame: (f: () => void) => { frame = f; return 1 }, cancelAnimationFrame: () => { frame = none }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } } })
Object.assign(globalThis, events, { window: globalThis, devicePixelRatio: 3.136, innerWidth: 389, ResizeObserver: class { observe() {} disconnect() {} }, location: { hash: '' }, document: { ...events, hidden: false, querySelector: () => null }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none, removeItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [native, sound, store, { NoteEditor }] = await Promise.all(['/native.ts', '/engine.ts', '/store.ts', '/packs/beats/notes.tsx'].map(f => vite.ssrLoadModule(f))), { clock, edit, play, project, record, seek, stop, track } = store, { engine } = sound
sound.useSound(native.phone); await native.open()
performance.now = () => time
const wait = (ms = 5) => new Promise(r => setTimeout(r, ms))

type Row = { at: number; song: number }
/** The phone runs for some seconds. `hz`: its pictures. `busy`: from when to when (ms) the page does other work. Its reports wait, and then they all come at once. */
function run(seconds: number, { hz = 60, busy = null as null | [number, number], see = none } = {}) {
  const rows: Row[] = [], start = time, end = start + seconds * 1000, wake = busy ? start + busy[1] : 0, held = (t: number) => busy && t > start + busy[0] && t < wake ? wake : t
  let pic = start, report = start, waiting: [number, string][] = []
  while (time < end) {
    const nextPic = held(pic), come = waiting.length ? held(waiting[0][0]) : Infinity, next = Math.min(nextPic, report, come)
    time = Math.max(time, next)
    if (next === report) {
      if (late.length) late.splice(0).forEach(f => f())
      blocks(); core.told.push([time, core.pos])
      waiting.push([time + 1 + rnd() * 6, JSON.stringify({ position: core.pos, playing: core.on, recording: core.rec, counting: core.count, monitor: false, rounds: core.rounds, input: .3, left: 0, right: 0, tuner: {}, progress: 100 })])
      report += 1000 / 30
    } else if (next === come) { hears.live({ json: waiting.shift()![1] }); time += .2 }
    else { const at = busy && nextPic === wake ? wake : pic; time = at + rnd() * 6; frame(at); see(); rows.push({ at, song: clock.get() }); pic = at + 1000 / hz }
  }
  return rows
}
/** The steps of the line against the time of the pictures: how many go back, and the largest uneven one (ms). `long`: a round of the cycle. */
function steps(rows: Row[], long = 0) {
  let back = 0, most = 0, rounds = 0
  rows.slice(1).forEach((r, i) => { let d = (r.song - rows[i].song) * 1000; if (long && d < -long * 500) { d += long * 1000; rounds++ } if (d < -1e-6) back++; most = Math.max(most, Math.abs(d - (r.at - rows[i].at))) })
  return { back, most, rounds }
}
/** Behind the sound (ms), as the mean of the pictures. */
const behind = (rows: Row[], ideal: (at: number) => number) => rows.reduce((a, r) => a + (ideal(r.at) - r.song) * 1000, 0) / rows.length
const song = (more: { cycle?: boolean; cycleFrom?: number; cycleTo?: number; countInBars?: number } = {}) => { Object.assign(core, { jitter: 0, drift: 0, cycle: more.cycle ? [more.cycleFrom! * 2, more.cycleTo! * 2] : null }); seed = 7; project.set({ tempo: 120, beats: 4, note: 4, metronome: false, cycle: false, cycleFrom: 0, cycleTo: 1, countInBars: 0, transport: 'stopped', tracks: [track('t', 'keys', 1, [{ id: 'r', start: 0, dur: 64, wave: 'silent', notes: [{ t: 0, d: .5, m: 60, v: .8 }] }], { kind: 'instrument', data: { inst: 'Sine' } })], selectedTrack: 't', past: [], future: [], ...more }) }
const faults: string[] = [], check = async (name: string, test: () => unknown) => { try { await test() } catch (e) { faults.push(`${name}: ${(e as Error).message.split('\n')[0]}`) } await stop(); await wait() }
const even = (rows: Row[], most: number, long = 0) => { const s = steps(rows, long); is.ok(!s.back && s.most <= most, `${s.back} steps back, the largest uneven step ${s.most.toFixed(1)} ms, not ${most}`); return s }
const go = async (at = 2) => { clock.set(at); play(); await wait(); const t0 = time; return (t: number) => at + (t - t0) / 1000 * (1 + core.drift) }

for (const [jitter, most] of [[0, 1], [5, 1], [20, 2], [60, 4], [150, 8]]) for (const hz of [60, 30, 120]) await check(`jitter ${jitter} ms, ${hz} pictures`, async () => {
  song(); core.jitter = jitter; const ideal = await go(), rows = run(8, { hz }), told = core.told.slice(-90)
  even(rows, most * 60 / hz + (hz < 60 ? 1 : 0)); const b = behind(rows.slice(-3 * hz), ideal); const mean = told.reduce((a, [t, p]) => a + (ideal(t) - p) * 1000, 0) / 90; is.ok(Math.abs(b - mean) < 8 + jitter / 30, `${b.toFixed(1)} ms behind, the reports ${mean.toFixed(1)}`)
})
// The sound stands still for a moment, or the phone throws some of it away: 0.5 s later the line is right again, without a jump.
for (const cut of [-.3, -.12, .12, .3]) await check(`the sound moves by ${cut} s`, async () => {
  song(); core.jitter = 20; const ideal = await go(), before = run(3); even(before, 2); blocks(); core.pos += cut
  const slow = run(.6), after = run(2), want = behind(before.slice(-60), ideal)
  is.equal(steps([...before, ...slow, ...after]).back, 0, 'a step back'); even(after, 4); const b = behind(after.slice(0, 30), t => ideal(t) + cut) - want; is.ok(Math.abs(b) < 20, `0.6 s later ${b.toFixed(1)} ms wrong`)
  is.ok(steps(slow).most < 1000 / 60 * 3.1)
})
await check('a new place far away', async () => { song(); await go(); run(2); blocks(); core.pos += 9; run(.2); is.ok(Math.abs(clock.get() - core.pos) < .04, `${clock.get()}, not ${core.pos}`) })
await check('drift of 1 percent for 5 minutes', async () => { song(); Object.assign(core, { jitter: 20, drift: .01 }); const ideal = await go(), rows = run(300), b = behind(rows.slice(-120), ideal) - behind(rows.slice(60, 180), ideal); is.equal(steps(rows).back, 0); is.ok(Math.abs(b) < 4, `after 5 minutes ${b.toFixed(1)} ms more`) })
for (const [name, from, to, at] of [['a bar', 1, 2, 2], ['half a bar', 1, 1.5, 2], ['a bar, from before it', 1, 2, .5]] as const) for (const jitter of [0, 20, 60]) await check(`the cycle of ${name}, jitter ${jitter}`, async () => {
  song({ cycle: true, cycleFrom: from, cycleTo: to }); await wait(60); core.jitter = jitter; await go(at); const rows = run(60), long = (to - from) * 2, s = even(rows, jitter ? 5 : 2, long)
  is.ok(Math.abs(s.rounds - core.rounds) <= 1, `${s.rounds} rounds, not ${core.rounds}`); is.ok(rows.every(r => r.song < to * 2 && r.song >= Math.min(at, from * 2)), 'inside of the cycle')
})
// The core goes round only when it reaches the end from before it. A song that is at the end or behind it goes on, and the line goes with it: it does not stay in the cycle.
await check('Play a hair before the end of the cycle', async () => { song({ cycle: true, cycleFrom: 1, cycleTo: 2 }); await wait(60); await go(4 - 1e-9); core.pos = 4; const rows = run(3); even(rows, 2); is.ok(Math.abs(clock.get() - core.pos) < .05, `${clock.get()}, not ${core.pos}`) })
await check('a finger pulls the end of the cycle over the line', async () => {
  song({ cycle: true, cycleFrom: 0, cycleTo: 4 }); await wait(60); await go(); run(1); const to = clock.get() + .01; project.set({ cycleTo: to / 2 }); run(.05); is.ok(core.pos > to); core.cycle = [0, to]
  run(3); is.ok(Math.abs(clock.get() - core.pos) < .05, `${clock.get()}, not ${core.pos}`)
})
await check('the end of the cycle goes away from the line, and the core still went round at the old end', async () => {
  song({ cycle: true, cycleFrom: 1, cycleTo: 2 }); await wait(60); const begins = await go(); run(3.99 - begins(time)); project.set({ cycleTo: 2.5 }); run(.05); is.ok(core.pos < 2.1); core.cycle = [2, 5]
  const rows = run(1); is.ok(rows.every(r => r.song < 4.2), `the line was at ${Math.max(...rows.map(r => r.song))}`); is.ok(Math.abs(clock.get() - core.pos) < .05, `${clock.get()}, not ${core.pos}`)
})
for (const to of [20, 2.2, 3.3, 3.9]) await check(`a seek to ${to} s while it plays`, async () => {
  song(); core.jitter = 20; await go(); even(run(1.5), 2); seek(to); await wait(); const t0 = time, rows = run(3); is.ok(Math.abs(rows[0].song - to) < .02, `it begins at ${rows[0].song}`)
  even(rows, 4); const b = behind(rows.slice(-60), t => to + (t - t0) / 1000); is.ok(Math.abs(b - 12) < 30, `${b.toFixed(1)} ms behind`)
})
await check('a new tempo while it plays', async () => {
  song(); core.jitter = 20; await go(); run(2); const was = clock.get(); edit({ tempo: 100 }); is.ok(Math.abs(clock.get() - was * 1.2) < 1e-9); await wait(60); const rows = run(3); is.ok(Math.abs(rows[0].song - was * 1.2) < .03); even(rows, 4)
})
await check('pause, and play again', async () => { song(); core.jitter = 60; for (let i = 0; i < 4; i++) { const at = 2 + i, rows = (await go(at), run(.4 + i * .3)); is.ok(rows[0].song >= at && rows[0].song < at + .03); even(rows, 6); await stop() } })
for (const lead of [0, 1]) await check(`a recording${lead ? ' with a count-in' : ''}`, async () => {
  song({ countInBars: lead }); core.jitter = 20; clock.set(4); await record(); await wait(); const rows = run(5); is.ok(Math.abs(rows[0].song - 4 + lead * 2) < .03); even(rows, 3); is.equal(project.get().transport, 'recording')
  // A key that the person plays goes to this place of the song.
  is.ok(Math.abs(engine.heardAt(time - 200) - (clock.get() - .2)) < .03)
})
await check('a recording in the cycle', async () => { song({ cycle: true, cycleFrom: 2, cycleTo: 3 }); await wait(60); core.jitter = 20; clock.set(4); await record(); await wait(); is.ok(even(run(7), 4, 2).rounds >= 3) })
for (const long of [150, 400, 900, 5000]) await check(`the page is busy for ${long} ms`, async () => { song(); core.jitter = 20; const ideal = await go(), rows = run(5 + long / 1000, { busy: [2000, 2000 + long] }); even(rows, 4); const b = behind(rows.slice(-60), ideal); is.ok(Math.abs(b - 26) < 12, `${b.toFixed(1)} ms behind`) })

// The white line in the wave of a pad has its own clock. Its sound begins again each 1.5 s, or 8 times a second in a fast roll.
for (const [every, jitter] of [[1.5, 20], [1.5, 60], [1.5, 150], [.125, 0], [.125, 20], [.1, 0]]) await check(`the line of a pad, a hit each ${every} s, jitter ${jitter}`, () => {
  Object.assign(core, { jitter, drift: 0, cycle: null, on: true, rec: false, count: 0, pos: 0 }); seed = 7; time = 1000; begin()
  let pad: ReturnType<typeof native.padAt> = null, was = -1, next = time, back = 0, starts = 0
  for (const end = time + 20_000; time < end; time += 1000 / 60) {
    while (next <= time) { const now = time; time = next; blocks(); time = now; pad = native.padAt(pad, [38, core.pos % every / 2, .5, Math.floor(core.pos / every)], next); next += 1000 / 30 }
    const s = (pad.x + (time - pad.at) / 1000 * .5) * 2
    if (s < was - every / 3) starts++; else if (s < was) back++
    was = s
  }
  core.on = false; is.ok(!back && Math.abs(starts - 20 / every) < 2, `${back} steps back, ${starts} starts, not ${20 / every}`)
})

// The note editor itself. From the middle on the line stands still and the notes go. Small hooks draw the page one time; each ref gets its own element.
await check('the note editor', async () => {
  const inside = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE, after: (() => unknown)[] = [], ends: unknown[] = []
  song(); await go(0)
  const was = inside.H
  inside.H = { useRef: (v: unknown) => ({ current: v ?? { style: {}, clientWidth: 389, clientHeight: 600 } }), useState: (v: any) => [typeof v === 'function' ? v() : v, none], useMemo: (f: () => unknown) => f(), useEffect: none, useLayoutEffect: (f: () => unknown) => { after.push(f) }, useSyncExternalStore: (_: unknown, f: () => unknown) => f(), useCallback: (f: unknown) => f, useContext: () => null }
  let page: any
  try { page = NoteEditor({ t: project.get().tracks[0], low: 36, high: 84 }) } finally { inside.H = was }
  after.forEach(f => { const end = f(); if (end) ends.push(end) })
  const all = (e: any): any[] => Array.isArray(e) ? e.flatMap(all) : e?.props ? [e, ...all(e.props.children)] : [], x = (e: any) => +/translate3d\((-?[\d.]+)/.exec(e.props.ref.current.style.transform)![1]
  const list = all(page), head = list.find(e => e.props.className === 'bx-mhead'), notes = list.findLast(e => e.props.ref && all(e.props.children).some(n => /^note /.test(n.props['aria-label']))), seen: [number, number][] = []
  run(4, { see: () => seen.push([x(head), -x(notes)]) })
  const middle = seen.filter(([, n]) => n > 0), lines = middle.map(([h]) => h * 3.136)
  is.ok(seen.length - middle.length > 30 && middle.length > 120, 'first the line goes, then the notes')
  is.ok(Math.max(...lines) - Math.min(...lines) < .01, `the line shakes by ${(Math.max(...lines) - Math.min(...lines)).toFixed(2)} points of the screen`)
  is.ok(seen.every(([, n]) => Math.abs(n * 3.136 - Math.round(n * 3.136)) < .001), 'the notes stand between two points of the screen')
  is.ok(middle.slice(1).every(([, n], i) => n > middle[i][1]), 'the notes go back'); ends.forEach((f: any) => f())
})
await vite.close()
if (faults.length) { console.error(faults.join('\n')); process.exit(1) }
console.log('line ok')
process.exit()
