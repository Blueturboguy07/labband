// Voice Cleaner, Voice Changer, Harmonizer, Retune and Audio-to-MIDI. In the reference app these screens are behind a price page,
// so their look is ours. All of them work with the sound core on the phone.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon, Sheet, Slider, Solid, Toggle } from '../../ui'
import { pitchGlyph } from '../../ui/art'
import { drag } from '../../feel'
import { say } from '../../device'
import { engine } from '../../engine'
import type { SlotProps } from '../../routes'
import { beatSeconds, clock, edit, editRegions, editTrack, freshId, gesture, nextColor, play, project, seek, stop, track, ui, type Region, type Track } from '../../store'
import { keysData } from '../beats/song'
import { I } from './parts'
import { current, link, pitch0 } from './state'

const busy = (text: string) => ui.set({ toast: text })
/** The chosen region, or all sound of the open track. */
const target = (all = false) => { const t = current(), sel = project.get().selectedRegion, own = t?.regions.filter(r => r.clip) ?? []; return { t, own: !all && own.some(r => r.id === sel) ? own.filter(r => r.id === sel) : own } }
const Title = ({ children }: { children: string }) => <span className="sheet-title" style={{ top: 22 }}>{children}</span>
const Wide = ({ label, run, off }: { label: string; run: () => void; off?: boolean }) => <button className="ai-wide" disabled={off} onClick={run}><span className="t">{label}</span></button>

/** Plays only the voice that the sheet changes, again and again. The playhead goes back when the sheet closes. */
function useHear(own: Region[]) {
  const from = own.length ? Math.min(...own.map(r => r.start)) : 0, to = own.length ? Math.max(...own.map(r => r.start + r.dur)) : 0
  const playing = project.use(p => p.transport === 'playing'), home = useRef(clock.get()), used = useRef(false)
  const hear = () => { if (project.get().transport !== 'stopped') return; used.current = true; const at = clock.get(); if (at < from || at > to - .1) seek(from); play() }
  useEffect(() => clock.on(() => { if (used.current && project.get().transport === 'playing' && clock.get() >= to) seek(from) }), [])
  useEffect(() => () => { if (used.current) void stop().then(() => seek(home.current)) }, [])
  return { playing, hear, toggle: () => playing ? void stop() : hear() }
}

const EQ = 'EZ EQ', EQ_VALS = { 'High Pass': 90, Frequency: 3200, Gain: 2.5, Width: 1, 'Low Pass': 18000 }
export function VoiceCleaner({ close }: SlotProps) {
  const now = target(), [noise, setNoise] = useState(true), [tone, setTone] = useState(!!now.t?.chain?.some(l => l.name === EQ)), [all, setAll] = useState(now.own.length > 1)
  const apply = () => {
    const { t, own } = target(all)
    close()
    if (!t || !own.length) return busy('Record something first')
    const ids = own.map(r => r.id), chain = (t.chain ?? []).filter(l => l.name !== EQ), next = tone ? [link(EQ, true, EQ_VALS), ...chain] : chain
    edit({ tracks: project.get().tracks.map(x => x.id === t.id ? { ...x, chain: next, fx: next.length ? tone ? 'Custom' : x.fx : null, regions: x.regions.map(r => ids.includes(r.id) ? { ...r, denoised: noise || undefined } : r) } : x) })
    busy('Voice cleaned')
  }
  const rows: [string, string, boolean, (v: boolean) => void][] = [['Noise Remover', 'Takes hiss and hum out of the recording', noise, setNoise], ['AutoEQ', 'Takes out rumble and makes the words clear', tone, setTone], ['Clean all regions', 'Clean every region of this track', all, setAll]]
  return <Sheet top={536} onClose={close}><Title>Voice Cleaner</Title>
    <div className="ai-rows">{rows.map(([name, sub, on, set]) => <div key={name}><span><b>{name}</b><em>{sub}</em></span><Toggle label={name} checked={on} onChange={set} /></div>)}</div>
    <Wide label="Apply" run={apply} /></Sheet>
}

/** Our own voices: a name, an AutoPitch effect that makes it and semitones. */
const VOICES: [string, string | null, number][] = [['Your Voice', null, 0], ['Deep', null, -4], ['Giant', 'Stone', -3], ['Bright', null, 3], ['Kid', null, 6], ['Mouse', 'Hyper', 0], ['Robot', 'Robot', 0], ['Android', 'Krafty', 0], ['Radio', 'Telephone', 0], ['Arcade', 'Chip', 0], ['Choir', 'Big Harmony', 0], ['Twins', 'Duet', 0], ['Angel', 'Halo', 0], ['Monster', 'Gorgon', 0], ['Diver', 'Ocean', 0], ['Megaphone', 'Amped', 0], ['Space', 'Futurescape', 0]]
export function VoiceChanger({ close }: SlotProps) {
  const old = useRef(target()), t0 = old.current.t, [pick, setPick] = useState(0), [shift, setShift] = useState(0), kept = useRef(false), { playing, hear, toggle } = useHear(old.current.own)
  const put = (k: number, by: number) => {
    const [, effect, semis] = VOICES[k], ids = old.current.own.map(r => r.id), move = semis + by
    // A quiet change: only "Apply" makes an undo step.
    project.set({ tracks: project.get().tracks.map(x => x.id !== t0?.id ? x : { ...x, pitch: effect ? { ...pitch0, ...t0.pitch, effect, on: true, knob: 1 } : t0.pitch, regions: x.regions.map(r => ids.includes(r.id) ? { ...r, transpose: move || undefined } : r) }) })
  }
  const back = () => { if (t0) project.set({ tracks: project.get().tracks.map(x => x.id === t0.id ? t0 : x) }) }
  useEffect(() => () => { if (!kept.current) back() }, [])
  const apply = () => {
    const now = project.get().tracks.find(x => x.id === t0?.id)
    kept.current = true; back(); close()
    if (now && t0) editTrack(now.id, { pitch: now.pitch, regions: now.regions })
  }
  const empty = !old.current.own.length
  return <Sheet top={470} onClose={close}><Title>Voice Changer</Title>
    {empty ? <p className="ai-note">Record or import a voice first.</p> : <>
      <div className="ai-voices">{VOICES.map(([name, effect], k) => <button key={name} aria-pressed={k === pick} onClick={() => { setPick(k); put(k, shift); hear() }}><i>{effect ? <I n={pitchGlyph(effect)} /> : <Icon name="mic" size={24} />}</i><span className="t">{name}</span></button>)}</div>
      <div className="ai-slide"><span className="t">Voice Pitch</span><Slider label="Voice Pitch" value={(shift + 12) / 24} onChange={v => { const by = Math.round(v * 24 - 12); if (by !== shift) { setShift(by); put(pick, by) } }} /><em className="t">Deeper</em><em className="t">Higher</em></div>
    </>}
    <button className="ai-play" aria-label={playing ? 'Pause' : 'Play'} disabled={empty} onClick={toggle}><Solid name={playing ? 'pause' : 'play'} size={24} /></button>
    <Wide label="Apply" off={empty} run={apply} /></Sheet>
}

const PARTS: [string, number][] = [['Third up', 4], ['Fifth up', 7], ['Octave up', 12], ['Fourth down', -5], ['Octave down', -12]]
/** New tracks that sing the same line higher or lower. AutoPitch keeps them in the key of the song. */
export function Harmonizer({ close }: SlotProps) {
  const [on, setOn] = useState([0]), { t, own } = target()
  const apply = () => {
    close()
    if (!t || !own.length) return busy('Record something first')
    const p = project.get(), at = p.tracks.findIndex(x => x.id === t.id) + 1, [root, scale] = p.key === '-' ? ['C', 'Chromatic'] : p.key.split(' ')
    const more = on.map((k, i) => track(freshId(), `${t.name} ${PARTS[k][0]}`, nextColor(), own.map(r => ({ ...r, id: freshId(), transpose: (r.transpose ?? 0) + PARTS[k][1] })), { fx: t.fx, chain: t.chain, preset: t.preset, blend: t.blend, vol: t.vol * .72, pan: i % 2 ? .8 : .2, pitch: { ...pitch0, ...t.pitch, on: true, knob: .8, effect: 'Natural', ...(t.pitch?.on ? {} : { keyRoot: root, scale }) } }))
    edit({ tracks: [...p.tracks.slice(0, at), ...more, ...p.tracks.slice(at)] })
    ui.set({ trackView: null, toast: `${more.length} harmony ${more.length > 1 ? 'tracks' : 'track'} added` })
  }
  return <Sheet top={474} onClose={close}><Title>Harmonizer</Title>
    <p className="ai-note" style={{ marginTop: 62 }}>Choose up to 3 voices. Each one becomes a new track.</p>
    <div className="ai-parts">{PARTS.map(([name, n], k) => <button key={name} aria-pressed={on.includes(k)} onClick={() => setOn(on.includes(k) ? on.filter(x => x !== k) : [...on, k].slice(-3))}><span className="t">{name}</span><em className="t">{n > 0 ? `+${n}` : n} st</em></button>)}</div>
    <Wide label="Create" off={!on.length} run={apply} /></Sheet>
}

type Block = { from: number; to: number; note: number; semis: number }
/** Notes of the voice as blocks. A drag moves one note up or down, at most one octave. */
export function Retune({ close }: SlotProps) {
  const { t, own } = target(), r = own[0], [blocks, setBlocks] = useState<Block[] | null>(null), [sel, setSel] = useState(-1), { playing, toggle } = useHear(r ? [r] : []), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!r || !t) return
    let live = true
    engine.notes(t.id).then(list => {
      if (!live) return
      const k = r.speed ?? 1, off = r.offset ?? 0
      // Song seconds to seconds of the sound file. The notes are heard without the changes from here.
      setBlocks(list.filter(n => n[0] + n[1] > r.start && n[0] < r.start + r.dur).map(([at, len, note]) => { const from = off + (at - r.start) * k, to = from + len * k; const was = r.tunes?.find(x => x[0] < (from + to) / 2 && x[1] > (from + to) / 2)?.[2] ?? 0; return { from, to, note: note - was, semis: was } }))
    }, e => { if (live) { busy(say(e)); close() } })
    return () => { live = false }
  }, [])
  const save = (list: Block[]) => r && editRegions([r.id], { tunes: list.some(b => b.semis) ? list.filter(b => b.semis).map(b => [b.from, b.to, b.semis]) : undefined })
  if (!r || !t || blocks && !blocks.length) return <Sheet top={600} onClose={close}><Title>Retune</Title><p className="ai-note">{r ? 'No notes found in this region. Retune needs one voice at a time.' : 'Record or import a voice first.'}</p></Sheet>
  const low = Math.min(...(blocks ?? []).map(b => b.note)) - 3, high = Math.max(...(blocks ?? []).map(b => b.note)) + 3, span = Math.max(13, high - low), H = 260, row = H / span, off = r.offset ?? 0, long = r.dur * (r.speed ?? 1)
  const pull = (e: PointerEvent, i: number) => {
    const was = blocks![i].semis; let now = blocks!
    drag(e, { axis: 'y', start: () => { gesture.start(); setSel(i) }, move: (_, dy) => { const semis = Math.max(-12, Math.min(12, Math.round((was - dy / row) * 10) / 10)); now = now.map((b, k) => k === i ? { ...b, semis } : b); setBlocks(now) }, end: () => { save(now); gesture.end() } })
  }
  const chosen = blocks?.[sel]
  return <Sheet top={408} onClose={close}><Title>Retune</Title>
    <div ref={box} className="ai-roll" style={{ height: H }}>{!blocks ? <i className="vx-spin" style={{ position: 'absolute', left: 'calc(50% - 16px)', top: 110, width: 32, height: 32 }} /> : blocks.map((b, i) => <button key={i} aria-label={`Note ${i + 1}`} aria-pressed={i === sel} style={{ left: `${(b.from - off) / long * 100}%`, width: `max(10px, ${(b.to - b.from) / long * 100}%)`, top: H - (b.note + b.semis - low + 1) * row, height: Math.max(18, row) }} onClick={() => setSel(i)} onPointerDown={e => pull(e, i)}>{b.semis ? <span className="t">{b.semis > 0 ? '+' : ''}{b.semis.toFixed(1)}st</span> : null}</button>)}</div>
    <div className="ai-foot"><button disabled={!blocks} onClick={toggle}><span className="t">{playing ? 'Pause' : 'Play'}</span></button><button disabled={!chosen?.semis} onClick={() => { const next = blocks!.map((b, k) => k === sel ? { ...b, semis: 0 } : b); setBlocks(next); save(next) }}><span className="t">Reset Note</span></button><button disabled={!blocks?.some(b => b.semis)} onClick={() => { const next = blocks!.map(b => ({ ...b, semis: 0 })); setBlocks(next); save(next) }}><span className="t">Reset All</span></button></div>
    <Wide label="Done" run={close} /></Sheet>
}

/** The notes of a voice or an instrument recording, on a new instrument track. */
export async function toNotes(id: string) {
  const t: Track | undefined = project.get().tracks.find(x => x.id === id)
  if (!t) return
  busy('Finding the notes...')
  try {
    const list = await engine.notes(id), p = project.get(), beat = beatSeconds(p)
    if (!list.length) return busy('No notes found on this track')
    const start = Math.max(0, Math.floor(list[0][0] / (beat * p.beats) + 1e-6) * beat * p.beats), end = Math.max(...list.map(n => n[0] + n[1])), region: Region = { id: freshId(), start, dur: Math.max(beat, Math.ceil((end - start) / beat - 1e-6) * beat), wave: 'silent', notes: list.map(([at, len, m, v]) => ({ t: (at - start) / beat, d: len / beat, m: Math.round(m), v })) }
    const made = track(freshId(), 'Instrument', nextColor(), [region], { kind: 'instrument', data: keysData('Studio Grand') }), at = p.tracks.findIndex(x => x.id === id) + 1
    edit({ tracks: [...p.tracks.slice(0, at), made, ...p.tracks.slice(at)] })
    project.set({ selectedTrack: made.id, selectedRegion: region.id })
    ui.set({ trackView: null, slot: null, panel: null, screen: 'studio', toast: `${list.length} notes on a new track` })
  } catch (e) { busy(say(e)) }
}
