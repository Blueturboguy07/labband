// Sampler (16 pads, pad editor) and looper (24 loops, live effects).
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer } from 'react'
import { Ask, Dialog, DialogButtons, Field, Icon, Knob, Menu, Sheet } from '../../ui'
import { drag, haptic, hold, muteClick } from '../../feel'
import { edit, gesture, makeStore, project, shelf, stop, ui, type Track } from '../../store'
import { engine } from '../../engine'
import { say } from '../../device'
import { openReport } from '../../report'
import { Panel } from '../../screens/Panel'
import { colorVar, outline, useCurve } from '../../screens/Timeline'
import { selected, useTrack } from '../../screens/tracks'
import { KNOBS, kitPads, loopPack, newPad, newLooper, sampler, setData, setPad, touchNote, type Pad } from './song'
import { Head, I, T, at, bx, pop } from './state'
import { Browser, KitPage } from './browse'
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
const SHAPES = [[1, 1.6], [1, 9], [1, 5], [.9, 6], [.7, .6], [.7, .7], [.7, .9], [.35, 1.6], [.8, 14], [.7, 7], [.7, 2.6], [.7, 5], [.8, 1.2], [.8, 1.2], [.8, 1.2], [.8, 1.2]]
/** Short sounds have few values: the line between them is straight. */
const between = (v: Uint8Array, x: number) => { const p = x * (v.length - 1), i = Math.floor(p), a = v[i] ?? 0; return a + ((v[i + 1] ?? a) - a) * (p - i) }
/** The loudness shape of a pad: from its sound file, or from the fall time of its built-in voice. */
/** `whole`: the editor shows all of the sound. A pad shows only the part that it plays. */
function PadWave({ pad, n = 60, whole }: { pad: Pad; n?: number; whole?: boolean }) {
  const curve = useCurve(pad.clip), [top, fall] = SHAPES[pad.voice ?? 0], [r0, r1] = pad.range ?? [0, 1], [a, b] = whole ? [r0, r1] : [r0 + (r1 - r0) * pad.start, r0 + (r1 - r0) * pad.end]
  const v = Array.from({ length: n }, (_, i) => {
    const x = a + (b - a) * (pad.reversed ? 1 - i / n : i / n)
    if (curve) return Math.max(.01, between(curve.values, x) / 255 * (pad.loud ? 1.3 : 1))
    return Math.max(.01, top * Math.exp(-x * fall) * (.85 + .15 * Math.cos(i * 2.7)))
  })
  return <svg className="bx-pwave" viewBox={`0 -1.05 ${n - 1} 2.1`} preserveAspectRatio="none" aria-hidden><path d={outline(v)} /></svg>
}

/** The pad that records now. With the lock closed it goes on without the finger. */
const taping = makeStore<{ pad: number; from: number; locked: boolean; near: boolean } | { pad: -1 }>({ pad: -1 })
const PULL = 44
let begun: Promise<unknown> = Promise.resolve()
async function tape(t: Track, i: number) {
  if (project.get().transport !== 'stopped') await stop()
  taping.set({ pad: i, from: 0, locked: false, near: false })
  haptic('hold')
  begun = engine.sample(true).then(() => { taping.set({ from: performance.now() }); return true }, e => { taping.set({ pad: -1 }); ui.set({ toast: say(e) }); return false })
}
async function tapeEnd(id: string, i: number) {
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
  return <div className={['bx-pad sel armed', on && 'tape', locked && 'locked'].filter(Boolean).join(' ')}>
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
  } catch { if (!stopped()) ui.set({ toast: { text: 'Unable to import file. Please check that your file is not corrupted.', label: 'Report', run: openReport } }) }
  drop(mine)
}
const FillingPad = ({ i, f }: { i: number; f: Filling }) => <div className="bx-pad sel fill"><b>{i + 1}</b>
  <button aria-label="Cancel" onClick={() => drop(f)}><svg className="arc" width="42" height="42" viewBox="-21 -21 42 42"><circle r="19.2" pathLength="360" /></svg><svg width="12" height="12" viewBox="0 0 12 12"><path d="M1.300 1.300l9.400 9.400M10.700 1.300l-9.400 9.400" /></svg></button></div>
/** The pad that lies on the finger and the pad below it. */
const carry = makeStore<{ from: number; to: number }>({ from: -1, to: -1 })
function PadButton({ t, i, pad, small, sel }: { t: Track; i: number; pad: Pad | null; small?: boolean; sel: boolean }) {
  const ref = useRef<HTMLButtonElement>(null), armed = bx.use(s => !pad && (s.pop === 'add' || s.pop === 'arm') && s.pad === i), taped = taping.use().pad, dim = taped >= 0 && taped !== i, lifted = carry.use(c => c.from === i ? 1 : c.to === i ? 2 : 0), filled = filling.use(f => f.list.find(x => x.track === t.id && x.pad === i))
  /** In the editor: hold a pad, then pull it to another pad. That pad gets a copy. */
  const lift = (e: ReactPointer) => {
    const node = ref.current!, id = e.pointerId, { clientX: x, clientY: y } = e, over = (m: PointerEvent) => { const el = document.elementsFromPoint(m.clientX, m.clientY).find(n => n !== node && n instanceof HTMLElement && n.dataset.pad) as HTMLElement | undefined; return el ? Number(el.dataset.pad) : -1 }
    hold(e, () => {
      muteClick(); touchNote(t, NOTE + i, 0); node.classList.remove('lit'); carry.set({ from: i, to: -1 })
      const move = (m: PointerEvent) => { if (m.pointerId !== id) return; node.style.transform = `translate(${m.clientX - x}px, ${m.clientY - y}px) scale(1.06)`; const to = over(m); if (to !== carry.get().to) { carry.set({ to }); if (to >= 0) haptic('switch') } }
      const up = (m: PointerEvent) => {
        if (m.pointerId !== id) return
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
        const { to } = carry.get(), now = sampler(selected()).pads[i]
        node.style.transform = ''; carry.set({ from: -1, to: -1 })
        if (m.type === 'pointerup' && to >= 0 && now) { setPad(selected(), to, { ...now }); bx.set({ pad: to }) }
      }
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    })
  }
  const down = (e: ReactPointer) => {
    if (e.button || !pad || dim) return
    const id = e.pointerId
    ref.current!.classList.add('lit')
    touchNote(t, NOTE + i, .8, e.timeStamp)
    const up = (m: PointerEvent) => { if (m.pointerId !== id) return; touchNote(t, NOTE + i, 0, m.timeStamp); setTimeout(() => ref.current?.classList.remove('lit'), pad.trig === 'Gate' ? 0 : 350); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    if (small) lift(e)
  }
  if (filled) return <FillingPad i={i} f={filled} />
  if (armed) return <ArmedPad t={t} i={i} />
  return <button ref={ref} data-pad={i} className={['bx-pad', pad && 'full', sel && 'sel', (small && !sel || dim) && !lifted && 'dim', lifted && (lifted === 1 ? 'up' : 'aim')].filter(Boolean).join(' ')} style={pad ? { '--p': `var(${COLORS[pad.color]})` } as CSSProperties : undefined} aria-label={`Pad ${i + 1}${pad ? `, ${pad.name}` : ''}`} aria-pressed={sel}
    onPointerDown={down} onClick={() => { if (!dim) bx.set({ pad: i, pop: pad ? '' : 'arm' }) }}>
    <b>{i + 1}</b>{pad && <PadWave pad={pad} />}</button>
}
/** White bubble at the top edge: pull up to close the lock. */
function Bubble() {
  const s = taping.use()
  if (s.pad < 0 || !('locked' in s) || s.locked) return null
  const col = s.pad % 4, row = 3 - Math.floor(s.pad / 4)
  return <span className={s.near ? 'bx-bubble shut' : 'bx-bubble'} aria-label={s.near ? 'Lock closed' : 'Pull up to lock'} style={{ left: `calc(${(col + .5) * 25}% - 22px)`, top: `calc(${row * 25}% - 26px)` }}>{!s.near && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M12 21V4M5 11l7-7 7 7" /></svg>}<Lock shut={s.near} /></span>
}
const Pads = ({ t, small, style }: { t: Track; small?: boolean; style?: CSSProperties }) => {
  const pads = sampler(t).pads, s = bx.use(s => ({ pad: s.pad, pop: s.pop, editing: s.editing }))
  return <div className={small ? 'bx-pads small' : 'bx-pads'} style={style}>{[3, 2, 1, 0].flatMap(r => [0, 1, 2, 3].map(c => r * 4 + c)).map(i => <PadButton key={i} t={t} i={i} pad={pads[i]} small={small} sel={s.pad === i && (s.editing || s.pop === 'starter')} />)}<Bubble /></div>
}

const Seg = ({ list, value, pick, style }: { list: string[]; value: string; pick: (v: string) => void; style: CSSProperties }) =>
  <div className="bx-seg" style={{ position: 'absolute', left: 16, right: 16, height: 31, ...style }}>{list.map(l => <button key={l} aria-pressed={value === l} className={value === l ? 'on' : ''} onClick={() => pick(l)}>{l}</button>)}</div>

function PadEditor({ t, i, pad }: { t: Track; i: number; pad: Pad }) {
  const [ask, setAsk] = useState<null | 'slice' | number[]>(null)
  const wide = useWide(), tab = bx.use(s => s.edit), box = useRef<HTMLDivElement>(null), set = (p: Partial<Pad>) => setPad(selected(), i, p)
  const pull = (e: ReactPointer, end: 'start' | 'end') => {
    const w = box.current!.clientWidth, from = pad[end]
    drag(e, { axis: 'x', slop: 0, start: gesture.start, move: dx => set({ [end]: end === 'start' ? Math.max(0, Math.min(pad.end - .02, from + dx / w)) : Math.min(1, Math.max(pad.start + .02, from + dx / w)) }), end: gesture.end })
  }
  /** AutoSlice: cuts the part between the markers at its hits. This pad keeps the first slice, the next ones go on the empty pads. */
  const slice = async () => {
    setAsk(null)
    const { start, end } = pad
    let cuts = [0, 1, 2, 3, 4, 5, 6, 7].map(k => start + (end - start) * k / 8)
    if (pad.clip) try {
      const long = await engine.peaks(pad.clip).then(c => c ? c.values.length / c.rate : 0), [a, b] = pad.range ?? [0, 1], at = (x: number) => (a + (b - a) * x) * long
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
    {Array.isArray(ask) && <Ask title="Overwrite Existing Pads?" text="There are more slices than empty pads in the Sampler. Would you like to fill in only empty pads or overwrite?" onClose={() => setAsk(null)} buttons={[['Fill In Pads', () => put(ask, false)], ['Overwrite', () => put(ask, true)]]} />}
    <div key={tab} className="bx-edit">
    {tab === 'wave' && <>
      <Seg list={['Gate', 'One–Shot', 'Loop']} value={pad.trig} pick={v => set({ trig: v as Pad['trig'] })} style={wide ? { top: 0, left: 8, right: 8 } : { top: 161 }} />
      <div ref={box} className="bx-wavebox" style={{ '--p': `var(${COLORS[pad.color]})` } as CSSProperties}><PadWave pad={pad} n={220} whole />
        <u style={{ left: 0, width: `${pad.start * 100}%` }} /><u style={{ right: 0, width: `${(1 - pad.end) * 100}%` }} />
        <i className="a" role="slider" aria-label="Sample start" aria-valuenow={Math.round(pad.start * 100)} style={{ left: `${pad.start * 100}%` }} onPointerDown={e => pull(e, 'start')} />
        <i className="z" role="slider" aria-label="Sample end" aria-valuenow={Math.round(pad.end * 100)} style={{ left: `${pad.end * 100}%` }} onPointerDown={e => pull(e, 'end')} /></div>
      <div className="bx-tools4">{([['norm', 'Normalize', () => set({ loud: true })], ['crop', 'Crop', () => set({ start: 0, end: 1, range: cut(pad) })], ['rev', 'Reverse', () => set({ reversed: !pad.reversed })], ['cut', 'AutoSlice', () => setAsk('slice')]] as const).map(([n, label, run]) => <button key={n} aria-label={label} onClick={run}><I n={n} s={22} /></button>)}</div>
    </>}
    {tab === 'knobs' && ['Volume', 'Pan', 'Pitch', 'Attack', 'Release', 'Tone'].map((l, k) => <div key={l} className="bx-padknob" style={wide ? { left: `${(k % 3 * 2 + 1) / .06}%`, top: k < 3 ? 36 : 128 } : { left: `${(72 + (k % 3) * 129) / 4.02}%`, top: k < 3 ? 227 : 381 }}>
      <Knob label={l} size={58} ticks={11} value={pad.knobs[k]} start={KNOBS[k]} onChange={v => set({ knobs: (sampler(selected()).pads[i]?.knobs ?? KNOBS).map((x, j) => j === k ? v : x) })} />
      <span className="t">{l}</span></div>)}
    {tab === 'color' && <>
      <Seg list={['None', '1', '2', '3', '4']} value={pad.group} pick={group => set({ group })} style={wide ? { top: 12, left: 8, right: 8 } : { top: 173 }} />
      <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, ...(wide ? { bottom: 72 } : { top: 219 }), fontSize: 12 }}>One sample per group can be heard at a time.</p>
      {COLORS.map((c, k) => <button key={c} aria-label={`Color ${k + 1}`} aria-pressed={pad.color === k} className={pad.color === k ? 'bx-dot on' : 'bx-dot'} style={{ position: 'absolute', ...(wide ? sideDot(k, pad.color === k) : { left: `calc(50% - 133px + ${k * 78}px)`, top: 268, width: 32, height: 32 }), background: `var(${c})` }} onClick={() => set({ color: k })} />)}
      <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, top: wide ? 'calc(100% + 4px)' : 318, fontSize: 12 }}>Organize your sampler with colors.</p>
    </>}
    </div>
    <div className="bx-edcol">
    <button style={at(2, 474, 48, 48)} aria-label="Delete" onClick={() => { setPad(t, i, null); bx.set({ editing: false }) }}><Icon name="trash" size={20} /></button>
    {([['wave', 'wave', 'Sample'], ['knobs', 'dials', 'Sound'], ['color', 'roller', 'Group and color']] as const).map(([id, ic, label], k) => <button key={id} className={tab === id ? 'bx-etab on' : 'bx-etab'} style={{ position: 'absolute', left: `calc(50% - 62px + ${k * 44}px)`, top: 480, width: 36, height: 36 }} aria-label={label} aria-pressed={tab === id} onClick={() => bx.set({ edit: id })}><I n={ic} s={20} /></button>)}
    <button style={{ position: 'absolute', right: 2, top: 474, width: 48, height: 48 }} aria-label="Done" onClick={() => bx.set({ editing: false })}><Icon name="check" size={20} /></button>
    </div>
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
  const wide = useWide(), t = useTrack('sampler'), s = bx.use(s => ({ pop: s.pop, view: s.view, pad: s.pad, editing: s.editing, mode: s.mode })), busy = project.use(p => p.transport === 'recording' || p.transport === 'countin')
  if (!t) return null
  const d = sampler(t), none = d.pads.every(p => !p), close = () => bx.set({ pop: '' }), pad = d.pads[s.pad], editing = s.editing && pad && s.mode === 'keys'
  const col = s.pad % 4, row = 3 - Math.floor(s.pad / 4)
  const load = () => { bx.set({ pop: 'arm' }); fill(t.id, s.pad) }
  return <>
    <Panel><div style={colorVar(t)}>
      <Head t={t} sub={`${d.kit ?? 'Browse Sampler Kits'}${d.kit && d.edited ? ' (edited)' : ''}`} accent={!d.kit} onSub={busy ? undefined : () => bx.set({ view: 'kits', pop: '' })}>
        <button style={{ position: 'absolute', right: wide ? 42 : 41, top: 99, width: 48, height: 48, opacity: none ? .3 : 1 }} aria-label="View More" disabled={none} onClick={() => pop('menu')}><Icon name="dots" size={22} /></button>
      </Head>
      {s.mode === 'midi' ? <NoteEditor key={t.id} t={t} low={NOTE} high={NOTE + 15} names={m => String(m - NOTE + 1)} />
        : editing ? <><PadEditor t={t} i={s.pad} pad={pad} /><Pads t={t} small style={wide ? undefined : { top: 530, bottom: 6, gap: 4 }} /></> : <Pads t={t} style={wide ? undefined : { top: 167, bottom: 6, gap: 4 }} />}
      {s.pop === 'menu' && <Menu left={appBox().width - 214} top={143} onClose={close} items={[{ label: 'Save as', run: () => bx.set({ pop: 'save' }) }, { label: 'Clear', danger: true, run: () => { setData(t.id, { kit: null, edited: false, pads: Array(16).fill(null) }); bx.set({ editing: false }) } }]} />}
      {/* On its side the menu stands next to the pad: there is no space over or under it. */}
      {s.pop === 'add' && <Menu left={wide ? 6 + (col < 3 ? (col + 1) * (appBox().width - 7) / 4 : 3 * (appBox().width - 7) / 4 - 166) : Math.min(appBox().width - 168, 6 + col * appBox().width / 4.09)} top={wide ? `calc(100% - ${143 - row * 35}px)` : `min(calc(167px + (100% - 173px) * ${row / 4} + 70px), calc(100% - 77px))`} origin="top left" onClose={close} items={[{ label: 'Import File', run: load }, { label: 'Browse Samples', run: () => bx.set({ view: 'samples' }) }]} />}
    </div></Panel>
    {s.pop === 'starter' && <Sheet top={643} onClose={close}>
      <span className="t bx-title" style={{ top: 14 }}>Sampler Starter</span>
      <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, top: 38 }}>Start with a pre–made kit or create your own.</p>
      {[['Browse Sampler Kits', 'Choose from hundreds of', 'pre–made sampler kits'], ['Build From Scratch', 'Craft your own custom', 'sampler']].map(([title, a, b], i) => <button key={title} className="bx-choice" style={{ position: 'absolute', top: 81, height: 118, ...(i ? { left: 'calc(50% + 4px)', right: 16 } : { left: 16, right: 'calc(50% + 4px)' }) }} onClick={() => bx.set({ pop: '', ...(i ? {} : { view: 'kits' }) })}>
        <span style={{ ...at(12, 13), color: i ? 'var(--muted)' : 'var(--track-4)' }}><I n="wave" /></span><T x={12} y={46} h={20}>{title}</T><T x={12} y={70} h={16} s={12} c="var(--muted)">{a}</T><T x={12} y={86} h={16} s={12} c="var(--muted)">{b}</T></button>)}
    </Sheet>}
    {s.pop === 'dialog' && <PackDialog pack={d.kit ?? ''} />}
    {s.pop === 'save' && <SaveKit t={t} close={close} />}
    {(s.view === 'kits' || s.view === 'mine') && <KitPage back={() => bx.set({ view: '' })} pick={(kit, pads) => { setData(t.id, { kit, edited: false, pads: pads ?? kitPads() }); bx.set({ view: '', pop: pads ? '' : 'dialog', editing: false }) }} />}
    {s.view === 'samples' && <Browser start="Samples" close={() => bx.set({ view: '' })} pick={(name, clip) => { setPad(t, s.pad, newPad(name, { clip })); bx.set({ view: '' }) }} />}
  </>
}

export type MyKit = { name: string; pads: (Pad | null)[] }
function SaveKit({ t, close }: { t: Track; close: () => void }) {
  const [name, set] = useState(sampler(t).kit ?? 'My Kit')
  const save = () => { const n = name.trim(); if (!n) return; const mine = (shelf.get().extra.kits ?? []) as MyKit[]; shelf.set({ extra: { ...shelf.get().extra, kits: [{ name: n, pads: sampler(t).pads }, ...mine.filter(k => k.name !== n)] } }); setData(t.id, { kit: n, edited: false }); close(); ui.set({ toast: 'Kit saved' }) }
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
