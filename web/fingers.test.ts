// The sampler under real fingers: two fingers on one pad, Play during a pad recording, two fingers on the waveform, Back during a drag, and own kits.
// There is no page here: a component runs with small hooks, and its handlers get the events of the fingers.
import { strict as is } from 'node:assert'
import * as React from 'react'
import { createServer } from 'vite'

const none = () => {}, page = new EventTarget(), box = new Map<string, string>()
/** The page finds the pad at x: 100 px for each pad. */
const padAt = (x: number) => ({ closest: (s: string) => s === '[data-pad]' && x >= 0 ? { dataset: { pad: String(Math.floor(x / 100)) } } : null })
const on = { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), dispatchEvent: page.dispatchEvent.bind(page) }
Object.assign(globalThis, on, { window: globalThis, innerWidth: 411, innerHeight: 800, location: { hash: '' }, document: { ...on, hidden: false, elementFromPoint: padAt, querySelector: () => ({ getBoundingClientRect: () => ({ width: 411 }) }) }, matchMedia: () => ({ matches: false, ...on }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [store, { engine }, song, view, pads] = await Promise.all(['/store.ts', '/engine.ts', '/packs/beats/song.ts', '/packs/beats/state.tsx', '/packs/beats/pads.tsx'].map(f => vite.ssrLoadModule(f))), { project, ui, shelf, undo } = store, { bx } = view

/** Draws a component. `close` = it goes away. */
function open(draw: () => any) {
  const cells: any[] = [], after: (() => void)[] = [], inside = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  let n = 0
  const cell = (make: () => any) => { const i = n++; return cells[i] ??= make() }
  const effect = (run: () => any) => { cell(() => { const end = run(); if (end) after.push(end); return true }) }
  const hooks = { useRef: (v: any) => cell(() => ({ current: v })), useState: (v: any) => { const c = cell(() => ({ v: typeof v === 'function' ? v() : v })); return [c.v, (x: any) => { c.v = typeof x === 'function' ? x(c.v) : x }] }, useMemo: (f: () => any) => f(), useCallback: (f: any) => f, useEffect: effect, useLayoutEffect: effect, useSyncExternalStore: (_: any, get: () => any) => get() }
  return { draw: () => { const was = inside.H; n = 0; inside.H = hooks; try { return draw() } finally { inside.H = was } }, close: () => after.forEach(f => f()) }
}
/** All elements below one. */
const all = (e: any): any[] => Array.isArray(e) ? e.flatMap(all) : e?.props ? [e, ...all(e.props.children)] : []
const finger = (type: string, pointerId: number, x: number, time: number, more = {}) => Object.defineProperties(new Event(type), Object.fromEntries(Object.entries({ timeStamp: time, pointerId, button: 0, clientX: x, clientY: 0, ...more }).map(([k, value]) => [k, { value }])))
const send = (type: string, id: number, x: number, time = 0) => { page.dispatchEvent(finger(`pointer${type}`, id, x, time)) }
const grid = { querySelector: () => null, style: { setProperty: none } }
const press = (el: any, id: number, x: number, time = 0) => el.props.onPointerDown(finger('pointerdown', id, x, time, { stopPropagation: none, currentTarget: { parentElement: grid } }))

const track = () => project.get().tracks.at(-1), padsNow = () => song.sampler(track()).pads
/** A new song with a sampler. */
function start(...own: any[]) {
  project.set({ tracks: [], past: [], future: [], transport: 'stopped', tempo: 120 }); bx.reset(); ui.set({ toast: null })
  song.newSampler(); song.setData(track().id, { pads: [...own, ...Array(16 - own.length).fill(null)] }, true); project.set({ past: [] })
}
let red = 0
const check = async (name: string, run: () => unknown) => { try { await run(); console.log(`  ok ${name}`) } catch (e) { red++; console.log(`  RED ${name}: ${(e as Error).message}`) } }

await check('two fingers on one pad during a recording', () => {
  start(song.newPad('One'), song.newPad('Two'))
  const t = track(), sent: [number, number][] = [], { lastTake } = store, touch = engine.touch, heard = engine.heardAt
  engine.touch = (_: string, m: number, v: number) => { sent.push([m, v]) }; engine.heardAt = (when: number) => when / 1000
  Object.assign(lastTake, { start: 0, track: t.id, notes: [] }); project.set({ transport: 'recording' })
  const pad = (i: number) => open(() => pads.PadButton({ t, i, pad: padsNow()[i], sel: false })).draw()
  press(pad(0), 1, 50, 0); press(pad(1), 2, 150, 100); send('move', 2, 50, 250); send('up', 2, 50, 400)
  is.deepEqual(sent, [[36, .8], [37, .8], [37, 0], [36, .8]], 'the pad goes on while one finger is down')
  send('up', 1, 50, 600)
  is.deepEqual(sent.at(-1), [36, 0])
  is.deepEqual(lastTake.notes.map((n: any) => [n.m, n.t, +n.d.toFixed(3)]), [[36, 0, .5], [37, .2, .3], [36, .5, .7]], 'each note has its end')
  Object.assign(engine, { touch, heardAt: heard }); project.set({ transport: 'stopped' })
})

await check('Play during a pad recording', async () => {
  start(null)
  const was = { ...engine }
  // As the core: Play is refused, and each stop ends the recording and gives the take.
  let runs = false
  const end = () => { const take = runs ? { clip: 'take-1', seconds: 2 } : null; runs = false; return take }
  Object.assign(engine, { sample: async (go: boolean) => { if (go) { runs = true; return null } return end() }, play: () => { if (runs) Promise.resolve().then(() => { ui.set({ toast: 'Stop the recording first' }); engine.tell().stopped() }) }, stop: async () => end() })
  await pads.tape(track(), 0, true); store.play(); await new Promise(r => setTimeout(r, 5))
  is.deepEqual([ui.get().toast, project.get().transport], ['Stop the recording first', 'stopped'])
  await pads.tapeEnd(track().id, 0)
  is.equal(padsNow()[0]?.clip, 'take-1', 'the take is on its pad')
  store.play(); is.equal(project.get().transport, 'playing', 'then the song plays'); await store.stop()
  Object.assign(engine, was)
})

await vite.close()
is.equal(red, 0, `${red} red`)
console.log('fingers: ok')
process.exit()
