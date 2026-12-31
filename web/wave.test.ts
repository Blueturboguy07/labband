// The wave of a region stays where it is and keeps its detail after a tap, a trim, a cut, a move, Reverse, a new tempo and a zoom (GitHub issue 24).
// There is no page here: the wave is drawn with small hooks, and the test reads its height at places of the song.
import { strict as is } from 'node:assert'
import * as React from 'react'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, on = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, on, { window: globalThis, innerWidth: 411, innerHeight: 800, location: { hash: '' }, document: { ...on, hidden: false }, matchMedia: () => ({ matches: false, ...on }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ project, clock, trim, part }, { engine }, { Waveform }] = await Promise.all(['/store.ts', '/engine.ts', '/screens/Timeline.tsx'].map(f => vite.ssrLoadModule(f)))

/** Draws an element again and again, like a page. Gives the pieces of the wave: their place and their line of tops. */
function page() {
  const kept = new Map<string, any[]>(), inside = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
  let cells: any[] = [], n = 0, later: (() => void)[] = []
  const same = (a: any[], b: any[]) => a && a.length === b.length && a.every((x, i) => Object.is(x, b[i])), cell = (make: () => any) => cells[n++] ??= make()
  const effect = (run: () => any, deps: any[]) => { const c = cell(() => ({})); if (!same(c.deps, deps)) { c.deps = deps; later.push(() => { c.end?.(); c.end = run() }) } }
  const hooks = { useRef: (v: any) => cell(() => ({ current: v })), useState: (v: any) => [cell(() => ({ v })).v, none], useMemo: (f: () => any, deps: any[]) => { const c = cell(() => ({})); if (!same(c.deps, deps)) { c.v = f(); c.deps = deps } return c.v }, useCallback: (f: any) => (n++, f), useEffect: effect, useLayoutEffect: none, useSyncExternalStore: (_: any, get: () => any) => get(), useDebugValue: none }
  const walk = (e: any, path: string): any[] => {
    if (Array.isArray(e)) return e.flatMap((x, i) => walk(x, `${path}/${x?.key ?? i}`))
    if (!e?.props) return []
    const type = e.type?.type ?? e.type
    if (typeof type !== 'function') return type === 'svg' ? [e.props] : walk(e.props.children, path)
    const was = inside.H, name = `${path}/${type.name}`
    if (!kept.has(name)) kept.set(name, [])
    inside.H = hooks; cells = kept.get(name)!; n = 0
    let out; try { out = type(e.props) } finally { inside.H = was }
    return walk(out, name)
  }
  return (e: any) => {
    const list = walk(e, ''); later.forEach(f => f()); later = []
    return list.map(({ style, viewBox, children }) => ({ left: style.left as number, width: style.width as number, back: /-1/.test(style.transform ?? ''), n: +viewBox.split(' ')[2], tops: (children.props.d as string).slice(1, -1).split('L').map(p => -p.split(' ')[1]) }))
  }
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), PPS = 40
/** The sound: 60 s, each 5 ms as loud as `loud` says. The short list knows only the loudest of each 20 ms. */
const loud = (t: number) => t < 0 || t >= 60 ? 0 : .2 + .7 * (Math.sin(Math.floor(t * 200) * 12.9898) * 43758.5453 % 1 + 1) / 2, asked: number[] = []
engine.peaks = async () => ({ rate: 50, seconds: 60, values: Uint8Array.from({ length: 3000 }, (_, i) => 255 * Math.max(...[0, 1, 2, 3].map(k => loud(i / 50 + k / 200 + .001)))) })
engine.ends = async (_: string, from: number, to: number, count: number) => {
  asked.push(from)
  return Float32Array.from({ length: count * 2 }, (_, i) => { const a = from + (to - from) * (i >> 1) / count, b = a + (to - from) / count; let top = 0; for (let t = a + 1e-5; t < b; t += .0025) top = Math.max(top, loud(t)); return i % 2 ? -top / 2 : top })
}
const show = page(), state = { zoom: 4, tempo: 120 }
const draw = (r: object) => { project.set({ tempo: state.tempo }); const px = PPS / 120 * state.tempo * state.zoom; return { px, pieces: show(React.createElement(Waveform, { r, px } as any)), r: r as any } }
/** The height of the wave at a place (s) in the song. */
const heightAt = ({ px, pieces, r }: ReturnType<typeof draw>, at: number) => { const x = (at - r.start) * px, p = pieces.find(p => x >= p.left - .01 && x < p.left + p.width - .5)!, k = (x - p.left) / p.width; return p.tops[Math.floor((p.back ? 1 - k : k) * p.n + 1e-3)] }
const line = (d: ReturnType<typeof draw>, from: number, to: number, count = 300) => Array.from({ length: count }, (_, i) => +heightAt(d, from + (to - from) * (i + .5) / count).toFixed(2))
/** How often the height changes. */
const detail = (v: number[]) => v.filter((x, i) => x !== v[i - 1]).length
const good = async (r: object) => { draw(r); await wait(5); draw(r); await wait(70); return draw(r) }

let red = 0
const check = async (name: string, run: () => unknown) => { try { await run(); console.log(`  ok ${name}`) } catch (e) { red++; console.log(`  RED ${name}: ${(e as Error).message.split('\n').slice(0, 3).join(' ')}`) } }
const r = { id: 'r', start: 1, dur: 30, offset: 2, len: 60, clip: 'a', wave: 'loud' }
clock.set(1)
const first = await good(r), before = line(first, 1.2, 3), calls = asked.length
await check('the first picture has all its detail', () => { is.ok(detail(before) > 200, `${detail(before)} changes`) })
for (const [name, next, from] of [
  ['a trim of the start', trim(r, 'start', .13, .1), 1.2], ['a trim of the end', trim(r, 'end', -28, .1), 1.2], ['a longer start', trim(r, 'start', -.5, .1), 1.2],
  ['a cut', { ...part(r, 1.7, 31), id: 'other' }, 1.75], ['fades and gain', { ...r, fadeIn: 1, gain: 3 }, 1.2],
] as [string, any, number][]) await check(`${name}: the wave stands still and keeps its detail at once`, () => { is.deepEqual(line(draw(next), from, 3), line(first, from, 3)) })
await check('a move takes the same wave along', () => { is.deepEqual(line(draw({ ...r, start: 1.5 }), 1.7, 3.5), before) })
await check('none of these asked the core again', async () => { await wait(70); is.equal(asked.length, calls) })
await check('Reverse shows the same wave turned around', () => {
  const turned = { ...r, dur: 2, reversed: true }
  const a = line(draw(turned), 1.2, 2.8).reverse(), b = line(draw({ ...r, dur: 2 }), 1.2, 2.8), other = a.filter((x, i) => x !== b[i]).length
  is.ok(other < 15, `${other} of 300 places are not the same`) // the pieces overlap by half a px
})
await check('another tempo draws the same pieces', () => {
  state.tempo = 90
  const slow = draw({ ...r, start: 4 / 3, dur: 40, speed: .75 })
  state.tempo = 120; clock.set(1)
  is.deepEqual(slow.pieces.map(p => [p.left.toFixed(3), p.tops]), draw(r).pieces.map(p => [p.left.toFixed(3), p.tops]))
})
await check('a zoom shows the wave of the zoom before until the new one is there', async () => {
  state.zoom = 8
  const at = line(draw(r), 1.2, 2.4, 100), then = line(await good(r), 1.2, 2.4, 100)
  is.ok(at.every((v, i) => v >= then[i] - .011), 'the old wave has the tops of the new one')
  is.ok(detail(at) > 80, `${detail(at)} changes`)
  state.zoom = 4
})
await check('the outline of a chosen region does not move its wave', () => {
  const css = readFileSync(new URL('./screens/screens.css', import.meta.url), 'utf8')
  is.doesNotMatch(css.match(/\n\.region\.sel \{[^}]*\}/)![0], /border|padding/)
  is.match(css, /\.region\.sel::after \{[^}]*border: 2px/)
  is.doesNotMatch(css, /\n\.region\.sel svg/, 'and the wave keeps its color')
})
await vite.close()
console.log(red ? `wave: ${red} RED` : 'wave: ok')
process.exit(red ? 1 : 0)
