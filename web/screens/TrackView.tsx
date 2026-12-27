// The editor of a voice track: a big waveform and the voice tools.
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon, Pop, type IconName } from '../ui'
import { project, ui, type Track } from '../store'
import type { SlotId } from '../routes'
import { toNotes } from '../packs/voice/ai'
import { showTakes } from './Takes'
import { silent } from '../rules'
import { Card, TrackIcon } from './Mixer'
import { Panel, closePanel } from './Panel'
import { LiveTake, Waveform, colorVar, dragRegion, regionLabel, timeline, usePps, useSong, useWindow } from './Timeline'
import { own } from '../lang'
import { useTurned, useWide } from '../wide'

const CHIPS: { label: string; icon: IconName; slot: SlotId; left: number; width: number }[] = [
  { label: 'Retune', icon: 'retune', slot: 'retune', left: 10, width: 98 },
  { label: 'Voice Cleaner', icon: 'cleaner', slot: 'voiceCleaner', left: 165, width: 142 },
  { label: 'Voice Changer', icon: 'changer', slot: 'voiceChanger', left: 315, width: 142 },
]

/** On a phone on its side, the voice tools stand in the row of the name: a menu for the AI tools, and Retune. */
function SideTools({ t }: { t: Track }) {
  const [open, setOpen] = useState(false), off = project.use(p => p.transport !== 'stopped')
  useTurned(() => setOpen(false))
  const midi = () => { if (t.regions.length) toNotes(t.id); else ui.set({ toast: 'Record something first' }) }
  const pill = (right: number, minWidth: number) => ({ right, minWidth, paddingInline: minWidth > 40 ? 12 : 0, top: 28, height: 31, fontWeight: 620, letterSpacing: 0, opacity: off ? .3 : 1 })
  if (t.kind !== 'voice') return <button className="chip abs" style={pill(58, 148)} disabled={off} onClick={midi}><Icon name="retune" size={16} /><span className="t">Audio-to-MIDI</span></button>
  const list: [string, IconName, () => void][] = [['Voice Cleaner', 'cleaner', () => ui.set({ slot: 'voiceCleaner' })], ['Voice Changer', 'changer', () => ui.set({ slot: 'voiceChanger' })], ['Audio-to-MIDI', 'retune', midi]]
  return <>
    <button className={open ? 'chip abs on' : 'chip abs'} style={pill(215, 123)} aria-label="AI Tools" disabled={off} onClick={() => setOpen(true)}><Icon name="ai" size={18} /><span className="t">AI Tools</span><Icon name={open ? 'up' : 'down'} size={16} /></button>
    <button className="chip abs" style={pill(99, 98)} disabled={off} onClick={() => ui.set({ slot: 'retune' })}><Icon name="retune" size={16} /><span className="t">Retune</span></button>
    <button className="chip abs" aria-label="About Retune" style={{ ...pill(58, 31), color: 'var(--muted)' }} onClick={() => ui.set({ slot: 'retuneHelp' })}><Icon name="info" size={16} /></button>
    {open && createPortal(<Pop onClose={() => setOpen(false)} className="menu sidetools" style={{ right: 215, top: 149 }}>
      {list.map(([label, icon, run]) => <button key={label} role="menuitem" onClick={() => { setOpen(false); run() }}><Icon name={icon} size={24} /><span className="t">{label}</span></button>)}
    </Pop>, document.querySelector('.app')!)}
  </>
}

function Song({ t }: { t: Track }) {
  const sel = project.use(p => p.selectedRegion), idle = project.use(p => p.transport !== 'recording' && p.transport !== 'countin'), px = usePps(), ref = useRef<HTMLDivElement>(null), [a, b] = useWindow(px), wide = useWide()
  useSong(ref, px)
  return <div className="area" {...timeline} onClick={() => project.set({ selectedRegion: null })}>
    <div ref={ref} className="song">
      <i className="mid" />
      {t.regions.filter(r => (r.start + r.dur) * px > a && r.start * px < b).map(r => <div key={r.id}>
        <button className={r.id === sel ? 'region sel' : 'region'} aria-label={regionLabel(project.get(), t, r)} style={{ left: r.start * px, width: r.dur * px }} onPointerDown={e => { if (r.id === sel && idle) dragRegion(e, r.id, 'move') }} onClick={e => { e.stopPropagation(); if (idle) project.set({ selectedRegion: r.id }) }}><span className="wave" style={{ transform: `scale(1, ${10 ** ((r.gain ?? 0) / 20)})` }}><Waveform r={r} px={px} /></span></button>
        {r.id === sel && idle && (['start', 'end'] as const).filter(end => end === 'end' || r.take).map(end => <span key={end} className="handle end" role="button" aria-label={`${end === 'end' ? 'End' : 'Start'} handle, ${regionLabel(project.get(), t, r)}`} style={{ left: (end === 'end' ? r.start + r.dur : r.start) * px - 16, top: wide ? 'calc(51.1% - 16px)' : 'calc(49% - 4px)' }} onPointerDown={e => dragRegion(e, r.id, end)} onClick={e => e.stopPropagation()} />)}
      </div>)}
      <LiveTake track={t.id} style={{}} />
    </div>
    <div className="playhead" style={{ top: 16, bottom: 4 }} />
  </div>
}

export function TrackView({ id }: { id: string }) {
  const t = project.use(p => p.tracks.find(t => t.id === id)), transport = project.use(p => p.transport), n = project.use(p => p.tracks.findIndex(t => t.id === id)), off = project.use(p => { const t = p.tracks.find(t => t.id === id); return !!t && silent(t, p.tracks) })
  const { warning, mini } = ui.use(u => ({ warning: u.warning, mini: u.mini })), sel = project.use(p => p.selectedRegion)
  const busy = transport !== 'stopped' && transport !== 'playing', wide = useWide()
  if (!t) return null
  const takes = t.regions.some(r => r.take && r.id === sel)
  return <Panel><div className="tv" style={colorVar(t, off)}>
    <span className="grab" />
    <header>
      <span className="abs" style={{ left: 8, top: 30, color: 'var(--c)', transform: 'scale(1.2)', transformOrigin: '0 0' }}><TrackIcon t={{ kind: t.kind, frozen: false }} /></span>
      <span className="t abs" style={{ left: 40, maxWidth: `calc(100% - ${(takes && !busy ? 220 : 100) + (wide ? 290 : 0)}px)`, top: 34, fontWeight: 620, overflow: 'hidden', textOverflow: 'ellipsis' }}>{own(t.name)}</span>
      {takes && !busy && <><button className="chip abs" style={{ right: wide ? 378 : 80, top: 27, width: 90, fontWeight: 620 }} onClick={() => { closePanel(); showTakes(t.id, true) }}><Icon name="lines" size={16} /><span className="t">Takes</span></button>
        <button className="abs" aria-label="Info" style={{ right: wide ? 346 : 48, top: 30, width: 26, height: 26, borderRadius: 13, background: 'var(--surface-2)' }} onClick={() => ui.set({ slot: 'takes' })}><Icon name="info" size={16} /></button></>}
      {wide && <SideTools t={t} />}
      <button className="abs" aria-label="Close" style={{ left: 'calc(100% - 51px)', top: 19, width: 48, height: 48 }} onClick={closePanel}><Icon name="close" /></button>
    </header>
    <Song t={t} />
    {warning && <div className="warn" style={{ opacity: transport === 'countin' ? .5 : 1 }}>
      <span className="abs" style={{ left: 14, top: wide ? 14 : 39, color: 'var(--muted)' }}><Icon name="warn" size={20} /></span>
      <span className="abs" style={{ left: 48, top: wide ? 5 : 22, width: wide ? 'calc(100% - 130px)' : 250, color: 'var(--muted)' }}>Connect headphones to prevent unwanted audio being recorded from other tracks in your project</span>
      <button className="abs" style={{ right: 16, top: wide ? 6 : 31, height: 36, color: 'var(--link)', fontWeight: 620 }} onClick={() => ui.set({ warning: false })}>Got It</button>
    </div>}
    {wide ? null : t.kind !== 'voice' ? <div className="chips" style={{ opacity: transport !== 'stopped' ? .3 : 1 }}><button className="chip" style={{ left: 8, width: 148 }} disabled={transport !== 'stopped'} onClick={() => t.regions.length ? toNotes(t.id) : ui.set({ toast: 'Record something first' })}><Icon name="retune" size={16} /><span className="t">Audio-to-MIDI</span></button></div> : <div className="chips" style={{ opacity: transport !== 'stopped' ? .3 : 1 }}>
      {CHIPS.map(c => <button key={c.label} className="chip" style={{ left: c.left, width: c.width }} disabled={transport !== 'stopped'} onClick={() => ui.set({ slot: c.slot })}><Icon name={c.icon} size={16} /><span className="t">{c.label}</span></button>)}
      <button className="chip" aria-label="About Retune" style={{ left: 118, top: 6, width: 31, color: 'var(--muted)' }} onClick={() => ui.set({ slot: 'retuneHelp' })}><Icon name="info" size={16} /></button>
    </div>}
    {mini && <MiniMixer t={t} n={n + 1} off={off} />}
  </div></Panel>
}
/** The mixer button inside an editor shows the card of this one track. */
export const MiniMixer = ({ t, n, off }: { t: Track; n: number; off: boolean }) => <div className="mini" onClick={() => ui.set({ mini: false })}><div onClick={e => e.stopPropagation()} style={colorVar(t)}><Card t={{ ...t, collapsed: false }} n={n} sel={false} off={off} /></div></div>
