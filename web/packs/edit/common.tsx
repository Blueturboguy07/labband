import { type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { drag, useTwice } from '../../feel'
import { gesture } from '../../store'
import './pack.css'

/** x in the 402 px wide design, scaled to the real width. */
export const pc = (n: number) => `${n / 4.02}%`
export const at = (left: number, top: number, more?: CSSProperties): CSSProperties => ({ position: 'absolute', left, top, ...more })
export const T = ({ x, y, size = 14, line = 19, weight = 450, color, children, style }: { x: number; y: number; size?: number; line?: number; weight?: number; color?: string; children: ReactNode; style?: CSSProperties }) =>
  <span className="t" style={{ position: 'absolute', left: x, top: y, fontSize: size, lineHeight: `${line}px`, fontWeight: weight, color, ...style }}>{children}</span>

const place = (node: HTMLElement, x: number) => { const b = node.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - b.left) / b.width)) }
/** A slider with one or two thumbs; values are 0..1. Like every slider: a tap does nothing, a drag moves the nearest thumb, one drag is one undo step.
 *  Only with `home`, a tap on the line goes to its place, and a double tap goes back to `home`. */
export function Range({ label, values, from = 0, ticks, home, style, onChange }: { label: string; values: number[]; from?: number | 'pair'; ticks?: boolean; home?: number; style: CSSProperties; onChange: (v: number[]) => void }) {
  const twice = useTwice()
  const down = (e: PointerEvent<HTMLElement>) => {
    e.stopPropagation()
    twice.down(e)
    const node = e.currentTarget, read = (x: number) => place(node, x)
    const n = read(e.clientX), i = values.length > 1 && Math.abs(values[1] - n) < Math.abs(values[0] - n) ? 1 : 0
    drag(e, { axis: 'x', start: () => { gesture.start(); node.classList.add('held') }, move: (_, __, m) => { const v = read(m.clientX); onChange(values.map((x, k) => k !== i ? x : values.length < 2 ? v : i ? Math.max(values[0], v) : Math.min(values[1], v))) }, end: () => { gesture.end(); node.classList.remove('held') } })
  }
  const tap = (e: MouseEvent<HTMLElement>) => { const again = twice.tap(e); if (home !== undefined) onChange([again ? home : place(e.currentTarget, e.clientX)]) }
  const [a, b] = from === 'pair' ? [values[0], values[1]] : [Math.min(from, values[0]), Math.max(from, values[0])]
  return <div className={ticks ? 'ed-range ticks' : 'ed-range'} role="slider" aria-label={label} aria-valuenow={Math.round(values[0] * 100)} style={style} onPointerDown={down} onClick={tap}>
    <i style={ticks ? { clipPath: `inset(0 ${(1 - b) * 100}% 0 ${a * 100}%)` } : { left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
    {values.map((x, k) => <b key={k} style={{ left: `${x * 100}%` }} />)}
  </div>
}
