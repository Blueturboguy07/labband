// Automation lanes and the lyrics page.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon } from '../../ui'
import type { SlotProps } from '../../routes'
import { drag, fling, useBack } from '../../feel'
import { barSeconds, clock, editTrack, gesture, project, ui, type Point, type Track } from '../../store'
import { laneHeight, rowSize } from '../../screens/Arrange'
import { colorVar, timeline, usePps, useSong } from '../../screens/Timeline'
import { at, T } from './common'
import { own } from '../../lang'
import { appBox, middle, useWide } from '../../wide'
import { labelsOf, pointText } from '../../rules'

type Param = 'volume' | 'pan'
/** The lanes of this layer lie over the track list. A drag to the side moves the song, a drag up or down scrolls the list under them, like in the reference. */
let stopList = () => {}
const lane = { ...timeline, onPointerDown(e: PointerEvent<HTMLElement>) {
  stopList()
  timeline.onPointerDown(e)
  const list = document.querySelector<HTMLElement>('.lanes')
  if (e.button || !e.isPrimary || !list) return
  const from = list.scrollTop, end = list.scrollHeight - list.clientHeight, to = (y: number) => list.scrollTop = Math.min(end, Math.max(0, y))
  drag(e, { axis: 'y', move: (_, dy) => { to(from - dy) }, end: ({ dy, vy, ok }) => {
    let y = from - dy
    if (ok) stopList = fling(vy, d => { y -= d; to(y); return y > 0 && y < end }, () => {})
  } })
} }
const yOf = (v: number, h: number) => 8 + (1 - v) * (h - 16)
const NONE: Point[] = []
const pointsOf = (t: Track, k: Param) => t.auto?.[k] ?? NONE

export function Automation({ close }: SlotProps) {
  const p = project.use(s => ({ tracks: s.tracks, selectedTrack: s.selectedTrack, tempo: s.tempo, beats: s.beats, note: s.note })), { panel, mixer, screen, trackView } = ui.use(u => ({ panel: u.panel, mixer: u.mixer, screen: u.screen, trackView: u.trackView }))
  const away = mixer || screen !== 'studio' || !!trackView || !p.tracks.length
  useEffect(() => { if (away) close() }, [away, close])
  useBack(close)
  const [param, setParam] = useState<Param>(panel?.startsWith('pan') ? 'pan' : 'volume'), [menu, setMenu] = useState(panel === 'param')
  /** The chosen point of the selected track. `held`: a finger moves it. */
  const [mark, setMark] = useState<{ k: number; held?: boolean } | null>(null)
  useEffect(() => setMark(null), [param, p.selectedTrack])
  const wide = useWide(), px = usePps(), song = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), bar = barSeconds(p)
  useSong(song, px)
  // The lanes of this layer scroll with the track list under it.
  useLayoutEffect(() => {
    const list = document.querySelector<HTMLElement>('.lanes'), put = () => { if (inner.current && list) inner.current.style.transform = `translateY(${-list.scrollTop}px)` }
    put()
    list?.addEventListener('scroll', put)
    return () => list?.removeEventListener('scroll', put)
  }, [])
  if (away) return null
  const sel = Math.max(0, p.tracks.findIndex(t => t.id === p.selectedTrack))
  const save = (t: Track, next: Point[]) => editTrack(t.id, { auto: { ...t.auto, [param]: [...next].sort((a, b) => a[0] - b[0]) } })
  const read = (e: { clientX: number; clientY: number }, top: number, h: number): Point => [Math.max(0, clock.get() + (e.clientX - middle()) / px), Math.min(1, Math.max(0, 1 - (e.clientY - top - 8) / (h - 16)))]
  const grab = (e: PointerEvent<HTMLElement>, t: Track, k: number) => {
    e.stopPropagation()
    const top = e.currentTarget.parentElement!.getBoundingClientRect().top, h = laneHeight(t), points = pointsOf(t, param)
    drag(e, { slop: 2, start: () => { gesture.start(); setMark({ k, held: true }) }, move: (_, __, m) => {
      const [s, v] = read(m, top, h), lo = points[k - 1]?.[0] ?? 0, hi = points[k + 1]?.[0] ?? Infinity
      save(t, points.map((q, i) => i === k ? [Math.min(hi, Math.max(lo, s)), v] : q))
    }, end: () => { gesture.end(); setMark({ k }) } })
  }
  const tops = p.tracks.map((_, i) => p.tracks.slice(0, i).reduce((h, x) => h + rowSize(x), 0)), chipTop = tops[sel] + rowSize(p.tracks[sel])
  const held = mark?.held ? pointsOf(p.tracks[sel], param)[mark.k] : undefined, heldY = held && tops[sel] + yOf(held[1], laneHeight(p.tracks[sel]))
  // Each point of the selected track shows its value. The reference shows it only under the finger; people asked for it. Points that stand close together: the first one has the room, the chosen one goes before all.
  const chosen = pointsOf(p.tracks[sel], param), labels = labelsOf(chosen.map(([s]) => s * px), mark ? mark.k : -1).filter(k => !(mark?.held && k === mark.k))
  return <><div className="ed ed-auto" style={{ top: 80, bottom: 'calc(var(--bar) + 52px)' }}>
    {/* As high as all tracks: a part of the page would cut the lines of the lower tracks after a scroll. */}
    <div ref={inner} style={{ position: 'absolute', inset: 0, height: `calc(100% + ${tops.at(-1)}px)` }}>
      {p.tracks.map((t, i) => <div key={t.id} className="ed-lane" aria-label={`Automation lane, ${own(t.name)}`} style={{ top: tops[i], height: laneHeight(t) }} {...lane}
        onClick={e => { if (i !== sel) return project.set({ selectedTrack: t.id }); const s = clock.get() + (e.clientX - middle()) / px; if (s >= 0 && e.clientX - appBox().left > 56) setMark(null), save(t, [...pointsOf(t, param), read(e, e.currentTarget.getBoundingClientRect().top, laneHeight(t))]) }} />)}
      <div className="clip" style={{ pointerEvents: 'none' }}><div ref={song} className="song">
        {p.tracks.map((t, i) => {
          const h = laneHeight(t), points = pointsOf(t, param), base = param === 'volume' ? t.vol : t.pan, line: Point[] = points.length ? [[0, points[0][1]], ...points, [9999, points.at(-1)![1]]] : [[0, base], [9999, base]]
          return <div key={t.id} className="abs" style={{ ...colorVar(t), left: 0, top: tops[i], height: h, width: 1e5 }}>
            <i style={at(0, 0, { right: 0, bottom: 0, background: 'var(--scrim)', opacity: i === sel ? .35 : .8 })} />
            <svg width={1e5} height={h} style={at(0, 0, { opacity: i === sel ? 1 : .4 })}><polyline fill="none" stroke="var(--text)" strokeWidth="2" points={line.map(([s, v]) => `${Math.min(1e5, s * px)},${yOf(v, h)}`).join(' ')} /></svg>
            {i === sel && points.map(([s, v], k) => <button key={k} aria-label={`Automation point on ${own(t.name)}, bar ${Math.floor(s / bar) + 1} beat ${Math.floor((s % bar) / (bar / p.beats)) + 1}, ${Math.round(v * 100)}%`} style={at(s * px - 12, yOf(v, h) - 12, { width: 24, height: 24, pointerEvents: 'auto', touchAction: 'none' })}
              onPointerDown={e => grab(e, t, k)} onClick={e => { e.stopPropagation(); setMark({ k }) }} onDoubleClick={() => { setMark(null); save(t, points.filter((_, j) => j !== k)) }}>
              <i style={{ width: 12, height: 12, borderRadius: 6, background: mark?.k === k ? 'var(--c)' : 'var(--bg)', border: '2px solid var(--text)' }} /></button>)}
          </div>
        })}
        {labels.map(k => { const [s, v] = chosen[k], h = laneHeight(p.tracks[sel]), y = yOf(v, h); return <span key={k} className="ed-label" style={{ left: s * px, top: tops[sel] + (y < 28 ? y + 9 : y - 23) }}><span className="t">{pointText(param, v)}</span></span> })}
        {held && <i className="ed-held" style={{ left: held[0] * px, top: heldY! - 32 }} />}
      </div></div>
      <button className="ed-chip" style={{ right: 44, top: chipTop, background: menu ? 'var(--text)' : undefined, color: menu ? 'var(--ink)' : undefined, fontWeight: menu ? 450 : 620 }} onClick={() => setMenu(!menu)}>
        <Icon name="auto" size={16} /><span className="t">{param === 'volume' ? 'Volume' : 'Pan'}</span><Icon name={menu ? 'up' : 'down'} size={16} /></button>
      <button aria-label="Close automation" className="ed-chip" style={{ right: 4, top: chipTop, width: 32, padding: 0 }} onClick={close}><Icon name="close" size={16} /></button>
      {menu && <><div className="cover" onClick={() => setMenu(false)} /><div className="ed-pop" role="menu" style={{ ...(wide ? { right: 40 } : { left: 195 }), top: chipTop + 40, width: 167, padding: 0, overflow: 'hidden' }}>
        {(['volume', 'pan'] as const).map(k => <button key={k} role="menuitem" style={{ paddingLeft: 40, background: k === param ? 'var(--surface-3)' : 'none', color: k === param ? undefined : 'var(--muted)' }} onClick={() => { setParam(k); setMenu(false) }}>
          <Icon name="auto" size={16} /><span className="t">{k === 'volume' ? 'Volume' : 'Pan'}</span></button>)}
      </div></>}
    </div>
  </div>
    {held && <Bubble x={(held[0] - clock.get()) * px} y={heldY!} text={pointText(param, held[1])} />}
  </>
}
/** The value of the point under the finger. It stands 36 px over the point, never goes higher than the ruler and stays on the screen. */
const Bubble = ({ x, y, text }: { x: number; y: number; text: string }) => <span className="ed-value" style={{ left: `clamp(42px, calc(50% + ${x}px), calc(100% - 42px))`, top: 80 + Math.max(-24, y - 62 - (document.querySelector('.lanes')?.scrollTop ?? 0)) }}><span className="t">{text}</span></span>

export function Lyrics() {
  const lyrics = project.use(p => p.lyrics), panel = ui.use(u => u.panel), [focus, setFocus] = useState(false)
  const empty = !lyrics && !focus && panel !== 'keyboard'
  return <div className="ed-lyrics" style={{ position: 'absolute', left: 0, right: 0, bottom: 'var(--bar)', background: 'var(--bg)' }}>
    <textarea aria-label={lyrics || 'Lyrics'} value={lyrics ?? ''} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onChange={e => project.set({ lyrics: e.target.value })}
      style={at(16, 8, { width: 'calc(100% - 32px)', height: 'calc(100% - 16px)', background: 'none', border: 0, outline: 0, resize: 'none', padding: 0, color: 'var(--text)', font: "400 16px/22px 'Albert Sans', sans-serif" })} />
    {empty && <T x={0} y={0} size={16} line={22} color="var(--muted)" style={{ left: '50%', top: 'calc(49.8% - 11px)', transform: 'translateX(-50%)', pointerEvents: 'none' }}>Add lyrics/notes here…</T>}
  </div>
}
