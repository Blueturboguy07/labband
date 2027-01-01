// Sampler (16 pads, pad editor) and looper (24 loops, live effects).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer } from 'react'
import { Ask, Dialog, DialogButtons, Field, Icon, Knob, Menu, Sheet } from '../../ui'
import { SLOP, drag, haptic, muteClick } from '../../feel'
import { edit, gesture, makeStore, project, shelf, stop, taping, ui, type Track } from '../../store'
import { engine, levels } from '../../engine'
import { say } from '../../device'
import { openReport } from '../../report'
import { Panel } from '../../screens/Panel'
import { CHUNK, FileWave, colorVar, longOf, outline, useCurve, useEnds, useWidth } from '../../screens/Timeline'
import { selected, useTrack } from '../../screens/tracks'
import { KNOBS, byHand, kitPads, loopPack, newPad, newLooper, sampler, setData, setPad, touchNote, type Pad } from './song'
import { Head, I, T, Velocity, at, bx, pop, room, slider } from './state'
import { Browser, KitPage } from './browse'
import { FINE, WAY, copied, dialText, marked, marks, notch, pinched, widest, zoomed, type Zoom } from './dials'
import { packInfo } from './library'
import { NoteEditor } from './notes'
import { appBox, useWide } from '../../wide'

/** Asks if the song takes the tempo and the key of a pack. */
export function PackDialog({ pack }: { pack: string }) {
  const { tempo, key } = packInfo(pack), done = () => bx.set({ pop: '' })
  return <Ask text={`Recommended settings for this audio pack are ${tempo} BPM and ${key.replace('Major', 'major').replace('Minor', 'minor')}.`} onClose={done} buttons={[['No, thanks', done], ['Set tempo and key', () => { edit({ tempo, key }); done() }]]} />
}

const COLORS = ['--track-2', '--track-7', '--track-3', '--track-4']
const NOTE = 36
const DIALS = ['Volume', 'Pan', 'Pitch', 'Attack', 'Release', 'Tone']
const SHAPES = [[1, 1.6], [1, 9], [1, 5], [.9, 6], [.7, .6], [.7, .7], [.7, .9], [.35, 1.6], [.8, 14], [.7, 7], [.7, 2.6], [.7, 5], [.8, 1.2], [.8, 1.2], [.8, 1.2], [.8, 1.2]]
/** Short sounds have few values: the line between them is straight. */
const between = (v: Uint8Array, x: number) => { const p = x * (v.length - 1), i = Math.floor(p), a = v[i] ?? 0; return a + ((v[i + 1] ?? a) - a) * (p - i) }
/** The loudness shape of a pad: from its sound file, or from the fall time of its built-in voice. */
/** `whole`: the editor shows all of a built-in sound. A pad shows only the part that it plays. */
function PadWave({ pad, n = 60, whole }: { pad: Pad; n?: number; whole?: boolean }) {
  const curve = useCurve(pad.clip), [top, fall] = SHAPES[pad.voice ?? 0], [r0, r1] = pad.range ?? [0, 1], [a, b] = whole ? [r0, r1] : [r0 + (r1 - r0) * pad.start, r0 + (r1 - r0) * pad.end]
  // A short cut has few values in the list of its file. The core makes finer ones: one or two for each point, in at most two pieces.
  const long = curve ? longOf(curve) : 0, secs = Math.max(.001, (b - a) * long), lod = n * 2 ** Math.ceil(Math.log2(1 / secs)), k = Math.floor(a * long * lod / CHUNK), short = !!pad.clip && !!curve && secs * 50 < n
  const ends = [useEnds(pad.clip ?? '', lod, k, short), useEnds(pad.clip ?? '', lod, k + 1, short && b * long * lod > (k + 1) * CHUNK)]
  const loud = (j: number) => { const p = ends[Math.floor(j / CHUNK) - k], q = j % CHUNK * 2; return p ? Math.max(p[q], -p[q + 1]) : null }
  const v = Array.from({ length: n }, (_, i) => {
    const x = a + (b - a) * (pad.reversed ? 1 - i / n : i / n), fine = short ? loud(Math.min(Math.ceil(b * long * lod) - 1, Math.floor(x * long * lod))) : null
    if (fine !== null) return Math.max(.01, fine * (pad.loud ? 1.3 : 1))
    if (curve) return Math.max(.01, between(curve.values, x) / 255 * (pad.loud ? 1.3 : 1))
    return Math.max(.01, top * Math.exp(-x * fall) * (.85 + .15 * Math.cos(i * 2.7)))
  })
  return <svg className="bx-pwave" viewBox={`0 -1.05 ${n - 1} 2.1`} preserveAspectRatio="none" aria-hidden><path d={outline(v)} /></svg>
}

const PULL = 44
let begun: Promise<unknown> = Promise.resolve()
export async function tape(t: Track, i: number, locked = false) {
  if (project.get().transport !== 'stopped') await stop()
  taping.set({ pad: i, from: 0, locked, near: false })
  haptic('hold')
  begun = engine.sample(true).then(() => { taping.set({ from: performance.now() }); return true }, e => { taping.set({ pad: -1 }); ui.set({ toast: say(e) }); return false })
}
export async function tapeEnd(id: string, i: number) {
  const ok = await begun
  if (taping.get().pad !== i) return
  taping.set({ pad: -1 })
  if (!ok) return
  const take = await engine.sample(false).catch(e => { ui.set({ toast: say(e) }); return null })
  if (!take?.clip) return ui.set({ toast: 'Hold the microphone to record' })
  const t = project.get().tracks.find(t => t.id === id)
  if (t) setPad(t, i, newPad(`Recording ${i + 1}`, { clip: take.clip }))
  bx.set({ pop: '' })
}
const clockText = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`
function TapeTime({ from }: { from: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => { const put = () => { if (ref.current) ref.current.textContent = clockText(from ? (performance.now() - from) / 1000 : 0) }; put(); const h = setInterval(put, 100); return () => clearInterval(h) }, [from])
  return <span className="time" ref={ref} />
}
const Lock = ({ shut }: { shut: boolean }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.400"><path d="M5 11h14v10H5z" /><path d={shut ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 8 0'} fill="none" /></svg>
/** An empty pad that was tapped: a sound file on top, the microphone below. */
function ArmedPad({ t, i }: { t: Track; i: number }) {
  const s = taping.use(), on = s.pad === i, locked = on && 'locked' in s && s.locked, from = 'from' in s ? s.from : 0
  useEffect(() => () => { if (taping.get().pad === i) tapeEnd(t.id, i) }, [t.id, i])
  const down = (e: ReactPointer) => {
    if (e.button || on) return
    const id = e.pointerId, y = e.clientY
    tape(t, i)
    const move = (m: PointerEvent) => { if (m.pointerId !== id || taping.get().pad !== i) return; const now = y - m.clientY > PULL; if (now !== (taping.get() as { near: boolean }).near) { taping.set({ near: now }); if (now) haptic('switch') } }
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      if (taping.get().pad === i && (taping.get() as { near: boolean }).near) taping.set({ locked: true }); else tapeEnd(t.id, i)
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  return <div data-pad={i} className={['bx-pad sel armed', on && 'tape', locked && 'locked'].filter(Boolean).join(' ')}>
    {on ? <button className="whole" aria-label={`Stop recording on pad ${i + 1}`} onClick={() => { if (locked) tapeEnd(t.id, i) }}>{locked ? <i className="stop" /> : <Icon name="mic" size={24} />}<TapeTime from={from} /></button>
      : <><b>{i + 1}</b><button aria-label={`Add a sound to pad ${i + 1}`} onClick={() => bx.set({ pop: 'add' })}><Icon name="addsample" size={24} /></button><i className="line" /></>}
    <button className="mic" aria-label={`Hold to record on pad ${i + 1}`} style={on ? { opacity: 0, pointerEvents: 'none' } : undefined} onPointerDown={down}><Icon name="mic" size={24} /></button>
  </div>
}
/** The pads that take a file now. The X takes one off the list: then the pad shows its two icons again. */
type Filling = { track: string; pad: number }
const filling = makeStore<{ list: Filling[] }>({ list: [] })
const drop = (f: Filling) => filling.set({ list: filling.get().list.filter(x => x !== f) })
async function fill(track: string, pad: number) {
  const mine = { track, pad }
  let shown = false
  const stopped = () => shown && !filling.get().list.includes(mine)
  try {
    const c = await engine.pick(() => { if (!shown) { shown = true; filling.set({ list: [...filling.get().list, mine] }) } })
    // The other pads work during this time, so the track is read again.
    const t = project.get().tracks.find(t => t.id === track)
    if (c && t && !stopped()) { setPad(t, pad, newPad(c.name.replace(/\.\w+$/, ''), { clip: c.clip })); if (bx.get().pad === pad) bx.set({ pop: '' }) }
  } catch (e) { if (!stopped()) ui.set({ toast: (e as { code?: string }).code === 'midi_file' ? say(e) : { text: 'Unable to import file. Please check that your file is not corrupted.', label: 'Report', run: openReport } }) }
  drop(mine)
}
const FillingPad = ({ i, f }: { i: number; f: Filling }) => <div data-pad={i} className="bx-pad sel fill"><b>{i + 1}</b>
  <button aria-label="Cancel" onClick={() => drop(f)}><svg className="arc" width="42" height="42" viewBox="-21 -21 42 42"><circle r="19.2" pathLength="360" /></svg><svg width="12" height="12" viewBox="0 0 12 12"><path d="M1.300 1.300l9.400 9.400M10.700 1.300l-9.400 9.400" /></svg></button></div>
/** The pads of a track now. A finger can stay down while they change. */
const padsOf = (t: Track) => sampler(project.get().tracks.find(x => x.id === t.id) ?? t).pads
/** The pad under the finger, or null between the pads. */
const under = (m: PointerEvent) => { const el = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-pad]'); return el ? Number(el.dataset.pad) : null }
const dark: number[] = []
/** The fingers on each pad: the pad stops when the last one goes. */
const held = new Map<string, number>()
/** Ends each finger that plays now. A page that closes calls them, because the end of its fingers can get lost. */
const playing = new Set<() => void>()
/** One finger plays the pad under it: the pad that it leaves stops, the pad that it reaches begins. On an empty pad nothing sounds. `stay`: only the first pad, because in the editor a drag makes a copy. The editor has no Velocity slider. Gives a function that ends the note. */
function playPads(t: Track, first: number, e: ReactPointer<HTMLElement>, stay = false) {
  const id = e.pointerId, grid = e.currentTarget.parentElement!, light = (k: number, on: boolean) => grid.querySelector(`[data-pad="${k}"]`)?.toggleAttribute('data-lit', on)
  let at = -1, stopIt = (_: number) => {}
  const to = (k: number, when: number) => {
    if (k === at) return
    stopIt(when); at = k; stopIt = () => {}
    const pad = padsOf(t)[k]
    if (!pad) return
    const key = `${t.id}:${k}`
    held.set(key, (held.get(key) ?? 0) + 1)
    clearTimeout(dark[k]); light(k, true); touchNote(t, NOTE + k, stay ? .8 : byHand(.8), when)
    stopIt = end => { const left = held.get(key)! - 1; held.set(key, left); if (left) return; touchNote(t, NOTE + k, 0, end); dark[k] = window.setTimeout(() => light(k, false), pad.trig === 'Gate' ? 0 : 350) }
  }
  const move = (m: PointerEvent) => { if (m.pointerId !== id) return; const k = under(m); if (k !== null && k !== at) { muteClick(); to(k, m.timeStamp) } }
  const end = (when = performance.now()) => { to(-1, when); playing.delete(end); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
  const up = (m: PointerEvent) => { if (m.pointerId === id) end(m.timeStamp) }
  playing.add(end); to(first, e.timeStamp)
  if (!stay) window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  return end
}
/** In the editor, one drag takes a copy of a pad along (`from`). `to`: the pad under the finger, BIN = the box that deletes, -1 = nothing. */
const BIN = 16
const carry = makeStore<{ from: number; to: number }>({ from: -1, to: -1 })
/** Counts the closed pages: a drag ends with its page. */
let closed = 0
function carryPad(t: Track, i: number, e: ReactPointer<HTMLElement>, quiet: () => void) {
  const grid = e.currentTarget.parentElement!
  const page = closed
  let mine = false
  drag(e, {
    slop: 10, start: () => { if (page !== closed || carry.get().from >= 0) return; mine = true; quiet(); carry.set({ from: i, to: -1 }) },
    move: (dx, dy, m) => {
      if (!mine || page !== closed) return
      grid.style.setProperty('--dx', `${dx}px`); grid.style.setProperty('--dy', `${dy}px`)
      const k = document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-bin]') ? BIN : under(m) ?? -1, to = k === i ? -1 : k
      if (to !== carry.get().to) { carry.set({ to }); if (to >= 0) haptic('switch') }
    },
    end: ({ ok }) => {
      if (!mine || page !== closed) return
      const { to } = carry.get(), pad = padsOf(t)[i], now = project.get().tracks.find(x => x.id === t.id)
      carry.set({ from: -1, to: -1 })
      if (!ok || to < 0 || !pad || !now) return
      if (to === BIN) return setPad(now, i, null)
      setPad(now, to, { ...pad }); bx.set({ pad: to })
    },
  })
}
/** The copy that follows the finger. It stands on its pad and moves with `--dx` and `--dy`. */
function Carried({ t }: { t: Track }) {
  const i = carry.use(c => c.from), pad = sampler(t).pads[i]
  return pad ? <div className="bx-pad full carried" style={{ '--p': `var(${COLORS[pad.color]})`, gridArea: `${4 - (i >> 2)} / ${i % 4 + 1} / span 1 / span 1` } as CSSProperties} aria-hidden><b>{i + 1}</b><PadWave pad={pad} /></div> : null
}
export function PadButton({ t, i, pad, small, sel }: { t: Track; i: number; pad: Pad | null; small?: boolean; sel: boolean }) {
  const armed = bx.use(s => !small && !pad && (s.pop === 'add' || s.pop === 'arm') && s.pad === i), taped = taping.use().pad, dim = taped >= 0 && taped !== i, aim = carry.use(c => c.to === i), filled = filling.use(f => f.list.find(x => x.track === t.id && x.pad === i))
  const down = (e: ReactPointer<HTMLElement>) => {
    if (e.button || !pad || dim) return
    const quiet = playPads(t, i, e, small)
    if (small) { bx.set({ pad: i, pop: '' }); carryPad(t, i, e, quiet) }
  }
  if (filled) return <FillingPad i={i} f={filled} />
  if (armed) return <ArmedPad t={t} i={i} />
  return <button data-pad={i} className={['bx-pad', pad && 'full', sel && 'sel', (small && !sel || dim) && !aim && 'dim', aim && 'aim'].filter(Boolean).join(' ')} style={pad ? { '--p': `var(${COLORS[pad.color]})` } as CSSProperties : undefined} aria-label={`Pad ${i + 1}${pad ? `, ${pad.name}` : ''}`} aria-pressed={sel}
    onPointerDown={down} onClick={() => { if (!dim) bx.set({ pad: i, pop: pad || small ? '' : 'arm' }) }}>
    <b>{i + 1}</b>{pad && <PadWave pad={pad} />}{aim && <i className="sign">{pad ? <I n="swap" s={16} w={2} /> : <Icon name="addsample" size={16} />}</i>}</button>
}
/** White bubble at the top edge: pull up to close the lock. */
function Bubble() {
  const s = taping.use()
  if (s.pad < 0 || !('locked' in s) || s.locked) return null
  const col = s.pad % 4, row = 3 - Math.floor(s.pad / 4)
  return <span className={s.near ? 'bx-bubble shut' : 'bx-bubble'} aria-label={s.near ? 'Lock closed' : 'Pull up to lock'} style={{ left: `calc(${(col + .5) * 25}% - 22px)`, top: `calc(${row * 25}% - 26px)` }}>{!s.near && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M12 21V4M5 11l7-7 7 7" /></svg>}<Lock shut={s.near} /></span>
}
export const Pads = ({ t, small, style }: { t: Track; small?: boolean; style?: CSSProperties }) => {
  const pads = sampler(t).pads, s = bx.use(s => ({ pad: s.pad, pop: s.pop, editing: s.editing })), carried = carry.use(c => c.from >= 0)
  useEffect(() => () => { closed++; carry.set({ from: -1, to: -1 }); playing.forEach(end => end()) }, [])
  return <div className={['bx-pads', small && 'small', carried && 'carry'].filter(Boolean).join(' ')} style={style}>{[3, 2, 1, 0].flatMap(r => [0, 1, 2, 3].map(c => r * 4 + c)).map(i => <PadButton key={i} t={t} i={i} pad={pads[i]} small={small} sel={s.pad === i && (s.editing || s.pop === 'starter')} />)}{small && <Carried t={t} />}<Bubble /></div>
}

/** `info`: the chosen one has the info sign, as in BandLab. A tap on it tells what it does. */
const Seg = ({ list, value, pick, style, info }: { list: string[]; value: string; pick: (v: string) => void; style: CSSProperties; info?: Record<string, string> }) =>
  <div className="bx-seg" style={{ position: 'absolute', left: 16, right: 16, height: 31, ...style }}>{list.map(l => <button key={l} aria-pressed={value === l} className={value === l ? 'on' : ''} onClick={() => value === l && info ? ui.set({ toast: info[l] }) : pick(l)}>{l}{value === l && info && <Icon name="info" size={14} />}</button>)}</div>
/** What the three play modes of a pad do. */
const MODES = { 'Gate': 'The sound plays while you hold the pad.', 'One–Shot': 'One tap plays the sound to its end.', 'Loop': 'The sound repeats while you hold the pad.' }

/** The white line at the place that sounds now, as far as the pad plays: by a finger, or by the song. It moves without React. */
function Now({ i, pad }: { i: number; pad: Pad }) {
  const ref = useRef<HTMLElement>(null), now = useRef(pad), id = selected().id
  now.current = pad
  useEffect(() => {
    let frame = 0, timer = 0, on = false
    const put = () => {
      const line = ref.current!, s = levels.pad?.note === NOTE + i ? levels.pad : null
      if (on !== !!s) { on = !!s; line.style.opacity = on ? '1' : '0' }
      // In silence it looks as often as the core reports. A page that asks for each picture answers a finger later, and it costs battery.
      if (!s) { timer = window.setTimeout(put, 33); return }
      frame = requestAnimationFrame(put)
      const [a, b] = marks(now.current), x = Math.max(0, s.x + (performance.now() - s.at) / 1000 * s.pace)
      line.style.transform = `translateX(${(a + (b - a) * (now.current.trig === 'Loop' ? x % 1 : Math.min(1, x))) * line.parentElement!.clientWidth}px)`
    }
    engine.watch(id, NOTE + i)
    put()
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); engine.watch(null) }
  }, [id, i])
  return <b ref={ref} style={{ opacity: 0 }} aria-hidden />
}
/** The sound of the pad. Two fingers make it wider until 20 ms fill the box, one finger moves it, and a tap puts the start marker there. A marker goes with one finger: the second finger puts it back. */
export function WaveBox({ i, pad }: { i: number; pad: Pad }) {
  const box = useRef<HTMLDivElement>(null), [wish, setSee] = useState<Zoom>({ z: 1, x: 0 }), curve = useCurve(pad.clip), [r0, r1] = pad.range ?? [0, 1], long = curve ? longOf(curve) : 0, secs = long * (r1 - r0), most = widest(secs), see = zoomed(wish.z, wish.x, most), now = useRef(see), wide = useWidth(box), fingers = useRef(new Map<number, number>()), base = useRef({ z: 1, x: 0, d: 1, mid: 0 }), tap = useRef(true), marker = useRef<(() => void) | null>(null)
  const set = (p: Partial<Pad>) => setPad(selected(), i, p), show = (v: Zoom) => { now.current = v; setSee(v) }, [a, b] = marks(pad)
  // A crop makes the sound shorter: then the largest zoom is smaller too.
  now.current = see
  /** The core plays at least a thousandth of a sound file. */
  const gap = Math.min(.02, Math.max(.02 / see.z, .001 / (r1 - r0)))
  const pull = (e: ReactPointer, side: 0 | 1) => {
    e.stopPropagation()
    if (e.button) return
    const w = box.current!.clientWidth * see.z
    if (!fingers.current.size) marker.current = drag(e, { axis: 'x', slop: 0, start: gesture.start, move: dx => set(marked(pad, side, (side ? b : a) + dx / w, gap)), end: gesture.end })
    down(e)
  }
  const down = (e: ReactPointer) => {
    if (e.button) return
    const id = e.pointerId, { clientX: x0, clientY: y0 } = e, b = box.current!.getBoundingClientRect(), f = fingers.current, at = (x: number) => (x - b.left) / b.width
    const two = () => { const [p, q = p] = [...f.values()]; return { d: Math.max(20 / b.width, Math.abs(p - q)), mid: (p + q) / 2 } }, hold = () => { base.current = { ...now.current, ...two() } }
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id) return
      f.set(id, at(m.clientX))
      if (marker.current) return
      if (f.size === 1 && tap.current) { if (Math.hypot(m.clientX - x0, m.clientY - y0) < SLOP) return; tap.current = false; muteClick(); hold() }
      const { d, mid } = two()
      if (f.size === 2) show(pinched(base.current, d, mid, most)); else if (f.size === 1) show(zoomed(base.current.z, base.current.x + base.current.mid - mid, most))
    }
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      f.delete(id)
      if (f.size) return hold()
      if (marker.current) { marker.current = null; return }
      const pad = sampler(selected()).pads[i]
      if (tap.current && m.type === 'pointerup' && pad) set(marked(pad, 0, (at(m.clientX) + now.current.x) / now.current.z, gap))
    }
    if (f.size && marker.current) { marker.current(); gesture.drop(); marker.current = null }
    f.set(id, at(x0)); tap.current = f.size === 1; hold()
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const n = 220 * 2 ** Math.ceil(Math.log2(see.z)), drawn = useMemo(() => pad.clip ? null : <PadWave pad={pad} n={n} whole />, [pad, n])
  // A sound file: only the part in the box and half a box beside it, as fine as the zoom.
  const wave = pad.clip ? <div className="bx-pwave"><span className="wave" style={{ transform: `scale(1, ${pad.loud ? 1.24 : .95})` }}>{secs > 0 && <FileWave clip={pad.clip} from={r0 * long} to={r1 * long} back={!!pad.reversed} wide={wide * see.z / secs} a={(see.x - .5) * wide} b={(see.x + 1.5) * wide} />}</span></div> : drawn
  return <div ref={box} className={see.z > 1 ? 'bx-wavebox wider' : 'bx-wavebox'} style={{ '--p': `var(${COLORS[pad.color]})` } as CSSProperties} onPointerDown={down}><div className="all" style={{ left: `${-see.x * 100}%`, width: `${see.z * 100}%` }}>{wave}
    <u style={{ left: 0, width: `${a * 100}%` }} /><u style={{ right: 0, width: `${(1 - b) * 100}%` }} /><Now i={i} pad={pad} />
    <i className="a" role="slider" aria-label="Sample start" aria-valuenow={Math.round(a * 100)} style={{ left: `${a * 100}%` }} onPointerDown={e => pull(e, 0)} />
    <i className="z" role="slider" aria-label="Sample end" aria-valuenow={Math.round(b * 100)} style={{ left: `${b * 100}%` }} onPointerDown={e => pull(e, 1)} /></div></div>
}
/** The box in place of the editor while a pad is on the finger. */
const Bin = () => { const over = carry.use(c => c.to === BIN); return <div data-bin className={over ? 'bx-waste hot' : 'bx-waste'}><Icon name="trash" size={26} /><span className="t">{over ? 'Release to delete' : 'Drag here to delete'}</span></div> }
/** The editor of an empty pad. */
function EmptyEditor({ t, i }: { t: Track; i: number }) {
  const s = taping.use(), on = s.pad === i, from = 'from' in s ? s.from : 0
  useEffect(() => () => { if (taping.get().pad === i) tapeEnd(t.id, i) }, [t.id, i])
  return <div className="bx-edit bx-none">
    <button className={on ? 'tape on' : 'tape'} onClick={() => on ? tapeEnd(t.id, i) : tape(t, i, true)} aria-label={on ? `Stop recording on pad ${i + 1}` : 'Start recording'}>{on ? <><i className="stop" /><TapeTime from={from} /></> : <><Icon name="mic" size={26} /><span className="t">Start recording</span></>}</button>
    <button className="find" disabled={on} onClick={() => bx.set({ view: 'samples' })}><Icon name="addsample" size={24} /><span className="t">Browse Samples</span></button>
    <button className="load" disabled={on} onClick={() => fill(t.id, i)}><Icon name="plus" size={24} /><span className="t">Import File</span></button>
  </div>
}
/** Below the editor: delete, the three pages, done. An empty pad has only "done". */
function EditBar({ t, i, none }: { t: Track; i: number; none: boolean }) {
  const tab = bx.use(s => s.edit), off = none ? { opacity: .4 } : undefined
  return <div className="bx-edcol">
    <button style={{ ...at(2, 0, 48, 48), top: 'calc(var(--e) - 56px)', ...off }} aria-label="Delete" disabled={none} onClick={() => setPad(t, i, null)}><Icon name="trash" size={20} /></button>
    {([['wave', 'wave', 'Sample'], ['knobs', 'dials', 'Sound'], ['color', 'roller', 'Group and color']] as const).map(([id, ic, label], k) => <button key={id} className={tab === id && !none ? 'bx-etab on' : 'bx-etab'} style={{ position: 'absolute', left: `calc(50% - 62px + ${k * 44}px)`, top: 'calc(var(--e) - 50px)', width: 36, height: 36, ...off }} aria-label={label} aria-pressed={tab === id && !none} disabled={none} onClick={() => bx.set({ edit: id })}><I n={ic} s={20} /></button>)}
    <button style={{ position: 'absolute', right: 2, top: 'calc(var(--e) - 56px)', width: 48, height: 48 }} aria-label="Done" onClick={() => bx.set({ editing: false })}><Icon name="check" size={20} /></button>
  </div>
}
function PadEditor({ t, i, pad }: { t: Track; i: number; pad: Pad }) {
  const [ask, setAsk] = useState<null | 'slice' | number[]>(null), [held, setHeld] = useState(-1)
  const wide = useWide(), tab = bx.use(s => s.edit), [fine, setFine] = useState(false), carried = carry.use(c => c.from >= 0), set = (p: Partial<Pad>) => setPad(selected(), i, p)
  const turn = (k: number, v: number) => {
    const now = sampler(selected()).pads[i]
    if (!now) return
    if (k === 2) { v = notch(v, fine); if (v === now.knobs[k]) return; if (!fine) haptic('switch') }
    set({ knobs: now.knobs.map((x, j) => j === k ? v : x), law: (now.law ?? 0) | 1 << k })
  }
  /** AutoSlice: cuts the part between the markers at its hits. This pad keeps the first slice, the next ones go on the empty pads. */
  const slice = async () => {
    setAsk(null)
    const { start, end } = pad
    let cuts = [0, 1, 2, 3, 4, 5, 6, 7].map(k => start + (end - start) * k / 8)
    if (pad.clip) try {
      const long = await engine.peaks(pad.clip).then(c => c ? longOf(c) : 0), [a, b] = pad.range ?? [0, 1], at = (x: number) => (a + (b - a) * x) * long
      const found = long ? (await engine.hits(pad.clip, at(start), at(end))).map(h => (h[0] / long - a) / (b - a)) : []
      if (found.length > 1) cuts = [start, ...found.filter(x => x > start + .005)]
    } catch (e) { return ui.set({ toast: say(e) }) }
    if (cuts.length - 1 > sampler(t).pads.filter(p => !p).length) setAsk(cuts)
    else put(cuts, false)
  }
  /** `over`: the slices go on pad 1, 2, 3 …, also when these have a sound. */
  const put = (cuts: number[], over: boolean) => {
    const now = sampler(project.get().tracks.find(x => x.id === t.id) ?? t), to = over ? now.pads.map((_, k) => k) : [i, ...now.pads.flatMap((p, k) => p ? [] : [k])]
    setData(t.id, { edited: !!now.kit, pads: now.pads.map((p, k) => { const j = to.indexOf(k); return j < 0 || j >= cuts.length ? p : { ...pad, name: `${pad.name} ${j + 1}`, start: Math.max(0, cuts[j]), end: cuts[j + 1] ?? pad.end } }) })
    setAsk(null)
  }
  return <>
    {ask === 'slice' && <Ask title="AutoSlice" text="Automatically slice the sample and assign to other pads in the Sampler." onClose={() => setAsk(null)} buttons={[['Cancel', () => setAsk(null)], ['Slice Now', slice]]} />}
    {held >= 0 && <Sheet top={734} onClose={() => setHeld(-1)}><span className="sheet-title" style={{ top: 15 }}>{DIALS[held]}</span>
      <button className="bx-copy" onClick={() => { const now = sampler(selected()); setHeld(-1); if (now.pads[i]) setData(t.id, { edited: !!now.kit, pads: copied(now.pads, i, held) }) }}>Copy value to other pads</button></Sheet>}
    {Array.isArray(ask) && <Ask title="Overwrite Existing Pads?" text="There are more slices than empty pads in the Sampler. Would you like to fill in only empty pads or overwrite?" onClose={() => setAsk(null)} buttons={[['Fill In Pads', () => put(ask, false)], ['Overwrite', () => put(ask, true)]]} />}
    {carried ? <div className="bx-edit"><Bin /></div> : <div key={tab} className="bx-edit">
    {tab === 'wave' && <>
      <Seg list={['Gate', 'One–Shot', 'Loop']} value={pad.trig} info={MODES} pick={v => set({ trig: v as Pad['trig'] })} style={wide ? { top: 0, left: 8, right: 8 } : { top: 'min(161px, var(--e) - 216px)' }} />
      <WaveBox key={i} i={i} pad={pad} />
      <div className="bx-tools4">{([['norm', 'Normalize', () => set({ loud: true })], ['crop', 'Crop', () => set({ start: 0, end: 1, range: cut(pad) })], ['rev', 'Reverse', () => set({ reversed: !pad.reversed })], ['cut', 'AutoSlice', () => setAsk('slice')]] as const).map(([n, label, run]) => <button key={n} aria-label={label} onClick={run}><I n={n} s={22} /></button>)}</div>
    </>}
    {tab === 'knobs' && DIALS.map((l, k) => <div key={l} className={k === 4 && pad.trig === 'One–Shot' ? 'bx-padknob dim' : 'bx-padknob'} style={wide ? { left: `${(k % 3 * 2 + 1) / .06}%`, top: k < 3 ? 36 : 128 } : { left: `${(72 + (k % 3) * 129) / 4.02}%`, top: `calc(161px + (var(--e) - 217px) * ${k < 3 ? .21 : .703})` }}>
      <Knob label={l} size={58} ticks={11} value={pad.knobs[k]} start={KNOBS[k]} way={k === 2 && fine ? FINE : WAY} tip={dialText(k, pad.knobs[k])} onChange={v => turn(k, v)} onHold={() => setHeld(k)} />
      {k === 2 ? <button className="t" onClick={() => setFine(!fine)}>{fine ? 'Pitch (Fine)' : l}<Icon name="chevron" size={11} /></button> : <span className="t">{l}</span>}</div>)}
    {tab === 'color' && <>
      <Seg list={['None', '1', '2', '3', '4']} value={pad.group} pick={group => set({ group })} style={wide ? { top: 12, left: 8, right: 8 } : { top: 'min(173px, var(--e) - 200px)' }} />
      <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, ...(wide ? { bottom: 72 } : { top: 'min(219px, var(--e) - 162px)' }), fontSize: 12 }}>One sample per group can be heard at a time.</p>
      {COLORS.map((c, k) => <button key={c} aria-label={`Color ${k + 1}`} aria-pressed={pad.color === k} className={pad.color === k ? 'bx-dot on' : 'bx-dot'} style={{ position: 'absolute', ...(wide ? sideDot(k, pad.color === k) : { left: `calc(50% - 133px + ${k * 78}px)`, top: 'min(268px, var(--e) - 128px)', width: 32, height: 32 }), background: `var(${c})` }} onClick={() => set({ color: k })} />)}
      <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, top: wide ? 'calc(100% + 4px)' : 'min(318px, var(--e) - 90px)', fontSize: 12 }}>Organize your sampler with colors.</p>
    </>}
    </div>}
  </>
}
/** A color on a phone on its side: 28 px, the chosen one 35 px. */
const sideDot = (k: number, on: boolean): CSSProperties => { const s = on ? 35 : 28; return { left: `calc(${(k + 1) * 20}% - ${s / 2}px)`, bottom: 24 - s / 2, width: s, height: s, borderRadius: 18 } }
/** The part of the sound file that a pad uses after a crop. */
const cut = (p: Pad): [number, number] => { const [a, b] = p.range ?? [0, 1]; return [a + (b - a) * p.start, a + (b - a) * p.end] }

/** Opens the pad editor. Without a sound on the pad it asks for one. */
export function editPads() {
  const s = bx.get(), pads = sampler(selected()).pads
  if (s.editing) return bx.set({ editing: false })
  const i = pads[s.pad] ? s.pad : pads.findIndex(Boolean)
  bx.set(i < 0 ? { pop: 'arm' } : { pad: i, editing: true, mode: 'keys', pop: '' })
}

export function Sampler() {
  const wide = useWide(), t = useTrack('sampler'), kits = shelf.use(s => s.extra.kits) as MyKit[] | undefined, s = bx.use(s => ({ pop: s.pop, view: s.view, pad: s.pad, editing: s.editing, mode: s.mode })), busy = project.use(p => p.transport === 'recording' || p.transport === 'countin'), high = project.use(slider), soft = high > 0 && s.mode === 'keys' && !s.editing
  if (!t) return null
  const d = sampler(t), none = d.pads.every(p => !p), close = () => bx.set({ pop: '' }), pad = d.pads[s.pad], editing = s.editing && s.mode === 'keys', kept = d.own && kits?.find(k => k.name === d.kit), changed = kept ? JSON.stringify(kept.pads) !== JSON.stringify(d.pads) : d.edited
  const col = s.pad % 4, row = 3 - Math.floor(s.pad / 4)
  const load = () => { bx.set({ pop: 'arm' }); fill(t.id, s.pad) }
  return <>
    <Panel><div style={colorVar(t)}>
      <Head t={t} sub={`${d.kit ?? 'Browse Sampler Kits'}${d.kit && changed ? ' (edited)' : ''}`} accent={!d.kit} onSub={busy ? undefined : () => bx.set({ view: 'kits', pop: '' })}>
        {soft && wide && <div className="bx-headpills" ref={room} style={{ right: 96, top: 108 }}><Velocity /></div>}
        <button style={{ position: 'absolute', right: wide ? 42 : 41, top: 99, width: 48, height: 48, opacity: none ? .3 : 1 }} aria-label="View More" disabled={none} onClick={() => pop('menu')}><Icon name="dots" size={22} /></button>
      </Head>
      {s.mode === 'midi' ? <NoteEditor key={t.id} t={t} low={NOTE} high={NOTE + 15} names={m => String(m - NOTE + 1)} />
        : editing ? <>{pad ? <PadEditor t={t} i={s.pad} pad={pad} /> : <EmptyEditor t={t} i={s.pad} />}<EditBar t={t} i={s.pad} none={!pad} /><Pads t={t} small style={wide ? undefined : { top: 'var(--e)', bottom: 6, gap: 4 }} /></> : <>{soft && !wide && <Velocity top={163} />}<Pads t={t} style={wide ? undefined : { top: 167 + high, bottom: 6, gap: 4 }} /></>}
      {s.pop === 'menu' && <Menu left={appBox().width - 214} top={143} onClose={close} items={[{ label: 'Save as', run: () => bx.set({ pop: 'save' }) }, ...(kept && changed ? [{ label: 'Save', run: () => keepKit(t, d.kit!, kits!.map(k => k === kept ? { ...k, pads: d.pads } : k)) }] : []), { label: 'Clear', danger: true, run: () => { setData(t.id, { kit: null, edited: false, pads: Array(16).fill(null) }); bx.set({ editing: false }) } }]} />}
      {/* On its side the menu stands next to the pad: there is no space over or under it. */}
      {s.pop === 'add' && <Menu left={wide ? 6 + (col < 3 ? (col + 1) * (appBox().width - 7) / 4 : 3 * (appBox().width - 7) / 4 - 166) : Math.min(appBox().width - 168, 6 + col * appBox().width / 4.09)} top={wide ? `calc(100% - ${143 - row * 35}px)` : `min(calc(${167 + high}px + (100% - ${173 + high}px) * ${row / 4} + 70px), calc(100% - 77px))`} origin="top left" onClose={close} items={[{ label: 'Import File', run: load }, { label: 'Browse Samples', run: () => bx.set({ view: 'samples' }) }]} />}
    </div></Panel>
    {s.pop === 'starter' && <Sheet top={643} onClose={close}>
      <span className="t bx-title" style={{ top: 14 }}>Sampler Starter</span>
      <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, top: 38 }}>Start with a pre–made kit or create your own.</p>
      {[['Browse Sampler Kits', 'Choose from hundreds of', 'pre–made sampler kits'], ['Build From Scratch', 'Craft your own custom', 'sampler']].map(([title, a, b], i) => <button key={title} className="bx-choice" style={{ position: 'absolute', top: 81, height: 118, ...(i ? { left: 'calc(50% + 4px)', right: 16 } : { left: 16, right: 'calc(50% + 4px)' }) }} onClick={() => bx.set({ pop: '', ...(i ? {} : { view: 'kits' }) })}>
        <span style={{ ...at(12, 13), color: i ? 'var(--muted)' : 'var(--track-4)' }}><I n="wave" /></span><T x={12} y={46} h={20}>{title}</T><T x={12} y={70} h={16} s={12} c="var(--muted)">{a}</T><T x={12} y={86} h={16} s={12} c="var(--muted)">{b}</T></button>)}
    </Sheet>}
    {s.pop === 'dialog' && <PackDialog pack={d.kit ?? ''} />}
    {s.pop === 'save' && <SaveKit t={t} close={close} />}
    {(s.view === 'kits' || s.view === 'mine') && <KitPage back={() => bx.set({ view: '' })} pick={(kit, pads) => { setData(t.id, { kit, own: !!pads, edited: false, pads: pads ?? kitPads() }); bx.set({ view: '', pop: pads ? '' : 'dialog', editing: false }) }} />}
    {s.view === 'samples' && <Browser start="Samples" close={() => bx.set({ view: '' })} pick={(name, clip) => { setPad(t, s.pad, newPad(name, { clip })); bx.set({ view: '' }) }} />}
  </>
}

export type MyKit = { name: string; pads: (Pad | null)[] }
const keepKit = (t: Track, kit: string, kits: MyKit[]) => { shelf.set({ extra: { ...shelf.get().extra, kits } }); setData(t.id, { kit, own: true, edited: false }); ui.set({ toast: 'Kit saved' }) }
function SaveKit({ t, close }: { t: Track; close: () => void }) {
  const d = sampler(t), [name, set] = useState(d.kit ?? 'My Kit'), [ask, setAsk] = useState(false), n = name.trim(), mine = (shelf.get().extra.kits ?? []) as MyKit[]
  const put = () => { keepKit(t, n, [{ name: n, pads: d.pads }, ...mine.filter(k => k.name !== n)]); close() }
  const save = () => { if (!n) return; if (mine.some(k => k.name === n) && !(d.own && d.kit === n)) setAsk(true); else put() }
  if (ask) return <Ask title="Overwrite Existing Kit?" text="You already have a kit with this name." onClose={() => setAsk(false)} buttons={[['Cancel', () => setAsk(false)], ['Overwrite', put]]} />
  return <Dialog title="Save as" onClose={close}><Field label="Name" value={name} onChange={set} onEnter={save} /><DialogButtons yes="Save" onYes={save} onNo={close} /></Dialog>
}

// Looper
const ROWS = [['Beats', '--danger'], ['Bass', '--track-2'], ['Synth', '--track-3'], ['Synth', '--pink'], ['Lead', '--track-4'], ['Fx', '--track-5']]
/** The pads that play now. One pad a row. */
export const looping = makeStore<{ track: string | null; on: number[] }>({ track: null, on: [] })
const ring = (n: number, gap: number) => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, b = (i + 1 - gap) / n * 2 * Math.PI; return `M${12 + 9 * Math.sin(a)} ${12 - 9 * Math.cos(a)}A9 9 0 0 1 ${12 + 9 * Math.sin(b)} ${12 - 9 * Math.cos(b)}` }).join('')

function XY({ t, name, color, x, y }: { t: Track; name: string; color: string; x: string; y: string }) {
  const [spot, set] = useState<[number, number] | null>(null), [lock, setLock] = useState(false), box = useRef<HTMLDivElement>(null)
  const go = (e: { clientX: number; clientY: number }) => { const b = box.current!.getBoundingClientRect(), p: [number, number] = [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))]; set(p); engine.live(t.id, name, p[0], 1 - p[1]) }
  const down = (e: ReactPointer) => {
    const id = e.pointerId, move = (m: PointerEvent) => { if (m.pointerId === id) go(m) }
    const up = (m: PointerEvent) => { if (m.pointerId !== id) return; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (!lock) { set(null); engine.live(t.id, name) } }
    go(e); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  useEffect(() => () => engine.live(t.id, name), [t.id, name])
  return <div className="bx-xy" style={{ '--c': `var(${color})` } as CSSProperties}>
    <header><span className="t">{name}</span><button aria-label={`Lock ${name}`} aria-pressed={lock} onClick={() => { if (lock) { set(null); engine.live(t.id, name) } setLock(!lock) }}><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.400"><path d="M5 11h14v10H5z" /><path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" /></svg></button></header>
    <div ref={box} className="spot" aria-label={`${name} field`} onPointerDown={down}><span className="v">{x}</span><span className="h">{y}</span>{spot && <em style={{ left: `${spot[0] * 100}%`, top: `${spot[1] * 100}%` }} />}</div></div>
}
function Rates({ t }: { t: Track }) {
  const [on, set] = useState<number | null>(null), [stopped, setStopped] = useState(false)
  const go = (i: number | null) => { set(i); engine.live(t.id, 'Repeat', i === null ? undefined : [1, 2, 4, 8][i], 0) }
  const halt = (yes: boolean) => { setStopped(yes); engine.live(t.id, 'Stop', yes ? 1 : undefined, 0) }
  /** Works only while the finger is down. */
  const press = (e: ReactPointer, start: () => void, end: () => void) => { const id = e.pointerId, up = (m: PointerEvent) => { if (m.pointerId !== id) return; end(); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }; start(); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up) }
  useEffect(() => () => { engine.live(t.id, 'Repeat'); engine.live(t.id, 'Stop') }, [t.id])
  return <div className="bx-rates">{['1/4', '1/8', '1/16', '1/32'].map((l, i) => <button key={l} aria-label={`Repeat ${l}`} aria-pressed={on === i} className={on === i ? 'on' : ''}
    onPointerDown={e => press(e, () => go(i), () => go(null))}><span className="t">{l}</span></button>)}
    <button className={stopped ? 'hold on' : 'hold'} aria-label="Stop the loops" aria-pressed={stopped} onPointerDown={e => press(e, () => halt(true), () => halt(false))}><I n="hand" s={26} /></button></div>
}

export function Looper() {
  const t = useTrack('looper'), s = bx.use(s => ({ pop: s.pop, view: s.view, fx: s.fx })), tempo = project.use(p => p.tempo), live = looping.use(), busy = project.use(p => p.transport === 'recording' || p.transport === 'countin')
  const id = t?.id
  useEffect(() => () => { const now = selected(); if (now && looping.get().on.length) { for (const k of looping.get().on) touchNote(now, NOTE + k, 0); looping.set({ track: null, on: [] }) } }, [id])
  if (!t) return null
  const on = live.track === t.id ? live.on : [], bar = 240 / tempo
  // A loop starts when the finger comes down. A click without a finger (detail 0) comes from a screen reader.
  const tap = (k: number, when: number) => {
    const same = on.filter(x => Math.floor(x / 4) === Math.floor(k / 4)), rest = on.filter(x => !same.includes(x))
    for (const x of same) touchNote(t, NOTE + x, 0, when)
    if (!same.includes(k)) touchNote(t, NOTE + k, .8, when)
    looping.set({ track: t.id, on: same.includes(k) ? rest : [...rest, k] })
    if (!same.includes(k) && k % 4 === 3 && k >= 20) setTimeout(() => { if (looping.get().on.includes(k)) { touchNote(t, NOTE + k, 0); looping.set({ on: looping.get().on.filter(x => x !== k) }) } }, bar * 1000) // a one-shot
  }
  return <>
    <Panel><div style={colorVar(t)}>
      <Head t={t} y={96} sub={loopPack(t)} onSub={busy ? undefined : () => bx.set({ view: 'kits', pop: '' })}>
        <svg className={on.length ? 'bx-ring spin' : 'bx-ring'} style={{ animationDuration: `${bar * 4}s` }} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d={ring(4, .16)} /><path className="red" d={`M12 3A9 9 0 0 1 21 12`} pathLength="1" strokeDasharray=".84 1" /></svg>
      </Head>
      {s.fx === 'pads' ? <div className="bx-loops">{ROWS.flatMap(([l, c], r) => [0, 1, 2, 3].map(k => { const n = r * 4 + k, lit = on.includes(n), once = n === 23
        return <button key={n} className={lit ? 'bx-loop lit' : 'bx-loop'} style={{ '--c': `var(${c})`, '--len': `${bar * 4}s` } as CSSProperties} aria-label={`${l} ${k + 1}`} aria-pressed={lit} onPointerDown={e => { if (!e.button) tap(n, e.timeStamp) }} onClick={e => { if (!e.detail) tap(n, e.timeStamp) }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.600" aria-hidden>{once ? <path d="M7 12h10" strokeLinecap="round" /> : lit ? <><circle cx="12" cy="12" r="9" opacity=".35" /><circle className="turn" cx="12" cy="12" r="9" pathLength="1" strokeDasharray="1 1" transform="rotate(-90 12 12)" /></> : <path d={ring(16, .32)} />}</svg><span className="t">{l}</span></button> }))}</div>
        : <><div className="bx-fields"><XY t={t} name="Filter" color="--track-2" x="Cutoff" y="Resonance" /><XY t={t} name="Gater" color="--track-3" x="Depth" y="Rate" /></div><Rates t={t} /></>}
    </div></Panel>
    {s.pop === 'dialog' && <PackDialog pack={loopPack(t)} />}
    {s.view === 'kits' && <KitPage looper back={() => bx.set({ view: '' })} pick={pack => { setData(t.id, { pack }); bx.set({ view: '', pop: 'dialog' }) }} />}
  </>
}
/** "+" then Looper: first the packs, then the track. */
export const NewLooper = ({ close }: { close: () => void }) => <KitPage looper back={close} pick={pack => { newLooper(pack); bx.reset({ pop: 'dialog' }) }} />
