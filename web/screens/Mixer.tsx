// Track cards. The mixer and the track icons are one layer: when the mixer is closed, only its icon column shows at the left edge.
import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { Badge, Icon, Knob, Slider, type IconName } from '../ui'
import { OUT, hold, letGo } from '../feel'
import { levels } from '../engine'
import { VOL0, dbText, editTrack, faderDb, moveTrack, project, shelf, ui, useClock, type Track } from '../store'
import { colorVar } from './Timeline'
import { openEditor } from './tracks'
import { mixerOpen } from './Panel'
import { own } from '../lang'
import { faderAt, moves } from '../auto'
import { Mark } from '../packs/voice/parts'
import { meterOf, panText, placeOf } from '../rules'

const ICONS: Record<string, IconName> = { voice: 'mic', guitar: 'guitar', bass: 'guitar', drums: 'drum', instrument: 'piano', sampler: 'wave', looper: 'grid' }
export const kindIcon = (kind: string): IconName => ICONS[kind] ?? 'mic'
export const TrackIcon = ({ t }: { t: Pick<Track, 'kind' | 'frozen'> }) => <span aria-label={t.kind} style={{ display: 'flex', position: 'relative' }}>
  <Icon name={kindIcon(t.kind)} size={20} />{t.frozen && <span className="abs" style={{ left: 16, top: -8 }}><Icon name="snow" size={10} /></span>}
</span>

/** Opens the track menu next to the finger or the dots. */
export const openMenu = (id: string, at: { left: number; top: number } | null = null) => ui.set({ menu: id, menuAt: at })
/** First tap selects, second tap opens the editor. A hold on the icon opens the menu under the row. */
export const trackPress = (t: Track, name?: boolean) => ({
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => { if (name) return; const box = e.currentTarget.getBoundingClientRect(), app = e.currentTarget.closest('.app')!.getBoundingClientRect(); hold(e, () => { project.set({ selectedTrack: t.id }); openMenu(t.id, { left: Math.max(0, Math.min(box.left - app.left, app.width - 168)), top: box.bottom - app.top }) }) },
  onClick: (e: React.MouseEvent) => { e.stopPropagation(); if (project.get().selectedTrack === t.id) openEditor(t); else project.set({ selectedTrack: t.id, selectedRegion: null }) },
})

/** The volume of a track. With points the line moves it, like in the reference: it is dim, and a finger on it changes nothing and shows only the way to Automation. */
function Fader({ t, showTip }: { t: Track; showTip: boolean }) {
  const moved = !!t.auto?.volume?.length, [open, ask] = useState(false)
  // A closed mixer needs no new picture in each frame.
  const steps = ui.use(u => mixerOpen(u) || u.mini) ? 200 : 20, vol = useClock(now => moved ? Math.round(faderAt(t, now) * steps) / steps : t.vol)
  return <>
    <Slider tap start={VOL0} label="Volume" className={moved ? 'moved' : ''} value={vol} onChange={vol => moved ? ask(true) : editTrack(t.id, { vol })} tip={moved ? undefined : dbText(faderDb(vol))} showTip={showTip} style={{ position: 'absolute', left: 32, width: 'calc(100% - 110px)', top: 44 }} />
    {moved && open && <Mark m={{ lane: 'volume', track: t.id, open, ask }} bare style={{ position: 'absolute', left: 28, top: 36 }} />}
  </>
}

export const Card = memo(function Card({ t, n, sel, off, tip }: { t: Track; n: number; sel: boolean; off: boolean; tip?: 'vol' | 'pan' | null }) {
  return <div className={['tcard', off && 'off', t.collapsed && 'collapsed', sel && 'sel'].filter(Boolean).join(' ')} style={colorVar(t, off)} onClick={() => project.set({ selectedTrack: t.id })}>
    <div className="body">
      <span className="num t" style={{ display: 'flex', justifyContent: 'center', top: t.collapsed ? -1 : -1, height: t.collapsed ? 26 : 48, paddingTop: t.collapsed ? 3 : 9, width: 39, left: -8 }}>{n}</span>
      <div className="head" style={{ top: t.collapsed ? 6 : 8 }}><span className="t">{own(t.name)}</span>
      <button className={t.fx ? 'chip custom' : 'chip'} onClick={() => { project.set({ selectedTrack: t.id }); ui.set({ slot: 'fx' }) }}>
        <i>{t.fx ? 'FX\u00a0' : '+FX'}</i>{t.fx && <span className="t">{t.fx}</span>}</button></div>
      <span className="chip abs" style={{ left: 'calc(100% - 114px)', width: 65, top: 7 }}><b className={t.muted ? 'on' : ''} /><b className={t.solo ? 'on' : ''} /></span>
      <button className="ms" style={{ left: 'calc(100% - 122px)', width: 33, top: -1, paddingLeft: 17 }} aria-label="M" aria-pressed={t.muted} onClick={e => { e.stopPropagation(); editTrack(t.id, { muted: !t.muted }) }}><span className="t">M</span></button>
      <button className="ms" style={{ left: 'calc(100% - 89px)', width: 44, top: -1, paddingLeft: 4 }} aria-label="S" aria-pressed={t.solo} onClick={e => { e.stopPropagation(); editTrack(t.id, t.solo ? { solo: false } : { solo: true, muted: false }) }}><span className="t">S</span></button>
      <button className="more" style={{ left: 'calc(100% - 43px)', top: t.collapsed ? -1 : 2 }} onClick={e => { e.stopPropagation(); openMenu(t.id) }}><span aria-label="View More" style={{ display: 'flex', marginRight: 1, marginTop: -1 }}><Icon name="dots" size={24} /></span></button>
      {!t.collapsed && <>
        <Fader t={t} showTip={tip === 'vol'} />
        <span style={{ position: 'absolute', left: 'calc(100% - 45px)', top: 40 }} onClick={e => e.stopPropagation()}><Knob label="Pan" size={32} dots="var(--tint)" value={t.pan} tip={panText(t.pan)} showTip={tip === 'pan'} onChange={pan => editTrack(t.id, { pan })} /></span>
        <span className="t lr" style={{ left: 'calc(100% - 47px)' }}>L</span><span className="t lr" style={{ left: 'calc(100% - 17px)' }}>R</span>
      </>}
    </div>
    <button className="side" {...trackPress(t)}><TrackIcon t={t} />{t.fx && <span className="fxmark">FX</span>}{!t.collapsed && moves(t) && <span className="automark"><Icon name="auto" size={16} /></span>}</button>
  </div>
})

/** Hold a card of the mixer and drag it up or down: its track gets another place, like in the reference. The others go out of its way, and the list scrolls at its ends. Gives what runs at the touch of a row. */
export function useLift(layer: RefObject<HTMLElement | null>, place: (id: string, by: number) => void = moveTrack) {
  const busy = useRef(false)
  useEffect(() => { // the list must not scroll with the finger while a card is held
    const node = layer.current!, stop = (e: TouchEvent) => { if (busy.current) e.preventDefault() }
    node.addEventListener('touchmove', stop, { passive: false })
    return () => node.removeEventListener('touchmove', stop)
  }, [])
  return (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (e.button || busy.current || (e.target as Element).closest('.side, .tk-side, .ms, .knob')) return
    const row = e.currentTarget, { pointerId, clientY } = e
    hold(e, () => {
      const rows = ([...row.parentElement!.children] as HTMLElement[]).filter(r => r.classList.contains('mixrow')), i = rows.indexOf(row), high = rows.map(r => r.offsetHeight), list = row.closest('.lanes, .tx-scroll')!, from = list.scrollTop
      let y = clientY, to = i, frame = 0, last = performance.now(), part = 0
      if (i < 0) return
      letGo(pointerId)
      busy.current = true
      row.classList.add('held')
      const put = () => {
        const dy = y - clientY + list.scrollTop - from
        row.style.transform = `translateY(${dy}px)`
        to = placeOf(high, i, dy)
        rows.forEach((r, k) => { if (k !== i) r.style.transform = k > i && k <= to ? `translateY(${-high[i]}px)` : k < i && k >= to ? `translateY(${high[i]}px)` : '' })
      }
      // In the last 24 px of the list it scrolls, faster and faster.
      const roll = (now: number) => {
        const b = list.getBoundingClientRect(), push = Math.min(1, Math.max(0, (y - b.bottom + 24) / 24)) - Math.min(1, Math.max(0, (b.top + 24 - y) / 24))
        part += Math.sign(push) * push * push * .9 * Math.min(40, now - last)
        last = now
        const step = Math.trunc(part)
        if (step) { part -= step; list.scrollTop += step; put() }
        frame = requestAnimationFrame(roll)
      }
      const move = (m: PointerEvent) => { if (m.pointerId === pointerId) { y = m.clientY; put() } }
      const end = (m: PointerEvent) => {
        if (m.pointerId !== pointerId) return
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end)
        busy.current = false
        const was = rows.map(r => r.getBoundingClientRect().top)
        for (const r of rows) { r.style.transition = 'none'; r.style.transform = '' }
        flushSync(() => { if (to !== i) place(id, to - i) })
        row.classList.replace('held', 'down')
        const moves = rows.map((r, k) => { const d = was[k] - r.getBoundingClientRect().top; r.style.cssText = ''; return d ? r.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 280, easing: OUT }) : null })
        const over = () => row.classList.remove('down')
        if (moves[i]) moves[i].finished.then(over, over); else over()
      }
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
      frame = requestAnimationFrame(roll)
    }, true)
  }
}

/** Two thin bars of the output level. They move by themselves while they are on the screen: in a closed mixer they cost a new picture of all cards in each frame. */
function Meter() {
  const box = useRef<HTMLDivElement>(null), l = useRef<HTMLElement>(null), r = useRef<HTMLElement>(null), overL = useRef<HTMLElement>(null), overR = useRef<HTMLElement>(null), run = project.use(p => p.transport !== 'stopped'), [seen, setSeen] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver(all => setSeen(all.at(-1)!.isIntersecting))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!seen) return
    let frame = 0
    const over = [-1e9, -1e9]
    const show = (now: number) => {
      let on = run
      for (const [k, v, e, red] of [[0, levels.left, l, overL], [1, levels.right, r, overR]] as const) {
        if (v >= 1) over[k] = now // the core cuts every louder sound at 1
        const m = meterOf(v, now - over[k])
        on ||= m.green > 0 || m.red > 0
        if (e.current) e.current.style.transform = `scaleX(${m.green})`
        if (red.current) red.current.style.opacity = `${m.red}`
      }
      if (on) frame = requestAnimationFrame(show)
    }
    show(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [run, seen])
  return <div ref={box} className="meter"><i /><i /><b ref={l} /><b ref={r} /><u ref={overL} /><u ref={overR} /></div>
}

const SEEN = 'mixSeen'
export function MixTools() {
  const p = project.use(s => ({ master: s.master, mastering: s.mastering })), fresh = !shelf.use(s => s.extra[SEEN])
  const autoMix = () => {
    if (fresh) shelf.set({ extra: { ...shelf.get().extra, [SEEN]: true } })
    ui.set(project.get().tracks.filter(t => t.regions.length).length < 2 ? { toast: 'You need at least 2 recorded tracks to apply AutoMix.' } : { slot: 'autoMix' })
  }
  return <>
    <button className="strip" aria-label="AutoMix" style={{ top: 2, height: 52 }} onClick={autoMix}>
      <span className="abs" style={{ left: 12, top: 16 }}><Icon name="automix" size={20} /></span>
      <span className="t" style={{ left: 44, top: 17, fontWeight: 620 }}>AutoMix</span><span className="abs" style={{ left: 112, top: 16 }}><Badge kind="AI" /></span>{fresh && <i className="newdot" style={{ left: 138, top: 24 }} />}
      <span className="abs" style={{ right: 12, top: 18 }}><Icon name="chevron" size={16} /></span>
    </button>
    <button className="strip" style={{ top: 58, height: 48 }} onClick={() => ui.set({ slot: 'studioMastering' })}>
      <span className="abs" style={{ left: 12, top: 12, color: 'var(--muted)' }}><Icon name="sliders" /></span>
      <span className="t" style={{ left: 46, top: 7, fontWeight: 620 }}>Mastering</span>
      <span className="t" style={{ left: 46, top: 26, fontSize: 12, lineHeight: '16px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 2 }}>{p.mastering ?? 'Select preset'}{!p.mastering && <Icon name="chevron" size={12} />}</span>
    </button>
    <div className="strip" style={{ top: 110, height: 48, background: 'var(--surface-1)' }}>
      <span className="abs" style={{ left: 12, top: 14, color: 'var(--muted)' }}><Icon name="speaker" size={20} /></span>
      <Meter />
      <Slider tap start={VOL0} label="Master volume" className="ring" value={p.master} onChange={master => project.set({ master })} tip={dbText(faderDb(p.master), false)} style={{ position: 'absolute', left: 54, right: 87, top: 12 }} />
      <span className="t" style={{ right: 12, width: 50, top: 16, fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>{dbText(faderDb(p.master), false)}</span>
    </div>
  </>
}
