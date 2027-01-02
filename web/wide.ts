// The one place that knows if the phone is on its side. `wide` = the window is wider than high AND the open page has a layout for it (web/turns.ts).
// In CSS: `.wide` on .app. In a component: useWide(). The phone itself turns or stays upright through the plugin (`turn`).
import { useEffect, useRef } from 'react'
import { makeStore } from './store'
import { isIphone, isPhone, plugin } from './studio'
import { isTablet, mayTurn, tabletFits, tabletTurns, type Open } from './turns'

/** `side`: the window is wider than high and wide enough for the lowest bar, whatever is open. `width`: width of the window in px. `low`: the keyboard of a phone on its side takes most of the height. */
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
export function usePage(name: string, on = true) { useEffect(() => on ? addPage(name) : undefined, [name, on]) }
/** Gives the function that closes it. */
export function addPage(name: string) {
  more.push(name); look()
  return () => { more.splice(more.indexOf(name), 1); look() }
}
/** Runs when the phone turns, also on a page that keeps its upright layout (a tablet). */
export function useTurned(run: () => void) {
  const side = view.use(v => v.side), was = useRef(side)
  useEffect(() => { if (was.current !== side) { was.current = side; run() } }, [side])
}

/** The Splitter works. The screen stays on until the work ends, and not for the whole time that the page is open. */
export const SPLITTING = 'splitting'

const isTyping = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')

let keys = 0
/** The keyboard of an iPhone lies over the page. The phone tells its height (ios/App/App/CapacitorView.swift), and .app ends above it. An Android phone makes the window smaller by itself.
 *  It starts before the sign-in: the menu of the app's icon opens "Report a Bug" there too. */
export function watchKeys() {
  const page = document.documentElement
  let tapped: Element | null = null, down = 0
  const show = () => {
    const e = document.activeElement
    if (!e || !keys || !isTyping()) return
    e.scrollIntoView({ block: 'nearest' })
    // A long text gets less high: the line under the finger stays in sight.
    if (tapped === e && down > e.clientHeight - 28) e.scrollTop += down - e.clientHeight + 28
    tapped = null
  }
  window.addEventListener('pointerdown', e => { tapped = e.target as Element; down = e.clientY - tapped.getBoundingClientRect().top }, true)
  window.addEventListener('keyboard', e => {
    keys = (e as Event & { height: number }).height
    page.style.setProperty('--keys', `${keys}px`); page.classList.toggle('keys', keys > 0)
    window.dispatchEvent(new Event('resize'))
    requestAnimationFrame(show)
  })
  window.addEventListener('focusin', () => requestAnimationFrame(show)) // the arrows of the keyboard go to the next text line
}

/** Starts one time. `open` tells what is open; `stores` are the stores that change it. */
export function watchTurn(open: () => Open, stores: { on: (f: () => void) => unknown }[]) {
  const page = document.documentElement
  let width = 0, side = false, told = '', wish = '', free = false, awake = false, timer = 0
  const measure = () => {
    // Not innerWidth and innerHeight: at a turn, an iPhone can tell the old width together with the new height (iOS 18: 402 x 402 for a page of 874 x 402). The size of the page is always one pair.
    const w = page.clientWidth, h = page.clientHeight - keys
    // The keyboard of the phone takes height away. That is not a turn.
    if (w !== width || !isTyping()) { width = w; side = w >= SIDE && w > h }
    look()
  }
  look = () => {
    const pages = open(), all = { ...pages, more }, tablet = isTablet(screen.width, screen.height, isIphone), fits = tablet ? tabletFits(all) : mayTurn(all)
    // A phone that folds open gets another screen, so this asks each time.
    free = fits || tablet && tabletTurns(all)
    const now = view.get(), wide = side && fits, low = wide && page.clientHeight - keys < LOW
    if (now.width !== width || now.side !== side || now.wide !== wide || now.low !== low) view.set({ width, side, wide, low })
    // The screen of the phone does not go off in the Studio, like BandLab: a screen that goes off ends a take. Also in Video Mix, in an exercise of VoiceTrainer and while the Splitter works: an iPhone stops its work when the screen is off.
    awake = pages.screen === 'studio' || pages.slot === 'videoMix' || pages.slot === 'voiceTrainer' || more.includes(SPLITTING)
    wish = `${free} ${awake}`
    if (wish === told || !isPhone) return
    // One page closes and the next one opens: only the last word counts.
    clearTimeout(timer)
    timer = window.setTimeout(() => { if (wish !== told) { told = wish; plugin.turn({ free, awake }).catch(() => {}) } })
  }
  for (const s of stores) s.on(() => look())
  window.addEventListener('resize', measure)
  new ResizeObserver(measure).observe(page) // the `resize` message can come before the page has its new size, and it comes one time only
  measure()
}
