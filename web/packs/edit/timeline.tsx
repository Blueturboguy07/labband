// Automation lanes and the lyrics page.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { Icon } from '../../ui'
import type { SlotProps } from '../../routes'
import { drag, fling, muteClick, rolling, useBack } from '../../feel'
import { barSeconds, clock, editTrack, gesture, project, ui, type Point, type Track } from '../../store'
import { laneHeight, rowSize } from '../../screens/Arrange'
import { colorVar, takes, timeline, usePps, useSong } from '../../screens/Timeline'
import { at, T } from './common'
import { own } from '../../lang'
import { appBox, middle, useWide } from '../../wide'
import { labelsOf } from '../../rules'
import { anyPoints, find, knobOf, laneIn, laneName, laneOf, laneText, pointsOf, settingsOf, withPoints, type Lane } from '../../auto'
import { Face } from '../voice/faces'
import { FX } from '../voice/data'

/** The lanes of this layer lie over the track list. A drag to the side moves the song, a drag up or down scrolls the list under them, like in the reference. The empty place around the lanes does the same. A touch that stops the rolling song makes no point. */
let stopList = () => {}
const lane = { ...timeline, onPointerDown(e: PointerEvent<HTMLElement>) {
  if (rolling()) muteClick()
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

export function Automation({ close }: SlotProps) {
  const p = project.use(s => ({ tracks: s.tracks, selectedTrack: s.selectedTrack, tempo: s.tempo, beats: s.beats, note: s.note })), { panel, mixer, screen, trackView } = ui.use(u => ({ panel: u.panel, mixer: u.mixer, screen: u.screen, trackView: u.trackView }))
  const away = mixer || screen !== 'studio' || !!trackView || !p.tracks.length
  useEffect(() => { if (away) close() }, [away, close])
  useBack(close)
  const [want, setParam] = useState<Lane>(panel?.startsWith('lane:') ? panel.slice(5) : panel?.startsWith('pan') ? 'pan' : 'volume'), [menu, setMenu] = useState(panel === 'param'), pill = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (panel?.startsWith('lane:')) ui.set({ panel: null }) }, [])
  // A setting of an effect is on one track only. The other tracks show their volume. When the effect goes away, its track does the same.
  const param = p.tracks.length ? laneIn(p.tracks.find(t => t.id === p.selectedTrack) ?? p.tracks[0], want) : want
  /** The chosen point of the selected track. `held`: a finger moves it. */
  const [mark, setMark] = useState<{ k: number; held?: boolean } | null>(null)
  useEffect(() => setMark(null), [param, p.selectedTrack])
  const px = usePps(), song = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), bar = barSeconds(p)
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
  const save = (t: Track, next: Point[]) => editTrack(t.id, withPoints(t, param, next))
  const read = (e: { clientX: number; clientY: number }, top: number, h: number): Point => [Math.max(0, clock.get() + (e.clientX - middle()) / px), Math.min(1, Math.max(0, 1 - (e.clientY - top - 8) / (h - 16)))]
  const grab = (e: PointerEvent<HTMLElement>, t: Track, k: number) => {
    let off = () => {}
    if (!takes(e, () => { off(); gesture.drop(); setMark(null) })) return timeline.onPointerDown(e)
    const top = e.currentTarget.parentElement!.getBoundingClientRect().top, h = laneHeight(t), points = pointsOf(t, param)
    off = drag(e, { slop: 2, start: () => { gesture.start(); setMark({ k, held: true }) }, move: (_, __, m) => {
      const [s, v] = read(m, top, h), lo = points[k - 1]?.[0] ?? 0, hi = points[k + 1]?.[0] ?? Infinity
      save(t, points.map((q, i) => i === k ? [Math.min(hi, Math.max(lo, s)), v] : q))
    }, end: () => { gesture.end(); setMark({ k }) } })
  }
  const tops = p.tracks.map((_, i) => p.tracks.slice(0, i).reduce((h, x) => h + rowSize(x), 0)), chipTop = tops[sel] + rowSize(p.tracks[sel])
  const held = mark?.held ? pointsOf(p.tracks[sel], param)[mark.k] : undefined, heldY = held && tops[sel] + yOf(held[1], laneHeight(p.tracks[sel]))
  // Each point of the selected track shows its value. The reference shows it only under the finger; people asked for it. Points that stand close together: the first one has the room, the chosen one goes before all.
  const chosen = pointsOf(p.tracks[sel], param), labels = labelsOf(chosen.map(([s]) => s * px), mark ? mark.k : -1).filter(k => !(mark?.held && k === mark.k))
  return <><div className="ed ed-auto" style={{ top: 80, bottom: 'calc(var(--bar) + 52px)' }}>
    <div className="ed-lane" style={{ inset: 0 }} {...lane} />
    {/* As high as all tracks: a part of the page would cut the lines of the lower tracks after a scroll. */}
    <div ref={inner} style={{ position: 'absolute', inset: 0, height: `calc(100% + ${tops.at(-1)}px)`, pointerEvents: 'none' }}>
      {p.tracks.map((t, i) => <div key={t.id} className="ed-lane" aria-label={`Automation lane, ${own(t.name)}`} style={{ top: tops[i], height: laneHeight(t) }} {...lane}
        onClick={e => { if (i !== sel) return project.set({ selectedTrack: t.id }); const s = clock.get() + (e.clientX - middle()) / px; if (s >= 0 && e.clientX - appBox().left > 56) setMark(null), save(t, [...pointsOf(t, param), read(e, e.currentTarget.getBoundingClientRect().top, laneHeight(t))]) }} />)}
      <div className="clip" style={{ pointerEvents: 'none' }}><div ref={song} className="song">
        {p.tracks.map((t, i) => {
          const h = laneHeight(t), lane = laneIn(t, param), points = pointsOf(t, lane), base = knobOf(t, lane), line: Point[] = points.length ? [[0, points[0][1]], ...points, [9999, points.at(-1)![1]]] : [[0, base], [9999, base]]
          return <div key={t.id} className="abs" style={{ ...colorVar(t), left: 0, top: tops[i], height: h, width: 1e5 }}>
            <i style={at(0, 0, { right: 0, bottom: 0, background: 'var(--scrim)', opacity: i === sel ? .35 : .8 })} />
            <svg width={1e5} height={h} style={at(0, 0, { opacity: i === sel ? 1 : .4 })}><polyline fill="none" stroke="var(--text)" strokeWidth="2" points={line.map(([s, v]) => `${Math.min(1e5, s * px)},${yOf(v, h)}`).join(' ')} /></svg>
            {i === sel && points.map(([s, v], k) => <button key={k} aria-label={`Automation point on ${own(t.name)}, bar ${Math.floor(s / bar) + 1} beat ${Math.floor((s % bar) / (bar / p.beats)) + 1}, ${Math.round(v * 100)}%`} style={at(s * px - 12, yOf(v, h) - 12, { width: 24, height: 24, pointerEvents: 'auto', touchAction: 'none' })}
              onPointerDown={e => grab(e, t, k)} onClick={e => { e.stopPropagation(); setMark({ k }) }} onDoubleClick={() => { setMark(null); save(t, points.filter((_, j) => j !== k)) }}>
              <i style={{ width: 12, height: 12, borderRadius: 6, background: mark?.k === k ? 'var(--c)' : 'var(--bg)', border: '2px solid var(--text)' }} /></button>)}
          </div>
        })}
        {labels.map(k => { const [s, v] = chosen[k], h = laneHeight(p.tracks[sel]), y = yOf(v, h); return <span key={k} className="ed-label" style={{ left: s * px, top: tops[sel] + (y < 28 ? y + 9 : y - 23) }}><span className="t">{laneText(p.tracks[sel], param, v)}</span></span> })}
        {held && <i className="ed-held" style={{ left: held[0] * px, top: heldY! - 32 }} />}
      </div></div>
      <button ref={pill} className="ed-chip" style={{ right: 44, top: chipTop, background: menu ? 'var(--text)' : undefined, color: menu ? 'var(--ink)' : undefined, fontWeight: menu ? 450 : 620 }} onClick={() => setMenu(!menu)}>
        <Icon name="auto" size={16} /><span className="t">{laneName(p.tracks[sel], param)}</span><Icon name={menu ? 'up' : 'down'} size={16} /></button>
      <button aria-label="Close automation" className="ed-chip" style={{ right: 4, top: chipTop, width: 32, padding: 0 }} onClick={close}><Icon name="close" size={16} /></button>
      {menu && <><div className="cover" onClick={() => setMenu(false)} /><Lanes t={p.tracks[sel]} lane={param} pill={pill} top={chipTop + 40} pick={k => { setParam(k); setMenu(false) }} /></>}
    </div>
  </div>
    {held && <Bubble x={(held[0] - clock.get()) * px} y={heldY!} text={laneText(p.tracks[sel], param, held[1])} />}
  </>
}
/** What a lane can show: Volume, Pan, Blend, then the effects in the order of the chain. An effect opens its own list. A dot stands at everything that has points. */
function Lanes({ t, lane, pill, top, pick }: { t: Track; lane: Lane; pill: RefObject<HTMLButtonElement | null>; top: number; pick: (lane: Lane) => void }) {
  const box = useRef<HTMLDivElement>(null), [uid, setUid] = useState<number | null>(null), chain = (t.chain ?? []).filter(l => settingsOf(l.name).length), open = chain.find(l => l.uid === uid), inside = find(t, lane)?.link, wide = useWide()
  // It hangs at the left edge of the button when there is room for it, else at the right edge. A long list stays on the page and scrolls.
  useLayoutEffect(() => {
    const node = box.current!, b = pill.current!, page = node.closest<HTMLElement>('.ed-auto')!, from = document.querySelector('.lanes')?.scrollTop ?? 0
    node.style.left = `${b.offsetLeft + WIDTH <= page.clientWidth ? b.offsetLeft : b.offsetLeft + b.offsetWidth - WIDTH}px`
    node.style.maxHeight = `${page.clientHeight - 8}px`
    node.style.top = `${Math.max(from, Math.min(top, from + page.clientHeight - 8 - node.offsetHeight))}px`
  }, [uid, top, wide])
  const row = (key: Lane, name: string, on: boolean, dot: boolean, run: () => void, effect?: string) => <button key={key} role="menuitem" className={`${on ? 'on' : ''}${effect ? ' more' : ''}${dot ? ' dot' : ''}`} onClick={run}>
    <i>{effect ? <Small name={effect} /> : <Icon name="auto" size={16} />}</i><span className="t">{name}</span>{dot && <em />}{effect && <Icon name="chevron" size={16} />}</button>
  return <div ref={box} className="ed-pop ed-lanes" role="menu" style={{ ...colorVar(t), top, width: WIDTH }}>
    {open ? <>
      <button className="back" onClick={() => setUid(null)}><Icon name="chevron" size={16} /><i><Small name={open.name} /></i><span className="t">{open.name}</span></button>
      {settingsOf(open.name).map(s => { const k = laneOf(open, s.key); return row(k, s.p.n, k === lane, !!open.auto?.[s.key]?.length, () => pick(k)) })}
    </> : <>
      {['volume', 'pan', ...(t.chain?.length ? ['blend'] : [])].map(k => row(k, laneName(t, k), k === lane, pointsOf(t, k).length > 0, () => pick(k)))}
      {chain.map(l => row(String(l.uid), l.name, l === inside, anyPoints(l), () => setUid(l.uid), l.name))}
    </>}
  </div>
}
const WIDTH = 168
const Small = ({ name }: { name: string }) => <Face name={name} size={Math.min(24, (FX[name].w || 48) * 24 / 56)} />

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
