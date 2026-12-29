// Library: the saved projects, the page of one project, and its settings.
import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { Ask, BugButton, Fade, Icon, Pop, Toggle } from '../../ui'
import { Cover, PickCover, shareCover, useCover } from '../../screens/Crop'
import { useBack } from '../../feel'
import { ui } from '../../store'
import { exportItems } from '../../formats'
import { keepPicture, deleteForever, deleteProject, duplicateProject, restoreProject, editSaved, library, newProject, openSaved, type Saved } from '../../keep'
import { Nav, ago } from '../../screens/Create'
import { UpdateCard } from '../../screens/Update'
import { Account } from '../../screens/Account'
import type { SlotProps } from '../../routes'
import { at, B, Box, c, Head, Ic, Para, T, Tri, pc, tx, type P } from './parts'
import { lang, locale, own, t } from '../../lang'

const card: CSSProperties = { background: c('light-card') }
const dark: CSSProperties = { background: c('light-text'), color: c('light-ink') }
const Dots = () => <svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
const Plus = ({ s = 14 }) => <svg width={s} height={s} viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.8"><path d="M1 7h12M7 1v12" /></svg>
const ME = 'linear-gradient(160deg, var(--track-6), var(--track-2) 45%, var(--track-3))'
const say = (toast: string) => ui.set({ toast })
const when = (t: number) => { const d = new Date(t), same = d.toDateString() === new Date().toDateString(); return `${same ? 'Today' : d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}` }

type Item = { label: string; icon?: P; danger?: boolean; check?: boolean; run?: () => void }
/** A light menu that opens under or above its button. */
function Drop({ at, w, items, onClose }: { at: DOMRect; w: number; items: Item[]; onClose: () => void }) {
  const h = items.length * 48 + 8, down = at.bottom + h < window.innerHeight - 40, app = document.querySelector('.library')!.getBoundingClientRect()
  return <Pop onClose={onClose} className="tx-menu" origin={down ? 'top right' : 'bottom right'} style={{ minWidth: w, right: Math.min(app.width - w - 8, Math.max(8, app.right - at.right)), top: (down ? at.bottom : at.top - h) - app.top }}>
    {items.map(i => <button key={i.label} role="menuitem" className={i.danger ? 'danger' : ''} onClick={() => { onClose(); i.run?.() }}>
      {i.icon && <Ic n={i.icon} />}<span className="t">{i.label}</span>{i.check && <span style={{ marginLeft: 'auto', display: 'flex' }}><Ic n="check" /></span>}</button>)}
  </Pop>
}
type Opened = { kind: 'deleted' | 'filter' | 'sort' | 'project' | 'page' | 'version'; at: DOMRect; id?: string; rev?: string } | null
/** A line of the small lists "Save As" and "Audio". */
const LINE: CSSProperties = { display: 'flex', width: '100%', padding: 0, height: 43, justifyContent: 'flex-start', fontWeight: 450 }
const box = (e: React.MouseEvent) => e.currentTarget.getBoundingClientRect()

const projectItems = (id: string, icons: boolean): Item[] => ([
  ['Project Settings', 'edit', () => tx.set({ page: 'settings', id })], ['Invite Collaborators', 'invite', () => say('Collaboration is not ready')], ['Collaborators', 'people', () => tx.set({ page: 'project', id })],
  ['Duplicate', 'copy', () => { duplicateProject(id).then(() => say('Project duplicated')) }], ['Distribute', 'record', () => say('Distribution is not ready')], ['Delete', 'trash', () => tx.set({ sheet: 'delete', id })],
] as [string, P, () => void][]).map(([label, icon, run]) => ({ label, icon: icons ? icon : undefined, run, danger: label === 'Delete' }))

const TABS: [string, number, number][] = [['Projects', 16, 60], ['Albums', 100, 55], ['Playlists', 179, 61], ['Bands', 264, 47], ['Communities', 335, 67]]
/** Places and widths of the same tabs for longer words. */
const PLACES: Record<string, [number, number][]> = { es: [[16, 73], [110, 60], [192, 45], [257, 53], [329, 52]], pt: [[16, 64], [101, 50], [172, 64], [257, 53], [329, 52]] }
const SHIFT: Record<string, number> = { Projects: 0, Albums: 0, Playlists: -7, Bands: -47, Communities: -47 }
const CHIPS: Record<string, [string, P, number, number, number][]> = {
  Projects: [['My Projects', 'person', 16, 147, 144], ['Collaborations', 'people', 168, 147, 165], ['Band Projects', 'band', 16, 203, 158], ['Liked Music', 'heart', 182, 203, 145], ['Deleted Projects', 'trash', 16, 259, 174]],
  Albums: [['Purchased Albums', 'dollar', 16, 146, 189], ['Liked Albums', 'heart', 213, 146, 156]],
  Playlists: [['Liked Playlists', 'heart', 16, 146, 159]],
}
const EMPTY: Record<string, [string, string, P]> = { Albums: ['My Albums', 'Put your best tracks together for everyone to hear.', 'record'], Playlists: ['Playlists', 'Create playlists with all the tracks you fancy.', 'history'], Communities: ['Communities', 'Create or join one to meet other users who share your\ntaste in music.', 'band'] }

/** The search takes the place of the title. */
function Find() {
  const find = tx.use(s => s.find ?? ''), shut = () => tx.set({ find: null })
  useBack(shut)
  return <>
    <B x={4} y={28} label="Go Back" run={shut}><Ic n="back" w={2} /></B>
    <input className="tx-find" aria-label="Search" placeholder="Search..." autoFocus={!find} value={find} enterKeyHint="search" onChange={e => tx.set({ find: e.target.value })} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} style={at(52, 28, find ? 298 : 340, 48)} />
    {find && <B x={350} y={28} label="Clear" run={() => tx.set({ find: '' })}><Ic n="close" s={22} w={2} /></B>}
  </>
}

function List({ open }: { open: (o: Opened) => void }) {
  const s = tx.use(), all = useSyncExternalStore(library.on, library.get)
  const tab = s.tab, projects = tab === 'Projects', shift = SHIFT[tab], ly = projects ? 339 : tab === 'Albums' || tab === 'Playlists' ? 226 : 162
  // Everything on this phone is private. A server will bring public projects and forks.
  const find = s.find?.trim().toLowerCase() ?? '', nothing = !!find && (!projects || !all.some(p => p.name.toLowerCase().includes(find)))
  const list = (s.filter === 'All' || s.filter === 'Private' ? all.filter(p => p.name.toLowerCase().includes(find)) : []).sort((a, b) => s.sort === 'Name' ? a.name.localeCompare(b.name) : s.sort === 'Date Created' ? b.made - a.made : b.date - a.date)
  // The chips are as wide as their words. A narrow phone gets smaller margins.
  const slim = innerWidth < 390 ? 8 : 0
  const art0 = (y: number, icon: P) => <div style={{ position: 'absolute', left: 'calc(50% - 48px)', top: y, width: 96, height: 94, background: c('light-fill'), clipPath: 'polygon(0 10%,100% 0,92% 100%,6% 92%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: c('muted') }}><Ic n={icon} s={42} w={1.4} /></div>
  return <>
    <div className="tx-scroll" style={{ top: 130, bottom: 50 }}><div style={{ position: 'relative', top: -130, height: projects ? ly + 60 + Math.max(1, list.length) * 72 : 640 }}>
      {CHIPS[tab]?.map(([label, icon, x, y, w]) => <B key={label} x={x} y={y} w={w} label={label} run={() => tx.set({ page: 'folder', id: label })} style={{ ...card, left: x > 16 ? x - slim : x, width: w - slim, borderRadius: 8, justifyContent: 'flex-start', padding: `0 ${16 - slim / 2}px`, gap: 12, fontSize: 14, fontWeight: 600, color: c('light-text') }}><span style={{ color: c('muted'), display: 'flex' }}><Ic n={icon} /></span><span className="t">{label}</span></B>)}
      <Box x={0} y={ly - 16} w={402} h={nothing ? 246 : projects ? 67 + Math.max(1, list.length) * 72 : { Albums: 274, Playlists: 274, Bands: 437, Communities: 290 }[tab]!} style={{ ...card, borderRadius: 16 }} />
      <button aria-label="Filter" className="abs" onClick={e => open({ kind: 'filter', at: box(e) })} style={{ left: 8, top: ly - 8, height: 48, justifyContent: 'flex-start', padding: '0 8px', gap: 6, fontSize: 14 }}><span className="t">{s.filter}</span><span style={{ color: c('muted'), display: 'flex' }}><Ic n="down" s={18} w={2} /></span></button>
      {projects && <button className="abs" aria-label="Sort by" onClick={e => open({ kind: 'sort', at: box(e) })} style={{ ...at(264, ly, 31, 31), borderRadius: 16, color: c('muted') }}><Ic n="sort" s={20} /></button>}
      <B x={303} y={ly} w={83} h={31} label="New" run={() => { if (projects) { newProject(); ui.set({ sheet: 'new' }) } else say(`${tab} are not ready`) }} style={{ ...dark, borderRadius: 16, gap: 8, fontSize: 14, fontWeight: 600 }}><Plus />New</B>
      {projects && list.map((p, i) => <div key={p.id} style={at(0, ly + 43 + i * 72, 402, 72)}>
        <button aria-label={own(p.name)} className="abs" style={{ left: 0, width: at(0, 0, 340).width, top: 0, height: 72, justifyContent: 'flex-start', gap: 11, paddingLeft: 15, textAlign: 'left' }} onClick={() => tx.set({ page: 'project', id: p.id })}>
          <Cover p={p} style={{ width: 50, height: 48, borderRadius: 4, flex: 'none' }} />
          <span style={{ minWidth: 0 }}><span className="t" style={{ fontSize: 16, lineHeight: '22px', display: 'flex', alignItems: 'center', gap: 4, maxWidth: 230, overflow: 'hidden' }}>{own(p.name)}<span style={{ color: c('muted'), display: 'flex' }}><Ic n="lock" s={15} w={2.4} fill /></span></span>
            <span className="t" style={{ fontSize: 14, lineHeight: '19px', color: c('muted') }}>You<span style={{ padding: '0 9px' }}>•</span>{ago(p.date)}</span></span></button>
        <button className="abs" aria-label="View More" style={at(350, 12, 48, 48)} onClick={e => open({ kind: 'project', at: box(e), id: p.id })}><Dots /></button>
      </div>)}
      {nothing && <>{art0(ly + 58, 'search')}<T center y={ly + 166} h={24} s={18} w={600}>No results found</T></>}
      {projects && !list.length && !nothing && <T center y={ly + (all.length ? 68 : 55)} s={14} h={19} color={c('muted')}>{all.length ? 'No projects in this filter' : 'Your saved projects show here'}</T>}
      {projects && !all.length && <button className="abs" style={{ ...at(81, ly + 78, 240, 40), color: c('link'), fontSize: 14, fontWeight: 600 }} onClick={() => ui.set({ slot: 'move', panel: null })}><span className="t">Bring songs from BandLab</span></button>}
      {!nothing && EMPTY[tab] && (() => { const [title, sub, icon] = EMPTY[tab], y = tab === 'Communities' ? 329 : 393; return <>
        {art0(y - 108, icon)}<T center y={y} h={24} s={18} w={600}>{title}</T><Para y={y + (tab === 'Communities' ? 31 : 32)} h={20}>{sub}</Para></> })()}
      {!nothing && tab === 'Bands' && <>
        <Box x={16} y={221} w={370} h={358} style={{ background: c('light-fill'), borderRadius: 8 }} />
        <Box x={16} y={221} w={370} h={138} style={{ background: 'radial-gradient(circle at 55% 40%, var(--warn), var(--track-7) 35%, var(--track-3) 100%)', borderRadius: '8px 8px 0 0', clipPath: 'polygon(0 0,100% 0,100% 72%,50% 100%,0 72%)' }} />
        <T center y={371} h={27} s={20} w={600}>Ready to start your Bands journey?</T>
        <Para y={412} s={16} h={24}>{'Collaborate with bandmates, expand your\ncreativity, and grow your audience through a\ncombined fanbase.'}</Para>
        <B x={32} y={505} w={338} h={38} label="Create" run={() => say('Bands are not ready')} style={{ ...dark, borderRadius: 19, gap: 10, fontSize: 16, fontWeight: 600 }}><Plus s={16} />Create</B>
      </>}
    </div><UpdateCard /></div>
    <Box x={0} y={-100} w={402} h={230} style={card} />
    {s.find !== null ? <Find /> : <>
      <T x={16} y={37} h={30} s={24} w={600}>Library</T>
      <BugButton style={{ right: pc(102) }} />
      <B x={302} y={28} label="Search" run={() => tx.set({ find: '' })}><Ic n="search" /></B>
      <B x={350} y={28} label="My Profile" run={() => tx.set({ page: 'me' })}><i style={{ width: 32, height: 32, borderRadius: 16, background: ME }} /></B>
    </>}
    {TABS.map(([label, ...place], i) => [label, ...PLACES[lang()]?.[i] ?? place] as const).map(([label, x, w]) => <div key={label}>
      <B x={x + shift - 12} y={83} w={w + 24} h={47} label={label} on={tab === label} role="tab" run={() => tx.set({ tab: label })} />
      <T x={x + shift} y={96} w={620} color={tab === label ? undefined : c('muted')} style={{ pointerEvents: 'none' }}>{label}</T>
      {tab === label && <Box x={x + shift} y={128} w={w} h={2} style={{ background: c('light-text') }} />}
    </div>)}
    <Nav on="Library" />
  </>
}

/** The pages behind the chips. Everything on this phone is yours, so only two of them have projects. */
const FOLDERS: Record<string, string> = { 'My Projects': 'Your saved projects show here', Collaborations: 'Here you’ll find the projects you’ve joined from other users and bands.', 'Band Projects': 'Start a new project, or transfer an existing project to your band from project settings.', 'Liked Music': 'Save your favorites and we’ll show them here.', 'Deleted Projects': 'Deleted projects will be stored here for 30 days.', 'Purchased Albums': 'Albums that you buy show here.', 'Liked Albums': 'Save your favorites and we’ll show them here.', 'Liked Playlists': 'Save your favorites and we’ll show them here.' }
function Folder({ name, open, back }: { name: string; open: (o: Opened) => void; back: () => void }) {
  const live = useSyncExternalStore(library.on, library.get), bin = useSyncExternalStore(library.on, library.deleted), s = tx.use(), gone = name === 'Deleted Projects', mine = name === 'My Projects'
  const list = gone ? bin : mine ? [...live].sort((a, b) => s.sort === 'Name' ? a.name.localeCompare(b.name) : s.sort === 'Date Created' ? b.made - a.made : b.date - a.date) : [], y0 = mine ? 143 : 88
  return <>
    <div className="tx-scroll" style={{ top: 80, bottom: 50 }}><div style={{ position: 'relative', top: -80, height: y0 + 24 + list.length * 72 }}>
      {mine && <><T x={16} y={100} h={24} s={14}>{s.filter === 'All' ? 'All' : s.filter}</T>
        <button className="abs" aria-label="Sort by" onClick={e => open({ kind: 'sort', at: box(e) })} style={{ ...at(264, 96, 31, 31), borderRadius: 16, color: c('muted') }}><Ic n="sort" s={20} /></button>
        <B x={303} y={96} w={83} h={31} label="New" run={() => { newProject(); ui.set({ sheet: 'new' }) }} style={{ ...dark, borderRadius: 16, gap: 8, fontSize: 14, fontWeight: 600 }}><Plus />New</B></>}
      {list.map((p, i) => <div key={p.id} style={at(0, y0 + i * 72, 402, 72)}>
        <button aria-label={own(p.name)} className="abs" style={{ left: 0, width: at(0, 0, 340).width, top: 0, height: 72, justifyContent: 'flex-start', gap: 11, paddingLeft: 15, textAlign: 'left' }} onClick={e => gone ? open({ kind: 'deleted', at: box(e), id: p.id }) : tx.set({ page: 'project', id: p.id })}>
          <Cover p={p} style={{ width: 50, height: 48, borderRadius: 4, flex: 'none' }} />
          <span style={{ minWidth: 0 }}><span className="t" style={{ fontSize: 16, lineHeight: '22px', maxWidth: 230, overflow: 'hidden' }}>{own(p.name)}</span>
            <span className="t" style={{ fontSize: 14, lineHeight: '19px', color: c('muted') }}>{gone ? `Deleted ${ago(p.gone!)}` : `You  •  ${ago(p.date)}`}</span></span></button>
        <button className="abs" aria-label="View More" style={at(350, 12, 48, 48)} onClick={e => open({ kind: gone ? 'deleted' : 'project', at: box(e), id: p.id })}><Dots /></button>
      </div>)}
    </div></div>
    {!list.length && <div className="abs" style={{ left: 32, right: 32, top: '38%', textAlign: 'center' }}>
      <p style={{ margin: 0, fontSize: 16, lineHeight: '24px', color: c('muted') }}>{FOLDERS[name]}</p>
      {name === 'Liked Music' && <button style={{ ...dark, margin: '20px auto 0', height: 38, padding: '0 28px', borderRadius: 19, fontWeight: 600 }} onClick={() => ui.set({ slot: 'feed' })}>Explore</button>}
      {name === 'Band Projects' && <button style={{ ...dark, margin: '20px auto 0', height: 38, padding: '0 28px', borderRadius: 19, fontWeight: 600 }} onClick={() => { newProject(); ui.set({ sheet: 'new' }) }}>New Project</button>}
    </div>}
    <Box x={0} y={-100} w={402} h={180} style={card} />
    <Head title={name} back light onBack={back} />
    <Nav on="Library" />
  </>
}

/** BandLab shows the public page of the user here. LabBand has no public pages, so this has the rows of the publik account. */
const Me = ({ back }: { back: () => void }) => <>
  <div className="tx-scroll tx-me" style={{ top: 80, bottom: 50, padding: '0 16px' }}><Account /></div>
  <Box x={0} y={-100} w={402} h={180} style={card} />
  <Head title="My Profile" back light onBack={back} />
  <Nav on="Library" />
</>

function Settings({ p, back }: { p: Saved; back: () => void }) {
  const [first] = useState(() => t(own(p.name))), [name, setName] = useState(first), [about, setAbout] = useState(p.about ?? ''), [forks, setForks] = useState(!!p.forks), [extra, setExtra] = useState(tx.get().extra), [picture, setPicture] = useState<string>(), cover = useCover(p, picture)
  return <div className="abs" style={{ inset: '-100px 0', background: c('light-card') }}><div className="abs" style={{ inset: '100px 0' }}>
    <Head title="Project Settings" back light onBack={back} />
    <B x={350} y={28} label="Save" run={() => { void editSaved(p.id, { name: name === first ? p.name : name.trim() || p.name, about, forks }).then(() => picture ? keepPicture(p.id, picture) : undefined).catch(() => say('This phone could not save the change')); back() }}><Ic n="check" /></B>
    <PickCover onPick={setPicture} className="abs" style={{ ...at(159, 104), width: 84, height: 84, borderRadius: 6, background: cover }}><span className="pen"><Ic n="edit" s={14} /></span></PickCover>
    <T x={16} y={212} h={18} s={14}>Name</T>
    <input className="tx-input" aria-label="Name" value={name} onChange={e => setName(e.target.value)} style={at(16, 235, 370, 38)} />
    <T x={16} y={297} h={19} s={14}>Description</T><T x={0} y={297} h={19} s={14} color={c('muted')} style={{ left: 'auto', right: 16 }}>{`${about.length}/250`}</T>
    <textarea className="tx-input" aria-label="Description text" maxLength={250} value={about} onChange={e => setAbout(e.target.value)} style={{ ...at(16, 320, 370, 116), padding: 12 }} />
    <B x={16} y={454} w={370} h={41} label="Additional Settings" run={() => setExtra(!extra)} />
    <T x={16} y={468} h={19} s={14} style={{ pointerEvents: 'none' }}>Additional Settings</T>
    <Box x={370} y={470} w={16} h={16} style={{ pointerEvents: 'none' }}><Ic n={extra ? 'up' : 'down'} s={16} w={2} /></Box>
    {extra && <>
      <Box x={16} y={495} w={370} h={161} style={{ background: c('light-fill'), borderRadius: 8 }} />
      <T x={32} y={507} h={23}>Allow Forks</T>
      <T x={32} y={532} h={16} s={12} color={c('muted')} style={{ whiteSpace: 'normal', width: pc(278) }}>{'Enabling forks lets others start their projects\nusing your published revisions and feature them\nin their videos, helping your music reach more\nlisteners.'}</T>
      <div style={at(318, 527)}><Toggle label="Allow Forks" checked={forks} onChange={setForks} /></div>
      <Box x={16} y={607} w={370} h={1} style={{ background: c('muted', 25) }} />
      <B x={16} y={608} w={370} label="Select Band" run={() => say('You have no band yet')} />
      <Box x={32} y={620} w={24} h={24} style={{ pointerEvents: 'none' }}><Ic n="band" /></Box>
      <T x={72} y={621} style={{ pointerEvents: 'none' }}>Select Band</T>
      <Box x={353} y={624} w={16} h={16} style={{ color: c('muted') }}><Icon name="chevron" size={16} /></Box>
    </>}
  </div></div>
}

function ProjectPage({ p, open, back }: { p: Saved; open: (o: Opened) => void; back: () => void }) {
  const cover = useCover(p), thumb = (x: number, y: number, w: number, r = 4, fill = cover) => <Box x={x} y={y} w={w} h={w} style={{ borderRadius: r, background: fill }} />
  const version = (y: number, r: Saved['revs'][number]) => <div key={r.id}>
    {thumb(16, y, 48)}<B x={16} y={y} label="Play" run={() => openSaved(p.id, r.id)} style={{ color: '#fff' }}><Tri s={14} /></B>
    <T x={76} y={y} h={23}>{when(r.date)}</T><T x={76} y={y + 23} h={19} s={14} color={c('muted')}>You</T>
    <button className="abs" aria-label="View More" style={at(346, y, 48, 48)} onClick={e => open({ kind: 'version', at: box(e), id: p.id, rev: r.id })}><Dots /></button>
  </div>
  const chip = (x: number, label: string, icon: P, run: () => void, on?: boolean) => <B x={x} y={502} w={50} h={39} label={label} run={run} style={{ borderRadius: 20, background: on ? c('light-text') : c('muted', 14), color: on ? c('light-ink') : undefined }}><Ic n={icon} s={20} /></B>
  return <>
    <div className="tx-scroll" style={{ top: 80, bottom: 50 }}><div style={{ position: 'relative', top: -80, height: 500 + Math.max(1, p.revs.length - 1) * 64 }}>
      {thumb(16, 96, 88, 6)}
      <T x={120} y={111} h={23} s={18} style={{ maxWidth: 260, overflow: 'hidden' }}>{own(p.name)}</T>
      <Box x={120} y={146} w={24} h={24} style={{ borderRadius: 12, background: ME }} /><T x={152} y={146}>You</T>
      <T x={16} y={200} w={620}>Collaborators</T>
      {thumb(16, 230, 48, 24, ME)}
      <T x={16} y={294} h={16} s={12} color={c('muted')} style={{ whiteSpace: 'pre' }}>Anyone with this link can edit this project. <b style={{ color: c('light-text') }}>View{'\n'}permissions</b></T>
      <B x={290} y={295} w={96} h={31} label="Copy Link" run={() => say('Links are not ready')} style={{ borderRadius: 16, background: c('muted', 14), fontSize: 14, fontWeight: 600 }}>Copy Link</B>
      <Box x={0} y={375} w={402} h={1} style={{ background: c('muted', 30) }} />
      <T x={16} y={396} w={620}>Current Version</T>
      {version(438, p.revs[0])}
      {chip(16, 'Publish', 'globe', () => say('Publishing is not ready'), true)}
      {chip(76, 'Download', 'download', () => tx.set({ sheet: 'saveas', rev: undefined }))}
      {chip(137, 'Distribute', 'record', () => say('Distribution is not ready'))}
      <B x={282} y={502} w={104} h={39} run={() => openSaved(p.id)} style={{ borderRadius: 20, background: c('brand'), color: c('on-brand'), gap: 9, fontSize: 16, fontWeight: 600 }}><Ic n="tracks" s={18} w={2.2} />Studio</B>
      {p.revs.length > 1 && <T x={16} y={565}>Version History</T>}
      {p.revs.slice(1).map((r, i) => version(595 + i * 64, r))}
    </div></div>
    <Head title="Project" back light onBack={back} />
    <button className="abs" aria-label="View More" style={at(350, 28, 48, 48)} onClick={e => open({ kind: 'page', at: box(e), id: p.id })}><Dots /></button>
    <Nav on="Library" />
  </>
}

/** The example of the reference pictures. */
const EXAMPLE: Saved = { id: 'example', name: 'Night Drive', date: Date.now() - 5e5, made: 0, revs: [{ id: 'a', date: Date.now() - 5e5 }, { id: 'b', date: Date.now() - 8e6 }], tracks: 3, seconds: 24, tempo: 120, key: '-' }

export function Library(_: SlotProps) {
  const s = tx.use(), all = useSyncExternalStore(library.on, library.get), [menu, open] = useState<Opened>(null), [kill, setKill] = useState<string | null>(null)
  const p = all.find(q => q.id === s.id) ?? (location.hash.startsWith('#/ref/') ? EXAMPLE : undefined)
  useEffect(() => () => tx.set({ find: null }), [])
  const shut = () => tx.set({ sheet: null }), up = () => tx.set({ page: '' })
  useBack(() => s.sheet ? shut() : s.page ? up() : ui.set({ slot: null }))
  const pick = (key: 'filter' | 'sort', list: string[]): Item[] => list.map(l => ({ label: l, check: s[key] === l, run: () => tx.set({ [key]: l }) }))
  const dialog = (children: ReactNode) => <Fade onClose={shut}><div role="dialog" className="ask light" style={{ padding: 24, fontWeight: 450 }}>{children}</div></Fade>
  return <div className="page light bar24 library" data-top={s.page === 'project' ? undefined : 'card'}>
    {s.page === 'me' ? <Me back={up} /> : s.page === 'folder' && s.id ? <Folder name={s.id} open={open} back={up} /> : s.page === 'project' && p ? <ProjectPage p={p} open={open} back={up} /> : s.page === 'settings' && p ? <Settings p={p} back={up} /> : <List open={open} />}
    {menu && <Drop at={menu.at} w={menu.kind === 'sort' ? 175 : menu.kind === 'filter' ? 160 : menu.kind === 'project' ? 213 : 177} onClose={() => open(null)} items={
      menu.kind === 'filter' ? pick('filter', ['All', 'Public', 'Private', 'Forked']) : menu.kind === 'sort' ? pick('sort', ['Date Modified', 'Name', 'Date Created'])
        : menu.kind === 'deleted' ? [{ label: 'Restore', icon: 'history', run: () => { restoreProject(menu.id!).then(() => say('Project restored')) } }, { label: 'Delete Forever', icon: 'trash', danger: true, run: () => setKill(menu.id!) }]
        : menu.kind === 'version' ? [{ label: 'Download', run: () => tx.set({ sheet: 'saveas', rev: menu.rev }) }, { label: 'Open in Studio', run: () => { openSaved(menu.id!, menu.rev) } }, { label: 'Publish', run: () => say('Publishing is not ready') }]
          : projectItems(menu.id!, menu.kind === 'project')} />}
    {s.sheet === 'audio' && p && dialog(<>
      <span className="t" style={{ fontSize: 20, lineHeight: '27px', fontWeight: 600, marginBottom: 14 }}>Audio</span>
      {exportItems(panel => { shut(); openSaved(p.id, s.rev).then(() => ui.set({ slot: 'exportAudio', target: null, panel })) }, p.seconds).map(i => <button key={i.label} onClick={i.run} style={LINE}><span className="t">{i.label}</span>{i.note && <small className="note">{i.note}</small>}</button>)}
    </>)}
    {s.sheet === 'saveas' && dialog(<>
      <span className="t" style={{ fontSize: 20, lineHeight: '27px', fontWeight: 600, marginBottom: 14 }}>Save As</span>
      {['Audio', 'Video', 'Image'].map(t => <button key={t} onClick={() => { shut(); if (t === 'Audio' && p) tx.set({ sheet: 'audio' }); else if (t === 'Image' && p) shareCover(p).catch(() => say('The image could not be saved')); else if (p) openSaved(p.id, s.rev).then(() => { if (ui.get().screen === 'studio') ui.set({ slot: 'videoMix', panel: 'song' }) }) }} style={LINE}>{t}</button>)}
    </>)}
    {kill && <Ask light title="Delete this project forever?" onClose={() => setKill(null)} buttons={[['Cancel', () => setKill(null)], ['Delete', () => { setKill(null); deleteForever(kill).then(() => say('Project deleted forever')) }, true]]} />}
    {s.sheet === 'delete' && p && <Ask light title="Delete this project?" onClose={shut} buttons={[['Cancel', shut], ['Delete', () => { tx.set({ sheet: null, page: '' }); deleteProject(p.id).then(() => say('Project deleted')) }, true]]} />}
  </div>
}
