// New Track, Track Color, Time Signature, Project Key, Count In.
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Badge, Icon, Sheet, Stepper, type IconName } from '../ui'
import { edit, editTrack, project, shelf, TRACK_COLORS, ui } from '../store'
import { LANGS, own } from '../lang'
import { newDrums, newSampler } from '../packs/beats/song'
import { bx } from '../packs/beats/state'
import { newVoice } from './tracks'
import { Appearance } from './Appearance'
import { Credits } from './Credits'
import type { SlotId } from '../routes'
import { useWide } from '../wide'

const close = () => ui.set({ sheet: null })
const at = (top: number, left: number, more?: CSSProperties): CSSProperties => ({ position: 'absolute', top, left, ...more })
const Title = ({ top, width, children }: { top: number; width?: number; children: ReactNode }) => <div className="sheet-title" style={{ top }}><span className="t" style={{ textAlign: 'center', minWidth: width }}>{children}</span></div>

type Row = [string, string, IconName, string, SlotId | null, number, ('MIDI' | 'AI')?]
const ROWS: Row[] = [
  ['Voice/Audio', 'Record with AutoPitch + FX', 'mic', '--brand', null, 76],
  ['Guitar', 'Jam with Amps + FX', 'guitar', '--track-6', 'guitar', 140],
  ['Bass', 'Find your signature tone', 'guitar', '--track-2', 'bass', 204],
  ['Looper', 'Easily make complete tracks', 'grid', '--track-5', 'looper', 268],
  ['Virtual Instruments', 'Record kits, keys and more', 'keys', '--track-4', 'virtualInstruments', 332, 'MIDI'],
  ['Sampler', 'Turn any sound into an instrument', 'wave', '--track-3', 'sampler', 396, 'MIDI'],
  ['Drum Machine', 'Make beats in seconds', 'drum', '--track-7', 'drumMachine', 460, 'MIDI'],
  ['Palette', 'Find matching loops', 'palette', '--pink', 'palette', 546],
]

/** On a phone on its side: two columns (left, y). The title stays and the rest scrolls, so y counts from under the title. */
const WIDE: Record<string, [number, number]> = { 'Voice/Audio': [0, 0], Guitar: [0, 64], Bass: [0, 128], Looper: [0, 192], 'Virtual Instruments': [1, 0], Sampler: [1, 64], 'Drum Machine': [1, 128], Palette: [0, 278] }
function NewTrack() {
  const wide = useWide()
  // Instruments and loops: first the list, then the track. The other kinds make the track at once.
  const MAKE: Record<string, () => void> = {
    'Voice/Audio': () => newVoice(), Guitar: () => newVoice('Guitar', 'guitar'), Bass: () => newVoice('Bass', 'bass'),
    'Drum Machine': () => { newDrums(); bx.reset({ pop: 'starters' }) }, Sampler: () => { newSampler(); bx.reset({ pop: 'starter' }) },
    'Virtual Instruments': () => ui.set({ slot: 'newInstrument' }), Looper: () => ui.set({ slot: 'newLooper' }),
  }
  const pick = (name: string, slot: SlotId | null) => { close(); bx.reset(); if (MAKE[name]) MAKE[name](); else ui.set({ slot, mixer: false, trackView: null }) }
  return <Sheet top={153} onClose={close}>
    <span className="t" style={at(39, 24, { fontSize: 20, lineHeight: '27px', fontWeight: 620, width: 268 })}>New Track</span>
    <div className="newlist" style={wide ? at(76, 0, { right: 0, bottom: 0, overflow: 'hidden auto', scrollbarWidth: 'none', overscrollBehavior: 'contain', touchAction: 'pan-y' }) : { display: 'contents' }}>
    <span className="t" style={at(wide ? 258 : 525, 24, { fontSize: 16, lineHeight: '22px', fontWeight: 620, letterSpacing: 0 })}>Discover</span>
    {ROWS.map(([name, sub, icon, color, slot, top, badge]) =>
      <button key={name} style={wide ? at(WIDE[name][1], WIDE[name][0] ? 270 : 24, { width: 222, height: 56 }) : at(top, 24, { right: 48, height: 56 })} onClick={() => pick(name, slot)}>
        <span className="abs" style={{ left: 0, top: 8, width: 40, height: 40, borderRadius: 20, background: `var(${color})`, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={25} /></span>
        <span className="abs" style={{ left: 56, top: 11, display: 'flex', gap: 5, alignItems: 'center' }}><span className="t" style={{ fontWeight: 620 }}>{name}</span>{badge && <Badge kind={badge} />}</span>
        <span className="t" style={at(29, 56, { ...(wide ? { width: 166, whiteSpace: 'normal', textAlign: 'left' } : {}), fontSize: 12, lineHeight: '16px', letterSpacing: 0, color: 'var(--muted)' })}>{sub}</span>
      </button>)}
    {([['Import', 'import', 'import', 24, 113], ['Sounds', 'sounds', 'sounds', 145, 112], ['Beats', 'beats', 'beats', 265, 113]] as const).map(([label, icon, slot, left, width]) =>
      <button key={label} style={{ position: 'absolute', ...(wide ? { top: 358, left: 24 + 166.67 * ['Import', 'Sounds', 'Beats'].indexOf(label), width: 158.67 } : { top: 626, left: `${left / 4.02}%`, width: `${width / 4.02}%` }), height: 71, borderRadius: 8, background: 'var(--surface-3)', flexDirection: 'column' }} onClick={() => pick(label, slot)}>
        <Icon name={icon} size={28} /><span className="t" style={{ marginTop: 3, marginBottom: 1, fontWeight: 620 }}>{label}</span></button>)}
    <i style={at(wide ? 429 : 697, 0, { width: 1, height: wide ? 48 : 24 })} />
    </div>
  </Sheet>
}

function TrackColor() {
  const p = project.use(), { target } = ui.use()
  const t = p.tracks.find(t => t.id === target) ?? p.tracks[0], wide = useWide()
  if (!t) return null
  return <Sheet top={629} onClose={close}>
    <Title top={36} width={370}>Track Color</Title>
    <span className="t" style={at(60, wide ? 0 : 16, { width: wide ? '100%' : 370, textAlign: 'center', color: 'var(--muted)' })}>{own(t.name)}</span>
    {TRACK_COLORS.map(c => <button key={c} aria-label={`Color ${c}`} aria-pressed={c === t.color} style={{ position: 'absolute', top: 77 + Math.floor((c - 1) / 7) * 48, left: `calc(50% - 150px + ${(c - 1) % 7 * 42}px)`, width: 42, height: 48 }} onClick={() => editTrack(t.id, { color: c })}>
      <span style={{ width: 18, height: 18, borderRadius: 9, background: `var(--track-${c})`, boxShadow: c === t.color ? '0 0 0 2px var(--surface-1), 0 0 0 3.5px var(--text)' : 'none' }} /></button>)}
  </Sheet>
}

function TimeSig() {
  const p = project.get()
  const [beats, setBeats] = useState(p.beats), [note, setNote] = useState(p.note)
  const text = (top: number, children: string) => <span className="t" style={at(top, 0, { left: '50%', transform: 'translateX(-50%)', fontSize: 16, lineHeight: '23px', color: 'var(--muted)' })}>{children}</span>
  const notes = [1, 2, 4, 8], wide = useWide()
  return <Sheet top={394} onClose={close}>
    <Title top={29}>Time Signature</Title>
    <div className="sig"><div>
    {text(100, 'Beats per bar')}
    <div style={at(147, 32, { right: 32 })}><Stepper label="Beats per bar" value={beats} min={1} max={6} onChange={setBeats} /></div>
    {text(267, 'Note Value')}
    <div style={at(314, 32, { right: 32 })}><Stepper label="Note Value" value={note} min={1} max={8} onChange={v => setNote(notes[notes.indexOf(note) + (v > note ? 1 : -1)])} /></div>
    </div></div>
    <button style={{ position: 'absolute', ...(wide ? { bottom: 14, left: 40 } : { top: 405, left: 40 }), width: 83, height: 48, fontWeight: 620, fontSize: 16 }} onClick={close}><span className="t" style={{ lineHeight: '22px' }}>Cancel</span></button>
    <button style={{ position: 'absolute', ...(wide ? { bottom: 14, right: 40 } : { top: 405, right: 40 }), width: 56, height: 48, fontWeight: 620, fontSize: 16 }} onClick={() => { edit({ beats, note }); close() }}><span className="t" style={{ lineHeight: '22px' }}>OK</span></button>
  </Sheet>
}

export const KEYS = [...['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'].map(k => `${k} Major`),
  ...['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'].map(k => `${k} Minor`),
  'G♭ Major', 'D♭ Major', 'C♭ Major', 'A♯ Minor', 'A♭ Minor', 'E♭ Minor', '-']

function Picker({ top, title, titleTop, listTop, options, value, pick }: { top: number; title: string; titleTop: number; listTop: number; options: string[]; value: string; pick: (i: number) => void }) {
  return <Sheet top={top} onClose={close}>
    <Title top={titleTop}>{title}</Title>
    <div style={at(listTop, 16, { right: 16, bottom: 0, overflowY: 'auto', scrollbarWidth: 'none' })}>
      <div className="card high" style={{ background: 'var(--surface-3)', marginBottom: 16 }}>
        {options.map((o, i) => <button key={o} className="row" aria-pressed={o === value} style={{ height: 47.67 }} onClick={() => { pick(i); close() }}>
          <span className="t" style={{ fontSize: 16, lineHeight: '22px' }}>{o}</span>{o === value && <Icon name="check" size={20} />}</button>)}
      </div>
    </div>
  </Sheet>
}

export const languageName = () => (LANGS.find(l => l[0] === shelf.get().extra.language) ?? LANGS[0])[1]

export function Sheets() {
  const { sheet } = ui.use(), p = project.use()
  const bars = ['Off', '1 bar', '2 bars']
  if (sheet === 'new') return <NewTrack />
  if (sheet === 'color') return <TrackColor />
  if (sheet === 'timesig') return <TimeSig />
  if (sheet === 'key') return <Picker top={12} title="Project Key" titleTop={16} listTop={64} options={KEYS} value={p.key} pick={i => edit({ key: KEYS[i] })} />
  if (sheet === 'language') return <Picker top={589} title="Language" titleTop={28} listTop={76} options={LANGS.map(l => l[1])} value={languageName()} pick={i => {
    // Every page is drawn again. Settings stays at its place.
    const at = document.querySelector('.settings')?.scrollTop ?? 0
    requestAnimationFrame(() => document.querySelector('.settings')?.scrollTo(0, at))
    shelf.set({ extra: { ...shelf.get().extra, language: LANGS[i][0] } })
  }} />
  if (sheet === 'appearance') return <Appearance close={close} />
  if (sheet === 'sounds') return <Credits close={close} />
  if (sheet === 'countin') return <Picker top={637} title="Count In" titleTop={28} listTop={76} options={bars} value={bars[p.countInBars]} pick={countInBars => project.set({ countInBars })} />
  return null
}
