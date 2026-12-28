// Reference Matching: measures another song and turns the mastering to its tones, its loudness and its width.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Badge, Icon, Solid } from '../../ui'
import { useBack } from '../../feel'
import { engine, levels, type Clip, type Look } from '../../engine'
import { say } from '../../device'
import { ui } from '../../store'
import { LOOK, pushAt } from './master-sound'
import { own } from '../../lang'

/** The page of the Mastering takes the color of the chosen preset. */
export const TINT: Record<string, string> = { Universal: '--track-3', Fire: '--danger', Clarity: '--track-2', Tape: '--track-7', Natural: '--track-4', Spatial: '--track-6', Cinematic: '--track-5', Punch: '--pink' }
export const tint = (preset: string) => ({ '--pc': `var(${TINT[preset]})` }) as CSSProperties
export type Match = { preset: string; eq: [number, number, number]; level: number }

/** The preset, the knobs and the intensity that bring `own` nearest to `ref`. */
export function match(own: Look, ref: Look): Match {
  const part = (l: Look) => [l.low - l.mid, l.high - l.mid], [a, b] = [part(own), part(ref)], low = b[0] - a[0], high = b[1] - a[1], loud = ref.loud - own.loud, flat = own.punch - ref.punch, wide = ref.wide - own.wide
  let best: Match & { cost: number } = { preset: 'Universal', eq: [.5, .5, .5], level: .5, cost: Infinity }
  for (const [preset, m] of Object.entries(LOOK)) for (let level = 0; level <= 1.001; level += .1) {
    // The middle goes a little against the sides, so that no knob goes to its end too early.
    const [bass, air, power, even, side] = m.does, more = pushAt(m, level) - pushAt(m, .5), mid = Math.max(-3, Math.min(3, -(low - bass + high - air) / 4)), need = [low + mid - bass, mid, high + mid - air], knobs = need.map(x => Math.max(-6, Math.min(6, x)))
    const cost = need.reduce((s, x, i) => s + knobs[i] ** 2 * .15 + (x - knobs[i]) ** 2, 0) + (loud - power - more * .9) ** 2 * .4 + (flat - even - more * .5) ** 2 * .15 + (Math.max(0, Math.min(.3, wide)) * 10 - side) ** 2 * .4
    if (cost < best.cost) best = { preset, eq: knobs.map(x => .5 + x / 12) as Match['eq'], level: Math.round(level * 10) / 10, cost }
  }
  return { preset: best.preset, eq: best.eq, level: best.level }
}

type Props = {
  /** Measures the sound of the user without the mastering. */
  own: () => Promise<Look>
  /** What the page uses now. A change by hand makes the Match button active again. */
  now: Match
  use: (m: Match) => void
  /** The song stops when the reference plays, and the reference stops when the song plays. */
  playing: boolean; quiet: () => void
  style?: CSSProperties; onOpen?: (open: boolean) => void
}
const same = (a: Match | null, b: Match) => !!a && a.preset === b.preset && Math.abs(a.level - b.level) < .01 && a.eq.every((x, i) => Math.abs(x - b.eq[i]) < .01)

export function Reference({ own, now, use, playing, quiet, style, onOpen }: Props) {
  const [ref, setRef] = useState<{ file: Clip; look: Look } | null>(null), [work, setWork] = useState<{ word: string; name: string; part: number } | null>(null), [last, setLast] = useState<Match | null>(null)
  const [on, setOn] = useState(false), line = useRef<HTMLElement>(null), turn = useRef(0)
  const off = () => { setOn(false); void engine.preview(null) }
  useEffect(() => { onOpen?.(!!ref) }, [!!ref])
  useEffect(() => { if (playing && on) off() }, [playing])
  useEffect(() => () => { turn.current++; void engine.preview(null) }, [])
  useEffect(() => {
    if (!on || !ref) return
    const from = performance.now()
    let frame = 0
    const step = () => { const x = (performance.now() - from) / 1000 / ref.file.seconds; if (line.current) line.current.style.width = `${Math.min(1, x) * 100}%`; if (x >= 1) off(); else frame = requestAnimationFrame(step) }
    step()
    return () => { cancelAnimationFrame(frame); if (line.current) line.current.style.width = '0' }
  }, [on])
  const go = async (look: Look) => {
    const mine = turn.current, m = match(await own(), look)
    if (mine !== turn.current) return
    setLast(m); use(m); ui.set({ toast: 'Reference matching applied' })
  }
  const load = async () => {
    const mine = ++turn.current, mounted = () => mine === turn.current
    quiet()
    let timer = 0
    try {
      const file = await engine.pick(() => { if (mounted()) setWork({ word: 'Importing', name: '', part: 0 }) })
      if (!mounted()) return
      if (!file) return setWork(null)
      timer = window.setInterval(() => setWork(w => w && { ...w, part: Math.max(w.part, Math.min(99, 33 + levels.done * .66)) }), 100)
      setWork({ word: 'Analyzing', name: file.name, part: 33 })
      const [look] = await Promise.all([engine.measure(file.clip), new Promise(r => setTimeout(r, 900))])
      if (!mounted()) return
      if (look.loud < -70) throw new Error('no_sound')
      setWork({ word: 'Analyzing', name: file.name, part: 100 })
      setRef({ file, look })
      await go(look)
    } catch (e) { if (mounted()) ui.set({ toast: say(e) }) } finally { clearInterval(timer); if (mounted()) setWork(null) }
  }
  const stop = () => { turn.current++; setWork(null) }
  const drop = () => { turn.current++; off(); setRef(null); setLast(null) }
  return <>
    {!ref ? <div className="ed-card ed-ref" style={{ height: 65, ...style }}>
      <span className="t h" style={{ top: 14 }}>Reference Matching<Badge kind="BETA" word="Beta" /></span>
      <span className="t sub">Import and analyze any song to match its sound</span>
      <button className="add" aria-label="Import reference" onClick={load}><Icon name="plus" /></button>
    </div> : <div className="ed-card ed-ref" style={{ height: 116, ...style }}>
      <span className="t h" style={{ top: 19 }}>Reference Track</span>
      <button className="x" aria-label="Remove reference" onClick={drop}><Icon name="close" /></button>
      <button className="play" aria-label={on ? 'Pause reference' : 'Play reference'} onClick={() => { if (on) return off(); quiet(); void engine.preview(ref.file.clip); setOn(true) }}><Solid name={on ? 'pause' : 'play'} size={22} /></button>
      <Name text={ref.file.name} /><span className="line"><i ref={line} /></span>
      <button className="do" disabled={same(last, now)} onClick={() => { turn.current++; void go(ref.look).catch(e => ui.set({ toast: say(e) })) }}><span className="t">Match</span></button>
    </div>}
    {work && <Working {...work} stop={stop} />}
  </>
}
/** A long name keeps its start and its end. */
const Name = ({ text }: { text: string }) => <span className="t name">{text.length > 23 ? `${text.slice(0, 11)}...${text.slice(-9)}` : own(text)}</span>
function Working({ word, name, part, stop }: { word: string; name: string; part: number; stop: () => void }) {
  useBack(stop)
  return <div className="ed-work" data-layer="35" role="dialog" aria-label={word}><div>
    <span className="ring"><svg width="126" height="126" viewBox="-63 -63 126 126"><circle r="61" /><circle r="61" pathLength="100" strokeDasharray={`${Math.max(3, part)} 100`} className="now" /></svg><b className="t">{Math.round(part)}%</b></span>
    <span className="t">{word}</span><span className="t">{name ? name.length > 24 ? `${name.slice(0, 23)}...` : own(name) : '\u00a0'}</span>
    <button onClick={stop}><span className="t">Cancel</span></button>
  </div></div>
}
