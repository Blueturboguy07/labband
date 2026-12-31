// The folders of the Library: the page of one folder, the choice of its songs, and the small boxes for its name. The data is in web/folders.ts.
import { useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { Ask, Dialog, DialogButtons, Fade, Field } from '../../ui'
import { Cover } from '../../screens/Crop'
import { ago, Nav } from '../../screens/Create'
import { useLift } from '../../screens/Mixer'
import { freshId, ui } from '../../store'
import { library, type Saved } from '../../keep'
import { addSongs, deleteFolder, folderOf, folders, makeFolder, moveSong, nameFolder, songsOf, takeOut, timeOf, useFolders, type Folder } from '../../folders'
import { at, B, Box, c, card, dark, Dots, Ic, Plus, tx } from './parts'
import { own, t } from '../../lang'

const failed = () => ui.set({ toast: 'This phone could not save the change' }), say = (toast: string) => ui.set({ toast })
const muted: CSSProperties = { color: c('muted') }
/** "3 songs • 12:34" */
export const about = (songs: Saved[]) => songs.length ? `${songs.length === 1 ? '1 song' : `${songs.length} songs`} • ${timeOf(songs)}` : '0 songs'
/** The folder of a song, or "You". */
export const placeOf = (list: Folder[], p: Saved) => { const f = folderOf(p.id, list); return f ? own(f.name) : 'You' }
export const Tile = () => <i className="fold-tile"><Ic n="folder" s={26} w={1.6} /></i>

/** A song or a folder in a list of the Library: its picture and two lines. */
export const Line = ({ pic, name, sub }: { pic: ReactNode; name: string; sub: string }) => <>{pic}<span className="two"><span className="t">{name}</span><span className="t" style={muted}>{sub}</span></span></>
const Pic = ({ p }: { p: Saved }) => <Cover p={p} style={{ width: 50, height: 48, borderRadius: 4, flex: 'none' }} />

const Top = ({ title, sub, back, children }: { title: string; sub?: string; back: () => void; children?: ReactNode }) => <>
  <Box x={0} y={-100} w={402} h={180} style={card} />
  <B x={4} y={28} label="Go Back" run={back} style={{ color: c('light-text') }}><Ic n="back" w={2} /></B>
  <div className="fold-top" style={at(52, 28, 290, 48)}><span className="t">{title}</span>{sub && <span className="t" style={muted}>{sub}</span>}</div>
  {children}
</>

/** Hold a song and move it: the others go out of its way (as a card in the mixer). */
export function FolderPage({ f, back, more }: { f: Folder; back: () => void; more: (at: DOMRect, song?: string) => void }) {
  const all = useSyncExternalStore(library.on, library.get), songs = songsOf(f, all), page = useRef<HTMLDivElement>(null)
  const lift = useLift(page, (id, by) => { moveSong(id, by)?.catch(failed) })
  return <>
    <div ref={page} className="tx-scroll" style={{ ...card, top: 80, bottom: 50 }}>
      <div className="fold-bar"><p>{songs.length > 1 && 'Hold a song to move it'}</p>
        <button onClick={() => tx.set({ page: 'add' })} style={dark}><Plus /><span className="t">Add Songs</span></button></div>
      <div>{songs.map(p => <div key={p.id} className="mixrow fold-row" onPointerDownCapture={e => lift(e, p.id)}><div className="body">
        <button className="open" aria-label={own(p.name)} onClick={() => tx.set({ page: 'project', id: p.id })}><Line pic={<Pic p={p} />} name={own(p.name)} sub={`${timeOf([p])} • ${ago(p.date)}`} /></button>
        <button className="ms more" aria-label="View More" onClick={e => more(e.currentTarget.getBoundingClientRect(), p.id)}><Dots /></button>
      </div></div>)}</div>
      {!songs.length && <p className="fold-none">This folder has no songs yet</p>}
    </div>
    <Top title={own(f.name)} sub={about(songs)} back={back}><button className="abs" aria-label="View More" style={at(350, 28, 48, 48)} onClick={e => more(e.currentTarget.getBoundingClientRect())}><Dots /></button></Top>
    <Nav on="Library" />
  </>
}

/** All songs that are not in this folder. They come into it in the order of the taps. */
export function AddSongs({ f, sort, back }: { f: Folder; sort: (a: Saved, b: Saved) => number; back: () => void }) {
  const all = useSyncExternalStore(library.on, library.get), list = useFolders(), songs = all.filter(p => !f.songs.includes(p.id)).sort(sort), [on, setOn] = useState<string[]>([])
  const save = () => { if (on.length) addSongs(f.id, on).catch(failed); back() }
  return <>
    <div className="tx-scroll" style={{ ...card, top: 80, bottom: 50 }}>
      {songs.map(p => { const yes = on.includes(p.id); return <div key={p.id} className="fold-row"><button className="open" aria-label={own(p.name)} aria-pressed={yes} onClick={() => setOn(yes ? on.filter(s => s !== p.id) : [...on, p.id])}>
        <Line pic={<Pic p={p} />} name={own(p.name)} sub={`${placeOf(list, p)} • ${ago(p.date)}`} /><i className={yes ? 'fold-check on' : 'fold-check'}>{yes && <Ic n="check" s={16} w={2.6} />}</i></button></div> })}
      {!songs.length && <p className="fold-none">{all.length ? 'All your songs are in this folder' : 'Your saved projects show here'}</p>}
    </div>
    <Top title="Add Songs" sub={own(f.name)} back={back}>{on.length > 0 && <B x={350} y={28} label="Save" run={save}><Ic n="check" /></B>}</Top>
    <Nav on="Library" />
  </>
}

/** The box that is open over the Library. `song`: the song that goes into the folder. */
export type FolderAsk = { kind: 'name'; id?: string; song?: string } | { kind: 'delete'; id: string } | { kind: 'move'; song: string }
const shut = () => tx.set({ ask: null })
function Name({ id, song }: { id?: string; song?: string }) {
  const [first] = useState(() => t(own(folders.get().list.find(f => f.id === id)?.name ?? ''))), [name, setName] = useState(first), good = name.trim()
  const save = () => {
    if (!good) return
    shut()
    if (id) { if (name !== first) nameFolder(id, good).catch(failed) } else makeFolder(freshId(), good, song ? [song] : []).then(() => { if (song) say(`Moved to ${own(good)}`) }, failed)
  }
  return <Dialog light title={id ? 'Rename' : 'New Folder'} onClose={shut}><Field label="Folder name" value={name} onChange={setName} onEnter={save} /><DialogButtons yes={id ? 'Save' : 'Create'} off={!good} onYes={save} onNo={shut} /></Dialog>
}
function Move({ song }: { song: string }) {
  const list = useFolders(), now = folderOf(song, list)
  return <Fade onClose={shut}><div role="dialog" aria-label="Move to Folder" className="ask light fold-move"><h2>Move to Folder</h2><div>
    <button onClick={() => tx.set({ ask: { kind: 'name', song } })}><Plus s={18} /><span className="t">New Folder</span></button>
    {list.map(f => <button key={f.id} aria-pressed={f === now} onClick={() => { shut(); if (f !== now) addSongs(f.id, [song]).then(() => say(`Moved to ${own(f.name)}`), failed) }}><Ic n="folder" s={20} /><span className="t">{own(f.name)}</span>{f === now && <Ic n="check" s={20} />}</button>)}
  </div></div></Fade>
}
export function FolderBox({ ask }: { ask: FolderAsk }) {
  if (ask.kind === 'name') return <Name id={ask.id} song={ask.song} />
  if (ask.kind === 'move') return <Move song={ask.song} />
  return <Ask light title="Delete this folder?" text="Your songs stay in the Library." onClose={shut} buttons={[['Cancel', shut], ['Delete', () => { shut(); if (tx.get().page === 'set') tx.set({ page: '' }); deleteFolder(ask.id).then(() => say('Folder deleted'), failed) }, true]]} />
}
/** What the menu of a song has for folders. */
export const outOf = (song: string) => takeOut([song]).then(() => say('Removed from the folder'), failed)
