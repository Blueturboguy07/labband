// The arrangement: lanes with regions, track names, and the mixer layer that comes in from the left.
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../ui'
import { afterPicture, drag, hold, letGo, still, useTwice } from '../feel'
import { SPRING, spring } from '../spring'
import { LETTERS, openPattern } from '../packs/beats/song'
import { bx } from '../packs/beats/state'
import { edit, loopSeconds, project, ui, useClock, type Region, type Track } from '../store'
import { LiveTake, MoveMark, Waveform, colorVar, dragRegion, fits, regionLabel, spanOf, toggle, usePps, useSong, useWidth, useWindow } from './Timeline'
import { boxed, boxing } from './Box'
import { TAKE, TakeLane, TakeNumbers, TakesBar, showTakes, takeLanes, takeRows } from './Takes'
import { Card, MixTools, trackPress, useLift } from './Mixer'
import { mixerOpen, openPanel } from './Panel'
import { openEditor } from './tracks'
import { silent } from '../rules'
import { own } from '../lang'
import { useWide } from '../wide'

export const laneHeight = (t: Track) => t.collapsed ? 32 : 84
/** The lane and the takes under it. */
export const rowSize = (t: Track) => laneHeight(t) + takeRows(t) * TAKE
const SIDE = 56

/** The colors of the lanes, sound or no sound. To paint all waves again takes longer than all the rest of a tap on M or S. The open mixer covers the lanes, so they wait until the taps are over. When it closes, it moves first. */
function useLaneColors(off: boolean[], covered: boolean) {
  const now = off.map(Number).join(''), shown = useRef(now), was = useRef(covered), [, draw] = useState(0)
  if (!covered && !was.current || shown.current.length !== now.length) shown.current = now
  useEffect(() => {
    if (shown.current === now) { was.current = covered; return }
    const show = () => { shown.current = now; was.current = covered; draw(n => n + 1) }
    if (!covered) return afterPicture(show)
    const t = setTimeout(show, 1500)
    return () => clearTimeout(t)
  }, [now, covered])
  return (i: number) => shown.current[i] === '1'
}

/** The loop copies near the screen. */
function Copies({ r, px, n }: { r: Region; px: number; n: number }) {
  const [a, b] = useWindow(px), w = r.dur * px, first = Math.max(0, Math.floor(a / w - r.start / r.dur - 1)), last = Math.min(n, Math.ceil(b / w - r.start / r.dur))
  return <>{Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i).map(k => <span key={k} className="copy" style={{ left: k * w, width: w }}><Waveform r={{ ...r, start: r.start + (k + 1) * r.dur }} px={px} /></span>)}</>
}

/** The letter of a pattern, once in every copy. */
const Letter = ({ n, w, left = 0 }: { n: number; w: number; left?: number }) => <span className="pat" style={{ left, width: w }}>{w > 52 && <Icon name="drum" size={18} />}{w > 14 && LETTERS[n]}</span>
/** A double tap on a region opens its big page: the notes, the pattern, or the wave of the track. */
function openRegion(t: Track, r: Region) {
  if (r.pattern !== undefined) return openPattern(t, r.pattern)
  if (r.notes) bx.set({ mode: 'midi', pop: '' })
  openEditor(t)
}
/** `page`: on the page of one track. There the style sheet gives the height. */
export const RegionBox = memo(function RegionBox({ r, t, px, sel, more, shown, rowAt, page }: { r: Region; t: Track; px: number; sel: boolean; more: boolean; shown: boolean; rowAt?: (y: number) => string | undefined; page?: boolean }) {
  const p = project.get(), w = r.dur * px, left = r.start * px, big = page || laneHeight(t) > 40, height = page ? undefined : laneHeight(t) - 2
  const loopW = r.loop ? (loopSeconds(p, r) - r.dur) * px : 0, pattern = r.pattern !== undefined, looped = pattern || !!r.loop, lit = sel || more, dots = page ? sel : lit, panel = ui.use(u => sel && u.slot === 'regionToolbar' ? u.panel : null), twice = useTwice()
  const tap = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (ui.get().slot === 'automation' || project.get().transport !== 'stopped') return
    const second = twice.tap(e)
    if (more || ui.get().also.length) { ui.set({ also: [] }); project.set({ selectedTrack: t.id, selectedRegion: r.id }); return ui.set({ slot: 'regionToolbar', panel: null }) }
    if (second && !page) return openRegion(t, r)
    // First tap: select and show the tools. Next taps hide and show the tools.
    const open = ui.get().slot === 'regionToolbar'
    project.set({ selectedTrack: t.id, selectedRegion: r.id })
    ui.set(sel && open ? { slot: null, panel: null } : { slot: 'regionToolbar', panel: null, pasteAt: null })
  }
  /** The region under a finger that is on a dot. */
  const below = (e: { currentTarget: Element; clientX: number; clientY: number }) => { const song = e.currentTarget.closest('.song'); return document.elementsFromPoint(e.clientX, e.clientY).find(n => n.matches('.region') && song?.contains(n)) as HTMLElement | undefined }
  // A tap on a dot is a tap on the region under it, so the chosen region stays chosen and can move. The dot at the end also covers the start of the next region.
  const dotTap = (e: React.MouseEvent) => {
    const under = below(e)
    if (!under) return tap(e)
    e.stopPropagation()
    under.click()
  }
  // Half of a dot lies over the next region. A hold there is for that region, a drag moves the end. On the rest of the dot, a hold takes its own region away, also the only chosen one.
  const grip = (e: React.PointerEvent, end: 'start' | 'end' | 'loop') => {
    const id = below(e)?.dataset.id ?? r.id
    if (!e.button) hold(e, () => { letGo(e.pointerId); toggle(id) }, page)
    if (id === r.id) twice.down(e)
    dragRegion(e, r.id, end)
  }
  // A hold adds the region to the chosen ones, or takes it away. The only chosen region goes away only on the page of the track.
  const down = (e: React.PointerEvent) => {
    if (e.button || ui.get().slot === 'automation') return
    twice.down(e)
    if (project.get().selectedRegion && (!sel || page || ui.get().also.length)) hold(e, () => { if (lit) letGo(e.pointerId); toggle(r.id) }, page)
    if (lit) dragRegion(e, r.id, 'move', rowAt)
  }
  return <>
    {loopW > 0 && <span className="region ghost" data-id={r.id} style={{ left: left + w, width: loopW, height }} onPointerDown={down} onClick={tap}>{pattern ? Array.from({ length: Math.ceil(loopW / w - .001) }, (_, k) => <span key={k} className="copy" style={{ left: k * w, width: w }}><Letter n={r.pattern!} w={w} /></span>) : <Copies r={r} px={px} n={Math.ceil(loopW / w)} />}</span>}
    {lit && loopW > 0 && <span className="loopline" style={{ left, width: w + loopW, height }} />}
    <button className={['region', lit && 'sel', loopW > 0 && 'loops'].filter(Boolean).join(' ')} data-id={r.id} aria-label={regionLabel(p, t, r)} style={{ left, width: w + 1, height }} onPointerDown={down} onClick={tap}>
      <span className="wave" style={{ transform: `scale(1, ${10 ** ((r.gain ?? 0) / 20)})` }}>{pattern ? <Letter n={r.pattern!} w={w} /> : <Waveform r={r} px={px} />}</span>
      {!!(r.fadeIn || r.fadeOut) && <svg className="fade" viewBox={`0 0 ${w} 80`} preserveAspectRatio="none"><path d={`M0 80L${(r.fadeIn ?? 0) * px} 0 M${w - (r.fadeOut ?? 0) * px} 0L${w} 80`} /></svg>}
    </button>
    {dots && big && looped && <span className="loopgrip" role="button" aria-label={`Loop handle, ${regionLabel(p, t, r)}`} style={{ left: left + w + loopW, height }} onPointerDown={e => grip(e, 'loop')} onClick={dotTap}><i><Icon name="loop" size={13} stroke={2.4} /></i></span>}
    {sel && panel === 'timestretch' && !looped && <span className="loopgrip" role="button" aria-label="Speed handle" style={{ left: left + w, height }} onPointerDown={e => dragRegion(e, r.id, 'stretch')} onClick={e => e.stopPropagation()}><i><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M8 6l-6 6 6 6M16 6l6 6-6 6" /></svg></i></span>}
    {r.take && w > 74 && big && !shown && <button className="takes" style={{ left: left + w - 5 }} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); project.set({ selectedTrack: t.id, selectedRegion: r.id }); showTakes(t.id, true) }}><Icon name="lines" size={12} /><span className="t">Takes</span></button>}
    {dots && big && !looped && panel !== 'timestretch' && (['start', 'end'] as const).map(end => <span key={end} className={page ? 'handle end' : 'handle'} role="button" aria-label={`${end === 'start' ? 'Start' : 'End'} handle, ${regionLabel(p, t, r)}`} style={{ left: (end === 'start' ? left : left + w) - (page ? 8 : 0), top: page ? 'calc(51.1% - 16px)' : 22 }} onPointerDown={e => grip(e, end)} onClick={dotTap} />)}
  </>
})
const Lane = memo(function Lane({ t, off, top, rows, px, sel, also, rowAt }: { t: Track; off: boolean; top: number; rows: number; px: number; sel: string | null; also: string; rowAt: (y: number) => string | undefined }) {
  const [a, b] = useWindow(px)
  return <div className="abs row0" style={{ ...colorVar(t, off), top }}>
    {t.regions.filter(r => (r.start + (r.loop ? 1e4 : r.dur)) * px > a && r.start * px < b).map(r => <RegionBox key={r.id} r={r} t={t} px={px} sel={r.id === sel} more={also.includes(r.id)} shown={rows > 0} rowAt={rowAt} />)}
    {rows > 0 && <TakeLane t={t} px={px} top={laneHeight(t)} />}
    <LiveTake track={t.id} style={{ height: laneHeight(t) - 2 }} />
  </div>
})

export function Arrange() {
  const p = project.use(s => ({ tracks: s.tracks, selectedTrack: s.selectedTrack, selectedRegion: s.selectedRegion, sounds: s.settings.sounds }))
  const also = ui.use(u => u.also.join(' '))
  const { mixer, tip, slot, panel, inside } = ui.use(u => ({ mixer: mixerOpen(u), tip: u.tip, slot: u.slot, panel: u.panel, inside: !!openPanel(u) }))
  const open = takeLanes.use(l => l.open)
  const box = useRef<HTMLDivElement>(null), song = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null)
  const width = useWidth(box), px = usePps(), away = -(width - SIDE)
  // The names belong to the start of the song and move away with it. Then a small FX mark shows under the icon.
  const far = useClock(t => t * px > 63)
  useSong(song, px)
  const tops: number[] = []
  let rows = 0
  for (const t of p.tracks) { tops.push(rows); rows += rowSize(t) }
  const chips = p.tracks.length > 0, off = p.tracks.map(t => silent(t, p.tracks)), under = chips ? 12 : 0, wide = useWide()
  // The round corners of the chip bar lie on the lanes. On a phone on its side, the place of the mixer tools counts only while they show.
  const foot = (wide && !mixer ? 88 : 160) + under
  const grey = useLaneColors(off, mixer)
  /** Many chosen regions have a thin line around all of them. */
  const group = also ? spanOf(project.get(), [p.selectedRegion ?? '', ...also.split(' ')]) : null
  const rowAt = useRef((y: number) => {
    const e = list.current!, at = y - e.getBoundingClientRect().top + e.scrollTop
    let sum = 0
    return project.get().tracks.find(t => at < (sum += rowSize(t)))?.id
  }).current

  // The mixer layer
  const lift = useLift(layer)
  const x = useRef(mixer ? 0 : away), run = useRef<Animation | null>(null), speed = useRef(0)
  /** Stops the layer and tells where it is. */
  const halt = () => { const at = run.current?.playState === 'running' ? new DOMMatrix(getComputedStyle(layer.current!).transform).m41 : x.current; run.current?.cancel(); return at }
  const go = (to: number) => {
    const node = layer.current!, from = halt(), v = speed.current
    x.current = to; speed.current = 0
    node.style.transform = `translateX(${to}px)`
    if (from !== to && !still()) run.current = node.animate(Array.from({ length: 31 }, (_, i) => ({ transform: `translateX(${Math.min(0, Math.max(away, to + spring(from - to, v, i * SPRING / 30)))}px)` })), SPRING)
  }
  const room = useRef(away)
  useLayoutEffect(() => {
    if (room.current !== away) { room.current = away; halt(); x.current = mixer ? 0 : away } // the phone turned: the layer jumps
    go(mixer ? 0 : away)
  }, [mixer, away])
  const pull = (e: React.PointerEvent) => {
    if (e.button) return
    let start = 0
    drag(e, {
      axis: 'x', start: () => { start = halt() }, move: dx => { x.current = Math.min(0, Math.max(away, start + dx - Math.sign(dx) * 8)); layer.current!.style.transform = `translateX(${x.current}px)` },
      end: ({ vx }) => { const open = Math.abs(vx) > .3 ? vx > 0 : x.current > away / 2; speed.current = vx; if (open !== ui.get().mixer) ui.set({ mixer: open, ...(open ? { slot: null } : {}) }); else go(open ? 0 : away) },
    })
  }
  // Coming back from a panel, the selected track is at the top.
  const was = useRef(inside)
  useLayoutEffect(() => {
    if (was.current && !inside) list.current!.scrollTop = tops[p.tracks.findIndex(t => t.id === p.selectedTrack)] ?? 0
    was.current = inside
  }, [inside])
  // A track that becomes the selected one is on the screen. Also when Automation opens: then its lane has the line and, under it, the buttons of Automation.
  const auto = slot === 'automation'
  const show = () => {
    const i = p.tracks.findIndex(t => t.id === p.selectedTrack), e = list.current
    if (i < 0 || !e) return
    const end = tops[i] + (auto ? rowSize(p.tracks[i]) + 40 : laneHeight(p.tracks[i]))
    if (tops[i] < e.scrollTop) e.scrollTop = tops[i]
    else if (end > e.scrollTop + e.clientHeight - under) e.scrollTop = Math.min(tops[i], end - e.clientHeight + under)
  }
  useEffect(show, [p.selectedTrack, p.tracks.length])
  useEffect(() => { if (auto) show() }, [auto])
  // Takes that open come onto the screen, with their bar above the round button. With no room for all of them, their lane goes to the top.
  const had = useRef(open)
  useEffect(() => {
    const i = p.tracks.findIndex(t => open.includes(t.id) && !had.current.includes(t.id)), e = list.current
    had.current = open
    if (i >= 0 && e) e.scrollTop = Math.max(e.scrollTop, Math.min(tops[i], tops[i] + rowSize(p.tracks[i]) + 115 - e.clientHeight))
  }, [open])

  // While a box is open, the list does not scroll with the finger.
  useEffect(() => {
    const node = list.current!, stop = (e: TouchEvent) => { if (boxing()) e.preventDefault() }
    node.addEventListener('touchmove', stop, { passive: false })
    return () => node.removeEventListener('touchmove', stop)
  }, [])

  /** A tap on an empty place takes the choice away. In a lane it also opens a small box with Paste and Add Sample. Only when the bar of one region shows, the box waits for the next tap. A track of notes has only Paste, so without a copy that fits it gets no box. */
  const laneTap = (e: React.MouseEvent) => {
    const id = rowAt(e.clientY), lane = p.tracks.find(t => t.id === id), open = ui.get().slot === 'regionToolbar', one = open && !ui.get().also.length, was = !!p.selectedRegion || open
    if (id) project.set({ selectedTrack: id })
    if (was) { project.set({ selectedRegion: null }); if (open) ui.set({ slot: null, panel: null }) }
    if (project.get().transport === 'stopped' && (!was || id && !one) && (lane?.kind !== 'instrument' || fits(lane))) {
      const b = box.current!.getBoundingClientRect()
      ui.set({ slot: 'regionToolbar', panel: 'paste', pasteAt: { track: id ?? null, x: e.clientX - b.left, y: e.clientY - b.top } })
    }
  }
  const tools = slot === 'regionToolbar' && (!panel || ['menu', 'ai', 'paste'].includes(panel))
  return <div className="arr" ref={box}>
    <div className="playhead" style={{ top: 21, bottom: `calc(var(--bar) + ${chips ? 55 : 3}px)` }} />
    <div ref={list} className="lanes" style={{ bottom: `calc(var(--bar) + ${chips ? 52 - under : 0}px)` }}>
      <div className="content" style={{ minHeight: '100%', height: rows + foot }} {...(mixer ? {} : boxed)} onClick={laneTap}>
        {p.tracks.map((t, i) => <div key={t.id} className={t.id === p.selectedTrack ? 'lane sel' : 'lane'} style={{ ...colorVar(t, grey(i)), top: tops[i], height: rowSize(t) }} />)}
        <div className="clip"><div ref={song} className="song">
          <div className="names">
            {p.tracks.map((t, i) => <div key={t.id} style={{ ...colorVar(t, grey(i)), top: tops[i], height: laneHeight(t) }} className={t.collapsed ? 'low' : ''} onPointerDown={pull}>
              <button className="name" {...trackPress(t, true)}><span className="t">{own(t.name)}</span></button>
              {!t.collapsed && <button className={t.fx ? 'fx custom' : 'fx'} onClick={e => { e.stopPropagation(); project.set({ selectedTrack: t.id }); ui.set({ slot: 'fx' }) }}>{t.fx ? <>FX <b>{t.fx}</b></> : '+FX'}</button>}
            </div>)}
          </div>
          {group && <i className="group" style={{ left: group.from * px, width: (group.to - group.from) * px, top: tops[group.top], height: tops[group.low] + laneHeight(p.tracks[group.low]) - tops[group.top] }} />}
          {p.tracks.map((t, i) => <Lane key={t.id} t={t} off={grey(i)} top={tops[i]} rows={takeRows(t)} px={px} sel={p.selectedRegion} also={also} rowAt={rowAt} />)}
        </div></div>
        {!mixer && p.tracks.map((t, i) => takeRows(t) > 0 && <TakesBar key={t.id} id={t.id} top={tops[i] + laneHeight(t)} n={takeRows(t)} wide={wide} />)}
        <div ref={layer} className={['mixlayer', mixer && 'open', far && 'far'].filter(Boolean).join(' ')} style={{ height: rows + foot, minHeight: '100%', transform: `translateX(${mixer ? 0 : away}px)` }} onPointerDown={pull} onClick={e => { if (mixer) e.stopPropagation() }}>
          {p.tracks.map((t, i) => <div key={t.id} className="mixrow" onPointerDownCapture={e => lift(e, t.id)}><Card t={t} n={i + 1} sel={t.id === p.selectedTrack} off={off[i]} tip={i ? null : tip} />{takeRows(t) > 0 && <div style={colorVar(t, off[i])} className={t.id === p.selectedTrack ? 'tk-side sel' : 'tk-side'}><TakeNumbers n={takeRows(t)} />{mixer && <TakesBar id={t.id} top={laneHeight(t)} n={takeRows(t)} inside />}</div>}</div>)}
          <div style={{ position: 'relative', height: foot }}>
            <MixTools />
            <button className="addtrack" aria-label="Create Track" style={{ top: 2 }} onClick={e => { e.stopPropagation(); ui.set({ sheet: 'new' }) }}><Icon name="plus" /></button>
          </div>
        </div>
      </div>
    </div>
    <MoveMark />
    <div className="pullbox" aria-hidden="true"><i /></div>
    {p.sounds && <button className={mixer || tools || auto ? 'fab gone' : 'fab'} inert={mixer || tools || auto} aria-label="Add Sample" style={{ bottom: `calc(var(--bar) + ${chips ? 68 : 16}px)` }} onClick={() => ui.set({ slot: 'addSample' })}><Icon name="addsample" /></button>}
  </div>
}

/** Without its last track, a project asks for a new one. */
export const removeTrack = (id: string) => {
  edit({ tracks: project.get().tracks.filter(t => t.id !== id) })
  const p = project.get()
  if (p.selectedTrack === id) project.set({ selectedTrack: p.tracks.at(-1)?.id ?? null, selectedRegion: null })
  if (!p.tracks.length) ui.set({ mixer: false, sheet: 'new' })
}
