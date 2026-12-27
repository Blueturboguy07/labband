// Harmonizer: up to three singers sing the chosen voice higher or lower. The color belongs to the interval, like in the reference.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon, Pop, Sheet } from '../../ui'
import { drag } from '../../feel'
import { say } from '../../device'
import { engine, type Print } from '../../engine'
import type { SlotProps } from '../../routes'
import { dbText, edit, emptyProject, faderDb, freshId, project, track, ui, type Region, type Track } from '../../store'
import { deck, pause, put, toggle } from '../tools/deck'
import { SCALES } from '../beats/song'
import { PlayRound, Shut, Title, useDeck } from './ai'
import { runJob } from './job'
import { copyOf, printed, target, withPrint } from './print'
import { CHOIR, Face } from './singers'
import { useWide } from '../../wide'

/** From the top of the slider to its bottom: name, semitones, steps of the scale, track color. */
const STEPS: [string, number, number, number][] = [['Octave Up', 12, 7, 6], ['Fifth Up', 7, 4, 2], ['Unison', 0, 0, 4], ['Fourth Down', -5, -3, 7], ['Octave Down', -12, -7, 3]]
type Part = { singer: number; step: number; vol: number }
type Slot3 = [Part | null, Part | null, Part | null]
const LOUD = [.593, .525, .5]
const by = (name: string) => CHOIR.findIndex(s => s.name === name)
const PRESETS: [string, Slot3][] = [
  ['Full Choir', [{ singer: by('Glacier Queen'), step: 1, vol: LOUD[0] }, { singer: by('Ruby Voyager'), step: 3, vol: LOUD[1] }, { singer: by('Granite Outlaw'), step: 4, vol: LOUD[2] }]],
  ['Take The 5th', [{ singer: by('Glacier Queen'), step: 1, vol: LOUD[0] }, null, null]],
  ['Up & Down', [{ singer: by('Glacier Queen'), step: 1, vol: LOUD[0] }, { singer: by('Canyon Roamer'), step: 4, vol: LOUD[1] }, null]],
]
const FIRST: Slot3 = [{ singer: by('Canyon Roamer'), step: 1, vol: LOUD[0] }, { singer: by('Glacier Queen'), step: 3, vol: LOUD[1] }, null]

type Notes = [number, number, number, number][]
/** A harmony that stays in the key: where the scale has a smaller or larger step, that note moves by a semitone. */
function inKey(r: Region, notes: Notes, key: { root: number; scale: number[] } | null, step: number): Region['tunes'] {
  const [, semis, steps] = STEPS[step], k = r.speed ?? 1, off = r.offset ?? 0, was = r.tunes ?? []
  if (!key || steps % 7 === 0 || r.reversed) return r.tunes
  const more: [number, number, number][] = []
  for (const [at, len, m] of notes) {
    const i = key.scale.indexOf(((Math.round(m) - key.root) % 12 + 12) % 12)
    if (i < 0 || at + len < r.start || at > r.start + r.dur) continue
    const j = i + steps, move = key.scale[(j % 7 + 7) % 7] + 12 * Math.floor(j / 7) - key.scale[i] - semis
    if (move) more.push([off + (at - r.start) * k, off + (at + len - r.start) * k, move])
  }
  // The moves of Retune stay under it.
  const cuts = [...new Set([...was, ...more].flatMap(t => [t[0], t[1]]))].sort((a, b) => a - b), sum = (l: [number, number, number][], x: number) => l.find(t => t[0] < x && t[1] > x)?.[2] ?? 0
  const out = cuts.slice(1).map((b, i): [number, number, number] => [cuts[i], b, sum(was, (cuts[i] + b) / 2) + sum(more, (cuts[i] + b) / 2)]).filter(t => t[2])
  return out.length ? out : undefined
}

function VoiceMenu({ value, pick, remove, close, right }: { value: number; pick: (k: number) => void; remove: () => void; close: () => void; right: boolean }) {
  return <Pop onClose={close} className="menu ai-singers" origin="center" style={{ ...(right ? { right: 12 } : { left: 12 }), top: 26 }}>
    <button role="menuitem" onClick={() => { close(); remove() }}><Icon name="trash" size={24} /><span className="t">Remove</span></button>
    <button role="menuitem" onClick={() => { close(); pick((value + 1 + Math.floor(Math.random() * (CHOIR.length - 1))) % CHOIR.length) }}><Icon name="dice" size={24} /><span className="t">Random</span></button>
    {CHOIR.map((s, k) => <button key={s.name} role="menuitem" className={k === value ? 'on' : ''} onClick={() => { close(); pick(k) }}><Face s={s} size={24} round={3} /><span className="t">{s.name}</span>{k === value && <Icon name="check" size={18} />}</button>)}
  </Pop>
}

function Column({ part, set, open }: { part: Part | null; set: (p: Part) => void; open: () => void }) {
  const box = useRef<HTMLDivElement>(null), [held, setHeld] = useState(false), color = part ? `var(--track-${STEPS[part.step][3]})` : 'var(--tick)'
  const stepAt = (y: number) => { const b = box.current!.getBoundingClientRect(); return Math.max(0, Math.min(4, Math.floor((y - b.top) / b.height * 5))) }
  const pull = (e: PointerEvent) => { if (!part) return; e.stopPropagation(); let now = part; drag(e, { axis: 'y', slop: 4, move: (_, __, m) => { const step = stepAt(m.clientY); if (step !== now.step) { now = { ...now, step }; set(now) } } }) }
  const turn = (e: PointerEvent) => {
    if (!part) return
    e.stopPropagation()
    const from = part.vol, p = part
    drag(e, { axis: 'y', slop: 2, start: () => setHeld(true), move: (_, dy) => set({ ...p, vol: Math.max(0, Math.min(1, from - dy / 160)) }), end: () => setHeld(false) })
  }
  const angle = ((part?.vol ?? .5) * 270 - 135) * Math.PI / 180
  return <div className={part ? 'ai-col' : 'ai-col off'} style={{ '--i': color } as React.CSSProperties}>
    <button className="who" aria-label={part ? CHOIR[part.singer].name : 'Add a voice'} onClick={open}>{part ? <Face s={CHOIR[part.singer]} size={56} round={4} /> : <i className="none"><Icon name="plus" size={20} /></i>}<span><em>{part ? CHOIR[part.singer].name : 'Voice'}</em><Icon name="chevron" size={12} /></span></button>
    <b>{part ? STEPS[part.step][0] : 'Off'}</b>
    <div ref={box} className="step" role="slider" aria-label="Interval" aria-valuetext={part ? STEPS[part.step][0] : 'Off'} onPointerDown={pull} onClick={e => { if (part) set({ ...part, step: stepAt(e.clientY) }) }}>
      {part && [1, 2, 3, 4].filter(k => k !== part.step && k !== part.step + 1).map(k => <u key={k} style={{ top: `${k * 20}%` }} />)}
      {part && <i style={{ top: `${part.step * 20}%` }} />}
    </div>
    <div className="vol" role="slider" aria-label="Volume" aria-valuetext={part ? dbText(faderDb(part.vol)) : undefined} onPointerDown={turn}>
      {held && part && <span className="tip">{dbText(faderDb(part.vol))}</span>}
      <svg width="58" height="44" viewBox="-29 -22 58 44" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => { const a = (i / 8 * 270 - 135) * Math.PI / 180; return <circle key={i} cx={Math.sin(a) * 25} cy={-Math.cos(a) * 25} r=".9" fill="var(--tick)" /> })}<circle r="18" fill="var(--k)" /><path d={`M${Math.sin(angle) * 3} ${-Math.cos(angle) * 3}L${Math.sin(angle) * 14} ${-Math.cos(angle) * 14}`} stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" /></svg>
      <em>Volume</em>
    </div>
  </div>
}

export function Harmonizer({ close }: SlotProps) {
  const [{ t, own }] = useState(target), [parts, setParts] = useState<Slot3>(FIRST), [menu, setMenu] = useState<number | null>(null), [busy, setBusy] = useState(false)
  const n = parts.filter(Boolean).length, known = useRef<{ notes: Notes; key: { root: number; scale: number[] } | null } | null>(null), wish = useRef(0)
  useDeck()
  const put1 = (i: number, p: Part | null) => setParts(old => old.map((x, k) => k === i ? p : x) as Slot3)
  /** The new tracks of the chosen singers. The core makes each sound only once. */
  const make = async (list: Slot3, tell?: (part: number) => void): Promise<Track[]> => {
    const some = list.filter(p => !!p), out: Track[] = []
    if (!known.current) {
      const p = project.get(), [root, scale] = p.key.split(' '), found = p.key === '-' ? await engine.key(t!.id).catch(() => null) : null
      const at = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'].indexOf(root), key = found ? { root: found.root, scale: SCALES[found.minor ? 'Minor' : 'Major'] } : at >= 0 && SCALES[scale]?.length === 7 ? { root: at, scale: SCALES[scale] } : null
      known.current = { key, notes: key ? await engine.notes(t!.id).catch(() => []) : [] }
    }
    const { key, notes } = known.current
    for (const [i, part] of some.entries()) {
      const [name, semis, , color] = STEPS[part.step], how: Pick<Print, 'voice'> = { voice: { ...CHOIR[part.singer].voice, semis } }, regions: Region[] = []
      for (const [k, r] of own.entries()) {
        const m = await printed(r, how, x => tell?.((i + (k + x) / own.length) / some.length))
        // A second singer is never exactly in time.
        regions.push({ ...copyOf(r), ...withPrint({ ...r, tunes: inKey(r, notes, key, part.step) }, m), id: freshId(), shift: (r.shift ?? 0) + [9, 16, 23][i] })
      }
      out.push(track(freshId(), `${CHOIR[part.singer].name} ${name}`, color, regions, { vol: part.vol }))
    }
    return out
  }
  const first = own.length ? Math.min(...own.map(r => r.start)) : 0
  const load = (more: Track[]) => put({ ...emptyProject, tracks: [{ ...t!, id: 'own', regions: own, muted: false, solo: false }, ...more].map(x => ({ ...x, regions: x.regions.map(r => ({ ...r, start: r.start - first })) })) })
  // The harmonies are made as soon as something changes, so Play starts at once.
  useEffect(() => {
    if (!t || !own.length || !n) return
    const mine = ++wish.current, wait = setTimeout(async () => {
      setBusy(true)
      try { const more = await make(parts); if (mine === wish.current) load(more) } catch (e) { if (mine === wish.current) ui.set({ toast: say(e) }) } finally { if (mine === wish.current) setBusy(false) }
    }, 250)
    return () => clearTimeout(wait)
  }, [parts])
  useEffect(() => () => { wish.current = -1 }, [])
  const create = () => {
    close()
    if (!t || !own.length) return ui.set({ toast: 'Record or import a voice first' })
    void runJob('Harmonizer', tell => make(parts, tell), more => {
      const p = project.get(), at = p.tracks.findIndex(x => x.id === t.id) + 1
      edit({ tracks: [...p.tracks.slice(0, at), ...more, ...p.tracks.slice(at)] })
      ui.set({ trackView: null })
    })
  }
  const random = () => { const used = parts.filter(p => !!p).map(p => p.singer), free = CHOIR.map((_, k) => k).filter(k => !used.includes(k)); return free[Math.floor(Math.random() * free.length)] }
  return <Sheet top={useWide() ? 484 : 266} whole onClose={close}><div className="ai-harm">
    <Shut run={close} y={12} /><Title y={24}>Harmonizer</Title><p>Adds harmony vocal tracks based on your vocal</p>
    <div className="chips3">{PRESETS.map(([name, p]) => <button key={name} onClick={() => setParts(p)}><span className="t">{name}</span></button>)}</div>
    <div className="cols">{parts.map((p, i) => <Column key={i} part={p} set={x => put1(i, x)} open={() => { if (p) setMenu(i); else put1(i, { singer: random(), step: 3, vol: LOUD[i] }) }} />)}</div>
    <PlayRound busy={busy} run={() => { if (!own.length) return ui.set({ toast: 'Record or import a voice first' }); if (deck.get().playing) pause(); else if (n) toggle() }} />
    <button className="ai-apply ring" disabled={!n} onClick={create}><span className="t">{`Create ${n || ''} Harmony Track${n === 1 ? '' : 's'}`.replace('  ', ' ')}</span></button>
    {menu !== null && parts[menu] && <VoiceMenu value={parts[menu].singer} right={menu > 0} close={() => setMenu(null)} remove={() => put1(menu, null)} pick={singer => put1(menu, { ...parts[menu]!, singer })} />}
  </div></Sheet>
}
