// Retune: the notes of a voice as blocks on lanes of one semitone. A drag moves one block up or down, the slice button cuts a block at the playhead.
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { drag, muteClick } from '../../feel'
import { say } from '../../device'
import { engine } from '../../engine'
import type { SlotProps } from '../../routes'
import { Icon, Menu } from '../../ui'
import { barSeconds, clock, editRegion, editRegions, gesture, project, ui, useClock, type Region } from '../../store'
import { Waveform, colorVar, timeline, usePps, useSong, useWindow } from '../../screens/Timeline'
import { TrackIcon } from '../../screens/Mixer'
import { Pages } from '../../screens/Takes'
import { Full } from './parts'
import { current } from './state'
import { own } from '../../lang'

type Cut = [from: number, to: number, semis: number]
const MOST = 12, LANE = 45, LEAST = .06
const speedOf = (r: Region) => r.speed ?? 1
/** The part of the sound file (s) that a region uses, and a place in it as song seconds. */
const range = (r: Region): [number, number] => { const a = r.offset ?? 0; return [a, a + r.dur * speedOf(r)] }
const inSong = (r: Region, x: number) => { const [a, b] = range(r); return r.start + (r.reversed ? b - x : x - a) / speedOf(r) }
const inFile = (r: Region, t: number) => { const [a, b] = range(r); return r.reversed ? b - (t - r.start) * speedOf(r) : a + (t - r.start) * speedOf(r) }

/** A new block starts with each new note. A long rest ends the block in its middle. */
function borders(r: Region, notes: [number, number, number, number][]): number[] {
  const own = notes.filter(n => n[0] + n[1] > r.start + .02 && n[0] < r.start + r.dur - .02).sort((x, y) => x[0] - y[0]), out: number[] = []
  own.forEach((n, i) => { const b = own[i - 1]; if (b) out.push(inFile(r, n[0] - (b[0] + b[1]) > .3 ? (n[0] + b[0] + b[1]) / 2 : n[0])) })
  return out.sort((x, y) => x - y)
}
/** Blocks without holes from one end of the region to the other: the saved moves, and between them the notes that were found. */
export function blocks(r: Region, found: number[]): Cut[] {
  const [a, b] = range(r), was = (r.tunes ?? []).filter(t => t[1] > a && t[0] < b), free = (x: number) => !was.some(t => t[0] - LEAST < x && t[1] + LEAST > x)
  const all = [a, ...was.flatMap(t => [t[0], t[1]]), ...found.filter(free), b].filter(x => x >= a && x <= b).sort((x, y) => x - y), some = all.filter((x, i) => i === 0 || x - all[i - 1] > .002)
  return some.slice(1).map((x, i) => [some[i], x, was.find(t => t[0] < (some[i] + x) / 2 && t[1] > (some[i] + x) / 2)?.[2] ?? 0])
}
const text = (s: number) => `${s > 0 ? '+' : ''}${s.toFixed(2)}st`

function Ruler({ px }: { px: number }) {
  const p = project.use(s => ({ tempo: s.tempo, beats: s.beats, note: s.note, cycle: s.cycle, cycleFrom: s.cycleFrom, cycleTo: s.cycleTo })), ref = useRef<HTMLDivElement>(null), [a, b] = useWindow(px)
  useSong(ref, px, true)
  const bar = barSeconds(p) * px, step = Math.max(1, 2 ** Math.ceil(Math.log2(36 / bar))), first = Math.max(0, Math.floor(a / bar))
  return <div className="rt-ruler" {...timeline}><div ref={ref} className="song">
    <button className={p.cycle ? 'band on' : 'band'} aria-label="Cycle" aria-pressed={p.cycle} style={{ left: p.cycleFrom * bar, width: (p.cycleTo - p.cycleFrom) * bar }} onClick={() => project.set({ cycle: !p.cycle })} />
    {Array.from({ length: Math.ceil((b - a) / bar) + 1 }, (_, n) => first + n).filter(n => n % step === 0).map(n => <small key={n} style={{ left: n * bar + 3 }}>{n + 1}</small>)}
  </div></div>
}

export function Retune({ close }: SlotProps) {
  const id = current()?.id, t = project.use(p => p.tracks.find(t => t.id === id)), px = usePps(), snap = project.use(p => p.snap)
  const [found, setFound] = useState<Record<string, number[]> | null>(null), [sel, setSel] = useState<{ r: string; i: number } | null>(null), [held, setHeld] = useState<{ r: string; i: number; semis: number } | null>(null), [menu, setMenu] = useState(false)
  const song = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), regions = t?.regions.filter(r => r.clip) ?? []
  useSong(song, px)
  useEffect(() => { list.current!.scrollTop = (MOST - 7) * LANE; if (!t || !regions.length) return setFound({}); let live = true; engine.notes(t.id).then(n => { if (live) setFound(Object.fromEntries(regions.map(r => [r.id, borders(r, n)]))) }, e => { if (live) { setFound({}); ui.set({ toast: say(e) }) } }); return () => { live = false } }, [])
  // Solo is only for this page.
  useEffect(() => () => { const was = soloed; soloed = null; if (was) setSolo(was, false) }, [])
  const cuts = useMemo(() => new Map(found ? regions.map(r => [r.id, blocks(r, found[r.id] ?? [])]) : []), [t, found])
  const here = useClock(s => { const r = regions.find(r => s > r.start && s < r.start + r.dur), l = r && cuts.get(r.id); if (!r || !l) return ''; const x = inFile(r, s), i = l.findIndex(c => c[0] < x - LEAST && c[1] > x + LEAST); return i < 0 ? '' : `${r.id} ${i}` })
  if (!t) return null
  const save = (r: Region, next: Cut[]) => editRegion(r.id, { tunes: next })
  const pull = (e: PointerEvent, r: Region, i: number) => {
    const was = cuts.get(r.id)!, from = was[i][2]; let now = from
    drag(e, { axis: 'y', slop: 4, start: () => { gesture.start(); setSel({ r: r.id, i }) }, move: (_, dy) => { now = Math.round(Math.max(-MOST, Math.min(MOST, from - dy / LANE)) * 100) / 100; setHeld({ r: r.id, i, semis: now }) },
      end: () => { if (now !== from) save(r, was.map((c, k) => k === i ? [c[0], c[1], now] : c)); gesture.end(); setHeld(null); muteClick() } })
  }
  const slice = () => { const [rid, n] = here.split(' '), r = regions.find(r => r.id === rid), l = r && cuts.get(r.id); if (!r || !l) return; const i = +n, x = inFile(r, clock.get()), [a, b, s] = l[i]; save(r, [...l.slice(0, i), [a, x, s], [x, b, s], ...l.slice(i + 1)]); setSel(null) }
  const moved = regions.some(r => r.tunes?.length)
  return <Full back={close} bar><div className="rt" style={colorVar(t)}>
    <header><span className="ic"><TrackIcon t={{ kind: t.kind, frozen: false }} /></span><b>Retune</b><em>{own(t.name)}</em>
      <button aria-label="View More" style={{ right: 97 }} disabled={!moved} onClick={() => setMenu(true)}><span style={{ display: 'flex', transform: 'rotate(90deg)' }}><Icon name="dots" size={24} /></span></button>
      <button aria-label="Snap to Grid" aria-pressed={snap} style={{ right: 50 }} onClick={() => { project.set({ snap: !snap }); ui.set({ toast: `Snap to Grid is ${snap ? 'Off' : 'On'}` }) }}><span style={{ display: 'flex', position: 'relative' }}><Icon name="magnet" size={22} />{!snap && <i className="slash" />}</span></button>
      <button aria-label="Close" style={{ right: 3 }} onClick={close}><Icon name="close" size={24} /></button></header>
    <Ruler px={px} />
    <div ref={list} className="rt-list" {...timeline} onClick={() => setSel(null)}><div className="all" style={{ height: (2 * MOST + 1) * LANE }}>
      <div ref={song} className="song">
        {regions.map(r => <div key={r.id} className="rt-region" style={{ left: r.start * px, width: r.dur * px }}><span className="wave"><Waveform r={r} px={px} /></span>
          {cuts.get(r.id)?.map(([a, b, was], i) => {
            const on = sel?.r === r.id && sel.i === i, semis = held?.r === r.id && held.i === i ? held.semis : was, x = [inSong(r, a), inSong(r, b)].sort((p, q) => p - q)
            return <button key={i} className={on ? 'cut on' : 'cut'} aria-label={`Segment ${i + 1}, ${text(semis)}`} aria-pressed={on} style={{ left: (x[0] - r.start) * px, width: Math.max(4, (x[1] - x[0]) * px), top: (MOST - semis) * LANE }} onPointerDown={e => pull(e, r, i)} onClick={e => { e.stopPropagation(); setSel(on ? null : { r: r.id, i }) }}>{on && <span className="tip">{text(semis)}</span>}</button>
          })}</div>)}
      </div>
      <div className="rt-lanes">{Array.from({ length: 2 * MOST + 1 }, (_, i) => MOST - i).map(n => <span key={n}>{n ? `${n > 0 ? '+' : '−'}${Math.abs(n)}` : ''}</span>)}</div>
    </div></div>
    {!found && <i className="vx-spin rt-wait" />}
    <div className="playhead" style={{ top: 68, bottom: 0 }} />
    <button className="rt-slice" aria-label="Slice" disabled={!here || !!held} onClick={slice}><Icon name="split" size={26} /></button>
    {menu && <Menu left={window.innerWidth - 220} top={46} onClose={() => setMenu(false)} items={[{ label: 'Reset Edits', run: () => { editRegions(regions.map(r => r.id), { tunes: undefined }); setSel(null) } }]} />}
  </div></Full>
}

/** The track that sounds alone while Retune is open. */
let soloed: string | null = null
const setSolo = (id: string, on: boolean) => project.set({ tracks: project.get().tracks.map(t => t.id === id ? { ...t, solo: on } : t) })
/** Takes the place of the mixer button in the transport. */
export function SoloButton() {
  const t = project.use(p => { const t = current(); return p.tracks.find(x => x.id === t?.id) })
  return <button style={{ left: 4 }} aria-label="Solo" aria-pressed={!!t?.solo} onClick={() => { if (!t) return; soloed = t.solo ? null : t.id; setSolo(t.id, !t.solo) }}><span className={t?.solo ? 'circle on' : 'circle lit'}><Icon name="speaker" size={24} stroke={1.8} /></span></button>
}
const PAGES = [
  ['Introducing Retune', 'Correct your voice and audio recordings by hand. Choose a part of the sound and move its pitch up or down until the take is right.', 'See How It Works'],
  ['How it works', 'Open the editor and drag a segment up or down. Small moves correct a note, big moves change the melody.', 'Next'],
  ['Make your own segments', 'The app finds the start and the end of each segment. Use the slice tool to cut your own.', 'Next'],
  ['Hear the change', 'Use Solo to hear only this track. Undo takes back one step, Reset Edits takes back all of them.', 'Got It'],
]
const shape = (x: number, w: number, y: number, h: number) => { let d = ''; for (let i = 0; i <= w; i += 3) { const a = h / 2 * (.2 + .8 * Math.abs(Math.sin((x + i) * .09) * Math.cos((x + i) * .031))); d += `M${x + i} ${y - a}V${y + a}` } return d }
/** Our own drawings: a voice with its segments. */
function Drawing({ page }: { page: number }) {
  const color = ['var(--track-2)', 'var(--track-7)', 'var(--pink)', 'var(--track-4)'][page], rows: [number, number, number][][] = [[[40, 52, 34], [96, 66, 0], [166, 22, -26], [190, 62, -34], [256, 34, 0]], [[40, 66, 0], [110, 78, -14], [192, 32, 0], [228, 62, 0]], [[40, 26, 0], [70, 118, 0], [192, 30, 0], [226, 28, 0], [258, 32, 0]], [[40, 60, 12], [104, 40, -10], [148, 80, 0], [232, 58, -22]]]
  return <svg width="330" height="230" viewBox="0 0 330 230" fill="none" aria-hidden>
    <path d={shape(40, 250, 120, 130)} stroke={color} strokeOpacity=".4" strokeWidth="2.200" />
    {rows[page].map(([x, w, dy], i) => <rect key={i} x={x} y={98 + dy} width={w} height="44" rx="6" fill={color} opacity={page === 1 && i !== 1 ? .55 : .8} />)}
    {page === 0 && <><text x="66" y="158" textAnchor="middle" fill="#fff" fontSize="14">−4.2st</text><text x="221" y="91" textAnchor="middle" fill="#fff" fontSize="14">+6.0st</text><circle cx="262" cy="34" r="20" fill={color} /><g transform="translate(250 22)" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0Z M5.5 11a6.5 6.5 0 0 0 13 0 M12 17.500V21" /></g></>}
    {page === 1 && <><rect x="116" y="30" width="66" height="34" rx="6" fill="#fff" /><path d="M143 63l6 7 6-7Z" fill="#fff" /><text x="149" y="52" textAnchor="middle" fill="#000" fontSize="14">+3.0st</text><path d="M141 100l8-8 8 8" stroke="#fff" strokeWidth="2.500" strokeLinecap="round" strokeLinejoin="round" /><circle cx="149" cy="116" r="11" fill="#fff" opacity=".9" /></>}
    {page === 2 && <><path d="M68 34V204" stroke="#fff" strokeWidth="2" /><circle cx="68" cy="34" r="5" fill="#fff" /><circle cx="68" cy="204" r="5" fill="#fff" /><circle cx="252" cy="190" r="30" fill="var(--surface-3)" /><g transform="translate(236 174) scale(1.35)" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v18 M3 7h5v10H3 M21 7h-5v10h5" /></g></>}
    {page === 3 && <><circle cx="70" cy="194" r="24" fill="#fff" /><g transform="translate(58 182)" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9h4l5-4v14l-5-4H3Z M16 8v8 M20 6v12" /></g></>}
  </svg>
}
export const RetuneHelp = ({ close }: SlotProps) => <Pages pages={PAGES} top={265} pill draw={page => <Drawing page={page} />} close={close} />
