// "Trim track section": the part of the track that plays under the video. The window is as long as the take, or 3:00 before a take.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { engine } from '../../engine'
import { drag, useBack } from '../../feel'
import { own } from '../../lang'
import { clockText, latest, LONG, type Mix } from '../../mix'
import { Icon, Repeat } from '../../ui'

const BARS = 96, time = (s: number) => `${clockText(s)}.${Math.floor(s * 10 + 1e-6) % 10}`
export function Trim({ m, hear, hush, close }: { m: Mix; hear: (from: number) => void; hush: () => void; close: () => void }) {
  const track = m.track!, [was] = useState(track.from), [from, setFrom] = useState(track.from), [bars, setBars] = useState<number[]>([]), wave = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null), timer = useRef(0)
  // A track that already began later than that (chosen before the take) keeps its place.
  const last = Math.max(was, latest(track, m.take)), total = track.seconds, long = Math.min(m.take?.seconds ?? LONG, total - from), place = (s: number) => Math.round(Math.max(0, Math.min(last, s)) * 10) / 10
  const no = () => { clearTimeout(timer.current); if (from !== was || track.from !== was) hear(was); close() }, yes = () => { if (track.from !== from) hear(from); close() }
  useBack(no)
  useEffect(() => { hear(was); return () => { clearTimeout(timer.current); hush() } }, [])
  useEffect(() => {
    let live = true
    engine.peaks(track.clip).then(p => {
      if (!live || !p) return
      const step = p.values.length / BARS, tops = Array.from({ length: BARS }, (_, i) => { let v = 0; for (let k = Math.floor(i * step); k < (i + 1) * step && k < p.values.length; k++) v = Math.max(v, p.values[k]); return v }), top = Math.max(1, ...tops)
      setBars(tops.map(v => v / top))
    }, () => {})
    return () => { live = false }
  }, [track.clip])
  useEffect(() => {
    let frame = 0
    const tick = () => { frame = requestAnimationFrame(tick); const at = track.from + engine.heardAt(performance.now()); if (line.current) { line.current.style.left = `${at / total * 100}%`; line.current.style.opacity = at >= track.from && at <= track.from + long ? '1' : '0' } }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [track.from, long])
  const go = (s: number) => { const next = place(s); setFrom(next); return next }
  const pull = (e: PointerEvent<HTMLElement>) => {
    const b = wave.current!.getBoundingClientRect(), at = (e.clientX - b.x) / b.width * total
    // A touch beside the window brings its middle there.
    let next = at < from || at > from + long ? go(at - long / 2) : from
    const start = next
    if (start !== from) { clearTimeout(timer.current); timer.current = window.setTimeout(() => hear(start), 250) }
    drag(e, { axis: 'x', slop: 3, start: () => clearTimeout(timer.current), move: dx => { next = go(start + dx / b.width * total) }, end: ({ dx, ok }) => hear(ok ? go(start + dx / b.width * total) : next) }) // a slow phone gives the last piece of the way only with the end of the touch
  }
  const nudge = (by: number) => { const next = go(from + by); clearTimeout(timer.current); timer.current = window.setTimeout(() => hear(next), 350) }
  return <>
    <button className="vm-cancel" aria-label="Close" onClick={yes} />
    <div className="vm-volume vm-trim" role="dialog" aria-label="Trim track section">
      <h2><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3.500a2.700 2.700 0 1 0 .01 0 M6 15a2.700 2.700 0 1 0 .01 0 M8.300 7.700 20 18.500 M8.300 16.300 20 5.500" /></svg><span className="t">Trim track section</span></h2>
      <p>{own(track.name)}</p>
      <div className="wave" ref={wave} role="slider" tabIndex={0} aria-label="Start of the track" aria-valuemin={0} aria-valuemax={Math.round(last)} aria-valuenow={Math.round(from)} aria-valuetext={time(from)} onPointerDown={pull}
        onKeyDown={e => { const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (by) { e.preventDefault(); nudge(by) } }}>
        <svg viewBox={`0 0 ${BARS * 4} 60`} preserveAspectRatio="none">{Array.from({ length: BARS }, (_, i) => { const h = Math.max(2, (bars[i] ?? 0) * 48), s = (i + .5) / BARS * total; return <rect key={i} x={i * 4 + .8} y={30 - h / 2} width="2.400" height={h} className={s >= from && s <= from + long ? 'in' : ''} /> })}</svg>
        <i className="window" style={{ left: `${from / total * 100}%`, width: `${long / total * 100}%` }} /><b ref={line} />
      </div>
      <div className="fine">
        <Repeat aria-label="Start earlier" disabled={from <= 0} run={() => nudge(-.1)}><Icon name="minus" size={20} /></Repeat>
        <span>{`${time(from)} – ${time(from + long)}`}</span>
        <Repeat aria-label="Start later" disabled={from >= last} run={() => nudge(.1)}><Icon name="plus" size={20} /></Repeat>
      </div>
      <div><button onClick={no}>Cancel</button><button className="main" onClick={yes}>Done</button></div>
    </div>
  </>
}
