import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { useWide } from '../../wide'
import { tapThree } from '../../rules'
import { still } from '../../feel'
import { engine } from '../../engine'
import { ear, noMic, say } from '../../device'
import { askMic } from '../../native'
import { isPhone } from '../../studio'
import { ui } from '../../store'
import { Icon, Sheet, Toggle } from '../../ui'
import type { SlotProps } from '../../routes'
import { at, B, Box, c, Head, Ic, pc, Pop, STOP, T, Tri, tx, type P, type Tx } from './parts'

type Mode = [string, P, [string, [string, string][]][]]
const MODES: Mode[] = [
  ['Guitar', 'head', [['6–String', [['Standard', 'E A D G B E'], ['E♭ Standard', 'E♭ A♭ D♭ G♭ B♭ E♭'], ['Drop D', 'D A D G B E'], ['D Modal', 'D A D G A D'], ['Drop C', 'C G C F A D'], ['Open G', 'D G D G B D'], ['Open D', 'D A D F♯ A D']]], ['7–String', [['Standard', 'B E A D G B E'], ['Drop A', 'A E A D G B E']]]]],
  ['Bass', 'head', [['4–String', [['Standard', 'E A D G'], ['E♭ Standard', 'E♭ A♭ D♭ G♭'], ['Drop D', 'D A D G'], ['Drop C', 'C G C F']]], ['5–String', [['Standard', 'B E A D G'], ['Drop A', 'A E A D G'], ['Drop A♭', 'A♭ E♭ A♭ D♭ G♭']]]]],
  ['Ukulele', 'snare', [['', [['Standard', 'G C E A'], ['Baritone', 'D G B E'], ['Slack Key', 'G C E G'], ['Open D', 'A D F♯ B']]]]],
  ['Violin', 'marker', [['', [['Standard', 'G D A E'], ['Open G', 'G D G B'], ['Open A', 'A E A E']]]]],
  ['Viola', 'marker', [['', [['Standard', 'C G D A']]]]],
  ['Cello', 'marker', [['', [['Standard', 'C G D A']]]]],
  ['Mandolin', 'hat', [['', [['Standard', 'G D A E']]]]],
  ['Banjo', 'marker', [['4–String', [['Standard', 'C G B D']]], ['5–String', [['Standard', 'G D G B D']]]]],
]
const notesOf = (mode: string) => {
  const [inst, ...rest] = mode.split(' ')
  const m = MODES.find(x => x[0] === inst)
  return m?.[2].flatMap(g => g[1]).find(t => t[0] === rest.join(' '))?.[1].split(' ') ?? []
}

/** The note of the microphone as a MIDI number with cents, or null. A short gap does not clear the needle. */
function useEar() {
  const [note, set] = useState<number | null>(null)
  useEffect(() => {
    if (still() || !isPhone) return
    let timer = 0, last = 0, now: number | null = null
    askMic().then(ok => { if (!ok) ui.set({ toast: say(noMic()) }) })
    const look = () => {
      if (ear.voiced) { last = performance.now(); now = now === null || Math.abs(ear.sung - now) > .8 ? ear.sung : now + (ear.sung - now) * .35; set(Math.round(now * 100) / 100) }
      else if (now !== null && performance.now() - last > 1200) { now = null; set(null) }
    }
    timer = window.setInterval(look, 50)
    return () => clearInterval(timer)
  }, [])
  return note
}
export function Tuner({ close }: SlotProps) {
  const s = tx.use()
  if (s.page === 'modes') return <div className="tx-screen tn">
    <Head title="Modes" back onBack={() => tx.set({ page: '' })} />
    <div style={{ position: 'absolute', left: 0, right: 0, top: 96, bottom: 24, overflowY: 'auto', padding: '0 16px' }}>
      <Row icon="fork" label="Chromatic: All Notes" run={() => tx.set({ page: '', mode: 'Chromatic', string: -1, auto: true })} />
      {MODES.map(([name, icon, groups]) => <div key={name} style={{ background: c('surface-2'), borderRadius: 6, marginBottom: 8, paddingBottom: s.open === name ? 16 : 0 }}>
        <Row icon={icon} label={name} open={s.open === name} expand run={() => tx.set({ open: s.open === name ? null : name })} />
        {s.open === name && groups.map(([g, list], gi) => <div key={g} style={{ padding: '0 16px', marginTop: gi ? 16 : 0 }}>
          {g && <div style={{ color: c('muted'), fontSize: 16, lineHeight: '22px', marginBottom: 8 }}>{g}</div>}
          {list.map(([t, notes], i) => <button key={t} onClick={() => tx.set({ page: '', mode: `${name} ${t}`, string: -1, auto: true })} style={{ width: '100%', height: 54.3, marginTop: i ? 8 : g ? 0 : 0, borderRadius: 6, background: c('surface-3'), justifyContent: 'space-between', padding: '0 16px', fontSize: 16 }}>
            <span className="t">{t}</span><span style={{ display: 'flex' }}>{notes.split(' ').map((n, k, a) => <span key={k} style={{ width: a.length > 6 ? 24 : 28, textAlign: 'center' }}>{n}</span>)}</span></button>)}
        </div>)}
      </div>)}
    </div>
  </div>
  if (s.page === 'settings') return <div className="tx-screen tx-blue tn">
    <Head title="Settings" back onBack={() => tx.set({ page: '' })} />
    <div className="tn-set">
    <Box x={16} y={96} w={370} h={133} style={{ background: c('surface-1'), borderRadius: 6 }} />
    <Box x={16} y={150} w={370} h={1} style={{ background: c('line-strong') }} />
    <T x={32} y={112}>Display detected frequency</T>
    <T x={32} y={167} h={23} style={{ whiteSpace: 'pre' }}>{'Play sound effect when note is in\ntune'}</T>
    <div style={at(318, 99)}><Toggle label="Display detected frequency" checked={s.freq} onChange={freq => tx.set({ freq })} /></div>
    <div style={at(318, 166)}><Toggle label="Play sound effect when note is in tune" checked={s.chime} onChange={chime => tx.set({ chime })} /></div>
    </div>
  </div>
  return <Needle close={close} />
}
function Needle({ close }: SlotProps) {
  const s = tx.use(), heard = useEar(), notes = notesOf(s.mode)
  const [inst, ...tuning] = s.mode.split(' ')
  const order = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'], flat = (n: string) => order.indexOf(n) >= 0 ? order.indexOf(n) : (order.indexOf(n[0]) + 11) % 12
  // The heard note against the nearest string (Auto), the chosen string, or any note (Chromatic). Octaves do not matter.
  const off = (n: number) => { const d = ((heard! - flat(notes[n])) % 12 + 12) % 12; return d > 6 ? d - 12 : d }
  const hit = heard === null || !notes.length ? -1 : s.string >= 0 ? s.string : notes.map((_, i) => i).reduce((a, b) => Math.abs(off(b)) < Math.abs(off(a)) ? b : a, 0)
  const diff = heard === null ? null : hit >= 0 ? off(hit) : heard - Math.round(heard)
  const picked = s.string >= 0 ? notes[s.string] : hit >= 0 ? notes[hit] : heard === null ? null : order[(Math.round(heard) % 12 + 12) % 12]
  const good = diff !== null && Math.abs(diff) < .05, needle = Math.max(-1, Math.min(1, (diff ?? 0) / 2))
  useEffect(() => { if (good && s.chime) { const t = setTimeout(() => engine.preview('play:ding|'), 300); return () => clearTimeout(t) } }, [good])
  const near = (d: number) => order[(flat(picked!) + d + 12) % 12] ?? ''
  const step = notes.length > 6 ? 44 : 48
  // On a phone on its side, the ticks go over the full width and are half as high. The page scrolls to the card.
  const wide = useWide(), end = wide ? 302 : 530, up = wide ? 261 : 0, side = (style: CSSProperties) => wide ? style : undefined, tick = (n: number) => wide ? `calc(50% + ${n / 4} * (50% - 24px)` : `calc(50% + ${n * 44.3}px`
  return <div className="tx-screen tn">
    <Head title="Tuner" onBack={close} />
    <B x={350} y={28} label="Settings" style={side({ left: 'auto', right: 4, width: 48 })} run={() => tx.set({ page: 'settings' })}><Ic n="hex" /></B>
    <div className="tn-page"><div>
    {picked ? <T center y={wide ? 86 : 214} h={wide ? 72 : 100} s={wide ? 68 : 96} w={700} color={c('muted')}>{picked}</T> : <svg width={wide ? 57 : 86} height={wide ? 60 : 90} viewBox="0 0 86 90" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" style={{ position: 'absolute', left: `calc(50% - ${wide ? 26 : 40}px)`, top: wide ? 90 : 220, color: c('tick-bar') }}>
      <path d="M2 74 30 62 66 14c6-14 24-6 14 6L46 70 16 88z M2 74l14 14 M30 62l16 8" />{[0, 1, 2, 3, 4, 5].map(i => <circle key={i} cx={14 + i * 8.6} cy={50 - i * 9.6} r="3.2" fill="currentColor" />)}</svg>}
    <T center y={wide ? 209 : 379} h={30} s={24} w={620} color={good ? c('track-4') : undefined}>{diff === null ? 'Play a note' : good ? 'In tune' : diff < 0 ? 'Too low' : 'Too high'}</T>
    {diff !== null && <i style={{ position: 'absolute', left: wide ? `${tick(needle * 4)} - 2px)` : `calc(50% + ${needle * 177 - 2}px)`, top: wide ? 252 : 434, width: 4, height: wide ? 50 : 96, borderRadius: 2, background: good ? c('track-4') : c('warn'), transition: 'left .09s linear' }} />}
    {diff !== null && s.freq && <T center y={wide ? 238 : 414} h={16} s={12} color={c('muted')}>{`${(440 * 2 ** ((heard! - 69) / 12)).toFixed(1)} Hz`}</T>}
    {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(i => { const h = (wide ? [44, 25, 19, 13, 9] : [87, 49, 37, 25, 16])[Math.abs(i)]; return <i key={i} style={{ position: 'absolute', left: `${tick(i)} - 1px)`, top: end - h, width: 2, height: h, background: c('text') }} /> })}
    {picked ? <><T center x={-177} y={end + 7} style={side({ left: 24 })} h={19} s={14} color={c('muted')}>{near(-2)}</T><T center y={end + 7} h={19} s={14} color={c('muted')}>{picked}</T><T center x={177} y={end + 7} style={side({ left: 'calc(100% - 24px)' })} h={19} s={14} color={c('muted')}>{near(2)}</T></> : <T center y={wide ? 306 : 537} h={19} s={14} color={c('muted')}>—</T>}
    <Box x={16} y={614 - up} w={370} h={164} style={{ background: c('surface-2'), borderRadius: 8, ...side({ left: 16, width: 'calc(100% - 32px)' }) }} />
    <button onClick={() => tx.set({ page: 'modes' })} style={{ ...at(28, 626 - up, 120, 70), justifyContent: 'flex-start', ...side({ left: 28, width: 160 }) }} aria-label={inst} />
    <T x={40} y={638 - up} h={24} s={18} w={620} style={{ pointerEvents: 'none', ...side({ left: 40 }) }}><span style={{ display: 'flex', alignItems: 'center', gap: 8, pointerEvents: 'none' }}>{inst}<Icon name="chevron" size={16} /></span></T>
    <T x={40} y={662 - up} color={c('muted')} style={side({ left: 40 })}>{tuning.join(' ') || 'All Notes'}</T>
    <T x={309} y={638 - up} style={side({ left: 'auto', right: 60 })}>Auto</T>
    <B x={297} y={625 - up} w={77} label="Auto" on={s.auto} run={() => tx.set({ auto: true, string: -1 })} style={{ justifyContent: 'flex-end', paddingRight: 11, ...side({ left: 'auto', right: 28, width: 77 }) }}>
      <i style={{ width: 12, height: 12, borderRadius: 6, background: s.auto ? c('track-4') : 'none', border: s.auto ? 0 : `1px solid ${c('tick')}` }} /></B>
    {notes.map((n, i) => <button key={i} aria-label={n} aria-pressed={s.string === i} onClick={() => tx.set({ string: i, auto: false })} style={{ position: 'absolute', top: 710 - up, height: 48, width: 48, left: `calc(50% + ${(i - (notes.length - 1) / 2) * step - 24}px)` }}>
      <span style={{ width: 40, height: 40, borderRadius: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 450, background: s.string === i ? c('text') : c('line-strong'), color: s.string === i ? c('ink') : undefined }}>{n}</span></button>)}
    {s.tip && <button className="tx-tip up" onClick={() => tx.set({ tip: null })} style={{ ...at(169, 680 - up), ['--ax' as string]: '162px' }}>{s.tip}</button>}
    </div></div>
  </div>
}
function Row({ icon, label, expand, open, run }: { icon: P; label: string; expand?: boolean; open?: boolean; run: () => void }) {
  return <button onClick={run} style={{ width: '100%', height: 56, justifyContent: 'flex-start', gap: 16, padding: '0 16px', fontSize: 16, borderRadius: 6, background: expand ? 'none' : c('surface-2'), marginBottom: expand ? 0 : 8 }}>
    <Ic n={icon} /><span className="t">{label}</span>{expand && <span aria-label={open ? 'Collapse' : 'Expand'} style={{ marginLeft: 'auto', display: 'flex', width: 24, height: 24, justifyContent: 'center', alignItems: 'center' }}><Ic n={open ? 'up' : 'down'} s={20} w={2} /></span>}
  </button>
}

const SOUNDS: [string, P][] = [['Clave', 'clave'], ['Side-stick', 'snare'], ['Hi-hat', 'hat'], ['Blip', 'wave'], ['Silence', 'mute']]
const bpm = (n: number) => tx.set({ bpm: Math.round(Math.min(240, Math.max(40, n))) })
/** Beamed note group, drawn by us. */
const Notes = ({ n, s = 40 }: { n: number; s?: number }) => <svg height={s} width={s * (n > 3 ? 2 : 1.4)} viewBox={`0 0 ${n > 3 ? 80 : 56} 40`} fill="currentColor">
  {Array.from({ length: n }, (_, i) => { const x = (n > 3 ? 40 : 28) - (n - 1) * 8 + i * 16 - 2; return <g key={i}><ellipse cx={x - 4} cy="32" rx="5.5" ry="4" /><rect x={x} y="6" width="2" height="26" /></g> })}
  {n > 1 && <rect x={(n > 3 ? 40 : 28) - (n - 1) * 8 - 2} y="6" width={(n - 1) * 16 + 2} height="4" />}
  {n === 4 && <rect x="14" y="13" width="50" height="4" />}
  {n === 3 && <text x="28" y="5" fontSize="11" textAnchor="middle">3</text>}
</svg>

export function Metronome({ close }: SlotProps) {
  const s = tx.use()
  const taps = useRef<number[]>([])
  useEffect(() => {
    if (!s.playing || !s.live || still()) return
    // The core plays one bar again and again. The lights follow the same clock.
    let frame = 0, from = performance.now()
    const len = 60000 / s.bpm * 4 / s.note
    const t = setTimeout(() => { engine.preview(`click:${s.bpm * s.note / 4}|${s.beats}|${s.sub}|${s.sound}`); from = performance.now() }, 60)
    const look = () => { const beat = Math.floor((performance.now() - from) / len) % s.beats; if (beat !== tx.get().beat) tx.set({ beat }); frame = requestAnimationFrame(look) }
    look()
    return () => { clearTimeout(t); cancelAnimationFrame(frame) }
  }, [s.playing, s.live, s.bpm, s.beats, s.note, s.sub, s.sound])
  useEffect(() => { if (!s.playing && !still()) engine.preview(null) }, [s.playing])
  const tap = (e: { timeStamp: number }) => { const n = tapThree(taps.current, e.timeStamp); if (n) bpm(n) }
  const drag = (e: PointerEvent) => {
    const [y, from] = [e.clientY, s.bpm]
    const move = (m: globalThis.PointerEvent) => bpm(from + (y - m.clientY) / 2)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true })
  }
  const step = (key: 'beats' | 'note', label: string, y: number) => {
    const v = s[key], values = key === 'note' ? [2, 4, 8, 16] : Array.from({ length: 12 }, (_, i) => i + 1), i = values.indexOf(v)
    const to = (d: number) => tx.set({ [key]: values[Math.min(values.length - 1, Math.max(0, i + d))], beat: 0 } as Partial<Tx>)
    return <>
      <T center y={y} h={22} color={c('muted')}>{label}</T>
      <B x={8} y={y + 50} label="-" run={() => to(-1)}><Icon name="minus" size={32} /></B>
      <T center y={y + 38} h={72} s={56} w={600}>{v}</T>
      <B x={346} y={y + 50} label="+" run={() => to(1)}><Icon name="plus" size={32} /></B>
    </>
  }
  const angle = 118 + (s.bpm - 120)
  return <div className="tx-screen">
    <Head title="Metronome" onBack={close} />
    <B x={350} y={28} label="Sound" run={() => tx.set({ menu: 'sounds' })}><Ic n="snare" /></B>
    {Array.from({ length: s.beats }, (_, i) => { const on = i === s.beat, p = Math.min(56, 370 / s.beats); return <i key={i} style={{ position: 'absolute', top: 112, left: `calc(50% + ${(i - (s.beats - 1) / 2) * p - 22}px)`, width: Math.min(44, p - 4), height: 44, borderRadius: 22, fontStyle: 'normal', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, border: `2px solid ${on ? (s.playing ? c('tick') : c('warn')) : c('text')}`, background: on && !s.playing ? c('warn', 22) : 'none', color: on && s.playing ? c('muted') : undefined }}>{i + 1}</i> })}
    <T center x={-89} y={179} h={19} s={14}>Time Signature</T><T center x={91} y={179} h={19} s={14}>Subdivisions</T>
    <button aria-label="Time Signature" onClick={() => tx.set({ sheet: 'timesig', tip: null })} style={{ ...at(67, 207, 92, 68), background: c('surface-1'), borderRadius: 8, flexDirection: 'column', fontSize: 18, lineHeight: '22px' }}><span>{s.beats}</span><span>{s.note}</span></button>
    <button aria-label="Subdivisions" onClick={() => tx.set({ sheet: 'sub', tip: null })} style={{ ...at(246, 207, 92, 68), background: c('surface-1'), borderRadius: 8 }}><Notes n={s.sub} s={36} /></button>
    <svg onPointerDown={drag} style={{ position: 'absolute', left: 'calc(50% - 130px)', top: 369, touchAction: 'none' }} width="260" height="260" viewBox="-130 -130 260 260" role="slider" aria-label="Tempo" aria-valuenow={s.bpm}>
      <circle r="130" fill={c('surface-1', 60)} />
      {Array.from({ length: 72 }, (_, i) => <line key={i} x1="0" y1="-118" x2="0" y2="-90" stroke={c('line-strong')} strokeWidth="2" transform={`rotate(${i * 5})`} />)}
      <line x1="0" y1="-118" x2="0" y2="-86" stroke={c('warn')} strokeWidth="2" transform={`rotate(${angle})`} />
      <circle r="74" fill={c('surface-2')} />
    </svg>
    <button aria-label="Tap tempo" onClick={tap} style={{ position: 'absolute', left: 'calc(50% - 60px)', top: 439, width: 120, height: 120, borderRadius: 60 }} />
    <T center y={469} h={40} s={48} w={600} style={{ pointerEvents: 'none' }}>{s.bpm}</T>
    <T center y={521} h={19} s={14} style={{ pointerEvents: 'none' }}>TAP</T>
    <B x={45} y={621} label="-" run={() => bpm(s.bpm - 1)}><Icon name="minus" size={32} /></B>
    <B x={309} y={621} label="+" run={() => bpm(s.bpm + 1)}><Icon name="plus" size={32} /></B>
    <B x={40} y={756} w={322} h={38} run={() => tx.set({ playing: !s.playing, beat: 0, live: true })} style={{ borderRadius: 19, background: c('surface-2'), color: c('warn'), gap: 8, fontSize: 16, fontWeight: 600 }}><Tri s={20} d={s.playing ? STOP : undefined} />{s.playing ? 'Stop' : 'Start'}</B>
    {s.tip && <button className="tx-tip up" onClick={() => tx.set({ tip: null })} style={at(72, 291, 230)}>{s.tip}</button>}
    {s.menu === 'sounds' && <Pop x={226} y={76} w={160} right items={SOUNDS.map(([label, icon]) => ({ label, icon, on: s.sound === label, run: () => tx.set({ sound: label }) }))} />}
    {s.sheet === 'sub' && <Sheet top={550} onClose={() => tx.set({ sheet: null })}>
      <T center y={28} h={24} s={18} w={600}>Subdivisions</T>
      {[1, 2, 3, 4].map(n => <button key={n} aria-label={String(n)} aria-pressed={s.sub === n} onClick={() => tx.set({ sub: n })} style={{ ...at(n % 2 ? 16 : 209, n < 3 ? 84 : 188, 177, 88), borderRadius: 8, background: s.sub === n ? c('text') : c('surface-3'), color: s.sub === n ? c('ink') : c('tick-bar') }}><Notes n={n} /></button>)}
    </Sheet>}
    {s.sheet === 'timesig' && <Sheet top={481} onClose={() => tx.set({ sheet: null })}>
      <T center y={28} h={24} s={18} w={600}>Time Signature</T>
      {step('beats', 'Beats per bar', 84)}{step('note', 'Note Value', 234)}
    </Sheet>}
  </div>
}
export { pc }
