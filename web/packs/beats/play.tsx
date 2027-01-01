// Virtual instrument: keyboard, smart grid, smart keys.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, Pop } from '../../ui'
import { drag } from '../../feel'
import { gesture, project, type Track } from '../../store'
import { real } from '../../device'
import { Panel } from '../../screens/Panel'
import { colorVar } from '../../screens/Timeline'
import { useTrack } from '../../screens/tracks'
import { DIALS, HIGH, LOW, NAMES, REAL_KIT, REAL_PADS, SCALES, instData, isDrum, byHand, keys, noteName, padNote, setData, touchNote } from './song'
import { Head, I, Velocity, at, bx, pop, room, slider } from './state'
import { NoteEditor } from './notes'
import { KitList } from './browse'
import { useWide } from '../../wide'

/** Every finger plays the key under it, also while it slides. Keys carry `data-m`. */
export function Fingers({ t, style, className, children }: { t: Track; style: CSSProperties; className?: string; children: ReactNode }) {
  const live = useRef(new Map<number, number>()), box = useRef<HTMLDivElement>(null), track = useRef(t)
  track.current = t
  const count = (m: number) => [...live.current.values()].filter(x => x === m).length
  const show = (m: number, on: boolean) => box.current?.querySelectorAll(`[data-m="${m}"]`).forEach(e => e.classList.toggle('lit', on))
  const off = (id: number, when?: number) => { const m = live.current.get(id); live.current.delete(id); if (m !== undefined && !count(m)) { show(m, false); touchNote(track.current, m, 0, when) } }
  const on = (id: number, e: { clientX: number; clientY: number; timeStamp: number }) => {
    const key = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-m]'), m = key && box.current?.contains(key) ? +key.dataset.m! : undefined
    if (m === live.current.get(id)) return
    off(id, e.timeStamp)
    if (m === undefined) return
    const b = key!.getBoundingClientRect()
    live.current.set(id, m); show(m, true)
    touchNote(track.current, m, byHand(.55 + .4 * Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))), e.timeStamp) // lower on the key = harder
  }
  useEffect(() => () => { for (const id of [...live.current.keys()]) off(id) }, [])
  const down = (e: ReactPointer) => {
    if (e.button) return
    const id = e.pointerId, move = (m: PointerEvent) => { if (m.pointerId === id) on(id, m) }
    const up = (m: PointerEvent) => { if (m.pointerId !== id) return; off(id, m.timeStamp); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    ;(e.target as Element).releasePointerCapture?.(id)
    on(id, e)
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  return <div ref={box} className={className} style={{ position: 'absolute', touchAction: 'none', ...style }} onPointerDown={down}>{children}</div>
}

/** Place of the keys, `x` px from both sides, y `top` and `bottom` px from the end. The knob row needs 99 px of the height, or 248 px (five knobs: 288) at the left of a phone on its side. The Velocity slider stands over the keys; on its side, in the head. */
function place(t: Track, wide: boolean, x: number, top: number, bottom: number): CSSProperties {
  const knobs = bx.get().dials && DIALS[keys(t).inst]
  return { left: x + (wide && knobs ? knobs.length > 4 ? 288 : 248 : 0), right: x, top: top + (wide ? 0 : (knobs ? 99 : 0) + slider()), bottom }
}
/** One knob of an instrument: 13 dots, the value in a white box while the finger is down. A drag of 222 px goes from 0 to 100. */
function Dial({ label, value, set }: { label: string; value: number; set: (v: number) => void }) {
  const [held, setHeld] = useState(false), at = (deg: number, r: number) => [30 + Math.sin(deg * Math.PI / 180) * r, 30 - Math.cos(deg * Math.PI / 180) * r], [x, y] = at(value * 270 - 135, 15)
  const down = (e: ReactPointer<SVGSVGElement>) => {
    const from = value, up = () => { setHeld(false); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    setHeld(true)
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    drag(e, { axis: 'y', start: () => gesture.start(), move: (_, dy) => set(Math.min(1, Math.max(0, from - dy / 222))), end: () => { gesture.end(); up() } })
  }
  return <div className="bx-dial">
    {held && <b>{Math.round(value * 100)}</b>}
    <svg width="60" height="60" viewBox="0 0 60 60" role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)} onPointerDown={down}>
      {Array.from({ length: 13 }, (_, i) => { const [cx, cy] = at(i * 22 - 135, 27); return <circle key={i} cx={cx} cy={cy} r="1" fill="var(--muted)" /> })}
      <circle cx="30" cy="30" r="19.500" fill="color-mix(in srgb, var(--c) 50%, #000)" /><line x1="30" y1="30" x2={x} y2={y} stroke="var(--text)" strokeWidth="2" strokeLinecap="round" />
    </svg>
    <span>{label}</span>
  </div>
}
function Dials({ t }: { t: Track }) {
  const k = keys(t), list = DIALS[k.inst], now = k.dials ?? list.map(d => d[1])
  return <div className={list.length > 4 ? 'bx-dials five' : 'bx-dials'}>{list.map(([label], i) => <Dial key={label} label={label} value={now[i]} set={v => setData(t.id, { dials: now.map((x, j) => i === j ? v : x) })} />)}</div>
}

const WHITE = [0, 2, 4, 5, 7, 9, 11], BLACK: [number, number][] = [[1, 28], [3, 92], [6, 188], [8, 253], [10, 317]]
/** On a phone on its side: x of the black keys in parts of the octave. */
const WIDE_BLACK = [.074, .24, .49, .657, .824]
const has = (t: Track) => keys(t).inst === REAL_KIT ? isDrum : (m: number) => m >= LOW && m <= HIGH
function Keyboard({ t }: { t: Track }) {
  const k = keys(t), root = NAMES.indexOf(k.key), scale = SCALES[k.scale], dots = k.scale !== 'Chromatic', wide = useWide(), ok = has(t)
  // Two octaves: one over the other, or side by side on a phone on its side.
  return <Fingers t={t} style={place(t, wide, wide ? 8 : 9, 149, 8)}>{[1, 0].map(up => { const c = (k.oct + up + 1) * 12
    return <div key={up} className="bx-octave" style={wide ? { top: 0, height: '100%', left: up ? '50%' : 0, right: 'auto', width: '50%' } : up ? { top: 0 } : { bottom: 0 }}>
      {WHITE.map((n, i) => <i key={n} data-m={ok(c + n) ? c + n : undefined} aria-label={noteName(c + n)} className={ok(c + n) ? 'bx-white' : 'bx-white none'} style={wide ? { left: `calc(${i / 7 * 100}% + 1px)`, width: `calc(${100 / 7}% - 2.3px)` } : { left: `${i / 7 * 100}%`, width: `calc(${100 / 7}% - 1px)` }}>
        {n === 0 && <small>{noteName(c)}</small>}{dots && scale.includes((n - root + 12) % 12) && <u />}</i>)}
      {BLACK.map(([n, x], i) => <i key={n} data-m={ok(c + n) ? c + n : undefined} aria-label={noteName(c + n)} className={ok(c + n) ? 'bx-black' : 'bx-black none'} style={wide ? { left: `${WIDE_BLACK[i] * 100}%`, width: '10.26%' } : { left: `${x / 384 * 100}%`, width: `${39 / 384 * 100}%` }}>{dots && scale.includes((n - root + 12) % 12) && <u />}</i>)}
    </div> })}</Fingers>
}
/** The next notes of the scale from the octave's root. */
const steps = (t: Track, n: number, from = 0) => { const k = keys(t), s = SCALES[k.scale], base = (k.oct + 1) * 12 + NAMES.indexOf(k.key); return Array.from({ length: n }, (_, i) => base + Math.floor((i + from) / s.length) * 12 + s[(i + from) % s.length]) }
function SmartGrid({ t }: { t: Track }) {
  const wide = useWide(), [rows, cols] = wide ? [2, 6] : [6, 4], all = steps(t, rows * cols), root = NAMES.indexOf(keys(t).key), dots = keys(t).scale !== 'Chromatic', kit = keys(t).inst === REAL_KIT, ok = has(t), name = (m: number) => kit ? m === 35 ? 'Kick 2' : REAL_PADS[m - 36] ?? '' : noteName(m)
  return <Fingers t={t} className={kit ? 'bx-smart bx-kitpads' : 'bx-smart'} style={{ ...place(t, wide, 10, 151, 11), gridTemplate: `repeat(${rows}, 1fr) / repeat(${cols}, 1fr)` }}>{Array.from({ length: rows }, (_, i) => rows - 1 - i).flatMap(r => Array.from({ length: cols }, (_, c) => { const m = all[r * cols + c], note = kit ? padNote(m) : m
    return <i key={m} data-m={ok(note) ? note : undefined} aria-label={name(m) || undefined} className={['bx-gpad', dots && m % 12 === root && 'root', !dots && !kit && NAMES[m % 12].length > 1 && 'black'].filter(Boolean).join(' ')}>{name(m)}</i> }))}</Fingers>
}
function SmartKeys({ t }: { t: Track }) {
  const n = SCALES[keys(t).scale].length, wide = useWide(), rows = wide ? [0] : [2, 1, 0], ok = has(t)
  return <Fingers t={t} className="bx-bands" style={{ ...place(t, wide, 12, 153, 12), gridTemplateRows: `repeat(${rows.length}, 1fr)` }}>{rows.map(o => { const row = steps(t, n + 1, o * n)
    return <div key={o} className="bx-card">{row.map((m, i) => <i key={i} data-m={ok(m) ? m : undefined} aria-label={noteName(m)} className="bx-strip">{(i === 0 || i === n) && <small>{noteName(m)}</small>}</i>)}</div> })}</Fingers>
}

const LAYOUTS = [['keys', 'Keyboard', 'keys'], ['grid', 'Smart Grid', 'grid'], ['smart', 'Smart Keys', 'smart']] as const
export function LayoutButton({ t }: { t: Track }) {
  const open = bx.use(s => s.pop === 'layout'), mode = keys(t).mode
  const dials = bx.use(s => s.dials)
  return <>
    {DIALS[keys(t).inst] && <button style={{ left: 'calc(100% - 104px)' }} aria-label="Knobs" aria-pressed={dials} onClick={() => bx.set({ dials: !dials })}><span className={dials ? 'circle on' : 'circle lit'}><I n="dials" s={24} w={1.6} /></span></button>}
    <button style={{ left: 'calc(100% - 52px)' }} aria-label="Keys Layout" onClick={() => pop('layout')}><I n={mode} s={22} /></button>
    {open && document.querySelector('.app') && createPortal(<Pop onClose={() => bx.set({ pop: '' })} origin="bottom right" className="menu bx-layouts" style={{ right: 4, bottom: 'calc(var(--bar) + 46px)' }}>{LAYOUTS.map(([m, label, icon]) => <button key={m} role="menuitem" className={mode === m ? 'on' : ''} onClick={() => { setData(t.id, { mode: m }, true); bx.set({ pop: '' }) }}><I n={icon} s={24} /><span className="t">{label}</span></button>)}</Pop>, document.querySelector('.app')!)}
  </>
}

/** The rows of the real kit are its drums: over note 59 each row played the ride, and under 35 the kick. A note of an old song beside them keeps its row and its sound. */
function KitNotes({ t }: { t: Track }) {
  const rows = useRef([35, 59]), all = t.regions.flatMap(r => r.notes?.map(n => n.m) ?? [])
  rows.current = [Math.min(rows.current[0], ...all), Math.max(rows.current[1], ...all)]
  const [low, high] = rows.current
  return <NoteEditor key={`${t.id} ${rows.current}`} t={t} low={low} high={high} />
}

export function Instruments() {
  const t = useTrack('instrument'), s = bx.use(s => ({ pop: s.pop, mode: s.mode, view: s.view, dials: s.dials })), busy = project.use(p => p.transport === 'recording' || p.transport === 'countin'), loading = real.use(s => s.loading) && !!t && /^Real /.test(keys(t).inst), wide = useWide(), soft = project.use(slider) > 0 && s.mode === 'keys'
  if (!t) return null
  const k = keys(t), label = k.scale === 'Major' ? `${k.key} maj` : k.scale === 'Minor' ? `${k.key} min` : k.key, Play = { keys: Keyboard, grid: SmartGrid, smart: SmartKeys }[k.mode]
  // The drums of the real kit end in octave 3.
  const top = k.inst === REAL_KIT ? 3 : 7, oct = (by: number) => setData(t.id, { oct: Math.max(0, Math.min(top, k.oct + by)) }, true)
  return <>
    <Panel><div className="bx-inst" style={colorVar(t)}>
      <Head t={t} y={96} sub={loading ? 'Loading' : k.inst} onSub={busy ? undefined : () => bx.set({ view: 'kits', pop: '' })}>
        <div className="bx-headpills" ref={room}>
          {soft && wide && <Velocity />}
          <div className="bx-pill bx-oct"><button aria-label="Previous Octave" disabled={k.oct <= 0} onClick={() => oct(-1)}><I n="left" s={14} /></button><span className="t">Oct {k.oct}</span><button aria-label="Next Octave" disabled={k.oct >= top} onClick={() => oct(1)}><I n="right" s={14} /></button></div>
          <button className={s.pop === 'key' ? 'bx-pill on' : 'bx-pill'} style={{ padding: '0 14px 0 16px' }} aria-label={`Key ${label}`} onClick={() => pop('key')}><span className="t">{label}</span><Icon name={s.pop === 'key' ? 'up' : 'down'} size={16} /></button>
        </div>
      </Head>
      {s.mode === 'midi' ? k.inst === REAL_KIT ? <KitNotes t={t} /> : <NoteEditor key={t.id} t={t} low={LOW} high={HIGH} /> : <>{s.dials && DIALS[k.inst] && <Dials t={t} />}{soft && !wide && <Velocity top={145 + (s.dials && DIALS[k.inst] ? 99 : 0)} />}<Play t={t} /></>}
      {s.pop === 'key' && <Pop onClose={() => bx.set({ pop: '' })} className="bx-pop bx-keys" style={{ ...at(8, 142), right: 8, height: 104 }}>
        {[NAMES, Object.keys(SCALES)].map((list, i) => <div key={i}>{list.map(n => <button key={n} className={(i ? k.scale : k.key) === n ? 'bx-sel' : ''} style={i ? { padding: '0 12px' } : undefined} onClick={() => setData(t.id, i ? { scale: n } : { key: n })}>{n}</button>)}</div>)}
      </Pop>}
    </div></Panel>
    {s.view === 'kits' && <KitList pick={inst => { setData(t.id, instData(inst, k)); bx.set({ view: '' }) }} close={() => bx.set({ view: '' })} />}
  </>
}
