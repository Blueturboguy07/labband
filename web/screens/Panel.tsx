// The lower panels of the studio: track view, effects, AutoPitch, instruments.
import { useEffect, useRef, useState, type PointerEvent as ReactPointer, type ReactNode } from 'react'
import { IN, OUT, afterPicture, drag, still, useBack, useMotion } from '../feel'
import { edit, FROZEN, project, ui, useUndoScope, type Track } from '../store'
import { Ask } from '../ui'

const SLOTS = new Set(['fx', 'autopitch', 'drumMachine', 'virtualInstruments', 'sampler', 'looper', 'guitar', 'bass'])
/** Name of the open panel, or null. */
export const openPanel = (u: { slot: string | null; trackView: string | null } = ui.get()) => u.slot && SLOTS.has(u.slot) ? u.slot : u.trackView ? 'track' : null
/** The open mixer covers the lanes. Automation draws on the lanes: while it is open the mixer stands aside, and it is back when Automation closes. */
export const mixerOpen = (u: { mixer: boolean; slot: string | null }) => u.mixer && u.slot !== 'automation'
/** All panels change the sound of the track, so a frozen track opens none. */
const thaw = () => {
  const u = ui.get(), p = project.get()
  if (openPanel(u) && p.tracks.find(t => t.id === (u.trackView ?? p.selectedTrack))?.frozen) ui.set({ trackView: null, panel: null, toast: FROZEN, ...(u.slot && SLOTS.has(u.slot) ? { slot: null } : {}) })
}
ui.on(thaw); project.on(thaw)
export const closePanel = () => {
  const p = project.get(), t = ui.get().slot === 'virtualInstruments' && p.tracks.find(t => t.id === p.selectedTrack), k = t && keyOf(t)
  ui.set({ slot: k && k !== p.key && k !== asked ? 'setKey' : null, trackView: null, panel: null })
  if (k) asked = k
}
/** The reference asks one time when an instrument plays in a key that is not the key of the project. */
let asked = ''
const keyOf = (t: Track) => { const d = t.data as { key?: string; scale?: string } | undefined; return d?.key && /^(Major|Minor)$/.test(d.scale ?? '') ? `${d.key.split('/')[0]} ${d.scale}` : null }
export function SetKey({ close }: { close: () => void }) {
  const t = project.get().tracks.find(t => t.id === project.get().selectedTrack), k = t ? keyOf(t) : null
  if (!k) return null
  return <Ask title={`Set revision key to ${k.replace(' Major', ' major').replace(' Minor', ' minor')}?`} text="The key can be changed in the Settings" onClose={close} buttons={[['No, thanks', close], ['Set Key', () => { edit({ key: k }); close() }]]} />
}

/** The heavy parts of a page. The page shows its empty ground at the touch, and these parts one picture later: under a curtain that looks like the ground and goes away in 100 ms. `top`: where they start. */
export function Late({ children, top = 0 }: { children: ReactNode; top?: number }) {
  const [step, setStep] = useState<'wait' | 'lift' | 'open'>(still() ? 'open' : 'wait')
  useEffect(() => afterPicture(() => setStep(s => s === 'wait' ? 'lift' : s)), [])
  return <>{step !== 'wait' && children}{step !== 'open' && <i className={`curtain ${step}`} style={{ top }} onAnimationEnd={() => setStep('open')} />}</>
}

/** Handle and name row (px). */
const HEAD = 67
let swapped = -1e9
/** The box between the ruler and the chip bar. A panel slides up from the bar and down again. When one panel replaces another, they fade.
 *  Children use the screen y of the 874 px design. From the bottom, use `low(y)`. On a phone on its side the panel is only H - 172 px high: a page with fixed heights needs its own layout there. `late`: its parts are in a <Late>, so only its head shows at once. */
export function Panel({ children, close = closePanel, className = '', late }: { children: ReactNode; close?: () => void; className?: string; late?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), pulled = useRef(0)
  /** A finger on the head pulls the panel down. A quick pull closes it, a slow one only past the half. */
  const pull = (e: ReactPointer) => {
    const node = ref.current!, box = node.parentElement!, { top, height } = box.getBoundingClientRect()
    if (e.clientY - top > HEAD) return
    drag(e, {
      axis: 'y', start: () => box.classList.remove('swap'),
      move: (_, dy) => { pulled.current = Math.max(0, dy); node.style.transform = `translateY(${pulled.current}px)` },
      end: ({ vy, ok }) => {
        node.style.transform = ''
        if (ok && (Math.abs(vy) > .125 ? vy > 0 : pulled.current > height / 2)) return close()
        node.animate([{ transform: `translateY(${pulled.current}px)` }, { transform: 'none' }], { duration: 200, easing: OUT })
        pulled.current = 0
      },
    })
  }
  useMotion(ref,
    () => {
      if (performance.now() - swapped > 80) return [[{ transform: 'translateY(100%)' }, { transform: 'none' }], 220, OUT]
      ref.current!.parentElement!.classList.add('swap')
      return late ? null : [[{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], 200, 'linear']
    },
    () => {
      if (ui.get().screen === 'create') return null
      if (openPanel()) { swapped = performance.now(); return [[{ opacity: 1 }, { opacity: 0 }], 100, 'linear'] }
      return [[{ transform: `translateY(${pulled.current}px)` }, { transform: 'translateY(100%)' }], pulled.current ? 160 : 200, pulled.current ? OUT : IN]
    }, true)
  useBack(close)
  useUndoScope()
  return <div className="panel" onPointerDown={pull}><div ref={ref} className={`panelbody ${className}`} data-layer="5">{children}</div></div>
}
/** A y of the 874 px design, measured from the bottom edge of a panel that ends at `end`. */
export const low = (y: number, end = 766) => `calc(100% - ${end - y}px)`
