import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, Slider } from '../../ui'
import { still, useBack } from '../../feel'
import { newProject, saveProject } from '../../keep'
import { edit, freshId, nextColor, project, shelf, songEnd, ui } from '../../store'
import { engine, source } from '../../engine'
import { deck, fileSong, load, pause, put, retime, seek, shareFile, toggle } from './deck'
import { exportItems } from '../../formats'
import { idea, GENRE_NAMES, styleTempo } from './ideas'
import type { SlotProps } from '../../routes'
import { at, B, Box, c, Head, Ic, least, NEXT, Para, PAUSE, pc, Peaks, Pop, PREV, T, Tri, tx, Wave, type P } from './parts'
import { own } from '../../lang'

// 43 white keys from C to C, as BandLab. Each note has its bar above its key: the loudest one is as high as the field, 40 dB less is nothing.
const WHITE = 402 / 43, places = Array.from({ length: 73 }, (_, i) => { const k = i % 12, white = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][k], black = [1, 3, 6, 8, 10].includes(k); return { black, x: (Math.floor(i / 12) * 7 + white + (black ? 1 : .5)) * WHITE } })
const Keys = ({ tones }: { tones: number[] }) => {
  const top = Math.max(-50, ...tones), high = (i: number) => Math.max(0, ((tones[i] ?? -99) - top) / 40 + 1)
  // A key shines when its note stands out: louder than both neighbors and near the loudest one.
  const on = (i: number) => high(i) > .6 && high(i) >= high(i - 1) && high(i) > high(i + 1), fill = (i: number, plain: string) => on(i) ? c('link') : plain
  return <svg style={at(0, 138, 402, 68)} viewBox="0 0 402 68" preserveAspectRatio="none">
    {places.map(({ x }, i) => <rect key={i} x={x - 2} width="4" y={36 - high(i) * 34} height={high(i) * 34} fill={on(i) ? c('link') : c('text', 75)} />)}
    {places.map(({ black, x }, i) => !black && <rect key={i} x={x - WHITE / 2 + .5} width={WHITE - 1} y="38" height="30" fill={fill(i, c('text'))} />)}
    {places.map(({ black, x }, i) => black && <rect key={i} x={x - 3.1} width="6.2" y="38" height="18.7" fill={fill(i, c('ink'))} stroke={c('ink')} />)}
  </svg>
}
/** The notes at the place of the sound, 20 times each second. */
function useTones(clip: string | undefined, at: number, semis: number) {
  const [tones, set] = useState<number[]>([]), [turn, next] = useState(0), asked = useRef(''), busy = useRef(false), key = `${clip} ${at} ${semis}`
  useEffect(() => {
    if (!clip || busy.current || asked.current === key) return
    busy.current = true; asked.current = key
    engine.tones(clip, at, semis).then(set, () => {}).finally(() => setTimeout(() => { busy.current = false; next(n => n + 1) }, 50))
  }, [key, turn])
  return clip ? tones : []
}

export function Stretch({ close }: SlotProps) {
  const s = tx.use()
  const step = (v: number, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round((v + d) * 100) / 100))
  const d = deck.use(x => ({ file: x.file, peaks: x.peaks, playing: x.playing, held: x.held, end: x.end, at: x.at, busy: x.importing, part: x.part })), f = d.file, ab = useRef<Record<string, number>>({}), marks = useRef<number[]>([])
  // Places are seconds of the file. They stay on their sound when the speed changes.
  const here = d.at * s.speed, looped = s.marks.includes('Loop')
  const song = () => fileSong(f!, { speed: s.speed, transpose: s.pitch || undefined })
  useEffect(() => {
    if (!f) return
    const a = ab.current.A ?? 0, b = ab.current.B ?? f.seconds
    deck.set({ loop: looped && b > a + .05 ? [a / s.speed, b / s.speed] : null })
    put(song())
    if (looped && b > a + .05 && (here > b || here < a)) seek(a / s.speed)
  }, [f, s.speed, s.pitch, s.marks])
  // The intro opens by itself until the person ticks "Don't show again". "Reset tooltips" brings it back.
  const quiet = (on: boolean) => shelf.set({ extra: { ...shelf.get().extra, stretch: on } }), intro = () => tx.set({ sheet: 'intro', check: !!shelf.get().extra.stretch }), known = () => { quiet(s.check); tx.set({ sheet: null }) }
  useEffect(() => { if (!still() && !shelf.get().extra.stretch) intro() }, [])
  const speed = (by: number) => { const next = step(s.speed, by, .25, 2); if (next === s.speed) return; tx.set({ speed: next }); if (f) retime(s.speed / next) }
  const open = () => { load().then(ok => { if (ok) { ab.current = {}; marks.current = []; tx.set({ marks: [], speed: 1, pitch: 0 }) } }) }
  const mark = (k: string) => {
    if (!f) return void ui.set({ toast: 'Import a song first' })
    if (k === 'Marker') { const old = marks.current.findIndex(m => Math.abs(m - here) < .15); if (old >= 0) marks.current.splice(old, 1); else marks.current.push(here); return tx.set({ marks: [...s.marks] }) }
    if (k !== 'Loop') { if (s.marks.includes(k)) delete ab.current[k]; else ab.current[k] = here }
    tx.set({ marks: s.marks.includes(k) ? s.marks.filter(m => m !== k) : [...s.marks, k] })
  }
  const VIEW = 8, x = (t: number) => 201 + (t - here) / VIEW * 402
  // The sound goes with the finger, and it stands still under a finger that rests.
  const scrub = (e: React.PointerEvent) => {
    if (!f || !e.isPrimary) return
    const from = here, was = d.playing, x0 = e.clientX
    if (was) pause()
    deck.set({ held: true }); engine.hand(from, { clip: f.clip, semis: s.pitch })
    const move = (m: PointerEvent) => { if (!m.isPrimary || !deck.get().held) return; const t = Math.max(0, Math.min(f.seconds, from - (m.clientX - x0) / 402 * VIEW)); seek(t / s.speed); engine.hand(t) }
    const up = (m: PointerEvent) => { if (!m.isPrimary) return; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (!deck.get().held) return; deck.set({ held: false }); engine.preview(null); if (was && !deck.get().playing) toggle() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const tones = useTones(f && (d.playing || d.held) ? f.clip : undefined, here, s.pitch)
  const studio = () => {
    if (!f) return void ui.set({ toast: 'Import a song first' })
    const made = song().tracks[0], speedNow = s.speed
    close(); newProject()
    edit({ tracks: [{ ...made, id: freshId(), color: nextColor(), regions: made.regions.map(r => ({ ...r, id: freshId(), speed: speedNow })) }] })
    project.set({ selectedTrack: project.get().tracks[0].id })
  }
  const small = (x: number, y: number, label: string, run: () => void, child: React.ReactNode, on?: boolean) => <B x={x} y={y} w={44} h={40} label={label} on={on} run={run}>{child}</B>
  // A short phone: the wave gets lower, so that speed and pitch stay on the screen.
  const cut = 'max(0px, var(--short) - 80px)', low = (h: number) => `calc(${h}px - ${cut})`
  return <div className="tx-screen">
    <Head title="AudioStretch" onBack={close} />
    <B x={350} y={28} label="View More" run={() => tx.set({ menu: 'more' })}><svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg></B>
    <B x={16} y={88} w={40} h={40} label="Import File" run={open}><svg width="20" height="20" stroke="currentColor" strokeWidth="2"><path d="M1 10h18M10 1v18" /></svg></B>
    <T x={68} y={99} h={18} s={14} w={620} style={{ maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.busy ? 'Importing...' : (f && own(f.name)) ?? (still() ? 'beat120' : 'Import a song')}</T>
    <B x={306} y={84} label="Share" run={() => f ? tx.set({ menu: 'formats' }) : ui.set({ toast: 'Import a song first' })}><Ic n="download" /></B><B x={354} y={84} label="Open in Studio" run={studio}><Ic n="tracks" /></B>
    <Box x={0} y={136} w={402} h={1} style={{ background: c('line-strong') }} />
    {d.busy && <Box x={0} y={134} w={402 * d.part} h={3} style={{ background: c('text'), transition: 'width .1s linear' }} />}
    <Keys tones={tones} />
    <T center y={211} h={19} s={16}>{`${String(Math.floor(here / 60)).padStart(2, '0')}:${(here % 60).toFixed(3).padStart(6, '0')}`}</T>
    <Box x={0} y={253} w={402} h={low(283)} style={{ background: c('surface-1') }} />
    {f ? <Peaks x={0} y={300} w={402} h={low(232)} values={d.peaks?.values ?? null} from={(here - VIEW / 2) / f.seconds} to={(here + VIEW / 2) / f.seconds} color={c('text', 75)} /> : still() && <Wave x={201} y={300} w={201} h={232} color={c('text', 75)} spikes={16} decay />}
    {f && looped && <Box x={Math.max(0, x(ab.current.A ?? 0))} y={258} w={Math.max(0, Math.min(402, x(ab.current.B ?? f.seconds)) - Math.max(0, x(ab.current.A ?? 0)))} h={low(278)} style={{ background: c('link', 18) }} />}
    {f && marks.current.map(m => x(m) > 0 && x(m) < 402 && <Box key={m} x={x(m)} y={258} w={1} h={low(278)} style={{ background: c('warn') }} />)}
    <div aria-label="Song" onPointerDown={scrub} style={{ ...at(0, 253, 402, low(283)), touchAction: 'none' }} />
    <Box x={200} y={258} w={2} h={low(278)} style={{ background: c('danger'), pointerEvents: 'none' }} />
    {['A', 'B'].map((k, i) => f ? s.marks.includes(k) && <T key={k} x={Math.max(0, Math.min(388, x(ab.current[k]) - (i ? 0 : 14)))} y={238} h={16} s={11} style={{ background: c('link'), padding: '0 4px', borderRadius: 2 }}>{k}</T> : still() && k === 'A' ? <T key={k} x={186 + i * 60} y={238} h={16} s={11} style={{ background: c('link'), padding: '0 4px', borderRadius: 2 }}>{k}</T> : null)}
    <div style={{ position: 'absolute', left: 0, right: 0, height: 0, top: `calc(0px - ${cut})` }}>
    {f ? <Peaks x={4} y={542} w={394} h={29} values={d.peaks?.values ?? null} color={c('tick-bar')} bg={c('surface-1')} /> : still() && <Wave x={4} y={542} w={394} h={29} color={c('tick-bar')} bg={c('surface-1')} />}
    <div role="slider" aria-label="Position" aria-valuenow={Math.round(f ? here / f.seconds * 100 : 0)} onPointerDown={e => { if (!f) return; const r = e.currentTarget.getBoundingClientRect(), go = (px: number) => seek(Math.max(0, Math.min(1, (px - r.left) / r.width)) * f.seconds / s.speed), m = (v: PointerEvent) => go(v.clientX); go(e.clientX); window.addEventListener('pointermove', m); window.addEventListener('pointerup', () => window.removeEventListener('pointermove', m), { once: true }) }} style={{ ...at(4, 536, 394, 41), touchAction: 'none' }} />
    <Box x={f ? 4 + here / f.seconds * 392 : 14} y={537} w={2} h={39} style={{ background: c('danger') }} />
    {([['Marker', 9, <Ic key="m" n="marker" />], ['A', 105, 'A'], ['Loop', 201, <Ic key="l" n="swap" />], ['B', 298, 'B']] as const).map(([label, x, child]) =>
      <B key={label} x={x + 10} y={585} w={label === 'B' ? 85 : 95} label={label === 'Marker' ? 'Marker' : label} on={s.marks.includes(label)} run={() => mark(label)} style={{ background: s.marks.includes(label) ? c('surface-3') : c('surface-2'), fontSize: 16 }}>{child}</B>)}
    <B x={105} y={642} label="Fast rewind" run={() => seek(Math.max(0, here - 5) / s.speed)}><Tri d={PREV} /></B>
    <B x={177} y={642} label={d.playing ? 'Pause' : 'Play'} run={() => f ? toggle() : open()}><Tri d={d.playing || s.playing ? PAUSE : undefined} /></B>
    <B x={249} y={642} label="Fast forward" run={() => f && seek(Math.min(f.seconds, here + 5) / s.speed)}><Tri d={NEXT} /></B>
    {[27, 207].map(x => <Box key={x} x={x} y={702} w={168} h={40} style={{ background: c('surface-2'), borderRadius: 20 }} />)}
    {small(31, 702, 'Slower', () => speed(-.05), <svg width="20" height="20" stroke="currentColor" strokeWidth="2"><path d="M1 10h18" /></svg>)}
    <T center y={711} w={620} style={{ left: pc(111) }}>{s.speed.toFixed(2)} x</T>
    {small(147, 702, 'Faster', () => speed(.05), <svg width="20" height="20" stroke="currentColor" strokeWidth="2"><path d="M1 10h18M10 1v18" /></svg>)}
    {small(211, 702, 'Flat', () => tx.set({ pitch: step(s.pitch, -1, -12, 12) }), <span style={{ fontSize: 24 }}>♭</span>)}
    <T center y={711} w={620} style={{ left: pc(291) }}>{s.pitch.toFixed(2)} st</T>
    {small(327, 702, 'Sharp', () => tx.set({ pitch: step(s.pitch, 1, -12, 12) }), <span style={{ fontSize: 24 }}>♯</span>)}
    <T center y={746} h={16} s={12} color={c('muted')} style={{ left: pc(111) }}>SPEED</T><T center y={746} h={16} s={12} color={c('muted')} style={{ left: pc(291) }}>PITCH</T>
    </div>
    {s.menu === 'formats' && f && <Pop x={118} y={132} w={236} items={exportItems(format => { void shareFile(f.name, format) }, songEnd(source()))} />}
    {s.menu === 'more' && <Pop x={157} y={76} w={229} items={[{ label: 'Import new song', icon: 'plus', run: open }, { label: 'Settings', icon: 'hex' }, { label: 'Reset tooltips', icon: 'reset', run: () => { quiet(false); ui.set({ toast: 'The introduction shows again next time' }) } }, { label: 'What is AudioStretch?', icon: 'help', run: intro }]} />}
    {s.sheet === 'intro' && <Sheet top={252} onClose={known}>
      {/* It grows from its middle: large text of the phone stays between the edge and the picture. */}
      <Para y={72} s={20} h={28} style={{ fontWeight: 600, transform: 'translateY(-50%)' }}>Transcribe and learn any song with AudioStretch</Para>
      <Box x={32} y={115} w={338} h={179} style={{ background: c('link'), clipPath: 'polygon(0 11%,100% 0,93% 100%,3% 100%)' }} />
      <Box x={68} y={154} w={265} h={140} style={{ background: c('bg'), borderRadius: '16px 16px 0 0' }} />
      <T center y={165} h={19} s={14}>AudioStretch</T>
      <Wave x={68} y={198} w={265} h={24} color={c('text')} /><Wave x={200} y={270} w={133} h={24} color={c('tick-bar')} />
      <Para y={310} h={24} s={16} style={{ left: 8, right: 8, maxHeight: 148, overflowY: 'auto' }}>Use AudioStretch to speed up or slow down any audio or video file without changing the pitch. Add markers for easy reference. Live-scrub audio or even freeze it at zero speed to work out tricky passages. Identify any note with the spectrum keyboard.</Para>
      <button role="checkbox" aria-checked={s.check} aria-label="Don’t show again" onClick={() => tx.set({ check: !s.check })} style={at(16, 462, 48, 48)}><i style={{ width: 16, height: 16, borderRadius: 3, border: `1px solid ${c('tick')}`, background: s.check ? c('link') : c('surface-2') }} /></button>
      <T x={60} y={477} h={19} s={14}>Don’t show again</T>
      <B x={32} y={519} w={338} run={known} style={{ borderRadius: 24, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>Get Started</B>
    </Sheet>}
  </div>
}

const GENRES: [string, P, number, number, number][] = [['Acoustic Pop', 'fork', 66, 182, 147], ['Ambient', 'head', 221, 182, 116], ['Drift Phonk', 'tracks', 72, 228, 137], ['Hip Hop', 'record', 217, 228, 113], ['House', 'globe', 59, 274, 99], ['Latin', 'clave', 166, 274, 90], ['Lofi', 'copy', 264, 274, 79], ['Pop', 'marker', 45, 321, 81], ['R&B', 'music', 134, 321, 83], ['Retrowave', 'snare', 225, 321, 132], ['Trap', 'hat', 97, 367, 85], ['Random', 'spark', 190, 367, 115]]
const glow = (col: string, y: number) => `radial-gradient(ellipse 60% 26% at 50% ${y}px, color-mix(in srgb, var(--${col}) 55%, transparent), transparent)`
export function SongStarter({ close }: SlotProps) {
  const s = tx.use()
  useEffect(() => {
    if (s.page !== 'generating' || !s.live) return
    const t = setTimeout(() => { tx.set({ page: 'result', part: 1 }); if (!deck.get().playing) toggle() }, 1500)
    return () => clearTimeout(t)
  }, [s.page, s.live])
  const seed = useRef(Math.floor(Math.random() * 1e6)), d = deck.use(x => ({ playing: x.playing, end: x.end, at: Math.round(x.at * 5) / 5 })), playing = still() ? s.playing : d.playing
  const song = useMemo(() => still() ? null : idea(s.genre, seed.current + s.part, s.mood, s.pitch, s.tempo), [s.genre, s.part, s.mood, s.pitch, s.tempo, s.step])
  useEffect(() => { if (song && s.page === 'result') put(song) }, [song, s.page])
  const generate = () => { pause(); seed.current += 17; const genre = s.genre === 'Random' ? GENRE_NAMES[Math.floor(Math.random() * GENRE_NAMES.length)] : s.genre; deck.set({ at: 0 }); tx.set({ page: 'generating', live: true, genre, tempo: styleTempo(genre), step: s.step + 1 }) }
  const studio = () => { if (!song) return; const made = song; close(); newProject(); project.set({ tempo: made.tempo, key: made.key }); edit({ tracks: made.tracks }); project.set({ selectedTrack: made.tracks[0].id }) }
  const time = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, part = still() || !d.end ? .35 : d.at / d.end
  const result = s.page === 'result'
  const round = (x: number, label: string, child: React.ReactNode, on: boolean, run: () => void) => <B x={x} y={682} label={label} on={on} run={run} style={{ borderRadius: 24, background: on ? c('text') : c('text', 16), color: on ? c('ink') : undefined, fontSize: 16, fontWeight: 600 }}>{child}</B>
  return <div className={result ? "tx-screen tx-full" : "tx-screen"} style={{ backgroundImage: s.page === '' ? glow('track-1', 270) : s.page === 'generating' ? glow('track-1', 390) : `linear-gradient(var(--track-7) -40%, var(--bg) 75%)` }}>
    <Head title="SongStarter" back={result} onBack={result ? () => { pause(); tx.set({ page: '' }) } : close} />
    {s.page === '' && <>
      <T center y={120} h={34} s={24} w={600}>Jumpstart your next hit</T>
      {GENRES.map(([name, icon, x, y, w]) => <button key={name} aria-label={name} aria-pressed={s.genre === name} onClick={() => tx.set({ genre: name })} style={{ position: 'absolute', left: `calc(50% + ${x - 201}px)`, top: y + 4, width: w, height: 39 }}>
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: '100%', borderRadius: 6, fontSize: 16, background: s.genre === name ? c('text') : c('text', 14), color: s.genre === name ? c('ink') : undefined }}><Ic n={icon} s={20} />{name}</span></button>)}
      <button onClick={generate} style={{ position: 'absolute', left: 'calc(50% - 70px)', top: 466, width: 140, height: 48, borderRadius: 24, background: c('text'), color: c('ink'), gap: 10, fontSize: 16, fontWeight: 600 }}><Ic n="spark" s={22} />Generate</button>
    </>}
    {s.page === 'generating' && <>
      <svg width="124" height="124" viewBox="-62 -62 124 124" style={{ position: 'absolute', left: 'calc(50% - 62px)', top: 330 }}><circle r="59" fill="none" stroke={c('line-strong')} strokeWidth="4" /><circle r="59" fill="none" stroke={c('text')} strokeWidth="4" strokeDasharray="280 371" transform="rotate(100)" /></svg>
      <div style={{ position: 'absolute', left: 'calc(50% - 16px)', top: 376 }}><Ic n="music" s={32} /></div>
      <T center y={467}>Generating your sound...</T>
    </>}
    {result && <>
      <B x={16} y={83} w={150} label="Genre" run={() => { pause(); tx.set({ page: '' }) }} />
      <T x={16} y={98} h={19} s={14} color={c('muted')} style={{ pointerEvents: 'none' }}>Genre:</T>
      <T x={68} y={98} h={19} s={14} w={620} style={{ pointerEvents: 'none' }}><span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{s.genre}<Ic n="down" s={16} w={2} /></span></T>
      <B x={243} y={88} w={143} h={38} run={generate} style={{ borderRadius: 19, background: c('track-7', 30), color: c('track-7'), gap: 8, fontSize: 16, fontWeight: 600 }}><Ic n="spark" s={20} />Regenerate</B>
      <Box x={72} y={266} w={258} h="clamp(80px, 355px - var(--short), 234px)" style={{ left: `calc(50% - ${least(258)} / 2)`, width: least(258), background: 'linear-gradient(135deg, var(--track-7), var(--pink) 60%, var(--track-3))', borderRadius: '42% 30% 12% 12%' }} />
      <div className="tx-low"><Box x={16} y={641} w={370} h={2} style={{ background: c('line-strong') }} /><Box x={16} y={641} w={370 * part} h={2} style={{ background: c('text') }} /><Box x={10 + 370 * part} y={636} w={12} h={12} style={{ borderRadius: 6, background: c('text') }} />
      <T x={16} y={658} h={16} s={12} color={c('muted')}>{still() ? '0:10' : time(d.at)}</T><T x={360} y={658} h={16} s={12} color={c('muted')}>{still() ? '0:28' : time(d.end)}</T>
      {[1, 2, 3].map((p, i) => <div key={p}>{round(16 + i * 64, s.part === p && playing ? 'Pause' : String(p), s.part === p ? <Tri d={playing ? PAUSE : undefined} /> : p, s.part === p, () => { if (s.part !== p) { tx.set({ part: p }); seek(0) } if (s.part === p || !playing) toggle() })}</div>)}
      {round(338, 'Settings', <Ic n="sort" />, false, () => tx.set({ sheet: 'mixer' }))}
      <B x={16} y={778} label="Save as Project" run={() => { studio(); saveProject(`${s.genre} Idea`).then(() => ui.set({ toast: 'Project saved' })) }} style={{ borderRadius: 24, background: c('text', 16) }}><Ic n="plusDoc" /></B>
      <B x={72} y={778} w={314} run={studio} style={{ borderRadius: 24, background: c('text'), color: c('ink'), gap: 10, fontSize: 16, fontWeight: 600 }}><Ic n="tracks" />Edit in Studio</B></div>
    </>}
    {s.sheet === 'mixer' && <Sheet top={537} onClose={() => tx.set({ sheet: null })}>
      <T center y={25} w={620}>Settings</T>
      <B x={342} y={12} run={() => tx.set({ mood: 'Bright', pitch: 0, tempo: styleTempo(s.genre) })} style={{ color: c('faint'), fontSize: 16 }}>Reset</B>
      <Box x={0} y={60} w={402} h={1} style={{ background: c('line-strong') }} />
      {([['Bright', 'sun'], ['Chill', 'chill'], ['Moody', 'moon']] as const).map(([m, i], k) => <B key={m} x={16 + k * 126} y={85} w={118} h={56} on={s.mood === m} run={() => tx.set({ mood: m })} style={{ flexDirection: 'column', borderRadius: 8, fontSize: 14, background: s.mood === m ? c('text') : c('surface-2'), color: s.mood === m ? c('ink') : undefined }}><Ic n={i} s={20} />{m}</B>)}
      <Box x={16} y={149} w={370} h={60} style={{ background: c('surface-2'), borderRadius: 8 }} />
      <B x={16} y={149} w={70} h={60} label="-" run={() => tx.set({ pitch: Math.max(-6, s.pitch - 1) })} style={{ borderRight: `1px solid ${c('line-strong')}`, fontSize: 28 }}>−</B>
      <B x={316} y={149} w={70} h={60} label="+" run={() => tx.set({ pitch: Math.min(6, s.pitch + 1) })} style={{ borderLeft: `1px solid ${c('line-strong')}`, fontSize: 28 }}>+</B>
      <T center y={160} h={15} s={12} w={620} color={c('muted')}>PITCH</T>
      <T center y={179} h={19} s={14}>{s.pitch} st <span style={{ color: c('muted'), fontSize: 12 }}>{song ? song.key.replace(' Minor', ' min').replace(' Major', ' maj') : 'D min'}</span></T>
      <T x={16} y={241} h={16} s={12} w={600}>TEMPO</T>
      <T x={315} y={232} h={31} s={14} style={{ background: c('surface-2'), padding: '0 9px', borderRadius: 4 }}>{s.tempo} <span style={{ color: c('muted') }}>bpm</span></T>
      <div className="tx-range" style={at(16, 272, 370, 24)}><Slider label="Tempo" value={(s.tempo - 60) / 120} onChange={v => tx.set({ tempo: Math.round(60 + v * 120) })} /></div>
    </Sheet>}
  </div>
}

export function Welcome({ close }: SlotProps) {
  return <Sheet top={491} onClose={close}>
    <svg width="54" height="48" viewBox="0 0 54 48" fill={c('brand')} style={{ position: 'absolute', left: 'calc(50% - 27px)', top: 68 }}><path d="M0 0h54v6H0zM0 21h26v6H0zM32 21h22v6H32zM0 42h54v6H0z" /></svg>
    <T center y={148} h={34} s={28} w={600}>Welcome to Studio</T>
    <Para y={190} s={16} h={23} color={c('muted')}>{'Would you like to learn the basics of Studio? It\nonly takes a minute.'}</Para>
    <B x={24} y={260} w={354} h={38} run={() => ui.set({ slot: 'helpPage', panel: 'Getting Started' })} style={{ borderRadius: 19, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>Learn The Basics</B>
    <B x={24} y={306} w={354} run={close} style={{ fontSize: 16, fontWeight: 600 }}>Skip Tutorial</B>
  </Sheet>
}

const HELP: Record<string, [string, string][]> = {
  'Getting Started': [
    ['1. Make a track', 'Tap the + on the left. Choose Voice/Audio to sing, or an instrument to play with your fingers.'],
    ['2. Record', 'Tap the red button. Tap it again to stop. With Count In in the Settings, one or two bars play first.'],
    ['3. Hear it', 'Tap Play. The arrow button goes back to the place where you tapped Play, then to the start. Drag the ruler to go to another place.'],
    ['4. Make it sound good', 'Tap "+FX" on a track for effects. On a voice track, AutoPitch puts wrong notes in tune.'],
    ['5. Move the parts', 'Tap a region to choose it. Drag it to move it. Drag an end to make it shorter. The small bar has more tools.'],
    ['6. Save and share', 'Tap the cloud at the top right. Save keeps the project in your Library. For a sound file, open the project in the Library and tap the download arrow.'],
  ],
  'Quick Tips': [
    ['Use wired headphones', 'Then the microphone does not record the other tracks, and you can hear yourself with Monitoring.'],
    ['Late recordings?', 'Do the latency test in Settings, "Latency Fix". Then your recordings start at the right time.'],
    ['More than one try', 'Record again over the same part, or turn the cycle on. All tries stay as takes. Choose the best one.'],
    ['Choose many regions', 'Tap a region, then hold other regions. Move, copy or delete them together.'],
    ['Pinch', 'Two fingers make the time wider or narrower.'],
    ['Record on a sampler pad', 'Tap an empty pad, then hold the microphone. Pull up to close the lock.'],
    ['Undo', 'Undo takes back changes of tracks, regions, tempo and key. A wrong tap is no problem.'],
  ],
  // What the presets do with the mix (edit/master-sound.ts).
  Mastering: [
    ['What is mastering?', 'It is the last step of a song. It sets the lows, the highs, the width and the loudness of the whole mix.'],
    ['Universal', 'A little more highs and a light compression.'],
    ['Fire', 'Much more deep bass, less mids and a narrower stereo picture. Very loud at Heavy.'],
    ['Clarity', 'Less bass and mids, and more highs.'],
    ['Tape', 'More mids and highs, with added harmonics. Louder than most presets.'],
    ['Natural', 'Less mids and highs for a soft tone. The compression keeps the level even.'],
    ['Spatial', 'A wider stereo picture. Less bass and more highs.'],
    ['Cinematic', 'The quietest preset. Less bass and mids, and a little more highs.'],
    ['Punch', 'The loudest preset. Very wide, with strong highs and deep bass.'],
    ['Intensity and EQ', 'Intensity mainly sets the loudness. With EQ you set Low, Mid and High yourself.'],
  ],
}
/** The help texts of this app. */
export function Help({ title, close }: { title: string; close: () => void }) {
  useBack(close)
  return <div className="page tx-help"><button className="abs" aria-label="Go Back" style={{ left: 4, top: 4, width: 48, height: 48 }} onClick={close}><Ic n="back" /></button>
    <span className="t abs" style={{ left: 52, top: 16, fontSize: 18, lineHeight: '24px', fontWeight: 600 }}>{title}</span>
    <div className="list">{(HELP[title] ?? []).map(([h, p]) => <section key={h}><h2>{h}</h2><p>{p}</p></section>)}</div></div>
}
export const HelpPage = ({ close }: SlotProps) => <Help title={ui.use(u => u.panel) ?? 'Getting Started'} close={close} />
