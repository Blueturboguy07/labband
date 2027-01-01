// The note editor. A tap adds or deletes a note, a drag moves it, its end changes the length. A hold opens the tools; a drag after the hold opens a box that chooses all notes it touches.
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { flushSync } from 'react-dom'
import { Icon, Slider, type IconName } from '../../ui'
import { drag, fling, hold, letGo, SLOP, useBack } from '../../feel'
import { barSeconds, beatSeconds, clock, editTrack, freshId, gesture, makeStore, project, type Note, type Region, type Track } from '../../store'
import { engine } from '../../engine'
import { NOTE_WIDE, noteGrid } from '../../grid'
import { edgeWay } from '../../rules'
import { NAMES, noteName } from './song'
import { t as say } from '../../lang'
import { useTurned, useWide } from '../../wide'
import { sharp } from '../../screens/Timeline'

const ROW = 32, SIDE = 34, TOP = 164
/** While the box is at an edge, the notes scroll this many px in a second. */
const ROLL = 140
/** The end of a note takes a finger this many px before and after it. The first px of a note, as many, always move it: a shorter note has its end only after it, and also takes a finger just before it. */
const END = 14
/** The chosen notes stay this many px away from the sides of the page. */
const EDGE = 16
/** Zoom to Selection goes further out than two fingers, so that 12 bars fill a phone. px for a beat. */
const FAR = 7
/** `length` and `v` (velocity): the last ones that the person set. A new note takes them. */
const kept = makeStore<{ copied: Note[] | null; length: number; v: number }>({ copied: null, length: .25, v: .76 })
type Hit = { r: Region; n: Note }
/** A change makes new notes. Here each one knows its first self, so Undo and Redo find the chosen notes again. */
const roots = new WeakMap<Note, Note>(), rootOf = (n: Note) => roots.get(n) ?? n
function still(sel: Set<Note>, t: Track) {
  if (!sel.size) return sel
  const all = t.regions.flatMap(r => r.notes ?? []), here = new Set(all)
  if ([...sel].every(n => here.has(n))) return sel
  const was = new Set([...sel].map(rootOf))
  return new Set(all.filter(n => was.has(rootOf(n))))
}
/** A quiet note is darker, as in BandLab: a third of the color at velocity 0, all of it at 1. */
const shadeOf = (v: number) => `color-mix(in srgb, var(--c) ${Math.round(Math.min(100, 34 + 70 * v))}%, #000)`
const mine = (t: Track) => project.get().tracks.find(x => x.id === t.id)!

export function NoteEditor({ t, low, high, names = m => m % 12 ? NAMES[m % 12] : noteName(m) }: { t: Track; low: number; high: number; names?: (m: number) => string }) {
  const onSide = useWide(), p = project.use(p => ({ tempo: p.tempo, beats: p.beats, note: p.note, cycle: p.cycle, cycleFrom: p.cycleFrom, cycleTo: p.cycleTo, snap: p.snap })), beat = beatSeconds(p), bar = barSeconds(p)
  const [wide, setWide] = useState<number>(NOTE_WIDE[1]), [taken, setSel] = useState<Set<Note>>(new Set()), [asked, setTool] = useState<null | 'velocity' | 'quantize'>(null), [box, setBox] = useState<null | { x: number; y: number; on: 'note' | 'grid' }>(null), [page, setPage] = useState(0)
  // Undo of a Paste leaves no chosen note. Then the row of the tool goes too.
  const sel = useMemo(() => still(taken, t), [taken, t]), tool = sel.size ? asked : null
  const root = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), shade = useRef<HTMLDivElement>(null), lines = useRef<HTMLDivElement>(null), rows = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null), ruler = useRef<HTMLDivElement>(null), ticks = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), ring = useRef<HTMLElement>(null)
  const view = useRef({ x: 0, y: 0, wide }), fingers = useRef(new Map<number, { x: number; y: number }>()), pinch = useRef({ d: 0, wide: 0, at: 0 }), frame = useRef(0), stopFling = useRef(() => {}), letDrag = useRef(() => {}), scale = beat ? wide / beat : 1, step = noteGrid(wide)
  view.current.wide = wide
  /** The notes of the last change. A finger can take them over the end of their region: they stay to be seen. */
  const moved = useRef(new Set<Note>())
  const notes: Hit[] = t.regions.flatMap(r => (r.notes ?? []).filter(n => n.t > -.01 && (n.t * beat < r.dur || moved.current.has(n))).map(n => ({ r, n })))
  const size = () => { const b = root.current!; return { w: b.clientWidth - SIDE, h: b.clientHeight } }
  const paint = () => {
    if (!root.current) return
    const v = view.current, { w, h } = size(), all = (high - low + 1) * ROW
    v.x = Math.max(0, v.x); v.y = Math.max(0, Math.min(Math.max(0, all - h), v.y))
    // Rounded one time for all: the lines stay exactly at the notes.
    const x = sharp(v.x), y = sharp(v.y), line = clock.get() / beat * v.wide, go = (e: HTMLElement | null, x: number, y: number) => { if (e) e.style.transform = `translate3d(${x}px,${y}px,0)` }
    go(layer.current, -x, -y); go(shade.current, -x, 0); go(ruler.current, -x, 0); go(side.current, 0, -y); go(rows.current, 0, -y)
    go(lines.current, -sharp(x % v.wide), 0); go(ticks.current, -sharp(x % v.wide), 0)
    go(head.current, sharp(line) - x, 0)
    if (head.current) head.current.style.opacity = line - v.x < -8 ? '0' : ''
    setPage(Math.floor(v.x / Math.max(1, w)))
  }
  /** The line and the notes take their steps together: the line stands still in the middle. Before, the two had their own rounding, and the line shook by one point of the screen (report 23d032c7). */
  const center = () => { view.current.x = sharp(clock.get() / beat * view.current.wide) - sharp(size().w / 2) }
  useLayoutEffect(() => {
    const near = notes.map(({ n }) => n.m), mid = near.length ? near.reduce((a, b) => a + b, 0) / near.length : null, { h } = size()
    const base = mid ?? 60
    view.current.y = (high - base + .5) * ROW - h / 2
    center(); paint()
  }, [])
  useLayoutEffect(() => { let first = true; return clock.on(() => { if (!first) center(); first = false; paint() }) }, [beat, wide])
  // The phone turns: the row in the middle stays in the middle. The row of a tool moves nothing.
  const now = useRef({ tool, paint }); now.current = { tool, paint }
  useLayoutEffect(() => {
    let h = size().h, had = tool
    const o = new ResizeObserver(() => { const n = size().h; if (now.current.tool === had) view.current.y += (h - n) / 2; h = n; had = now.current.tool; now.current.paint() })
    o.observe(root.current!)
    return () => o.disconnect()
  }, [])
  useTurned(() => setBox(null))
  const stopBox = useRef<false | (() => void)>(false)
  useLayoutEffect(() => () => { stopFling.current(); if (stopBox.current) stopBox.current(); cancelAnimationFrame(frame.current); fingers.current.clear() }, [])
  // On its side the row of a tool hides the lowest notes. The chosen notes come up.
  useLayoutEffect(() => {
    if (!onSide || !tool || !sel.size) return
    const m = [...sel].map(n => n.m), v = view.current
    v.y = Math.max(v.y, Math.min((high - Math.min(...m) + 1) * ROW + 2 - size().h, (high - Math.max(...m)) * ROW - 2)); paint()
  }, [tool, onSide])
  const reset = () => { setBox(null); setTool(null); setSel(new Set()) }
  useBack(() => { if (box || tool || sel.size) reset(); else (document.querySelector(`.panel [aria-label="${say('Close')}"]`) as HTMLElement | null)?.click() })

  /** Changes notes. `next` gives the new note, or null to delete it. */
  const change = (which: Set<Note>, next: (n: Note, r: Region) => Note | null) => {
    const fresh = moved.current = new Set<Note>()
    editTrack(t.id, { regions: mine(t).regions.map(r => !r.notes?.some(n => which.has(n)) ? r : grow({ ...r, notes: r.notes.flatMap(n => { if (!which.has(n)) return [n]; const m = next(n, r); if (!m) return []; roots.set(m, rootOf(n)); fresh.add(m); return [m] }) })) })
    return fresh
  }
  /** Velocity for the chosen notes and for the next new one. The slider keeps the function of its first touch for the whole drag, so the chosen notes come from a ref: `sel` is old after the first step. */
  const newest = useRef(sel); newest.current = sel
  const loud = (to: number) => { const v = Math.max(.01, to); kept.set({ v }); setSel(newest.current = change(newest.current, n => ({ ...n, v }))) }
  /** A region gets longer in whole bars when a note goes past its end. */
  const grow = (r: Region): Region => {
    const end = Math.max(0, ...r.notes!.map(n => (n.t + n.d) * beat)), later = Math.min(...mine(t).regions.filter(q => q.start > r.start + .001).map(q => q.start))
    return end <= r.dur + .001 ? r : { ...r, dur: Math.min(later, Math.ceil((r.start + end) / bar - .001) * bar) - r.start }
  }
  const spot = (e: { clientX: number; clientY: number }) => { const b = root.current!.getBoundingClientRect(), v = view.current; return { x: e.clientX - b.left, y: e.clientY - b.top, b: (e.clientX - b.left - SIDE + v.x) / v.wide, m: high - Math.floor((e.clientY - b.top + v.y) / ROW) } }
  /** Puts notes (times in song beats) into the region under them, or into a new region of whole bars. Notes that begin in the next region go into it: behind the end of their own region nobody sees or hears them. */
  const add = (list: Note[]): Set<Note> => {
    const own = mine(t).regions, first = Math.min(...list.map(n => n.t)) * beat, r = own.find(r => first >= r.start - .001 && first < r.start + r.dur - .001)
    const next = Math.min(...own.filter(q => q.start > first + .001).map(q => q.start)), later = list.filter(n => n.t * beat >= next - .001)
    if (later.length) { const here = add(list.filter(n => !later.includes(n))); gesture.join(); const there = add(later); gesture.end(); return new Set([...here, ...there]) }
    const from = (start: number) => list.map(n => { const m = { ...n, t: n.t - start / beat }; roots.set(m, rootOf(n)); return m })
    if (r) { const put = from(r.start); editTrack(t.id, { regions: own.map(q => q === r ? grow({ ...r, notes: [...r.notes ?? [], ...put] }) : q) }); return new Set(put) }
    const before = Math.max(0, ...own.filter(q => q.start < first).map(q => q.start + q.dur)), after = Math.min(...own.filter(q => q.start > first).map(q => q.start)), start = Math.max(before, Math.floor(first / bar + 1e-6) * bar)
    const put = from(start), region = grow({ id: freshId(), start, dur: Math.min(after, start + bar) - start, wave: 'silent', notes: put })
    editTrack(t.id, { regions: [...own, region] })
    return new Set(put)
  }
  /** Changed notes that now begin behind the end of their region go into the region there. */
  const settle = (list: Set<Note>): Set<Note> => {
    const out: Note[] = [], gone = (n: Note, r: Region) => n.t * beat >= r.dur - .001
    if (!mine(t).regions.some(r => r.notes?.some(n => list.has(n) && gone(n, r)))) return list
    const stay = change(list, (n, r) => { if (!gone(n, r)) return { ...n }; const m = { ...n, t: n.t + r.start / beat }; roots.set(m, rootOf(n)); out.push(m); return null })
    return new Set([...stay, ...add(out)])
  }
  const hear = (m: number, v = .76) => { if (project.get().transport === 'recording') return; engine.touch(t.id, m, v); setTimeout(() => engine.touch(t.id, m, 0), 250) }
  const snap = (b: number) => p.snap ? Math.round(b / step) * step : b
  /** The line before the finger. With Snap off, a note begins at the finger. */
  const line = (b: number) => p.snap ? Math.floor(b / step) * step : Math.max(0, b)
  /** With Snap on, no note is shorter than half of the grid. */
  const least = p.snap ? step / 2 : .05

  /** The note under the finger. `beside`: when there is none, the one that ends just before the finger, or a short one that begins just after it. A tap beside a note still makes a new one. */
  const under = (at: { b: number; m: number }, beside = false) => {
    const near = END / view.current.wide, find = (more: number, before = 0) => notes.findLast(h => h.n.m === at.m && at.b >= h.r.start / beat + h.n.t - Math.max(0, before - h.n.d) && at.b < h.r.start / beat + h.n.t + h.n.d + more)
    return find(0) ?? (beside ? find(near) ?? find(0, near) : undefined)
  }
  const tap = (e: React.MouseEvent) => {
    const at = spot(e)
    if (box || sel.size || tool) return reset()
    if (at.x < SIDE || at.m < low || at.m > high) return at.m >= low && at.m <= high ? hear(at.m) : undefined
    const hit = under(at)
    if (hit) return void change(new Set([hit.n]), () => null)
    add([{ t: line(at.b), d: Math.max(least, kept.get().length), m: at.m, v: kept.get().v }])
    hear(at.m, kept.get().v)
  }
  /** The finger is still down after a hold, and a circle shows it. On a note the tools show at once, on the empty grid when the finger goes up. A drag opens a box: it chooses each note that it touches. At an edge the notes scroll. */
  const choose = (e: ReactPointer, hit?: Hit) => {
    letGo(e.pointerId)
    const node = ring.current!, v = view.current, from = spot(e), x0 = from.x - SIDE + v.x, y0 = from.y + v.y
    let at = { x: from.x, y: from.y }, live = false, frame = 0, last = performance.now(), chosen = hit && !sel.has(hit.n) ? new Set([hit.n]) : sel
    setTool(null); setSel(chosen); setBox(hit ? { ...at, on: 'note' } : null)
    node.className = 'ring'; Object.assign(node.style, { left: `${at.x - SIDE}px`, top: `${at.y}px`, width: '', height: '' })
    const put = () => {
      const x1 = at.x - SIDE + v.x, y1 = at.y + v.y, l = Math.min(x0, x1), w = Math.abs(x1 - x0), t = Math.min(y0, y1), h = Math.abs(y1 - y0)
      Object.assign(node.style, { left: `${l - v.x}px`, top: `${t - v.y}px`, width: `${w}px`, height: `${h}px` })
      const now = notes.filter(({ r, n }) => { const s = r.start * scale + n.t * wide, y = (high - n.m) * ROW; return s < l + w && s + n.d * wide > l && y < t + h && y + ROW > t }).map(h => h.n)
      if (now.length !== chosen.size || now.some(n => !chosen.has(n))) setSel(chosen = new Set(now))
    }
    /** Only a finger that went to an edge scrolls. A box can begin at an edge. */
    const push = (a: number, b: number, low: number, up: number) => { const way = edgeWay(b, low, up); return way * (b - a) > 0 ? way : 0 }
    const roll = (time: number) => {
      const by = ROLL * Math.min(50, time - last) / 1000, { w, h } = size(), dx = push(from.x, at.x, SIDE, SIDE + w), dy = push(from.y, at.y, 0, h)
      last = time
      if (live && (dx || dy)) { v.x += dx * by; v.y += dy * by; paint() }
      if (live) put()
      frame = requestAnimationFrame(roll)
    }
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      at = spot(m)
      if (live || Math.hypot(at.x - from.x, at.y - from.y) < SLOP) return
      live = true; node.className = 'pick'
    }
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); cancelAnimationFrame(frame); node.className = ''; stopBox.current = false }
    const up = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      stop()
      if (m.type !== 'pointerup') return
      if (live) put()
      if (!hit) setBox(live ? chosen.size ? { x: at.x, y: at.y, on: 'note' } : null : { x: at.x, y: at.y, on: 'grid' })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    stopBox.current = stop
    frame = requestAnimationFrame(roll)
  }
  const two = () => { const [a, b] = [...fingers.current.values()]; return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), mid: (a.x + b.x) / 2 - root.current!.getBoundingClientRect().left - SIDE } }
  const grip = () => { const { d, mid } = two(), v = view.current; pinch.current = { d, wide: v.wide, at: (v.x + mid) / v.wide } }
  /** The beat between two fingers stays between them. The width and the place of the notes come in one picture: with a plain `setWide` the place came one picture earlier, and all notes jumped. While the song plays, the play line stays in the middle. */
  const zoom = () => {
    const v = view.current, { d, mid } = two(), from = pinch.current
    frame.current = 0
    v.wide = Math.max(Math.min(NOTE_WIDE[0], from.wide), Math.min(NOTE_WIDE[2], from.wide * d / from.d))
    if (project.get().transport === 'stopped') v.x = from.at * v.wide - mid; else center()
    flushSync(() => { setWide(v.wide); paint() })
  }
  /** One finger moves the notes. `rest`: the finger that stays after a pinch. It goes on from its place, and the notes do not slide on. */
  const pan = (e: Parameters<typeof drag>[0], rest = false) => {
    const v = view.current, { x, y } = v
    letDrag.current = drag(e, { slop: rest ? 0 : SLOP, start: () => setBox(null), move: (dx, dy) => { v.x = x - dx; v.y = y - dy; paint() },
      end: ({ vx, vy }) => { if (rest) return; const k = Math.abs(vx) > Math.abs(vy) ? 'x' : 'y', speed = k === 'x' ? vx : vy; stopFling.current = fling(speed, d => { const was = v[k]; v[k] -= d; paint(); return v[k] !== was }, () => {}) } })
  }
  const down = (e: ReactPointer) => {
    if (e.button || stopBox.current) return
    stopFling.current()
    const at = spot(e), v = view.current, f = fingers.current
    f.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const track = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId || !f.has(e.pointerId)) return
      f.set(e.pointerId, { x: m.clientX, y: m.clientY })
      // Both fingers move before a picture: one step for both.
      if (f.size > 1) frame.current ||= requestAnimationFrame(zoom)
    }
    const gone = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      window.removeEventListener('pointermove', track); window.removeEventListener('pointerup', gone); window.removeEventListener('pointercancel', gone)
      if (!f.has(e.pointerId)) return
      if (frame.current) { cancelAnimationFrame(frame.current); zoom() }
      f.delete(e.pointerId)
      if (f.size > 1) return grip()
      for (const [pointerId, { x, y }] of f) pan({ pointerId, clientX: x, clientY: y }, true)
    }
    window.addEventListener('pointermove', track); window.addEventListener('pointerup', gone); window.addEventListener('pointercancel', gone)
    if (f.size > 1) { letDrag.current(); return grip() }
    const hit = at.x < SIDE ? undefined : under(at, true)
    hold(e, () => { if (at.x >= SIDE && f.size < 2) choose(e, hit) }, true)
    if (!hit) return pan(e)
    const end = (hit.r.start / beat + hit.n.t + hit.n.d) * v.wide - v.x + SIDE, size = at.x > end - Math.max(0, Math.min(END, hit.n.d * v.wide - END)), from = new Set(sel.has(hit.n) ? sel : [hit.n]), first = new Map([...from].map(n => [n, n]))
    let now = from, pitch = hit.n.m, live = false
    /** All chosen notes go by the way of the one under the finger. Each on its own line, short notes fell together on one beat when the grid is wide. Less than half a step is no way: a drag up or down keeps the time. */
    const grab = hit.r.start / beat + hit.n.t + (size ? hit.n.d : 0), way = (b: number) => !p.snap ? b : Math.abs(b) < step / 2 ? 0 : snap(grab + b) - grab
    const off = drag(e, {
      start: () => { live = true; gesture.start(); setBox(null); setTool(null) },
      move: (dx, dy) => {
        const db = way(dx / v.wide), dm = -Math.round(dy / ROW), old = first, next = new Map<Note, Note>()
        now = change(now, n => {
          const o = old.get(n)!, m = size ? { ...o, d: Math.max(Math.min(o.d, least), o.d + db) } : { ...o, t: Math.max(0, o.t + db), m: Math.max(low, Math.min(high, o.m + dm)) }
          next.set(m, o); return m
        })
        first.clear(); next.forEach((o, n) => first.set(n, o))
        if (sel.has(hit.n)) setSel(now)
        const m = Math.max(low, Math.min(high, hit.n.m + dm)); if (!size && m !== pitch) hear(pitch = m)
      },
      end: () => { const all = settle(now); gesture.end(); live = false; if (all !== now && sel.has(hit.n)) setSel(all); if (size) kept.set({ length: [...all][0]?.d ?? .25 }) },
    })
    // A second finger zooms. It puts the note back.
    letDrag.current = () => { off(); if (live) gesture.drop(); live = false; if (now !== from) setSel(sel) }
  }

  const span = root.current?.clientWidth ?? window.innerWidth, left = page * (span - SIDE) / scale, right = left + 2.2 * span / scale, firstBeat = Math.floor(left / beat), list = [...sel]
  const TOOLS: [string, IconName | 'V' | 'Q' | 'S', () => void][] = box?.on === 'note'
    ? [['Delete', 'trash', () => { change(sel, () => null); reset() }], ['Copy', 'copy', () => { const { own, from } = picked(); kept.set({ copied: own.map(n => ({ ...n, t: n.t - from })) }); setBox(null) }], ['Duplicate', 'copyPlus', () => duplicate()], ['Velocity', 'V', () => { setBox(null); setTool('velocity') }], ['Quantize', 'Q', () => { setBox(null); setTool('quantize') }], ['Zoom to Selection', 'fit', () => closeUp()]]
    : [...(kept.get().copied ? [['Paste', 'paste', () => {
      const c = kept.get().copied!, v = view.current, b = line((box!.x - SIDE + v.x) / v.wide), m = high - Math.floor((box!.y + v.y) / ROW), top = c[0].m
      setBox(null); setSel(add(c.map(n => ({ ...n, t: n.t + b, m: Math.max(low, Math.min(high, n.m - top + m)) }))))
    }]] as [string, IconName, () => void][] : []), ['Select All', 'S', () => { setBox(null); setSel(new Set(notes.map(h => h.n))) }]]
  /** The chosen notes with their times in song beats, and where the first begins and the last ends. */
  const picked = () => { const own = notes.filter(h => sel.has(h.n)).map(({ r, n }) => ({ ...n, t: r.start / beat + n.t })); return { own, from: Math.min(...own.map(n => n.t)), to: Math.max(...own.map(n => n.t + n.d)) } }
  /** The copy begins where the chosen notes end, with Snap on at the next line of the grid. It is chosen and comes into view. */
  const duplicate = () => {
    const { own, from, to } = picked(), by = p.snap ? Math.ceil((to - from) / step - .001) * step : to - from, v = view.current
    setBox(null); setSel(add(own.map(n => ({ ...n, t: n.t + by }))))
    v.x = Math.max(v.x, Math.min((from + by) * v.wide - EDGE, (to + by) * v.wide - size().w + EDGE)); paint()
  }
  /** The chosen notes fill the page from side to side, and their rows come to the middle. One short note gets the largest zoom, and of a very long part the beginning shows. */
  const closeUp = () => {
    const { own, from, to } = picked(), m = own.map(n => n.m), v = view.current, { w, h } = size()
    v.wide = Math.max(FAR, Math.min(NOTE_WIDE[2], (w - 2 * EDGE) / (to - from)))
    v.y = (high + .5 - (Math.min(...m) + Math.max(...m)) / 2) * ROW - h / 2
    if (project.get().transport === 'stopped') v.x = Math.min((from + to) / 2 * v.wide - w / 2, from * v.wide - EDGE); else center()
    flushSync(() => { setBox(null); setWide(v.wide); paint() })
  }
  const quantize = (g: number) => { gesture.start(); setSel(settle(change(sel, (n, r) => { const o = r.start / beat; return { ...n, t: Math.max(0, Math.round((n.t + o) / g) * g - o) } }))); gesture.end() }
  const [grid, setGrid] = useState(0)
  return <>
    <div className="bx-mruler" style={{ top: 141 }} onClick={() => project.set({ cycle: !p.cycle })}><div ref={ruler}>
      <i className={p.cycle ? 'band on' : 'band'} style={{ left: p.cycleFrom * bar * scale, width: (p.cycleTo - p.cycleFrom) * bar * scale }} />
      {t.regions.filter(r => r.notes && r.start < right && r.start + r.dur > left).map(r => <i key={r.id} className="part" style={{ left: r.start * scale, width: r.dur * scale }} />)}
      {Array.from({ length: Math.ceil((right - left) / beat) + 1 }, (_, i) => firstBeat + i).filter(b => wide > 50 || b % p.beats === 0).map(b => <small key={b} style={{ left: b * wide + 3 }}>{`${Math.floor(b / p.beats) + 1}${b % p.beats ? `.${b % p.beats + 1}` : ''}`}</small>)}
    </div><div ref={ticks} style={{ width: `calc(100% + ${wide}px)`, background: Array.from({ length: 1 / step - 1 }, (_, i) => `linear-gradient(90deg, rgba(0,0,0,.45) 1px, transparent 1px) ${(i + 1) * step * wide}px 0 / ${wide}px 100%`).join() }} /></div>
    <div ref={root} className="bx-midi" aria-label="Notes" style={{ top: TOP, bottom: onSide ? tool ? 48 : 0 : tool ? 95 : 8 }} onPointerDown={down} onClick={tap}>
      <div className="grid">
        <div ref={rows} className="rows">{Array.from({ length: high - low + 1 }, (_, i) => high - i).map(m => <i key={m} className={m % 12 === 0 ? 'c' : m % 12 === 7 ? 'g' : ''} />)}</div>
        <div ref={shade}>{t.regions.filter(r => r.notes).map(r => <i key={r.id} className="part" style={{ left: r.start * scale, width: r.dur * scale }} />)}</div>
        <div ref={lines} className="lines" style={{ backgroundSize: `${wide}px 100%, ${wide * step}px 100%`, width: `calc(100% + ${wide}px)` }} />
        <div ref={layer}>{notes.filter(({ r, n }) => r.start + (n.t + n.d) * beat > left - 5 && r.start + n.t * beat < right).map(({ r, n }, i) => <span key={i} role="button" aria-label={`note ${noteName(n.m)}`} className={sel.has(n) ? 'bx-note sel' : 'bx-note'} style={{ left: r.start * scale + n.t * wide + 1, top: (high - n.m) * ROW, width: Math.max(4, Math.min(n.d, r.dur / beat - n.t) * wide - 2), background: shadeOf(n.v) }} />)}</div>
        <div ref={head} className="bx-mhead" />
        <i ref={ring} />
      </div>
      <div className="keysname"><div ref={side}>{Array.from({ length: high - low + 1 }, (_, i) => high - i).map(m => <span key={m} className={m % 12 === 0 ? 'c' : ''}>{names(m)}</span>)}</div></div>
      {box && <div className="bx-tools" style={{ left: Math.min(box.x, span - 8 - TOOLS.length * 48), top: Math.min(box.y, (root.current?.clientHeight ?? 400) - 48) }} onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
        {TOOLS.map(([label, icon, run]) => <button key={label} aria-label={label} onClick={run}>{icon === 'V' ? <b>V</b> : icon === 'Q' ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 3v18M9 5h11M9 10h7M9 15h11M9 20h5" /></svg> : icon === 'S' ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8.500 8.500h7v7h-7z" /><path d="M3.500 3.500h17v17h-17z" strokeDasharray="1.500 2" /></svg> : <Icon name={icon} size={22} />}</button>)}
      </div>}
    </div>
    {tool && <div className="bx-mtool">
      {tool === 'velocity' ? <Slider label="Velocity" className="bx-velocity" value={list[0]?.v ?? .76} onChange={loud} style={{ position: 'absolute', left: 22, right: 22, top: 12 }} />
        : <div className="bx-seg5">{([['0', 0], ['1/8', .5], ['1/8T', 1 / 3], ['1/16', .25], ['1/16T', 1 / 6]] as const).map(([l, g]) => <button key={l} className={grid === g ? 'on' : ''} onClick={() => { setGrid(g); if (g) quantize(g) }}>{l}</button>)}</div>}
      <span className="t">{tool === 'velocity' ? 'Velocity' : 'Quantize'}</span><button aria-label="Done" onClick={() => setTool(null)}><Icon name="check" size={20} /></button>
    </div>}
  </>
}
