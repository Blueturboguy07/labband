// AutoPitch: one big knob, four tabs with voices, the key card and the settings card. Behavior: map/journeys/J2-vocal-sound.md.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { gesture, project, ui } from '../../store'
import { Icon, Pop, Slider } from '../../ui'
import { PITCH_SETS, pitchGlyph } from '../../ui/art'
import { drag, SLOP, still } from '../../feel'
import { engine } from '../../engine'
import { say } from '../../device'
import type { SlotProps } from '../../routes'
import { Panel, closePanel, low } from '../../screens/Panel'
import { ALL, current, pickKey, tuneTo, vx } from './state'
import { B, Choices, I, T, TrackHead, at, clamp } from './parts'
import { useWide } from '../../wide'

const TABS = [['Essentials', 87], ['Hip Hop', 78], ['Hyperpop', 91], ['Sci-Fi', 59]] as const
const COLORS = ['var(--link)', 'var(--danger)', 'var(--track-7)', 'var(--track-6)']
const WORDS = ['Lightest', 'Light', 'Medium', 'Heavy', 'Heaviest']
export const ROOTS = ['C', 'C♯/D♭', 'D', 'D♯/E♭', 'E', 'F', 'F♯/G♭', 'G', 'G♯/A♭', 'A', 'A♯/B♭', 'B']
const ROOT_BOX = [[8, 40], [49, 58], [107, 41], [148, 55], [203, 31], [235, 39], [274, 57], [331, 41], [373, 62], [435, 40], [475, 58], [533, 40]]
const SCALES = [['Custom', 16, 97], ['Chromatic', 113, 92], ['Major', 205, 64], ['Minor', 269, 63], ['Major Pentatonic', 332, 140], ['Minor Pentatonic', 472, 140]] as const
const SHORT: Record<string, string> = { Major: 'maj', Minor: 'min', 'Major Pentatonic': 'maj pentatonic', 'Minor Pentatonic': 'min pentatonic' }
export const keyText = (root: string, scale: string) => scale === 'Chromatic' || scale === 'Custom' ? scale : `${root.split('/')[0]} ${SHORT[scale] ?? scale}`

/** The three algorithms of the core (native/core/src/pitch.rs). */
const ALGOS = [['Original', 'Fast tuning with a strong, artificial sound.'], ['Low-Latency', 'Fast tuning with the shortest delay. Good for monitoring.'], ['Formant-Preserving (Beta)', 'Changes the pitch and keeps the natural color of the voice.']]
/** Two rows of keys: name, note, place from the middle in keys. */
const KEYS: [string, number, number][][] = [[['C♯ D♭', 1, -2.5], ['D♯ E♭', 3, -1.5], ['F♯ G♭', 6, .5], ['G♯ A♭', 8, 1.5], ['A♯ B♭', 10, 2.5]], [['C', 0, -3], ['D', 2, -2], ['E', 4, -1], ['F', 5, 0], ['G', 7, 1], ['A', 9, 2], ['B', 11, 3]]]
function OwnScale() {
  const wide = useWide(), notes = vx.use().notes ?? ALL
  const tap = (n: number) => { const next = [...notes].map((c, i) => i === n ? c === '1' ? '0' : '1' : c).join(''); if (next.includes('1')) vx.set({ notes: next }) }
  return <>
    {!wide && <T x={0} r={0} y={114} h={17} style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>Customize the scale:</T>}
    {KEYS.flatMap((row, k) => row.map(([name, n, x]) => <button key={n} className="vx-note" aria-label={name.replace(' ', '/')} aria-pressed={notes[n] === '1'} style={wide ? { left: `calc(50% + ${n * 48 - 284}px)`, top: 61 } : { left: `calc(50% + ${x * 48 - 20}px)`, top: 142 + k * 46 }} onClick={() => tap(n)}>{name.split(' ').map((w, i) => <span key={w} className="t" style={name.length > 1 ? i ? { right: 5, bottom: 4 } : { left: 5, top: 4 } : { position: 'static' }}>{w}</span>)}</button>))}
  </>
}

const spot = (f: number, r: number) => { const a = (f * 270 - 135) * Math.PI / 180; return `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}` }
/** Flame tongues: from, to, height. */
const TONGUES = [[.3, .52, 6], [.44, .66, 14], [.6, .8, 24], [.76, .93, 17]]
const flame = (f: number) => 72 + 7 * f + Math.max(0, ...TONGUES.map(([a, b, h]) => f > a && f < b ? h * ((f - a) / (b - a)) ** 1.7 : 0))
function shape(tab: number, from: number, to: number) {
  const steps = Math.max(2, Math.round((to - from) * 160)), fs = Array.from({ length: steps + 1 }, (_, i) => from + (to - from) * i / steps)
  if (tab === 1) return `M${fs.map(f => spot(f, flame(f))).join('L')}L${fs.reverse().map(f => spot(f, 69 + f)).join('L')}Z`
  return `M${fs.map(f => spot(f, 74 + f * 3 + (1.6 + f * 7) * Math.sin(f * Math.PI * 36))).join('L')}`
}
/** The marks around the knob. They grow with the value; each tab has its own drawing. */
function Ring({ tab, v, on }: { tab: number; v: number; on: boolean }) {
  const lit = on ? COLORS[tab] : 'var(--muted)', dark = 'var(--tick)'
  if (tab === 1 || tab === 3) return <g fill={tab === 1 ? undefined : 'none'} strokeWidth={tab === 1 ? 0 : 3} strokeLinecap="round" strokeLinejoin="round">
    {v < .995 && <path d={shape(tab, v, 1)} {...(tab === 1 ? { fill: dark } : { stroke: dark })} />}{v > .005 && <path d={shape(tab, 0, v)} {...(tab === 1 ? { fill: lit } : { stroke: lit })} />}
  </g>
  return <>{Array.from({ length: 49 }, (_, i) => { const f = i / 48, len = (3 + f * 11) * (tab === 2 ? i % 3 ? .7 : 1.5 : 1); return <path key={i} d={`M${spot(f, 72)}L${spot(f, 72 + len)}`} strokeWidth="3" stroke={v > 0 && f <= v ? lit : dark} /> })}</>
}

const wordOf = (v: { on: boolean; knob: number }) => !v.on || !v.knob ? 'Off' : WORDS[Math.min(4, Math.ceil(v.knob * 5) - 1)]
/** On a phone on its side, a line takes the place of the knob. */
function Level() {
  const v = vx.use(), on = v.on && v.knob > 0, [number, setNumber] = useState(false), timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const to = (knob: number) => { vx.set({ knob, on: knob > 0 }); setNumber(true); clearTimeout(timer.current); timer.current = window.setTimeout(() => setNumber(false), 2000) }
  const y = (px: number) => `calc(40.5% + ${px}px)` // 211 at a height of 402, 194 at 360
  return <>
    <T x="11.1%" y={y(56.5)} h={19} cls="vx-mute">Intensity</T>
    <T r="11.1%" y={y(56.5)} h={19}>{number ? `${Math.round(v.knob * 100)}%` : wordOf(v)}</T>
    <Slider className="vx-level" label="Intensity" value={v.knob} onChange={to} style={{ ...at({ x: '11.1%', r: '11.1%', y: y(73.5) }), '--lit': on ? COLORS[v.tab] : 'var(--muted)' } as React.CSSProperties} />
  </>
}

/** The knob of 260 px travel. While it turns, a small box shows the percent; two seconds later the word comes back. */
function Dial() {
  const v = vx.use(), on = v.on && v.knob > 0, [turn, setTurn] = useState(false), [number, setNumber] = useState(false), timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const down = (e: PointerEvent) => {
    e.stopPropagation()
    const from = v.knob
    drag(e, {
      axis: 'y', start: () => { gesture.start(); setTurn(true); setNumber(true); clearTimeout(timer.current) },
      move: (_, dy) => { const knob = clamp(from - (dy - Math.sign(dy) * SLOP) / 260); vx.set({ knob, on: knob > 0 }) },
      end: () => { gesture.end(); setTurn(false); timer.current = window.setTimeout(() => setNumber(false), 2000) },
    })
  }
  const word = wordOf(v)
  return <div className="vx-dial" role="slider" aria-label="Intensity" aria-valuenow={Math.round(v.knob * 100)} aria-valuetext={word} onPointerDown={down}>
    <svg viewBox="-100 -100 200 200" width="200" height="200" aria-hidden="true">
      <Ring tab={v.tab} v={v.knob} on={on} />
      <circle r="64" fill="var(--surface-3)" />
      <line y1="-44" y2="-24" stroke="var(--text)" strokeWidth="5" strokeLinecap="round" style={{ transform: `rotate(${v.knob * 270 - 135}deg)`, transition: turn || still() ? undefined : 'transform .2s ease-out' }} />
    </svg>
    {number ? <span key="n" className="vx-word"><b>{Math.round(v.knob * 100)}%</b></span> : <span key={word} className="vx-word word">{word}</span>}
  </div>
}

export function AutoPitch(_: SlotProps) {
  const v = vx.use(), p = project.use(s => ({ tracks: s.tracks, selectedTrack: s.selectedTrack })), id = ui.use(u => u.trackView)
  const t = p.tracks.find(x => x.id === (id ?? p.selectedTrack)) ?? p.tracks[0]
  const row = useRef<HTMLDivElement>(null), wide = useWide()
  useEffect(() => {
    if (!v.detect || still()) return
    let live = true
    engine.key(current()?.id ?? '').then(k => {
      if (!live) return
      if (k) return tuneTo(ROOTS[k.root], k.minor)
      vx.set({ detect: false }); ui.set({ toast: 'No key found on this track' })
    }, e => { if (live) { vx.set({ detect: false }); ui.set({ toast: say(e) }) } })
    return () => { live = false }
  }, [v.detect])
  // The chosen root and scale are in sight when the card opens.
  useEffect(() => {
    if (v.keyMenu && !still()) document.querySelectorAll<HTMLElement>('.vx-keycard .vx-scroll-x').forEach(r => { const b = r.querySelector<HTMLElement>('.sel'); if (b) r.scrollLeft = (r.matches('.vx-keyrow') ? b.closest<HTMLElement>('.vx-scroll-x')!.offsetLeft : 0) + b.offsetLeft + b.offsetWidth / 2 - r.clientWidth / 2 })
  }, [v.keyMenu, v.detect])
  // On its side, all voices stand in one row. The chosen one is in sight.
  useEffect(() => { const b = wide && row.current?.querySelector<HTMLElement>('.sel, .rest'); if (b) row.current!.scrollLeft = b.offsetLeft - 24 }, [wide])
  const algo = ALGOS.some(a => a[0] === v.algo) ? v.algo : 'Original', on = v.on && v.knob > 0, open = v.keyMenu || v.detect, own = v.scale === 'Custom', free = v.scale !== 'Chromatic' && !own
  const setTab = (tab: number) => { if (tab === v.tab) return; vx.set({ tab, effect: PITCH_SETS[tab][0], on: true, knob: v.knob || 1 }); row.current?.scrollTo(0, 0) }
  return <Panel close={closePanel}>
    <TrackHead name={t?.name ?? 'Voice/Audio'} color={t?.color ?? 1} close={closePanel} />
    <button className={`vx-key ${open ? 'on' : ''}`} style={wide ? { right: 93, top: 108, height: 31 } : { right: 94, top: 105 }} onClick={() => vx.set({ keyMenu: !open, detect: false, adv: false })}><span className="vx-t">{keyText(v.keyRoot, v.scale)}</span><I n={open ? 'up' : 'down'} size={16} /></button>
    <button className={`vx-round ${v.adv ? 'on' : ''}`} aria-label="AutoPitch settings" style={at(wide ? { r: 54, y: 108, w: 31, h: 31 } : { r: 55, y: 107, w: 32, h: 32 })} onClick={() => vx.set({ adv: !v.adv, keyMenu: false, detect: false })}><I n="adjust" size={18} /></button>

    {wide ? <>
      <Level />
      <div ref={row} className="vx-scroll-x vx-voicerow">
        {PITCH_SETS.map((set, tab) => set.map(n => <button key={n} className={`vx-fxbtn ${v.effect === n ? on ? 'sel' : 'rest' : ''}`} onClick={() => vx.set(v.effect === n && on ? { on: false } : { tab, effect: n, on: true, knob: 1 })}>
          <i><I n={pitchGlyph(n)} /></i><span className="vx-t">{n}</span>
        </button>))}
      </div>
    </> : <>
    <Dial />

    {/* A row, not fixed places: with large text of the phone the tabs stay apart. */}
    <div className="vx-tabrow" style={at({ x: 0, r: 0, y: low(568), h: 48 })}>{TABS.map(([n, w], i) => <button key={n} className={`vx-tab ${v.tab === i ? 'sel' : ''}`} style={{ flexBasis: w }} onClick={() => setTab(i)}>{n}</button>)}</div>
    <div ref={row} className="vx-scroll-x" style={at({ x: 0, r: 0, y: low(630), h: 102 })}>
      <div key={v.tab} className="vx-voices">
        {PITCH_SETS[v.tab].map((n, i) => <B key={n} x={24 + i * 74} y={0} w={74} h={98} cls={`vx-fxbtn ${v.effect === n ? on ? 'sel' : 'rest' : ''}`} onClick={() => vx.set(v.effect === n && on ? { on: false } : { effect: n, on: true, knob: 1 })}>
          <i><I n={pitchGlyph(n)} /></i><span className="vx-t">{n}</span>
        </B>)}
      </div>
    </div>
    </>}

    {open && <Pop onClose={() => vx.set({ keyMenu: false, detect: false })} origin="70% 0" className="vx-panel vx-keycard" style={at({ x: 8, r: 8, y: wide ? 149 : 169, h: wide ? 112 : own && !v.detect ? 248 : 173 })}>
      {v.detect ? <>
        <i className="vx-spin" style={at({ x: 'calc(50% - 9px)', y: wide ? 8 : 31, w: 18, h: 18 })} />
        <T x={0} r={0} y={wide ? 33 : 78} h={19} style={{ textAlign: 'center', color: 'var(--muted)' }}>Detecting the key...</T>
        <B x={8} r={8} y={wide ? 60 : 121} h={47} cls="vx-wide" style={{ width: 'auto' }} onClick={() => vx.set({ detect: false, keyMenu: true })}>Cancel</B>
      </> : <>
        <div className={wide ? 'vx-scroll-x vx-keyrow' : 'contents'}>
        <div className="vx-scroll-x" style={at({ x: 0, r: 0, y: 5, h: 48 })}><div style={{ position: 'relative', width: 585, height: 1 }}>
          {ROOTS.map((n, i) => <B key={n} x={ROOT_BOX[i][0] - 4} y={0} w={ROOT_BOX[i][1]} h={47} off={own} cls={`vx-root ${own ? 'dim' : free && v.keyRoot === n ? 'sel' : ''}`} onClick={() => pickKey(n)}>{n}</B>)}
        </div></div>
        <div className="vx-scroll-x" style={at({ x: 0, r: 0, y: 52, h: 48 })}><div style={{ position: 'relative', width: 612, height: 1 }}>
          {SCALES.map(([n, x, w]) => <B key={n} x={x - 8} y={5} w={w} h={43} cls={`vx-root ${v.scale === n ? 'sel' : ''}`} onClick={() => vx.set({ scale: n })}>{n}</B>)}
        </div></div>
        </div>
        {own ? <OwnScale /> : <B x={8} r={8} y={wide ? 58 : 117} h={48} cls="vx-wide" style={{ width: 'auto' }} onClick={() => vx.set({ detect: true, keyMenu: true })}>AutoDetect Key</B>}
      </>}
    </Pop>}

    {v.adv && <Pop onClose={() => vx.set({ adv: false })} origin="85% 0" className="vx-panel" style={at({ x: 8, r: 8, y: wide ? 149 : 169, h: wide ? 116 : v.info ? 259 : 216 })}>
      <B x={10} y={3} w={48} h={48} label="Info" onClick={() => vx.set({ info: !v.info })}><Icon name="info" size={20} /></B>
      <T x={44} r={44} y={16} h={22} style={{ textAlign: 'center', fontSize: 16, fontWeight: 600 }}>AutoPitch Settings</T>
      <T x={32} y={wide ? 51 : 70} h={19} cls="vx-m">Harmony Mix</T>
      <div className="vx-val" style={at({ r: wide ? 'calc(50% + 21px)' : 21, y: wide ? 45 : 62, w: 56, h: 30 })}>{Math.round(v.harmony * 100)} <em>%</em></div>
      <Slider label="Harmony Mix" value={v.harmony} start={1} onChange={harmony => vx.set({ harmony })} style={at({ x: 32, r: wide ? 'calc(50% + 28px)' : 28, y: wide ? 73 : 104 })} />
      {v.info && <T x={32} y={wide ? 96 : 134} h={15} cls="vx-help">Adjusts the amount of harmony in the mix.</T>}
      <T x={wide ? 'calc(50% + 16px)' : 32} y={wide ? 51 : v.info ? 182 : 159} h={19} cls="vx-m">Algorithm</T>
      <button className="vx-select" aria-label="Algorithm" style={at({ r: 32, y: wide ? 44 : v.info ? 175 : 152, w: 132, h: 32 })} onClick={() => vx.set({ drop: 'Algorithm' })}><span className="vx-t">{algo}</span><I n="down" size={16} /></button>
      {v.info && <T x={wide ? 'calc(50% + 16px)' : 32} y={wide ? 96 : 214} h={15} cls="vx-help">Selects the pitch-shifting algorithm.</T>}
    </Pop>}
    {v.adv && v.drop === 'Algorithm' && <Choices title="Algorithm" options={ALGOS} value={algo} pick={algo => vx.set({ algo })} close={() => vx.set({ drop: null })} />}
  </Panel>
}
