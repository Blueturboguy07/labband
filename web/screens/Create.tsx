// The pages outside the Studio that share the bottom bar: Home, Feed, Create.
import { NewVersion } from './NewVersion'
import { UpdateCard } from './Update'
import { useSyncExternalStore, type CSSProperties } from 'react'
import { Badge, BugButton, Icon, type IconName } from '../ui'
import { Cover } from './Crop'
import { ui } from '../store'
import { library, newProject, openSaved } from '../keep'
import type { SlotId, SlotProps } from '../routes'
import { newVoice } from './tracks'
import { locale, own } from '../lang'

type Tool = [string, IconName, SlotId, string, string, ('AI' | 'BETA' | 'NEW')?]
const TOOLS: Tool[] = [
  ['Mastering', 'sliders', 'mastering', '--track-3', 'Produce'], ['Splitter', 'splitter', 'splitter', '--brand', 'Practice', 'AI'],
  ['AudioStretch', 'stretch', 'audioStretch', '--track-2', 'Practice'], ['Palette', 'palette', 'palette', '--pink', 'Compose'],
  ['SongStarter', 'dice', 'songStarter', '--track-7', 'Compose', 'AI'], ['Tuner', 'tuner', 'tuner', '--track-4', 'Practice'],
  ['Metronome', 'metronome', 'metronomeTool', '--track-5', 'Practice'], ['VoiceTrainer', 'trainer', 'voiceTrainer', '--track-3', 'Practice', 'BETA'],
  ['Video Mix', 'video', 'videoMix', '--pink', 'Produce'], ['AI Video', 'video', 'aiVideo', '--track-3', 'Produce', 'AI'],
  ['Music Quiz', 'game', 'musicQuiz', '--track-7', 'Practice', 'NEW'],
]
const COLS = [16, 108, 201, 293], WIDTHS = [92, 93, 92, 93]
/** x in the 402 px wide design, scaled to the real width. */
const x = (n: number) => `${(n / 402) * 100}%`

const NAV: [string, IconName, SlotId | null, number][] = [['Home', 'home', 'home', 0], ['Feed', 'feed', 'feed', 81], ['Create', 'plus', null, 161], ['Sounds', 'beats', 'sounds', 241], ['Library', 'library', 'library', 322]]
export function Nav({ on, dark }: { on: string; dark?: boolean }) {
  return <nav className={dark ? 'nav dark' : 'nav'}>
    {NAV.map(([label, icon, slot, left]) => <button key={label} className="abs" aria-label={label} aria-current={label === on || undefined} style={{ left: x(left), width: x(label === 'Create' || label === 'Feed' ? 80 : 81) }} onClick={() => { if (label !== on) ui.set({ slot, screen: 'create', panel: null }) }}>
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
        {[['All', 16, 87], ['Practice', 110, 87], ['Compose', 205, 86], ['Produce', 299, 87]].map(([label, left, width]) =>
          <button key={label} className="abs filter" aria-pressed={createFilter === label} style={{ left: x(left as number), width: x(width as number), top: 348 + shift, height: 48 }} onClick={() => ui.set({ createFilter: label as string })}>
            <span className="f"><span className="t">{label}</span></span></button>)}
        {tools.map(([label, icon, slot, color, , badge], i) =>
          <button key={label} aria-label={label} className="abs" style={{ left: x(COLS[i % 4]), width: x(WIDTHS[i % 4]), top: 411 + shift + Math.floor(i / 4) * 102, height: 94, justifyContent: 'flex-start' }} onClick={() => ui.set({ slot })}>
            <span className="tool62" style={{ color: `var(${color})` }}><Icon name={icon} size={38} stroke={1.7} /></span>
            {badge && <span className="abs" style={{ right: 16, top: 0 }}><Badge kind={badge} /></span>}
            <span className="t" style={{ position: 'absolute', top: 78, fontSize: 12, lineHeight: '16px', fontWeight: 620 }}>{label}</span>
          </button>)}
      </div>
      <UpdateCard />
    </div>
    <NewVersion />
    <Nav on="Create" />
  </div>
}

/** Home and Feed need a server and other people. Until then they say so. */
function Social({ title, tab }: { title: string; tab: string }) {
  return <div className="page bar24 create">
    <span className="t abs" style={{ left: 16, top: 37, fontSize: 22, lineHeight: '30px', fontWeight: 620 }}>{title}</span>
    <BugButton />
    <div className="abs" style={{ left: 0, right: 0, top: 90, bottom: 58, borderRadius: 16, background: 'var(--surface-1)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
      <span style={{ color: 'var(--muted)' }}><Icon name="note" size={48} stroke={1.4} /></span>
      <span className="t" style={{ fontSize: 18, lineHeight: '24px', fontWeight: 620 }}>No posts yet</span>
      <span className="t" style={{ color: 'var(--muted)' }}>Songs from other people come here later.</span>
    </div>
    <Nav on={tab} dark />
  </div>
}
export const Home = (_: SlotProps) => <Social title="Hot Now" tab="Home" />
export const Feed = (_: SlotProps) => <Social title="Following" tab="Feed" />
