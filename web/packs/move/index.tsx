// "Bring your songs from BandLab": the page after the sign-in, and later behind Import File, the Library and the share list of the phone.
import { useEffect, useState, type ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { Ask, Dialog, DialogButtons, Field, Icon, NumberDialog, type IconName } from '../../ui'
import { useBack } from '../../feel'
import { ui } from '../../store'
import { afterVideo } from '../../late'
import { closeReport } from '../../report'
import type { SlotProps } from '../../routes'
import { add, cancel, choose, dropRow, finish, fromBandLab, lengthOf, markSeen, move, plainSong, ready, room, setName, setTempo, toggleRow, working, type Row, type Song } from './bring'
import { pairs } from './names'
import './move.css'
import { own } from '../../lang'

const IPHONE = Capacitor.getPlatform() === 'ios'
const time = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`
/** A button of BandLab, so the user finds it there. */
const Key = ({ icon, children }: { icon?: IconName; children?: ReactNode }) => <b className="mv-key">{icon && <Icon name={icon} size={16} />}{children}</b>

/** A function, because the language is not known when the file loads. */
const ways = (): { id: string; label: string; steps: ReactNode[] }[] => [
  { id: 'web', label: 'On a Computer', steps: [
    <>Open <b>bandlab.com</b> and log in. Go to your <Key>Library</Key>.</>,
    <>Click <Key icon="dots" /> next to a song, then <Key>Download Stems</Key>. Choose <Key>WAV</Key>.</>,
    <>Download the finished song too. LabBand uses it to check the level of every track.</>,
    <>Send the files to this phone with {IPHONE ? 'AirDrop or iCloud Drive' : 'Quick Share, Google Drive or a cable'}. A ZIP is fine.</>,
    <>Tap <Key>Choose Files</Key> below and select all files of one song.</>,
  ] },
  { id: 'app', label: 'In the BandLab App', steps: [
    <>Open the song in the BandLab Studio. Tap <Key icon="mixer">Mix View</Key> at the bottom left.</>,
    <>Tap <Key icon="dots" /> on a track, then <Key>Export as WAV</Key>.</>,
    <>Choose <b>LabBand</b> in the list of apps. The track comes to this page.</>,
    <>Go back to BandLab and send the next track, until all tracks are here.</>,
    ...IPHONE ? [] : [<>Or take all tracks in one step: BandLab also keeps every export in your <b>Downloads</b> folder. Tap <Key>Choose Files</Key> below.</>],
    <>Drums and instruments also have <Key>Export as MIDI</Key>. Send it too, and you can edit the notes here.</>,
  ] },
]

function How() {
  const [way, setWay] = useState('web'), list = ways(), now = list.find(w => w.id === way)!
  return <>
    <h1>Bring your songs from BandLab</h1>
    <p>Every track keeps its place, its level and its sound. Your songs stay on this phone.</p>
    <div className="mv-ways" role="tablist">{list.map(w => <button key={w.id} role="tab" aria-selected={w.id === way} onClick={() => setWay(w.id)}>{w.label}</button>)}</div>
    <ol>{now.steps.map((s, i) => <li key={way + i}><i>{i + 1}</i><span>{s}</span></li>)}</ol>
    <div className="mv-notes">
      <p><Icon name="warn" size={18} /><span>BandLab says that free accounts cannot open projects in its Studio from January 22, 2027. Songs and stems stay available to download.</span></p>
      <p><Icon name="info" size={18} /><span>Effects are a part of the exported sound. The song sounds the same, but you cannot switch the old effects off.</span></p>
    </div>
  </>
}

const CHECK = {
  same: 'Checked: the tracks add up to your finished song.',
  levels: 'Checked: every fader and pan knob is set like in your finished song.',
  other: 'Your finished song does not match the sum of the tracks, for example because of mastering. It comes along as a muted track, so you can compare.',
}
const FROM: Record<Song['from'], string> = { notes: 'From your MIDI file', file: 'From your files', name: 'From the file name', guess: 'Estimated from the sound. Change it if it is wrong', hand: '', '': 'Not found. Type the tempo' }

function Line({ song, r }: { song: Song; r: Row }) {
  const [part, setPart] = useState(0), work = r.state === 'work', mix = song.mix === r.id
  useEffect(() => { if (!work) return; const t = setInterval(() => setPart(working() * 100), 80); return () => clearInterval(t) }, [work])
  const n = r.parts.length, info = r.state === 'wait' ? 'Waiting' : work ? 'Reading' : r.state === 'bad' ? r.error : r.kind === 'notes' ? `Notes · ${r.lines.reduce((s, l) => s + l.notes.length, 0)}` : !n ? 'Silent. It comes as an empty track' : `${time(r.seconds)}${n > 1 ? ` · ${n} regions` : ''}`
  return <div className="mv-row" data-state={r.state}>
    <span className="kind"><Icon name={r.state === 'bad' ? 'warn' : mix ? 'sliders' : r.kind === 'notes' ? 'note' : 'wave'} size={20} /></span>
    <span className="what"><b>{mix ? 'Finished Song' : own(r.title)}</b><small>{info}{r.muted && r.state === 'ok' && n + r.lines.length > 0 ? ' · Muted' : ''}</small>{work && <em style={{ width: `${part}%` }} />}</span>
    {r.state === 'ok' && n + r.lines.length > 0 && <button aria-label={r.muted ? `Unmute ${own(r.title)}` : `Mute ${own(r.title)}`} aria-pressed={r.muted} onClick={() => toggleRow(song.id, r)}><Icon name="speaker" size={20} /></button>}
    {!work && <button aria-label={`Leave out ${r.title}`} onClick={() => dropRow(song.id, r)}><Icon name="close" size={18} /></button>}
  </div>
}

/** `open`: the song that the tracks go into has its own tempo. */
function Found({ song, open }: { song: Song; open: boolean }) {
  const [edit, setEdit] = useState<'' | 'name' | 'tempo'>(''), [name, setText] = useState(song.name), done = !song.rows.some(r => r.state === 'wait' || r.state === 'work')
  const tracks = song.rows.filter(r => r.id !== song.mix && r.kind === 'sound').length || song.rows.reduce((n, r) => n + (r.lines.length || 1), 0), mb = room(song) / 1e6
  // A MIDI track with no sound of its own plays on an instrument of LabBand, so it sounds different.
  const titles = (kind: Row['kind']) => song.rows.filter(r => r.kind === kind && r.state !== 'bad').map(r => r.title), notesOnly = done && pairs(titles('sound'), titles('notes')).includes(-1)
  const save = () => { if (name.trim()) setName(song.id, name.trim()); setEdit('') }
  return <section className="mv-song">
    <button className="name" aria-label="Rename Song" onClick={() => { setText(song.name); setEdit('name') }}><b>{own(song.name || 'Imported Song')}</b><Icon name="pen" size={16} /></button>
    <small>{tracks} {tracks === 1 ? 'track' : 'tracks'}{lengthOf(song) > 0 ? ` · ${time(lengthOf(song))}` : ''}{done && mb > 1 ? ` · ${mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1000).toFixed(1)} GB`}` : ''}</small>
    {done && song.tempo > 0 && !open && <button className="tempo" onClick={() => setEdit('tempo')}><Icon name="metronome" size={20} /><span><b>{song.tempo} BPM</b>{FROM[song.from] && <small>{!song.from && fromBandLab(song) ? 'Not found. Type the tempo from BandLab' : FROM[song.from]}</small>}</span><Icon name="pen" size={16} /></button>}
    {song.check && <p className="mv-check" data-kind={song.check}><Icon name={song.check === 'other' ? 'info' : 'check'} size={18} /><span>{CHECK[song.check]}</span></p>}
    <div className="mv-rows">{song.rows.map(r => <Line key={r.id} song={song} r={r} />)}</div>
    {notesOnly && <p className="mv-check" data-kind="other"><Icon name="info" size={18} /><span>{fromBandLab(song) ? 'MIDI has the notes, not the sound. For the sound of BandLab, add the WAV of this track too.' : 'MIDI has the notes, not the sound. LabBand plays them with its own instruments.'}</span></p>}
    {edit === 'name' && <Dialog title="Song Name" onClose={() => setEdit('')}><Field label="Song name" value={name} onChange={setText} onEnter={save} /><DialogButtons yes="Rename" onYes={save} onNo={() => setEdit('')} /></Dialog>}
    {edit === 'tempo' && <NumberDialog title="Tempo" value={song.tempo} unit="BPM" min={40} max={240} onSave={v => setTempo(song.id, v)} onClose={() => setEdit('')} />}
  </section>
}

export function Move({ close }: SlotProps) {
  const { songs, busy, copying } = move.use(), first = ui.use(u => u.panel === 'first'), into = ui.use(u => u.panel === 'into'), [ask, setAsk] = useState(false), [saving, setSaving] = useState(false)
  const some = songs.length > 0 || copying || busy, good = ready(songs)
  const leave = () => { markSeen(); cancel(); ui.set({ panel: null }); close() }
  const back = () => some ? setAsk(true) : leave()
  useBack(back)
  const open = () => { setSaving(true); finish().catch(() => { setSaving(false); ui.set({ toast: 'The project could not be saved' }) }) }
  const missing = !into && songs.some(s => s.rows.some(r => r.kind === 'sound')) && songs.length === 1 && songs[0].rows.length === 1
  return <div className="page mv">
    <header>
      {some || !first ? <button aria-label="Back" onClick={back}><Icon name="back" /></button> : <span />}
      {some && <b>Import</b>}
      {!some && first ? <button className="skip" onClick={leave}>Skip</button> : <span />}
    </header>
    <main>
      {!some ? <How /> : <>
        {(copying || busy && !songs.length) && <p className="mv-wait"><i />Copying your files...</p>}
        {songs.map(s => <Found key={s.id} song={s} open={into && songs.length === 1 && !plainSong()} />)}
        {!busy && missing && <p className="mv-more">Only one track is here. Add the other tracks of this song, or send the next one from BandLab.</p>}
      </>}
    </main>
    <footer>
      {some && <button className="more" disabled={copying || saving} onClick={() => { void choose() }}>Add Files</button>}
      {!some ? <button className="go" onClick={() => { void choose() }}>Choose Files</button>
        : <button className="go" disabled={busy || copying || saving || !good.length} onClick={open}>{busy || copying ? 'Importing...' : good.length > 1 ? `Save ${good.length} Projects` : into ? 'Add to Project' : 'Open in Studio'}</button>}
    </footer>
    {ask && <Ask title="Stop the import?" text="Nothing is saved yet. Your own files stay where they are." onClose={() => setAsk(false)} buttons={[['Continue', () => setAsk(false)], ['Stop Import', leave, true]]} />}
  </div>
}

/** Another app sent files to LabBand. */
export function arrive(files: Parameters<typeof add>[0]) {
  if (ui.get().slot === 'videoMix') ui.set({ toast: 'Close Video Mix to import your files' })
  afterVideo(() => {
    const u = ui.get()
    void add(files)
    closeReport()
    ui.set({ slot: 'move', panel: u.slot === 'move' ? u.panel : null, menu: null, sheet: null, rename: null })
  })
}
export const slots = { move: Move }
