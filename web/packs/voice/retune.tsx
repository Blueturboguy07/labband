// Retune: the notes of a voice as blocks on lanes of one semitone, each block where it was sung. A drag moves one block up or down, the slice button cuts a block at the playhead.
// The chosen note has a bar: hear it alone, put it on the key, take it back, and move it by semitones or cents.
// Many notes are chosen as in the Studio: a hold adds a block or takes it away, a hold on an empty place and a drag open a box. They move together, and To Key puts each one on its own nearest note.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { drag, haptic, hold, letGo, muteClick } from '../../feel'
import { say } from '../../device'
import { stage } from '../../engine'
import type { SlotProps } from '../../routes'
import { Icon, Menu, Repeat, Solid } from '../../ui'
import { FROZEN, barSeconds, clock, editRegion, editRegions, editTrack, gesture, play, project, seek, stop, ui, useClock, type Region, type Track } from '../../store'
import { noteName } from '../beats/song'
import { Waveform, colorVar, rest, timeline, usePps, useSong, useWindow } from '../../screens/Timeline'
import { boxing, pull as pullBox } from '../../screens/Box'
import { TrackIcon } from '../../screens/Mixer'
import { Pages } from '../../screens/Takes'
import { Full } from './parts'
import { current } from './state'
import { LEAST, MOST, hearKey, inFile, inKey, inSong, keyOf, known, moveBy, notesOf, onKey, part, pitchOf, toNote, together, withCuts, withMoves, type Cut, type Key, type Known } from './sung'
import { own } from '../../lang'

const LANE = 32, SIDE = 34
type Block = { r: Region; c: Cut; pitch: number | null }
const nameOf = (r: Region, c: Cut) => `${r.id} ${c[0]}`, NONE: ReadonlySet<string> = new Set()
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

/** Plays only one block, with the tuning and the effects of its track. */
let alone: (() => void) | null = null
function hearOnly(t: Track, r: Region, [from, to]: Cut, tell: (on: boolean) => void) {
  const [a, b] = [inSong(r, from), inSong(r, to)].sort((x, y) => x - y), p = project.get(), was = clock.get(), late = (r.shift ?? 0) / 1000
  stage({ ...p, metronome: false, cycle: false, tracks: p.tracks.map(x => x.id === t.id ? { ...x, muted: false, solo: true, regions: [part(r, a - r.start, b - r.start)] } : { ...x, solo: false, regions: [] }) })
  seek(a + late)
  play()
  if (project.get().transport !== 'playing') return stage(null)
  const off = [clock.on(s => { if (s >= b + late + .05) alone?.() }), project.on(() => { if (project.get().transport !== 'playing') alone?.() })]
  alone = () => { alone = null; off.forEach(f => f()); stop(); stage(null); seek(was); tell(false) }
  tell(true)
}

/** What a person can do with the chosen notes. Many of them have no name and no Play Note, and a number only when they all have the same one. */
function NoteBar({ many, pitch, moves, move, alone, hear, tune, reset, word }: { many: number; pitch: number | null; moves: number[]; /** A step from the newest place: the button repeats while a finger holds it. */ move: (by: number) => void; alone: boolean; hear: () => void; /** Puts them on the key. null = they are there. */ tune: (() => void) | null; reset: () => void; word: string }) {
  const semis = moves[0], same = moves.every(s => s === semis), now = pitch === null ? null : pitch + semis, whole = Math.trunc(semis), least = Math.min(...moves), most = Math.max(...moves), sign = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`
  const step = (name: string, value: number, by: number, less: string, more: string) => <div className="rt-step"><Repeat aria-label={less} disabled={least <= -MOST} run={() => move(-by)}><Icon name="minus" size={20} /></Repeat><span>{same && <b>{sign(value)}</b>}<small>{name}</small></span><Repeat aria-label={more} disabled={most >= MOST} run={() => move(by)}><Icon name="plus" size={20} /></Repeat></div>
  return <div className={many > 1 ? 'rt-note many' : 'rt-note'} onClick={e => e.stopPropagation()}>
    <div className="first">{many < 2 && <button className="ear" aria-label={alone ? 'Stop' : 'Play Note'} onClick={hear}><Solid name={alone ? 'pause' : 'play'} size={22} /></button>}
    <span className="name">{many > 1 ? <b>{`${many} notes`}</b> : now === null ? <small>No clear note</small> : <><b>{noteName(Math.round(now))}</b><small>{`${sign(Math.round((now - Math.round(now)) * 100))} ct`}</small></>}</span>
    <button className="chip" disabled={!tune} onClick={() => tune?.()}><span className="t">{word}</span></button>
    <button className="chip" disabled={moves.every(s => !s)} onClick={reset}><span className="t">Reset</span></button></div>
    {step('Semitones', whole, 1, 'Semitone Down', 'Semitone Up')}
    {step('Cents', Math.round((semis - whole) * 100), .01, 'Cent Down', 'Cent Up')}
  </div>
}

export function Retune({ close }: SlotProps) {
  const id = current()?.id, t = project.use(p => p.tracks.find(t => t.id === id)), px = usePps(), snap = project.use(p => p.snap), songKey = project.use(p => p.key)
  const [found, setFound] = useState<Map<string, Known> | null>(null), [guess, setGuess] = useState<Key | null>(null), [sel, setSel] = useState<ReadonlySet<string> | 'all'>(NONE), [held, setHeld] = useState<{ at: string; by: number } | null>(null), [menu, setMenu] = useState<{ left: number; top: number } | null>(null), [solo, setSoloed] = useState(false)
  const song = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), square = useRef<HTMLElement>(null), regions = t?.regions.filter(r => r.clip) ?? [], [left, right] = useWindow(px)
  useSong(song, px)
  const key = t ? keyOf(t, songKey) ?? guess : null
  useEffect(() => {
    if (!t || !regions.length) return setFound(new Map())
    let live = true
    // The page opens at a sound, not at an empty place.
    const at = clock.get(), under = (r: Region) => at >= r.start && at < r.start + r.dur, chosen = regions.find(r => r.id === project.get().selectedRegion), near = chosen ?? regions.find(under) ?? [...regions].sort((x, y) => Math.abs(x.start - at) - Math.abs(y.start - at))[0]
    if (project.get().transport === 'stopped' && !under(near)) seek(near.start)
    notesOf(t.id, regions, clock.get(), (found, first) => { setFound(found); if (first && !keyOf(t, project.get().key)) hearKey(t.id, regions).then(k => { if (live) setGuess(k) }) }, () => live).catch(e => { if (live) { setFound(f => f ?? new Map()); ui.set({ toast: say(e) }) } })
    return () => { live = false }
  }, [])
  // Solo is only for this page.
  useEffect(() => () => { alone?.(); const was = soloed; soloed = null; if (was) setSolo(was, false) }, [])
  const cuts = useMemo(() => new Map<string, Block[]>(found ? regions.map(r => { const k = found.get(r.id); return [r.id, k ? known(r, k).map(c => ({ r, c, pitch: pitchOf(r, c, k.notes) })) : []] }) : []), [t, found]), all = [...cuts.values()].flat()
  // The lanes reach an octave over the highest and under the lowest note.
  const sung = all.flatMap(x => x.pitch ?? []), sorted = [...sung].sort((x, y) => x - y), mid = sorted[sorted.length >> 1] ?? 60, top = Math.ceil(sorted.at(-1) ?? mid) + MOST, low = Math.floor(sorted[0] ?? mid) - MOST, yOf = (m: number) => (top - m) * LANE
  const here = useClock(s => { const r = regions.find(r => s > r.start && s < r.start + r.dur), l = r && cuts.get(r.id); if (!r || !l) return ''; const x = inFile(r, s), one = l.find(({ c }) => c[0] < x - LEAST && c[1] > x + LEAST); return one ? nameOf(r, one.c) : '' })
  // Breath and noise are no notes: only a tap or a hold chooses them. All = also the notes that the core finds later.
  const isOn = ({ r, c, pitch }: Block) => sel === 'all' ? pitch !== null : sel.has(nameOf(r, c)), on = all.filter(isOn), one = on.length === 1 ? on[0] : null, semisOf = (b: Block) => moveBy(b.c[2], held && isOn(b) ? held.by : 0), place = one ? yOf((one.pitch ?? mid) + semisOf(one)) : null
  // At the start: the notes near the playhead stand in the middle. More notes can bring more lanes at the top.
  const lanes = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!found) return
    const box = list.current!
    if (lanes.current === null) { const s = clock.get(), all = regions.flatMap(r => (cuts.get(r.id) ?? []).flatMap(({ c, pitch }) => pitch === null ? [] : [{ m: pitch + c[2], far: Math.abs((inSong(r, c[0]) + inSong(r, c[1])) / 2 - s) }])).sort((x, y) => x.far - y.far); box.scrollTop = yOf(all[0]?.m ?? mid) - box.clientHeight / 2 + LANE / 2 }
    else box.scrollTop += (top - lanes.current) * LANE
    lanes.current = top
  }, [found, top])
  // The chosen note and its label stay over the bar.
  // While a box is open, the list does not scroll with the finger.
  useEffect(() => { const node = list.current!, stop = (e: TouchEvent) => { if (boxing()) e.preventDefault() }; node.addEventListener('touchmove', stop, { passive: false }); return () => node.removeEventListener('touchmove', stop) }, [])
  useLayoutEffect(() => { const box = list.current; if (!box || place === null || held) return; if (place - 48 < box.scrollTop) box.scrollTop = place - 48; else if (place + LANE + 8 > box.scrollTop + box.clientHeight) box.scrollTop = place + LANE + 8 - box.clientHeight }, [place, !!held])
  if (!t) return null
  const save = (r: Region, next: Cut[]) => { alone?.(); editRegion(r.id, { tunes: next }) }
  /** Moves these blocks in one step. `to` gets the newest move: a button that repeats is quicker than the page. */
  const put = (blocks: Block[], to: (semis: number, b: Block) => number) => {
    const now = project.get().tracks.find(x => x.id === t.id)?.regions ?? [], next = new Map(now.map(r => { const own = new Map(blocks.filter(b => b.r.id === r.id).map(b => [b.c, b])); return [r, own.size ? withMoves(r, [...own.keys()], (s, c) => to(s, own.get(c)!)) : null] }))
    if ([...next.values()].some(Boolean)) { alone?.(); editTrack(t.id, { regions: now.map(r => { const tunes = next.get(r); return tunes ? { ...r, tunes } : r }) }) }
  }
  /** All of them go the same way, from their newest places: first a look at these, then one step. */
  const shift = (blocks: Block[], by: number) => { const was: number[] = []; put(blocks, s => { was.push(s); return s }); const way = together(was, by); put(blocks, s => moveBy(s, way)) }
  const pull = (e: PointerEvent, b: Block) => {
    const at = nameOf(b.r, b.c), group = isOn(b) ? on : [b], was = group.map(b => b.c[2]); let live = false, by = 0
    hold(e, () => {
      // While the song stands, two fingers zoom.
      if (live || !rest() && project.get().transport === 'stopped') return
      haptic('hold'); letGo(e.pointerId); alone?.()
      const next = new Set(on.map(b => nameOf(b.r, b.c))); if (!next.delete(at)) next.add(at); setSel(next)
    }, true)
    drag(e, { axis: 'y', slop: 4, start: () => { live = true; alone?.(); gesture.start(); if (!isOn(b)) setSel(new Set([at])) }, move: (_, dy) => { by = together(was, -dy / LANE); setHeld({ at, by }) },
      end: () => { shift(group, by); gesture.end(); setHeld(null); muteClick() } })
  }
  /** A hold on an empty place: a drag opens the box, a finger that stays opens the menu. */
  const touch = (e: PointerEvent) => {
    if (boxing()) return
    timeline.onPointerDown(e)
    const { clientX: x, clientY: y, pointerId } = e
    if (e.button || !e.isPrimary || !all.length || (e.target as Element).closest(':is(button, .rt-lanes)')) return
    hold({ clientX: x, clientY: y, pointerId }, () => pullBox(x, y, pointerId, {
      list: list.current, node: square.current, side: SIDE, still: () => setMenu({ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - 160) }),
      done: (s, y) => { const [[s0, s1], [y0, y1]] = [s, y].map(l => [...l].sort((a, b) => a - b)); setSel(new Set(all.filter(b => { const [from, to] = [inSong(b.r, b.c[0]), inSong(b.r, b.c[1])].sort((p, q) => p - q), top = yOf((b.pitch ?? mid) + b.c[2]); return b.pitch !== null && from < s1 && to > s0 && top < y1 && top + LANE > y0 }).map(b => nameOf(b.r, b.c)))) },
    }), true)
  }
  const slice = () => { const l = all.find(b => nameOf(b.r, b.c) === here); if (!l) return; const x = inFile(l.r, clock.get()); save(l.r, withCuts(l.r, l.c, ([a, b, s]) => [[a, x, s], [x, b, s]])); setSel(NONE) }
  const hear = () => { if (alone) return alone(); if (!one) return; if (t.frozen) return ui.set({ toast: FROZEN }); stop(); hearOnly(t, one.r, one.c, setSoloed) }
  // One note goes to the key that LabBand hears when the song has none. For many, a key that nobody chose is only a guess: they go to the nearest semitone.
  const sure = keyOf(t, songKey), goal = ({ pitch }: Block, s: number) => pitch === null ? s : one ? onKey(pitch, s, key) : toNote(pitch, s, sure)
  const moved = regions.some(r => r.tunes?.length)
  return <Full back={close} bar><div className={on.length ? 'rt bared' : 'rt'} style={colorVar(t)}>
    <header><span className="ic"><TrackIcon t={{ kind: t.kind, frozen: false }} /></span><b>Retune</b><em><span>{own(t.name)}</span>{key && <><i>·</i><span className="key">{key.name}</span></>}</em>
      <button aria-label="View More" style={{ right: 97 }} disabled={!moved && !sung.length} onClick={() => setMenu({ left: window.innerWidth - 220, top: 46 })}><span style={{ display: 'flex', transform: 'rotate(90deg)' }}><Icon name="dots" size={24} /></span></button>
      <button aria-label="Snap to Grid" aria-pressed={snap} style={{ right: 50 }} onClick={() => { project.set({ snap: !snap }); ui.set({ toast: `Snap to Grid is ${snap ? 'Off' : 'On'}` }) }}><span style={{ display: 'flex', position: 'relative' }}><Icon name="magnet" size={22} />{!snap && <i className="slash" />}</span></button>
      <button aria-label="Close" style={{ right: 3 }} onClick={close}><Icon name="close" size={24} /></button></header>
    <Ruler px={px} />
    <div ref={list} className="rt-list" {...timeline} onPointerDown={touch} onClick={() => setSel(NONE)}><div className="all" style={{ height: (top - low + 1) * LANE }}>
      <div className="rt-rows">{Array.from({ length: top - low + 1 }, (_, i) => top - i).map(n => <i key={n} className={inKey(n, key) ? 'in' : ''} />)}</div>
      <div ref={song} className="song">
        {regions.map(r => <div key={r.id} className="rt-region" style={{ left: r.start * px, width: r.dur * px }}><span className="wave"><Waveform r={r} px={px} /></span>
          {cuts.get(r.id)?.map((block, i) => {
            const { c: [a, b], pitch } = block, x = [inSong(r, a), inSong(r, b)].sort((p, q) => p - q), on = isOn(block), at = nameOf(r, block.c), tip = block === one || held?.at === at
            if (!tip && (x[1] * px < left || x[0] * px > right)) return null
            const semis = semisOf(block), m = (pitch ?? mid) + semis
            return <button key={a} className={`cut${on ? ' on' : ''}${pitch === null ? ' dim' : ''}`} aria-label={pitch === null ? `Segment ${i + 1}, ${text(semis)}` : `Segment ${i + 1}, ${noteName(Math.round(m))}, ${text(semis)}`} aria-pressed={on} style={{ left: (x[0] - r.start) * px, width: Math.max(4, (x[1] - x[0]) * px), top: yOf(m), zIndex: tip ? 4 : undefined }} onPointerDown={e => pull(e, block)} onClick={e => { e.stopPropagation(); alone?.(); setSel(block === one ? NONE : new Set([at])) }}>{tip && <span className="tip">{text(semis)}</span>}</button>
          })}</div>)}
      </div>
      <div className="rt-lanes">{Array.from({ length: top - low + 1 }, (_, i) => top - i).map(n => <span key={n} className={inKey(n, key) ? 'in' : ''}>{noteName(n)}</span>)}</div>
    </div></div>
    {!found && <i className="vx-spin rt-wait" />}
    <div className="playhead" style={{ top: 68, bottom: 0 }} />
    <button className="rt-slice" aria-label="Slice" disabled={!here || !!held} onClick={slice}><Icon name="split" size={26} /></button>
    <div className="pullbox" aria-hidden="true"><i ref={square} /></div>
    {on.length > 0 && <NoteBar many={on.length} pitch={one?.pitch ?? null} moves={on.map(semisOf)} move={by => shift(on, by)} alone={solo} hear={hear} reset={() => put(on, () => 0)} tune={on.some(b => goal(b, semisOf(b)) !== semisOf(b)) ? () => put(on, (s, b) => goal(b, s)) : null} word={one || sure ? 'To Key' : 'To Semitone'} />}
    {menu && <Menu {...menu} onClose={() => setMenu(null)} items={[...sung.length ? [{ label: 'Select All', run: () => { alone?.(); setSel('all') } }] : [], ...moved ? [{ label: 'Reset Edits', run: () => { alone?.(); editRegions(regions.map(r => r.id), { tunes: undefined }); setSel(NONE) } }] : []]} />}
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
  ['How it works', 'Open the editor and drag a segment up or down. Small moves correct a note, big moves change the melody. Hold a segment to choose more than one.', 'Next'],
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
