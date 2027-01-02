// The Create page, and the bar at the bottom of the pages outside the Studio. LabBand has no Home and no Feed: no service brings posts.
import { NewVersion } from './NewVersion'
import { UpdateCard } from './Update'
import { useSyncExternalStore, type CSSProperties } from 'react'
import { Badge, BugButton, Icon, type IconName } from '../ui'
import { Cover } from './Crop'
import { ui } from '../store'
import { library, newProject, openSaved } from '../keep'
import type { SlotId } from '../routes'
import { newVoice } from './tracks'
import { locale, own } from '../lang'

type Tool = [string, IconName, SlotId, string, string, ('AI' | 'BETA')?]
const TOOLS: Tool[] = [
  ['Mastering', 'sliders', 'mastering', '--track-3', 'Produce'], ['Splitter', 'splitter', 'splitter', '--brand', 'Practice', 'AI'],
  ['AudioStretch', 'stretch', 'audioStretch', '--track-2', 'Practice'], ['Palette', 'palette', 'palette', '--pink', 'Compose'],
  ['SongStarter', 'dice', 'songStarter', '--track-7', 'Compose', 'AI'], ['Tuner', 'tuner', 'tuner', '--track-4', 'Practice'],
  ['Metronome', 'metronome', 'metronomeTool', '--track-5', 'Practice'], ['VoiceTrainer', 'trainer', 'voiceTrainer', '--track-3', 'Practice', 'BETA'],
  ['Video Mix', 'video', 'videoMix', '--pink', 'Produce'],
]
const COLS = [16, 108, 201, 293], WIDTHS = [92, 93, 92, 93]
/** x in the 402 px wide design, scaled to the real width. */
const x = (n: number) => `${(n / 402) * 100}%`

const NAV: [string, IconName, SlotId | null][] = [['Sounds', 'beats', 'sounds'], ['Create', 'plus', null], ['Library', 'library', 'library']]
export function Nav({ on }: { on: string }) {
  return <nav className="nav">
    {NAV.map(([label, icon, slot], i) => <button key={label} className="abs" aria-label={label} aria-current={label === on || undefined} style={{ left: x(134 * i), width: x(134) }} onClick={() => { if (label !== on) ui.set({ slot, screen: 'create', panel: null }) }}>
      <span className={label === on ? 'on' : ''}>{slot ? <Icon name={icon} size={28} stroke={1.8} /> : <i className={label === on ? 'plus' : 'plus far'}><Icon name="plus" size={20} /></i>}</span></button>)}
  </nav>
}

export const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000), days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5)
  return m < 1 ? 'Just now' : m < 60 ? `${m}m ago` : m < 1440 && !days ? `${Math.floor(m / 60)}h ago` : days < 7 ? `${Math.max(1, days)}d ago` : new Date(t).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
}
const day = (t: number) => { const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : ago(t) }

export function Create() {
  const createFilter = ui.use(u => u.createFilter), recent = useSyncExternalStore(library.on, library.get).slice(0, 5)
  const tools = TOOLS.filter(t => createFilter === 'All' || t[4] === createFilter), shift = recent.length ? 119 : 0
  const tile = (label: string, icon: IconName, left: number, top: number, width: number, run: () => void, main = false) =>
    <button className={main ? 'abs tile main' : 'abs tile'} style={{ left: x(left), width: x(width), top, height: 83 }} onClick={run}>
      <span style={{ marginTop: -3, color: main ? 'var(--brand)' : undefined, display: 'flex' }}><Icon name={icon} size={28} stroke={1.8} /></span>
      <span className="t" style={{ marginTop: 8 }}>{label}</span>
    </button>
  const card = (top: number, height: number): CSSProperties => ({ top, height })
  return <div className="page light bar24 create" data-top="card">
    <div className="scroll">
      <div style={{ position: 'relative', height: 740 + shift }}>
        <section style={{ ...card(-400, 480), borderRadius: 0 }} />
        <span className="t abs" style={{ left: 16, top: 37, fontSize: 22, lineHeight: '30px', fontWeight: 620 }}>Create</span>
        <BugButton />
        <section style={card(89, 209)} />
        {tile('Start New Project', 'lines', 16, 104, 370, () => { newProject(); ui.set({ sheet: 'new' }) }, true)}
        {tile('Import File', 'import', 16, 199, 179, () => { newProject(); ui.set({ slot: 'import' }) })}
        {tile('Record Audio', 'mic', 207, 199, 179, () => { newProject(); newVoice() })}
        {recent.length > 0 && <>
          <section style={card(306, 111)} />
          <span className="t abs" style={{ left: 16, top: 322, fontSize: 16, lineHeight: '22px', fontWeight: 620 }}>Recent Projects</span>
          <div className="recent">
            {recent.map(p => <button key={p.id} aria-label={own(p.name)} onClick={() => openSaved(p.id)}>
              <Cover p={p} /><span><span className="t">{own(p.name)}</span><small>{day(p.date)}</small></span></button>)}
            <button aria-label="Library" className="more" onClick={() => ui.set({ slot: 'library' })}><span className="t">Library</span><Icon name="chevron" size={16} /></button>
          </div>
        </>}
        <section style={card(306 + shift, 426)} />
        <span className="t abs" style={{ left: 16, top: 322 + shift, width: x(370), fontSize: 16, lineHeight: '22px', fontWeight: 620 }}>Tools</span>
        {/* A row, not fixed places: with large text of the phone each filter gets the width of its word. */}
        <div className="abs" style={{ left: x(16), right: x(16), top: 348 + shift, height: 48, display: 'flex', gap: x(7) }}>{['All', 'Practice', 'Compose', 'Produce'].map(label =>
          <button key={label} className="filter" aria-pressed={createFilter === label} style={{ flex: '1 1 0' }} onClick={() => ui.set({ createFilter: label })}>
            <span className="f"><span className="t">{label}</span></span></button>)}</div>
        {tools.map(([label, icon, slot, color, , badge], i) =>
          <button key={label} aria-label={label} className="abs" style={{ left: x(COLS[i % 4]), width: x(WIDTHS[i % 4]), top: 411 + shift + Math.floor(i / 4) * 102, height: 94, justifyContent: 'flex-start' }} onClick={() => ui.set({ slot })}>
            <span className="tool62" style={{ color: `var(${color})` }}><Icon name={icon} size={38} stroke={1.7} /></span>
            {badge && <span className="abs" style={{ right: 'max(16px, 50% - 27px)', top: 0 }}><Badge kind={badge} /></span>}
            {/* With large text of the phone VoiceTrainer would touch Metronome, so it may go on two lines. */}
            <span className="t" style={{ position: 'absolute', top: 78, fontSize: 12, lineHeight: '16px', fontWeight: 620, ...label === 'VoiceTrainer' && { width: '100%', whiteSpace: 'normal' } }}>{label === 'VoiceTrainer' ? 'Voice\u200bTrainer' : label}</span>
          </button>)}
      </div>
      <UpdateCard />
    </div>
    <NewVersion />
    <Nav on="Create" />
  </div>
}
