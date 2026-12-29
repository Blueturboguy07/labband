// VoiceTrainer: five questions, the range test, the page with the plan of today, and the exercises. The rules are in singing.ts.
// An exercise plays its notes first. While the person sings, the app is silent, so the loudspeaker cannot score itself.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ear, device, noMic, say } from '../../device'
import { engine, levels } from '../../engine'
import { still } from '../../feel'
import { askMic } from '../../native'
import { report } from '../../report'
import type { SlotProps } from '../../routes'
import { emptyProject, shelf, track, type Project } from '../../store'
import { isPhone, plugin } from '../../studio'
import { Icon } from '../../ui'
import { keysData } from '../beats/song'
import { deck, pause, put, toggle } from './deck'
import { Box, c, Head, Ic, PAUSE, STOP, Tri, tx } from './parts'
import { beatsOf, beside, clean, doneOn, exercise, EXERCISES, finish, held, inTune, levelOf, match, NORMAL, normal, noteOf, overRoom, PARTS, plan, readKept, rounds, score, tempoOf, today, total, week, words, wrong, type Exercise, type Heard, type Kept, type Range, type Round, type Score } from './singing'
import './trainer.css'

const kept = () => readKept(shelf.get().extra.trainer)
const keep = (patch: Partial<Kept>) => shelf.set({ extra: { ...shelf.get().extra, trainer: { ...kept(), ...patch } } })
const useKept = () => { const x = shelf.use(s => s.extra.trainer); return useMemo(() => readKept(x), [x]) }
const go = (page: string, id?: string) => tx.set({ page, id })
/** The rounds end and the sound stops: the app goes to the background, a call comes, or the bug report opens. */
function useAway(run: () => void, sound = false) {
  const now = useRef(run)
  now.current = run
  useEffect(() => {
    const look = () => { if (document.hidden || report.get().open || sound && isPhone && (!device.get().on || device.get().mic === false)) now.current() }
    document.addEventListener('visibilitychange', look)
    const off = [report.on(look), device.on(look)]
    return () => { document.removeEventListener('visibilitychange', look); off.forEach(f => f()) }
  }, [])
}
/** Asks for the microphone like the tuner. `why` = the reason when it does not open. */
function useMic() {
  const on = device.use(d => d.mic) !== false || !isPhone, [why, setWhy] = useState('')
  const ask = () => { askMic().then(ok => setWhy(ok ? '' : say(noMic()))) }
  useEffect(() => { if (isPhone && !still()) ask() }, [])
  return { on, why, ask }
}
function NoMic({ mic }: { mic: ReturnType<typeof useMic> }) {
  return <div className="vt-card vt-mic"><Ic n="mic" s={32} /><b>LabBand needs the microphone to hear you sing.</b>
    <p>{device.get().fault ? mic.why : 'Nothing is recorded, nothing is sent. No question comes? Allow the microphone in the phone settings.'}</p>
    <button className="vt-main" onClick={mic.ask}>Allow the microphone</button></div>
}
/** Android tells its media volume, 0 to 15 on most phones. With so little nobody hears the notes. */
function useQuiet() {
  const [quiet, set] = useState(false)
  useEffect(() => {
    if (!isPhone) return
    const look = () => { plugin.volume().then(r => set(r.volume < 3), () => {}) }, timer = setInterval(look, 1500)
    look()
    return () => clearInterval(timer)
  }, [])
  return quiet
}
const loud = overRoom()
/** The note of the voice now. The loops of the pages ask for it all the time, so it knows the room. */
const tone = () => loud(levels.input, performance.now() / 1000) && isPhone && ear.voiced ? ear.sung : null
const Page = ({ title, back, close, children }: { title: string; back?: boolean; close: () => void; children: ReactNode }) => <div className="tx-screen"><Head title={title} back={back} onBack={close} /><div className="vt">{children}</div></div>

// ---- the first two pages ----
const SURVEY: [string, string[]][] = [
  ['Which of the following best describes your current singing level?', ['I’m a professional vocalist looking to refine my skills', 'I’m an aspiring rockstar playing in a band, or seriously considering joining one', 'I’m a regular at the karaoke bar', 'I sing, but only in the shower', 'I don’t usually sing, but want to start']],
  ['What do you want to improve first?', ['Pitch accuracy', 'Breath control', 'Vocal range', 'Tone', 'Confidence']],
  ['How often do you want to practice?', ['Every day', 'A few times a week', 'Once a week', 'Now and then']],
  ['How long is a session for you?', ['5 minutes', '10 minutes', '20 minutes', '30 minutes or more']],
  ['What is your voice range?', ['Low', 'Middle', 'High', 'I am not sure']],
]
function First({ back, close, children }: SlotProps & { back?: boolean; children: ReactNode }) {
  return <div className="tx-screen" data-top="card">
    <Box x={0} y={0} w={402} h={80} style={{ background: c('light-card') }} />
    <div style={{ color: c('light-text') }}><Head title="VoiceTrainer" light back={back} onBack={close} /></div>
    <div className="vt">{children}</div>
  </div>
}
function Intro({ close }: SlotProps) {
  return <First close={close}>
    <div className="vt-in">
      <svg className="vt-pic" viewBox="0 0 402 326" preserveAspectRatio="xMidYMax" fill="none">
        <path d="M62 58.200 362 27 338 287H83z" fill={c('surface-1')} opacity=".9" />
        <path d="M112.500 260V24a24 24 0 0 1 24-24h129a24 24 0 0 1 24 24v236z" fill={c('bg')} /><path d="M112.500 260V24.500a24 24 0 0 1 24-24h129a24 24 0 0 1 24 24V260" stroke={c('text', 70)} />
        <g transform="translate(169 117)"><Ic n="fork" s={64} w={1.2} /></g>
        {([['danger', 294, 79], ['track-7', 102, 127], ['pink', 318, 215]] as const).map(([col, x, y], i) => <g key={col} transform={`translate(${x} ${y})`}><circle r="22" fill={c(col)} /><g transform="translate(-11 -11)">{i ? <Ic n={i === 1 ? 'music' : 'updown'} s={22} /> : <Icon name="mic" size={22} />}</g></g>)}
      </svg>
      <h1 className="vt-h">Ready to take your singing to the next level?</h1>
      <p className="vt-p">Whether you’re practicing for a gig, warming up before recording, or out to impress at your next karaoke session, VoiceTrainer is here to help with vocal exercises crafted just for you.</p>
    </div>
    <div className="vt-foot" style={{ ['--low' as string]: '92px' }}><button className="vt-main" onClick={() => tx.set({ page: 'survey', step: 0 })}>I’m In</button></div>
  </First>
}
function Survey({ close }: SlotProps) {
  const step = Math.min(4, tx.use(s => s.step)), k = useKept(), [answers, setAnswers] = useState<number[]>(k.answers), [q, options] = SURVEY[step], answer = answers[step] ?? -1
  const next = () => {
    if (answer < 0) return
    if (step < 4) return tx.set({ step: step + 1 })
    // A normal range follows the new answer. A range from the test stays.
    keep({ answers, ...(k.range && !k.tested ? { range: normal(answer) } : {}) })
    go('')
  }
  return <First back={step > 0 || !!k.range} close={step ? () => tx.set({ step: step - 1 }) : k.range ? () => go('') : close}>
    <div className="vt-in">
      <i className="vt-gap" />
      <h1 className="vt-h small">{q}</h1>
      <div className="vt-list">{options.map((o, i) => <button key={o} aria-pressed={answer === i} onClick={() => setAnswers(SURVEY.map((_, n) => n === step ? i : answers[n]))}>{o}</button>)}</div>
    </div>
    <div className="vt-foot" style={{ ['--low' as string]: '136px' }}>
      <div className="vt-dots">{SURVEY.map((_, i) => <i key={i} className={i === step ? 'on' : ''} />)}</div>
      <button className="vt-main" disabled={answer < 0} onClick={next}>Next</button>
    </div>
  </First>
}

// ---- the range test ----
const LOWEST = 40, HIGHEST = 84, spot = (m: number) => `${Math.min(100, Math.max(0, (m - LOWEST) / (HIGHEST - LOWEST) * 100))}%`
/** From low to high: a line for each note, the C notes are the long ones. */
function Ladder({ range: [low, high], now }: { range: (number | null)[]; now?: number | null }) {
  return <div className="vt-ladder" aria-hidden="true">
    {low !== null && high !== null && high > low && <i className="band" style={{ left: spot(low), width: `calc(${spot(high)} - ${spot(low)})` }} />}
    {Array.from({ length: HIGHEST - LOWEST + 1 }, (_, i) => { const m = LOWEST + i, half = [1, 3, 6, 8, 10].includes(m % 12); return <i key={m} className={m % 12 ? half ? 'half' : '' : 'c'} style={{ left: spot(m) }} /> })}
    {[48, 60, 72, 84].map(m => <small key={m} style={{ left: spot(m) }}>{noteOf(m)}</small>)}
    {[low, high].map((m, i) => m !== null && <i key={`at${i}`} className="found" style={{ left: spot(m) }} />)}
    {now != null && <i className="now" style={{ left: spot(now) }} />}
  </div>
}
const NONE = { note: null as number | null, part: 0, hint: '' }
function Test({ close }: SlotProps) {
  const mic = useMic(), k = useKept(), [got, setGot] = useState<(number | null)[]>([null, null]), [which, setWhich] = useState(0), [now, setNow] = useState(NONE)
  const here = got[which], bad = here !== null && which ? wrong(got as Range) : null
  useEffect(() => {
    if (here !== null || !mic.on || still()) return
    const heard: Heard[] = [], from = performance.now() / 1000
    let shown = NONE, quiet = from, zero = from, clear = from
    setNow(NONE)
    const timer = setInterval(() => {
      const t = performance.now() / 1000
      heard.push([t, tone()])
      while (heard[0][0] < t - 2.5) heard.shift()
      const h = held(heard)
      if (h && h.seconds >= 1) { setGot(g => g.map((x, i) => i === which ? Math.round(h.note) : x)); return }
      // While the question of the phone is open, there is no sound yet.
      if (levels.input > 0 || !device.get().mic) zero = t
      if (levels.input < .02) quiet = t
      if (h) clear = t
      // The note stays a moment, so that it does not flicker.
      const note = h ? h.note : t - clear < .6 ? shown.note : null
      setNow(shown = { note, part: h ? h.seconds : 0, hint: t - zero > 2 ? 'mic_silent' : t - Math.max(clear, quiet) > 1.5 || t - quiet > 5 ? 'unclear' : '' })
    }, 33)
    return () => clearInterval(timer)
  }, [here, which, mic.on])
  const again = (all?: boolean) => { setGot(g => [all ? null : g[0], null]); setWhich(all ? 0 : 1) }
  const done = () => { keep({ range: got as Range, tested: true }); go('home') }
  const note = here ?? now.note, first = which === 0
  return <Page title="Vocal range test" back={!!k.range} close={k.range ? () => go('home') : close}>
    <div className="vt-in">
      <h1 className="vt-h small">{here !== null && which && !bad ? 'This is your range' : first ? 'Sing your lowest note and hold it' : 'Sing your highest note and hold it'}</h1>
      {mic.on ? <>
        <div className="vt-note" style={{ color: here !== null ? c(bad ? 'warn' : 'track-4') : undefined }} aria-live="polite">{here !== null && which && !bad ? `${noteOf(got[0]!)} – ${noteOf(here)}` : note === null ? <Ic n="mic" s={56} w={1.2} /> : noteOf(note)}</div>
        <div className="vt-fill" role="progressbar" aria-label="Hold it" aria-valuenow={Math.round((here !== null ? 1 : now.part) * 100)}><i style={{ width: `${(here !== null ? 1 : Math.min(1, now.part)) * 100}%`, background: bad ? c('warn') : undefined }} /></div>
        <p className="vt-say">{bad === 'under' ? 'This note is lower than your lowest note. Sing it higher, as high as you can.' : bad ? 'These two notes are very close. Sing the low one as low as you can, and the high one as high as you can.'
          : here !== null ? first ? 'Got it. This is your lowest note.' : `${here - got[0]!} half steps`
          : now.hint === 'mic_silent' ? 'The microphone gives no sound. Turn on microphone access in the phone settings, or close other apps that use it'
          : now.hint ? first ? 'I hear a sound, but no clear note. Sing “ah” a little higher and hold it.' : 'I hear a sound, but no clear note. Sing “ah” a little lower and hold it.' : now.note !== null ? 'Hold it…' : 'Sing “ah” for a second or two'}</p>
        <Ladder range={got} now={here === null ? now.note : null} />
      </> : <NoMic mic={mic} />}
    </div>
    <div className="vt-foot">
      {here !== null && <div className="vt-two">
        {bad ? <><button className="vt-soft" onClick={() => again(true)}>Start over</button><button className="vt-main" onClick={() => again()}>Try again</button></>
          : <><button className="vt-soft" onClick={() => again(first)}>Try again</button><button className="vt-main" onClick={() => first ? setWhich(1) : done()}>{first ? 'Next' : 'Done'}</button></>}
      </div>}
      {mic.on && <p className="vt-fine">Nothing is recorded, nothing is sent.</p>}
      {here === null && <button className="vt-link" onClick={() => go('skip')}>Skip the test</button>}
    </div>
  </Page>
}
function Skip() {
  const k = useKept(), [voice, setVoice] = useState(k.answers[4] < 3 ? k.answers[4] : 1)
  return <Page title="VoiceTrainer" back close={() => go(k.range ? 'home' : 'test')}>
    <div className="vt-in">
      <i className="vt-gap" />
      <h1 className="vt-h small">What is your voice range?</h1>
      <div className="vt-list">{['Low', 'Middle', 'High'].map((v, i) => <button key={v} aria-pressed={voice === i} onClick={() => setVoice(i)}><span>{v}</span><small>{NORMAL[i].map(noteOf).join(' – ')}</small></button>)}</div>
      <p className="vt-p">You can take the test later. Then the exercises fit your own voice.</p>
    </div>
    <div className="vt-foot"><button className="vt-main" onClick={() => { keep({ range: normal(voice), tested: false }); go('home') }}>Done</button></div>
  </Page>
}

// ---- the plan of today ----
const best = (e: Exercise, k: Kept) => k.best[e.id] === undefined ? '' : e.id === 'sss' ? `Best ${k.best[e.id]} s` : `Best ${k.best[e.id]}%`
function Row({ e, k, done, sub }: { e: Exercise; k: Kept; done: boolean; sub?: string }) {
  return <button className="vt-row" onClick={() => go('do', e.id)}>
    <i className={done ? 'on' : ''}>{done && <Ic n="check" s={14} w={3} />}</i><span><b>{e.name}</b>{sub && <small>{sub}</small>}</span>
    <small>{best(e, k)}</small><Icon name="chevron" size={16} /></button>
}
function Home({ close }: SlotProps) {
  const k = useKept(), day = today(), done = doneOn(k, day), list = plan(k.answers, day), next = list.find(e => !done.includes(e.id)), [low, high] = k.range!, w = week(k, day)
  return <Page title="VoiceTrainer" close={close}>
    <div className="vt-in">
      <section className="vt-card">
        <h2>Your range</h2>
        <div className="vt-big">{`${noteOf(low)} – ${noteOf(high)}`}</div>
        <p>{`${high - low} half steps`}</p>
        <Ladder range={k.range!} />
        <div className="vt-pills"><button onClick={() => go('test')}>{k.tested ? 'Take the test again' : 'Take the test'}</button><button onClick={() => tx.set({ page: 'survey', step: 0 })}>Change my answers</button></div>
      </section>
      <section className="vt-card">
        <h2>Plan of today<small>{`${list.filter(e => done.includes(e.id)).length} of ${list.length}`}</small></h2>
        {list.map(e => <Row key={e.id} e={e} k={k} done={done.includes(e.id)} sub={e.part} />)}
        {next ? <button className="vt-main" onClick={() => go('do', next.id)}>{done.length ? 'Continue' : 'Begin'}</button> : <p>Your plan for today is done.</p>}
        <p>{w.goal ? `Practice days in the last 7: ${w.days} of ${w.goal}` : `Practice days in the last 7: ${w.days}`}</p>
      </section>
      {PARTS.map(p => <section key={p} className="vt-card"><h2>{p}</h2>{EXERCISES.filter(e => e.part === p).map(e => <Row key={e.id} e={e} k={k} done={done.includes(e.id)} />)}</section>)}
    </div>
  </Page>
}

// ---- the exercises ----
/** The end of an exercise: one number, "Again" and "Next". */
function End({ e, big, sub, text, again }: { e: Exercise; big: string; sub: string; text: string; again: () => void }) {
  const k = useKept(), day = today(), next = plan(k.answers, day).find(x => !doneOn(k, day).includes(x.id))
  return <>
    <div className="vt-in center">
      <div className="vt-note" style={{ color: c('track-4') }}>{big}</div>
      <p className="vt-say">{sub}</p>
      <h1 className="vt-h small">{text}</h1>
      <p className="vt-fine">{best(e, k)}</p>
      <p className="vt-next">{next ? <><small>Up next</small>{next.name}</> : 'Your plan for today is done.'}</p>
    </div>
    <div className="vt-foot"><div className="vt-two"><button className="vt-soft" onClick={again}>Again</button><button className="vt-main" onClick={() => next ? go('do', next.id) : go('home')}>{next ? 'Next' : 'Done'}</button></div></div>
  </>
}
const COUNT = 4
/** One round for the player of the tools: the notes on a piano, a soft count, and then silence for the singer. */
function song({ root, steps }: Round, tempo: number): Project {
  const beat = 60 / tempo, beats = beatsOf(steps), at = beats * beat, off = '0'.repeat(16)
  // The piano cannot slide: it plays the half steps on the way.
  const notes = steps.flatMap(s => { const n = Math.abs(s.to - s.from); return n ? Array.from({ length: n }, (_, i) => ({ t: s.at + i * s.len / n, d: s.len / n, m: root + s.from + Math.sign(s.to - s.from) * i, v: .7 })) : [{ t: s.at, d: s.len * .95, m: root + s.from, v: .8 }] })
  return { ...emptyProject, tempo, tracks: [
    track('notes', 'guide', 1, [{ id: 'notes', start: 0, dur: (beats * 2 + COUNT) * beat + 3, wave: 'silent', notes }], { kind: 'instrument', data: keysData('Studio Grand') }),
    track('count', 'count', 2, [{ id: 'count', start: at, dur: COUNT * beat, wave: 'silent', pattern: 0 }], { kind: 'drums', data: { kit: '808', swing: 0, sounds: [1, 0, 0, 0, 0, 0, 0, 0], patterns: [{ bars: 1, rows: ['c000c000c000c000', ...Array(7).fill(off)] }] } }),
  ] }
}
/** The notes as bars: a bar is as high as the voice may be beside the note. The voice is a line. `at`: 0..1, the place now. */
function Chart({ round: { root, steps }, beat, at, voice, result }: { round: Round; beat: number; at: number | null; voice: Heard[]; result: Score | null }) {
  const beats = beatsOf(steps), all = steps.flatMap(s => [s.from, s.to]), span = Math.max(...all), low = Math.min(-2, (span - 9) / 2), rows = span - 2 * low + 1, y = (n: number) => (rows - .5 - n + low) / rows * 100, x = (b: number) => b / beats * 100
  const notes = steps.map(s => ({ at: s.at * beat, len: s.len * beat, from: root + s.from, to: root + s.to })), octave = result?.octave ?? match(notes, voice).octave
  // The line in pieces: the color says if the voice is in tune.
  const lines: { good: boolean; points: string[] }[] = []
  let last: Heard | null = null
  for (const h of voice) {
    if (h[1] === null || h[0] < 0 || h[0] > beats * beat) { last = null; continue }
    const n = h[1] - octave, good = inTune(beside(notes, h[0], n)[0]), point = `${x(h[0] / beat).toFixed(2)},${Math.min(100, Math.max(0, y(n - root))).toFixed(2)}`
    if (!last || h[0] - last[0] > .15) lines.push({ good, points: [point] })
    else { const l = lines.at(-1)!; l.points.push(point); if (l.good !== good) lines.push({ good, points: [point] }) }
    last = h
  }
  const names = [...new Set(all)].sort((a, b) => a - b).filter((n, i, l) => i === 0 || n === span || n - l[0] >= 2 && span - n >= 2 && n % 12 !== 11 && n % 12 !== 5)
  return <div className="vt-chart">
    <div className="tones" aria-hidden="true">{names.map(n => <small key={n} style={{ top: `${y(n)}%` }}>{noteOf(root + n)}</small>)}</div>
    <div className="notes">
      {steps.map((s, i) => { const now = at !== null && at * beats >= s.at && at * beats < s.at + s.len, good = result && result.steps[i] >= .6
        return s.from === s.to ? <i key={i} className={good ? 'good' : now ? 'now' : ''} style={{ left: `calc(${x(s.at)}% + 1px)`, width: `calc(${x(s.len)}% - 2px)`, top: `${y(s.from + .5)}%`, height: `${100 / rows}%` }} />
          : <svg key={i} viewBox="0 0 100 100" preserveAspectRatio="none"><path className={good ? 'good' : now ? 'now' : ''} d={`M${x(s.at)} ${y(s.from + .5)}L${x(s.at + s.len)} ${y(s.to + .5)}V${y(s.to - .5)}L${x(s.at)} ${y(s.from - .5)}z`} /></svg> })}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">{lines.map((l, i) => <polyline key={i} className={l.good ? 'voice good' : 'voice'} points={(l.points.length > 1 ? l.points : [...l.points, ...l.points]).join(' ')} />)}</svg>
      {at !== null && <b style={{ left: `${at * 100}%` }} />}
    </div>
  </div>
}
type Phase = 'ready' | 'run' | 'told' | 'paused' | 'end'
function Sing({ e }: { e: Exercise }) {
  const k = useKept(), level = levelOf(k.answers), mic = useMic(), quiet = useQuiet(), seed = useRef(today() * 100), range = k.range!
  const [list, setList] = useState(() => rounds(e, range, level, seed.current)), [n, setN] = useState(0), [phase, setPhase] = useState<Phase>('ready'), [at, setAt] = useState(0), [last, setLast] = useState<Score | null>(null), [why, setWhy] = useState('')
  const heard = useRef<Heard[]>([]), scores = useRef<Score[]>([]), todo = useRef(0), misses = useRef(0), loud = useRef(0)
  const beat = 60 / tempoOf(level, k.slow), round = list[n], beats = beatsOf(round.steps), start = (beats + COUNT) * beat, end = start + beats * beat
  const play = (i: number, l = list) => { pause(); heard.current = []; loud.current = 0; todo.current = i; setN(i); setAt(0); setLast(null); setWhy(''); put(song(l[i], tempoOf(level, kept().slow))); deck.set({ at: 0 }); toggle(); setPhase('run') }
  const again = () => { seed.current++; const l = rounds(e, range, level, seed.current); setList(l); scores.current = []; misses.current = 0; play(0, l) }
  const on = () => { if (todo.current < list.length) return play(todo.current); keep(finish(kept(), e.id, today(), total(scores.current)!)); setPhase('end') }
  const halt = (text = '') => { pause(); setWhy(text); setPhase('paused') }
  useAway(() => { if (phase === 'run' || phase === 'told') halt() }, true)
  useEffect(() => {
    if (phase !== 'run') return
    const timer = setInterval(() => {
      // The phone stopped the sound: a call, or the headphones came out.
      if (!deck.get().playing) return halt()
      const t = engine.heardAt(performance.now()), note = tone()
      if (t >= start - .1) { heard.current.push([t - start - LATE, note]); loud.current = Math.max(loud.current, levels.input) }
      setAt(t)
      if (t < end + .25) return
      pause()
      const s = score(round.steps.map(x => ({ at: x.at * beat, len: x.len * beat, from: round.root + x.from, to: round.root + x.to })), heard.current)
      // A round that nobody sang comes once more, and then the exercise waits.
      if (s) { misses.current = 0; todo.current = n + 1; scores.current.push(s) } else if (++misses.current > 1 || !loud.current) return halt(loud.current ? words(null) : say(new Error('mic_silent')))
      setLast(s)
      setPhase('told')
    }, 33)
    return () => clearInterval(timer)
  }, [phase, n, k.slow])
  useEffect(() => {
    if (phase !== 'told') return
    const timer = setTimeout(on, 1900)
    return () => clearTimeout(timer)
  }, [phase])
  const value = total(scores.current) ?? 0, sings = at >= start, counts = at >= beats * beat && !sings, runs = phase === 'run', voice = useMemo(() => clean(heard.current), [at, phase])
  // The line of the voice belongs to the old tempo.
  const tempo = (slow: boolean) => { keep({ slow }); if (runs) play(n); else { heard.current = []; setAt(0) } }
  if (phase === 'end') return <End e={e} big={`${value}%`} sub="in tune" text={value >= 85 ? 'Great singing' : value >= 60 ? 'Good work' : 'Keep going. It gets better each day.'} again={again} />
  return <>
    <div className="vt-in fixed">
      <p className="vt-how">{e.how}</p>
      <div className="vt-rounds" role="img" aria-label={`Round ${n + 1} of ${list.length}`}>{list.map((_, i) => <i key={i} className={i === n && phase !== 'ready' ? 'on' : i < scores.current.length ? 'done' : ''} />)}</div>
      <div className="vt-state" aria-live="polite">
        <b>{phase === 'ready' ? 'Listen first, then sing' : phase === 'paused' ? 'Paused' : phase === 'told' ? last ? `${last.value}%` : 'Once more' : sings ? 'Sing' : counts ? String(Math.max(1, COUNT - Math.floor((at / beat - beats)))) : 'Listen'}</b>
        <span className={quiet && phase !== 'told' || why ? 'warn' : ''}>{phase === 'told' ? words(last) : why || (quiet ? 'Turn up the volume to hear the notes' : counts ? 'Get ready' : '')}</span>
      </div>
      {mic.on ? <Chart round={round} beat={beat} at={runs ? sings ? Math.min(1, (at - start) / (end - start)) : counts ? 0 : Math.max(0, at / beat / beats) : null} voice={phase === 'ready' ? [] : voice} result={phase === 'told' ? last : null} /> : <NoMic mic={mic} />}
    </div>
    {mic.on && <div className="vt-foot">
      <div className="vt-tempo" role="group" aria-label="Tempo">{[true, false].map(slow => <button key={String(slow)} aria-pressed={k.slow === slow} onClick={() => { if (k.slow !== slow) tempo(slow) }}>{slow ? 'Slow' : 'Normal'}</button>)}</div>
      {phase === 'ready' ? <button className="vt-main" onClick={again}>Begin</button>
        : <div className="vt-two"><button className="vt-soft" onClick={() => { pause(); scores.current = []; setPhase('ready'); setN(0); setAt(0); setWhy('') }}><Tri s={18} d={STOP} />Stop</button>
          {phase === 'paused' ? <button className="vt-main" onClick={() => { misses.current = 0; on() }}><Tri s={18} />Continue</button> : <button className="vt-main" onClick={() => halt()}><Tri s={18} d={PAUSE} />Pause</button>}</div>}
    </div>}
  </>
}
/** The detector needs this long (s) for a new note, with the way of the sound into the app. Measured: 0.01 to 0.02 s in the core, and a report comes each 0.03 s. */
const LATE = .04

const BOX: [string, number][] = [['Breathe in', 4], ['Hold', 4], ['Breathe out', 8]]
const CYCLE = 16
/** A clock that runs only while `on`. */
function useClock(on: boolean) {
  const [t, set] = useState(0)
  useEffect(() => {
    if (!on) return
    const from = performance.now() - t * 1000, timer = setInterval(() => set((performance.now() - from) / 1000), 50)
    return () => clearInterval(timer)
  }, [on])
  return [t, set] as const
}
function Breathe({ e }: { e: Exercise }) {
  const many = 4 + levelOf(useKept().answers), [phase, setPhase] = useState<Phase>('ready'), runs = phase === 'run', [t, setT] = useClock(runs)
  useAway(() => { if (runs) setPhase('paused') })
  useEffect(() => { if (runs && t >= many * CYCLE) { keep(finish(kept(), e.id, today())); setPhase('end') } }, [t])
  const begin = () => { setT(0); setPhase('run') }
  let left = t % CYCLE, part = 0
  while (left >= BOX[part][1]) left -= BOX[part++][1]
  const move = (1 - Math.cos(Math.PI * left / BOX[part][1])) / 2, size = phase === 'ready' ? 0 : part === 0 ? move : part === 1 ? 1 : 1 - move, n = Math.min(many, Math.floor(t / CYCLE) + 1)
  if (phase === 'end') return <End e={e} big={String(many)} sub="calm rounds" text="Well done" again={begin} />
  return <>
    <div className="vt-in center">
      <p className="vt-how">{e.how}</p>
      <div className="vt-breath"><i style={{ transform: `scale(${.42 + .58 * size})` }} /><b aria-live="off">{phase === 'ready' ? '' : Math.ceil(BOX[part][1] - left)}</b></div>
      <div className="vt-state" aria-live="polite"><b>{phase === 'ready' ? 'Sit or stand straight' : phase === 'paused' ? 'Paused' : BOX[part][0]}</b><span>{phase === 'ready' ? `${many} rounds` : `Round ${n} of ${many}`}</span></div>
    </div>
    <div className="vt-foot">{phase === 'ready' ? <button className="vt-main" onClick={begin}>Begin</button>
      : <div className="vt-two"><button className="vt-soft" onClick={() => { setPhase('ready'); setT(0) }}><Tri s={18} d={STOP} />Stop</button><button className="vt-main" onClick={() => setPhase(runs ? 'paused' : 'run')}><Tri s={18} d={runs ? PAUSE : undefined} />{runs ? 'Pause' : 'Continue'}</button></div>}</div>
  </>
}
function Hiss({ e }: { e: Exercise }) {
  const k = useKept(), [phase, setPhase] = useState<Phase>('ready'), runs = phase === 'run', [t, setT] = useClock(runs), [short, setShort] = useState(false), time = Math.round(t * 10) / 10
  useAway(() => { if (runs) { setPhase('ready'); setT(0) } })
  const tap = () => {
    setShort(false)
    if (!runs) { setT(0); return setPhase('run') }
    if (t < 2) { setT(0); setShort(true); return setPhase('ready') }
    keep(finish(kept(), e.id, today(), time))
    setPhase('end')
  }
  if (phase === 'end') return <End e={e} big={`${time} s`} sub="with one breath" text={time >= (k.best.sss ?? 0) ? 'Your longest time' : 'Well done'} again={() => { setT(0); setPhase('ready') }} />
  return <>
    <div className="vt-in center">
      <p className="vt-how">{e.how}</p>
      <button className="vt-breath" aria-label={runs ? 'Stop' : 'Begin'} onClick={tap}><i style={{ transform: `scale(${1 - .58 * Math.min(1, t / 30)})` }} /><b>{runs ? time.toFixed(1) : <Tri s={40} />}</b></button>
      <div className="vt-state" aria-live="polite"><b>{runs ? 'Tap when your air is out' : short ? 'That was very short. Try again.' : 'Tap to begin'}</b><span>{best(e, k)}</span></div>
    </div>
    <div className="vt-foot" />
  </>
}

/** The pages. A person who answered the questions and has a range comes to the plan at once. */
export function VoiceTrainer({ close }: SlotProps) {
  const { page: open, id } = tx.use(s => ({ page: s.page, id: s.id })), k = useKept(), e = exercise(id)
  // The next page starts in silence.
  useEffect(() => pause, [open, id])
  const page = open || (still() || !k.answers.length ? 'intro' : k.range ? 'home' : 'test')
  if (page === 'intro') return <Intro close={close} />
  if (page === 'survey') return <Survey close={close} />
  if (page === 'skip') return <Skip />
  if (page === 'test' || !k.range) return <Test close={close} />
  if (page !== 'do' || !e) return <Home close={close} />
  return <Page title={e.name} back close={() => go('home')}>{e.make ? <Sing key={e.id} e={e} /> : e.id === 'box' ? <Breathe key={e.id} e={e} /> : <Hiss key={e.id} e={e} />}</Page>
}
