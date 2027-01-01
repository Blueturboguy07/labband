// Shared parts. Screens use these; they hold no project state. Behavior and times come from map/BEHAVIOR.md.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor } from '@capacitor/core'
import { Icon, type IconName } from './icons'
import { IN, OUT, SLOP, drag, haptic, hold, lastTap, letGo, muteClick, otherTap, repeat, still, useBack, useMotion, useTwice } from '../feel'
import { gesture } from '../store'
import { openReport } from '../report'
import './ui.css'
import { t } from '../lang'
import { useTurned, useWide, view } from '../wide'
export { Icon, Solid, type IconName } from './icons'

window.addEventListener('pointerdown', e => { if (e.isPrimary) gesture.clear() }, true)

export function TopBar({ tabs, tab, onTab, onExit, onSave }: { tabs: { id: string; label: string; icon: IconName }[]; tab: string; onTab: (id: string) => void; onExit: () => void; onSave: () => void }) {
  return <header className="topbar">
    <button aria-label="Exit" style={{ left: 0 }} onClick={onExit}><Icon name="exit" /></button>
    <Tabs tabs={tabs} value={tab} onChange={onTab} />
    <BugButton />
    <button aria-label="Save" style={{ right: 0 }} onClick={onSave}><Icon name="save" /></button>
  </header>
}
/** The round button that opens the bug report. It is at the top right of every main page. */
export function BugButton({ className = '', style, run = openReport }: { className?: string; style?: CSSProperties; run?: () => void }) {
  return <button className={`bug ${className}`} aria-label="Report a Bug" style={style} onClick={run}><Icon name="bug" size={20} /></button>
}
export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string; icon: IconName }[]; value: string; onChange: (id: string) => void }) {
  return <div className="tabs" role="tablist">
    <i style={{ transform: `translateX(${Math.max(0, tabs.findIndex(t => t.id === value)) * 56}px)` }} />
    {tabs.map(t => <button key={t.id} role="tab" aria-label={t.label} aria-selected={t.id === value} onClick={() => onChange(t.id)}><Icon name={t.icon} /></button>)}
  </div>
}

const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
/** Sheets and dialogs lie over the whole app, also when a panel opens them. */
function Over({ children }: { children: ReactNode }) {
  const app = document.querySelector('.app'), box = <div className="over" data-layer="26" onPointerDown={stop} onClick={stop}>{children}</div>
  return app ? createPortal(box, app) : box
}

const DOWN: Keyframe[] = [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }]
/** Bottom sheet. It stands on the keyboard when one is open. `top` is the sheet's distance from the screen top at 874 px height; the sheet keeps its height on other phones.
 *  It follows a finger that pulls it down. A tap outside closes it.
 *  `whole`: for a sheet with buttons that count from its lower end. On a phone on its side, its parts keep their full height and scroll. */
export function Sheet({ top, onClose, children, whole }: { top: number; onClose: () => void; children: ReactNode; whole?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), wide = useWide()
  // On a phone on its side, or on a low screen (360 x 640, iPhone SE), a sheet that is higher than the screen scrolls. Then only the handle pulls it.
  const long = () => { const n = ref.current!; return (wide || n.offsetHeight + 1 < 874 - top) && n.scrollHeight > n.clientHeight + 1 }
  useLayoutEffect(() => { ref.current!.classList.toggle('long', long()) })
  useMotion(ref, () => [[...DOWN].reverse(), 300, OUT], () => [DOWN, 200, IN])
  useBack(onClose)
  const pull = (e: PointerEvent<HTMLElement>) => {
    const node = ref.current!, target = e.target as HTMLElement
    if (target.closest('input, textarea, select, [role=slider]')) return
    if (long() && !target.closest('.grip')) return
    for (let n: HTMLElement | null = target; n && n !== node; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return
    let y = 0
    drag(e, {
      axis: 'y', move: (_, dy) => { y = Math.max(0, dy); node.style.transform = `translateY(${y}px)` },
      end: ({ vy, ok }) => {
        if (ok && (vy > .5 || y > node.offsetHeight * .4)) return onClose()
        node.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 200, easing: OUT })
        node.style.transform = ''
      },
    })
  }
  return <Over>
    <div className="scrim" />
    <button className="abs out" aria-label="Close sheet" onClick={onClose} />
    <div ref={ref} className="sheet" role="dialog" style={{ height: `calc(${874 - top}px + var(--sb))` }} onPointerDown={pull}>
      <button className="grip" aria-label="Close sheet" onClick={onClose} />
      {whole && wide ? <div style={{ position: 'relative', height: `calc(${874 - top}px + var(--sb))` }}>{children}</div> : children}
    </div>
  </Over>
}

const isIPhone = Capacitor.getPlatform() === 'ios'
export function Toggle({ label, checked, disabled, small, onChange }: { label: string; checked: boolean; disabled?: boolean; small?: boolean; onChange: (v: boolean) => void }) {
  // System switches of the iPhone give a light tick. The Android reference does not vibrate here.
  return <button className={small ? 'toggle small' : 'toggle'} role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => { if (isIPhone) haptic('switch'); onChange(!checked) }}><i /></button>
}

/** A button that repeats while it is held: wait 400 ms, then each 100 ms. One hold is one undo step. */
export function Repeat({ run, children, ...rest }: { run: () => void; children: ReactNode } & Omit<React.ComponentProps<'button'>, 'onClick'>) {
  const now = useRef(run)
  now.current = run
  return <button {...rest} onPointerDown={e => { if (e.button) return; gesture.start(); repeat(() => now.current()); const end = () => { gesture.end(); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }; window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end) }}
    onClick={e => { if (!e.detail) run() }}>{children}</button>
}

export function Stepper({ value, min, max, label, onChange }: { value: number; min: number; max: number; label: string; onChange: (v: number) => void }) {
  return <div className="stepper" data-name={label}>
    <button aria-label="-" disabled={value <= min} style={{ opacity: value <= min ? .3 : 1 }} onClick={() => onChange(value - 1)}><Icon name="minus" size={32} /></button>
    <output>{value}</output>
    <button aria-label="+" disabled={value >= max} style={{ opacity: value >= max ? .3 : 1 }} onClick={() => onChange(value + 1)}><Icon name="plus" size={32} /></button>
  </div>
}

/** value is 0..1. A tap on the line does nothing (`tap`: the thumb goes there). A drag starts after 8 px; then the thumb is under the finger and grows. One drag is one undo step.
 *  `step`: the arrow keys and the gestures of a screen reader move it by this part.
 *  `free`: nothing around it scrolls, so it also follows a finger that first goes up or down.
 *  `start`: a double tap anywhere on the line goes back to this value. The master volume of the reference does it only on the thumb; people asked for the whole line. */
export function Slider({ label, value, onChange, style, tip, showTip, tap, start, step, free, className = '' }: { label: string; tap?: boolean; start?: number; step?: number; free?: boolean; value: number; onChange: (v: number) => void; style?: CSSProperties; tip?: string; showTip?: boolean; className?: string }) {
  const [held, setHeld] = useState(false), twice = useTwice()
  // The phone turned, or another page opened under the finger: the line is gone and has no width. Its value stays.
  const to = (node: HTMLElement, x: number) => { const box = node.getBoundingClientRect(); if (box.width) onChange(Math.min(1, Math.max(0, (x - box.left) / box.width))) }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const node = e.currentTarget
    twice.down(e)
    otherTap(e, m => tapped(node, m))
    drag(e, {
      axis: free ? undefined : 'x', start: () => { gesture.start(); setHeld(true) },
      move: (_, __, m) => to(node, m.clientX),
      end: () => { gesture.end(); setHeld(false) },
    })
  }
  const tapped = (node: HTMLElement, e: { timeStamp: number; clientX: number }) => {
    if (twice.tap(e) && start !== undefined) {
      if (tap) gesture.join() // the first tap made a step already
      onChange(start)
      gesture.end()
    } else if (tap) to(node, e.clientX)
  }
  return <div className={`slider ${held ? 'held' : ''} ${className}`} role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuetext={tip} style={style} tabIndex={step && 0} onKeyDown={step ? e => { const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (by) { e.preventDefault(); onChange(Math.min(1, Math.max(0, +(value + by * step).toFixed(3)))) } } : undefined} onPointerDown={down} onClick={e => {
    if (tap) e.stopPropagation()
    tapped(e.currentTarget, e)
  }}>
    {tip && (held || showTip) && <span className="tip" style={{ left: `${value * 100}%` }}>{tip}</span>}
    <i style={{ width: `${value * 100}%` }} /><b style={{ left: `${value * 100}%` }} />
  </div>
}

/** value is 0..1. Drag up or down: 100 px is the full way. A double tap goes back to `start`. `ticks` draws a ring of marks around the dial. */
/** `way`: a slower dial. That many px are the full way, the first 10 px do nothing, and then the value goes on from its place without a jump. */
/** `arc`: a line of this color goes from the middle to the value. `dots`: seven dots above the dial, and the hand has this color. `onHold`: a still finger for 400 ms, then it turns the dial no more. */
export function Knob({ label, value, start = .5, size = 24, ticks = 0, arc, dots, tip, showTip, way, onChange, onHold }: { label: string; value: number; start?: number; size?: number; ticks?: number; arc?: string; dots?: string; tip?: string; showTip?: boolean; way?: number; onChange: (v: number) => void; onHold?: () => void }) {
  const [held, setHeld] = useState(false), twice = useTwice()
  const down = (e: PointerEvent<SVGSVGElement>) => {
    e.stopPropagation()
    const from = value, y = e.clientY, id = e.pointerId
    let lost = 0
    twice.down(e)
    otherTap(e, m => { if (twice.tap(m)) onChange(start) })
    if (onHold) hold(e, () => { letGo(id); onHold() })
    drag(e, {
      axis: 'y', slop: way && 10, start: m => { if (way) lost = m.clientY - y; gesture.start(); setHeld(true) },
      move: (_, dy) => onChange(Math.min(1, Math.max(0, from - (dy - lost) / (way ?? 100)))),
      end: () => { gesture.end(); setHeld(false) },
    })
  }
  const r = ticks ? 36 : arc || dots ? 34 : 50
  const at = (v: number, d: number) => { const a = (v * 270 - 135) * Math.PI / 180; return [50 + Math.sin(a) * d, 50 - Math.cos(a) * d] }
  const [x, y] = at(value, dots ? 21 : r - 6)
  return <span className="knobbox">
    {tip && (held || showTip) && <span className="tip light">{tip}</span>}
    <svg className="knob" role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)} width={size} height={size} viewBox="0 0 100 100" onPointerDown={down} onClick={e => { if (twice.tap(e)) onChange(start) }}>
      {Array.from({ length: ticks }, (_, i) => { const v = i / (ticks - 1); const [a, b] = at(v, 43); const [c, d] = at(v, 50); return <line key={i} x1={a} y1={b} x2={c} y2={d} strokeWidth="2" stroke={v <= value ? 'var(--text)' : 'var(--tick)'} /> })}
      {arc && Math.abs(value - .5) > .004 && <path d={`M50 4A46 46 0 0 ${value > .5 ? 1 : 0} ${at(value, 46).join(' ')}`} fill="none" stroke={arc} strokeWidth="5" strokeLinecap="round" />}
      {dots && Array.from({ length: 7 }, (_, i) => { const a = (i - 3) * Math.PI / 6; return <circle key={i} cx={50 + Math.sin(a) * 47} cy={50 - Math.cos(a) * 47} r="3" fill="var(--text)" /> })}
      <circle cx="50" cy="50" r={r} fill="var(--text)" /><line x1="50" y1="50" x2={x} y2={y} stroke={dots ?? 'var(--ink)'} strokeWidth={dots ? 7 : 9} strokeLinecap="round" />
    </svg>
  </span>
}

export function Chip({ on, label, style, onClick, children }: { on?: boolean; label?: string; style?: CSSProperties; onClick?: () => void; children: ReactNode }) {
  return <button className={on ? 'chip on' : 'chip'} aria-label={label} aria-pressed={on} style={style} onClick={onClick}>{children}</button>
}
export const Pill = Chip

/** `loose`: no cover. A drag, a second finger or a tap next to the box closes it, and the same finger does its work on the page. */
function useLoose(box: RefObject<HTMLElement | null>, close: () => void, on = false) {
  const now = useRef(close)
  now.current = close
  useEffect(() => {
    if (!on) return
    let at: number[] | null = null
    const inside = (e: Event) => !!box.current?.contains(e.target as Node), shut = () => { at = null; now.current() }
    const down = (e: globalThis.PointerEvent) => { at = inside(e) ? null : [e.clientX, e.clientY]; if (!e.isPrimary) shut() }
    const move = (e: globalThis.PointerEvent) => { if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) >= SLOP) { muteClick(); shut() } }
    const up = () => { at = null }
    const list = () => { if (at) shut() } // the list scrolls
    const tap = (e: Event) => { if (!inside(e)) shut() }
    const all = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: list, click: tap, wheel: tap } as Record<string, (e: never) => void>
    for (const n in all) window.addEventListener(n, all[n] as EventListener, true)
    return () => { for (const n in all) window.removeEventListener(n, all[n] as EventListener, true) }
  }, [on])
}
/** A small box that grows from one corner: scale .8 to 1 in 120 ms. It fades out in 75 ms. */
export function Pop({ onClose, origin = 'top right', className = 'menu', style, children, fit, loose }: { onClose: () => void; origin?: string; className?: string; style: CSSProperties; children: ReactNode; fit?: boolean; loose?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { // stay on the screen
    const node = ref.current!, box = node.offsetParent as HTMLElement | null
    if (!fit || !box) return
    node.style.top = `${Math.max(0, Math.min(node.offsetTop, box.clientHeight - node.offsetHeight - 8))}px`
    if (node.offsetLeft + node.offsetWidth > box.clientWidth - 8) node.style.left = `${Math.max(0, box.clientWidth - node.offsetWidth - 8)}px`
  }, [])
  useMotion(ref, () => [[{ transform: 'scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], 120, OUT], () => [[{ opacity: 1 }, { opacity: 0 }], 75, 'linear'])
  useBack(onClose)
  useLoose(ref, onClose, loose)
  return <>
    {!loose && <div className="cover" onClick={onClose} />}
    <div ref={ref} className={className} role="menu" style={{ transformOrigin: origin, ...style }}>{children}</div>
  </>
}
export function Menu({ left, top, origin, items, onClose }: { left: number; top: number | string; origin?: string; items: { label: string; note?: string; danger?: boolean; run: () => void }[]; onClose: () => void }) {
  useTurned(onClose) // its place was next to a button that is somewhere else now
  return <Pop onClose={onClose} origin={origin} style={{ left, top }} fit>
    {items.map(i => <button key={i.label} role="menuitem" className={i.danger ? 'danger' : ''} onClick={() => { onClose(); i.run() }}><span className="t">{i.label}</span>{i.note && <small className="note">{i.note}</small>}</button>)}
  </Pop>
}

/** `good`: the green bar at the top of the screen after work that was done. */
export type Message = string | { text: string; label: string; run: () => void } | { text: string; good: true }
/** It comes up from the bottom bar in 300 ms, stays 3 s and goes down again. It can hold one button. A good one comes from the top. */
export function Toast({ text: message, bottom, ms, dark, onClose }: { text: Message; dark?: boolean; bottom: number | string; ms?: number; onClose: () => void }) {
  const text = t(typeof message === 'string' ? message : message.text), good = typeof message === 'object' && 'good' in message, away = `translateY(${good ? -100 : 100}%)`
  const ref = useRef<HTMLDivElement>(null)
  useMotion(ref, () => [[{ transform: away, opacity: 0 }, { transform: 'none', opacity: 1 }], 300, OUT], () => [[{ transform: 'none', opacity: 1 }, { transform: away, opacity: 0 }], 250, IN])
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => { if (!ms) return; const t = setTimeout(() => close.current(), ms); return () => clearTimeout(t) }, [ms])
  if (good) return <div ref={ref} className="toast good" role="status" onClick={onClose}><span className="t">{text}</span><button aria-label="Close"><Icon name="close" size={24} /></button></div>
  return <div ref={ref} className={['toast', dark && 'dark', typeof message === 'object' && text.length > 40 && 'two'].filter(Boolean).join(' ')} role="status" style={{ bottom }} onClick={onClose}><span className="t">{text}</span>{typeof message === 'object' && <button onClick={message.run}>{message.label}</button>}</div>
}

const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }]
/** The dark layer and the box fade together in 200 ms. */
export function Fade({ onClose, children }: { onClose?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useMotion(ref, () => [FADE, 200, 'ease-out'], () => [[...FADE].reverse(), 150, 'linear'])
  useBack(onClose ?? (() => {}))
  return <Over><div ref={ref} className="fade" data-layer="26"><div className="scrim" onClick={onClose} />{children}</div></Over>
}
/** A question in the middle of the screen, with text buttons at the bottom right. */
export function Ask({ title, text, buttons, light, onClose }: { title?: string; text?: string; light?: boolean; buttons: [label: string, run: () => void, danger?: boolean][]; onClose: () => void }) {
  return <Fade onClose={onClose}><div className={light ? 'ask light' : 'ask'} role="dialog" aria-label={title ?? text}>
    {title && <h2>{title}</h2>}{text && <p>{text}</p>}
    <div>{buttons.map(([label, run, danger]) => <button key={label} className={danger ? 'danger' : ''} onClick={danger ? () => { lastTap(); run() } : run}><span className="t">{label}</span></button>)}</div>
  </div></Fade>
}
let rest = 0
/** The keyboard makes the page small and big again. The song under a full page is not drawn in that time: a phone that draws both shows the new size a second too late. */
function useTyping() {
  useEffect(() => {
    const app = document.querySelector('.app')
    clearTimeout(rest)
    rest = window.setTimeout(() => app?.classList.add('typing'), 150)
    return () => { clearTimeout(rest); rest = window.setTimeout(() => app?.classList.remove('typing'), 700) }
  }, [])
}
/** It stands in the middle of the free part of the screen. When the keyboard comes or goes, the box moves with it. */
export function Dialog({ title, light, onClose, children, style }: { title: string; light?: boolean; onClose: () => void; children: ReactNode; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null), last = useRef(0)
  useTyping()
  useLayoutEffect(() => {
    const node = ref.current!
    const follow = () => {
      const by = last.current - node.offsetTop
      last.current = node.offsetTop
      if (by && !still() && !view.get().low) node.animate([{ transform: `translateY(calc(-50% + ${by}px))` }, { transform: 'translateY(-50%)' }], { duration: 220, easing: OUT })
    }
    last.current = node.offsetTop
    window.addEventListener('resize', follow)
    return () => window.removeEventListener('resize', follow)
  }, [])
  return <Fade onClose={onClose}><div ref={ref} className={light ? 'dialog light' : 'dialog'} role="dialog" aria-label={title} style={style}><h2><span className="t">{title}</span></h2>{children}</div></Fade>
}
/** The two buttons at the bottom right of a dialog. */
export function DialogButtons({ yes, onYes, onNo, danger, off, no = 'Cancel' }: { yes: string; no?: string; danger?: boolean; off?: boolean; onYes: () => void; onNo: () => void }) {
  return <div className="dbuttons">
    <button onClick={onNo}><span className="chip">{no}</span></button>
    <button disabled={off} onClick={onYes}><span className="chip on" style={danger ? { background: 'var(--danger)', color: '#fff' } : undefined}>{yes}</span></button>
  </div>
}
/** One line of text with a clear button. The unit stands directly after the text. An empty line has no unit and no button. */
export function Field({ label, value, unit, onChange, onEnter }: { label: string; value: string; unit?: string; onChange: (v: string) => void; onEnter: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  // First the dialog shows, then the keyboard comes. A phone that is busy would show the keyboard first.
  useEffect(() => {
    if (still()) return
    let timer = 0
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(() => input.current?.focus(), 200) })
    return () => { cancelAnimationFrame(frame); clearTimeout(timer) }
  }, [])
  return <div className="field">
    <input ref={input} aria-label={label} value={value} autoFocus={still()} enterKeyHint="done" autoComplete="off" autoCapitalize={unit ? 'off' : undefined} onFocus={e => e.currentTarget.setSelectionRange(value.length, value.length)} onChange={e => onChange(e.target.value)} onKeyDown={e => e.key === 'Enter' && onEnter()} />
    {value && <>
      {unit && <span><i>{value}</i> {unit}</span>}
      {/* The line keeps the focus, so that the keyboard stays. */}
      <button aria-label="Clear" onMouseDown={e => e.preventDefault()} onClick={() => { onChange(''); input.current?.focus() }}><Icon name="close" size={18} /></button>
    </>}
  </div>
}
/** Opens on a tap on a value box. `value` is the text of that box. The keyboard has letters, but only a number can be saved. */
export function NumberDialog({ title, value, unit, min, max, onSave, onClose }: { title: string; value: number | string; unit?: string; min: number; max: number; onSave: (v: number) => void; onClose: () => void }) {
  const [text, setText] = useState(String(value))
  const save = () => { const n = Number(text.trim().replace(',', '.')); if (!Number.isFinite(n)) return; onSave(Math.min(max, Math.max(min, n))); onClose() }
  return <Dialog title={title} onClose={onClose}><Field label={title} value={text} unit={unit} onChange={setText} onEnter={save} /><DialogButtons yes="Save" off={!text.trim()} onYes={save} onNo={onClose} /></Dialog>
}

export function ListRow({ title, sub, value, note, chevron, right, height, disabled, onClick }: { title: string; sub?: ReactNode; value?: string; note?: string; chevron?: boolean; right?: ReactNode; height: number; disabled?: boolean; onClick?: () => void }) {
  const body = <>
    <div style={{ flex: 1, minWidth: 0, maxWidth: right ? 274 : undefined }}>
      <span className="t title">{title}</span>
      {sub && <span className="sub" style={{ display: 'block' }}>{sub}{note && <>{'\n'}<span style={{ display: 'block', color: 'var(--warn)' }}>{note}</span></>}</span>}
    </div>
    {value && <span className="t value">{value}</span>}
    {chevron && <Icon name="chevron" size={16} />}
    {right}
  </>
  const cls = disabled ? 'row disabled' : 'row', style = { minHeight: height, paddingTop: 6, paddingBottom: 6 }
  return onClick && !right ? <button className={cls} style={style} onClick={onClick}>{body}</button> : <div className={cls} style={style}>{body}</div>
}

/** Text of the newest toast stays readable: a new one goes above an old one. */
export function useToasts(take: (push: (text: Message) => void) => () => void) {
  const [list, setList] = useState<{ id: number; text: Message }[]>([])
  const id = useRef(0)
  useEffect(() => take(text => setList(l => [...l.filter(t => typeof t.text !== 'string' || t.text !== text).slice(-1), { id: ++id.current, text }])), [])
  const drop = useCallback((n: number) => setList(l => l.filter(t => t.id !== n)), [])
  return [list, drop] as const
}
export const TOAST_MS = 3000
export const quiet = still

export const Badge = ({ kind, word }: { kind: 'AI' | 'NEW' | 'BETA' | 'MIDI'; word?: string }) => <span className={word ? 'badge word' : kind === 'MIDI' ? 'badge midi' : 'badge'}>{word ?? kind}</span>
/** For a feature mark only. The app sells nothing, so no screen uses a paid crown. */
export const Crown = () => <span style={{ color: 'var(--warn)', display: 'inline-flex' }}><Icon name="crown" size={14} /></span>
