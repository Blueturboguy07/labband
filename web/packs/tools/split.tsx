// Splitter: takes a song apart into voice and instruments. The work runs in the core (native/core/src/apart.rs, and split.rs for the small parts), nothing leaves the phone.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as Press } from 'react'
import { Ask, Icon, Sheet } from '../../ui'
import { hold, useBack } from '../../feel'
import type { SlotProps } from '../../routes'
import { say } from '../../device'
import { engine, source } from '../../engine'
import { exportItems } from '../../formats'
import { newProject } from '../../keep'
import { edit, emptyProject, freshId, makeStore, project, removeRegion, shelf, songEnd, takeTempo, track, ui, type Project, type Region, type Track } from '../../store'
import { copyOf, withPrint } from '../voice/print'
import { clockText, deck, fileSong, load as pickFile, pause, put, retime, seek, shareFile, toggle } from './deck'
import { at, B, Box, c, Head, Ic, NEXT, Para, PAUSE, Peaks, Pop, PREV, T, Tri, tx, Wave, type P } from './parts'
import { corners, ImportCard } from './produce'
import { own } from '../../lang'
import { SPLITTING, usePage } from '../../wide'

export const SPLITS: [string, string][] = [['2 tracks', 'Vocals, Others'], ['4 tracks', 'Vocals, Drums, Bass, Others'], ['3 tracks', 'Lead Vocals, Backing Vocals, Others'], ['5 tracks – with Guitar', 'Vocals, Drums, Bass, Guitar, Others'], ['5 tracks – with Piano', 'Vocals, Drums, Bass, Piano, Others'], ['5 tracks — with Strings', 'Vocals, Drums, Bass, Strings, Others'], ['6 tracks – Individual Drums', 'Kick, Snare, Cymbals, Toms, Other Drums, Others'], ['6 tracks', 'Vocals, Drums, Bass, Guitar, Piano, Others'], ['7 tracks', 'Vocals, Drums, Bass, Guitar, Piano, Strings, Others']]
const names = (split: number) => SPLITS[split][1].split(', ')
/** Color and kind of the track, and the sign of the column. */
const META: Record<string, [color: number, kind: string, sign: P]> = { Vocals: [4, 'voice', 'mic'], 'Lead Vocals': [4, 'voice', 'mic'], 'Backing Vocals': [6, 'voice', 'mic'], Drums: [7, 'voice', 'kit'], Kick: [7, 'voice', 'snare'], Snare: [5, 'voice', 'snare'], Cymbals: [6, 'voice', 'hat'], Toms: [1, 'voice', 'snare'], 'Other Drums': [3, 'voice', 'clave'], Bass: [3, 'bass', 'neck'], Guitar: [5, 'guitar', 'neck'], Piano: [6, 'voice', 'music'], Strings: [1, 'voice', 'music'], Others: [2, 'voice', 'music'] }
/** The sounds stay in the memory while they play: 30 minutes together at the most. */
const ROOM = 30 * 60
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** `long`: it takes over a minute. */
type Work = { step: number; word: string; part: number; left: string; long?: boolean }
/** The core measures the speed of the phone first. Before that, the page says no time. */
export const timeLeft = (s?: number) => s === undefined ? '' : s < 60 ? 'Less than a minute remaining' : s < 90 ? 'About 1 minute remaining' : `About ${Math.round(s / 60)} minutes remaining`
const LONG = 'This takes a while. Keep LabBand open until it is done.', HONEST = 'A voice with a lot of autotune can stay a little in the music.'
export async function takeApart(clip: string, how: { from: number; to: number; quiet?: boolean }, split: number, tell: (w: Work) => void, alive: () => boolean) {
  if ((how.to - how.from) * names(split).length > ROOM) throw new Error('too_long')
  let long = false
  const say = (step: number, word: string, part: number, left?: number) => { long ||= (left ?? 0) >= 60; tell({ step, word, part, left: timeLeft(left), long }) }
  say(1, 'Importing', .04)
  await wait(250)
  const made = await engine.split(clip, how, names(split), (p, left) => p < 1 ? say(2, 'Separating', .1 + p * .85, left) : say(3, 'Saving', 1), alive)
  await wait(350)
  if (!alive()) { drop(made.clips); throw new Error('stopped') }
  return made
}
/** Cancel in the last moment: the files of the tracks are ready, and no song has them. */
const drop = (clips: string[]) => { void engine.forget(clips).catch(() => {}) }
const quiet = (e: unknown) => { if (!(e instanceof Error && e.message === 'stopped')) ui.set({ toast: say(e) }) }

/** The menu "AI Tools > Splitter" of a region. The stems come as new tracks under it. */
export function SplitRegion({ close }: SlotProps) {
  const [{ t, r }] = useState(() => { const p = project.get(), t = p.tracks.find(t => t.regions.some(r => r.id === p.selectedRegion)); return { t, r: t?.regions.find(r => r.id === p.selectedRegion) } })
  const [split, setSplit] = useState(0), [work, setWork] = useState<Work | null>(null), [ask, setAsk] = useState(false), live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  if (!t || !r?.clip) return null
  const go = async () => {
    const off = r.offset ?? 0, end = off + r.dur * (r.speed ?? 1), long = r.len ?? end, from = Math.max(0, off - .5), to = Math.min(long, end + .5)
    try {
      const made = await takeApart(r.clip!, { from, to, quiet: !!r.denoised }, split, w => live.current && setWork(w), () => live.current)
      const parts = names(split).map((name, i): [string, Track] => [name, track(freshId(), name, META[name][0], [{ ...copyOf(r), id: freshId(), ...withPrint(r, { clip: made.clips[i], seconds: made.seconds, from }) }], { kind: META[name][1], vol: t.vol, pan: t.pan })])
      // The drums come first, then the voice.
      parts.sort((a, b) => Number(b[0] === 'Drums') - Number(a[0] === 'Drums'))
      const p = project.get(), at = p.tracks.findIndex(x => x.id === t.id) + 1
      edit({ tracks: [...p.tracks.slice(0, at), ...parts.map(x => x[1]), ...p.tracks.slice(at)] })
      setWork(null); setAsk(true)
    } catch (e) { quiet(e); if (live.current) close() }
  }
  if (ask) return <Ask text="Split complete. Delete the original region?" onClose={close} buttons={[['Yes, delete original region', () => { removeRegion(r.id); close() }], ['No, keep original region', close]]} />
  if (work) return <Working {...work} stop={close} />
  return <Sheet top={62} onClose={close}>
    <button aria-label="Close" className="tx-x" style={{ top: 17 }} onClick={close}><Icon name="close" size={26} /></button>
    <span className="sheet-title" style={{ top: 28 }}>Splitter</span><p className="tx-p" style={{ left: 0, right: 0, top: 70 }}>Select the number of tracks to split</p>
    <div className="tx-splits plain in">{SPLITS.map(([title, parts], i) => <button key={title} aria-pressed={split === i} onClick={() => setSplit(i)}><span className="t">{title}</span><em>{parts}</em></button>)}</div>
    <p className="tx-honest">{HONEST}</p><button className="tx-go" onClick={() => { void go() }}>Split</button>
  </Sheet>
}
function Working({ step, word, part, left, long, stop }: Work & { stop: () => void }) {
  useBack(stop)
  return <div className="ed-work" data-layer="35" role="dialog" aria-label={word}><div className="tx-work">
    <Ring part={part} r={39} /><small>{step}/3</small><b>{word}...</b><button onClick={stop}>Cancel</button><small className="more">{left}</small>{long && <small className="more">{LONG}</small>}
  </div></div>
}
const Ring = ({ part, r }: { part: number; r: number }) => <span className="tx-ring" style={{ width: r * 2 + 4, height: r * 2 + 4 }}><svg width={r * 2 + 4} height={r * 2 + 4} viewBox={`${-r - 2} ${-r - 2} ${r * 2 + 4} ${r * 2 + 4}`}><circle r={r} pathLength="100" /><circle r={r} pathLength="100" className="now" strokeDasharray={`${Math.max(2, part * 100)} 100`} transform="rotate(-90)" /></svg><span className="t">{Math.round(part * 100)}%</span></span>

/** A song that is taken apart. The last ones stay on the phone. */
type Song = { id: string; name: string; seconds: number; source: string; split: number; clips: string[]; bpm: number; key: string }
const songs = () => (shelf.get().extra.splits ?? []) as Song[], keep = (list: Song[]) => shelf.set({ extra: { ...shelf.get().extra, splits: list.slice(0, 5) } })
/** Mute, solo and loudness of the stems, and the loop (seconds of the file). */
const mixer = makeStore<{ song: Song | null; vols: number[]; loop: [number, number] | null }>({ song: null, vols: [], loop: null })
const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
/** The tempo at which most hits fall on a beat or on the half of a beat. */
export function tempoOf(hits: [number, number][]) {
  let best = 0, top = 0
  if (hits.length < 8) return 0
  for (let bpm = 70; bpm < 160; bpm += .25) {
    const pull = (m: number) => { let x = 0, y = 0; for (const [t, s] of hits) { const a = 2 * Math.PI * t * bpm * m / 60, w = Math.min(1, s); x += w * Math.cos(a); y += w * Math.sin(a) } return Math.hypot(x, y) }
    const v = (pull(1) + .7 * pull(2) + .35 * pull(4)) * (1 - Math.abs(Math.log2(bpm / 112)) * .25)
    if (v > top) { top = v; best = bpm }
  }
  return best
}
const mixOf = (song: Song, vols: number[], flags: string[], speed: number, pitch: number): Project => ({ ...emptyProject, tracks: song.clips.map((clip, i) => track(`stem${i}`, names(song.split)[i], META[names(song.split)[i]][0], [{ id: `stem${i}`, start: 0, dur: song.seconds / speed, len: song.seconds, offset: 0, wave: 'silent', clip, speed, transpose: pitch || undefined }], { kind: META[names(song.split)[i]][1], vol: vols[i] ?? .708, muted: flags.includes(`m${i}`), solo: flags.includes(`s${i}`) })) })

/** The parts in a new song. They keep their speed (report b0cc6d58). */
export function songOfParts(tempo: number, tracks: Track[]) {
  newProject(); takeTempo(tempo || project.get().tempo, tracks)
  project.set({ selectedTrack: tracks[0].id })
}
export function Splitter({ close }: SlotProps) {
  const s = tx.use(), m = mixer.use(), song = m.song, live = useRef(0), [work, setWork] = useState<Work>({ step: 2, word: 'Separating', part: s.progress / 100, left: '' })
  const d = deck.use(x => ({ file: x.file, peaks: x.peaks, playing: x.playing, end: x.end, at: x.at })), file = d.file, result = s.page === 'result', options = s.page === 'options', recent = shelf.use(x => (x.extra.splits ?? []) as Song[])
  const stems = names(song?.split ?? s.split), n = stems.length, title = song?.name ?? file?.name ?? 'Song', seconds = song?.seconds ?? 20, here = d.at * s.speed
  usePage(SPLITTING, s.page === 'processing')
  useEffect(() => () => { live.current = -1; mixer.set({ song: null, vols: [], loop: null }) }, [])
  // Every change goes to the player at once.
  useEffect(() => {
    if (!song || !result) return
    deck.set({ loop: s.loop && m.loop ? [m.loop[0] / s.speed, m.loop[1] / s.speed] : null })
    put(mixOf(song, m.vols, s.mutes, s.speed, s.pitch))
    if (s.loop && m.loop && (here < m.loop[0] || here > m.loop[1])) seek(m.loop[0] / s.speed)
  }, [song, result, m.vols, m.loop, s.mutes, s.speed, s.pitch, s.loop])
  const show = (next: Song) => {
    pause(); mixer.set({ song: next, vols: names(next.split).map(() => .708), loop: [0, next.seconds] }); tx.set({ page: 'result', mutes: [], speed: 1, pitch: 0, loop: true, menu: null, split: next.split }); seek(0)
    deck.set({ peaks: null }); engine.peaks(next.source).then(peaks => deck.set({ peaks }), () => {})
  }
  const load = () => { pickFile().then(ok => { if (!ok) return; if ((deck.get().file?.seconds ?? 0) > 15 * 60) return ui.set({ toast: 'The longest song is 15 minutes' }); mixer.set({ song: null }); tx.set({ page: 'options' }) }) }
  const go = async () => {
    const from = song && !file ? { clip: song.source, name: song.name, seconds: song.seconds } : file
    if (!from) return
    const mine = ++live.current, alive = () => live.current === mine
    pause(); setWork({ step: 1, word: 'Importing', part: 0, left: '' }); tx.set({ page: 'processing' })
    try {
      const made = await takeApart(from.clip, { from: 0, to: from.seconds }, s.split, w => alive() && setWork(w), alive)
      const next: Song = { id: freshId(), name: from.name, seconds: made.seconds, source: from.clip, split: s.split, clips: made.clips, bpm: song?.source === from.clip ? song.bpm : 0, key: song?.source === from.clip ? song.key : '' }
      if (!next.bpm) next.bpm = Math.round(tempoOf(await engine.hits(from.clip, 0, Math.min(60, from.seconds)).catch(() => [])))
      if (!next.key) { put(fileSong(from)); const k = await engine.key('tool').catch(() => null); if (k) next.key = `${NOTES[k.root]} ${k.minor ? 'min' : 'maj'}` }
      if (!alive()) return drop(next.clips)
      keep([next, ...songs().filter(x => x.source !== next.source || x.split !== next.split)]); show(next)
    } catch (e) { quiet(e); if (alive()) tx.set({ page: 'options' }) }
  }
  const cancel = () => { live.current++; tx.set({ page: 'options' }) }
  const studio = () => {
    if (!song) return
    const made = mixOf(song, m.vols, s.mutes, s.speed, s.pitch).tracks.map((t): Track => ({ ...t, id: freshId(), regions: t.regions.map((r): Region => ({ ...r, id: freshId() })) }))
    close(); songOfParts(Math.round(song.bpm * s.speed), made)
  }
  /** First which part, then which file. -1 = the whole mix. */
  const [gone, setGone] = useState<Song | null>(null), keepIt = () => setGone(null) // the question before a split song goes
  const [part, setPart] = useState(-1), share = (stem: number) => { setPart(stem); tx.set({ menu: 'formats' }) }
  const flip = (k: string) => tx.set({ mutes: s.mutes.includes(k) ? s.mutes.filter(x => x !== k) : [...s.mutes, k] })
  const fader = (i: number) => (e: Press<HTMLElement>) => {
    const node = e.currentTarget, id = e.pointerId, box = node.getBoundingClientRect(), move = (y: number) => mixer.set({ vols: names(mixer.get().song?.split ?? s.split).map((_, k) => k === i ? Math.min(1, Math.max(0, (box.bottom - y) / box.height)) : mixer.get().vols[k] ?? .708) })
    const from = e.clientY; let on = false
    const go = (q: PointerEvent) => { if (q.pointerId !== id) return; if (!on && Math.abs(q.clientY - from) < 4) return; on = true; move(q.clientY) }, up = (q: PointerEvent) => { if (q.pointerId !== id) return; window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    window.addEventListener('pointermove', go); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  /** On the wave: a tap or a pull moves the playhead. With the loop on, the two edges move. */
  const wave = (e: Press<HTMLElement>) => {
    if (!song) return
    const id = e.pointerId, box = e.currentTarget.getBoundingClientRect(), spot = (x: number) => Math.min(1, Math.max(0, (x - box.left - 2) / (box.width - 4))) * seconds, first = spot(e.clientX), [a, b] = m.loop ?? [0, seconds], near = seconds * 26 / box.width
    const edge = !s.loop ? -1 : Math.abs(first - a) < near && Math.abs(first - a) <= Math.abs(first - b) ? 0 : Math.abs(first - b) < near ? 1 : -1
    const go = (x: number) => { const t = spot(x), now = mixer.get().loop ?? [0, seconds]; if (edge < 0) return seek(t / s.speed); mixer.set({ loop: edge ? [now[0], Math.max(now[0] + .5, t)] : [Math.min(now[1] - .5, t), now[1]] }) }
    if (edge < 0) go(e.clientX)
    const move = (q: PointerEvent) => { if (q.pointerId === id) go(q.clientX) }, up = (q: PointerEvent) => { if (q.pointerId !== id) return; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const bw = n < 4 ? 80 : (370 - (n - 1) * 8) / n, side = 201 - (n * bw + (n - 1) * 8) / 2, [la, lb] = m.loop ?? [0, seconds], X = (t: number) => 18 + t / seconds * 366, bpm = song ? song.bpm : 120, [root, mode] = song?.key.split(' ') ?? [], key = root ? `${NOTES[(NOTES.indexOf(root) + s.pitch + 24) % 12]} ${mode}` : ''
  const pill = (x: number, label: string, icon: P, run: () => void, on?: boolean) => <B x={x} y={674} w={118} h={40} on={on} run={run} style={{ borderRadius: 20, gap: 8, fontSize: 16, background: on ? c('warn', 22) : c('surface-2'), color: on ? c('warn') : undefined }}><Ic n={icon} s={20} />{label}</B>
  const what = { label: 'What is Splitter?', icon: 'help' as const, run: () => ui.set({ toast: 'Splitter takes a song apart into voice and instruments' }) }
  return <div className="tx-screen">
    <Head title="Splitter" onBack={() => { if (s.page === 'processing') cancel(); else if (options && song) tx.set({ page: 'result' }); else close() }} />
    {result && <B x={302} y={28} style={recent.length < 2 ? { opacity: .35, pointerEvents: 'none' } : undefined} label="Recent Songs" run={() => tx.set({ sheet: 'recent' })}><Ic n="recent" /></B>}
    {!options && <B x={350} y={28} label="View More" run={() => tx.set({ menu: 'more' })}><svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg></B>}
    {s.page === '' && <>
      {/* It grows from its middle: large text of the phone stays between the title and the card. */}
      <Para y={111} s={16} h={23} color={c('muted')} style={{ left: 8, right: 8, transform: 'translateY(-50%)' }}>Split any song into high–quality stems. Adjust speed and pitch, loop and more.</Para>
      {/* With own songs under it, the card gets lower on a small phone, and what is in it goes up by half of that. Without them, only a very low phone cuts the card: there the last line stays 16 px above its edge. */}
      <div style={{ '--up': recent.length ? 'calc(var(--short) / 2)' : 'max(0px, var(--short) - 282px)' } as CSSProperties}>
      <ImportCard y={166} h={recent.length ? 'calc(501px - var(--short))' : 565} color={c('link')} accent={c('track-6')} title="Import a Song" sub="" cy={recent.length ? 382 : 413} r={52} run={load} />
      <T center y={recent.length ? 451 : 483} h={27} s={20} w={600} style={{ pointerEvents: 'none', translate: '0 calc(0px - var(--up, 0px))' }}>Import a Song</T>
      <T center y={recent.length ? 486 : 517} h={19} s={14} color={c('text', 55)} style={{ pointerEvents: 'none', translate: '0 calc(0px - var(--up, 0px))' }}>Select any media file up to 15 minutes</T>
      </div>
      {recent.length > 0 && <div className="tx-again"><h3>Recently Imported</h3>{recent.map(x => <button key={x.id} aria-label={`${own(x.name)}, ${SPLITS[x.split][0]}`} onPointerDown={e => hold(e, () => tx.set({ sheet: 'recent' }))} onClick={() => show(x)}>{own(x.name)}</button>)}</div>}
    </>}
    {s.page === 'processing' && <>
      <T center y={88} h={24}>{own(title)}</T>{/* A phone of 360 px cut the names of six tracks at both sides. Its middle stays where one line of 16 px was. */}<Para y={126} s={names(s.split).length > 5 ? 14 : 16} h={18} color={c('muted')} style={{ padding: '0 8px', transform: 'translateY(-50%)' }}>{SPLITS[s.split][1]}</Para>
      {!s.extra && <div className="tx-free"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={c('track-6')} strokeWidth="2"><path d="M12 12c-2-3-4-4-6-4a4 4 0 0 0 0 8c2 0 4-1 6-4s4-4 6-4a4 4 0 0 1 0 8c-2 0-4-1-6-4z" /></svg><b>{'Splits have no limit and no price.\nYour song stays on this phone!'}</b><button aria-label="Close" onClick={() => tx.set({ extra: true })}><Icon name="close" size={18} /></button></div>}
      <div className="tx-low"><Box x={24} y={263} w={354} h={506} className="tx-card" style={{ background: c('link'), borderRadius: 8, overflow: 'hidden' }}>{corners(c('track-6'))}</Box>
      <div className="tx-mid"><svg width="108" height="108" viewBox="-54 -54 108 108" style={{ position: 'absolute', left: 'calc(50% - 54px)', top: 378 }}><circle r="50" fill="none" stroke={c('text', 20)} strokeWidth="4" /><circle r="50" fill="none" stroke={c('text')} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${work.part * 314} 314`} transform="rotate(-90)" style={{ transition: 'stroke-dasharray .3s linear' }} /></svg>
      <T center y={418} h={27} s={24} w={600}>{Math.round(work.part * 100)}%</T>
      <T center y={498} h={19} s={14} color={c('text', 55)}>{work.step}/3</T><T center y={522} h={27} s={20} w={600}>{work.word}...</T>
      <button aria-label="Cancel" onClick={cancel} style={{ position: 'absolute', left: 'calc(50% - 42px)', top: 565, width: 84, height: 39, borderRadius: 20, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>Cancel</button><T center y={636} h={19} s={14} color={c('text', 55)} style={{ translate: '0 calc(0px - var(--tight))' }}>{work.left}</T>{work.long && <Para y={662} s={14} h={19} style={{ left: 'calc(72px - 2 * var(--tight))', right: 'calc(72px - 2 * var(--tight))', translate: '0 calc(0px - var(--tight))' }}>{LONG}</Para>}</div></div>
      {s.tip && <button className="tx-tip down" onClick={() => tx.set({ tip: null })} style={{ position: 'absolute', left: 'calc(50% - 125px)', top: 325, width: 250, textAlign: 'left', ['--ax' as string]: '120px' }}>{s.tip}</button>}
    </>}
    {options && <>
      <T center y={84} h={24} s={18}>{own(title)}</T><T center y={112} color={c('muted')}>Select the number of tracks to split</T>
      <div className="tx-splits plain" style={{ ...at(16, 158, 370), bottom: 166 }}>{SPLITS.map(([t, sub], i) => <button key={t} aria-pressed={s.split === i} onClick={() => tx.set({ split: i })}><span className="t">{t}</span><em>{sub}</em></button>)}</div>
      <div className="tx-low"><B x={28} y={720} w={346} h={46} run={() => { void go() }} style={{ borderRadius: 23, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>Split</B><Para y={778} s={13} h={17} color={c('muted')} style={{ left: 16, right: 16 }}>{HONEST}</Para></div>
    </>}
    {result && <>
      <T center y={104} h={27} s={20} w={600} style={{ maxWidth: '86%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{own(title)}</T>
      {stems.map((name, i) => {
        const x = side + i * (bw + 8), col = `track-${META[name][0]}`, half = (bw - 1) / 2, vol = m.vols[i] ?? .708, solo = s.mutes.some(k => k[0] === 's'), off = s.mutes.includes(`m${i}`) || solo && !s.mutes.includes(`s${i}`)
        return <div key={name}>
          <div role="slider" aria-label={`${name} volume`} aria-valuenow={Math.round(vol * 100)} onPointerDown={fader(i)} style={{ ...at(x, 155, bw), height: 'calc(367px - var(--short))', touchAction: 'none', borderRadius: 8, overflow: 'hidden', background: c(col, 28, '--bg') }}><i style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${vol * 100}%`, background: c(col, off ? 30 : 70, '--bg'), borderTop: `2px solid ${c(col)}` }} />
            <span style={{ position: 'absolute', left: 'calc(50% - 12px)', bottom: 43 }}><Ic n={META[name][2]} /></span><span className="t" style={{ position: 'absolute', left: 2, right: 2, bottom: 16, width: 'auto', textAlign: 'center', fontSize: n > 4 ? 10 : 14, lineHeight: '19px', fontWeight: 620, overflow: 'hidden' }}>{name}</span></div>
          <div className="tx-low">{['M', 'S'].map((k, j) => { const id = k.toLowerCase() + i, on = s.mutes.includes(id); return <B key={k} x={x + j * (half + 1)} y={530} w={half} h={32} on={on} label={`${j ? 'Solo' : 'Mute'} ${name}`} run={() => flip(id)} style={{ fontSize: 14, background: on ? c('text') : c(col, 60, '--bg'), color: on ? c('ink') : undefined, borderRadius: j ? '0 4px 4px 0' : '4px 0 0 4px' }}>{k}</B> })}</div>
        </div>
      })}
      <div className="tx-low">
      {song ? <Peaks x={18} y={590} w={366} h={53} values={d.peaks?.values ?? null} color={s.loop ? '#be9d57' : c('tick-bar')} bg={s.loop ? c('warn', 50, 'black') : c('surface-1')} /> : <Wave x={18} y={590} w={366} h={53} color={s.loop ? '#be9d57' : c('tick-bar')} bg={s.loop ? c('warn', 50, 'black') : c('surface-1')} />}
      {s.loop && la > 0 && <Box x={18} y={590} w={X(la) - 18} h={53} style={{ background: c('bg', 70) }} />}{s.loop && lb < seconds && <Box x={X(lb)} y={590} w={384 - X(lb)} h={53} style={{ background: c('bg', 70) }} />}
      {(s.loop ? [X(la) - 2, X(lb)] : [16, 384]).map((x, i) => <Box key={i} x={x} y={588} w={s.loop ? 3 : 2} h={57} style={{ background: s.loop ? c('warn') : c('tick') }}>{s.loop && <><i className="tx-dot" style={{ top: -1 }} /><i className="tx-dot" style={{ bottom: -1 }} /></>}</Box>)}
      {song && <Box x={X(Math.min(seconds, here)) - 1} y={588} w={2} h={57} style={{ background: c('text') }} />}
      <div role="slider" aria-label="Song position" aria-valuenow={Math.round(here)} onPointerDown={wave} style={{ ...at(16, 584, 370, 65), touchAction: 'none' }} />
      <T x={16} y={650} h={16} s={12} color={c('muted')}>{clockText(d.at)}</T><T x={353} y={650} h={16} s={12} color={c('muted')}>{song ? clockText(d.end) : '00:20'}</T>
      {pill(16, `${s.speed.toFixed(2)} x`, 'stopwatch', () => tx.set({ sheet: 'speed' }))}
      {pill(142, 'Loop', 'loop', () => { if (!s.loop && !m.loop) mixer.set({ loop: [0, seconds] }); tx.set({ loop: !s.loop }) }, s.loop)}
      {pill(268, `${s.pitch} st`, 'updown', () => tx.set({ sheet: 'pitch' }))}
      <T x={45} y={718} h={16} s={12} color={c('muted')}>{bpm ? `${Math.round(bpm * s.speed)} BPM` : '—'}</T><T x={key ? 311 : 323} y={718} h={16} s={12} color={c('muted')}>{key || '—'}</T>
      <B x={24} y={766} label="Open in Studio" run={studio}><Ic n="tracks" /></B>
      <B x={117} y={766} label="Previous" run={() => seek((s.loop ? la : 0) / s.speed)}><Tri d={PREV} /></B>
      <B x={177} y={766} label={d.playing ? 'Pause' : 'Play'} run={() => song && toggle()} style={{ borderRadius: 24, background: c('text'), color: c('ink') }}><Tri d={d.playing ? PAUSE : undefined} /></B>
      <B x={237} y={766} label="Next" run={() => seek(Math.min(d.end, d.at + 10))}><Tri d={NEXT} /></B>
      <B x={330} y={766} label="Download" run={() => tx.set({ menu: 'stems' })}><Ic n="download" /></B>
      </div>
    </>}
    {s.menu === 'stems' && <div className="tx-low" style={{ zIndex: 6, height: 'auto', bottom: 0 }}><Pop x={196} y={766 - 48 * (n + 1) - 12} w={190} items={[...stems.map((label, i) => ({ label, run: () => share(i) })), { label: 'Whole mix', run: () => share(-1) }]} /></div>}
    {s.menu === 'formats' && <div className="tx-low" style={{ zIndex: 6, height: 'auto', bottom: 0 }}><Pop x={150} y={766 - 48 * 5 - 12} w={236} items={exportItems(f => { void shareFile(part < 0 ? title : `${title} (${stems[part]})`, f, part < 0 ? undefined : `stem${part}`) }, songEnd(source()))} /></div>}
    {s.menu === 'more' && (result
      ? <Pop x={156} y={76} w={230} right items={[{ label: 'Reset all tracks', icon: 'refresh', run: () => { mixer.set({ vols: stems.map(() => .708), loop: [0, seconds] }); tx.set({ mutes: [], speed: 1, pitch: 0, loop: true }) } }, { label: 'Import new song', icon: 'plus', run: load }, { label: 'Share', icon: 'share', run: () => share(-1) }, what, { label: 'Change instruments', icon: 'music', dot: true, run: () => { pause(); tx.set({ page: 'options' }) } }]} />
      : <Pop x={143} y={76} w={243} right items={[what]} />)}
    {s.sheet === 'recent' && <Sheet top={874 - 100 - Math.max(1, recent.length) * 64} onClose={() => tx.set({ sheet: null })}><span className="sheet-title" style={{ top: 14 }}>Recent Songs</span>
      <div className="tx-recent">{recent.map(x => <div key={x.id} role="button" aria-label={own(x.name)} onClick={() => { tx.set({ sheet: null }); show(x) }}><span className="t">{own(x.name)}<small>{`${SPLITS[x.split][0]} • ${clockText(x.seconds)}`}</small></span><button aria-label={`Delete ${own(x.name)}`} onClick={e => { e.stopPropagation(); setGone(x) }}><Icon name="trash" size={20} /></button></div>)}</div></Sheet>}
    {gone && <Ask title={`Delete “${own(gone.name)}”?`} text="You won’t be able to undo this action." onClose={keepIt} buttons={[['Cancel', keepIt], ['Delete', () => { keepIt(); keep(recent.filter(y => y.id !== gone.id)); if (recent.length === 1) tx.set({ sheet: null }) }, true]]} />}
    {(s.sheet === 'speed' || s.sheet === 'pitch') && <Sheet top={655} onClose={() => tx.set({ sheet: null })}>
      {(() => {
        const speed = s.sheet === 'speed'
        const by = (d: number) => { const next = speed ? Math.min(2, Math.max(.25, Math.round((s.speed + d * .05) * 100) / 100)) : 0; tx.set(speed ? { speed: next } : { pitch: Math.min(12, Math.max(-12, s.pitch + d)) }); if (speed) retime(s.speed / next) }
        return <>
          <T center y={28} h={24} s={18} w={600}>{speed ? 'Speed' : 'Pitch'}</T>
          {speed && !!bpm && <T x={328} y={30} h={19} s={14} color={c('muted')}>{Math.round(bpm * s.speed)} BPM</T>}
          <B x={8} y={72} label="-" run={() => by(-1)}><Ic n="close" s={0} /><svg width="26" height="26" stroke="currentColor" strokeWidth="2"><path d="M1 13h24" /></svg></B>
          <T center y={76} h={41} s={32}>{speed ? `${s.speed.toFixed(2)} x` : `${s.pitch} st`}</T>
          <B x={346} y={72} label="+" run={() => by(1)}><svg width="26" height="26" stroke="currentColor" strokeWidth="2"><path d="M1 13h24M13 1v24" /></svg></B>
          <B x={173} y={120} w={56} run={() => { if (speed) retime(s.speed); tx.set(speed ? { speed: 1 } : { pitch: 0 }) }} style={{ position: 'absolute', left: 'calc(50% - 28px)', color: c('faint'), fontSize: 16 }}>Reset</B>
        </>
      })()}
    </Sheet>}
  </div>
}
