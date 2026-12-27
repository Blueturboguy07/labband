// The one place that knows if the phone is on its side. `wide` = the window is wider than high AND the open page has a layout for it (web/turns.ts).
// In CSS: `.wide` on .app. In a component: useWide(). The phone itself turns or stays upright through the plugin (`turn`).
import { useEffect, useRef } from 'react'
import { makeStore } from './store'
import { isPhone, plugin } from './studio'
import { mayTurn, type Open } from './turns'

/** `side`: the window is wider than high and wide enough for the lowest bar, whatever is open. `width`: width of the window in px. `low`: the keyboard of an Android phone on its side takes most of the height. */
export const view = makeStore({ wide: false, side: false, low: false, width: window.innerWidth })
const SIDE = 560, LOW = 260
export const useWide = () => view.use(v => v.wide)
/** The free area between the notches. Use this in place of window.innerWidth: on its side, a phone has a notch at the left or the right. */
export const appBox = () => document.querySelector('.app')?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight)
/** The x of the playhead on the screen. */
export const middle = () => { const b = appBox(); return b.left + b.width / 2 }

const more: string[] = []
let look = () => {}
/** A page with its own state (not a slot, sheet or view) tells its name while it is open. */
export function usePage(name: string, on = true) {
  useEffect(() => {
    if (!on) return
    more.push(name); look()
    return () => { more.splice(more.indexOf(name), 1); look() }
  }, [name, on])
}
/** Runs when the phone turns. */
export function useTurned(run: () => void) {
  const wide = useWide(), was = useRef(wide)
  useEffect(() => { if (was.current !== wide) { was.current = wide; run() } }, [wide])
}

/** Starts one time. `open` tells what is open; `stores` are the stores that change it. */
export function watchTurn(open: () => Open, stores: { on: (f: () => void) => unknown }[]) {
  const page = document.documentElement
  let width = 0, side = false, told: boolean | null = null, free = false, timer = 0
  const measure = () => {
    // Not innerWidth and innerHeight: at a turn, an iPhone can tell the old width together with the new height (iOS 18: 402 x 402 for a page of 874 x 402). The size of the page is always one pair.
    const w = page.clientWidth, h = page.clientHeight
    // The keyboard of the phone takes height away. That is not a turn.
    if (w !== width || !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) { width = w; side = w >= SIDE && w > h }
    look()
  }
  look = () => {
    free = mayTurn({ ...open(), more })
    const now = view.get(), wide = side && free, low = wide && page.clientHeight < LOW
    if (now.width !== width || now.side !== side || now.wide !== wide || now.low !== low) view.set({ width, side, wide, low })
    if (free === told || !isPhone) return
    // One page closes and the next one opens: only the last word counts.
    clearTimeout(timer)
    timer = window.setTimeout(() => { if (free !== told) { told = free; plugin.turn({ free }).catch(() => {}) } })
  }
  for (const s of stores) s.on(() => look())
  window.addEventListener('resize', measure)
  new ResizeObserver(measure).observe(page) // the `resize` message can come before the page has its new size, and it comes one time only
  measure()
}
