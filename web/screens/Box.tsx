// The box: hold an empty place of the lanes or the ruler, then drag. All regions that it touches are chosen when the finger goes up. Retune chooses its notes in the same way.
// The box begins at a place in the song, so it grows when the song moves under it.
import type { PointerEvent as ReactPointer } from 'react'
import { hold, SLOP } from '../feel'
import { clock, loopSeconds, pick, project, seek, ui } from '../store'
import { touched } from '../rules'
import { appBox, middle } from '../wide'
import { laneHeight, rowSize } from './Arrange'
import { openPanel } from './Panel'
import { pps, release, rest, timeline } from './Timeline'

const SIDE = 56, EDGE = 28
/** At the edge of the screen the song moves by itself, this many px in a second. */
const FAST = 200
let busy = false
/** The list must not scroll with the finger while a box is open. */
export const boxing = () => busy

/** `side`: the names at the left. `done` gets the two ends of the box: in seconds of the song and in px of the list. `still`: the finger went up at its place. */
type Place = { list: HTMLElement | null; node: HTMLElement | null; side: number; start?: () => void; done: (s: [number, number], y: [number, number]) => void; still?: () => void }
export function pull(x: number, y: number, finger: number, { list, node, side, start, done, still }: Place) {
  if (!list || !node || !rest()) return
  const app = appBox(), mid = middle(), view = list.getBoundingClientRect(), host = node.parentElement!.getBoundingClientRect(), px = pps(), x0 = x, y0 = y, t0 = clock.get()
  const place = () => [clock.get() + (x - mid) / px, y - view.top + list.scrollTop], [s0, p0] = place()
  let live = false, frame = 0, last = performance.now()
  busy = true
  const put = () => {
    const a = mid + (s0 - clock.get()) * px, b = p0 - list.scrollTop + view.top
    Object.assign(node.style, { display: 'block', left: `${Math.min(a, x) - host.left}px`, top: `${Math.min(b, y) - host.top}px`, width: `${Math.abs(x - a)}px`, height: `${Math.abs(y - b)}px` })
  }
  // Only a finger that went to an edge moves the song or the list. A box can begin at an edge.
  const push = (v: number, from: number, low: number, high: number) => v > from ? Math.min(1, Math.max(0, v - high + EDGE) / EDGE) : v < from ? -Math.min(1, Math.max(0, low + EDGE - v) / EDGE) : 0
  const roll = (now: number) => {
    const way = FAST * Math.min(40, now - last) / 1000, dx = push(x, x0, app.left + side, app.right), dy = push(y, y0, view.top, view.bottom), at = clock.get()
    last = now
    if (live && dx && (dx > 0 || at > 0)) seek(at + dx * way / px)
    if (live && dy) list.scrollTop += dy * way
    if (live && (dx || dy)) put()
    frame = requestAnimationFrame(roll)
  }
  const move = (m: PointerEvent) => {
    if (m.pointerId !== finger) return
    x = m.clientX; y = m.clientY
    if (!live && Math.hypot(x - x0, y - y0) < SLOP) return
    if (!live) start?.()
    live = true
    put()
  }
  const end = (m: PointerEvent) => {
    if (m.pointerId !== finger) return
    for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, end as EventListener)
    window.removeEventListener('pointermove', move)
    cancelAnimationFrame(frame)
    node.style.display = ''
    busy = false
    if (m.type === 'pointerup') { const [s, at] = place(); if (live) done([s0, s], [p0, at]); else still?.() }
    if (clock.get() !== t0) release()
  }
  window.addEventListener('pointermove', move)
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, end as EventListener)
  frame = requestAnimationFrame(roll)
}

function done(s: [number, number], y: [number, number]) {
  const p = project.get(), ids = touched(p.tracks.map(t => ({ high: laneHeight(t), size: rowSize(t), regions: t.regions.map(r => ({ id: r.id, from: r.start, to: r.start + loopSeconds(p, r) })) })), s, y)
  pick(ids)
  if (ids.length) ui.set({ slot: 'regionToolbar', panel: null })
}
/** The fingers on the lanes and on their ruler: like `timeline`, and a hold on an empty place begins a box. */
export const boxed = { ...timeline, onPointerDown(e: ReactPointer) {
  if (busy) return
  timeline.onPointerDown(e)
  const u = ui.get(), { clientX, clientY, pointerId } = e
  if (e.button || !e.isPrimary || u.screen !== 'studio' || u.mixer || u.slot === 'automation' || openPanel(u) || (e.target as Element).closest(':is(button, [role=button], .region, .names, .mixlayer, .tk-bar, .tk-bin)')) return
  hold({ clientX, clientY, pointerId }, () => pull(clientX, clientY, pointerId, { list: document.querySelector('.lanes'), node: document.querySelector('.arr .pullbox i'), side: SIDE, start: () => { if (ui.get().slot === 'regionToolbar') ui.set({ slot: null, panel: null }) }, done }), true)
} }
