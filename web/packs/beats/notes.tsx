// The note editor. A tap adds or deletes a note, a drag moves it, its end changes the length, a hold opens the tools.
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { Icon, Slider, type IconName } from '../../ui'
import { drag, fling, hold, useBack } from '../../feel'
import { barSeconds, beatSeconds, clock, editTrack, freshId, gesture, makeStore, project, type Note, type Region, type Track } from '../../store'
import { engine } from '../../engine'
import { NAMES, noteName } from './song'
import { t as say } from '../../lang'
import { useTurned, useWide } from '../../wide'

const ROW = 32, SIDE = 34, TOP = 164
const kept = makeStore<{ copied: Note[] | null; length: number }>({ copied: null, length: .25 })
type Hit = { r: Region; n: Note }
const mine = (t: Track) => project.get().tracks.find(x => x.id === t.id)!

export function NoteEditor({ t, low, high, names = m => m % 12 ? NAMES[m % 12] : noteName(m) }: { t: Track; low: number; high: number; names?: (m: number) => string }) {
  const onSide = useWide(), p = project.use(p => ({ tempo: p.tempo, beats: p.beats, note: p.note, cycle: p.cycle, cycleFrom: p.cycleFrom, cycleTo: p.cycleTo, snap: p.snap })), beat = beatSeconds(p), bar = barSeconds(p)
  const [wide, setWide] = useState(128), [sel, setSel] = useState<Set<Note>>(new Set()), [tool, setTool] = useState<null | 'velocity' | 'quantize'>(null), [box, setBox] = useState<null | { x: number; y: number; on: 'note' | 'grid' }>(null), [page, setPage] = useState(0)
  const root = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), shade = useRef<HTMLDivElement>(null), lines = useRef<HTMLDivElement>(null), rows = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null), ruler = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null)
  const view = useRef({ x: 0, y: 0, wide }), stopFling = useRef(() => {}), scale = beat ? wide / beat : 1
  view.current.wide = wide
  const notes: Hit[] = t.regions.flatMap(r => (r.notes ?? []).filter(n => n.t > -.01 && n.t * beat < r.dur).map(n => ({ r, n })))
  const size = () => { const b = root.current!; return { w: b.clientWidth - SIDE, h: b.clientHeight } }
  const paint = () => {
    const v = view.current, { w, h } = size(), all = (high - low + 1) * ROW
    v.x = Math.max(0, v.x); v.y = Math.max(0, Math.min(Math.max(0, all - h), v.y))
    const go = (e: HTMLElement | null, x: number, y: number) => { if (e) e.style.transform = `translate3d(${Math.round(x * 2) / 2}px,${Math.round(y * 2) / 2}px,0)` }
    go(layer.current, -v.x, -v.y); go(shade.current, -v.x, 0); go(ruler.current, -v.x, 0); go(side.current, 0, -v.y); go(rows.current, 0, -v.y)
    go(lines.current, -(v.x % v.wide), 0)
    go(head.current, clock.get() / beat * v.wide - v.x, 0)
    if (head.current) head.current.style.opacity = clock.get() / beat * v.wide - v.x < -8 ? '0' : ''
    setPage(Math.floor(v.x / Math.max(1, w)))
  }
  const center = () => { view.current.x = clock.get() / beat * view.current.wide - size().w / 2 }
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
    const fresh = new Set<Note>()
    editTrack(t.id, { regions: mine(t).regions.map(r => !r.notes?.some(n => which.has(n)) ? r : grow({ ...r, notes: r.notes.flatMap(n => { if (!which.has(n)) return [n]; const m = next(n, r); if (!m) return []; fresh.add(m); return [m] }) })) })
    return fresh
  }
  /** A region gets longer in whole bars when a note goes past its end. */
  const grow = (r: Region): Region => {
    const end = Math.max(0, ...r.notes!.map(n => (n.t + n.d) * beat)), later = Math.min(...mine(t).regions.filter(q => q.start > r.start + .001).map(q => q.start))
    return end <= r.dur + .001 ? r : { ...r, dur: Math.min(later, Math.ceil((r.start + end) / bar - .001) * bar) - r.start }
  }
  const spot = (e: { clientX: number; clientY: number }) => { const b = root.current!.getBoundingClientRect(), v = view.current; return { x: e.clientX - b.left, y: e.clientY - b.top, b: (e.clientX - b.left - SIDE + v.x) / v.wide, m: high - Math.floor((e.clientY - b.top + v.y) / ROW) } }
  /** Puts notes (times in song beats) into the region under them, or into a new region of whole bars. */
  const add = (list: Note[]) => {
    const own = mine(t).regions, first = Math.min(...list.map(n => n.t)) * beat, r = own.find(r => first >= r.start - .001 && first < r.start + r.dur - .001)
    if (r) { const put = list.map(n => ({ ...n, t: n.t - r.start / beat })); editTrack(t.id, { regions: own.map(q => q === r ? grow({ ...r, notes: [...r.notes ?? [], ...put] }) : q) }); return new Set(put) }
    const before = Math.max(0, ...own.filter(q => q.start < first).map(q => q.start + q.dur)), after = Math.min(...own.filter(q => q.start > first).map(q => q.start)), start = Math.max(before, Math.floor(first / bar + 1e-6) * bar)
    const put = list.map(n => ({ ...n, t: n.t - start / beat })), region = grow({ id: freshId(), start, dur: Math.min(after, start + bar) - start, wave: 'silent', notes: put })
    editTrack(t.id, { regions: [...own, region] })
    return new Set(put)
  }
  const hear = (m: number, v = .76) => { if (project.get().transport === 'recording') return; engine.touch(t.id, m, v); setTimeout(() => engine.touch(t.id, m, 0), 250) }
  const snap = (b: number) => p.snap ? Math.round(b * 4) / 4 : b

  const tap = (e: React.MouseEvent) => {
    const at = spot(e)
    if (box || sel.size || tool) return reset()
    if (at.x < SIDE || at.m < low || at.m > high) return at.m >= low && at.m <= high ? hear(at.m) : undefined
    const hit = notes.findLast(h => h.n.m === at.m && at.b >= h.r.start / beat + h.n.t && at.b < h.r.start / beat + h.n.t + h.n.d)
    if (hit) return void change(new Set([hit.n]), () => null)
    add([{ t: Math.floor(at.b * 4) / 4, d: kept.get().length, m: at.m, v: .76 }])
    hear(at.m)
  }
  const fingers = useRef(new Map<number, number>()), pinch = useRef({ d: 0, wide: 0, mid: 0 })
  const down = (e: ReactPointer) => {
    if (e.button) return
    stopFling.current()
    const at = spot(e), v = view.current, f = fingers.current
    f.set(e.pointerId, e.clientX)
    const track = (m: PointerEvent) => {
      if (!f.has(m.pointerId)) return
      f.set(m.pointerId, m.clientX)
      if (f.size !== 2) return
      const [a, b] = [...f.values()], w = Math.max(24, Math.min(512, pinch.current.wide * Math.max(20, Math.abs(a - b)) / pinch.current.d)), keep = (v.x + pinch.current.mid) / v.wide
      v.wide = w; v.x = keep * w - pinch.current.mid; setWide(w); paint()
    }
    const gone = (m: PointerEvent) => { if (m.pointerId !== e.pointerId) return; f.delete(e.pointerId); window.removeEventListener('pointermove', track); window.removeEventListener('pointerup', gone); window.removeEventListener('pointercancel', gone) }
    window.addEventListener('pointermove', track); window.addEventListener('pointerup', gone); window.addEventListener('pointercancel', gone)
    if (f.size === 2) { const [a, b] = [...f.values()]; pinch.current = { d: Math.max(20, Math.abs(a - b)), wide: v.wide, mid: (a + b) / 2 - root.current!.getBoundingClientRect().left - SIDE }; return }
    const hit = at.x < SIDE ? undefined : notes.findLast(h => h.n.m === at.m && at.b >= h.r.start / beat + h.n.t && at.b < h.r.start / beat + h.n.t + h.n.d)
    hold(e, () => { if (at.x < SIDE || f.size > 1) return; setTool(null); if (hit) { if (!sel.has(hit.n)) setSel(new Set([hit.n])) } else setSel(new Set()); setBox({ x: at.x, y: at.y, on: hit ? 'note' : 'grid' }) }, true)
    if (!hit) {
      const x = v.x, y = v.y
      return drag(e, { start: () => setBox(null), move: (dx, dy) => { if (f.size > 1) return; v.x = x - dx; v.y = y - dy; paint() },
        end: ({ vx, vy }) => { const k = Math.abs(vx) > Math.abs(vy) ? 'x' : 'y', speed = k === 'x' ? vx : vy; stopFling.current = fling(speed, d => { const was = v[k]; v[k] -= d; paint(); return v[k] !== was }, () => {}) } })
    }
    const end = (hit.r.start / beat + hit.n.t + hit.n.d) * v.wide - v.x + SIDE, size = at.x > end - 14, from = new Set(sel.has(hit.n) ? sel : [hit.n]), first = new Map([...from].map(n => [n, n]))
    let now = from, pitch = hit.n.m
    drag(e, {
      start: () => { gesture.start(); setBox(null); setTool(null) },
      move: (dx, dy) => {
        const db = dx / v.wide, dm = -Math.round(dy / ROW), old = first, next = new Map<Note, Note>()
        now = change(now, n => {
          const o = old.get(n)!, m = size ? { ...o, d: Math.max(p.snap ? .25 : .05, snap(o.t + o.d + db) - o.t) } : { ...o, t: Math.max(0, snap(o.t + db)), m: Math.max(low, Math.min(high, o.m + dm)) }
          next.set(m, o); return m
        })
        first.clear(); next.forEach((o, n) => first.set(n, o))
        if (sel.has(hit.n)) setSel(now)
        const m = Math.max(low, Math.min(high, hit.n.m + dm)); if (!size && m !== pitch) hear(pitch = m)
      },
      end: () => { gesture.end(); if (size) kept.set({ length: [...now][0]?.d ?? .25 }) },
    })
  }

  const span = root.current?.clientWidth ?? window.innerWidth, left = page * (span - SIDE) / scale, right = left + 2.2 * span / scale, firstBeat = Math.floor(left / beat), list = [...sel]
  const TOOLS: [string, IconName | 'V' | 'Q' | 'S', () => void][] = box?.on === 'note'
    ? [['Delete', 'trash', () => { change(sel, () => null); reset() }], ['Copy', 'copy', () => { const at = Math.min(...list.map(n => n.t)); kept.set({ copied: list.map(n => ({ ...n, t: n.t - at })) }); setBox(null) }], ['Velocity', 'V', () => { setBox(null); setTool('velocity') }], ['Quantize', 'Q', () => { setBox(null); setTool('quantize') }]]
    : [...(kept.get().copied ? [['Paste', 'paste', () => {
      const c = kept.get().copied!, v = view.current, b = Math.floor((box!.x - SIDE + v.x) / v.wide * 4) / 4, m = high - Math.floor((box!.y + v.y) / ROW), top = c[0].m
      setBox(null); setSel(add(c.map(n => ({ ...n, t: n.t + b, m: Math.max(low, Math.min(high, n.m - top + m)) }))))
    }]] as [string, IconName, () => void][] : []), ['Select All', 'S', () => { setBox(null); setSel(new Set(notes.map(h => h.n))) }]]
  const quantize = (g: number) => setSel(change(sel, (n, r) => { const o = r.start / beat; return { ...n, t: Math.max(0, Math.round((n.t + o) / g) * g - o) } }))
  const [grid, setGrid] = useState(0)
  return <>
    <div className="bx-mruler" style={{ top: 141 }} onClick={() => project.set({ cycle: !p.cycle })}><div ref={ruler}>
      <i className={p.cycle ? 'band on' : 'band'} style={{ left: p.cycleFrom * bar * scale, width: (p.cycleTo - p.cycleFrom) * bar * scale }} />
      {t.regions.filter(r => r.notes && r.start < right && r.start + r.dur > left).map(r => <i key={r.id} className="part" style={{ left: r.start * scale, width: r.dur * scale }} />)}
      {Array.from({ length: Math.ceil((right - left) / beat) + 1 }, (_, i) => firstBeat + i).filter(b => wide > 50 || b % p.beats === 0).map(b => <small key={b} style={{ left: b * wide + 3 }}>{`${Math.floor(b / p.beats) + 1}${b % p.beats ? `.${b % p.beats + 1}` : ''}`}</small>)}
    </div></div>
    <div ref={root} className="bx-midi" aria-label="Notes" style={{ top: TOP, bottom: onSide ? tool ? 48 : 0 : tool ? 95 : 8 }} onPointerDown={down} onClick={tap}>
      <div className="grid">
        <div ref={rows} className="rows">{Array.from({ length: high - low + 1 }, (_, i) => high - i).map(m => <i key={m} className={m % 12 === 0 ? 'c' : m % 12 === 7 ? 'g' : ''} />)}</div>
        <div ref={shade}>{t.regions.filter(r => r.notes).map(r => <i key={r.id} className="part" style={{ left: r.start * scale, width: r.dur * scale }} />)}</div>
        <div ref={lines} className="lines" style={{ backgroundSize: `${wide}px 100%, ${wide / 4}px 100%`, width: `calc(100% + ${wide}px)` }} />
        <div ref={layer}>{notes.filter(({ r, n }) => r.start + (n.t + n.d) * beat > left - 5 && r.start + n.t * beat < right).map(({ r, n }, i) => <span key={i} role="button" aria-label={`note ${noteName(n.m)}`} className={sel.has(n) ? 'bx-note sel' : 'bx-note'} style={{ left: r.start * scale + n.t * wide + 1, top: (high - n.m) * ROW, width: Math.max(4, Math.min(n.d, r.dur / beat - n.t) * wide - 2) }} />)}</div>
        <div ref={head} className="bx-mhead" />
      </div>
      <div className="keysname"><div ref={side}>{Array.from({ length: high - low + 1 }, (_, i) => high - i).map(m => <span key={m} className={m % 12 === 0 ? 'c' : ''}>{names(m)}</span>)}</div></div>
      {box && <div className="bx-tools" style={{ left: Math.min(box.x, span - 8 - TOOLS.length * 48), top: Math.min(box.y, (root.current?.clientHeight ?? 400) - 48) }} onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
        {TOOLS.map(([label, icon, run]) => <button key={label} aria-label={label} onClick={run}>{icon === 'V' ? <b>V</b> : icon === 'Q' ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 3v18M9 5h11M9 10h7M9 15h11M9 20h5" /></svg> : icon === 'S' ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8.500 8.500h7v7h-7z" /><path d="M3.500 3.500h17v17h-17z" strokeDasharray="1.500 2" /></svg> : <Icon name={icon} size={22} />}</button>)}
      </div>}
    </div>
    {tool && <div className="bx-mtool">
      {tool === 'velocity' ? <Slider label="Velocity" className="bx-velocity" value={list[0]?.v ?? .76} onChange={v => setSel(change(sel, n => ({ ...n, v: Math.max(.01, v) })))} style={{ position: 'absolute', left: 22, right: 22, top: 12 }} />
        : <div className="bx-seg5">{([['0', 0], ['1/8', .5], ['1/8T', 1 / 3], ['1/16', .25], ['1/16T', 1 / 6]] as const).map(([l, g]) => <button key={l} className={grid === g ? 'on' : ''} onClick={() => { setGrid(g); if (g) quantize(g) }}>{l}</button>)}</div>}
      <span className="t">{tool === 'velocity' ? 'Velocity' : 'Quantize'}</span><button aria-label="Done" onClick={reset}><Icon name="check" size={20} /></button>
    </div>}
  </>
}
