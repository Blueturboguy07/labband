import { useLayoutEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { SLOP, drag, useTwice } from '../../feel'
import { dragPair } from '../../rules'
import { isPhone, plugin } from '../../studio'
import { gesture } from '../../store'
import './pack.css'

/** x in the 402 px wide design, scaled to the real width. */
export const pc = (n: number) => `${n / 4.02}%`
export const at = (left: number, top: number, more?: CSSProperties): CSSProperties => ({ position: 'absolute', left, top, ...more })
export const T = ({ x, y, size = 14, line = 19, weight = 450, color, children, style }: { x: number; y: number; size?: number; line?: number; weight?: number; color?: string; children: ReactNode; style?: CSSProperties }) =>
  <span className="t" style={{ position: 'absolute', left: x, top: y, fontSize: size, lineHeight: `${line}px`, fontWeight: weight, color, ...style }}>{children}</span>

const place = (node: HTMLElement, x: number) => { const b = node.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - b.left) / b.width)) }
/** While the slider shows, the back gesture of Android takes no touch on its line: the handles go to the edge of the screen. The iPhone has no such gesture in this app. */
function useStrip() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!isPhone) return
    const tell = (top: number, high: number) => { plugin.strip({ top, high }).catch(() => { /* iPhone */ }) }
    const look = () => { const b = ref.current!.getBoundingClientRect(), all = window.innerHeight; tell((b.top - 14) / all, (b.height + 16) / all) }
    look()
    window.addEventListener('resize', look)
    return () => { window.removeEventListener('resize', look); tell(0, 0) }
  }, [])
  return ref
}
/** A slider with one or two thumbs; values are 0..1. Like every slider: a tap does nothing, a drag moves the nearest thumb, one drag is one undo step.
 *  Only with `home`, a tap on the line goes to its place, and a double tap goes back to `home`. */
export function Range({ label, values, from = 0, ticks, home, style, onChange }: { label: string; values: number[]; from?: number | 'pair'; ticks?: boolean; home?: number; style: CSSProperties; onChange: (v: number[]) => void }) {
  const twice = useTwice(), line = useStrip()
  const down = (e: PointerEvent<HTMLElement>) => {
    e.stopPropagation()
    twice.down(e)
    const node = e.currentTarget, read = (x: number) => place(node, x)
    const n = read(e.clientX), wide = node.getBoundingClientRect().width
    drag(e, { axis: 'x', start: () => { gesture.start(); node.classList.add('held') }, move: (dx, _, m) => onChange(values.length > 1 ? dragPair(values, n, dx / wide, SLOP / wide) : [read(m.clientX)]), end: () => { gesture.end(); node.classList.remove('held') } })
  }
  const tap = (e: MouseEvent<HTMLElement>) => { const again = twice.tap(e); if (home !== undefined) onChange([again ? home : place(e.currentTarget, e.clientX)]) }
  const [a, b] = from === 'pair' ? [values[0], values[1]] : [Math.min(from, values[0]), Math.max(from, values[0])]
  return <div ref={line} className={ticks ? 'ed-range ticks' : 'ed-range'} role="slider" aria-label={label} aria-valuenow={Math.round(values[0] * 100)} style={style} onPointerDown={down} onClick={tap}>
    <i style={ticks ? { clipPath: `inset(0 ${(1 - b) * 100}% 0 ${a * 100}%)` } : { left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
    {values.map((x, k) => <b key={k} style={{ left: `${x * 100}%` }} />)}
  </div>
}
