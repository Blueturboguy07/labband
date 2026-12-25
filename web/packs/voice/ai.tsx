// Voice Cleaner, Voice Changer and Audio-to-MIDI. The look comes from the help recordings of the reference app (../ref/paid-help), the work is in native/core/src/lab.rs.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon, Sheet, Solid, Toggle } from '../../ui'
import { drag } from '../../feel'
import { say } from '../../device'
import { engine } from '../../engine'
import type { SlotProps } from '../../routes'
import { beatSeconds, edit, freshId, nextColor, project, track, ui, type Region, type Track } from '../../store'
import { colorVar } from '../../screens/Timeline'
import { deck, enter, fileSong, leave, pause, put, toggle } from '../tools/deck'
import { keysData, kitPads } from '../beats/song'
import { runJob } from './job'
import { copyOf, printAll, printed, target, withPrint } from './print'
import { Face, SINGERS } from './singers'

export const Title = ({ children, y = 13 }: { children: string; y?: number }) => <span className="sheet-title" style={{ top: y }}>{children}</span>
export const Shut = ({ run, y = 1 }: { run: () => void; y?: number }) => <button className="ai-x" aria-label="Close" style={{ top: y }} onClick={run}><Icon name="close" size={24} /></button>
const nothing = () => ui.set({ toast: 'Record or import a voice first' })

const GLYPHS = {
  noise: 'M6 14v4 M10 9v14 M14 12v8 M18 6v7 M18 17v1 M18 21v.1 M22 11v1 M22 15v2 M22 20v.1 M26 14v.1 M26 18v.1',
  echo: 'M6 14v4 M10 10v12 M15 12c1.500 2.500 1.500 5.500 0 8 M19 9c3 4.500 3 9.500 0 14 M24 7c4 6 4 12 0 18',
  tone: 'M8 24v.1 M8 20v.1 M8 16v.1 M13 24v.1 M13 20v.1 M18 24v.1 M18 20v.1 M18 16v.1 M18 12v.1 M18 8v.1 M23 24v.1 M23 20v.1 M23 16v.1 M23 12v.1',
}
export function VoiceCleaner({ close }: SlotProps) {
  const [on, setOn] = useState({ noise: true, echo: true, tone: true }), any = on.noise || on.echo || on.tone
  const apply = () => {
    const { t, own } = target()
    close()
    if (!t || !own.length) return nothing()
    void runJob('Voice Cleaner', tell => printAll(own, { clean: on }, tell), made => {
      edit({ tracks: project.get().tracks.map(x => x.id === t.id ? { ...x, regions: x.regions.map(r => { const i = own.findIndex(o => o.id === r.id); return i < 0 ? r : { ...r, ...withPrint(own[i], made[i]) } }) } : x) })
    })
  }
  const rows = [['noise', 'Noise Remover', 'Eliminates background noise'], ['echo', 'DeReverb', 'Reduces unwanted echoes'], ['tone', 'AutoEQ', 'Makes vocals balanced']] as const
  return <Sheet top={538} onClose={close}><Shut run={close} y={11} /><Title y={23}>Voice Cleaner</Title>
    <div className="ai-rows">{rows.map(([k, name, sub]) => <div key={k}><i><svg width="26" height="26" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round"><path d={GLYPHS[k]} /></svg></i><span><b>{name}</b><em>{sub}</em></span><Toggle label={name} checked={on[k]} onChange={v => setOn({ ...on, [k]: v })} /></div>)}</div>
    <button className="ai-apply" style={{ left: 15, bottom: 'calc(var(--sb) + 14px)' }} disabled={!any} onClick={apply}><span className="t">Apply</span></button></Sheet>
}

/** Play or pause of the sheet, with a ring while the sound is made. */
export const PlayRound = ({ busy, run }: { busy: boolean; run: () => void }) => { const on = deck.use(d => d.playing); return <button className="ai-round" aria-label={on ? 'Pause' : 'Play'} disabled={busy} onClick={run}>{busy ? <i className="vx-spin" /> : <Solid name={on ? 'pause' : 'play'} size={22} />}</button> }
/** The tool sounds alone. The Studio gets the loudspeaker back when the sheet closes. */
export function useDeck() { useEffect(() => { void enter(); return leave }, []) }

export function VoiceChanger({ close }: SlotProps) {
  const [{ t, own }] = useState(target), [pick, setPick] = useState(0), [semis, setSemis] = useState(0), [busy, setBusy] = useState(false), [list, setList] = useState(false), row = useRef<HTMLDivElement>(null), wish = useRef('')
  useDeck()
  const how = (k: number, by: number) => ({ voice: { ...SINGERS[k].voice, semis: by } })
  /** Makes the sound with this singer and plays it. Only the newest wish plays. */
  const hear = async (k = pick, by = semis) => {
    if (!own.length) return nothing()
    const r = own[0], mine = wish.current = `${k} ${by}`
    pause(); setBusy(true)
    try {
      const m = await printed(r, how(k, by))
      if (wish.current !== mine) return
      put(fileSong({ clip: m.clip, name: SINGERS[k].name, seconds: m.seconds }, { ...copyOf(r), ...withPrint(r, m), id: 'tool', start: 0, loop: undefined }))
      deck.set({ at: 0 }); toggle()
    } catch (e) { ui.set({ toast: say(e) }) } finally { if (wish.current === mine) setBusy(false) }
  }
  useEffect(() => () => { wish.current = '' }, [])
  const choose = (k: number) => { setPick(k); if (k !== pick || !deck.get().playing) void hear(k) }
  const press = () => { if (deck.get().playing) pause(); else void hear() }
  const apply = () => {
    close()
    if (!t || !own.length) return nothing()
    void runJob('Voice Changer', tell => printAll(own, how(pick, semis), tell), made => {
      const p = project.get(), at = p.tracks.findIndex(x => x.id === t.id) + 1
      const next = track(freshId(), SINGERS[pick].name, t.color, own.map((r, i) => ({ ...copyOf(r), ...withPrint(r, made[i]), id: freshId() })), { vol: t.vol, pan: t.pan })
      edit({ tracks: [...p.tracks.slice(0, at), next, ...p.tracks.slice(at)] })
      ui.set({ trackView: null })
    })
  }
  const pull = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const box = e.currentTarget.getBoundingClientRect(); let now = semis
    drag(e, { axis: 'x', move: (_, __, m) => { const by = Math.max(-12, Math.min(12, Math.round(((m.clientX - box.left) / box.width * 2 - 1) * 12))); if (by !== now) { now = by; setSemis(by) } }, end: () => { if (now !== semis && deck.get().playing) void hear(pick, now) } })
  }
  return <Sheet top={528} onClose={close}><Shut run={close} /><Title>Voice Changer</Title>
    <button className="ai-x" aria-label="All voices" style={{ top: 1, left: 'auto', right: 1 }} onClick={() => setList(true)}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6h12M9 12h12M9 18h12M4 6v.1M4 12v.1M4 18v.1" /></svg></button>
    <div ref={row} className="ai-voices">{SINGERS.map((s, k) => <button key={s.name} aria-pressed={k === pick} onClick={() => choose(k)}><Face s={s} size={87} /><span className="t">{s.name}</span></button>)}</div>
    <span className="t ai-label" style={{ top: 200 }}>Voice Pitch</span>
    <div className="ai-pitch" role="slider" aria-label="Voice Pitch" aria-valuenow={semis} style={t && colorVar(t)} onPointerDown={pull}><b style={{ left: `${(semis + 12) / 24 * 100}%` }}><Icon name="wave" size={20} /></b></div>
    <span className="t ai-end" style={{ left: 14 }}>Deeper</span><span className="t ai-end" style={{ right: 14 }}>Higher</span>
    <PlayRound busy={busy} run={press} />
    <button className="ai-apply" onClick={apply}><span className="t">Apply</span></button>
    {list && <Sheet top={300} onClose={() => setList(false)}><Shut run={() => setList(false)} /><Title>Voices</Title><div className="ai-list">{SINGERS.map((s, k) => <button key={s.name} onClick={() => { setList(false); choose(k); row.current?.children[k].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }}><Face s={s} size={44} /><span className="t">{s.name}</span>{k === pick && <Icon name="check" size={22} />}</button>)}</div></Sheet>}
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
    const made = drums ? track(freshId(), 'Drums', nextColor(), [region], { kind: 'sampler', data: { kit: 'Boom Bap Pocket', pads: kitPads() } }) : track(freshId(), 'Instrument', nextColor(), [region], { kind: 'instrument', data: keysData('Studio Grand') }), at = p.tracks.findIndex(x => x.id === id) + 1
    edit({ tracks: [...p.tracks.slice(0, at), made, ...p.tracks.slice(at)] })
    project.set({ selectedTrack: made.id, selectedRegion: region.id })
    ui.set({ trackView: null, slot: null, panel: null, screen: 'studio' })
    return `${drums ? 'Drums' : 'Voice'} detected and converted to MIDI`
  })
}
