// Tools of the selected region: the bar next to it, its menus, and the panels at the bottom.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon, Pop, Sheet, Solid, type IconName } from '../../ui'
import type { SlotProps } from '../../routes'
import { still, useBack } from '../../feel'
import { dropTakes, reach, barSeconds, clock, loopSeconds, editRegions, edit, freshId, carve, placeRegion, play, project, removeRegion, splitRegion, stop, ui, useClock, type Region, type Track } from '../../store'
import { laneHeight, rowSize } from '../../screens/Arrange'
import { moving, picked, usePps } from '../../screens/Timeline'
import { LETTERS, newPad, openPattern, sampler, setPad } from '../beats/song'
import { bx } from '../beats/state'
import { engine } from '../../engine'
import { say } from '../../device'
import { toNotes } from '../voice/ai'
import { openEditor } from '../../screens/tracks'
import { Range, T, at } from './common'
import { own } from '../../lang'
import { jobs, merge } from './merge'
import { appBox, useTurned, useWide } from '../../wide'

const set = (panel: string | null) => ui.set({ panel })

/** Each region sounds `v` times. The copies cut the regions that they cover. */
const repeat = (all: string[], v: number) => {
  const p = project.get(), bar = barSeconds(p)
  edit({ tracks: p.tracks.map(t => {
    const mine = t.regions.filter(q => all.includes(q.id)).map(q => ({ ...q, loop: v > 0 ? v * q.dur / bar : v || undefined }))
    return mine.length ? { ...t, regions: [...mine.reduce((l, m) => carve(l, m.start, m.start + reach(p, m)), t.regions.filter(q => !all.includes(q.id))), ...mine] } : t
  }) })
}

function Panel({ r, kind, close }: { r: Region; kind: string; close: () => void }) {
  const all = picked(), editRegion = (_: string, patch: Partial<Region>) => editRegions(all, patch)
  const playing = project.use(p => p.transport === 'playing'), wide = useWide()
  useBack(close)
  const n = (v: number, unit: string, digits = 0) => `${v > 0 ? '+' : v < 0 ? '' : '±'}${v.toFixed(digits)} ${unit}`
  const middle = { left: '50%', transform: 'translateX(-50%)' }
  const value = (top: number, text: string) => <span className="t" style={at(0, top, { ...middle, color: 'var(--muted)' })}>{text}</span>
  const height = kind === 'timestretch' ? 50 : kind === 'loop' ? 92 : kind === 'fade' ? 77 : 111
  const title = kind[0].toUpperCase() + kind.slice(1)
  const rowY = kind === 'timestretch' ? 1 : height - 42, tall = kind === 'timestretch' ? 48 : 42
  const slider = { position: 'absolute' as const, left: 22, right: 22, top: 47 }
  // "4" = the region sounds four times. The tile "Unloop" is there only for a region that had a loop when the tool opened.
  const [looped] = useState(!!r.loop), times = !r.loop ? null : r.loop < 0 ? -1 : Math.round(loopSeconds(project.get(), r) / r.dur * 100) / 100
  const gain = r.gain ?? 0, semi = r.transpose ?? 0, speed = r.speed ?? 1
  // Shift moves the regions themselves. It counts from the place where they were when the tool opened, and bar 1 is the border.
  const [places] = useState(() => new Map(project.get().tracks.flatMap(t => t.regions).filter(q => all.includes(q.id)).map(q => [q.id, q.start])))
  const [moved, setMoved] = useState(0), placed = (id: string, ms: number) => Math.max(0, places.get(id)! + ms / 1000)
  // Undo puts the region back without the slider.
  const shift = !places.has(r.id) || Math.abs(placed(r.id, moved) - r.start) < .0005 ? moved : Math.round((r.start - places.get(r.id)!) * 1000)
  const shiftAll = (ms: number) => { setMoved(ms); edit({ tracks: project.get().tracks.map(t => t.regions.some(q => places.has(q.id)) ? { ...t, regions: t.regions.map(q => places.has(q.id) ? { ...q, start: placed(q.id, ms) } : q) } : t) }) }
  return <>
    {kind === 'timestretch' && <span className="ed-tip" style={at(227, 311, { ...(wide ? { left: undefined, width: 168, top: undefined, bottom: 55 } : {}), right: 16, height: 36, textAlign: 'center', padding: 0 })}>Drag to adjust speed</span>}
    <div className="ed-panel" style={{ height }}>
      {kind === 'gain' && <>{value(15, gain ? n(gain, 'dB', 1) : '+0.0 dB')}<Range label="Gain" values={[(gain + 24) / 48]} from={0} style={slider} onChange={([v]) => editRegion(r.id, { gain: Math.round((v * 48 - 24) * 10) / 10 })} /></>}
      {kind === 'transpose' && <>{value(15, n(semi, 'Semitones'))}<Range label="Transpose" ticks values={[(semi + 12) / 24]} style={slider} onChange={([v]) => editRegion(r.id, { transpose: Math.round(v * 24 - 12) || undefined })} /></>}
      {kind === 'shift' && <>{value(15, n(shift, 'ms'))}<Range label="Shift" values={[(shift + 300) / 600]} from={.5} style={slider} onChange={([v]) => shiftAll(Math.round(v * 600 - 300))} /></>}
      {kind === 'fade' && <Range label="Fade" from="pair" values={[(r.fadeIn ?? 0) / r.dur, 1 - (r.fadeOut ?? 0) / r.dur]} style={{ position: 'absolute', left: 22, right: 22, top: 13 }} onChange={([a, b]) => editRegion(r.id, { fadeIn: a * r.dur, fadeOut: (1 - b) * r.dur })} />}
      {kind === 'loop' && <div style={at(8, 7, { right: 8, height: 48, borderRadius: 8, background: 'var(--surface-2)', display: 'flex' })}>
        {([...(looped ? [['Unloop', 0, 'unloop']] : []), ['4', 4], ['8', 8], ['16', 16], ['Loop Until Next', -1, 'next']] as [string, number, IconName?][]).map(([label, v, icon]) =>
          <button key={label} aria-pressed={times === v} style={{ flex: 1, borderRight: '1px solid var(--bg)', background: times === v ? 'var(--text)' : 'none', color: times === v ? 'var(--ink)' : undefined }} onClick={() => repeat(all, v)}>
            {icon ? <span aria-label={label} style={{ display: 'flex' }}><Icon name={icon} /></span> : <span className="t">{label}</span>}</button>)}
      </div>}
      <button aria-label={playing ? 'Pause' : 'Play'} style={at(2, rowY, { width: 48, height: kind === 'loop' ? 0 : tall, overflow: 'hidden', visibility: kind === 'loop' ? 'hidden' : 'visible' })} onClick={() => playing ? stop() : play()}><Solid name={playing ? 'pause' : 'play'} size={22} /></button>
      {kind === 'timestretch' && <button style={at(54, rowY + (wide ? 9 : 15), { height: wide ? 31 : 19 })} onClick={() => editRegion(r.id, { speed: 1, dur: r.dur * speed })}><span className="t">{`${speed.toFixed(2)}x`}</span></button>}
      <span className="t" style={at(0, rowY + 15, { ...middle, pointerEvents: 'none' })}>{title}</span>
      <button aria-label="Done" style={{ position: 'absolute', right: 2, top: rowY, width: 48, height: tall }} onClick={close}><Icon name="check" size={20} /></button>
    </div>
  </>
}

function OnBack({ run }: { run: () => void }) { useBack(run); return null }
/** Work on a sound: the page is dark, and nothing on it works. */
const Busy = ({ text, part }: { text: string; part?: number }) => <div className="ed-busy">{part !== undefined && <OnBack run={() => {}} />}<T x={12} y={16} style={{ top: 'calc(var(--st) + 16px)' }}>{text}</T><i style={at(0, 0, { top: 'calc(var(--st) + 52px)', width: part ? `${part * 100}%` : 20, minWidth: 20, height: 3, background: 'var(--text)' })} /></div>
/** Width of the menu. */
const MENU = 235
/** Keeps the bar next to its region while the song or the list scrolls. The page of one track has one row at a fixed place. */
function useBeside(r: Region | undefined, row: number, tall: number, width: number) {
  const ref = useRef<HTMLDivElement>(null), px = usePps()
  useLayoutEffect(() => {
    const list = document.querySelector<HTMLElement>('.lanes')
    if (!r || !list) return
    const page = document.querySelector<HTMLElement>('.tv .region.sel')
    const put = () => {
      const node = ref.current, app = appBox(), wide = app.width
      if (!node) return
      if (page) tall = page.offsetHeight
      const a = wide / 2 + (r.start - clock.get()) * px, b = a + loopSeconds(project.get(), r) * px, top = page ? page.getBoundingClientRect().top - app.top : 80 + row - list.scrollTop, above = top - 47 >= 88
      const left = Math.min(wide - 16 - width, Math.max(16, (Math.max(0, a) + Math.min(wide, b)) / 2 - width / 2))
      node.style.left = `${left}px`
      // The menu can be wider than a short bar. At the left edge it goes to the right, so that all of it is on the screen.
      node.style.setProperty('--menu', `${Math.min(0, left + width - MENU - 16)}px`)
      node.style.top = `${above ? top - 47 : top + tall + 7}px`
      // On a phone on its side, the menu ends 8 px over the lowest bar and scrolls. Low on the screen it goes up over the bar of the region.
      const y = above ? top - 47 : top + tall + 7, end = appBox().height - 48
      node.style.setProperty('--at', `${Math.min(48, end - 120 - y)}px`)
      node.style.setProperty('--room', `${end - y - Math.min(48, end - 120 - y)}px`)
      node.style.visibility = b < 56 || a > wide || top + tall < 80 ? 'hidden' : ''
    }
    put()
    const off = clock.on(put)
    list.addEventListener('scroll', put)
    return () => { off(); list.removeEventListener('scroll', put) }
  }) // after every draw: the bar goes away during a drag and comes back as a new element
  return ref
}

/** Regions with sound: no notes and no drum pattern. */
const isSound = (r: Region) => !r.notes && r.pattern === undefined
/** One undo step for many regions that change in their own way. */
const change = (list: Region[], f: (r: Region) => Partial<Region>) => { const ids = list.map(r => r.id); edit({ tracks: project.get().tracks.map(t => t.regions.some(r => ids.includes(r.id)) ? { ...t, regions: t.regions.map(r => ids.includes(r.id) ? { ...r, ...f(r) } : r) } : t) }) }
/** The loudest place of each region goes to just under the limit. */
async function normalize(list: Region[]) {
  const gains = new Map<string, number>()
  let silent = false
  for (const r of list) {
    const peaks = r.clip && await engine.peaks(r.clip).catch(e => { ui.set({ toast: say(e) }); return null })
    if (!peaks) continue
    const from = (r.offset ?? 0) * peaks.rate, top = Math.max(0, ...peaks.values.slice(Math.floor(from), Math.ceil(from + r.dur * (r.speed ?? 1) * peaks.rate))) / 255
    if (top < .004) silent = true
    else gains.set(r.id, Math.round(Math.min(24, 20 * Math.log10(.95 / top)) * 10) / 10)
  }
  if (gains.size) change(list.filter(r => gains.has(r.id)), r => ({ gain: gains.get(r.id) }))
  else if (silent) ui.set({ toast: 'This region is silent' })
}

/** The chosen regions with sound. */
const sounds = () => { const ids = picked(); return project.get().tracks.flatMap(t => t.regions).filter(r => ids.includes(r.id) && isSound(r)) }

export function RegionTools({ close }: SlotProps) {
  const p = project.use(s => ({ tracks: s.tracks, selectedRegion: s.selectedRegion })), { panel, clip, pasteAt, mixer, screen, page } = ui.use(u => ({ panel: u.panel, clip: u.clip, pasteAt: u.pasteAt, mixer: u.mixer, screen: u.screen, page: !!u.trackView }))
  const i = p.tracks.findIndex(t => t.regions.some(r => r.id === p.selectedRegion)), t: Track | undefined = p.tracks[i], r = t?.regions.find(r => r.id === p.selectedRegion)
  const dragged = moving.use(m => m.id !== null)
  const paste = panel === 'paste' && pasteAt
  const gone = mixer || screen !== 'studio' || !r && !paste && panel !== 'denoise'
  useEffect(() => { if (gone) close() }, [gone, close])
  useEffect(() => {
    if (panel !== 'denoise' || !r || still()) return
    const h = setTimeout(() => { editRegions(sounds().map(q => q.id), { denoised: true }); close() }, 1500)
    return () => clearTimeout(h)
  }, [panel, r, close])
  /** The part of Merge that is done. null = it does not run. */
  const [part, setPart] = useState<number | null>(null)
  const inside = useClock(s => !!r && s > r.start + .05 && s < r.start + r.dur - .05)
  const busy = project.use(s => s.transport === 'recording' || s.transport === 'countin')
  /** A copy goes in at the playhead. Many copies keep their tracks and their distances. */
  const doPaste = (track: string) => {
    close()
    const many = ui.get().clips, at = clock.get()
    if (!many || many.length < 2) return placeRegion(track, { ...clip!, id: freshId(), start: at })
    const first = Math.min(...many.map(c => c.region.start))
    edit({ tracks: project.get().tracks.map(x => { const mine = many.filter(c => c.track === x.id).map(c => ({ ...c.region, id: freshId(), start: c.region.start - first + at })); return mine.length ? { ...x, regions: [...mine.reduce((l, m) => carve(l, m.start, m.start + reach(project.get(), m)), x.regions), ...mine] } : x }) })
  }
  const also = ui.use(u => u.also.length), many = also > 0, pattern = r?.pattern !== undefined, midi = !pattern && !!r?.notes, samplers = p.tracks.filter(x => x.kind === 'sampler')
  const copy = () => { const ids = picked(); ui.set({ clip: r, clips: project.get().tracks.flatMap(x => x.regions.filter(q => ids.includes(q.id)).map(region => ({ track: x.id, region }))) }); close() }

  type Tool = [string, IconName, () => void]
  const icons: Tool[] = r && t ? [['Delete', 'trash', () => { close(); removeRegion(...picked()) }], ['Copy', 'copy', copy],
    ...(clip && !many ? [['Paste', 'paste', () => doPaste(t.id)]] as Tool[] : []), ...(inside && !many ? [['Slice', 'split', () => {
      const at = clock.get()
      close(); splitRegion(r.id, at)
      // The right part is the selected one.
      project.set({ selectedRegion: project.get().tracks.find(x => x.id === t.id)?.regions.find(q => Math.abs(q.start - at) < .001)?.id ?? r.id })
    }]] as Tool[] : []),
    ...(pattern && !many ? [['Choose Pattern', 'drum', () => ui.set({ slot: 'choosePattern', panel: null })]] as Tool[] : []),
    // The first tap makes a loop at once: the region sounds two times.
    ['Loop', 'loop', () => { if (!r!.loop) repeat(picked(), 2); set('loop') }],
    ...((pattern || midi) && !many ? [['Midi Editor', 'notes', () => { if (pattern) return openPattern(t, r.pattern!); bx.set({ mode: 'midi', pop: '' }); openEditor(t) }]] as Tool[] : []),
    ...(!pattern && !midi && !many ? [['AI Tools', 'ai', () => set('ai')]] as Tool[] : []),
    ...(!pattern && !many && samplers.length ? [['Add to Sampler', 'addsample', () => ui.set({ slot: 'toSampler', panel: null })]] as Tool[] : [])] : []
  const letter = icons.findIndex(i => i[0] === 'Choose Pattern'), xOf = (k: number) => 8 + k * 40 + (letter >= 0 && k > letter ? 13 : 0)
  const bar = icons.length * 40 + 8 + (letter >= 0 ? 13 : 0), all = bar + 55
  const row = p.tracks.slice(0, Math.max(0, i)).reduce((h, x) => h + rowSize(x), 0)
  const place = useBeside(r, row, t ? laneHeight(t) : 84, all), wide = useWide(), open = panel === 'menu' || panel === 'ai'
  useTurned(() => { if (open) set(null) })
  if (gone || busy || dragged) return null
  if (paste) {
    const drums = p.tracks.find(x => x.id === pasteAt.track)?.kind === 'drums', both = clip && pasteAt.track, w = page ? both ? 96 : 56 : both ? 90 : 50, left = Math.min(appBox().width - 16 - w, Math.max(16, pasteAt.x - (page ? w / 2 : 33))), side = page ? 8 : 5
    return <div className="ed"><Pop onClose={close} className="ed-bar" origin="center" style={{ left, top: page ? pasteAt.y : pasteAt.y + 56 - 20, width: w, height: 40 }}>
      {clip && pasteAt.track && <button aria-label="Paste" style={{ left: side, top: 0 }} onClick={() => doPaste(pasteAt.track!)}><Icon name="paste" size={20} /></button>}
      <button aria-label={drums ? 'Insert Pattern' : 'Add Sample'} style={{ right: side, top: 0 }} onClick={() => ui.set({ slot: drums ? 'insertPattern' : 'addSample', panel: null })}><Icon name={drums ? 'drum' : 'addsample'} size={20} /></button>
    </Pop></div>
  }
  if (!r || !t) return null
  if (panel === 'denoise') return <Busy text="Removing noise..." />
  if (panel && !['menu', 'ai', 'toolbar'].includes(panel)) return <div className="ed"><Panel r={r} kind={panel} close={close} /></div>

  type Item = [string, IconName, () => void, boolean?]
  const items: Item[] = panel === 'ai'
    ? [['Voice Cleaner', 'cleaner', () => ui.set({ slot: 'voiceCleaner', panel: null }), true], ['Voice Changer', 'changer', () => ui.set({ slot: 'voiceChanger', panel: null }), true], ['Harmonizer', 'mic', () => ui.set({ slot: 'harmonizer', panel: null }), true], ['Splitter', 'splitter', () => ui.set({ slot: 'splitRegion', panel: null }), true], ['Audio-to-MIDI', 'retune', () => { close(); toNotes(t.id) }], ['Similar Sounds', 'wave', () => { bx.set({ like: { label: t.name, clip: r.clip, seconds: r.dur, region: true }, mine: '' }); ui.set({ slot: 'sounds', panel: null }) }, true]]
    : [['Gain', 'speaker', () => set('gain'), true], ['Normalize', 'normalize', () => { close(); normalize(sounds()) }], ['Transpose', 'transpose', () => set('transpose'), true], ['Timestretch', 'stretch', () => set('timestretch'), true], ['Shift', 'shift', () => set('shift'), true], ['Fade', 'fade', () => set('fade'), true], ['Denoise', 'wand', () => set('denoise')], ['Reverse', 'reverse', () => { change(sounds(), q => ({ reversed: !q.reversed })); close() }]]
  const takes = panel === 'menu' && !!r.takes && !many
  if (takes) items.splice(6, 0, ['Remove Takes', 'trash', () => { close(); dropTakes(r.id) }])
  if (panel === 'menu' && (many || pattern || midi)) { const all = many && sounds().length > 0; items.splice(0, items.length, ...items.filter(([label]) => label === 'Shift' || all && ['Normalize', 'Denoise', 'Reverse'].includes(label))) }
  // Like in BandLab: a command that has no work does not show.
  if (panel === 'menu' && jobs(project.get(), picked()).length) items.push(['Merge', 'merge', () => { setPart(0); merge(picked(), setPart).catch(e => ui.set({ toast: say(e) })).finally(close) }])
  return <>{part !== null && <Busy text="Merging..." part={part} />}<div className="ed">
    {open && <><OnBack run={() => set(null)} /><div className="cover" onClick={() => { if (page) { close(); project.set({ selectedRegion: null }) } else set(null) }} /></>}
    <div ref={place} className="ed-beside" style={{ width: all }}>
      {panel !== 'ai' && !((wide || page) && open) && <div className="ed-bar" style={{ left: 0, top: 0, width: bar }}>
        {icons.map(([label, icon, run], k) => <button key={label} style={{ left: xOf(k), width: k === letter ? 53 : 40 }} onClick={run}><span aria-label={label} style={{ display: 'flex', padding: 2, gap: 4, alignItems: 'center' }}><Icon name={icon} size={20} />{k === letter && <span className="t" style={{ fontWeight: 620 }}>{LETTERS[r.pattern!]}</span>}</span></button>)}
      </div>}
      <div className="ed-bar" style={{ right: 0, top: 0, width: 40 }}><button aria-label={open ? 'Less' : 'View More'} onClick={() => set(open ? null : 'menu')}><Icon name={open ? 'up' : 'dots'} size={20} /></button></div>
      {open && <div className="ed-pop" role="menu" style={{ right: 'var(--menu)', top: wide ? 'var(--at)' : 48, width: MENU }}>
        {items.map(([label, icon, run, more], k) => <button key={label} role="menuitem" className={panel === 'menu' && k > 0 && ['Remove Takes', 'Denoise', 'Merge'].includes(label) ? 'sep' : ''} onClick={run}>
          <Icon name={icon} size={24} /><span className="t">{label}</span>{more && <Icon name="chevron" size={16} />}</button>)}
      </div>}
    </div>
  </div></>
}

/** "Add to Sampler": the sound of the region goes on the next free pad. */
export function ToSampler({ close }: SlotProps) {
  const p = project.use(s => ({ tracks: s.tracks, selectedRegion: s.selectedRegion })), r = p.tracks.flatMap(t => t.regions).find(r => r.id === p.selectedRegion), list = p.tracks.filter(t => t.kind === 'sampler')
  const put = (t: Track) => {
    close()
    const free = sampler(t).pads.findIndex(x => !x)
    if (!r?.clip) return ui.set({ toast: 'Export the track as audio first' })
    if (free < 0) return ui.set({ toast: 'No free pads' })
    const len = r.len ?? r.dur, a = (r.offset ?? 0) / len
    setPad(t, free, newPad(p.tracks.find(x => x.regions.includes(r))!.name, { clip: r.clip, start: a, end: Math.min(1, a + r.dur * (r.speed ?? 1) / len), reversed: r.reversed }))
    bx.reset({ pad: free }); openEditor(t)
  }
  return <Sheet top={714 - (list.length - 1) * 48} onClose={close}>
    <span className="sheet-title" style={{ top: 14, fontSize: 16, fontWeight: 600 }}>Add to Sampler</span>
    <p style={at(0, 38, { right: 0, margin: 0, textAlign: 'center', color: 'var(--muted)', lineHeight: '20px' })}>Select the sampler track to use region as a pad.</p>
    <div className="bx-patlist" style={{ top: 79 }}>{list.map(t => <button key={t.id} onClick={() => put(t)}><Icon name="wave" size={20} /><span className="t">{own(t.name)}</span></button>)}</div>
  </Sheet>
}
