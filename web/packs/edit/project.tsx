// Save, publish, exit, export, import, input device and latency.
import { useEffect, useState, type ReactNode } from 'react'
import { Ask, Fade, Icon, Repeat, Sheet, Toggle, type IconName } from '../../ui'
import type { SlotProps } from '../../routes'
import { still, useBack } from '../../feel'
import { engine } from '../../engine'
import type { Format } from '../../formats'
import { keepPicture, leaveStudio, library, mayLeave, newProject, saveProject, usePicture, type Saved } from '../../keep'
import { PickCover } from '../../screens/Crop'
import { channelName, chooseChannel, chooseInput, device, inputs, say } from '../../device'
import { showInputs } from '../../native'
import { edit, freshId, nextColor, project, stop, track, ui } from '../../store'
import { isPhone } from '../../studio'
import { importFile } from '../move/bring'
import { tx } from '../tools/parts'
import { Range, T, at, pc } from './common'
import { locale, own, t } from '../../lang'
import { useWide } from '../../wide'

/** Saves a new version and says so. "View" opens the page of the project. */
async function save(name: string, more?: Partial<Saved>, cover?: string, view = true) {
  const { name: was, file } = project.get()
  let id: string
  try {
    id = await saveProject(name, more)
    if (cover) await keepPicture(id, cover)
  } catch {
    project.set({ name: was, file })
    ui.set({ toast: 'The project could not be saved' })
    return false
  }
  ui.set({ toast: view ? { text: 'Project saved', label: 'View', run: () => { if (!mayLeave()) return; tx.set({ page: 'project', id }); ui.set({ screen: 'create', slot: 'library', trackView: null, mixer: false }) } } : 'Project saved' })
  return true
}
/** The name of a new song that leaves with "Save", as in BandLab: "Untitled Dec 27, 2026, 7:52 AM". */
const dated = () => `${t('Untitled')} ${new Date().toLocaleString(locale(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`

const GENRES: [string, number, number, number][] = [
  ['Rock', 46, 568, 31], ['Pop', 125, 568, 26], ['Hip Hop', 199, 568, 54], ['R&B & Soul', 301, 568, 72], ['Electronic', 46, 607, 63], ['Jazz', 157, 607, 30], ['Folk', 236, 607, 27], ['Latin', 311, 607, 33],
  ['Classical', 46, 646, 57], ['Funk', 151, 646, 32], ['Blues', 231, 646, 35], ['Metal', 314, 646, 39], ['Country', 46, 685, 53], ['Reggae', 147, 685, 51], ['Christian & Gospel', 245, 685, 122],
  ['K–Pop', 46, 724, 43], ['Progressive Rock', 137, 724, 109], ['Afro', 293, 724, 29], ['House', 46, 763, 41], ['Dance & EDM', 135, 763, 90], ['Trap', 273, 763, 30], ['Punk', 46, 802, 33], ['Lo–fi', 127, 802, 33], ['Dancehall', 207, 802, 67],
  ['Baile Funk', 46, 841, 68], ['Desi-Trap', 162, 841, 63], ['Other', 273, 841, 39]]
const ICONS: IconName[] = ['guitar', 'mic', 'headphones', 'drum', 'sliders', 'note', 'wave', 'keys']

function Genres({ dy, value, pick }: { dy: number; value: string; pick: (g: string) => void }) {
  if (useWide()) return <div className="ed-genres" style={{ top: 562 + dy }}>{GENRES.map(([name], k) => <button key={name} className="ed-chip" aria-pressed={value === name} onClick={() => pick(name)}><Icon name={ICONS[k % ICONS.length]} size={14} /><span className="t">{name}</span></button>)}</div>
  return <>{GENRES.map(([name, x, y, w], k) => <button key={name} className="ed-chip" aria-pressed={value === name} style={{ left: pc(x - 30), width: pc(w + 38), top: y + dy - 6, padding: 0, background: value === name ? 'var(--text)' : undefined, color: value === name ? 'var(--ink)' : undefined, fontWeight: 620 }} onClick={() => pick(name)}>
    <Icon name={ICONS[k % ICONS.length]} size={14} /><span className="t">{name}</span></button>)}</>
}

const Row = ({ top, label, icon, onClick }: { top: number; label: string; icon: IconName; onClick: () => void }) =>
  <button style={at(16, top, { right: 16, height: 48, borderRadius: 8, background: 'var(--surface-1)', justifyContent: 'flex-start', paddingLeft: 56 })} onClick={onClick}>
    <span style={at(16, 12, { color: 'var(--muted)', display: 'flex' })}><Icon name={icon} /></span><span className="t" style={{ fontSize: 16, fontWeight: 450 }}>{label}</span>
    <span style={{ position: 'absolute', right: 8, top: 16 }}><Icon name="chevron" size={16} /></span></button>

const Label = ({ y, children }: { y: number; children: ReactNode }) => <T x={16} y={y}>{children}</T>

function Form({ publish, start, close }: { publish: boolean; start: number; close: () => void }) {
  const p = project.use()
  // A name that the user does not change is saved in English.
  const [first] = useState(() => t(own(p.name ?? 'Untitled'))), [name, setName] = useState(first), [about, setAbout] = useState('')
  const [genre, setGenre] = useState(publish ? '' : 'Other'), [more, setMore] = useState(start > 300 && !publish || start >= 450)
  const file = library.get().find(f => f.id === p.file)
  const [flags, setFlags] = useState([publish && !!file?.explicit, false]), [style, setStyle] = useState(0), [cover, setCover] = useState<string>(), mine = usePicture(file ?? { id: '' }), shown = cover ?? mine
  const done = () => { if (publish) ui.set({ toast: 'Publishing is not available yet' }); else save(name === first ? p.name ?? 'Untitled' : name.trim() || 'Untitled', { about, genre, forks: flags[0], explicit: flags[1] }, cover); close() }
  const flag = (k: number, label: string, top: number) => <div style={{ position: 'absolute', right: 28, top }}><Toggle label={label} checked={flags[k]} onChange={v => setFlags(flags.map((f, j) => j === k ? v : f))} /></div>
  // Positions are the screen positions of the reference at scroll 0. On a phone on its side, the page is 648 px wide in the middle; `up`: the genres need less height there.
  const g = publish ? 137 : 0, wide = useWide(), up = wide ? 90 : 0, full = wide ? 'calc(100% - 32px)' : pc(370)
  const scroll = (e: HTMLDivElement | null) => { if (e && !e.dataset.set) { e.scrollTop = start; e.dataset.set = '1' } }
  const bars = Array.from({ length: 48 }, (_, i) => 30 + Math.abs(Math.sin(i * (1.7 + style))) * 130)
  return <div className="page ed-page">
    <div ref={scroll} style={at(0, 56, { right: 0, bottom: 0, overflowY: 'auto', scrollbarWidth: 'none' })}>
      <div style={{ position: 'relative', top: -56, height: (publish ? 1370 : more ? 1200 : 1000) - up, ...(wide && { width: 'min(100%, 680px)', margin: '0 auto' }) }}>
        {publish ? <>
          <button aria-label="Cover style" style={at(16, 140, { right: 16, height: 240, gap: 3 })} onClick={() => setStyle((style + 1) % 4)}>
            {bars.map((h, i) => <i key={i} style={{ width: 4, height: h, borderRadius: 2, background: 'var(--grip)' }} />)}
            <i style={{ position: 'absolute', left: 'calc(50% - 73px)', top: 47, width: 146, height: 146, background: 'var(--tick)' }} /></button>
          <span className="ed-tip" style={at(85, 392, { ...(wide && { left: 'calc(50% - 116px)' }), height: 55, lineHeight: '19px', padding: '8px 13px', whiteSpace: 'pre-line', width: 232, letterSpacing: 0 })}>{'Swipe to pick how your track\nwill look in Feed and Track Page'}</span>
          {[0, 1, 2, 3].map(k => <i key={k} style={at(182 + k * 12, 473, { ...(wide && { left: `calc(50% + ${k * 12 - 19}px)` }), width: 6, height: 6, borderRadius: 3, background: k === style ? 'var(--text)' : 'var(--tick)' })} />)}
          <Label y={550}>Description</Label><T x={0} y={550} color="var(--muted)" style={{ left: 'auto', right: 16 }}>{`${about.length}/250`}</T>
          <textarea className="ed-field" aria-label="Description" maxLength={250} value={about} onChange={e => setAbout(e.target.value)} style={{ top: 581, height: 116, ...(wide && { width: full }) }} />
        </> : <>
          <PickCover onPick={setCover} style={at(0, 80, { left: 'calc(50% - 42px)', width: wide ? 80 : 84, height: wide ? 80 : 84, borderRadius: 8, background: shown ? `url(${shown}) center / cover` : 'var(--surface-1)', color: 'var(--muted)' })}>{!shown && <Icon name="note" size={36} />}</PickCover>
          <Label y={188}>Name</Label>
          <input className="ed-field" aria-label="Name" value={name} onChange={e => setName(e.target.value)} style={wide ? { top: 211, height: 38, width: full, padding: '7px 12px' } : { top: 206, height: 48, width: full }} />
          <Label y={273}>Description</Label><T x={0} y={273} color="var(--muted)" style={{ left: 'auto', right: 16 }}>{`${about.length}/250`}</T>
          <textarea className="ed-field" aria-label="Description" maxLength={250} value={about} onChange={e => setAbout(e.target.value)} style={{ top: 298, height: 116, width: full }} />
          <Label y={436}>Mastering</Label>
          <Row top={463} label={p.mastering ?? 'None'} icon="sliders" onClick={() => ui.set({ slot: 'studioMastering' })} />
        </>}
        <Label y={535 + (publish ? 170 : 0)}>Genres</Label>
        <Genres dy={publish ? 166 : g} value={genre} pick={setGenre} />
        <T x={0} y={(publish ? 1040 : 874) - up} size={12} line={16} color="var(--muted)" style={{ left: publish ? 16 : '50%', transform: publish ? undefined : 'translateX(-50%)' }}>Choose the right genre to find your target audience.</T>
        {publish && <><Label y={1071 - up}>Mastering</Label><Row top={1094 - up} label={p.mastering ?? 'None'} icon="note" onClick={() => ui.set({ slot: 'studioMastering' })} /></>}
        <button style={at(16, (publish ? 1158 : 926) - (wide ? 97 : 0), { right: 16, height: wide ? 33 : 19, justifyContent: 'space-between' })} onClick={() => setMore(!more)}><span className="t" style={{ fontWeight: 450 }}>Additional Settings</span><Icon name={more ? 'up' : 'down'} size={16} /></button>
        {more && !publish && <div className="ed-card" style={at(16, 953 - up, { right: 16, height: 200 })}>
          <T x={16} y={12} size={16} line={22}>Allow Forks</T><span style={{ position: 'absolute', left: 16, top: 36, width: 270, color: 'var(--muted)', fontSize: 12, lineHeight: '16px' }}>Enabling forks lets others start their projects using your published revisions and feature them in their videos, helping your music reach more listeners.</span>
          {flag(0, 'Allow Forks', -941)}
          <T x={16} y={125} size={16} line={22}>Explicit Content</T><T x={56} y={174} size={16} line={22}>Select Band</T><span style={at(16, 173, { display: 'flex' })}><Icon name="people" /></span>
        </div>}
        {more && !publish && <>{flag(0, 'Allow Forks', 989 - up)}{flag(1, 'Explicit Content', 1065 - up)}</>}
        {more && publish && <><div className="ed-card" style={at(16, 1194 - up, { right: 16, height: 130 })} />
          <T x={28} y={1207 - up} size={16} line={22}>Explicit Content</T>{flag(0, 'Explicit Content', 1194 - up)}
          <T x={28} y={1258 - up} size={16} line={22}>Unlisted</T>{flag(1, 'Unlisted', 1258 - up)}
          <span style={{ position: 'absolute', left: 28, top: 1281 - up, width: wide ? 'calc(100% - 140px)' : 290, color: 'var(--muted)' }}>An unlisted track will be public but it won’t appear in public feeds. <u>Learn More</u></span></>}
      </div>
    </div>
    <div style={at(0, 0, { right: 0, height: 56, background: 'var(--bg)' })}>
      <button aria-label="Back" style={at(4, 4, { width: 48, height: 48 })} onClick={() => close()}><Icon name="back" /></button>
      <T x={52} y={16} size={18} line={24} weight={620}>{publish ? 'Publish Revision' : 'New Project'}</T>
      <button aria-label="Done" style={{ position: 'absolute', right: 4, top: 4, width: 48, height: 48 }} onClick={done}><Icon name="check" /></button>
    </div>
  </div>
}

export function Save({ close }: SlotProps) {
  const panel = ui.use(u => u.panel)
  const [page, at0 = '0'] = (panel ?? '').split(':')
  const shut = () => { ui.set({ panel: null }); close() }
  if (page === 'form' || page === 'publish') return <Form publish={page === 'publish'} start={+at0} close={shut} />
  // A project that is in the Library already gets a new version at once.
  const again = () => { const p = project.get(); if (!p.file) return ui.set({ panel: 'form' }); shut(); save(p.name ?? 'Untitled') }
  const rows: [string, IconName, () => void][] = [['Save', 'save', again], ['Publish', 'globe', () => ui.set({ panel: 'publish' })], ['Record Video', 'target', () => ui.set({ slot: 'videoMix', panel: 'song' })]]
  return <Fade onClose={shut}><div className="ask" role="dialog" aria-label="Project Actions" style={{ height: 251, padding: 0, borderRadius: 8 }}>
    <T x={16} y={18} size={20} line={25} weight={450}>Project Actions</T>
    {rows.map(([label, icon, run], k) => <button key={label} style={at(0, 61 + k * 63.5, { right: 0, height: 63.5, borderTop: '1px solid var(--line-strong)', justifyContent: 'flex-start', paddingLeft: 48, fontSize: 16, fontWeight: 450 })} onClick={run}>
      <span style={at(16, 21, { color: 'var(--muted)', display: 'flex' })}><Icon name={icon} size={20} /></span><span className="t">{label}</span></button>)}
  </div></Fade>
}

/** No form, also for a new song. A save that fails keeps the Studio open. */
export const saveAndLeave = async () => { const p = project.get(); if (await save(p.name ?? (p.file ? 'Untitled' : dated()), undefined, undefined, !p.file)) leaveStudio() }

/** Leaving with changes: save, or discard after a second question. */
export function Exit({ close }: SlotProps) {
  const [sure, setSure] = useState(false)
  const keep = () => { close(); void saveAndLeave() }
  if (sure) return <Ask title="Discard all changes?" text="All your changes will be lost." onClose={close} buttons={[['Cancel', close], ['Discard Changes', leaveStudio, true]]} />
  return <Ask text="Do you want to save all changes before leaving Studio?" onClose={close} buttons={[['Cancel', close], ['Discard', () => setSure(true), true], ['Save', keep]]} />
}

export function Export({ close }: SlotProps) {
  // Back does nothing until the file is ready.
  useBack(() => {})
  useEffect(() => {
    if (still()) return
    let live = true
    const { target, panel } = ui.get(), p = project.get(), t = p.tracks.find(t => t.id === target)
    const name = [p.name ?? 'New Project', t?.name].filter(Boolean).join(' - ')
    stop().then(() => engine.share(name, (panel ?? 'm4a') as Format, t?.id)).then(() => live && close(), e => { if (live) { close(); ui.set({ toast: say(e) }) } })
    return () => { live = false }
  }, [])
  return <Loading />
}
const Loading = () => <div className="ed-busy"><i style={at(0, 0, { left: 'calc(50% - 2px)', top: 'calc(50% - 23px)', width: 4, height: 4, borderRadius: 2, background: 'var(--text)' })} />
  <span style={at(0, 0, { top: 'calc(50% - 9px)', right: 0, textAlign: 'center', fontSize: 16, fontWeight: 620 })}>Loading...</span></div>

/** The system file picker, then a bar at the top. The new track starts at bar 1; the playhead does not move. */
export function Import({ close }: SlotProps) {
  const [part, setPart] = useState(still() ? .37 : -1)
  // Like the X. Without it, Back left the Studio and the import with it.
  useBack(close)
  useEffect(() => {
    if (still()) return
    let live = true
    // Android closed the app behind the file window and opened this song again: the chosen file waits.
    const late = ui.get().panel === 'late'
    // A new project can also start from a ZIP or from many tracks.
    const work = (v: number) => { if (live) setPart(v) }
    ;(isPhone && !late && !project.get().tracks.length ? importFile(work, () => live) : engine.pick(work, late ? { late } : { track: true })).then(c => {
      if (!live) return
      if (c === 'many') { leaveStudio(); ui.set({ screen: 'create', slot: 'move', panel: null }); return }
      close()
      if (!c) return
      if (ui.get().screen === 'create') newProject()
      const p = project.get(), id = freshId(), region = freshId()
      edit({ tracks: [...p.tracks, track(id, c.name.replace(/\.[^.]*$/, ''), nextColor(), [{ id: region, start: 0, dur: c.seconds, len: c.seconds, offset: 0, clip: c.clip || undefined, wave: c.clip ? 'silent' : 'beat' }])] })
      project.set({ selectedTrack: id, selectedRegion: region })
      ui.set({ screen: 'studio', mixer: false, trackView: null })
    }, e => { const toast = say(e); if (live) { close(); ui.set({ toast }) } })
    return () => { live = false }
  }, [])
  // The file window of a slow phone needs a moment. A second tap must not open another page: that would end the import.
  if (part < 0) return <Loading />
  return <div className="ed-busy"><T x={12} y={16} style={{ top: 'calc(var(--st) + 16px)' }}>Importing...</T><i style={at(0, 0, { top: 'calc(var(--st) + 52px)', width: `${part * 100}%`, height: 3, background: 'var(--text)' })} />
    <button aria-label="Cancel" style={{ position: 'absolute', right: 4, top: 'calc(var(--st) + 2px)', width: 48, height: 48 }} onClick={close}><Icon name="close" /></button></div>
}

/** One choice of a list, on a sheet as high as the list. A choice with a kind is higher. */
function Choices<K extends string | number>({ title, rows, chosen, choose, note, close }: { title: string; rows: { key: K; name: string; kind?: string }[]; chosen: K; choose: (key: K) => void; note?: string; close: () => void }) {
  const high = rows.reduce((h, r) => h + (r.kind ? 62 : 48), 0)
  return <Sheet top={670 - Math.max(0, high - 110 + (note ? 40 : 0))} onClose={close}>
    <span className="sheet-title" style={{ top: 14 }}>{title}</span>
    <div className="card" style={at(16, 62, { right: 16, background: 'var(--surface-3)' })}>
      {rows.map(({ key, name, kind }) =>
        <button key={key} className="row" aria-pressed={chosen === key} style={{ height: kind ? 62 : 48, paddingLeft: 32 }} onClick={() => choose(key)}>
          <span style={{ textAlign: 'left' }}><span className="t" style={{ fontSize: 16, lineHeight: '22px' }}>{name}</span>{kind && <span className="t" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>{kind}</span>}</span>
          {chosen === key && <Icon name="check" size={16} />}</button>)}
    </div>
    {note && <p style={at(32, 62 + high + 14, { right: 32, margin: 0, fontSize: 14, lineHeight: '20px', color: 'var(--muted)' })}>{note}</p>}
  </Sheet>
}
/** The microphones that are connected now. A headset that comes or goes changes the list. */
export function InputDevice({ close }: SlotProps) {
  const { list, chosen } = inputs.use(), { route } = device.use(), [why, setWhy] = useState('')
  useEffect(() => { showInputs().then(setWhy) }, [route])
  return <Choices title="Input Device" rows={[{ key: '', name: 'System Preference' }, ...list.map(x => ({ ...x, name: own(x.name) }))]} chosen={chosen} choose={chooseInput} note={why} close={close} />
}
/** The sockets of a box with more than one. */
export function InputChannel({ close }: SlotProps) {
  const { channels, channel } = inputs.use(), all = Array.from({ length: channels }, (_, i) => i + 1)
  return <Choices title="Input Channel" rows={[...all, ...channels > 1 ? [0] : []].map(key => ({ key, name: channelName(key) }))} chosen={channel} choose={chooseChannel} close={close} />
}

export function Latency({ close }: SlotProps) {
  const { panel } = ui.use(), wide = useWide()
  const [step, setStep] = useState(panel === 'step2' ? 2 : 1), [ms, setMs] = useState(0), { latency } = device.use()
  const own = () => { setMs(Math.round(latency.measuredMs ?? latency.usedMs)); setStep(5) }, move = (by: number) => setMs(v => Math.min(500, Math.max(0, v + by)))
  const save = (v: number | null) => engine.setDelay(v).then(close, e => ui.set({ toast: say(e) }))
  const test = () => {
    setStep(3)
    stop().then(() => engine.delay()).then(v => { setMs(Math.round(v)); setStep(4) }, e => { setStep(2); ui.set({ toast: say(e) }) })
  }
  const centre = (top: number, width: number, children: ReactNode, more?: object) => <p style={at(0, top, { left: `calc(50% - ${width / 2}px)`, width, margin: 0, textAlign: 'center', ...more })}>{children}</p>
  const button = (top: number, width: number, label: string, run: () => void) => <button className="ed-pill" style={at(0, top, { left: `calc(50% - ${width / 2}px)`, width, height: 46 })} onClick={run}><span className="t">{label}</span></button>
  const link = (top: number, label: string, run: () => void) => <button style={at(0, top, { left: 'calc(50% - 80px)', width: 160, height: 40, fontWeight: 620 })} onClick={run}><span className="t">{label}</span></button>
  return <div className="page ed-page">
    <button aria-label="Back" style={at(4, 4, { width: 48, height: 48 })} disabled={step === 3} onClick={() => step === 2 || step === 5 ? setStep(1) : close()}><Icon name="back" /></button>
    {/* On its side, all parts stand under each other and the page scrolls. */}
    <div className={wide ? 'ed-flow' : 'contents'}>
    {step === 1 ? <>
      {!wide && <i style={at(0, 56, { right: 0, height: 140, background: 'linear-gradient(165deg, var(--link) 0 45%, transparent 45% 55%, var(--track-3) 55% 80%, transparent 80%)', opacity: .7 })} />}
      {centre(232, 354, 'Keep your recordings in sync with your project', { fontSize: 22, lineHeight: '29px', fontWeight: 620 })}
      {centre(314, 338, 'Latency is the delay between you playing a sound and the Studio recording it. Therefore, even if the timing of your performance is tight, your recordings may be delayed, causing an echo during playback.')}
      {centre(427, 338, 'By testing your device’s latency, Studio can correct it automatically. Just keep in mind that using wireless headphones will introduce additional latency that Studio cannot compensate for. It is recommended to only use wired connections when recording in Studio!')}
      {button(549, 183, latency.measuredMs === null ? 'Set Up Latency Test' : 'Retake Test', () => setStep(2))}
      <button style={at(0, 631, { left: 'calc(50% - 72px)', width: wide ? 'auto' : 144, height: wide ? 32 : 16, fontSize: 12, fontWeight: 450, gap: 8 })} onClick={() => ui.set({ toast: 'Use wired headphones for the best result' })}><Icon name="info" size={20} /><span className="t">Learn more about latency</span></button>
      {link(659, 'Advanced Settings', own)}
    </> : step === 3 ? <>
      <i className="vx-spin" style={at(0, 300, { left: 'calc(50% - 16px)', width: 32, height: 32 })} />
      {centre(360, 330, 'Testing...', { fontSize: 22, lineHeight: '30px', fontWeight: 620 })}
      {centre(402, 300, 'Keep the phone still and stay quiet.')}
    </> : step === 4 ? <>
      {centre(297, 330, `Your latency is ${ms} ms`, { fontSize: 22, lineHeight: '30px', fontWeight: 620 })}
      {centre(339, 300, 'Studio now moves every new recording by this time. Run the test again when you change your headphones.')}
      {button(549, 111, 'Done', close)}
      {link(611, 'Retake Test', () => setStep(2))}{link(651, 'Advanced Settings', own)}
    </> : step === 5 ? <>
      {centre(232, 330, 'Advanced Settings', { fontSize: 22, lineHeight: '30px', fontWeight: 620 })}
      {centre(274, 320, 'Set the delay by hand when the test does not work. Record a short clap to a beat, then change the number until both are together. A higher number moves new recordings earlier.')}
      <div className={wide ? 'ed-flowrow' : 'contents'}>{centre(388, 160, `${ms} ms`, { fontSize: 28, lineHeight: '48px', fontWeight: 620 })}
      {([['minus', -1, 'calc(50% - 128px)'], ['plus', 1, 'calc(50% + 80px)']] as [IconName, number, string][]).map(([icon, by, left]) => <Repeat key={icon} style={{ position: 'absolute', top: 388, left, width: 48, height: 48 }} run={() => move(by)}><span aria-label={by > 0 ? '1 ms more' : '1 ms less'} style={{ display: 'flex' }}><Icon name={icon} /></span></Repeat>)}</div>
      <Range label="Delay" values={[ms / 500]} style={wide ? { width: '100%' } : { position: 'absolute', left: 32, right: 32, top: 460 }} onChange={([v]) => setMs(Math.round(v * 500))} />
      {button(549, 111, 'Save', () => save(ms))}
      {latency.measuredMs !== null && link(611, 'Remove', () => save(null))}
    </> : <>
      {centre(297, 250, 'Before We Begin', { fontSize: 22, lineHeight: '30px', fontWeight: 620 })}
      {([['headphones', 'Unplug any headphones'], ['target', 'Find a quiet location'], ['speaker', 'A few beeps will be played.']] as [IconName, string][]).map(([icon, text], k) => <div key={text} className={wide ? 'ed-flowstep' : undefined}>
        <span style={at(49, 379 + k * 64, { display: 'flex' })}><Icon name={icon} /></span><T x={102} y={381 + k * 64}>{text}</T></div>)}
      {button(587, 111, 'Start Test', test)}{link(645, 'Advanced Settings', own)}
    </>}
    </div>
  </div>
}
