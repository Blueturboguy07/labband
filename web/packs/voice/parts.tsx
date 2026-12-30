// Small parts and our own icon drawings for this pack.
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { OUT, useBack, useMotion } from '../../feel'
import { Icon, NumberDialog, Sheet, Slider } from '../../ui'
import { gesture, project, ui, useUndoScope } from '../../store'
import { place, valueAt, valueText, type Param } from './data'
import { kindIcon } from '../../screens/Mixer'
import { Late } from '../../screens/Panel'
import { current, vx } from './state'
import { own } from '../../lang'
import type { Lane } from '../../auto'

const P: Record<string, string> = {
  adjust: 'M2 8h3 M13.500 8H22 M10 5.500a2.500 2.500 0 1 0 .01 0 M2 16h10.500 M19 16h3 M16 13.500a2.500 2.500 0 1 0 .01 0',
  back: 'M20 12H5 M11 5l-7 7 7 7',
  star: 'M12 3.5l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 17l-5.3 2.8 1.1-5.9-4.4-4.1 6-.8Z',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  search: 'M10.5 4a6.5 6.5 0 1 0 .01 0 M15.5 15.5 21 21',
  spark: 'M10 6l1.8 5.2L17 13l-5.2 1.8L10 20l-1.8-5.2L3 13l5.2-1.8Z M18 3v6 M15 6h6',
  vdots: 'M12 5v.1 M12 12v.1 M12 19v.1',
  copy: 'M9 9h11v11H9Z M5 15H4V4h11v1',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4Z M12 10a3 3 0 1 0 .01 0',
  down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6',
  history: 'M5 8a8 8 0 1 1-1 5 M4 4v5h5 M12 8v4l3 2',
  note: 'M9 18V6l10-2v12 M6.5 16a2.5 2.5 0 1 0 .01 0 M16.5 14a2.5 2.5 0 1 0 .01 0',
  fx: 'M4 5h16v14H4Z M7 15V9h4 M7 12h3 M13 9l5 6 M18 9l-5 6',
  diamond: 'M11 5l8 8-8 7-7-7Z M18 4a1.5 1.5 0 1 0 .01 0',
  glasses: 'M4 12h7v6H4Z M13 12h7v6h-7Z M5 8c1-3 3-3 3 0 M16 8c0-3 2-3 3 0',
  waves: 'M5 6c4 3 10 3 14 0 M7 12h10 M5 18c4-3 10-3 14 0',
  atom: 'M12 12v.1 M5 5c3-3 17 11 14 14S2 8 5 5Z M19 5c3 3-11 17-14 14S16 2 19 5Z',
  rings: 'M12 4a8 8 0 1 0 .01 0 M14 10a4 4 0 1 0 .01 0',
  chip: 'M7 7h10v10H7Z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4',
  x: 'M6 6l12 12 M18 6 6 18',
  clear: 'M12 3.5a8.5 8.5 0 1 0 .01 0 M9 9l6 6 M15 9l-6 6',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  pen: 'M5 19l1-4.500L16 4.500l3.500 3.500L9.500 18Z',
  mic: 'M8.8 5.700a3.200 3.200 0 0 1 6.400 0v5.600a3.200 3.200 0 0 1-6.400 0Z M5 11.500a7 7 0 0 0 14 0 M12 18.500V22',
}
export function I({ n, size = 24, fill }: { n: string; size?: number; fill?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={n === 'vdots' ? 3.4 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
}

type N = number | string
type Box = { x?: N; y?: N; w?: N; h?: N; r?: N }
export const at = ({ x, y, w, h, r }: Box): CSSProperties => ({ position: 'absolute', left: x, right: r, top: y, width: w, height: h })
/** Absolute button. */
export function B({ label, cls = '', onClick, children, style, off, ...box }: Box & { label?: string; cls?: string; off?: boolean; onClick?: () => void; children?: ReactNode; style?: CSSProperties }) {
  return <button className={cls} aria-label={label} disabled={off} onClick={onClick} style={{ ...at(box), ...style }}>{typeof children === 'string' ? <span className="vx-t">{children}</span> : children}</button>
}
export function T({ children, cls = '', style, ...box }: Box & { children: ReactNode; cls?: string; style?: CSSProperties }) {
  return <span className={`vx-t ${cls}`} style={{ ...at(box), ...style }}>{children}</span>
}
export const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** The icon of the chosen track: a guitar for guitar and bass. */
const TrackKind = () => { const kind = project.use(p => p.tracks.find(t => t.id === p.selectedTrack)?.kind ?? 'voice'); return kind === 'voice' ? <I n="mic" /> : <Icon name={kindIcon(kind)} /> }
export function TrackHead({ name, color, close, icon }: { name: string; color: number; close: () => void; icon?: ReactNode }) {
  return <>
    <i className="vx-grab" />
    <span style={{ ...at({ x: 8, y: 110, w: 24, h: 24 }), color: `var(--track-${color})` }}>{icon ?? <TrackKind />}</span>
    <T x={40} y={114} h={19} cls="vx-m" style={{ maxWidth: 'calc(100% - 100px)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{own(name)}</T>
    <B r={3} y={99} w={48} h={48} label="Close" onClick={close}><I n="x" size={24} /></B>
  </>
}

/** A page over the whole studio. With `bar` the transport stays in sight, but the mixer and the record button rest. `late`: it is there at once and its parts follow. */
export function Full({ children, back, bar, late }: { children: ReactNode; back: () => void; bar?: boolean; late?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMotion(ref, () => late ? null : [[{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1, transform: 'none' }], 200, OUT], () => [[{ opacity: 1 }, { opacity: 0 }], 120, 'linear'])
  useBack(back)
  return <div ref={ref} className={bar ? 'vx-full bar56' : 'vx-full'} data-layer="24">{bar && <Bared />}{late ? <Late>{children}</Late> : children}</div>
}
function Bared() {
  useUndoScope()
  useEffect(() => { ui.set({ full: true }); return () => ui.set({ full: false }) }, [])
  return null
}
export function Bar({ title, back, children }: { title: ReactNode; back: () => void; children?: ReactNode }) {
  return <>
    <B x={4} y={4} w={48} h={48} label="Go Back" onClick={back}><I n="back" /></B>
    <T x={52} y={17} h={23} cls="vx-title">{title}</T>
    {children}
  </>
}

/** A setting with points moves by itself. A finger on it only shows this box, like in the reference. `lane` is null while it is closed. */
export type Moving = { ask: (open: boolean) => void; open: boolean; lane: Lane; /** Without it: the open track. */ track?: string }
/** The mark right of the name of such a setting, and its box. */
export function Mark({ m, style, bare }: { m: Moving; style?: CSSProperties; /** Only the box, without the mark. */ bare?: boolean }) {
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!m.open) return
    const away = (e: Event) => { if (!box.current!.contains(e.target as Node)) m.ask(false) }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [m.open])
  return <span ref={box} className="vx-mark" style={style}>
    {!bare && <button className="vx-dots" aria-label="Automation" onClick={() => m.ask(!m.open)}><Icon name="auto" size={14} /></button>}
    {m.open && <Asked m={m} />}
  </span>
}
function Asked({ m }: { m: Moving }) {
  useBack(() => m.ask(false))
  return <button className="vx-ask" onClick={e => { e.stopPropagation(); const id = m.track ?? current()?.id; if (id) project.set({ selectedTrack: id }); ui.set({ slot: 'automation', panel: `lane:${m.lane}`, trackView: null, mini: false, mixer: false, screen: 'studio' }) }}><span className="vx-t">Open Automation</span></button>
}
/** Name, value box and slider of one setting. A tap on the value opens the number dialog, a tap on "beat" changes the unit. */
export function Setting({ of, p, title, value, start = p.d, onChange, onUnit, info, dim, extra, left, moving }: { moving?: Moving; /** The effect of this setting: two effects can have a setting with the same name. */ of: number; p: Param; title?: ReactNode; value: number; /** A double tap on the slider goes back to this. */ start?: number; onChange: (n: number) => void; onUnit?: () => void; info?: string; dim?: boolean; extra?: ReactNode; left?: ReactNode }) {
  const open = vx.view(s => s.number === p.n && vx.isOpen(of))
  return <div className={dim ? 'vx-row dim' : 'vx-row'} style={{ height: info ? 115 : 96 }}>
    {left ?? (moving ? <span className="vx-named" style={at({ x: 24, y: 17.5, h: 19 })}><T cls="vx-m" style={{ position: 'static' }}>{title ?? p.n}</T><Mark m={moving} /></span> : <T x={24} y={17.5} h={19} cls="vx-m">{title ?? p.n}</T>)}
    {left && moving && <Mark m={moving} style={at({ x: 84, y: 17.5 })} />}
    <span className="vx-vals" style={at({ r: 24, y: 11.5 })}>{extra}
      <button className="vx-val" aria-label={`${p.n} value`} disabled={p.u === 'beat'} onClick={() => moving ? moving.ask(true) : vx.set({ number: p.n })}>{valueText(p, value)}{!onUnit && p.u && <em> {p.u}</em>}</button>
      {onUnit && <button className="vx-val" aria-label={`${p.n} unit`} onClick={onUnit}>{p.u}</button>}
    </span>
    <Slider label={p.n} value={place(p, value)} start={place(p, start)} style={at({ x: 22, r: 22, y: 51.7 })} onChange={x => onChange(valueAt(p, x))} />
    {info && <T x={24} y={81} h={15} cls="vx-help">{info}</T>}
    {open && <NumberDialog title={p.n} value={valueText(p, value)} unit={p.u} min={p.min} max={p.max} onSave={n => { gesture.start(); onChange(Number(n.toFixed(p.dec))); gesture.end() }} onClose={() => vx.set({ number: null })} />}
  </div>
}

/** A list of choices that comes up from the bottom. */
export function Choices({ title, options, value, pick, close }: { title: string; options: string[][]; value: string; pick: (o: string) => void; close: () => void }) {
  const h = Math.min(760, 86 + options.length * 62)
  return <Sheet top={874 - h} onClose={close}>
    <div className="sheet-title" style={{ top: 24 }}>{title}</div>
    <div className="vx-scroll-y" style={at({ x: 0, r: 0, y: 66, h: h - 70 })}>
      {options.map(([n, desc]) => <button key={n} className="vx-opt" onClick={() => { pick(n); close() }}>
        <span><span className="vx-t" style={{ fontSize: 16 }}>{n}</span>{desc && <span className="vx-t vx-help">{desc}</span>}</span>{n === value && <Icon name="check" size={22} />}
      </button>)}
    </div>
  </Sheet>
}
