// How the app feels: vibration, holds, drags, motion, the back button. All times were measured in the reference app (map/BEHAVIOR.md).
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointer, type RefObject } from 'react'
import { speedOf, type Spot } from './rules'
import { isPhone, plugin, type Haptic } from './studio'
import { t } from './lang'

declare global { interface Window { __haptics?: [number, string][]; studioBack?: () => boolean; studioWipe?: () => void } }

/** hold = strong click when a hold opens a menu. switch = the light tick of a system switch (iPhone only). */
export type { Haptic }
export function haptic(kind: Haptic) {
  ;(window.__haptics ??= []).push([performance.now(), kind])
  if (isPhone) plugin.haptic({ kind }).catch(() => {})
}

/** Reference pictures (#/ref/NAME) stand still. */
export const still = () => location.hash.startsWith('#/ref/')

/** Runs right after the next picture, so that heavy work does not hold it. Gives a function that stops it. */
export function afterPicture(run: () => void) {
  let timer = 0
  const frame = requestAnimationFrame(() => { timer = window.setTimeout(run) })
  return () => { cancelAnimationFrame(frame); clearTimeout(timer) }
}

export const SLOP = 8
export const HOLD = 400
const DOUBLE = 300
const FAR = 24

// A drag or a hold must not also count as a tap. A finger that goes up far from its first place makes no tap either: a busy phone can lose the moves between.
let muted = false, from = [0, 0], upAt = 0, deaf = 0
window.addEventListener('pointerdown', e => { muted = e.timeStamp < deaf; from = [e.clientX, e.clientY] }, true)
window.addEventListener('pointerup', e => { upAt = e.timeStamp; if (e.isPrimary && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > FAR) muted = true }, true)
window.addEventListener('click', e => {
  // A key (detail 0) or a screen reader clicks without a finger: that click always counts.
  if (muted && e.detail && e.timeStamp - upAt < 500) { e.stopPropagation(); e.preventDefault() }
  muted = false
}, true)
export const muteClick = () => { muted = true }
/** The question is gone, and the second of two quick taps on Delete must not reach the row that stood under it. */
export const lastTap = () => { deaf = performance.now() + DOUBLE }

type Down = Pick<ReactPointer, 'clientX' | 'clientY' | 'pointerId'> & { timeStamp?: number }
/** Follows one finger. A drag starts after 8 px. With an axis, it starts only along that axis. Gives a function that lets the finger go, without `end`. */
export function drag(e: Down, on: {
  axis?: 'x' | 'y'; slop?: number
  start?: (e: PointerEvent) => void
  move: (dx: number, dy: number, e: PointerEvent) => void
  /** Speed in px per ms. `ok` is false when the system took the finger away. */
  end?: (o: { dx: number; dy: number; vx: number; vy: number; ok: boolean }) => void
}) {
  const { clientX: x, clientY: y, pointerId } = e, slop = on.slop ?? SLOP
  // The time of the finger, not of this code: a busy phone runs this late and joins many steps into one event.
  let live = false, dead = false, path: Spot[] = [[e.timeStamp ?? performance.now(), x, y]]
  const move = (m: PointerEvent) => {
    if (m.pointerId !== pointerId || dead) return
    const dx = m.clientX - x, dy = m.clientY - y
    if (!live) {
      if (Math.hypot(dx, dy) < slop) return
      if (on.axis && (on.axis === 'x') !== Math.abs(dx) >= Math.abs(dy)) { dead = true; return }
      live = true
      muteClick()
      on.start?.(m)
    }
    const steps = m.getCoalescedEvents?.() ?? []
    for (const s of steps.length ? steps : [m]) path.push([s.timeStamp, s.clientX, s.clientY])
    path = path.slice(-40)
    on.move(dx, dy, m)
  }
  const up = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return
    off()
    if (!live && m.type === 'pointerup' && Math.hypot(m.clientX - x, m.clientY - y) > FAR) move(m) // all moves were lost
    if (!live) return
    const [vx, vy] = speedOf(path, [m.timeStamp, m.clientX, m.clientY])
    on.end?.({ dx: m.clientX - x, dy: m.clientY - y, vx, vy, ok: m.type === 'pointerup' })
  }
  const off = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  return off
}

/** A double tap: the finger comes back less than 300 ms after the first tap. `down` goes to each touch, `tap` to each click: it says if this click is the second one.
 *  The answer comes when the finger goes up, so a tap and then a quick drag is a drag. */
export function useTwice() {
  const last = useRef(-DOUBLE), second = useRef(false)
  return {
    down: (e: { timeStamp: number }) => { second.current = e.timeStamp - last.current < DOUBLE; last.current = -DOUBLE },
    tap: (e: { timeStamp: number }) => { const yes = second.current; second.current = false; if (!yes) last.current = e.timeStamp; return yes },
  }
}

/** Only the first finger on the screen makes a click. A tap of another finger (the first one holds a key) runs this. */
export function otherTap(e: Down & { isPrimary?: boolean }, run: (m: PointerEvent) => void) {
  if (e.isPrimary !== false) return
  const { clientX: x, clientY: y, pointerId } = e
  let still = true
  const near = (m: PointerEvent) => { if (m.pointerId === pointerId && Math.hypot(m.clientX - x, m.clientY - y) >= SLOP) still = false }
  const up = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return
    near(m)
    window.removeEventListener('pointermove', near); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
    if (still && m.type === 'pointerup') run(m)
  }
  window.addEventListener('pointermove', near); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
}

/** Runs after a still finger of 400 ms. A hold that opens a menu gives the strong click; `quiet` gives none. */
export function hold(e: Down, run: () => void, quiet = false) {
  const { clientX: x, clientY: y, pointerId } = e
  const stop = () => { clearTimeout(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop) }
  const move = (m: PointerEvent) => { if (m.pointerId !== pointerId || Math.hypot(m.clientX - x, m.clientY - y) >= SLOP) stop() }
  const timer = window.setTimeout(() => { stop(); muteClick(); if (!quiet) haptic('hold'); run() }, HOLD)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

/** All other gestures of this finger end here: a hold starts something new. */
export const letGo = (pointerId: number) => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId }))
// A list that takes a finger to scroll says so only to the element that the finger touched. A region that just went to another track is a new element, so nobody on the page heard the end of the finger, and each finger after it was the second one of a zoom.
const lost = (e: Event) => { if ((e.currentTarget as Element).isConnected === false) letGo((e as PointerEvent).pointerId) }
window.addEventListener('pointerdown', e => e.target?.addEventListener('pointercancel', lost), true)
const keep = (e: Event) => e.preventDefault()
/** The list under this finger does not scroll until the finger goes up. The touched element gets all moves of the finger, also after it has left the page. */
export function holdList(at: EventTarget) {
  at.addEventListener('touchmove', keep, { passive: false })
  for (const end of ['touchend', 'touchcancel']) at.addEventListener(end, () => at.removeEventListener('touchmove', keep), { once: true })
}

/** Runs once at the touch, again after 400 ms, then every 100 ms until the finger goes up. */
export function repeat(run: () => void) {
  run()
  let timer = window.setTimeout(function again() { run(); timer = window.setTimeout(again, 100) }, HOLD)
  const stop = () => { clearTimeout(timer); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop) }
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

let rolls = 0
/** Something still slides on after a fast drag. */
export const rolling = () => rolls > 0
/** Slides on after a fast drag, like a system list. `step` returns false at the end of the road. `done` runs once, at the end or at a stop. */
export function fling(v: number, step: (dx: number) => boolean | void, done: () => void) {
  let last = performance.now(), frame = 0, over = false
  rolls++
  const stop = () => { if (over) return; over = true; rolls--; cancelAnimationFrame(frame); done() }
  const tick = (now: number) => {
    const dt = Math.min(40, now - last), next = v * .998 ** dt
    last = now
    const more = step((v + next) / 2 * dt)
    v = next
    if (more === false || Math.abs(v) < .03) return stop()
    frame = requestAnimationFrame(tick)
  }
  if (Math.abs(v) > .08) frame = requestAnimationFrame(tick)
  else stop()
  return stop
}

export const OUT = 'cubic-bezier(.2, .8, .2, 1)', IN = 'cubic-bezier(.4, 0, 1, 1)'

/** Motion of an element that comes and goes. The way out plays on a copy, because React removes the element at once. */
export function useMotion(ref: RefObject<HTMLElement | null>, enter: () => [Keyframe[], number, string?] | null, leave: () => [Keyframe[], number, string?] | null, clip = false) {
  const go = useRef(leave)
  go.current = leave
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const motion = still() ? null : enter()
    if (motion) node.animate(motion[0], { duration: motion[1], easing: motion[2] ?? OUT, fill: 'backwards' })
    return () => { const out = still() ? null : go.current(); if (out) copyOut(node, out, clip) }
  }, [])
}
function copyOut(node: HTMLElement, [frames, ms, easing]: [Keyframe[], number, string?], clip: boolean) {
  const app = node.closest<HTMLElement>('.app')
  if (!app || !node.isConnected) return
  const box = node.getBoundingClientRect(), base = app.getBoundingClientRect(), css = getComputedStyle(node)
  const copy = node.cloneNode(true) as HTMLElement
  Object.assign(copy.style, { position: 'absolute', inset: 'auto', left: '0', top: '0', width: `${box.width}px`, height: `${box.height}px`, margin: '0', transform: 'none', color: css.color, visibility: 'visible' })
  for (const v of ['--c']) copy.style.setProperty(v, css.getPropertyValue(v))
  const frame = document.createElement('div')
  Object.assign(frame.style, { position: 'absolute', left: `${box.left - base.left}px`, top: `${box.top - base.top}px`, width: `${box.width}px`, height: `${box.height}px`, pointerEvents: 'none', overflow: clip ? 'hidden' : 'visible', zIndex: node.closest<HTMLElement>('[data-layer]')?.dataset.layer ?? css.zIndex })
  frame.setAttribute('aria-hidden', 'true')
  frame.inert = true
  frame.append(copy)
  app.append(frame)
  const from = node.querySelectorAll('*'), to = copy.querySelectorAll('*')
  from.forEach((e, i) => { if (e.scrollTop || e.scrollLeft) { to[i].scrollTop = e.scrollTop; to[i].scrollLeft = e.scrollLeft } })
  copy.animate(frames, { duration: ms, easing: easing ?? IN, fill: 'forwards' }).finished.catch(() => {}).finally(() => frame.remove())
}

// The back button closes the newest open layer.
const layers: (() => void)[] = []
export function useBack(run: () => void) {
  const now = useRef(run)
  now.current = run
  useEffect(() => {
    const f = () => now.current()
    layers.push(f)
    return () => { layers.splice(layers.indexOf(f), 1) }
  }, [])
}
/** Returns false when no layer is open. A page without a layer of its own gives its own back arrow. */
export function goBack() {
  const menu = document.querySelector<HTMLElement>('.tx-dismiss')
  if (menu) { menu.click(); return true }
  const arrow = [...document.querySelectorAll<HTMLElement>(`:is(.page, .tx-screen) :is([aria-label="${t('Go Back')}"], [aria-label="${t('Back')}"], [aria-label="${t('Close')}"])`)].findLast(e => { const b = e.getBoundingClientRect(); return b.width && e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) })
  if (arrow) { arrow.click(); return true }
  const top = layers.at(-1)
  top?.()
  return !!top
}
