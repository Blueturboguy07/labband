// The sampler under real fingers: two fingers on one pad, Play during a pad recording, two fingers on the waveform, Back during a drag, own kits, and My Kits after an instrument. At the end: the lanes of Automation.
// There is no page here: a component runs with small hooks, and its handlers get the events of the fingers.
import { strict as is } from 'node:assert'
import * as React from 'react'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, page = new EventTarget(), box = new Map<string, string>()
/** The page finds the pad at x: 100 px for each pad. */
const padAt = (x: number) => ({ closest: (s: string) => s === '[data-pad]' && x >= 0 ? { dataset: { pad: String(Math.floor(x / 100)) } } : null })
const on = { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), dispatchEvent: page.dispatchEvent.bind(page) }
class Pointer extends Event { pointerId: number; constructor(type: string, how: { pointerId: number }) { super(type); this.pointerId = how.pointerId } }
Object.assign(globalThis, on, { ResizeObserver: class { observe() {} disconnect() {} }, PointerEvent: Pointer, window: globalThis, devicePixelRatio: 2, innerWidth: 411, innerHeight: 800, location: { hash: '' }, document: { ...on, hidden: false, elementFromPoint: padAt, querySelector: () => ({ nodeType: 1, getBoundingClientRect: () => ({ width: 411, top: 0, bottom: 800 }) }) }, matchMedia: () => ({ matches: false, ...on }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [store, { engine }, song, view, pads] = await Promise.all(['/store.ts', '/engine.ts', '/packs/beats/song.ts', '/packs/beats/state.tsx', '/packs/beats/pads.tsx'].map(f => vite.ssrLoadModule(f))), { project, ui, shelf, undo } = store, { bx } = view

/** Draws a component. `close` = it goes away. `el`: its element on the page. */
function open(draw: () => any, el: any = null) {
  const cells: any[] = [], after: (() => void)[] = [], inside = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  let n = 0
  const cell = (make: () => any) => { const i = n++; return cells[i] ??= make() }
  const effect = (run: () => any) => { cell(() => { const end = run(); if (end) after.push(end); return true }) }
  const hooks = { useRef: (v: any) => cell(() => ({ current: v ?? el })), useState: (v: any) => { const c = cell(() => ({ v: typeof v === 'function' ? v() : v })); return [c.v, (x: any) => { c.v = typeof x === 'function' ? x(c.v) : x }] }, useMemo: (f: () => any) => f(), useCallback: (f: any) => f, useEffect: effect, useLayoutEffect: effect, useSyncExternalStore: (_: any, get: () => any) => get() }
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

await check('two fingers on the waveform', () => {
  start(song.newPad('One', { start: .25, end: .75 }))
  const c = open(() => pads.WaveBox({ i: 0, pad: padsNow()[0] })), now = () => [padsNow()[0].start, padsNow()[0].end].map(x => +x.toFixed(4))
  const draw = () => { const el = c.draw(); el.props.ref.current = { clientWidth: 360, getBoundingClientRect: () => ({ left: 0, width: 360 }) }; const m = all(el).filter(e => e.props.role === 'slider'); return { el, a: m[0], z: m[1] } }
  // One finger moves one marker, in one step. A tap on a marker does nothing.
  let d = draw(); press(d.a, 1, 90); send('move', 1, 126); send('move', 1, 108); send('up', 1, 108)
  is.deepEqual([now(), project.get().past.length], [[.3, .75], 1]); undo(); is.deepEqual(now(), [.25, .75])
  d = draw(); press(d.z, 1, 275); send('up', 1, 275); is.deepEqual(now(), [.25, .75])
  // Both fingers come from the edges and take both markers.
  project.set({ past: [] }); d = draw(); press(d.a, 1, 90); send('move', 1, 100); press(d.z, 2, 270)
  is.deepEqual([now(), project.get().past.length], [[.25, .75], 0], 'the second finger puts the marker back')
  send('move', 1, 150); send('move', 2, 200); send('up', 1, 150); send('up', 2, 200)
  is.deepEqual([now(), project.get().past.length], [[.25, .75], 0], 'the sound is not cut')
  // The first finger on a marker, the second one beside it: twice as far apart is twice as wide. The tap after it shows the zoom.
  d = draw(); press(d.a, 1, 90); send('move', 1, 100); press(d.el, 2, 190); send('move', 2, 280); send('up', 2, 280); send('up', 1, 100)
  is.deepEqual(now(), [.25, .75]); d = draw(); press(d.el, 3, 0); send('up', 3, 0)
  is.deepEqual(now(), [.1389, .75], 'the zoom works')
})

// Report 7be9085e: 20 ms of a long sound fill the box. A tap and the markers are right there, and they can come as near as on the whole sound.
await check('a large zoom of a long sound', async () => {
  const { peaks } = engine
  engine.peaks = async () => ({ rate: 50, seconds: 14.01, values: new Uint8Array(701) })
  start(song.newPad('Long', { clip: 'long' }))
  const c = open(() => pads.WaveBox({ i: 0, pad: padsNow()[0] })), draw = () => { const el = c.draw(); el.props.ref.current = { clientWidth: 360, getBoundingClientRect: () => ({ left: 0, width: 360 }) }; const m = all(el).filter(e => e.props.role === 'slider'); return { el, z: m[1], share: 100 / parseFloat(all(el).find(e => e.props.className === 'all').props.style.width) } }
  draw(); await new Promise(r => setTimeout(r, 5))
  for (let i = 0; i < 6; i++) { const d = draw(); press(d.el, 1, 170); press(d.el, 2, 190); send('move', 1, 0); send('move', 2, 360); send('up', 2, 360); send('up', 1, 0) }
  let d = draw(); is.equal((d.share * 14.01).toFixed(4), '0.0200', 'seconds in the box')
  press(d.el, 1, 90); send('up', 1, 90); const { start: a } = padsNow()[0]; d = draw()
  press(d.el, 1, 270); send('up', 1, 270); is.equal(((padsNow()[0].start - a) * 14.01).toFixed(4), '0.0100', 'half a box is 10 ms')
  song.setPad(track(), 0, { ...padsNow()[0], end: .6 }); d = draw(); press(d.z, 1, 300); send('move', 1, -9e6); send('up', 1, -9e6)
  is.equal((padsNow()[0].end - padsNow()[0].start).toFixed(5), '0.00100', 'the shortest part that the core plays')
  engine.peaks = peaks
})
await check('Back while a pad is on the finger', () => {
  for (const how of ['stays open', 'closes during the drag', 'closes before the drag']) {
    start(song.newPad('One')); bx.set({ editing: true })
    const p = open(() => pads.Pads({ t: track(), small: true })), carried = () => all(p.draw())[0].props.className.includes('carry'), pad = open(() => pads.PadButton({ t: track(), i: 0, pad: padsNow()[0], small: true, sel: true })).draw()
    p.draw(); press(pad, 1, 50)
    if (how === 'closes before the drag') p.close()
    send('move', 1, 150); is.equal(carried(), how !== 'closes before the drag', how)
    if (how === 'closes during the drag') { p.close(); is.equal(carried(), false, 'nothing is on the finger') }
    send('move', 1, 160); send('up', 1, 160)
    is.equal(padsNow()[1]?.name, how === 'stays open' ? 'One' : undefined, how)
    is.equal(carried(), false)
  }
})

await check('the page closes under a finger', () => {
  for (const small of [false, true]) {
    start(song.newPad('One', { trig: 'Loop' }), song.newPad('Two'))
    const t = track(), sent: [number, number][] = [], touch = engine.touch
    engine.touch = (_: string, m: number, v: number) => { sent.push([m, v]) }
    const page = open(() => pads.Pads({ t, small })), pad = (i: number) => open(() => pads.PadButton({ t, i, pad: padsNow()[i], small, sel: false })).draw()
    page.draw(); press(pad(0), 1, 50); page.close()
    is.deepEqual(sent, [[36, .8], [36, 0]], 'the pad stops with its page')
    // The finger goes on: it plays nothing, and its end is not a second end.
    send('move', 1, 150); send('up', 1, 150); is.equal(sent.length, 2, 'the old finger plays nothing')
    // A finger with a lost end does not count for the next one.
    press(pad(0), 2, 50); send('up', 2, 50); is.deepEqual(sent.slice(2), [[36, .8], [36, 0]], 'the next finger stops the pad')
    engine.touch = touch
  }
})

await check('a still finger on a dial: its value for the other pads', async () => {
  start(song.newPad('One', { knobs: [.2, .5, .5, 0, .2, .5] }), song.newPad('Two', { group: '1' }), null, { ...song.newPad('Old'), knobs: [.9, .2, .5, 0, .2, .5], law: undefined })
  bx.set({ pad: 0, editing: true, mode: 'keys', edit: 'knobs' })
  const s = open(() => pads.Sampler()), el = all(s.draw()).find(e => e.type?.name === 'PadEditor'), editor = open(() => el.type({ ...el.props, pad: padsNow()[0] }))
  const dial = (k: number) => all(editor.draw()).filter(e => e.type?.name === 'Knob')[k], sheet = () => all(editor.draw()).find(e => e.type?.name === 'Sheet'), svg = (k: number) => { const e = dial(k); return all(open(() => e.type(e.props)).draw()).find(e => e.type === 'svg') }
  const still = () => new Promise(r => setTimeout(r, 430)), values = (k: number) => padsNow().slice(0, 4).map((p: any) => p?.knobs[k])
  press(svg(0), 1, 50); send('move', 1, 59); await still(); is.equal(sheet(), undefined, 'a finger that moves 9 px turns the dial'); send('up', 1, 59)
  press(svg(0), 1, 50); send('up', 1, 50); await still(); is.equal(sheet(), undefined, 'a tap')
  press(svg(0), 1, 50); await still(); is.equal(all(sheet()).find(e => e.type === 'span').props.children, 'Volume')
  page.dispatchEvent(finger('pointermove', 1, 50, 0, { clientY: 80 })); send('up', 1, 50); is.deepEqual(values(0), [.2, .7, undefined, .9], 'the finger turns nothing after the sheet opened')
  const copy = () => all(sheet()).find(e => e.type === 'button').props.onClick()
  copy(); is.deepEqual([sheet(), values(0), values(1)], [undefined, [.2, .2, undefined, .2], [.5, .5, undefined, .2]], 'only this value, and no sound on an empty pad')
  is.deepEqual(padsNow().slice(0, 4).map((p: any) => p?.law), [63, 63, undefined, 1], 'an old pad gets the new way of this dial only')
  undo(); is.deepEqual(values(0), [.2, .7, undefined, .9], 'one Undo'); is.equal(project.get().past.length, 0)
  press(svg(2), 1, 50); await still(); is.equal(all(sheet()).find(e => e.type === 'span').props.children, 'Pitch'); send('up', 1, 50); sheet().props.onClose(); is.equal(sheet(), undefined)
})

await check('own kits', () => {
  start(song.newPad('One')); shelf.set({ extra: {} })
  const s = open(() => pads.Sampler()), part = (name: string) => all(s.draw()).find(e => e.type?.name === name)
  const head = () => part('Head').props.sub, menu = () => { bx.set({ pop: 'menu' }); return part('Menu').props.items }, labels = () => menu().map((m: any) => m.label).join()
  const volume = (v: number) => song.setPad(track(), 0, { knobs: [v, .5, .5, 0, .2, .5] }), kits = () => shelf.get().extra.kits.map((k: any) => [k.name, k.pads[0].name, k.pads[0].knobs[0]])
  /** Save as: gives the question, if there is one. */
  const saveAs = (name: string) => {
    bx.set({ pop: 'save' })
    const el = part('SaveKit'), d = open(() => el.type(el.props))
    all(d.draw()).find(e => e.type?.name === 'Field').props.onChange(name)
    all(d.draw()).find(e => e.type?.name === 'DialogButtons').props.onYes()
    const ask = d.draw(); return ask.type.name === 'Ask' ? ask : null
  }
  const load = (name: string, own?: any[]) => { bx.set({ view: 'kits', pop: '' }); part('KitPage').props.pick(name, own) }
  saveAs('My Kit'); is.deepEqual([head(), labels()], ['My Kit', 'Save as,Clear'])
  volume(.1); is.deepEqual([head(), labels()], ['My Kit (edited)', 'Save as,Save,Clear'])
  menu().find((m: any) => m.label === 'Save').run(); is.deepEqual([head(), labels(), kits()], ['My Kit', 'Save as,Clear', [['My Kit', 'One', .1]]])
  // One step back is the same sound, the next one is another sound than the saved kit.
  undo(); is.deepEqual([head(), labels()], ['My Kit', 'Save as,Clear'])
  undo(); is.deepEqual([head(), labels()], ['My Kit (edited)', 'Save as,Save,Clear'], 'after Undo')
  menu().find((m: any) => m.label === 'Save').run(); is.deepEqual([head(), kits()], ['My Kit', [['My Kit', 'One', .7]]])
  // A ready kit with the name of an own kit never writes over it without a question.
  is.equal(saveAs('Festival'), null); load('Festival'); is.deepEqual([head(), labels()], ['Festival', 'Save as,Clear'])
  volume(.2); is.deepEqual([head(), labels()], ['Festival (edited)', 'Save as,Clear'], 'no Save for a ready kit')
  const ask = saveAs('Festival'), first = () => kits().find((k: any) => k[0] === 'Festival')
  is.deepEqual(first(), ['Festival', 'One', .7], 'the own kit stays'); is.ok(ask, 'a question comes')
  ask.props.buttons.find((b: any) => b[0] === 'Overwrite')[1](); is.deepEqual([first(), head(), kits().length], [['Festival', 'Kick', .2], 'Festival', 2])
  // The own kit from the list has Save again.
  load('My Kit', shelf.get().extra.kits.find((k: any) => k.name === 'My Kit').pads); is.equal(head(), 'My Kit'); volume(.3); is.equal(labels(), 'Save as,Save,Clear')
})

// Report 01f49168: the names of the used instruments stood in the list of My Kits. That page threw an error, and the whole app went blank.
await check('My Kits after an instrument was used', async () => {
  const { KitList, KitPage } = await vite.ssrLoadModule('/packs/beats/browse.tsx'), rows = (e: any) => all(e).filter(e => e.props.role === 'button')
  const names = (page: any) => rows(page).map(e => e.props['aria-label']), use = (i: number) => { rows(open(() => KitList({ close: none, pick: none })).draw())[i].props.onClick() }
  const mine = () => { const p = open(() => KitPage({ back: none, pick: none })); all(p.draw()).find(e => e.props.children === 'My Kits').props.onClick(); return names(p.draw()) }
  shelf.set({ extra: {} }); use(0); is.deepEqual(mine(), [])
  shelf.set({ extra: { kits: [{ name: 'My Kit', pads: [song.newPad('One')] }] } })
  for (let i = 0; i < 21; i++) use(i)
  is.deepEqual(mine(), ['My Kit'], 'the own kit stays, also after 21 instruments')
})

// The real instruments stand below the first group, and only those that the app has.
await check('the list of the real instruments', async () => {
  const { KitList } = await vite.ssrLoadModule('/packs/beats/browse.tsx'), { real } = await vite.ssrLoadModule('/device.ts'), { REAL, REAL_KIT } = song
  const look = (drum = false) => { const page = all(open(() => KitList({ drum, close: none, pick: none })).draw()); return [page.filter(e => e.props.role === 'button').map(e => e.props['aria-label']), page.filter(e => e.type === 'h3').map(e => e.props.children[0]), page.filter(e => e.type === 'button' && e.props.children?.[1] === 'Real Instruments').length] }
  shelf.set({ extra: {} }); const [was, groups, chip] = look(), [kits] = look(true)
  is.ok(!was.some((n: string) => n.startsWith('Real ')) && !groups.includes('Real Instruments') && !chip && !kits.includes(REAL_KIT))
  real.set({ list: REAL.map(([name]: string[]) => ({ name, credit: '' })) }); const [now, more, button] = look()
  is.deepEqual([now, more, button], [[...was.slice(0, 4), ...REAL.map((r: string[]) => r[0]), ...was.slice(4)], [groups[0], 'Real Instruments', ...groups.slice(1)], 1])
  is.deepEqual(look(true)[0], [REAL_KIT, ...kits]); real.set({ list: [{ name: 'Real Harp', credit: '' }] }); is.deepEqual([look()[0].length, look(true)[0]], [was.length + 1, kits]); real.set({ list: [] })
})

// Over note 59 all pads and keys of the real kit played the ride.
await check('the real kit has only pads and keys with a drum', async () => {
  const { Instruments } = await vite.ssrLoadModule('/packs/beats/play.tsx'), { REAL_KIT, setData } = song
  /** The notes of the page, and its two buttons for the octave: may they go on? */
  const notes = (inst: string, mode: string, oct: number) => {
    song.newKeys(inst); setData(track().id, { mode, oct }, true); const page = all(open(Instruments).draw()), play = page.find(e => /^(Keyboard|Smart(Grid|Keys))$/.test(e.type?.name))
    return { on: [...new Set(all(open(() => play.type(play.props)).draw()).flatMap(e => e.props['data-m'] ?? []))].sort((a: any, b: any) => a - b), next: !page.find(e => e.props['aria-label'] === 'Next Octave').props.disabled }
  }
  const drums = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i).filter(m => m !== 58)
  // The pad of note 58 has the second kick, 35.
  for (const [mode, kick] of [['keys', []], ['grid', [35]], ['smart', []]] as const) is.deepEqual(notes(REAL_KIT, mode, 3), { on: [...kick, ...drums(48, 59)], next: false }, mode)
  is.deepEqual(notes(REAL_KIT, 'grid', 2), { on: [35, ...drums(36, 59)], next: true }); is.deepEqual(notes(REAL_KIT, 'grid', 1).on, drums(35, 47)); is.deepEqual(notes(REAL_KIT, 'keys', 5).on, [])
  // The note editor too. Notes of an old song beside the drums keep their rows, also after the last of them is gone.
  const editor = (inst: string, notes: number[]) => { song.newKeys(inst); bx.set({ mode: 'midi' }); const put = (l: number[]) => project.set({ tracks: [{ ...track(), regions: [{ id: 'r', start: 0, dur: 4, wave: 'silent', notes: l.map(m => ({ t: 0, d: 1, m, v: 1 })) }] }] }); put(notes)
    const e = all(open(Instruments).draw()).find(e => /^(KitNotes|NoteEditor)$/.test(e.type?.name)), rows = open(() => e.type.name === 'KitNotes' ? e.type({ t: track() }) : e), look = () => { const { low, high } = rows.draw().props; return [low, high] }, first = look(); put([]); return [first, look()] }
  is.deepEqual([editor(REAL_KIT, [36, 42]), editor(REAL_KIT, [30, 72]), editor('Real Harp', [60])], [[[35, 59], [35, 59]], [[30, 72], [30, 72]], [[21, 108], [21, 108]]]); bx.reset()
  is.deepEqual(notes('Real Harp', 'keys', 5), { on: Array.from({ length: 24 }, (_, i) => 72 + i), next: true })
})

// The computed drum kits play only in the drum machine. An instrument track played Electric Keys for them.
await check('an instrument track gets no kit that it cannot play', async () => {
  const { KitList } = await vite.ssrLoadModule('/packs/beats/browse.tsx'), { DRUMS } = await vite.ssrLoadModule('/packs/beats/library.ts'), { real } = await vite.ssrLoadModule('/device.ts'), { REAL_KIT } = song
  const kits = DRUMS.map((d: string[]) => d[0]), page = (drum = false) => { const p = open(() => KitList({ drum, close: none, pick: none })); return { list: () => names(p.draw()), chips: () => all(p.draw()).filter(e => e.type === 'button' && /^Drum (Kits|Pads)$/.test(e.props.children?.[1])).map(e => e.props.children[1]), tap: (label: string) => all(p.draw()).find(e => e.type === 'button' && (e.props.children?.[1] === label || e.props['aria-label'] === label)).props.onClick(), find: (q: string) => all(p.draw()).find(e => e.type?.name === 'Search').props.set(q) } }
  const names = (e: any) => all(e).filter(e => e.props.role === 'button').map(e => e.props['aria-label']), seen = (q: string) => { const p = page(); p.tap('Search'); p.find(q); return p.list() }
  shelf.set({ extra: { instruments: ['Blues', 'Studio Grand'] } })
  is.deepEqual(seen('808'), ['Glass 808']); is.deepEqual(seen('drum'), [])
  const used = page(); used.tap('Recently used'); is.deepEqual(used.list(), ['Studio Grand'], 'also when the drum machine used it')
  is.deepEqual(page().chips(), [], 'without the real kit there is no drum kit for keys')
  real.set({ list: [{ name: REAL_KIT, credit: '' }] }); const p = page()
  is.deepEqual(p.chips(), ['Drum Kits']); p.tap('Drum Kits'); is.deepEqual(p.list(), [REAL_KIT]); is.deepEqual(seen('drum'), [REAL_KIT])
  const m = page(true); is.deepEqual([m.chips(), m.list()], [['Drum Kits', 'Drum Pads'], [REAL_KIT, ...kits]], 'the drum machine has them all'); real.set({ list: [] }); shelf.set({ extra: {} })
})

// Report 9573e574: one tap on the trash took a saved kit away for ever. Now its three dots have Delete, and a question with its name comes first.
await check('a saved kit goes only after the question', async () => {
  const { KitPage } = await vite.ssrLoadModule('/packs/beats/browse.tsx'), pads = [song.newPad('One')], loaded: string[] = []
  shelf.set({ extra: { kits: [{ name: 'Night', pads }, { name: 'Day', pads }] } })
  // A menu is drawn in another place of the page: its elements stand in `children` of the portal.
  const p = open(() => KitPage({ back: none, pick: (n: string) => loaded.push(n) })), under = (e: any): any[] => Array.isArray(e) ? e.flatMap(under) : e?.props ? [e, ...under(e.props.children)] : e?.children ? under(e.children) : []
  const find = (f: (e: any) => boolean) => under(p.draw()).find(f), part = (name: string) => find(e => e.type?.name === name), kits = () => shelf.get().extra.kits.map((k: any) => k.name)
  const answer = (label: string) => part('Ask').props.buttons.find((b: any) => b[0] === label)[1]()
  const dots = () => find(e => e.type === 'button' && /Night/.test(e.props['aria-label'])).props.onClick({ stopPropagation: none, currentTarget: { getBoundingClientRect: () => ({ right: 389, top: 134 }) } })
  find(e => e.props.children === 'My Kits').props.onClick(); dots()
  is.deepEqual(kits(), ['Night', 'Day'], 'the first tap takes nothing away'); is.deepEqual(part('Menu').props.items.map((i: any) => i.label), ['Delete'])
  const del = () => { const m = part('Menu').props; m.onClose(); m.items[0].run() }
  del(); is.deepEqual([part('Ask').props.title, kits()], ['Delete “Night”?', ['Night', 'Day']]); answer('Cancel'); is.deepEqual([part('Ask'), part('Menu'), kits()], [undefined, undefined, ['Night', 'Day']])
  dots(); del(); answer('Delete'); is.deepEqual([part('Ask'), kits(), loaded], [undefined, ['Day'], []])
  is.ok(find(e => e.props.children === '1 pad'), 'not "1 pads"')
  is.equal(find(e => e.type?.name === 'T' && /Day/.test(String(e.props.children))).props.style.textOverflow, 'ellipsis', 'a long name ends before the dots')
})

// The second of two quick taps on Delete took the kit under the question into the open sampler.
await check('two quick taps on Delete are one tap', async () => {
  const { Ask } = await vite.ssrLoadModule('/ui/index.tsx'), gone: string[] = []
  const press = (label: string) => all(Ask({ title: 'x', onClose: none, buttons: [['Cancel', () => gone.push('kept')], ['Delete', () => gone.push('gone'), true]] })).find(e => e.type === 'button' && all(e).some(x => x.props.children === label)).props.onClick()
  const tap = (ms: number) => { const time = performance.now() + ms, e = finger('click', 1, 5, time, { detail: 1 }); send('down', 1, 5, time); send('up', 1, 5, time); page.dispatchEvent(e); return !e.cancelBubble }
  press('Cancel'); is.deepEqual([gone, tap(90)], [['kept'], true]); press('Delete'); is.deepEqual([gone, tap(90), tap(500)], [['kept', 'gone'], false, true])
})

// The same tap in Sounds > My Sounds: a collection and an own sound.
await check('a collection or an own sound goes only after the question', async () => {
  const { MySounds } = await vite.ssrLoadModule('/packs/beats/browse.tsx')
  shelf.set({ extra: { collections: [{ name: 'Rain', items: [] }, { name: 'Sun', items: [] }], uploads: [{ n: 'Dog', clip: 'a', seconds: 1 }, { n: 'Cat', clip: 'b', seconds: 1 }] } })
  const names = () => [shelf.get().extra.collections.map((g: any) => g.name), shelf.get().extra.uploads.map((u: any) => u.n)].flat().join()
  const p = open(() => MySounds({ close: none })), find = (f: (e: any) => boolean) => all(p.draw()).find(f), ask = () => find(e => e.type?.name === 'Ask'), answer = (label: string) => ask().props.buttons.find((b: any) => b[0] === label)[1]()
  const rain = () => find(e => e.props['aria-label'] === 'Delete Rain').props.onClick({ stopPropagation: none }), dog = () => find(e => e.type?.name === 'SoundRow' && e.props.n === 'Dog').props.drop[1]()
  bx.set({ mine: 'Collections' }); rain(); is.deepEqual([ask().props.title, names()], ['Delete “Rain”?', 'Rain,Sun,Dog,Cat']); answer('Cancel'); is.deepEqual([ask(), names()], [undefined, 'Rain,Sun,Dog,Cat'])
  rain(); answer('Delete'); is.deepEqual([ask(), names()], [undefined, 'Sun,Dog,Cat'])
  bx.set({ mine: 'Uploads' }); dog(); is.deepEqual([ask().props.title, names()], ['Delete “Dog”?', 'Sun,Dog,Cat']); answer('Delete'); is.equal(names(), 'Sun,Cat'); bx.set({ mine: '' })
})

// Splitter, Recent Songs: a long file name pushed the trash off the screen, so that song could not go.
await check('a long name in the Splitter leaves room for the trash', () => {
  is.match(readFileSync(`${import.meta.dirname}/packs/tools/tx.css`, 'utf8'), /\.tx-recent \.t \{ flex: 1; min-width: 0; overflow: hidden;/)
})

// Report 5dd4c773: 16 takes filled the screen, and the bar that says "Takes" and puts them away was below it.
await check('the bar of many takes stays on the screen', async () => {
  const { TakesBar } = await vite.ssrLoadModule('/screens/Takes.tsx'), bar = (n: number, more = {}) => all(TakesBar({ id: 'a', top: 84, n, ...more })).map(e => e.props.className).find(c => /^tk-bar/.test(c))
  is.deepEqual([bar(2), bar(17)], ['tk-bar', 'tk-bar stay'], 'a few takes have it under their rows, as in BandLab')
  is.deepEqual([bar(4, { wide: true }), bar(4, { inside: true })], ['tk-bar stay', 'tk-bar stay'], 'a phone on its side has no room for 4 takes; the open mixer has the bar too')
  is.match(readFileSync(`${import.meta.dirname}/screens/screens.css`, 'utf8'), /\.tk-bar\.stay \{ position: sticky; bottom: \d+px; \}/)
})

// Reports cd57fc98 and 4f533c6d: a box to choose notes, a velocity that follows the finger, a grid that gets finer with the zoom. All as measured in BandLab.
await check('the note editor: box, velocity, zoom and Snap', async () => {
  const { NoteEditor } = await vite.ssrLoadModule('/packs/beats/notes.tsx'), wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  Object.assign(globalThis, { requestAnimationFrame: (f: any) => setTimeout(() => f(performance.now()), 16), cancelAnimationFrame: clearTimeout, ResizeObserver: class { observe() {} disconnect() {} } })
  start(); song.newKeys('Saw'); const { clock } = store; clock.set(0)
  const at = track(), fresh = (...n: number[][]) => store.editTrack(at.id, { regions: [{ id: 'r', start: 0, dur: 2, wave: 'silent', notes: n.map(([t, m]) => ({ t, d: .25, m, v: .8 })) }] })
  fresh([0, 72], [.5, 69], [1, 67], [2, 71]); project.set({ snap: true })
  const node = { clientWidth: 434, clientHeight: 640, style: {}, className: '', getBoundingClientRect: () => ({ left: 0, top: 0, width: 434 }) }, c = open(() => NoteEditor({ t: track(), low: 0, high: 127 }), node)
  const get = () => { const list = all(c.draw()); return { list, field: list.find(e => e.props.className === 'bx-midi'), chosen: list.filter(e => e.props.className === 'bx-note sel').map(e => e.props['aria-label']), tools: list.filter(e => e.type === 'button').map(e => e.props['aria-label']) } }
  // The middle of the notes is in the middle of the page. A row is 32 px, a beat 128, and the names of the keys take 34.
  const y = (m: number) => 320 + (69.75 - .5 - m) * 32 + 16, x = (b: number) => 34 + b * 128, notes = () => track().regions[0].notes.map((n: any) => [n.t, n.d, n.m, +n.v.toFixed(2)])
  const e = (px: number, py: number) => ({ clientY: py, isPrimary: true, stopPropagation: none }), down = (id: number, px: number, py: number) => get().field.props.onPointerDown(finger('pointerdown', id, px, performance.now(), e(px, py))), go = (type: string, id: number, px: number, py: number) => page.dispatchEvent(finger(`pointer${type}`, id, px, performance.now(), e(px, py)))
  get(); const top = y(72)
  down(1, x(1.6), y(66)); await wait(430); go('move', 1, x(1.3), y(67)); go('move', 1, x(.6), y(69)); await wait(40)
  is.deepEqual(get().chosen, ['note A4', 'note G4'], 'the box chooses what it touches while it grows')
  go('up', 1, x(.6), y(69)); is.deepEqual([get().chosen.length, get().tools], [2, ['Delete', 'Copy', 'Duplicate', 'Velocity', 'Quantize', 'Zoom to Selection']])
  // The slider keeps its first function during a drag. Before, only the first step came to the notes.
  get().list.find(e => e.props['aria-label'] === 'Velocity').props.onClick()
  const slide = get().list.find(e => e.props.label === 'Velocity').props.onChange; slide(.7); slide(.5); slide(.3)
  is.deepEqual([notes().map((n: number[]) => n[3]), get().chosen.length], [[.8, .3, .3, .8], 2])
  for (let i = 0; i < 3; i++) undo()
  is.deepEqual([notes().map((n: number[]) => n[3]), get().chosen.length], [[.8, .8, .8, .8], 2], 'after Undo the notes are still chosen')
  slide(.3); is.deepEqual([notes().map((n: number[]) => n[3]), get().chosen.length], [[.8, .3, .3, .8], 2], 'and the slider still moves them')
  const tap = (px: number, py: number) => get().field.props.onClick({ clientX: px, clientY: py })
  tap(x(3), top); tap(x(2.6), y(74)); is.deepEqual(notes().at(-1), [2.5, .25, 74, .3], 'a new note has the last velocity')
  // The middle of the two fingers is at beat 0, so beat 0 stays there.
  const pinch = (from: number, to: number) => { down(1, 34 - from / 2, 300); down(2, 34 + from / 2, 300); go('move', 1, 34 - to / 2, 300); go('move', 2, 34 + to / 2, 300); go('up', 2, 34 + to / 2, 300); go('up', 1, 34 - to / 2, 300) }
  pinch(100, 900); fresh([0, 60]); tap(34 + 256 * .7, y(70)); is.deepEqual(notes().at(-1).slice(0, 2), [.625, .25], 'at the largest zoom the grid is 1/32')
  project.set({ snap: false }); tap(34 + 256 * .9, y(68)); is.equal(+notes().at(-1)[0].toFixed(3), .9, 'without Snap a note begins at the finger'); project.set({ snap: true })
  pinch(900, 34); fresh([0, 60]); tap(34 + 32 * 2.8, y(70)); is.deepEqual(notes().at(-1).slice(0, 2), [2, .5], 'at the smallest zoom it is one beat')
  // This note is 8 px wide. A finger up to 14 px after its end still has the end, as in BandLab. A tap there makes a new note.
  const after = 34 + 32 * 1.25, pull = (px: number) => { fresh([1, 70]); down(1, px, y(70)); for (const by of [16, 32]) go('move', 1, px + by, y(70)); go('up', 1, px + 32, y(70)); return notes()[0].slice(0, 2) }
  is.deepEqual([pull(after + 12), pull(after + 16)], [[1, 1], [1, .25]], 'the end of a short note')
  is.deepEqual([pull(after - 4), pull(after - 12)], [[2, .25], [2, .25]], 'a finger on a short note, or just before it, moves it'); fresh([1, 70]); tap(after + 12, y(70)); is.equal(notes().length, 2)
  // Many short notes on this wide grid: a drag up keeps their lengths, and a drag to the side keeps their distances.
  const many = async (...n: number[][]) => { fresh(...n); down(3, x(3), y(75)); await wait(430); go('up', 3, x(3), y(75)); get().list.find(e => e.props['aria-label'] === 'Select All').props.onClick(); is.equal(get().chosen.length, n.length) }
  const move = (px: number, m: number, dx: number, dy: number) => { down(1, px, y(m)); for (const k of [.5, 1]) go('move', 1, px + dx * k, y(m) + dy * k); go('up', 1, px + dx, y(m) + dy); return notes().map((n: number[]) => n.slice(0, 3)) }
  await many([0, 60], [.25, 61], [.5, 62])
  is.deepEqual(move(34 + 32 * .3, 61, 0, -32).map((n: number[]) => n[1]), [.25, .25, .25]); is.deepEqual(move(34 + 32 * .6, 62, 36, 0).map((n: number[]) => n[1]), [1.75, 1.75, 1.75])
  pinch(100, 200); await many([0, 60], [.25, 61], [1 / 3, 62]) // a beat is 64 px, the grid is half a beat
  is.deepEqual(move(34 + 1, 60, 0, -32), [[0, .25, 61], [.25, .25, 62], [1 / 3, .25, 63]]); is.deepEqual(move(34 + 1, 61, 40, 0), [[.5, .25, 61], [.75, .25, 62], [.5 + 1 / 3, .25, 63]])
  c.close()
})

// Report db988ff2: with the scale Chromatic a tap on a key did nothing. Now the scale becomes Major with that key.
await check('AutoPitch: a key while the scale is Chromatic', async () => {
  const [{ AutoPitch }, { vx }] = await Promise.all(['/packs/voice/autopitch.tsx', '/packs/voice/state.ts'].map(f => vite.ssrLoadModule(f)))
  start(); vx.set({ keyRoot: 'C', scale: 'Chromatic' })
  const c = open(() => AutoPitch({})); c.draw(); vx.set({ keyMenu: true }); project.set({ past: [] })
  const key = (n: string) => { const p = all(c.draw()).find(e => /vx-root/.test(e.props.cls) && e.props.children === n).props; return { ...p, look: p.cls.replace('vx-root', '').trim() } }, tap = (n: string) => { const k = key(n); if (!k.off) k.onClick() }, now = () => [vx.get().keyRoot, vx.get().scale]
  is.deepEqual([key('C').look, key('G').look], ['', ''], 'no key is chosen and none is dim')
  tap('G'); is.deepEqual([now(), key('G').look, key('Major').look], [['G', 'Major'], 'sel', 'sel'])
  undo(); is.deepEqual(now(), ['C', 'Chromatic'], 'one step back'); tap('G')
  tap('Minor'); tap('A'); is.deepEqual(now(), ['A', 'Minor'], 'another scale stays')
  tap('Chromatic'); is.deepEqual([now(), key('A').look], [['A', 'Chromatic'], '']); tap('Major'); is.deepEqual(now(), ['A', 'Major'], 'the key is still there')
  tap('Custom'); tap('D'); is.deepEqual([now(), key('D').look], [['A', 'Custom'], 'dim'], 'an own scale has no key')
  c.close(); vx.set({ keyMenu: false })
})

// Two tools that BandLab does not have (a planned difference since Dec 30 2026).
await check('the note editor: Duplicate and Zoom to Selection', async () => {
  const { NoteEditor } = await vite.ssrLoadModule('/packs/beats/notes.tsx'), wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  start(); song.newKeys('Saw'); store.clock.set(0); project.set({ snap: true })
  const at = track(), region = (id: string, start: number, dur: number, ...n: number[][]) => ({ id, start, dur, wave: 'silent', notes: n.map(([t, m, d = .25]) => ({ t, d, m, v: .5 })) }), put = (...regions: object[]) => { store.editTrack(at.id, { regions }); project.set({ past: [] }); store.clock.set(1); store.clock.set(0) }
  put(region('r', 0, 2, [0, 60], [.5, 62], [1, 64, .5])) // row 62 is in the middle, a beat is 128 px
  const node = { clientWidth: 434, clientHeight: 640, style: {}, className: '', getBoundingClientRect: () => ({ left: 0, top: 0, width: 434 }) }, c = open(() => NoteEditor({ t: track(), low: 0, high: 127 }), node), list = () => all(c.draw()), field = () => list().find(e => e.props.className === 'bx-midi').props
  const y = (m: number) => 320 + (62 - m) * 32, names = (cls: string) => list().filter(e => e.props.className === cls).map(e => e.props['aria-label']), tool = (name: string) => list().find(e => e.props['aria-label'] === name).props.onClick()
  const hold = async (px: number, py: number) => { const e = { clientY: py, isPrimary: true, stopPropagation: none }; field().onPointerDown(finger('pointerdown', 1, px, performance.now(), e)); await wait(430); page.dispatchEvent(finger('pointerup', 1, px, performance.now(), e)) }
  /** Chooses all notes and takes a tool of the note at this place. */
  const everyNote = async (name: string, px: number, m: number) => { await hold(430, 10); tool('Select All'); await hold(px, y(m)); tool(name) }
  const parts = () => track().regions.map((r: any) => [r.dur, ...r.notes.map((n: any) => [+n.t.toFixed(3), n.m])])
  await everyNote('Duplicate', 40, 60)
  is.deepEqual(parts(), [[2, [0, 60], [.5, 62], [1, 64], [1.5, 60], [2, 62], [2.5, 64]]]); is.deepEqual(names('bx-note sel'), ['note C4', 'note D4', 'note E4']); is.equal(project.get().past.length, 1)
  await hold(34 + 1.6 * 128, y(60)); tool('Duplicate'); is.deepEqual([parts()[0][0], ...parts()[0].slice(-3)], [4, [3, 60], [3.5, 62], [4, 64]], 'the copy of the copy: its region is one bar longer')
  undo(); undo(); is.deepEqual(parts(), [[2, [0, 60], [.5, 62], [1, 64]]], 'one step back for each copy')
  // Played a bit late: the copy is as late, from the next line of the grid on. Without Snap it begins where the last note ends.
  for (const [on, copy] of [[true, [[.52, 60], [.75, 62]]], [false, [[.45, 60], [.68, 62]]]] as const) { project.set({ snap: on }); put(region('r', 0, 2, [.02, 60, .2], [.25, 62, .2])); await everyNote('Duplicate', 40, 60); is.deepEqual(parts()[0].slice(-2), copy) }
  // The copy of the last note begins in the next region. Behind the end of its own region it was lost.
  project.set({ snap: true }); put(region('r', 0, 2, [0, 60], [3, 62, .5]), region('q', 2, 2)); await everyNote('Duplicate', 40, 60)
  is.deepEqual(parts(), [[2, [0, 60], [3, 62], [3.5, 60]], [2, [2.5, 62]]]); undo(); is.deepEqual(parts(), [[2, [0, 60], [3, 62]], [2]], 'also one step')
  // The same for a finger that takes a note into the next region, and for Quantize. The finger always sees the note.
  put(region('r', 0, 2, [0, 60], [3, 62, .5]), region('q', 2, 2)); const px = 34 + 3.2 * 128, go = (type: string, by: number) => { const e = finger(`pointer${type}`, 1, px + by, performance.now(), { clientY: 320, isPrimary: true, stopPropagation: none }); type === 'down' ? field().onPointerDown(e) : page.dispatchEvent(e) }
  go('down', 0); go('move', 96); go('move', 192); is.equal(names('bx-note').length, 2, 'under the finger'); go('up', 192)
  is.deepEqual([parts(), names('bx-note').length], [[[2, [0, 60]], [2, [.5, 62]]], 2]); undo(); is.deepEqual(parts(), [[2, [0, 60], [3, 62]], [2]])
  put(region('r', 0, 2, [0, 60], [3.8, 62]), region('q', 2, 2)); await everyNote('Quantize', 34 + 3.85 * 128, 62); list().find(e => e.type === 'button' && e.props.children === '1/8').props.onClick()
  is.deepEqual([parts(), names('bx-note sel').length], [[[2, [0, 60]], [2, [0, 62]]], 2]); undo(); is.deepEqual([parts(), names('bx-note sel').length], [[[2, [0, 60], [3.8, 62]], [2]], 2]); tool('Done')
  // Copy from two regions: the notes keep their distances. Before, each had the time inside its own region, and the last one came first.
  put(region('r', 0, 2, [1, 60], [3, 62]), region('q', 2, 2, [.5, 64])); await everyNote('Copy', 34 + 1.1 * 128, 60)
  put(region('r', 0, 8)); await hold(34 + .1 * 128, y(60)); tool('Paste'); is.deepEqual(parts(), [[8, [0, 60], [2, 62], [3.5, 64]]])
  // Zoom to four beats: 16 px are free on each side (the page has 400 px beside the names), and the middle row is in the middle.
  put(region('r', 0, 16, [2, 62], [3, 61], [5, 67, 1])); await everyNote('Zoom to Selection', 34 + 2.1 * 128, 62)
  const marks = () => list().filter(e => /^bx-note/.test(e.props.className ?? '')).map(e => [Math.round(e.props.style.left), Math.round(e.props.style.width)]); is.deepEqual(marks(), [[185, 21], [277, 21], [461, 90]], 'a beat is 92 px')
  project.set({ snap: false }); field().onClick({ clientX: 0, clientY: 0 }); const beatAt = (px: number, py: number) => { store.editTrack(at.id, { regions: [region('r', 0, 16)] }); field().onClick({ clientX: px, clientY: py }); const n = track().regions[0].notes[0]; return [+n.t.toFixed(2), n.m] }
  is.deepEqual([beatAt(34 + 16, 320), beatAt(34 + 384, 320 + 3 * 32)], [[2, 64], [6, 61]])
  // Twelve bars fit too, although two fingers do not go so far out. They go on from there without a jump.
  put(region('r', 0, 24, [0, 64], [47, 64, 1])); await everyNote('Zoom to Selection', 34 + 5, 62); is.deepEqual(marks(), [[1, 4], [361, 6]])
  const two = (type: string, id: number, px: number) => { const e = finger(`pointer${type}`, id, px, performance.now(), { clientY: 600, isPrimary: true, stopPropagation: none }); type === 'down' ? field().onPointerDown(e) : page.dispatchEvent(e) }
  two('down', 1, 184); two('down', 2, 284); two('move', 1, 134); two('move', 2, 334); two('up', 2, 334); two('up', 1, 134); is.deepEqual(marks()[1], [722, 13], 'two times as wide')
  c.close()
})

// Report bf332a5d: the zoom of the note editor jumped. The notes got their new place one picture before their new width, and at the end the first finger put them back to the place from before the zoom.
await check('two fingers zoom: what is between them stays there, and nothing jumps at the end', async () => {
  const [{ NoteEditor }, { timeline, useWindow }] = await Promise.all(['/packs/beats/notes.tsx', '/screens/Timeline.tsx'].map(f => vite.ssrLoadModule(f))), wait = (ms: number) => new Promise(r => setTimeout(r, ms)), { clock } = store
  start(); song.newKeys('Saw'); project.set({ snap: false }); clock.set(4) // beat 8 is in the middle, at 234 px
  const at = track(), fresh = () => store.editTrack(at.id, { regions: [{ id: 'r', start: 0, dur: 16, wave: 'silent', notes: [{ t: 8, d: 1, m: 60, v: .8 }] }] })
  fresh(); project.set({ past: [] })
  const node = { clientWidth: 434, clientHeight: 640, style: {}, className: '', getBoundingClientRect: () => ({ left: 0, top: 0, width: 434 }) }, c = open(() => NoteEditor({ t: track(), low: 0, high: 127 }), node), field = () => all(c.draw()).find(e => e.props.className === 'bx-midi').props
  const e = (px: number, py = 100) => ({ clientY: py, isPrimary: true, stopPropagation: none }), down = (id: number, px: number, py?: number) => field().onPointerDown(finger('pointerdown', id, px, performance.now(), e(px, py))), go = (type: string, id: number, px: number, py?: number) => page.dispatchEvent(finger(`pointer${type}`, id, px, performance.now(), e(px, py)))
  /** The beat at this place, from a new note there. */
  const beatAt = (px: number) => { fresh(); field().onClick({ clientX: px, clientY: 100 }); return +track().regions[0].notes.at(-1).t.toFixed(3) }
  down(1, 134); down(2, 334); go('move', 1, 94); go('move', 2, 494); await wait(40)
  is.equal(beatAt(294), 8, 'the middle of the fingers went from 234 to 294, and beat 8 with it')
  go('up', 2, 494); go('move', 1, 99); is.equal(beatAt(299), 8, 'one finger goes on from there')
  await wait(8); go('move', 1, 119); await wait(8); go('move', 1, 139); go('up', 1, 139); await wait(60); is.equal(beatAt(339), 8, 'no slide after a zoom')
  down(1, 134, 100); down(2, 134, 300); go('move', 2, 134, 200); go('up', 2, 134, 200); go('up', 1, 134); is.equal(+(beatAt(234) - beatAt(134)).toFixed(3), +(100 / 128).toFixed(3), 'one finger above the other: half the distance, half the width')
  // The row of the note is in the middle of the page. A second finger puts the note back.
  fresh(); project.set({ past: [] }); const before = track().regions[0].notes, x = 134 + (8 - beatAt(134)) * 128 + 20; fresh(); project.set({ past: [] })
  down(1, x, 320); go('move', 1, x + 30, 320); is.notEqual(track().regions[0].notes[0].t, 8, 'one finger moves the note')
  down(2, x + 100, 320); go('move', 1, x - 60, 320); go('up', 1, x - 60, 320); go('up', 2, x + 100, 320); is.deepEqual([track().regions[0].notes, project.get().past.length], [before, 0])
  c.close()
  is.match(readFileSync('web/packs/beats/notes.tsx', 'utf8'), /flushSync\(\(\) => \{ setWide\(.*paint\(\) \}\)/, 'the width and the place come in one picture')
  // The song: the play line is the fixed place. The zoom begins without a jump, and the song does not slide on.
  clock.set(20); ui.set({ zoom: 1 })
  const touch = (id: number, px: number) => timeline.onPointerDown(finger('pointerdown', id, px, performance.now(), { target: { closest: () => null } }))
  /** The part of the song that is drawn: from and to, in widths of the screen around the play line. */
  const drawn = () => { const px = 40 * ui.get().zoom, w = 411, [a, b] = open(() => useWindow(px)).draw(); return [a, b].map(x => (x - clock.get() * px) / w) }
  is.equal(drawn()[1] - drawn()[0], 3)
  touch(1, 100); touch(2, 200); send('move', 2, 211); await wait(40); { const [a, b] = drawn(); is.ok(a <= -.5 && b >= .5 && b - a < 1.3, `a zoom draws only the screen: ${a} to ${b}`) } is.ok(ui.get().zoom > 1 && ui.get().zoom < 1.02, `the first step: ${ui.get().zoom}`)
  send('move', 2, 320); await wait(40); is.equal(ui.get().zoom, 2); send('up', 2, 320); is.equal(+(drawn()[1] - drawn()[0]).toFixed(3), 3, 'then all of it again')
  for (const px of [96, 92, 88]) { await wait(8); send('move', 1, px) } send('up', 1, 88); const there = clock.get(); await wait(60); is.equal(clock.get(), there, 'the song stands still')
})

// Report c06d5436: the project did not move any more, it only zoomed. A region that goes to another track is a new element. The list took the finger at that moment, and the browser says so only to the old element.
await check('the list takes a finger from an element that is gone: the next finger is alone', async () => {
  const [{ NoteEditor }, { dragRegion, moving, timeline }] = await Promise.all(['/packs/beats/notes.tsx', '/screens/Timeline.tsx'].map(f => vite.ssrLoadModule(f))), wait = (ms: number) => new Promise(r => setTimeout(r, ms)), { clock } = store
  start(); store.addTrack('One', 'voice'); store.addTrack('Two', 'voice'); const [one, two] = project.get().tracks.slice(-2), region = { id: 'r', start: 0, dur: 8, wave: 'loud' }
  store.editTrack(one.id, { regions: [region] }); project.set({ selectedRegion: 'r', past: [], snap: false }); clock.set(4); ui.set({ zoom: 1 })
  /** A finger on an element of the page: first the page hears it, then the element. */
  const touch = (id: number, px: number, py: number, go: (e: any) => void) => { const at = Object.assign(new EventTarget(), { isConnected: true, closest: () => null }), e = finger('pointerdown', id, px, performance.now(), { clientY: py, isPrimary: true, target: at, stopPropagation: none }); page.dispatchEvent(e); go(e); return at }
  const move = (id: number, px: number, py: number) => page.dispatchEvent(finger('pointermove', id, px, performance.now(), { clientY: py })), gone = (at: any, id: number) => { at.isConnected = false; at.dispatchEvent(finger('pointercancel', id, 0, performance.now())) }
  const a = touch(1, 300, 200, e => dragRegion(e, 'r', 'move', (y: number) => y < 150 ? two.id : one.id)); move(1, 300, 100)
  is.equal(project.get().tracks.at(-1).regions[0].id, 'r', 'the region is on the other track'); gone(a, 1); is.equal(moving.get().id, null, 'no finger holds the region')
  touch(2, 300, 700, timeline.onPointerDown); move(2, 280, 700); move(2, 200, 700); await wait(40)
  is.deepEqual([+clock.get().toFixed(2), ui.get().zoom], [6, 1], 'one finger moves the song'); await wait(100); page.dispatchEvent(finger('pointerup', 2, 200, performance.now()))
  // The same in the note editor.
  song.newKeys('Saw'); const keys = track(), node = { clientWidth: 434, clientHeight: 640, style: {}, className: '', getBoundingClientRect: () => ({ left: 0, top: 0, width: 434 }) }, c = open(() => NoteEditor({ t: track(), low: 0, high: 127 }), node), field = () => all(c.draw()).find(e => e.props.className === 'bx-midi').props
  const beatAt = (px: number) => { store.editTrack(keys.id, { regions: [{ id: 'k', start: 0, dur: 16, wave: 'silent', notes: [] }] }); field().onClick({ clientX: px, clientY: 100 }); return track().regions[0].notes.at(-1).t }
  store.editTrack(keys.id, { regions: [{ id: 'k', start: 0, dur: 16, wave: 'silent', notes: [] }] }); const wide = beatAt(234) - beatAt(134), first = beatAt(134)
  store.editTrack(keys.id, { regions: [{ id: 'k', start: 0, dur: 16, wave: 'silent', notes: [] }] }); gone(touch(3, 300, 300, field().onPointerDown), 3); touch(4, 300, 300, field().onPointerDown); move(4, 200, 300); await wait(140)
  is.deepEqual([beatAt(234) - beatAt(134), +(beatAt(134) - first).toFixed(3)], [wide, +(100 / 128).toFixed(3)], 'one finger moves the notes')
  page.dispatchEvent(finger('pointerup', 4, 200, performance.now())); c.close()
})

// A chosen region that went straight up stayed on its track, or stopped one track away: the list took the finger to scroll.
await check('a chosen region goes straight up to another track, and the list stays', async () => {
  const { RegionBox } = await vite.ssrLoadModule('/screens/Arrange.tsx')
  start(); store.addTrack('One', 'voice'); store.addTrack('Two', 'voice'); const [one, two] = project.get().tracks.slice(-2), region = { id: 'r', start: 0, dur: 8, wave: 'loud' }, other = { id: 'q', start: 9, dur: 2, wave: 'loud' }
  store.editTrack(one.id, { regions: [region, other] })
  /** A finger goes straight up on region r. Does the browser scroll the list with it? */
  const up = (sel: boolean, also: string[] = []) => {
    project.set({ selectedRegion: sel ? 'r' : 'q', transport: 'stopped' }); ui.set({ also, slot: null })
    const at = Object.assign(new EventTarget(), { isConnected: true, closest: () => null }), body = all(open(() => (RegionBox as any).type({ r: region, t: one, px: 40, sel, more: false, shown: false, rowAt: (y: number) => y < 150 ? two.id : one.id })).draw()).find(e => e.props['data-id'] === 'r')
    const e = finger('pointerdown', 1, 300, performance.now(), { clientY: 200, isPrimary: true, target: at, currentTarget: at, stopPropagation: none }); page.dispatchEvent(e); body.props.onPointerDown(e)
    const moves = () => { const m = new Event('touchmove', { cancelable: true }); at.dispatchEvent(m); return !m.defaultPrevented }, before = moves()
    page.dispatchEvent(finger('pointermove', 1, 300, performance.now(), { clientY: 100 })); at.isConnected = false; const after = moves()
    page.dispatchEvent(finger('pointerup', 1, 300, performance.now(), { clientY: 100 })); at.dispatchEvent(new Event('touchend'))
    const where = project.get().tracks.findIndex((t: any) => t.regions.some((q: any) => q.id === 'r')); if (where === project.get().tracks.length - 1) undo()
    return [before, after, moves(), where - project.get().tracks.length + 2]
  }
  is.deepEqual(up(true), [false, false, true, 1], 'it goes to the other track, and the list is free again')
  is.deepEqual(up(false), [true, true, true, 0], 'a region that is not chosen: the list scrolls')
  is.deepEqual(up(true, ['q']), [true, true, true, 0], 'many regions move only in time: the list scrolls')
  ui.set({ also: [] })
})

// A track below the screen needed a second drag, and a drag that began at the left edge moved the song (8.00 to 5.99 s).
await check('a region that moves scrolls the list at its edges, and the song only when the finger goes to the side', async () => {
  const { dragRegion } = await vite.ssrLoadModule('/screens/Timeline.tsx'), { clock } = store, doc = (globalThis as any).document, was = { querySelector: doc.querySelector, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, rect: (globalThis as any).DOMRect }
  let frame: any = null, now = 0
  const list = { scrollTop: 0, getBoundingClientRect: () => ({ top: 50, bottom: 450 }) }, frames = (n: number) => { for (let i = 0; i < n; i++) frame?.(now += 16) }
  Object.assign(globalThis, { requestAnimationFrame: (f: any) => { frame = f; return 1 }, cancelAnimationFrame: () => { frame = null }, DOMRect: class { left = 0; right = 411; width = 411 } }); doc.querySelector = (s: string) => s === '.lanes' ? list : null
  const go = (x0: number, y0: number, x: number, y: number, n = 60) => {
    start(); for (let i = 0; i < 12; i++) store.addTrack(`T${i}`, 'voice'); const all = project.get().tracks.slice(-12); store.editTrack(all[2].id, { regions: [{ id: 'r', start: 8, dur: 4, wave: 'loud' }] })
    project.set({ selectedRegion: 'r', past: [], snap: false }); ui.set({ also: [], zoom: 1 }); clock.set(12); list.scrollTop = 0; now = performance.now()
    const at = Object.assign(new EventTarget(), { isConnected: true, closest: () => null })
    dragRegion(finger('pointerdown', 1, x0, 0, { clientY: y0, isPrimary: true, target: at, stopPropagation: none }) as any, 'r', 'move', (y: number) => all[Math.floor((y - 50 + list.scrollTop) / 84)]?.id)
    for (const part of [.5, 1]) page.dispatchEvent(finger('pointermove', 1, x0 + (x - x0) * part, 0, { clientY: y0 + (y - y0) * part })); frames(n); page.dispatchEvent(finger('pointerup', 1, x, 0, { clientY: y })); at.dispatchEvent(new Event('touchend'))
    const i = all.findIndex(t => project.get().tracks.find((q: any) => q.id === t.id).regions.length); return [i, project.get().tracks.at(i - 12).regions[0].start, Math.round(list.scrollTop), clock.get(), project.get().past.length]
  }
  const far = go(300, 260, 300, 700); is.ok(far[2] > 150 && far[0] === Math.floor((399 + far[2]) / 84), `the lowest track on the screen: ${far}`); is.deepEqual([far[1], far[3], far[4]], [8, 12, 1])
  is.deepEqual(go(300, 260, 300, 340), [3, 8, 0, 12, 1], 'not at an edge'); is.deepEqual(go(70, 260, 70, 150), [1, 8, 0, 12, 1], 'up at the left edge: the song stands still')
  const side = go(70, 260, 50, 260); is.ok(side[3] < 12 && side[1] < 8, 'to the side: it still goes')
  Object.assign(globalThis, { requestAnimationFrame: was.raf, cancelAnimationFrame: was.caf, DOMRect: was.rect }); doc.querySelector = was.querySelector
})

await check('a drag while the song plays goes on from the new place. While only one note of Retune plays, it stays still', async () => {
  const [{ timeline }, { stage }] = await Promise.all(['/screens/Timeline.tsx', '/engine.ts'].map(f => vite.ssrLoadModule(f))), { clock } = store
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), drag = async (own: boolean) => {
    start(); project.set({ snap: false }); ui.set({ zoom: 1 }); clock.set(12); if (own) stage({ ...project.get() }); store.play(); is.equal(project.get().transport, 'playing')
    timeline.onPointerDown(finger('pointerdown', 1, 300, 0, { target: { closest: () => null } })); send('move', 1, 270); send('move', 1, 200); is.equal(project.get().transport, 'stopped'); await wait(70); send('up', 1, 200); await wait(40)
    const at = [project.get().transport, clock.get() > 12]; store.stop(); stage(null); return at
  }
  is.deepEqual(await drag(false), ['playing', true]); is.deepEqual(await drag(true), ['stopped', true])
})

// Report 4f533c6d: a double tap on a region opens its big page. Report 1881c4bc: Save without a change.
await check('a double tap on a region, and Save without a change', async () => {
  const [{ RegionBox }, { Save }, keep] = await Promise.all(['/screens/Arrange.tsx', '/packs/edit/project.tsx', '/keep.ts'].map(f => vite.ssrLoadModule(f)))
  start(); const pad = track().id; song.newKeys('Saw'); store.addTrack('Voice', 'voice'); const [keys, voice] = project.get().tracks.slice(-2)
  store.editTrack(keys.id, { regions: [{ id: 'k', start: 0, dur: 2, wave: 'silent', notes: [{ t: 0, d: 1, m: 60, v: .8 }] }] }); store.editTrack(voice.id, { regions: [{ id: 'v', start: 0, dur: 2, wave: 'beat' }] })
  const opened = (id: string, pause: number) => {
    ui.set({ slot: null, panel: null, trackView: null, also: [] }); project.set({ selectedRegion: null, selectedTrack: pad }); bx.reset()
    const t = project.get().tracks.find((t: any) => t.id === id), c = open(() => (RegionBox as any).type({ r: t.regions[0], t, px: 40, sel: project.get().selectedRegion === t.regions[0].id, more: false, shown: false }))
    for (const time of [1000, 1100 + pause]) { const b = all(c.draw()).find(e => e.type === 'button')!, e = { stopPropagation: none, preventDefault: none, target: { closest: () => null } }; b.props.onPointerDown(finger('pointerdown', 1, 50, time, e)); page.dispatchEvent(finger('pointerup', 1, 50, time + 50)); b.props.onClick(finger('click', 1, 50, time + 50, e)) }
    return [ui.get().slot, ui.get().trackView, bx.get().mode, project.get().selectedRegion]
  }
  is.deepEqual(opened(keys.id, 100), ['virtualInstruments', null, 'midi', 'k'], 'notes'); is.deepEqual(opened(voice.id, 100), [null, voice.id, 'keys', 'v'], 'a sound')
  is.deepEqual(opened(voice.id, 500), [null, null, 'keys', 'v'], 'two slow taps only show and hide the tools')
  const press = async () => { ui.set({ toast: null }); all(open(() => Save({ close: none })).draw()).find(e => e.type === 'button')!.props.onClick(); for (let i = 0; i < 50 && !ui.get().toast; i++) await new Promise(r => setTimeout(r, 10)); return ui.get().toast?.text ?? ui.get().toast }
  await keep.saveProject('One'); is.equal(await press(), 'No changes to save')
  store.editTrack(voice.id, { vol: .3 }); is.equal(await press(), 'Project saved'); is.equal(await press(), 'No changes to save'); is.equal(keep.library.get()[0].revs.length, 2)
})

// Report b3e57237: with Automation open, a drag beside the lanes did nothing. With one track that is most of the page.
await check('Automation: the empty place moves the song, and a touch that stops the song makes no point', async () => {
  const [{ Automation }, { pointsOf }] = await Promise.all(['/packs/edit/timeline.tsx', '/auto.ts'].map(f => vite.ssrLoadModule(f))), { clock } = store
  Object.assign(globalThis, { requestAnimationFrame: (f: any) => setTimeout(() => f(performance.now()), 16), cancelAnimationFrame: clearTimeout, DOMRect: class { left = 0; width = 411 } })
  document.querySelector = () => null
  start(null); ui.set({ screen: 'studio', mixer: false, trackView: null, zoom: 1 }); clock.set(0)
  const parts = all(open(() => Automation({ close: none })).draw()), touch = parts.filter(e => e.props.className === 'ed-lane'), empty = touch.find(e => !e.props['aria-label'])!, lane = touch.find(e => e.props['aria-label'])!
  const e = (x: number) => ({ clientX: x, isPrimary: true, target: { closest: () => null }, currentTarget: { getBoundingClientRect: () => ({ top: 0 }) } })
  const down = (el: any, x: number) => { send('down', 1, x, performance.now()); el.props.onPointerDown(finger('pointerdown', 1, x, performance.now(), e(x))) }
  const up = (x: number) => page.dispatchEvent(finger('pointerup', 1, x, performance.now(), e(x)))
  /** A click comes to the lane when the page lets it through. */
  const tap = (x: number) => { let goes = true; down(lane, x); up(x); page.dispatchEvent(finger('click', 1, x, performance.now(), { detail: 1, stopPropagation: () => { goes = false } })); if (goes) lane.props.onClick(finger('click', 1, x, 0, e(x))) }
  const flick = async (el: any) => { down(el, 300); for (const x of [260, 200, 140]) { await new Promise(r => setTimeout(r, 8)); send('move', 1, x, performance.now()) } up(140) }
  is.ok(empty, 'the empty place takes the finger')
  await flick(empty); is.ok(clock.get() > 3, `the song moved to ${clock.get()} s`)
  tap(300); is.equal(pointsOf(track(), 'volume').length, 0, 'the touch only stops the song')
  tap(300); is.equal(pointsOf(track(), 'volume').length, 1, 'the next tap makes a point')
  // Two fingers on a point zoom. Before, they moved it.
  const [was] = pointsOf(track(), 'volume'), dot = () => all(open(() => Automation({ close: none })).draw()).find(e => e.type === 'button' && e.props.onDoubleClick), steps = project.get().past.length
  const on = (id: number, x: number) => { send('down', id, x); dot().props.onPointerDown(finger('pointerdown', id, x, 0, { ...e(x), stopPropagation: none, currentTarget: { parentElement: { getBoundingClientRect: () => ({ top: 0 }) } } })) }
  on(1, 300); send('move', 1, 340); is.ok(pointsOf(track(), 'volume')[0][0] > was[0], 'one finger moves it')
  on(2, 380); send('move', 2, 460); await new Promise(r => setTimeout(r, 40)); send('up', 2, 460); send('up', 1, 340)
  is.deepEqual([pointsOf(track(), 'volume'), project.get().past.length], [[was], steps], 'the second finger puts it back'); is.ok(ui.get().zoom > 1, 'and zooms'); ui.set({ zoom: 1 })
})

// Report 97112dad: with the Mixer open, the button opened Automation, and Automation closed itself at once. So nothing came.
await check('the Automation button in the open Mixer', async () => {
  const [{ Automation }, { Ruler }, { Transport }, { mixerOpen }] = await Promise.all(['/packs/edit/timeline.tsx', '/screens/Timeline.tsx', '/screens/Bottom.tsx', '/screens/Panel.tsx'].map(f => vite.ssrLoadModule(f)))
  const press = () => all(open(() => Ruler({ automation: true })).draw()).findLast(e => e.type === 'button')!.props.onClick(), close = () => ui.set({ slot: null, panel: null })
  const mix = () => all(open(() => Transport()).draw()).find(e => e.props['aria-label'] === 'Mixer')!.props
  /** What a person sees: the lanes of Automation, the open Mixer. */
  const seen = () => [ui.get().slot === 'automation' && all(open(() => Automation({ close })).draw()).some(e => e.props['aria-label']?.startsWith('Automation lane')) && ui.get().slot === 'automation', mixerOpen(ui.get())]
  for (const [from, mixer] of [['the Mixer', true], ['the tracks', false]] as const) {
    start(null); ui.set({ screen: 'studio', mixer, slot: null, panel: null, trackView: null })
    press(); is.deepEqual([...seen(), mix()['aria-pressed']], [true, false, false], `from ${from}: the lanes show`)
    press(); is.deepEqual([...seen(), mix()['aria-pressed']], [false, mixer, mixer], `the second press goes back to ${from}`)
    press(); close(); is.deepEqual(seen(), [false, mixer], `Close too goes back to ${from}`)
    press(); mix().onClick(); is.deepEqual(seen(), [false, true], 'the Mixer button opens the Mixer')
  }
  ui.set({ mixer: false })
})

await check('a sticker stays where the finger leaves it', async () => {
  const { Layer } = await vite.ssrLoadModule('/packs/video/layers.tsx'), canvas = { getContext: () => null, getBoundingClientRect: () => ({ x: 0, y: 0 }) }
  Object.assign(globalThis, { devicePixelRatio: 1 }); Object.assign(document, { fonts: { load: async () => {} }, createElement: () => canvas })
  /** The first finger lands on the sticker, in the middle of a film of 400 px. */
  const at = (run: () => void) => {
    let items = [{ id: 1, kind: 'sticker', name: 'Vinyl', x: .5, y: .5, size: .3, turn: 0 }]
    const layer = open(() => Layer({ items, box: { x: 0, y: 0, w: 400, h: 700 }, bin: { x: 200, y: 660 }, off: false, hidden: null, change: (next: any) => { items = next }, write: none, moving: none, remove: none }), canvas)
    all(layer.draw()).find(e => e.props.onPointerDown).props.onPointerDown(finger('pointerdown', 1, 200, 0, { target: { closest: () => ({ dataset: { item: '1' } }) } }))
    run(); layer.close()
    return items[0].x
  }
  // A slow phone gives the last piece of the way only with the end of the touch.
  is.equal(at(() => { send('move', 1, 260); send('move', 1, 292); send('up', 1, 300) }), .75, 'one finger')
  is.equal(at(() => { send('move', 1, 260); send('cancel', 1, 300) }), .5, 'the system took the finger')
  is.equal(at(() => { send('move', 1, 260); send('down', 2, 360); send('move', 2, 380); send('up', 2, 380); send('move', 1, 270); send('up', 1, 300) }), .75, 'two fingers')
  is.equal(at(() => { send('move', 1, 203); send('up', 1, 204) }), .5, 'a tap')
})

await check('the part of the track begins where the finger leaves it', async () => {
  const { Trim } = await vite.ssrLoadModule('/packs/video/trim.tsx'), wave = { style: {}, getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: 60 }) }, { peaks } = engine, heard: number[] = []
  engine.peaks = async () => null; Object.assign(globalThis, { requestAnimationFrame: () => 0, cancelAnimationFrame: none })
  /** A track of 20 s on a wave of 400 px. The finger lands in the window. */
  const at = (run: () => void) => {
    const part = open(() => Trim({ m: { track: { clip: 'c', name: 'Song', seconds: 20, from: 0 }, take: { seconds: 8 } }, hear: (s: number) => { heard.push(s) }, hush: none, close: none }), wave), slider = () => all(part.draw()).find(e => e.props.role === 'slider').props
    slider().onPointerDown(finger('pointerdown', 1, 80, 0))
    run(); const from = slider()['aria-valuenow']; part.close()
    return [from, heard.at(-1)]
  }
  is.deepEqual(at(() => { send('move', 1, 140); send('move', 1, 190); send('up', 1, 200) }), [6, 6], 'the last piece comes with the end of the touch')
  is.deepEqual(at(() => { send('move', 1, 160); send('cancel', 1, 0) }), [4, 4], 'the system took the finger')
  engine.peaks = peaks
})

await check('AudioStretch: a finger that is still down when the page closes, and Play during a drag', async () => {
  const [{ Stretch }, deck] = await Promise.all(['/packs/tools/more.tsx', '/packs/tools/deck.ts'].map(f => vite.ssrLoadModule(f))), was = { ...engine }, sent: string[] = []
  for (const k of ['seek', 'hand', 'play', 'stop']) engine[k] = () => { sent.push(k) }
  const drag = async (label: string, run: () => void, playing = false) => {
    await deck.enter(); deck.deck.set({ file: { clip: 'c', name: 'Song', seconds: 20 }, end: 20, at: 5, playing })
    const page = open(() => Stretch({ close: none }))
    all(page.draw()).find(e => e.props['aria-label'] === label).props.onPointerDown(finger('pointerdown', 1, 200, 0, { isPrimary: true, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 400 }) } }))
    const go = (type: string, x: number) => globalThis.dispatchEvent(finger(`pointer${type}`, 1, x, 0, { isPrimary: true }))
    go('move', 180); sent.length = 0; run(); go('move', 100); go('up', 100)
  }
  for (const label of ['Song', 'Position']) { await drag(label, deck.leave); is.deepEqual(sent, [], `${label}: the song of the Studio stays at its place`) }
  await drag('Song', deck.toggle, true); is.equal(deck.deck.get().playing, true, 'the finger that leaves the wave does not stop the song'); deck.leave()
  Object.assign(engine, was)
})

// Report ce91582d: a slider to play softer by hand, with a switch in the settings. BandLab has none on a phone.
await check('the Velocity slider: softer notes, and nothing changes while it is off', async () => {
  const [{ Fingers, Instruments }, { Settings }, { Slider }, { view: turned }, midi] = await Promise.all(['/packs/beats/play.tsx', '/screens/Settings.tsx', '/ui/index.tsx', '/wide.ts', '/midi-in.ts'].map(f => vite.ssrLoadModule(f))), { levels } = await vite.ssrLoadModule('/engine.ts')
  const doc = (globalThis as any).document, was = { ...engine }, found = doc.elementFromPoint, { lastTake } = store, sent: [number, number][] = []
  const put = (velocity: boolean, hard: number) => project.set({ hard, settings: { ...project.get().settings, velocity } }), round = (l: number[][]) => l.map(n => n.map(x => +x.toFixed(3)))
  Object.assign(engine, { touch: (_: string, m: number, v: number) => { if (v) sent.push([m, v]) }, heardAt: (when: number) => when / 1000 }); levels.round = 0
  // The switch: off at the start, and it is the one in Studio Settings.
  is.deepEqual([store.emptyProject.settings.velocity, store.emptyProject.hard], [false, 1])
  const key = { dataset: { m: '60' }, getBoundingClientRect: () => ({ top: 0, height: 100 }) }
  doc.elementFromPoint = () => ({ closest: (s: string) => s === '[data-m]' ? key : null })
  start(); song.newKeys('Saw'); let t = track(); Object.assign(lastTake, { start: 0, track: t.id, notes: [] }); project.set({ transport: 'recording' })
  const keysOf = () => open(() => Fingers({ t, style: {}, children: null }), { contains: () => true, querySelectorAll: () => [] }).draw(), play = (time: number) => { keysOf().props.onPointerDown(finger('pointerdown', 1, 5, time, { clientY: 50, target: {} })); send('up', 1, 5, time + 100) }
  put(false, 0); play(0); put(true, 1); play(500); put(true, .5); play(1000); put(true, 0); play(1500)
  is.deepEqual(round(sent.splice(0)), [[60, .75], [60, .75], [60, .45], [60, .15]], 'off and full are the sound from before; the left end still sounds')
  is.deepEqual(round(lastTake.notes.map((n: any) => [n.t, n.v])), [[0, .75], [1, .75], [2, .45], [3, .15]], 'the take has the same notes')
  // A MIDI keyboard tells how hard its keys go down.
  midi.keyboards.set({ list: [{ id: 'usb', name: 'K' }] }); ui.set({ screen: 'studio' }); midi.play('usb', [0x90, 62, 127, 62, 0]); is.deepEqual(sent.splice(0), [[62, 1]])
  // The pads, and the pads of the editor, which has no slider.
  project.set({ transport: 'stopped' }); doc.elementFromPoint = found; start(song.newPad('One')); t = track(); put(true, .5)
  for (const small of [false, true]) { press(open(() => pads.PadButton({ t, i: 0, pad: padsNow()[0], small, sel: false })).draw(), 1, 50); send('up', 1, 50) }
  is.deepEqual(round(sent.splice(0)), [[36, .48], [36, .8]])
  // Where it stands: over the keys (under the knobs) and the pads; on a phone on its side in the head, and the keys stay as they are.
  const look = (Page: any) => { const page = all(open(Page).draw()), p = page.find(e => /^(Keyboard|Pads)$/.test(e.type?.name)), grid = all(open(() => p.type(p.props)).draw())[0]; return [page.find(e => e.type?.name === 'Velocity')?.props.top ?? (page.some(e => e.type?.name === 'Velocity') ? 'head' : 'none'), p.props.style?.top ?? grid.props.style?.top ?? 'css'] }
  const both = (velocity: boolean) => { put(velocity, 1); return [['Studio Grand', Instruments], ['Saw', Instruments], ['', pads.Sampler]].map(([inst, Page]: any) => { start(song.newPad('One')); if (inst) song.newKeys(inst); return look(Page) }) }
  is.deepEqual(both(false), [['none', 149], ['none', 248], ['none', 167]]); is.deepEqual(both(true), [[145, 185], [244, 284], [163, 203]])
  turned.set({ wide: true }); is.deepEqual([both(false), both(true)], [[['none', 149], ['none', 149], ['none', 'css']], [['head', 149], ['head', 149], ['head', 'css']]]); turned.set({ wide: false })
  for (const how of [{ mode: 'midi' }, { editing: true }]) { bx.set(how); is.ok(!all(open(pads.Sampler).draw()).some(e => e.type?.name === 'Velocity'), 'not over the notes, not in the editor') } bx.reset()
  // The line: a finger that first goes down moves it too, and a screen reader moves it with the arrow keys.
  const { Velocity } = view, line = () => { const e = all(open(() => Velocity({})).draw()).find(e => e.type === Slider); return open(() => Slider(e.props)).draw() }, node = { getBoundingClientRect: () => ({ left: 0, width: 200 }) }
  line().props.onPointerDown(finger('pointerdown', 1, 190, 0, { stopPropagation: none, currentTarget: node })); page.dispatchEvent(finger('pointermove', 1, 190, 10, { clientY: 12 })); send('move', 1, 100, 20); send('up', 1, 100, 30); is.equal(project.get().hard, .5)
  // The phone turns, or the page of the notes opens, while a finger is on the line: the line is gone, and its value stays.
  const box = { left: 0, width: 200 }, gone = { getBoundingClientRect: () => box }
  line().props.onPointerDown(finger('pointerdown', 1, 190, 2000, { stopPropagation: none, currentTarget: gone })); send('move', 1, 100, 2010); box.width = 0; send('move', 1, 120, 2020); send('up', 1, 120, 2030); is.equal(project.get().hard, .5)
  const arrow = (key: string) => line().props.onKeyDown({ key, preventDefault: none }); arrow('ArrowLeft'); is.equal(project.get().hard, .4); arrow('ArrowRight'); arrow('ArrowUp'); is.equal(project.get().hard, .6); is.deepEqual([line().props.tabIndex, line().props['aria-valuenow'], line().props['aria-label']], [0, 60, 'Velocity'])
  is.equal(open(() => Slider({ label: 'x', value: 1, onChange: none })).draw().props.tabIndex, undefined, 'the other sliders stay as they are')
  const css = readFileSync(`${import.meta.dirname}/packs/beats/beats.css`, 'utf8'); is.match(css, /\.bx-hard \.slider \{ flex: 1; touch-action: none; \}/)
  const px = (r: RegExp) => +(css.match(r)?.[1] ?? NaN); is.ok(px(/\.wide \.bx-hard \.slider::after \{ right: -(\d+)px/) <= px(/\.wide \.bx-hard \{[^}]*margin-right: (\d+)px/) + px(/\.wide \.bx-headpills \{[^}]*gap: (\d+)px/), 'on its side: the touch area of the line ends before the octave button')
  Object.assign(engine, was); put(false, 1); project.set({ transport: 'stopped' })
})

// One hand turns a knob and the other one moves a slider: the slider ended the undo step of the knob, and each move after it was a step of its own.
await check('two hands on two controls are one undo step, and a second finger can tap two times', async () => {
  const { Knob, Slider } = await vite.ssrLoadModule('/ui/index.tsx'), { gesture } = store, steps = () => project.get().past.length, node = { getBoundingClientRect: () => ({ left: 0, width: 200 }) }
  start(); project.set({ past: [] }); let value = .5
  const turn = (v: number) => song.setData(track().id, { cut: v }), slide = (v: number) => { value = v; song.setData(track().id, { amount: v }) }
  const knob = all(open(() => Knob({ label: 'Cut', value: .5, onChange: turn })).draw()).find(e => e.type === 'svg'), line = open(() => Slider({ label: 'Amount', value, start: 1, onChange: slide })).draw()
  const down = (e: any, id: number, x: number, time: number) => e.props.onPointerDown(finger('pointerdown', id, x, time, { stopPropagation: none, currentTarget: node, isPrimary: id === 1 })), up = (id: number, y: number) => page.dispatchEvent(finger('pointermove', id, 0, 0, { clientY: y }))
  down(knob, 1, 0, 0); up(1, -20); up(1, -30); down(line, 2, 20, 10); send('move', 2, 60, 20); send('move', 2, 100, 30); send('up', 2, 100, 40); up(1, -40); up(1, -50); up(1, -60); send('up', 1, 0, 60)
  is.deepEqual([steps(), value, (track().data as any).cut], [1, .5, 1]); undo(); is.deepEqual([(track().data as any).cut, (track().data as any).amount], [undefined, undefined])
  // The next turn is a step of its own, also when the phone lost the end of a finger before.
  gesture.start(); gesture.clear(); for (const id of [3, 4]) { down(knob, id, 0, 0); up(id, -20); up(id, -40); send('up', id, 0, 50) } is.equal(steps(), 2)
  // The first finger holds a key. The browser makes no click for the second one.
  const before = steps(); for (const time of [1000, 1120]) { down(line, 2, 90, time); send('up', 2, 90, time + 40) } is.deepEqual([value, steps()], [1, before + 1])
  for (const time of [3000, 3120]) { down(line, 1, 90, time); send('up', 1, 90, time + 40) } is.equal(steps(), before + 1, 'the first finger has its click')
})

await vite.close()
is.equal(red, 0, `${red} red`)
console.log('fingers: ok')
process.exit()
