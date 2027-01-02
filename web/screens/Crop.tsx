// The cover of a project: how it shows, and the page "Edit" that cuts a square out of a photo (measured in the reference app).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui'
import { art, drawArt } from '../ui/art'
import { drag, useBack } from '../feel'
import { loadPicture, usePicture, type Saved } from '../keep'
import { shareFile } from '../midi'
import { ui } from '../store'
import './crop.css'
import { usePage } from '../wide'

const SIZE = 800
/** The picture of the person is smaller: at most 100 KB, as base64. */
const ROUND = 512, MOST = 133_000
/** The picture as a CSS background: the user's own, else the drawn one. */
export const useCover = (p: Pick<Saved, 'id' | 'name' | 'cover'>, now?: string) => { const own = usePicture(p), shown = now ?? own; return shown ? `url(${shown}) center / cover` : art(p.name) }
export function Cover({ p, style }: { p: Saved; style?: CSSProperties }) { return <i style={{ ...style, background: useCover(p) }} /> }

/** "Save As", "Image": gives the cover to the phone as a file. */
export async function shareCover(p: Saved) {
  const picture = await loadPicture(p) ?? drawArt(p.name, SIZE).toDataURL('image/jpeg', .9)
  await shareFile(`${p.name.replace(/[/\\:*?"<>|]/g, '-').replace(/^\.+/, '').trim() || 'Cover'}.jpg`, Uint8Array.from(atob(picture.split(',')[1]), c => c.charCodeAt(0)), 'image/jpeg')
}

/** A button that asks for a photo and then opens the page "Edit". `round`: the picture of the person, which shows in a circle. */
export function PickCover({ onPick, round, className, style, children }: { onPick: (picture: string) => void; round?: boolean; className?: string; style?: CSSProperties; children?: ReactNode }) {
  const file = useRef<HTMLInputElement>(null), [photo, setPhoto] = useState<File | null>(null)
  return <>
    <button aria-label={round ? 'Edit Picture' : 'Edit Cover'} className={className} style={style} onClick={() => file.current?.click()}>{children}</button>
    <input ref={file} type="file" accept="image/*" hidden onChange={e => { setPhoto(e.target.files?.[0] ?? null); e.target.value = '' }} />
    {photo && createPortal(<Crop photo={photo} round={round} onClose={() => setPhoto(null)} onDone={p => { setPhoto(null); onPick(p) }} />, document.querySelector('.app')!)}
  </>
}

type View = { x: number; y: number; k: number; a: number }
const rad = (a: number) => a * Math.PI / 180

/** A ruler that a finger pushes to the side. */
function Wheel({ label, onTurn }: { label: string; onTurn: (dx: number) => void }) {
  const [at, setAt] = useState(0)
  const down = (e: PointerEvent) => { let last = 0; drag(e, { axis: 'x', slop: 2, move: dx => { onTurn(dx - last); setAt(v => v + dx - last); last = dx } }) }
  return <div className="cr-wheel" role="slider" aria-label={label} aria-valuenow={0} onPointerDown={down}><i style={{ backgroundPositionX: `calc(50% + ${at}px)` }} /><b /></div>
}

export function Crop({ photo, round, onDone, onClose }: { photo: File; round?: boolean; onDone: (picture: string) => void; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null), img = useRef<HTMLImageElement>(null), fingers = useRef(new Map<number, [number, number]>())
  const [url] = useState(() => URL.createObjectURL(photo)), [tab, setTab] = useState<'Rotate' | 'Scale'>('Scale'), [side, setSide] = useState(0), [v, setV] = useState<View | null>(null)
  useBack(onClose)
  usePage('crop')
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  /** The photo always covers the square. */
  const fit = (n: View): View => {
    const { naturalWidth: w, naturalHeight: h } = img.current!, c = Math.cos(rad(n.a)), s = Math.sin(rad(n.a)), need = side * (Math.abs(c) + Math.abs(s)), least = Math.max(need / w, need / h), k = Math.min(least * 10, Math.max(least, n.k))
    const lim = (v: number, m: number) => Math.min(m, Math.max(-m, v)), u = lim(n.x * c + n.y * s, (w * k - need) / 2), t = lim(-n.x * s + n.y * c, (h * k - need) / 2)
    return { x: u * c - t * s, y: u * s + t * c, k, a: n.a }
  }
  const change = (f: (v: View) => Partial<View>) => setV(v => v && fit({ ...v, ...f(v) }))
  const reset = () => setV(fit({ x: 0, y: 0, k: 0, a: 0 }))
  // Before the photo loads: a quick one came first on the iPhone, and its cut was black.
  useLayoutEffect(() => { const b = stage.current!; setSide(Math.min(b.clientWidth * 328 / 402, b.clientHeight - 24)) }, [])
  const down = (e: PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, [e.clientX, e.clientY]) }
  const move = (e: PointerEvent) => {
    const all = fingers.current, was = all.get(e.pointerId)
    if (!was) return
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1], now: [number, number] = [e.clientX, e.clientY], dx = now[0] - was[0], dy = now[1] - was[1]
    all.set(e.pointerId, now)
    if (!other) return change(v => ({ x: v.x + dx, y: v.y + dy }))
    // Two fingers: the point between them stays under them.
    const box = stage.current!.getBoundingClientRect(), z = Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1]))
    const mx = (was[0] + other[0]) / 2 - box.left - box.width / 2, my = (was[1] + other[1]) / 2 - box.top - box.height / 2
    change(v => ({ k: v.k * z, x: mx + (v.x - mx) * z + dx / 2, y: my + (v.y - my) * z + dy / 2 }))
  }
  const up = (e: PointerEvent) => fingers.current.delete(e.pointerId)
  const done = () => {
    if (!v) return
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, { naturalWidth: w, naturalHeight: h } = img.current!
    const size = canvas.width = canvas.height = round ? ROUND : SIZE
    g.translate(size / 2, size / 2); g.scale(size / side, size / side); g.translate(v.x, v.y); g.rotate(rad(v.a)); g.scale(v.k, v.k)
    g.drawImage(img.current!, -w / 2, -h / 2)
    let quality = .85, picture = canvas.toDataURL('image/jpeg', quality)
    while (round && picture.length > MOST && quality > .1) picture = canvas.toDataURL('image/jpeg', quality -= .1)
    onDone(picture)
  }
  const degrees = v ? (Math.round(v.a) % 360 + 360) % 360 : 0
  return <div className="page bar24 cr" role="dialog" aria-label="Edit">
    <header><button aria-label="Close" onClick={onClose}><Icon name="close" /></button><b>Edit</b><button aria-label="Crop" disabled={!v} onClick={done}><Icon name="check" /></button></header>
    <div ref={stage} className="cr-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img ref={img} src={url} alt="" style={v ? { transform: `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) rotate(${v.a}deg) scale(${v.k})` } : { opacity: 0 }}
        onLoad={reset} onError={() => { ui.set({ toast: 'This picture does not open' }); onClose() }} />
      <div className={round ? 'cr-frame round' : 'cr-frame'} style={{ width: side, height: side }}><i /><i /><i /><i /></div>
    </div>
    <footer>
      <output>{tab === 'Scale' ? `${Math.round((v?.k ?? 0) * devicePixelRatio * 100)}%` : `${degrees}°`}</output>
      <div className="cr-row" data-tab={tab}>
        {tab === 'Rotate' && <button aria-label="Reset Rotation" onClick={() => change(() => ({ a: 0 }))}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M9 9l6 6M15 9l-6 6" /></svg></button>}
        <Wheel key={tab} label={tab} onTurn={dx => change(v => tab === 'Scale' ? { k: v.k * Math.exp(dx / 150), x: v.x * Math.exp(dx / 150), y: v.y * Math.exp(dx / 150) } : { a: v.a + dx / 3 })} />
        {tab === 'Rotate' && <button aria-label="Rotate 90 Degrees" onClick={() => change(v => ({ a: v.a + 90, x: -v.y, y: v.x }))}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d="M8 9h12v12H8z M4 14V7a3 3 0 0 1 3-3h7 M11 1l3 3-3 3" /></svg></button>}
      </div>
      <div className="cr-tabs" role="tablist">{(['Rotate', 'Scale'] as const).map(t => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}</div>
    </footer>
  </div>
}
