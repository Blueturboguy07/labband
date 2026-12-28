// Texts and stickers on the film: the layer of the edit page, the page to write a text, the sheet of stickers, and the PNG for the video.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { whole } from '../../camera'
import { haptic, muteClick, SLOP, useBack } from '../../feel'
import { own } from '../../lang'
import type { Mix } from '../../mix'
import { boxOf, EDGE, paint, placeOf, pull, STICKER, TEXT, WIDE, type Item, type Pen, type Sticker } from '../../overlay'
import { Sheet } from '../../ui'
import { STICKERS } from './stickers'

export type Box = { x: number; y: number; w: number; h: number }
type Text = Extract<Item, { kind: 'text' }>
const COLORS = [['White', '#ffffff'], ['Black', '#000000'], ['Orange', '#ffaf13'], ['Red', '#f12c18'], ['Pink', '#fa42c4'], ['Violet', '#b300ff'], ['Blue', '#2f93f6'], ['Cyan', '#00c6d1'], ['Green', '#00c67a'], ['Yellow', '#ffe600']] as const

let ruler: Pen | null = null
/** Measures letters without a picture. */
const pen = () => ruler ??= document.createElement('canvas').getContext('2d')!
const shapes = new Map<string, Path2D>()
const shape = (d: string) => shapes.get(d) ?? shapes.set(d, new Path2D(d)).get(d)!
const font = () => document.fonts.load('600 100px "Albert Sans"').catch(() => {})
const draw = (c: HTMLCanvasElement, items: Item[]) => { const g = c.getContext('2d'); if (g) paint(g, items, c.width, c.height, STICKERS, shape) }

/** All texts and stickers as one PNG, exactly as large as the film. */
export async function overlays(m: Mix) {
  await font()
  const canvas = Object.assign(document.createElement('canvas'), { width: m.film!.width, height: m.film!.height })
  draw(canvas, m.items)
  return [whole(canvas.toDataURL('image/png').split(',')[1])]
}

/** A new item in the middle of the film, over all others. */
export const added = (items: Item[], what: { text: string; color: string } | { name: string }): Item[] => {
  const id = Math.max(0, ...items.map(i => i.id)) + 1, spot = { id, x: .5, y: .5, turn: 0 }
  return [...items, 'name' in what ? { ...spot, kind: 'sticker', size: STICKER, ...what } : { ...spot, kind: 'text', size: TEXT, ...what }]
}

/** One finger moves an item, two fingers make it larger and turn it. On the bin it goes away. A tap opens a text. */
export function Layer({ items, box, bin, off, hidden, change, write, moving, remove }: { items: Item[]; box: Box; /** Middle of the bin on the page. */ bin: { x: number; y: number }; off: boolean; /** This text is open. */ hidden: number | null
  change: (items: Item[]) => void; write: (item: Text) => void; moving: (on: boolean) => void; remove: (item: Item) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), [held, setHeld] = useState<{ item: Item; over: boolean } | null>(null), [, look] = useState(0)
  const now = useRef({ items, box, bin, change, moving })
  now.current = { items, box, bin, change, moving }
  const shown = items.filter(i => i.id !== hidden && i.id !== held?.item.id), all = held ? [...shown, held.over ? { ...held.item, size: held.item.size * .5 } : held.item] : shown
  useEffect(() => { font().then(() => look(1)) }, [])
  useLayoutEffect(() => {
    const c = canvas.current!, k = devicePixelRatio || 1, w = Math.round(box.w * k), h = Math.round(box.h * k)
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h })
    draw(c, all)
  })
  const fingers = useRef(new Map<number, { x: number; y: number }>()), stop = useRef(() => {})
  useEffect(() => () => stop.current(), [])

  const down = (e: PointerEvent<HTMLElement>) => {
    if (off || e.button || fingers.current.size) return
    const spots = fingers.current, at = { x: e.clientX, y: e.clientY }
    const id = +((e.target as HTMLElement).closest<HTMLElement>('[data-item]')?.dataset.item ?? 0)
    spots.set(e.pointerId, at)
    let item = now.current.items.find(i => i.id === id) ?? null, live = false, over = false, was = item, from = [at], ids = ''
    const start = () => { from = [...spots.values()]; was = item; ids = [...spots.keys()].join() }
    const second = (m: globalThis.PointerEvent) => {
      if (spots.has(m.pointerId) || spots.size > 1) return // the event of the first finger also comes to the window
      spots.set(m.pointerId, { x: m.clientX, y: m.clientY })
      // Two fingers beside a small item: they take the nearest one between them.
      if (!item && spots.size === 2) {
        const b = canvas.current!.getBoundingClientRect(), [p, q] = [...spots.values()], x = (p.x + q.x) / 2 - b.x, y = (p.y + q.y) / 2 - b.y, far = (i: Item) => Math.hypot(i.x * b.width - x, i.y * b.height - y)
        const near = [...now.current.items].sort((a, c) => far(a) - far(c))[0]
        if (near && far(near) < Math.max(90, near.size * b.width / 2)) item = near
      }
    }
    const move = (m: globalThis.PointerEvent) => {
      if (!spots.has(m.pointerId)) return
      spots.set(m.pointerId, { x: m.clientX, y: m.clientY })
      if (!item) return
      if (ids !== [...spots.keys()].join()) { start(); if (spots.size > 1) live = true }
      const to = [...spots.values()], { box, bin } = now.current
      if (!live) { if (Math.hypot(to[0].x - from[0].x, to[0].y - from[0].y) < SLOP) return; live = true }
      muteClick()
      item = pull(was!, from, to, box.w, box.h)
      const page = canvas.current!.getBoundingClientRect(), x = to.reduce((s, p) => s + p.x, 0) / to.length - page.x + box.x, y = to.reduce((s, p) => s + p.y, 0) / to.length - page.y + box.y
      const on = Math.hypot(x - bin.x, y - bin.y) < 46
      if (on && !over) haptic('hold')
      over = on
      now.current.moving(true)
      setHeld({ item, over })
    }
    const end = (keep: boolean) => {
      stop.current()
      if (live && item) {
        const rest = now.current.items.filter(i => i.id !== item!.id)
        if (keep) now.current.change(over ? rest : [...rest, item])
      }
      now.current.moving(false)
      setHeld(null)
    }
    const up = (m: globalThis.PointerEvent) => {
      if (live && m.type === 'pointerup') move(m) // a slow phone gives the last piece of the way only with the end of the touch
      if (!spots.delete(m.pointerId)) return
      if (!spots.size) end(m.type === 'pointerup'); else if (item) start()
    }
    const listen = { pointerdown: second, pointermove: move, pointerup: up, pointercancel: up } as Record<string, (e: never) => void>
    stop.current = () => { for (const n in listen) removeEventListener(n, listen[n] as EventListener); spots.clear(); stop.current = () => {} }
    start()
    for (const n in listen) addEventListener(n, listen[n] as EventListener)
  }
  const place: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h }
  return <>
    <canvas ref={canvas} className="vm-layer" style={place} />
    <div className="vm-layer" style={{ ...place, touchAction: 'none' }} onPointerDown={down}>
      {items.filter(i => i.id !== hidden).map(i => {
        const p = placeOf(i, box.w, box.h), b = boxOf(pen(), i)
        return <button key={i.id} data-item={i.id} aria-label={i.kind === 'text' ? own(i.text) : i.name} tabIndex={off ? -1 : 0}
          style={{ left: p.x, top: p.y, width: Math.max(44, b.w * p.unit), height: Math.max(44, b.h * p.unit), transform: `translate(-50%, -50%) rotate(${i.turn}deg)` }}
          // A screen reader has no way to the bin: its tap on a sticker asks.
          onClick={e => { if (off) return; if (i.kind === 'text') write(i); else if (!e.detail) remove(i) }} />
      })}
    </div>
    {held && <div className={held.over ? 'vm-bin on' : 'vm-bin'} style={{ left: bin.x - 28, top: bin.y - 28 }}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.500h16 M9 6.500V4h6v2.500 M6 6.500 7 20h10l1-13.500 M10 10.500v5.500 M14 10.500v5.500" /></svg></div>}
  </>
}

/** Writes a new text, or changes one. The check mark puts it on the film; without letters the text goes away. */
export function TextPage({ item, size, done, close }: { item: Text | null; /** Size of the letters (px). */ size: number; done: (text: string, color: string) => void; close: () => void }) {
  const [text, setText] = useState(item?.text ?? ''), [color, setColor] = useState<string>(item?.color ?? COLORS[0][1]), field = useRef<HTMLTextAreaElement>(null), row = useRef<HTMLDivElement>(null)
  useBack(close)
  useLayoutEffect(() => { const f = field.current!; f.focus(); f.setSelectionRange(text.length, text.length) }, [])
  useLayoutEffect(() => { const f = field.current!; f.style.height = '0'; f.style.height = `${f.scrollHeight}px` }, [text])
  useLayoutEffect(() => { const r = row.current!, b = r.querySelector<HTMLElement>('[aria-pressed=true]'); if (b) r.scrollLeft = b.offsetLeft + b.offsetWidth / 2 - r.clientWidth / 2 }, [color])
  // The keyboard stays open while a finger chooses a color.
  const stay = (e: PointerEvent) => { if ((e.target as Element).tagName !== 'TEXTAREA') e.preventDefault() }
  return <div className="vm-text" role="dialog" aria-label="Text" onPointerDown={stay} onMouseDown={e => { if ((e.target as Element).tagName !== 'TEXTAREA') e.preventDefault() }}>
    <div className="write"><textarea ref={field} aria-label="Text" value={text} maxLength={200} rows={1} spellCheck={false} style={{ color, fontSize: size, width: `${WIDE}em` }} onChange={e => setText(e.target.value)} /></div>
    <div className="colors" ref={row}>{COLORS.map(([name, c]) => <button key={c} aria-label={name} aria-pressed={c === color} onClick={() => setColor(c)}><i style={{ background: c }} /></button>)}</div>
    <button className="vm-round on yes" aria-label="Done" onClick={() => done(text.trim(), color)}><span><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.500 10 17.500 19.500 7.500" /></svg></span></button>
  </div>
}

const Art = ({ s }: { s: Sticker }) => <svg viewBox="-6 -6 132 132" strokeLinejoin="round" strokeLinecap="round"><g transform={`rotate(${s.turn ?? 0} 60 60)`}>
  {s.rows.map(([d, fill, , w = 0], i) => <path key={i} d={d} fill={fill ? '#fff' : 'none'} stroke="#fff" strokeWidth={w + EDGE} />)}
  {s.rows.map(([d, fill, line, w], i) => <path key={i} d={d} fill={fill ?? 'none'} stroke={line} strokeWidth={w} />)}
</g></svg>
export function Stickers({ pick, close, strip }: { pick: (name: string) => void; close: () => void; strip: number }) {
  return <Sheet top={537 + strip} onClose={close}>
    <div className="vm-title">Stickers</div>
    <div className="vm-stickers">{STICKERS.map(s => <button key={s.name} aria-label={s.name} onClick={() => pick(s.name)}><Art s={s} /></button>)}</div>
  </Sheet>
}
