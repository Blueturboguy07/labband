// Track cards. The mixer and the track icons are one layer: when the mixer is closed, only its icon column shows at the left edge.
import { memo, useEffect, useRef } from 'react'
import { Badge, Icon, Knob, Slider, type IconName } from '../ui'
import { hold } from '../feel'
import { levels } from '../engine'
import { dbFader, dbText, editTrack, faderDb, makeStore, project, ui, type Track } from '../store'
import { GENRES, autoMix } from '../packs/edit/automix'
import { colorVar } from './Timeline'
import { openEditor } from './tracks'

const ICONS: Record<string, IconName> = { voice: 'mic', guitar: 'guitar', bass: 'guitar', drums: 'drum', instrument: 'piano', sampler: 'wave', looper: 'grid' }
export const kindIcon = (kind: string): IconName => ICONS[kind] ?? 'mic'
export const TrackIcon = ({ t }: { t: Pick<Track, 'kind' | 'frozen'> }) => <span aria-label={t.kind} style={{ display: 'flex', position: 'relative' }}>
  <Icon name={kindIcon(t.kind)} size={20} />{t.frozen && <span className="abs" style={{ left: 16, top: -8 }}><Icon name="snow" size={10} /></span>}
</span>

/** Opens the track menu next to the finger or the dots. */
export const openMenu = (id: string, at: { left: number; top: number } | null = null) => ui.set({ menu: id, menuAt: at })
/** First tap selects, second tap opens the editor. A hold on the icon opens the menu under the row. */
export const trackPress = (t: Track, name?: boolean) => ({
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => { if (name) return; const box = e.currentTarget.getBoundingClientRect(), app = e.currentTarget.closest('.app')!.getBoundingClientRect(); hold(e, () => { project.set({ selectedTrack: t.id }); openMenu(t.id, { left: Math.max(0, Math.min(box.left, app.width - 168)), top: box.bottom - app.top }) }) },
  onClick: (e: React.MouseEvent) => { e.stopPropagation(); if (project.get().selectedTrack === t.id) openEditor(t); else project.set({ selectedTrack: t.id, selectedRegion: null }) },
})
export const panText = (pan: number) => Math.abs(pan - .5) < .005 ? 'C' : `${Math.round(Math.abs(pan - .5) * 200)}% ${pan < .5 ? 'L' : 'R'}`

export const Card = memo(function Card({ t, n, sel, off, tip }: { t: Track; n: number; sel: boolean; off: boolean; tip?: 'vol' | 'pan' | null }) {
  return <div className={['tcard', off && 'off', t.collapsed && 'collapsed', sel && 'sel'].filter(Boolean).join(' ')} style={colorVar(t)} onClick={() => project.set({ selectedTrack: t.id })}>
    <div className="body">
      <span className="num t" style={{ display: 'flex', justifyContent: 'center', top: t.collapsed ? -1 : -7, height: t.collapsed ? 26 : 48, paddingTop: t.collapsed ? 3 : 9, width: 39, left: -9 }}>{n}</span>
      <button className="name" style={{ top: t.collapsed ? 6 : 8, width: t.fx ? 113 : 148 }} onClick={() => ui.set({ rename: t.id })}><span className="t">{t.name}</span></button>
      <button className="chip" style={t.fx ? { left: 'calc(100% - 199px)', width: 71, top: 7 } : { left: 'calc(100% - 164px)', width: 36, top: 7 }} onClick={() => { project.set({ selectedTrack: t.id }); ui.set({ slot: 'fx' }) }}>
        <i>{t.fx ? 'FX\u00a0' : '+FX'}</i>{t.fx && <span className="t">{t.fx}</span>}</button>
      <span className="chip abs" style={{ left: 'calc(100% - 114px)', width: 65, top: 7 }}><b className={t.muted ? 'on' : ''} /><b className={t.solo ? 'on' : ''} /></span>
      <button className="ms" style={{ left: 'calc(100% - 122px)', width: 33, top: -1, paddingLeft: 17 }} aria-label="M" aria-pressed={t.muted} onClick={() => editTrack(t.id, { muted: !t.muted })}><span className="t">M</span></button>
      <button className="ms" style={{ left: 'calc(100% - 89px)', width: 44, top: -1, paddingLeft: 4 }} aria-label="S" aria-pressed={t.solo} onClick={() => editTrack(t.id, { solo: !t.solo })}><span className="t">S</span></button>
      <button className="more" style={{ left: 'calc(100% - 45px)', top: t.collapsed ? -1 : 2 }} onClick={e => { e.stopPropagation(); openMenu(t.id) }}><span aria-label="View More" style={{ display: 'flex', marginRight: 1, marginTop: -1 }}><Icon name="dots" size={24} /></span></button>
      {!t.collapsed && <>
        <Slider label="Volume" value={t.vol} onChange={vol => editTrack(t.id, { vol })} tip={dbText(faderDb(t.vol))} showTip={tip === 'vol'} style={{ position: 'absolute', left: 30, width: 'calc(100% - 128px)', top: 44 }} />
        <span style={{ position: 'absolute', left: 'calc(100% - 41px)', top: 44 }}><Knob label="Pan" value={t.pan} tip={panText(t.pan)} showTip={tip === 'pan'} onChange={pan => editTrack(t.id, { pan })} /></span>
        <span className="t lr" style={{ left: 'calc(100% - 46px)' }}>L</span><span className="t lr" style={{ left: 'calc(100% - 16px)' }}>R</span>
      </>}
    </div>
    <button className="side" {...trackPress(t)}><TrackIcon t={t} />{t.fx && <span className="fxmark">FX</span>}{!t.collapsed && !!(t.auto?.volume?.length || t.auto?.pan?.length) && <span className="automark"><Icon name="auto" size={16} /></span>}</button>
  </div>
})

/** Two thin bars of the output level. They move by themselves while the mixer is open. */
function Meter() {
  const l = useRef<HTMLElement>(null), r = useRef<HTMLElement>(null), run = project.use(p => p.transport !== 'stopped')
  useEffect(() => {
    let frame = 0, a = 0, b = 0
    const show = () => {
      a = Math.max(levels.left, a - .03); b = Math.max(levels.right, b - .03)
      for (const [e, v] of [[l, a], [r, b]] as const) if (e.current) e.current.style.transform = `scaleX(${Math.min(1, v > .0005 ? dbFader(20 * Math.log10(v)) * .92 : 0)})`
      if (run || a > 0 || b > 0) frame = requestAnimationFrame(show)
    }
    show()
    return () => cancelAnimationFrame(frame)
  }, [run])
  return <div className="meter"><i /><i /><b ref={l} /><b ref={r} /></div>
}

/** The genres of AutoMix show under its name. The strips below move down. */
export const mixMenu = makeStore({ open: false })
export const MIX_ROW = 26
export function MixTools() {
  const p = project.use(s => ({ master: s.master, mastering: s.mastering })), open = mixMenu.use(s => s.open), more = open ? MIX_ROW : 0
  return <>
    <div className="strip automix" style={{ top: 2, height: 52 + more }}>
      <button aria-expanded={open} aria-label="AutoMix" onClick={() => mixMenu.set({ open: !open })}>
        <span className="abs" style={{ left: 12, top: 16 }}><Icon name="automix" size={20} /></span>
        <span className="t" style={{ left: 44, top: 17, fontWeight: 500 }}>AutoMix</span><span className="abs" style={{ left: 112, top: 18 }}><Badge kind="AI" /></span>
        <span className="abs" style={{ right: 12, top: 18 }}><Icon name={open ? 'up' : 'down'} size={16} /></span>
      </button>
      {open && <div className="genres" onPointerDown={e => e.stopPropagation()}>{GENRES.map(g => <button key={g.name} onClick={() => autoMix(g)}><Icon name={g.icon} size={14} /><span className="t">{g.name}</span></button>)}</div>}
    </div>
    <button className="strip" style={{ top: 58 + more, height: 48 }} onClick={() => ui.set({ slot: 'studioMastering' })}>
      <span className="abs" style={{ left: 12, top: 12, color: 'var(--muted)' }}><Icon name="sliders" /></span>
      <span className="t" style={{ left: 46, top: 7, fontWeight: 500 }}>Mastering</span>
      <span className="t" style={{ left: 46, top: 26, fontSize: 12, lineHeight: '16px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 2 }}>{p.mastering ?? 'Select preset'}{!p.mastering && <Icon name="chevron" size={12} />}</span>
    </button>
    <div className="strip" style={{ top: 110 + more, height: 48, background: 'var(--surface-1)' }}>
      <span className="abs" style={{ left: 12, top: 14, color: 'var(--muted)' }}><Icon name="speaker" size={20} /></span>
      <Meter />
      <Slider label="Master volume" className="ring" value={p.master} onChange={master => project.set({ master })} tip={dbText(faderDb(p.master), false)} style={{ position: 'absolute', left: 54, right: 87, top: 12 }} />
      <span className="t" style={{ right: 12, width: 50, top: 16, fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>{dbText(faderDb(p.master), false)}</span>
    </div>
  </>
}
