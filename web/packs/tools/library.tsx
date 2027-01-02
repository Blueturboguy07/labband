// Library: the saved projects, the page of one project, and its settings.
import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { Ask, BugButton, Fade, Pop } from '../../ui'
import { Cover, PickCover, shareCover, useCover } from '../../screens/Crop'
import { useBack } from '../../feel'
import { useTurned } from '../../wide'
import { heardEnd, ui, play, seek } from '../../store'
import { exportItems, type Format } from '../../formats'
import { say as told } from '../../device'
import { keepPicture, deleteForever, deleteProject, duplicateProject, restoreProject, editSaved, exportSaved, library, newProject, openSaved, readProject, sendProject, type Saved } from '../../keep'
import { Nav, ago } from '../../screens/Create'
import { choose } from '../move/bring'
import { UpdateCard } from '../../screens/Update'
import { Account } from '../../screens/Account'
import { keepMe, me } from '../../me'
import type { SlotProps } from '../../routes'
import { folderOf, folders, songsOf, useFolders } from '../../folders'
import { about, AddSongs, FolderBox, FolderPage, Line, outOf, placeOf, Tile } from './folders'
import { at, B, Box, c, card, dark, Dots, Head, Ic, least, Plus, T, Tri, pc, tx, type P } from './parts'
import { locale, own, t } from '../../lang'

const ME = 'linear-gradient(160deg, var(--track-6), var(--track-2) 45%, var(--track-3))'
/** The picture of the person as a CSS background: the own one, else a color. */
const useFace = () => { const own = me.use(m => m.picture); return own ? `url(${own}) center / cover` : ME }
const say = (toast: string) => ui.set({ toast })
/** The box stays until the file is ready, or until the person closes it. */
const mixdown = (p: Saved, rev: string | undefined, format: Format) => {
  tx.set({ sheet: 'mixdown' })
  exportSaved(p.id, rev, format).catch(e => say(told(e))).finally(() => { if (tx.get().sheet === 'mixdown') tx.set({ sheet: null }) })
}
const when = (t: number) => { const d = new Date(t), same = d.toDateString() === new Date().toDateString(); return `${same ? 'Today' : d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}` }

/** The types of the mix with the size of each file. The length comes from the song itself: the list knows only its newest version, and before 0.1.38 it also counted tracks that nobody hears. */
function Files({ p, rev }: { p: Saved; rev?: string }) {
  const [long, setLong] = useState(p.seconds)
  useEffect(() => { readProject(p.id, rev).then(song => song && setLong(heardEnd(song)), () => {}) }, [p.id, rev])
  return exportItems(format => mixdown(p, rev, format), long).map(i => <button key={i.label} onClick={i.run} style={LINE}><span className="t">{i.label}</span>{i.note && <small className="note">{i.note}</small>}</button>)
}

type Item = { label: string; icon?: P; danger?: boolean; check?: boolean; run?: () => void }
/** A light menu that opens under or above its button. */
function Drop({ at, w, items, onClose }: { at: DOMRect; w: number; items: Item[]; onClose: () => void }) {
  useTurned(onClose)
  const h = items.length * 48 + 8, down = at.bottom + h < window.innerHeight - 40, app = document.querySelector('.library')!.getBoundingClientRect()
  return <Pop onClose={onClose} className="tx-menu" origin={down ? 'top right' : 'bottom right'} style={{ minWidth: w, right: Math.min(app.width - w - 8, Math.max(8, app.right - at.right)), top: (down ? at.bottom : at.top - h) - app.top }}>
    {items.map(i => <button key={i.label} role="menuitem" className={i.danger ? 'danger' : ''} onClick={() => { onClose(); i.run?.() }}>
      {i.icon && <Ic n={i.icon} />}<span className="t">{i.label}</span>{i.check && <span style={{ marginLeft: 'auto', display: 'flex' }}><Ic n="check" /></span>}</button>)}
  </Pop>
}
type Opened = { kind: 'deleted' | 'sort' | 'project' | 'page' | 'version' | 'folder'; at: DOMRect; id?: string; rev?: string } | null
/** A line of the small lists "Save As" and "Audio". */
const LINE: CSSProperties = { display: 'flex', width: '100%', padding: 0, height: 43, justifyContent: 'flex-start', fontWeight: 450 }
const box = (e: React.MouseEvent) => e.currentTarget.getBoundingClientRect()

const projectItems = (id: string, icons: boolean): Item[] => ([
  ['Project Settings', 'edit', () => tx.set({ page: 'settings', id })], ['Duplicate', 'copy', () => { duplicateProject(id).then(() => say('Project duplicated')) }],
  ['Move to Folder', 'folder', () => tx.set({ ask: folders.get().list.length ? { kind: 'move', song: id } : { kind: 'name', song: id } })], ...folderOf(id) ? [['Remove from Folder', 'close', () => outOf(id)]] : [],
  ['Export Project', 'download', () => { void sendProject(id) }], ['Delete', 'trash', () => tx.set({ sheet: 'delete', id })],
] as [string, P, () => void][]).map(([label, icon, run]) => ({ label, icon: icons ? icon : undefined, run, danger: label === 'Delete' }))

/** LabBand has no service for other people: no albums, bands or publishing. The Library shows only what is on this phone. */
const CHIPS: [string, P, number, number][] = [['My Projects', 'person', 16, 144], ['Deleted Projects', 'trash', 168, 174]]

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

const order = (by: string) => (a: Pick<Saved, 'name' | 'made' | 'date'>, b: Pick<Saved, 'name' | 'made' | 'date'>) => by === 'Name' ? a.name.localeCompare(b.name) : by === 'Date Created' ? b.made - a.made : b.date - a.date
/** A folder is as new as its newest song. */
const rank = ({ f, songs }: { f: { name: string; made: number }; songs: Saved[] }) => ({ name: f.name, made: f.made, date: Math.max(f.made, ...songs.map(p => p.date)) })
function List({ open }: { open: (o: Opened) => void }) {
  const s = tx.use(), all = useSyncExternalStore(library.on, library.get), sets = useFolders(), face = useFace()
  // The folders come first. A song in a folder shows in its folder, and in a search.
  const find = s.find?.trim().toLowerCase() ?? '', named = (p: { name: string }) => p.name.toLowerCase().includes(find), list = all.filter(p => find ? named(p) : !folderOf(p.id, sets)).sort(order(s.sort))
  const tops = sets.filter(named).map(f => ({ f, songs: songsOf(f, all) })).sort((a, b) => order(s.sort)(rank(a), rank(b))), n = tops.length + list.length, nothing = !!find && !n, ly = 177
  // The chips are as wide as their words. A narrow phone gets smaller margins.
  const slim = innerWidth < 390 ? 8 : 0
  const art0 = (y: number, icon: P) => <div style={{ position: 'absolute', left: 'calc(50% - 48px)', top: y, width: 96, height: 94, background: c('light-fill'), clipPath: 'polygon(0 10%,100% 0,92% 100%,6% 92%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: c('muted') }}><Ic n={icon} s={42} w={1.4} /></div>
  return <>
    <div className="tx-scroll" style={{ top: 80, bottom: 50 }}><div style={{ position: 'relative', top: -80, height: ly + 60 + Math.max(1, n) * 72 }}>
      {CHIPS.map(([label, icon, x, w]) => <B key={label} x={x} y={97} w={w} label={label} run={() => tx.set({ page: 'folder', folder: label })} style={{ ...card, left: x > 16 ? x - slim : x, width: w - slim, borderRadius: 8, justifyContent: 'flex-start', padding: `0 ${16 - slim / 2}px`, gap: 12, fontSize: 14, fontWeight: 600, color: c('light-text') }}><span style={{ color: c('muted'), display: 'flex' }}><Ic n={icon} /></span><span className="t">{label}</span></B>)}
      <Box x={0} y={ly - 16} w={402} h={nothing ? 246 : 67 + Math.max(1, n) * 72} style={{ ...card, borderRadius: 16 }} />
      <T x={16} y={ly + 5} s={14}>Projects</T>
      <button className="abs" aria-label="New Folder" onClick={() => tx.set({ ask: { kind: 'name' } })} style={{ ...at(127, ly, 31, 31), borderRadius: 16, color: c('muted') }}><Ic n="folderPlus" s={20} /></button>
      <B x={166} y={ly} w={92} h={31} label="Import" run={() => { void choose(() => ui.set({ slot: 'move', panel: 'library' })) }} style={{ borderRadius: 16, background: c('muted', 14), fontSize: 14, fontWeight: 600 }}>Import</B>
      <button className="abs" aria-label="Sort by" onClick={e => open({ kind: 'sort', at: box(e) })} style={{ ...at(264, ly, 31, 31), borderRadius: 16, color: c('muted') }}><Ic n="sort" s={20} /></button>
      <B x={303} y={ly} w={83} h={31} label="New" run={() => { newProject(); ui.set({ sheet: 'new' }) }} style={{ ...dark, borderRadius: 16, gap: 8, fontSize: 14, fontWeight: 600 }}><Plus />New</B>
      {tops.map(({ f, songs }, i) => <div key={f.id} className="fold-row" style={at(0, ly + 43 + i * 72, 402, 72)}>
        <button className="open" aria-label={own(f.name)} onClick={() => tx.set({ page: 'set', folder: f.id })}><Line pic={<Tile />} name={own(f.name)} sub={about(songs)} /></button>
        <button className="more" aria-label="View More" onClick={e => open({ kind: 'folder', at: box(e), id: f.id })}><Dots /></button>
      </div>)}
      {list.map((p, i) => <div key={p.id} style={at(0, ly + 43 + (tops.length + i) * 72, 402, 72)}>
        <button aria-label={own(p.name)} className="abs" style={{ left: 0, width: at(0, 0, 340).width, top: 0, height: 72, justifyContent: 'flex-start', gap: 11, paddingLeft: 15, textAlign: 'left' }} onClick={() => tx.set({ page: 'project', id: p.id })}>
          <Cover p={p} style={{ width: 50, height: 48, borderRadius: 4, flex: 'none' }} />
          <span style={{ minWidth: 0 }}><span className="t" style={{ fontSize: 16, lineHeight: '22px', display: 'flex', alignItems: 'center', gap: 4, maxWidth: 230, overflow: 'hidden' }}>{own(p.name)}<span style={{ color: c('muted'), display: 'flex' }}><Ic n="lock" s={15} w={2.4} fill /></span></span>
            <span className="t" style={{ fontSize: 14, lineHeight: '19px', color: c('muted'), maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{placeOf(sets, p)}<span style={{ padding: '0 9px' }}>•</span>{ago(p.date)}</span></span></button>
        <button className="abs" aria-label="View More" style={at(350, 12, 48, 48)} onClick={e => open({ kind: 'project', at: box(e), id: p.id })}><Dots /></button>
      </div>)}
      {nothing && <>{art0(ly + 58, 'search')}<T center y={ly + 166} h={24} s={18} w={600}>No results found</T></>}
      {!n && !nothing && <><T center y={ly + 55} s={14} h={19} color={c('muted')}>Your saved projects show here</T>
        <button className="abs" style={{ ...at(81, ly + 78, 240, 40), color: c('link'), fontSize: 14, fontWeight: 600 }} onClick={() => ui.set({ slot: 'move', panel: null })}><span className="t">Bring songs from BandLab</span></button></>}
    </div><UpdateCard /></div>
    <Box x={0} y={-100} w={402} h={180} style={card} />
    {s.find !== null ? <Find /> : <>
      <T x={16} y={37} h={30} s={24} w={600}>Library</T>
      <BugButton style={{ right: pc(102) }} />
      <B x={302} y={28} label="Search" run={() => tx.set({ find: '' })}><Ic n="search" /></B>
      <B x={350} y={28} label="My Profile" run={() => tx.set({ page: 'me' })}><i style={{ width: 32, height: 32, borderRadius: 16, background: face }} /></B>
    </>}
    <Nav on="Library" />
  </>
}

/** The pages behind the chips, and what an empty one says. */
const FOLDERS: Record<string, string> = { 'My Projects': 'Your saved projects show here', 'Deleted Projects': 'Deleted projects will be stored here for 30 days.' }
function Folder({ name, open, back }: { name: string; open: (o: Opened) => void; back: () => void }) {
  const live = useSyncExternalStore(library.on, library.get), bin = useSyncExternalStore(library.on, library.deleted), s = tx.use(), gone = name === 'Deleted Projects'
  const list = gone ? bin : [...live].sort(order(s.sort)), y0 = gone ? 88 : 143
  return <>
    <div className="tx-scroll" style={{ top: 80, bottom: 50 }}><div style={{ position: 'relative', top: -80, height: y0 + 24 + list.length * 72 }}>
      {!gone && <><T x={16} y={100} h={24} s={14}>Projects</T>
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
    </div>}
    <Box x={0} y={-100} w={402} h={180} style={card} />
    <Head title={name} back light onBack={back} />
    <Nav on="Library" />
  </>
}

/** BandLab shows the public page of the user here. LabBand has no public pages, so this has the rows of the publik account. */
function Me({ back }: { back: () => void }) {
  const face = useFace(), own = face !== ME, keep = (picture: string | null) => { keepMe(picture).catch(() => say('This phone could not save the change')) }
  return <>
    <div className="tx-scroll tx-me" style={{ top: 80, bottom: 50, padding: '0 16px' }}>
      <div className="tx-face">
        <PickCover round onPick={keep} style={{ background: face }}><span className="pen"><Ic n="edit" s={14} /></span></PickCover>
        {own && <button className="off" onClick={() => keep(null)}><span className="t">Remove picture</span></button>}
      </div>
      <Account />
    </div>
    <Box x={0} y={-100} w={402} h={180} style={card} />
    <Head title="My Profile" back light onBack={back} />
    <Nav on="Library" />
  </>
}

function Settings({ p, back }: { p: Saved; back: () => void }) {
  const [first] = useState(() => t(own(p.name))), [name, setName] = useState(first), [about, setAbout] = useState(p.about ?? ''), [picture, setPicture] = useState<string>(), cover = useCover(p, picture)
  return <div className="abs" style={{ inset: '-100px 0', background: c('light-card') }}><div className="abs" style={{ inset: '100px 0' }}>
    <Head title="Project Settings" back light onBack={back} />
    <B x={350} y={28} label="Save" run={() => { void editSaved(p.id, { name: name === first ? p.name : name.trim() || p.name, about }).then(() => picture ? keepPicture(p.id, picture) : undefined).catch(() => say('This phone could not save the change')); back() }}><Ic n="check" /></B>
    <PickCover onPick={setPicture} className="abs" style={{ ...at(159, 104), width: 84, height: 84, borderRadius: 6, background: cover }}><span className="pen"><Ic n="edit" s={14} /></span></PickCover>
    <T x={16} y={212} h={18} s={14}>Name</T>
    <input className="tx-input" aria-label="Name" value={name} onChange={e => setName(e.target.value)} style={at(16, 235, 370, 38)} />
    <T x={16} y={297} h={19} s={14}>Description</T><T x={0} y={297} h={19} s={14} color={c('muted')} style={{ left: 'auto', right: 16 }}>{`${about.length}/250`}</T>
    <textarea className="tx-input" aria-label="Description text" maxLength={250} value={about} onChange={e => setAbout(e.target.value)} style={{ ...at(16, 320, 370, 116), padding: 12 }} />
  </div></div>
}

/** The play sign of a version: its song opens in the Studio and plays from the start. */
const playSaved = (id: string, rev: string) => openSaved(id, rev).then(() => { if (ui.get().screen === 'studio') { seek(0); play() } })
function ProjectPage({ p, open, back }: { p: Saved; open: (o: Opened) => void; back: () => void }) {
  const cover = useCover(p), face = useFace(), thumb = (x: number, y: number, w: number, r = 4, fill = cover) => <Box x={x} y={y} w={w} h={w} style={{ width: least(w), borderRadius: r, background: fill }} />
  const version = (y: number, r: Saved['revs'][number]) => <div key={r.id}>
    {thumb(16, y, 48)}<B x={16} y={y} label="Play" run={() => playSaved(p.id, r.id)} style={{ width: least(48), color: '#fff' }}><Tri s={14} /></B>
    <T x={76} y={y} h={23}>{when(r.date)}</T><T x={76} y={y + 23} h={19} s={14} color={c('muted')}>You</T>
    <button className="abs" aria-label="View More" style={at(346, y, 48, 48)} onClick={e => open({ kind: 'version', at: box(e), id: p.id, rev: r.id })}><Dots /></button>
  </div>
  const chip = (x: number, label: string, icon: P, run: () => void) => <B x={x} y={327} w={50} h={39} label={label} run={run} style={{ borderRadius: 20, background: c('muted', 14) }}><Ic n={icon} s={20} /></B>
  return <>
    <div className="tx-scroll" style={{ top: 80, bottom: 50 }}><div style={{ position: 'relative', top: -80, height: 325 + Math.max(1, p.revs.length - 1) * 64 }}>
      {thumb(16, 96, 88, 6)}
      <T x={120} y={111} h={23} s={18} style={{ maxWidth: 260, overflow: 'hidden' }}>{own(p.name)}</T>
      <Box x={120} y={146} w={24} h={24} style={{ width: least(24), borderRadius: 12, background: face }} /><T x={152} y={146}>You</T>
      <Box x={0} y={200} w={402} h={1} style={{ background: c('muted', 30) }} />
      <T x={16} y={221} w={620}>Current Version</T>
      {version(263, p.revs[0])}
      {chip(16, 'Download', 'download', () => tx.set({ sheet: 'saveas', rev: undefined }))}
      <B x={282} y={327} w={104} h={39} run={() => openSaved(p.id)} style={{ borderRadius: 20, background: c('brand'), color: c('on-brand'), gap: 9, fontSize: 16, fontWeight: 600 }}><Ic n="tracks" s={18} w={2.2} />Studio</B>
      {p.revs.length > 1 && <T x={16} y={390}>Version History</T>}
      {p.revs.slice(1).map((r, i) => version(420 + i * 64, r))}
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
  // A song that a person opened in a folder goes back to it.
  const sets = useFolders(), set = sets.find(f => f.id === s.folder), inside = s.page === 'add' || /^(project|settings)$/.test(s.page) && !!s.id && !!set?.songs.includes(s.id)
  const shut = () => tx.set({ sheet: null }), up = () => tx.set(inside ? { page: 'set' } : { page: '', folder: undefined })
  useBack(() => s.sheet ? shut() : s.page ? up() : ui.set({ slot: null }))
  const dialog = (children: ReactNode) => <Fade onClose={shut}><div role="dialog" className="ask light" style={{ padding: 24, fontWeight: 450 }}>{children}</div></Fade>
  return <div className="page light bar24 library" data-top={s.page === 'project' ? undefined : 'card'}>
    {s.page === 'me' ? <Me back={up} /> : s.page === 'set' && set ? <FolderPage f={set} back={up} more={(at, id) => open(id ? { kind: 'project', at, id } : { kind: 'folder', at, id: set.id })} /> : s.page === 'add' && set ? <AddSongs f={set} sort={order(s.sort)} back={up} /> : s.page === 'folder' && s.folder ? <Folder name={s.folder} open={open} back={up} /> : s.page === 'project' && p ? <ProjectPage p={p} open={open} back={up} /> : s.page === 'settings' && p ? <Settings p={p} back={up} /> : <List open={open} />}
    {s.ask && <FolderBox ask={s.ask} />}
    {menu && <Drop at={menu.at} w={menu.kind === 'sort' ? 175 : menu.kind === 'project' ? 213 : 177} onClose={() => open(null)} items={
      menu.kind === 'sort' ? ['Date Modified', 'Name', 'Date Created'].map(l => ({ label: l, check: s.sort === l, run: () => tx.set({ sort: l }) }))
        : menu.kind === 'deleted' ? [{ label: 'Restore', icon: 'history', run: () => { restoreProject(menu.id!).then(() => say('Project restored')) } }, { label: 'Delete Forever', icon: 'trash', danger: true, run: () => setKill(menu.id!) }]
        : menu.kind === 'version' ? [{ label: 'Download', run: () => tx.set({ sheet: 'saveas', rev: menu.rev }) }, { label: 'Open in Studio', run: () => { openSaved(menu.id!, menu.rev) } }]
        : menu.kind === 'folder' ? [{ label: 'Rename', icon: 'edit', run: () => tx.set({ ask: { kind: 'name', id: menu.id! } }) }, { label: 'Delete', icon: 'trash', danger: true, run: () => tx.set({ ask: { kind: 'delete', id: menu.id! } }) }]
          : projectItems(menu.id!, menu.kind === 'project')} />}
    {s.sheet === 'audio' && p && dialog(<>
      <span className="t" style={{ fontSize: 20, lineHeight: '27px', fontWeight: 600, marginBottom: 14 }}>Audio</span>
      <Files p={p} rev={s.rev} />
    </>)}
    {s.sheet === 'mixdown' && <Ask light text="Generating your mixdown. It might take some time, just wait a bit and do not leave this page in the meantime." onClose={shut} buttons={[['Got It', shut]]} />}
    {s.sheet === 'saveas' && dialog(<>
      <span className="t" style={{ fontSize: 20, lineHeight: '27px', fontWeight: 600, marginBottom: 14 }}>Save As</span>
      {['Audio', 'Video', 'Image', 'Project'].map(t => <button key={t} onClick={() => { shut(); if (t === 'Project') void sendProject(s.id!, s.rev); else if (t === 'Audio' && p) tx.set({ sheet: 'audio' }); else if (t === 'Image' && p) shareCover(p).catch(() => say('The image could not be saved')); else if (p) openSaved(p.id, s.rev).then(() => { if (ui.get().screen === 'studio') ui.set({ slot: 'videoMix', panel: 'song' }) }) }} style={LINE}>{t}</button>)}
    </>)}
    {kill && <Ask light title="Delete this project forever?" onClose={() => setKill(null)} buttons={[['Cancel', () => setKill(null)], ['Delete', () => { setKill(null); deleteForever(kill).then(() => say('Project deleted forever')) }, true]]} />}
    {s.sheet === 'delete' && p && <Ask light title={`Delete “${own(p.name)}”?`} onClose={shut} buttons={[['Cancel', shut], ['Delete', () => { tx.set({ sheet: null, page: s.page === 'set' || inside ? 'set' : '' }); deleteProject(p.id).then(() => say('Project deleted')) }, true]]} />}
  </div>
}
