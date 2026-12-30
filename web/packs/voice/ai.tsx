// Voice Cleaner, Voice Changer and Audio-to-MIDI. The look comes from the paid reference app (../ref/behavior/paid-*), the work is in native/core/src/lab.rs.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon, Sheet, Solid, Toggle } from '../../ui'
import { drag } from '../../feel'
import { say } from '../../device'
import { engine } from '../../engine'
import type { SlotProps } from '../../routes'
import { beatSeconds, edit, freshId, project, shelf, track, ui, type Region, type Track } from '../../store'
import { colorVar } from '../../screens/Timeline'
import { deck, enter, fileSong, leave, pause, put, toggle } from '../tools/deck'
import { keysData, kitPads } from '../beats/song'
import { runJob } from './job'
import { copyOf, loud, printAll, printed, target, withPrint } from './print'
import { Face, SINGERS } from './singers'
import { useWide } from '../../wide'

export const Title = ({ children, y = 13 }: { children: string; y?: number }) => <span className="sheet-title" style={{ top: y }}>{children}</span>
export const Shut = ({ run, y = 1 }: { run: () => void; y?: number }) => <button className="ai-x" aria-label="Close" style={{ top: y }} onClick={run}><Icon name="close" size={24} /></button>
const nothing = () => ui.set({ toast: 'Record or import a voice first' })

const GLYPHS = {
  noise: 'M6 14v4 M10 9v14 M14 12v8 M18 6v7 M18 17v1 M18 21v.1 M22 11v1 M22 15v2 M22 20v.1 M26 14v.1 M26 18v.1',
  echo: 'M6 14v4 M10 10v12 M15 12c1.500 2.500 1.500 5.500 0 8 M19 9c3 4.500 3 9.500 0 14 M24 7c4 6 4 12 0 18',
  tone: 'M8 24v.1 M8 20v.1 M8 16v.1 M13 24v.1 M13 20v.1 M18 24v.1 M18 20v.1 M18 16v.1 M18 12v.1 M18 8v.1 M23 24v.1 M23 20v.1 M23 16v.1 M23 12v.1',
}
/** One row with a switch under the settings of a sheet. */
const Whole = ({ text, y, on, set }: { text: string; y: number; on: boolean; set: (on: boolean) => void }) => <div className="ai-whole" style={{ top: y }}><span className="t">{text}</span><Toggle label={text} checked={on} onChange={set} /></div>
/** The chosen regions, or all sound of their track. */
const scope = ({ t, own }: ReturnType<typeof target>, all: boolean) => all ? t?.regions.filter(r => r.clip) ?? [] : own
/** Puts the new sound into the same regions. */
const putBack = (id: string, own: Region[], made: Parameters<typeof withPrint>[1][]) => edit({ tracks: project.get().tracks.map(x => x.id === id ? { ...x, regions: x.regions.map(r => { const i = own.findIndex(o => o.id === r.id); return i < 0 ? r : { ...r, ...withPrint(own[i], made[i]) } }) } : x) })

export function VoiceCleaner({ close }: SlotProps) {
  const [on, setOn] = useState({ noise: true, echo: true, tone: true }), [all, setAll] = useState(false), [goal] = useState(target), any = on.noise || on.echo || on.tone
  const apply = () => {
    const own = scope(goal, all), id = goal.t?.id
    close()
    if (!id || !own.length) return nothing()
    void runJob('Voice Cleaner', tell => printAll(own, { clean: on }, tell), made => {
      const some = loud(own, made)
      if (!some[0].length) return 'There is no sound to clean here'
      putBack(id, ...some)
      return 'Voice Cleaner applied. Your vocals have been cleaned.'
    })
  }
  const wide = useWide(), rows = [['noise', 'Noise Remover', 'Removes background noise'], ['echo', 'DeReverb', 'Reduces echoes'], ['tone', 'AutoEQ', 'Makes vocals balanced']] as const
  return <Sheet top={wide ? 480 : 426} whole onClose={close}><Shut run={close} y={16} /><Title y={28}>Voice Cleaner</Title>
    <div className="ai-rows" style={goal.t && colorVar(goal.t)}>{rows.map(([k, name, sub]) => <div key={k}><i><svg width="26" height="26" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round"><path d={GLYPHS[k]} /></svg></i><span><b>{name}</b><em>{sub}</em></span><Toggle label={name} checked={on[k]} onChange={v => setOn({ ...on, [k]: v })} /></div>)}</div>
    <Whole text="Clean all regions in this track" y={wide ? 268 : 302} on={all} set={setAll} />
    <button className="ai-apply" disabled={!any} onClick={apply}><span className="t">Apply</span></button></Sheet>
}

/** Play or pause of the sheet, with a ring while the sound is made. */
export const PlayRound = ({ busy, run }: { busy: boolean; run: () => void }) => { const on = deck.use(d => d.playing); return <button className="ai-round" aria-label={on ? 'Pause' : 'Play'} disabled={busy} onClick={run}>{busy ? <i className="vx-spin" /> : <Solid name={on ? 'pause' : 'play'} size={22} />}</button> }
/** The tool sounds alone. The Studio gets the loudspeaker back when the sheet closes. */
export function useDeck() { useEffect(() => { void enter(); return leave }, []) }

/** The tip under the title of the slider shows until the first touch, one time for each phone. */
const TIP = 'voiceTip'
export function VoiceChanger({ close }: SlotProps) {
  const [goal] = useState(target), t = goal.t, [pick, setPick] = useState(0), [semis, setSemis] = useState(0), [busy, setBusy] = useState(false), [all, setAll] = useState(false), wish = useRef(''), made = useRef('')
  const own = scope(goal, all), tip = !shelf.use(s => s.extra[TIP]), d = deck.use(x => ({ on: x.playing, at: x.at, end: x.end }))
  const seen = () => { if (tip) shelf.set({ extra: { ...shelf.get().extra, [TIP]: true } }) }
  useDeck()
  const how = (k: number, by: number) => ({ voice: { ...SINGERS[k].voice, semis: by } })
  /** Makes the sound with this singer and plays it. Only the newest wish plays. */
  const hear = async () => {
    if (!own.length) return nothing()
    const r = own[0], mine = wish.current = `${pick} ${semis}`
    if (made.current === mine) return toggle()
    setBusy(true)
    try {
      const m = await printed(r, how(pick, semis))
      if (wish.current !== mine) return
      put(fileSong({ clip: m.clip, name: SINGERS[pick].name, seconds: m.seconds }, { ...copyOf(r), ...withPrint(r, m), id: 'tool', start: 0, loop: undefined }))
      made.current = mine
      deck.set({ at: 0 }); toggle()
    } catch (e) { ui.set({ toast: say(e) }) } finally { if (wish.current === mine) setBusy(false) }
  }
  /** Another voice or pitch: the old sound stops. */
  const change = (next: () => void) => { wish.current = ''; made.current = ''; pause(); setBusy(false); next() }
  useEffect(() => () => { wish.current = '' }, [])
  const apply = () => {
    const id = t?.id
    close()
    if (!id || !own.length) return nothing()
    void runJob('Voice Changer', tell => printAll(own, how(pick, semis), tell), m => {
      const some = loud(own, m)
      if (!some[0].length) return 'There is no sound to change here'
      putBack(id, ...some)
      return 'Voice Changer applied. Your vocals have been transformed.'
    })
  }
  const pull = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation(); seen()
    const box = e.currentTarget.getBoundingClientRect(); let now = semis
    drag(e, { axis: 'x', move: (_, __, m) => { const by = Math.max(-12, Math.min(12, Math.round(((m.clientX - box.left) / box.width * 2 - 1) * 12))); if (by !== now) { now = by; change(() => setSemis(by)) } } })
  }
  const wide = useWide(), part = d.on && d.end ? Math.min(1, d.at / d.end) : 0
  return <Sheet top={wide ? 462 : 357} whole onClose={close}><Shut run={close} y={16} /><Title y={28}>Voice Changer</Title>
    <span className="t ai-label" style={{ top: wide ? 58 : 84 }}>Choose Voice</span>
    <div className="ai-voices">{SINGERS.map((s, k) => <button key={s.name} aria-label={s.name} aria-pressed={k === pick} onClick={() => { if (k !== pick) change(() => setPick(k)) }}><i><Face s={s} size={84} /></i><span className="t">{s.name}</span></button>)}</div>
    <span className="t ai-label" style={{ top: wide ? 200 : 258 }}>Adjust Pitch</span>
    <div className="ai-pitch" role="slider" aria-label="Adjust Pitch" aria-valuenow={semis} style={t && colorVar(t)} onPointerDown={pull}>{[0, 1, 2, 3, 4].map(i => <u key={i} style={{ left: `${7 + i * 21.500}%` }} />)}<b style={{ left: `${(semis + 12) / 24 * 100}%` }}><Icon name="wave" size={20} /></b></div>
    <span className="t ai-end" style={{ left: 16 }}>Deeper</span><span className="t ai-end" style={{ right: 16 }}>Higher</span>
    {tip && <button className="ai-tip" onClick={seen}>Slide to adjust the pitch of the voice.</button>}
    <Whole text="Change voice for the entire track" y={wide ? 287 : 369} on={all} set={v => change(() => setAll(v))} />
    <button className="ai-hear" disabled={busy} onClick={() => { void hear() }}><em style={{ width: `${part * 100}%` }} />{busy ? <i className="vx-spin" /> : d.on ? <Solid name="pause" size={20} /> : <Icon name="note" size={22} />}<span className="t">Preview</span></button>
    <button className="ai-apply beside" onClick={apply}><span className="t">Apply</span></button>
  </Sheet>
}

/** Pads of a ready kit for the drums that the core knows: kick, snare, closed hat, open hat. */
const PAD0 = 36, PAD_OF: Record<number, number> = { 0: 0, 2: 2, 6: 8, 8: 9 }
/** The notes of a voice, or the hits of a drum recording, on a new track under it. */
export function toNotes(id: string) {
  const t: Track | undefined = project.get().tracks.find(x => x.id === id)
  if (!t?.regions.some(r => r.clip)) return nothing()
  void runJob('Audio-to-MIDI', () => engine.midi(id), ({ kind, notes }) => {
    if (!notes.length) throw new Error('no_notes')
    const p = project.get(), beat = beatSeconds(p), bar = beat * p.beats, drums = kind === 'drums'
    const start = Math.max(0, Math.floor(notes[0][0] / bar + 1e-6) * bar), end = Math.max(...notes.map(n => n[0] + n[1]))
    const region: Region = { id: freshId(), start, dur: Math.max(beat, Math.ceil((end - start) / beat - 1e-6) * beat), wave: 'silent', notes: notes.map(([at, len, m, v]) => ({ t: (at - start) / beat, d: len / beat, m: drums ? PAD0 + (PAD_OF[m] ?? 0) : Math.round(m), v })) }
    const made = drums ? track(freshId(), 'Audio-to-MIDI', t.color, [region], { kind: 'sampler', data: { kit: 'Boom Bap Pocket', pads: kitPads() } }) : track(freshId(), 'Audio-to-MIDI', t.color, [region], { kind: 'instrument', data: keysData('Studio Grand') }), at = p.tracks.findIndex(x => x.id === id) + 1
    edit({ tracks: [...p.tracks.slice(0, at), made, ...p.tracks.slice(at)] })
    project.set({ selectedTrack: made.id, selectedRegion: region.id })
    ui.set({ trackView: null, slot: null, panel: null, screen: 'studio' })
    return `${drums ? 'Drums' : 'Voice'} detected and converted to MIDI.`
  })
}
