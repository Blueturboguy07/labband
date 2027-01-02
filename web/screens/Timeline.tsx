// The time axis: ruler, regions, waveforms, and the fingers on them. The playhead stays in the middle; the song moves under it.
// Things that move with the song sit in a "song" layer that is moved by a transform, so React does not draw while the song plays.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer, type RefObject } from 'react'
import { Icon } from '../ui'
import { LETTERS, drums, patternSeconds } from '../packs/beats/song'
import { drag, fling, holdList, muteClick, SLOP, still } from '../feel'
import { engine, levels, source } from '../engine'
import { say } from '../device'
import { grid, LINE } from '../grid'
import { barSeconds, beatSeconds, carve, clock, edit, gesture, lastTake, loopSeconds, makeStore, pick, play, project, pulled, reach, regionOf, seek, shortest, songEnd, stop, trim, ui, useClock, withRegion, type Project, type Region, type Track } from '../store'
import { own } from '../lang'
import { appBox, view } from '../wide'
import { EDGE, bandEnd, edgeWay } from '../rules'

/** `off`: no sound comes from the track (mute, or another track is solo). Then its color is almost grey. */
export const colorVar = (t: Pick<Track, 'color'> & { frozen?: boolean }, off = false) => ({ '--c': off ? `var(--mute-${t.color})` : t.frozen ? 'var(--frozen)' : `var(--track-${t.color})` }) as CSSProperties
export const PPS = 40 // pixels per second at zoom 1 and 120 BPM. A beat has the same width at every tempo.
export const usePps = () => PPS / 120 * project.use(p => p.tempo) * ui.use(u => u.zoom)
/** On a whole point of the screen. Between two points all lines and letters get soft, in each picture in another way. */
export const sharp = (x: number) => Math.round(x * devicePixelRatio) / devicePixelRatio

/** Moves an element with the song. `ruler` does not go below zero in a count-in. */
export function useSong(ref: RefObject<HTMLElement | null>, pps: number, ruler = false) {
  useLayoutEffect(() => clock.on(t => { if (ref.current) ref.current.style.transform = `translate3d(${sharp(-(ruler ? Math.max(0, t) : t) * pps)}px,0,0)` }), [pps, ruler])
}
export function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(window.innerWidth)
  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return width
}
/** While two fingers zoom, each step draws everything again. So only the screen itself is there, and what is near it comes when a finger goes up. */
const zooms = makeStore({ on: false })
/** The part of the song (in px from its start) that is on the screen or near it. It changes once per screen width, in a zoom four times. */
export function useWindow(pps: number): [number, number] {
  const w = view.use(v => v.width), now = zooms.use(z => z.on), part = now ? w / 4 : w, page = useClock(t => Math.floor(t * pps / part))
  return now ? [page * part - w / 2, (page + 1) * part + w / 2] : [(page - 1) * w, (page + 2) * w]
}

// Fingers on the time axis
let stopFling = () => {}
const fingers = new Map<number, { x: number; y: number }>()
let mode: 'off' | 'wait' | 'pan' | 'pinch' | 'dead' = 'off', x0 = 0, y0 = 0, from = 0, d0 = 0, zoom0 = 1, still2 = true, slides = true, wider = 0, down2 = 0, lastTap2 = 0
let path: [number, number][] = []
const span = () => { const [a, b] = [...fingers.values()]; return Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)) }
export const pps = () => PPS / 120 * project.get().tempo * ui.get().zoom
const free = () => { const t = project.get().transport; return t === 'stopped' || t === 'playing' }
let resume = false, leftOnly = false
/** Puts back what the first finger took. */
let putBack = () => {}
/** While the song plays, a drag stops it. After the drag it plays on from the new place. While only one note of Retune plays, the song stays still after it. */
const scrub = (t: number) => { if (project.get().transport === 'playing') { resume = source() === project.get(); stop() } seek(t) }
/** The grid of the playhead, in seconds. */
export const gridLine = () => { const p = project.get(); return grid(beatSeconds(p), p.beats, pps()) }
/** With Snap on, the playhead goes to the nearest line of the grid when the song comes to rest. */
export const release = () => {
  const p = project.get(), g = gridLine()
  if (p.snap && free()) seek(Math.round(clock.get() / g) * g)
  if (resume) { resume = false; play() }
}
/** The song moves only after 20 px, so a tap on a region stays a tap. */
const PAN = 20
function anchor(x: number, y: number) { x0 = x; y0 = y; from = clock.get(); path = [[performance.now(), x]] }
/** The largest zoom shows 5 ms of sound 40 px wide, so a finger can take the shortest piece. Far more than 4 million px from its start, a web view has no exact places: a song over 8 minutes gets less. */
const zoomed = (z: number) => { const p = project.get(), most = Math.min(8000, 4e6 / Math.max(1, clock.get(), songEnd(p))) * 120 / PPS / p.tempo; return Math.min(Math.max(8, most), Math.max(.15, z)) }
const zoom = () => { wider = 0; if (!zooms.get().on) zooms.set({ on: true }); ui.set({ zoom: zoomed(zoom0 * span() / d0) }) }
function onMove(e: PointerEvent) {
  const f = fingers.get(e.pointerId)
  if (!f) return
  f.x = e.clientX; f.y = e.clientY
  if (mode === 'pinch' && fingers.size > 1) {
    const d = span()
    // The zoom begins after these 10 px and without them. With them, the song jumped at the first step.
    if (still2 && Math.abs(d - d0) > 10) { still2 = false; d0 += Math.sign(d - d0) * 10 }
    // Both fingers move before a picture: one step for both.
    if (!still2) wider ||= requestAnimationFrame(zoom)
    return
  }
  if (mode === 'wait') {
    const dx = f.x - x0, dy = f.y - y0
    if (Math.abs(dy) >= SLOP && Math.abs(dy) > Math.abs(dx) || leftOnly && dx > SLOP) { mode = 'dead'; return }
    if (Math.abs(dx) < PAN) return
    if (!free()) { mode = 'dead'; return }
    mode = 'pan'
    muteClick()
    x0 += Math.sign(dx) * PAN
    // On the page of one track, the tools of a region go away with the first move of the song. The region stays chosen.
    if (ui.get().trackView && ui.get().slot === 'regionToolbar' && !ui.get().panel) ui.set({ slot: null })
  }
  if (mode === 'pan') {
    const now = performance.now()
    path = [...path.filter(p => now - p[0] < 90), [now, f.x]]
    scrub(from - (f.x - x0) / pps())
  }
}
function onUp(e: PointerEvent) {
  if (wider) { cancelAnimationFrame(wider); zoom() }
  if (!fingers.delete(e.pointerId)) return
  if (mode === 'pinch' && fingers.size === 1) {
    muteClick()
    zooms.set({ on: false })
    const now = performance.now()
    if (still2 && now - down2 < 300) { if (now - lastTap2 < 500) { ui.set({ zoom: 1 }); lastTap2 = 0 } else lastTap2 = now }
    const [f] = fingers.values()
    mode = 'pan'
    anchor(f.x, f.y)
    return
  }
  if (fingers.size) return
  for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, onUp as EventListener)
  window.removeEventListener('pointermove', onMove)
  if (mode === 'pan') {
    const now = performance.now(), [t, x] = path[0], v = !slides || now - path.at(-1)![0] > 60 || e.type !== 'pointerup' ? 0 : (e.clientX - x) / Math.max(8, now - t)
    stopFling = fling(v, dx => { const t = clock.get() - dx / pps(); if (free()) scrub(t); return t > 0 && free() }, release)
  }
  mode = 'off'
}
/** A hold begins something new: this finger does not move the song any more. False when the song moves already, or with two fingers. */
export const rest = () => { if (mode !== 'wait' || fingers.size > 1 || project.get().transport !== 'stopped') return false; mode = 'dead'; return true }
/** Drag to move in time, pinch to zoom, two fingers twice = zoom 1. A vertical drag stays with the list. */
export const timeline = {
  onPointerDown(e: ReactPointer) {
    if (e.button) return
    leftOnly = !!(e.target as HTMLElement).closest('.names, .mixlayer') // a pull to the right opens the mixer
    stopFling()
    if (!fingers.size) {
      window.addEventListener('pointermove', onMove)
      for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, onUp as EventListener)
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.size === 1) { mode = 'wait'; putBack = () => {}; slides = true; anchor(e.clientX, e.clientY) }
    // The finger that stays after a pinch moves the song, but the song does not slide on.
    if (fingers.size === 2) { putBack(); putBack = () => {}; mode = 'pinch'; slides = false; d0 = span(); zoom0 = ui.get().zoom; still2 = true; down2 = performance.now() }
  },
  onWheel(e: React.WheelEvent) {
    if (e.ctrlKey) ui.set({ zoom: zoomed(ui.get().zoom * Math.exp(-e.deltaY / 200)) })
    else if (e.deltaX && free()) seek(clock.get() + e.deltaX / pps())
  },
}
/** This finger takes a region or a point, not the song. A second finger zooms: then `back` puts it back. False when this is the second finger: the timeline gets it. */
export function takes(e: ReactPointer, back: () => void) {
  if (fingers.size) return false
  e.stopPropagation()
  timeline.onPointerDown(e)
  mode = 'dead'; putBack = back
  return true
}

/** An end of the cycle band moves in beats, or freely with Snap off. The band stays at least one beat long. Like in the reference, the song scrolls while the finger is at the screen edge, so the band reaches each part of a song. */
function pullBand(e: ReactPointer, end: 'cycleFrom' | 'cycleTo', bar: number) {
  e.stopPropagation()
  const { beats, cycleFrom, cycleTo, snap } = project.get(), from = end === 'cycleFrom' ? cycleFrom : cycleTo, px = pps(), app = appBox(), grabbed = clock.get() + e.clientX / px
  let x = e.clientX, frame = 0, last = 0, rolled = false
  const place = () => {
    project.set({ [end]: bandEnd([cycleFrom, cycleTo], end === 'cycleFrom' ? 0 : 1, from + (clock.get() + x / px - grabbed) * px / bar, beats, snap) })
  }
  const roll = (time: number) => {
    const way = edgeWay(x, app.left + 56, app.right), at = clock.get()
    if (way && (way > 0 || at > 0) && project.get().transport === 'stopped') { rolled = true; seek(at + way * ROLL * Math.min(50, time - last) / 1000 / px); place() }
    last = time
    frame = requestAnimationFrame(roll)
  }
  drag(e, {
    axis: 'x', start: () => { last = performance.now(); frame = requestAnimationFrame(roll) },
    move: (_, __, m) => { x = m.clientX; place() },
    end: () => { cancelAnimationFrame(frame); if (rolled) release() },
  })
}

const two = (n: number) => String(n).padStart(2, '0')
const clockText = (s: number) => [`${two(Math.trunc(s / 60))}:${two(Math.trunc(s % 60))}`, `.${Math.trunc((s * 10) % 10 + Math.sign(s) * 1e-6)}`]
function Clock() {
  const text = useClock(t => clockText(t).join('|')).split('|')
  return <span className="t abs clock">{text[0]}<em>{text[1]}</em></span>
}

export function Ruler({ automation, touch = timeline }: { automation?: boolean; touch?: typeof timeline }) {
  const p = project.use(s => ({ tempo: s.tempo, beats: s.beats, note: s.note, cycle: s.cycle, cycleFrom: s.cycleFrom, cycleTo: s.cycleTo, snap: s.snap }))
  const px = usePps(), [a, b] = useWindow(px), ref = useRef<HTMLDivElement>(null), auto = ui.use(u => u.slot === 'automation')
  useSong(ref, px, true)
  const bar = barSeconds(p) * px, beat = beatSeconds(p) * px, step = beat < LINE ? 4 : 1, parts = beat < LINE ? 0 : [512, 256, 128, 64, 32, 16, 8, 4, 2].find(k => beat / k >= 14) ?? 1
  const first = Math.max(0, Math.floor(a / bar)), count = Math.ceil((b - a) / bar) + 1
  /** In a large zoom a bar is wider than the screen: only its lines near the screen are there. */
  const skip = (n: number) => Math.max(0, Math.floor((a - n * bar) / beat * parts) - 1)
  return <>
    <Clock />
    {/* Android gives a touch to the nearest element that takes a tap. The empty tap keeps the low part of the ruler from going to the region under it. */}
    <div className="abs ruler" {...touch} onClick={() => {}}>
      <div ref={ref} className="song">
        <button className={p.cycle ? 'band on' : 'band'} aria-label="Cycle" aria-pressed={p.cycle} style={{ left: p.cycleFrom * bar, width: (p.cycleTo - p.cycleFrom) * bar }} onPointerDown={e => e.stopPropagation()} onClick={() => project.set({ cycle: !p.cycle })}>
          {p.cycle && (['cycleFrom', 'cycleTo'] as const).map(k => <span key={k} className="grab" aria-label={k === 'cycleFrom' ? 'Cycle start' : 'Cycle end'} style={k === 'cycleFrom' ? { left: -10 } : { right: -10 }} onPointerDown={e => pullBand(e, k, bar)} />)}
        </button>
        {Array.from({ length: count }, (_, n) => first + n).map(n => <span key={n}>
          <i className={n % step ? '' : 'bar'} style={{ left: n * bar }}>{n % step === 0 && <small>{n + 1}</small>}</i>
          {Array.from({ length: Math.max(0, Math.min(p.beats * parts - 1, Math.ceil((b - n * bar) / beat * parts)) - skip(n)) }, (_, i) => skip(n) + i).map(k => <i key={k} className={(k + 1) % parts ? 'part' : ''} style={{ left: n * bar + (k + 1) * beat / parts }} />)}
        </span>)}
      </div>
    </div>
    <button className="tool" style={{ left: 'calc(100% - 40px)' }} aria-pressed={p.snap} onClick={() => { project.set({ snap: !p.snap }); ui.set({ toast: `Snap to Grid is ${p.snap ? 'Off' : 'On'}` }) }}><span aria-label="Snap to Grid"><Icon name="magnet" size={19} />{!p.snap && <i className="slash" />}</span></button>
    {automation && <button className="tool" style={{ left: 47, width: 44, justifyContent: 'flex-end', paddingRight: 4 }} aria-pressed={auto || undefined} onClick={() => ui.set({ slot: auto ? null : 'automation' })}><span aria-label="Automation" className={auto ? 'lit' : ''}><Icon name="auto" size={16} /></span></button>}
  </>
}

// Loudness curves of sound files, asked once from the core.
const curves = new Map<string, Curve | null>(), asked = new Set<string>(), waiting = new Set<() => void>()
/** A region without its file is silent. One message is enough for all of them. */
let lost = false
export function useCurve(clip?: string) {
  const [, draw] = useState(0)
  useEffect(() => {
    if (!clip || curves.has(clip)) return
    const f = () => draw(n => n + 1)
    waiting.add(f)
    if (!asked.has(clip)) { asked.add(clip); engine.peaks(clip).then(c => { curves.set(clip, c); waiting.forEach(w => w()) }, e => { asked.delete(clip); if (e?.message === 'clip_missing' && !lost) { lost = true; ui.set({ toast: say(e) }) } }) }
    return () => { waiting.delete(f) }
  }, [clip])
  return clip ? curves.get(clip) ?? null : null
}
export const outline = (v: number[]) => `M${v.map((a, i) => `${i} ${-a.toFixed(3)}`).join('L')}L${v.map((a, i) => `${v.length - 1 - i} ${v[v.length - 1 - i].toFixed(3)}`).join('L')}Z`
/** The shape between a line of tops and a line of bottoms. A quiet sound still shows a thin line. */
const shapeOf = (v: ArrayLike<number>) => { const n = v.length / 2, mid = (i: number) => (v[i * 2] + v[i * 2 + 1]) / 2; let up = '', down = ''; for (let i = 0; i < n; i++) { up += `${i ? 'L' : 'M'}${i} ${(-Math.max(v[i * 2], mid(i) + .006)).toFixed(3)}`; const k = n - 1 - i; down += `L${k} ${(-Math.min(v[k * 2 + 1], mid(k) - .006)).toFixed(3)}` } return up + down + 'Z' }
export const CHUNK = 512
// Finer pieces of the wave for a large zoom. They belong to the sound file, not to a region: piece `k` begins with part k * 512 of the file, and a second has `lod` parts.
// So after a trim, a cut, a move, a loop, Reverse or a new tempo the same pieces show other parts of themselves: the wave stands still and keeps its detail. The core makes each piece once; the newest 600 stay.
const fine = new Map<string, Float32Array | null>(), pieceOf = (clip: string, lod: number, k: number) => `${clip} ${lod} ${k}`
export function useEnds(clip: string, lod: number, k: number, on: boolean) {
  const key = pieceOf(clip, lod, k), [, draw] = useState(0), kept = useRef<[string, Float32Array | null | undefined]>(['', null])
  useEffect(() => {
    if (!on || fine.has(key)) return
    let here = true
    // A fast scroll leaves the piece before it is needed. One part more than the width, so that two pieces meet.
    const timer = setTimeout(() => engine.ends(clip, k * CHUNK / lod, (k * CHUNK + CHUNK + 1) / lod, CHUNK + 1).then(v => { fine.set(key, v); if (fine.size > 600) fine.delete(fine.keys().next().value!); if (here) draw(n => n + 1) }, () => {}), 40)
    return () => { here = false; clearTimeout(timer) }
  }, [key, on])
  // A piece on the screen keeps its wave, also when it is not one of the newest 600 any more.
  if (fine.has(key) || kept.current[0] !== key) kept.current = [key, fine.get(key)]
  return on ? kept.current[1] ?? null : null
}
type Curve = { rate: number; values: Uint8Array; seconds?: number }
/** The length of a sound file (s). */
export const longOf = (c: Curve) => c.seconds ?? c.values.length / c.rate
/** What a piece shows until the core has made it: the same place from the pieces of other zooms, as fine as there are. Only a place that none of them has comes from the short list of `peaks`. */
export function standIn(clip: string, lod: number, k: number, curve: Curve, on: boolean, made: { get(key: string): Float32Array | null | undefined } = fine) {
  const v = new Float32Array(CHUNK * 2 + 2), zooms = [2, 4]
  for (let z = .5; lod * z >= 20; z /= 2) zooms.push(z)
  const near = on ? zooms.map(z => ({ z, all: Array.from({ length: Math.max(1, z) }, (_, j) => made.get(pieceOf(clip, lod * z, Math.floor(k * z) + j))) })).filter(x => x.all.some(Boolean)) : []
  for (let i = 0; i <= CHUNK; i++) {
    let top = -2, low = 2
    for (const { z, all } of near) {
      const at = Math.floor((k * CHUNK + i) * z) - Math.floor(k * z) * CHUNK
      for (let j = at; j < at + Math.max(1, z); j++) {
        const n = Math.min(all.length - 1, Math.floor(j / CHUNK)), p = all[n], q = Math.min(CHUNK, j - n * CHUNK) * 2
        if (!p) { top = -2; break }
        top = Math.max(top, p[q]); low = Math.min(low, p[q + 1])
      }
      if (top > -2) break
      low = 2
    }
    if (top < -1) {
      const x = Math.floor((k * CHUNK + i) / lod * curve.rate), y = Math.floor((k * CHUNK + i + 1) / lod * curve.rate), lo = Math.max(0, x), hi = Math.min(curve.values.length - 1, Math.max(lo, y - 1))
      top = 0
      if (y > 0) for (let j = lo; j <= hi; j++) if (curve.values[j] > top * 255) top = curve.values[j] / 255
      low = -top
    }
    v[i * 2] = top; v[i * 2 + 1] = low
  }
  return v
}
/** The wave of a sound file from `from` to `to` (s), or turned around, with `wide` px for each second. Only the pieces between `a` and `b` (px from its left edge) exist; a pinch stretches them and draws new ones at each doubling. */
export function FileWave({ clip, from, to, back, wide, a, b }: { clip: string; from: number; to: number; back: boolean; wide: number; a: number; b: number }) {
  const curve = useCurve(clip), w = Math.round(wide * 1e6) / 1e6, lod = PPS * 2 ** Math.round(Math.log2(w / PPS)), secs = CHUNK / lod
  a = Math.max(0, a) / w; b = Math.min(to - from, b / w)
  const [x, y] = back ? [to - b, to - a] : [from + a, from + b], first = Math.floor(x / secs + 1e-6), last = Math.ceil(y / secs - 1e-6)
  return <>{curve && b > a && Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i).map(k => <Chunk key={k} curve={curve} clip={clip} back={back} k={k} lod={lod} left={(back ? to - (k + 1) * secs : k * secs - from) * w} width={secs * w} />)}</>
}
const Chunk = memo(function Chunk({ curve, clip, back, k, lod, left, width }: { curve: Curve; clip: string; back: boolean; k: number; lod: number; left: number; width: number }) {
  const on = lod >= 20, real = useEnds(clip, lod, k, on) // far out, the short list of `peaks` is enough
  const d = useMemo(() => shapeOf(real ?? standIn(clip, lod, k, curve, on)), [real, curve, clip, lod, k])
  return <svg viewBox={`0 -1 ${CHUNK} 2`} preserveAspectRatio="none" aria-hidden="true" style={{ left: back ? left - .5 : left, width: width + .5, transform: back ? 'scaleX(-1)' : undefined }}><path d={d} /></svg>
})
/** The wave of a region. At another tempo the same second of the file is as wide as before, so nothing is drawn or asked for again. */
function ClipWave({ r, px }: { r: Region; px: number }) {
  const [a, b] = useWindow(px), speed = r.speed ?? 1, from = r.offset ?? 0
  return <FileWave clip={r.clip!} from={from} to={from + r.dur * speed} back={!!r.reversed} wide={px / speed} a={a - r.start * px} b={b - r.start * px} />
}
/** Demo shapes of the reference pictures. */
function DemoWave({ wave, dur }: { wave: Region['wave']; dur: number }) {
  const shape = wave === 'beat' ? [1, .45, .7, .25, .35, .15, .2, .08, .1, .05] : wave === 'melody' ? [.55, .52, .48, .43, .38, .32, .26, .2, .14, .08] : [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
  const n = Math.ceil(dur * 20)
  const points = Array.from({ length: n + 1 }, (_, i) => [i / 20, shape[i % 10] * (wave === 'loud' ? 1 : .9)])
  return <svg viewBox={`0 -1 ${dur} 2`} preserveAspectRatio="none" aria-hidden="true">
    <path d={`M${points.map(([t, v]) => `${t} ${-v}`).join('L')}L${points.reverse().map(([t, v]) => `${t} ${v}`).join('L')}Z`} />
  </svg>
}
function NotesView({ r, px }: { r: Region; px: number }) {
  const beat = beatSeconds(project.get()), list = r.notes!, lo = Math.min(...list.map(n => n.m)), hi = Math.max(...list.map(n => n.m)), rows = Math.max(8, hi - lo + 1)
  return <>{list.map((n, i) => <u key={i} style={{ left: n.t * beat * px, width: Math.max(2, n.d * beat * px - 1), top: `${8 + (hi - n.m + (rows - hi + lo - 1) / 2) / rows * 84}%`, height: `${Math.max(3, 84 / rows * .9)}%` }} />)}</>
}
export const Waveform = ({ r, px }: { r: Region; px: number }) => <>
  <i />{r.notes?.length ? <NotesView r={r} px={px} /> : r.clip ? <ClipWave r={r} px={px} /> : r.wave !== 'silent' && <DemoWave wave={r.wave} dur={r.dur} />}
</>

export function regionLabel(p: Project, t: Track, r: Region) {
  const at = (s: number) => { const beats = Math.floor(s / beatSeconds(p) + 1e-6); const b = beats % p.beats; return `bar ${Math.floor(beats / p.beats) + 1}${b ? ` beat ${b + 1}` : ''}` }
  return `${r.pattern !== undefined ? `Pattern ${LETTERS[r.pattern]}` : r.notes ? 'MIDI' : 'Audio'} region on ${own(t.name)}, from ${at(r.start)} to ${at(r.start + loopSeconds(p, r))}`
}

const AUDIO = new Set(['voice', 'guitar', 'bass'])
export const alike = (a: Pick<Track, 'kind'>, b: Pick<Track, 'kind'>) => a.kind === b.kind || AUDIO.has(a.kind) && AUDIO.has(b.kind)
/** A track of this kind can have the copied regions. */
export const fits = (t?: Track) => { const { clip, clips } = ui.get(); return !!clip && !!t && (!clips || clips.some(c => !c.kind || alike({ kind: c.kind }, t))) }
/** The chosen regions: the main one and the ones that a hold added. */
export const picked = () => { const m = project.get().selectedRegion; return m ? [m, ...ui.get().also] : [] }
/** A hold on a region adds it to the chosen ones, or takes it away. */
export function toggle(id: string) {
  const all = picked()
  pick(all.includes(id) ? all.filter(x => x !== id) : [...all, id])
  ui.set({ slot: picked().length ? 'regionToolbar' : null, panel: null })
}
/** The place of these regions together: from the first start to the last end, from the top track to the lowest one. */
export function spanOf(p: Project, ids: string[]) {
  const rows = p.tracks.flatMap((t, i) => t.regions.some(r => ids.includes(r.id)) ? [i] : []), all = p.tracks.flatMap(t => t.regions).filter(r => ids.includes(r.id))
  return all.length ? { from: Math.min(...all.map(r => r.start)), to: Math.max(...all.map(r => r.start + loopSeconds(p, r))), top: rows[0], low: rows.at(-1)! } : null
}
/** What a finger moves now: a light column marks the region, a thin line marks a cut edge. */
type Edge = 'start' | 'end' | 'move' | 'loop' | 'stretch'
export const moving = makeStore<{ id: string | null; edge: Edge }>({ id: null, edge: 'move' })
/** px in a second, for an end of the cycle band at the screen edge. */
const ROLL = 200
/** Drag a region or one of its ends. A region also goes to another track (`rowAt` gives the track under a y). At the screen edge the song scrolls, and at the upper and lower edge the list of the tracks.
 *  With many chosen regions, all of them move, and an end that moves takes the same end of all others with it.
 *  When the finger goes up, the region cuts what it covers. One drag is one undo step. A second finger zooms: it puts the region back. */
export function dragRegion(e: ReactPointer, id: string, edge: Edge, rowAt?: (y: number) => string | undefined) {
  let off = () => {}
  if (!takes(e, () => { off(); cancelAnimationFrame(frame); pulled.id = ''; gesture.drop(); moving.set({ id: null }) })) return
  const p = project.get(), before = p.tracks, r = before.flatMap(t => t.regions).find(r => r.id === id)!, home = before.find(t => t.regions.includes(r))!, px = pps(), g = grid(beatSeconds(p), p.beats, px)
  const snap = (t: number) => p.snap ? Math.round(t / g) * g : t
  const many = picked().includes(id) ? before.flatMap(t => t.regions).filter(q => q.id !== id && picked().includes(q.id)) : [], also = edge === 'loop' || edge === 'stretch' ? [] : many, first = Math.min(r.start, ...also.map(q => q.start))
  // Like in the reference: a loop handle does nothing while regions without a loop are chosen too.
  if (edge === 'loop' && many.some(q => q.pattern === undefined && !q.loop)) return
  // Up and down, one region goes to another track. Many regions stay on their tracks, so there the list still scrolls.
  if (rowAt && !also.length) holdList(e.target)
  const whole = loopSeconds(p, r), last = (q: Region) => q.start + loopSeconds(p, q)
  const looped = (q: Region, t: Track, long: number): Partial<Region> => { const inside = q.pattern !== undefined ? patternSeconds(p, drums(t).patterns[q.pattern]) : q.dur; return long > inside + .001 ? { dur: inside, loop: long / barSeconds(p) } : { dur: long, loop: undefined } }
  const leastOf = (q: Region) => Math.min(q.dur, q.clip ? Math.max(shortest(q), p.snap ? g : 0) : p.snap ? g : .1)
  /** One of many regions gets the change `by` at the same end. It stops at the next chosen region of its track. */
  const pull = (q: Region, t: Track, by: number): Region => {
    const near = t.regions.filter(x => x !== q && (x === r || also.includes(x))), min = leastOf(q)
    if (edge === 'end') by = Math.min(by, ...near.filter(x => x.start > q.start).map(x => Math.max(0, x.start - last(q))))
    else by = Math.max(by, ...near.filter(x => x.start < q.start).map(x => Math.min(0, last(x) - q.start)))
    if (q.pattern === undefined && !q.loop) return trim(q, edge === 'end' ? 'end' : 'start', by, min)
    return edge === 'end' ? { ...q, ...looped(q, t, Math.max(min, last(q) - q.start + by)) } : q
  }
  const least = leastOf(r), app = appBox()
  let x = e.clientX, y = e.clientY, target = home, frame = 0, drawn = performance.now()
  const list = edge === 'move' && rowAt && !also.length ? document.querySelector<HTMLElement>('.lanes') : null, view = list?.getBoundingClientRect()
  // Only a finger that goes to an edge scrolls. A drag can begin there, and then goes up or down.
  const left = Math.min(app.left + 56 + EDGE, x - SLOP), right = Math.max(app.right - EDGE, x + SLOP), high = view && Math.min(view.top + EDGE, y - SLOP), low = view && Math.max(view.bottom - EDGE, y + SLOP)
  const grabbed = clock.get() + x / px
  const place = () => {
    const d = clock.get() + x / px - grabbed
    if (edge === 'loop') {
      const long = Math.max(least, snap(r.start + whole + d) - r.start)
      return edit({ tracks: withRegion(before, id, looped(r, home, long)) })
    }
    if (edge === 'stretch') {
      const long = Math.max(r.dur / 4, Math.min(shortest(r), r.dur), Math.min(r.dur * 4, snap(r.start + r.dur + d) - r.start))
      return edit({ tracks: withRegion(before, id, { dur: long, speed: (r.speed ?? 1) * r.dur / long }) })
    }
    if (also.length && edge !== 'move') {
      const at = edge === 'start' ? r.start : r.start + r.dur, by = snap(at + d) - at
      return edit({ tracks: before.map(t => t.regions.some(q => q === r || also.includes(q)) ? { ...t, regions: t.regions.map(q => q === r || also.includes(q) ? pull(q, t, by) : q) } : t) })
    }
    if (also.length) {
      const by = Math.max(-first, snap(r.start + d) - r.start)
      return edit({ tracks: before.map(t => ({ ...t, regions: t.regions.map(q => q === r || also.includes(q) ? { ...q, start: q.start + by } : q) })) })
    }
    if (edge !== 'move') return edit({ tracks: withRegion(before, id, trim(r, edge, edge === 'start' ? snap(r.start + d) - r.start : snap(r.start + r.dur + d) - r.start - r.dur, least)) })
    const next = { ...r, start: Math.max(0, snap(r.start + d)) }, other = before.find(t => t.id === rowAt?.(view ? Math.max(view.top, Math.min(view.bottom - 1, y)) : y))
    target = other && alike(other, home) ? other : home
    edit({ tracks: before.map(t => t === target ? { ...t, regions: [...t.regions.filter(q => q !== r), next] } : t === home ? { ...t, regions: t.regions.filter(q => q !== r) } : t) })
  }
  // Near the screen edge the song scrolls by itself, and the list too.
  const roll = (now: number) => {
    const push = x < left ? x - left : x > right ? x - right : 0, at = clock.get(), way = !list ? 0 : y < high! ? y - high! : y > low! ? y - low! : 0, was = list?.scrollTop
    if (list && way) { list.scrollTop += ROLL * Math.max(-1, Math.min(1, way / EDGE)) * Math.min(50, now - drawn) / 1000; if (list.scrollTop !== was) place() }
    drawn = now
    if (push && (push > 0 || at > 0) && project.get().transport === 'stopped') { seek(at + Math.max(-EDGE, Math.min(EDGE, push)) / 4 / px); place() }
    frame = requestAnimationFrame(roll)
  }
  off = drag(e, {
    axis: rowAt ? undefined : 'x', start: () => { gesture.start(); if (edge === 'loop') pulled.id = id; moving.set({ id, edge }); frame = requestAnimationFrame(roll) },
    move: (_, __, m) => { x = m.clientX; y = m.clientY; place() },
    end: () => {
      cancelAnimationFrame(frame)
      pulled.id = ''
      if (also.length) edit({ tracks: project.get().tracks.map(t => { const mine = t.regions.filter(q => q.id === id || also.some(x => x.id === q.id)); return mine.length ? { ...t, regions: [...mine.reduce((l, m) => carve(l, m.start, m.start + reach(p, m)), t.regions.filter(q => !mine.includes(q))), ...mine] } : t }) })
      const now = project.get().tracks, own = now.find(t => t.regions.some(q => q.id === id)), mine = own?.regions.find(q => q.id === id), far = mine ? mine.start + reach(p, mine) : 0
      if (own && mine && own.regions.some(q => q !== mine && q.start < far - .001 && q.start + q.dur > mine.start + .001))
        edit({ tracks: now.map(t => t === own ? { ...t, regions: [...carve(t.regions.filter(q => q !== mine), mine.start, far), mine] } : t) })
      gesture.end()
      moving.set({ id: null })
      if (edge !== 'stretch' && ui.get().slot === 'regionToolbar') ui.set({ slot: null, panel: null })
    },
  })
}
/** The light column of a region that moves (or of all chosen ones), and the thin line of an edge that moves. */
export function MoveMark() {
  const { id, edge } = moving.use(), r = project.use(p => id ? regionOf(p, id) : undefined), px = usePps(), box = useRef<HTMLDivElement>(null)
  const all = r && edge === 'move' && ui.get().also.length && picked().includes(r.id) ? spanOf(project.get(), picked()) : null
  const at = all ? all.from : r ? edge === 'loop' ? r.start + loopSeconds(project.get(), r) : edge === 'end' || edge === 'stretch' ? r.start + r.dur : r.start : 0
  useLayoutEffect(() => clock.on(t => { if (box.current) box.current.style.transform = `translateX(${(at - t) * px}px)` }), [at, px, id])
  return r ? <div className="mark"><div ref={box} style={edge === 'move' ? { width: (all ? all.to - all.from : r.dur) * px } : { width: 1 }} /></div> : null
}

/** The part that is being recorded. It grows by itself. */
export function LiveTake({ track, style }: { track: string; style: CSSProperties }) {
  const on = project.use(p => p.transport === 'recording') && lastTake.track === track, px = usePps(), box = useRef<HTMLSpanElement>(null), wave = useRef<SVGPathElement>(null)
  useEffect(() => {
    if (!on) return
    let drawn = 0
    return clock.on(t => {
      const p = project.get(), from = levels.round ? p.cycleFrom * barSeconds(p) : lastTake.start, w = Math.max(0, (t - from) * px - 16)
      if (box.current) { box.current.style.width = `${w}px`; box.current.style.left = `${from * px}px` }
      if (!wave.current || still() || performance.now() - drawn < 60) return
      drawn = performance.now()
      const svg = wave.current.ownerSVGElement!, all = levels.wave
      if (all.length > 4) {
        // Each value is 5 ms of the take and has its place in the song. One group is at least 1 px.
        const step = Math.max(1, Math.round(200 / px)), end = Math.floor(all.length / 2 / step), first = Math.max(0, Math.floor(levels.since * 200 / step), end - Math.ceil(window.innerWidth * 200 / px / step)), some: number[] = []
        for (let i = first; i < end; i++) { let top = -1, low = 1; for (let k = i * step; k < (i + 1) * step; k++) { top = Math.max(top, all[k * 2]); low = Math.min(low, all[k * 2 + 1]) } some.push(top, low) }
        if (some.length < 4) return
        svg.setAttribute('viewBox', `0 -1 ${some.length / 2 - 1} 2`)
        svg.style.left = `${(first * step / 200 - levels.since) * px}px`
        svg.style.width = `${(some.length / 2 - 1) * step / 200 * px}px`
        return wave.current.setAttribute('d', shapeOf(some))
      }
      const v = levels.round ? levels.take.slice(levels.round) : levels.take, n = v.length
      if (n < 2) return
      const keep = Math.max(2, Math.ceil(window.innerWidth * n / Math.max(1, w))), cut = v.slice(-keep), step = Math.max(1, Math.floor(cut.length / 400)), some = cut.filter((_, i) => i % step === 0)
      svg.setAttribute('viewBox', `0 -1 ${Math.max(1, some.length - 1)} 2`)
      svg.style.left = `${w * (1 - cut.length / n)}px`
      svg.style.width = `${w * cut.length / n}px`
      wave.current.setAttribute('d', outline(some.map(a => Math.max(.01, a))))
    })
  }, [on, px])
  if (!on) return null
  return <span ref={box} className={still() ? 'region live full' : 'region live'} style={{ ...style, left: lastTake.start * px }}><i /><svg preserveAspectRatio="none" aria-hidden="true"><path ref={wave} /></svg></span>
}
