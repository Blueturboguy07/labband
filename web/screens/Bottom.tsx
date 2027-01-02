// The chip bar of the selected track and the transport.
import type { ReactNode } from 'react'
import { Icon, Solid } from '../ui'
import { pitchGlyph } from '../ui/art'
import { I } from '../packs/voice/parts'
import { cover } from '../packs/voice/state'
import { beatSeconds, canRedo, canUndo, play, project, record, redo, rewind, scope, stop, undo, ui, useClock, lastTake } from '../store'
import { gridLine } from './Timeline'
import { addPattern } from '../packs/beats/song'
import { Letters } from '../packs/beats/drum'
import { LayoutButton } from '../packs/beats/play'
import { editPads } from '../packs/beats/pads'
import { I as BI } from '../packs/beats/state'
import { bx } from '../packs/beats/state'
import { kindIcon } from './Mixer'
import { device, toggleMonitor } from '../device'
import { closePanel, mixerOpen, openPanel } from './Panel'
import { editorSlot, openEditor, selected } from './tracks'
import { SoloButton } from '../packs/voice/retune'
import { own } from '../lang'
import { useWide } from '../wide'

type ChipDef = { id: string; label: string; w: number; body: ReactNode; run: () => void }
export function ChipsBar() {
  const t = project.use(p => p.tracks.find(t => t.id === p.selectedTrack) ?? p.tracks[0]), busy = project.use(p => p.transport === 'recording' || p.transport === 'countin')
  const u = ui.use(u => ({ slot: u.slot, trackView: u.trackView })), { midi, live, editing } = bx.use(s => ({ midi: s.mode === 'midi', live: s.fx === 'fx', editing: s.editing }))
  const hear = device.use(d => d.monitor)
  // A frozen track has no tools and takes no recording, as in BandLab.
  if (!t || t.frozen) return null
  const open = openPanel(u), kind = t.kind, voice = kind === 'voice', editor = editorSlot(kind) ?? 'track', notes = kind === 'instrument' || kind === 'sampler'
  const pitch = t.pitch?.on && t.pitch.knob > 0 ? t.pitch.effect : null
  const chips: ChipDef[] = [
    { id: 'edit', label: voice ? 'Audio' : own(t.name), w: 48, body: <Icon name={kindIcon(kind)} size={22} />, run: () => { if (notes) bx.set({ mode: 'keys' }); if (kind === 'looper') bx.set({ fx: 'pads' }); openEditor(t) } },
    { id: 'fx', label: 'Effects Screen', w: 48, body: t.fx ? <span className="fxpic" style={{ background: cover(t.preset ?? t.fx) }}><b>FX</b></span> : <i className="fxword">+FX</i>, run: () => ui.set({ slot: 'fx' }) },
    ...(voice ? [{ id: 'pitch', label: 'AutoPitch', w: 103, body: <>{pitch ? <span className="onpic"><I n={pitchGlyph(pitch)} size={22} /><b>On</b></span> : <Icon name="autopitch" size={22} />}<span className="t" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, letterSpacing: 0, marginLeft: -1, width: 63 }}>AutoPitch</span></>, run: () => ui.set({ slot: 'autopitch' }) }] : []),
    ...(notes ? [{ id: 'midi', label: 'Midi Roll', w: 48, body: <Icon name="notes" size={22} />, run: () => { bx.set({ mode: 'midi', pop: '' }); openEditor(t) } }] : []),
    ...(kind === 'looper' ? [{ id: 'live', label: 'Live Effects', w: 48, body: <BI n="mesh" s={24} />, run: () => { bx.set({ fx: 'fx', pop: '' }); openEditor(t) } }] : []),
  ]
  const lit = open === 'fx' ? 'fx' : open === 'autopitch' ? 'pitch' : open === editor ? notes && midi ? 'midi' : kind === 'looper' && live ? 'live' : 'edit' : null
  let x = 8
  const at = chips.map(c => { const left = x; x += c.w; return left }), k = chips.findIndex(c => c.id === lit)
  return <div className={open ? 'bar chipsbar flat' : 'bar chipsbar'}>
    <span className="pill" style={{ width: x - 8 }} />
    {k >= 0 && <span className="pill lit" style={{ left: at[k], width: chips[k].w }} />}
    {chips.map((c, i) => <button key={c.id} aria-label={c.label} aria-pressed={i === k} className={i === k ? 'white' : ''} disabled={busy && c.id !== 'edit' && c.id !== 'live' && !voice} style={{ left: at[i], width: c.w, ...(c.id === 'pitch' ? { justifyContent: 'flex-start', gap: 0, paddingLeft: 7 } : {}) }} onClick={() => i === k ? closePanel() : c.run()}>{c.body}</button>)}
    {kind === 'drums' && open === 'drumMachine' && <Letters t={t} />}
    {kind === 'instrument' && open === 'virtualInstruments' && !midi && <LayoutButton t={t} />}
    {kind === 'sampler' && <>
      {open === 'sampler' && <button style={{ left: 'calc(100% - 104px)' }} disabled={busy} aria-label="Edit Pad" aria-pressed={editing} onClick={editPads}><span className={editing ? 'circle on' : 'circle lit'}><BI n="pencil" s={20} /></span></button>}
      <button style={{ left: 'calc(100% - 52px)' }} aria-label="Monitoring" aria-pressed={hear} onClick={toggleMonitor}><span className={hear ? 'circle on' : 'circle lit'}><Icon name="headphones" size={23} /></span></button>
    </>}
    {(voice || kind === 'guitar' || kind === 'bass') && <>
      <button style={{ left: 'calc(100% - 104px)' }} disabled={busy} aria-label="Tuner" onClick={() => ui.set({ slot: 'tuner' })}><Icon name="tuner" /></button>
      <button style={{ left: 'calc(100% - 52px)' }} aria-label="Monitoring" aria-pressed={hear} onClick={toggleMonitor}><span className={hear ? 'circle on' : 'circle lit'}><Icon name="headphones" size={23} /></span></button>
    </>}
  </div>
}

function CountIn() {
  const p = project.use(s => ({ tempo: s.tempo, beats: s.beats, note: s.note, countInBars: s.countInBars }))
  const beat = useClock(t => Math.max(0, Math.floor((t - lastTake.start) / beatSeconds(p) + p.countInBars * p.beats + 1e-6)) % p.beats + 1)
  return <i style={{ background: `conic-gradient(color-mix(in srgb, var(--rec) 70%, #fff) ${beat / p.beats}turn, var(--rec) 0)` }}>{beat}</i>
}

export function Transport() {
  scope.use()
  const wide = useWide()
  const p = project.use(s => ({ transport: s.transport, past: canUndo(s), future: canRedo(s), metronome: s.metronome, tracks: s.tracks.length > 0 }))
  const { mixer, mini, screen, slot, trackView, full } = ui.use(u => ({ mixer: mixerOpen(u), mini: u.mini, screen: u.screen, slot: u.slot, trackView: u.trackView, full: u.full }))
  const { kind, frozen } = project.use(s => { const t = s.tracks.find(t => t.id === s.selectedTrack) ?? s.tracks[0]; return { kind: t?.kind, frozen: t?.frozen } })
  const still = p.transport === 'stopped', counting = p.transport === 'countin', recording = p.transport === 'recording', playing = p.transport === 'playing', drums = kind === 'drums'
  const inside = !!openPanel({ slot, trackView }), away = screen !== 'studio' || full // the chain page has no recording
  const mix = () => {
    if (inside) return ui.set({ mini: !mini })
    ui.set({ mixer: !mixer, slot: null })
  }
  const press = () => {
    if (!still && !(playing && !drums)) return void stop()
    if (drums) return addPattern(selected())
    if (playing) stop().then(record)
    else record()
  }
  return <div className="bar transport">
    {!counting && <>
      {slot === 'retune' ? <SoloButton /> : <button style={{ left: 4 }} aria-label="Mixer" aria-pressed={inside ? mini : mixer} disabled={away} onClick={mix}><span className={(inside ? mini : mixer) && !away ? 'circle on' : 'circle'}><Icon name="mixer" size={28} stroke={1.8} /></span></button>}
      {/* Undo stands halfway between Mixer and Rewind, Redo halfway between Play and Metronome. On a phone on its side, both stand at the right, next to Metronome. */}
      <button style={{ left: wide ? 'calc(100% - 148px)' : 'calc(25% - 38px)' }} aria-label="Undo" disabled={!p.past || recording} onClick={undo}><Icon name="undo" size={28} stroke={1.8} /></button>
      <button style={{ left: wide ? 'calc(50% - 84px)' : 'calc(50% - 76px)', top: 4, width: 40, height: 40 }} aria-label="Rewind" disabled={recording} onClick={() => rewind(gridLine())}><Solid name="rewind" /></button>
      <button style={{ left: wide ? 'calc(50% + 40px)' : 'calc(50% + 32px)' }} aria-label={playing ? 'Pause' : 'Play'} disabled={recording} onClick={() => playing ? stop() : play()}><Solid name={playing ? 'pause' : 'play'} /></button>
      <button style={{ left: wide ? 'calc(100% - 100px)' : 'calc(75% - 10px)' }} aria-label="Redo" disabled={!p.future || recording} onClick={redo}><Icon name="redo" size={28} stroke={1.8} /></button>
      <button style={{ left: 'calc(100% - 52px)' }} aria-label="Metronome" aria-pressed={p.metronome} disabled={slot === 'retune'} onClick={() => { project.set({ metronome: !p.metronome }); ui.set({ toast: p.metronome ? 'Metronome disabled' : 'Metronome enabled' }) }}><span className={p.metronome ? 'circle on' : 'circle'}><Icon name="metronome" /></span></button>
    </>}
    <button className={recording ? 'rec stop' : 'rec'} style={{ left: 'calc(50% - 24px)' }} aria-label={recording ? 'Stop' : 'Record'} disabled={(still || playing) && frozen || still && (!p.tracks || slot === 'automation') || full && (still || playing) || playing && drums} onClick={press}>
      {counting ? <CountIn /> : <i>{drums && still && <Icon name="plus" size={28} />}</i>}
    </button>
  </div>
}
