import { useEffect, useMemo, useRef } from 'react'
import { Icon, Sheet, Slider } from '../../ui'
import { drag, still, useBack } from '../../feel'
import { newProject, saveProject } from '../../keep'
import { edit, freshId, nextColor, project, ui } from '../../store'
import { deck, fileSong, load, pause, put, retime, seek, shareFile, toggle } from './deck'
import { exportItems } from '../../formats'
import { idea, GENRE_NAMES, styleTempo } from './ideas'
import type { SlotProps } from '../../routes'
import { at, B, Box, c, Head, Ic, NEXT, Para, PAUSE, Peaks, Pop, PREV, T, Tri, tx, Wave, type P } from './parts'
import { own } from '../../lang'

const Keys = () => <svg style={at(0, 176, 402, 30)} viewBox="0 0 402 30" preserveAspectRatio="none">
  <rect width="402" height="30" fill={c('text')} />
  {Array.from({ length: 44 }, (_, i) => <line key={i} x1={i * 9.2} x2={i * 9.2} y1="0" y2="30" stroke={c('ink')} />)}
  {Array.from({ length: 44 }, (_, i) => [0, 1, 3, 4, 5].includes(i % 7) && <rect key={i} x={i * 9.2 + 6} width="6" height="19" fill={c('ink')} />)}
</svg>

export function Stretch({ close }: SlotProps) {
  const s = tx.use()
  const step = (v: number, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round((v + d) * 100) / 100))
  const d = deck.use(x => ({ file: x.file, peaks: x.peaks, playing: x.playing, end: x.end, at: x.at, busy: x.importing, part: x.part })), f = d.file, ab = useRef<Record<string, number>>({}), marks = useRef<number[]>([])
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
  const speed = (by: number) => { const next = step(s.speed, by, .25, 2); if (next === s.speed) return; tx.set({ speed: next }); if (f) retime(s.speed / next) }
  const open = () => { load().then(ok => { if (ok) { ab.current = {}; marks.current = []; tx.set({ marks: [], speed: 1, pitch: 0 }) } }) }
  const mark = (k: string) => {
    if (!f) return void ui.set({ toast: 'Import a song first' })
    if (k === 'Marker') { const old = marks.current.findIndex(m => Math.abs(m - here) < .15); if (old >= 0) marks.current.splice(old, 1); else marks.current.push(here); return tx.set({ marks: [...s.marks] }) }
    if (k !== 'Loop') { if (s.marks.includes(k)) delete ab.current[k]; else ab.current[k] = here }
    tx.set({ marks: s.marks.includes(k) ? s.marks.filter(m => m !== k) : [...s.marks, k] })
  }
  const VIEW = 8, x = (t: number) => 201 + (t - here) / VIEW * 402
  const scrub = (e: React.PointerEvent) => { if (!f) return; const from = here, was = d.playing; if (was) pause(); drag(e, { axis: 'x', move: dx => seek(Math.max(0, Math.min(f.seconds, from - dx / 402 * VIEW)) / s.speed), end: () => { if (was) toggle() } }) }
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
    <Keys />
    <T center y={211} h={19} s={16}>{`${String(Math.floor(here / 60)).padStart(2, '0')}:${(here % 60).toFixed(3).padStart(6, '0')}`}</T>
    <Box x={0} y={253} w={402} h={low(283)} style={{ background: c('surface-1') }} />
    {f ? <Peaks x={0} y={300} w={402} h={low(232)} values={d.peaks?.values ?? null} from={(here - VIEW / 2) / f.seconds} to={(here + VIEW / 2) / f.seconds} color={c('text', 75)} /> : still() && <Wave x={201} y={300} w={201} h={232} color={c('text', 75)} spikes={16} decay />}
    {f && looped && <Box x={Math.max(0, x(ab.current.A ?? 0))} y={258} w={Math.max(0, Math.min(402, x(ab.current.B ?? f.seconds)) - Math.max(0, x(ab.current.A ?? 0)))} h={low(278)} style={{ background: c('link', 18) }} />}
    {f && marks.current.map(m => x(m) > 0 && x(m) < 402 && <Box key={m} x={x(m)} y={258} w={1} h={low(278)} style={{ background: c('warn') }} />)}
    <div aria-label="Song" onPointerDown={scrub} style={{ ...at(0, 253, 402, low(283)), touchAction: 'none' }} />
    <Box x={200} y={258} w={2} h={low(278)} style={{ background: c('danger') }} />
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
    <T center x={-91} y={711} w={620}>{s.speed.toFixed(2)} x</T>
    {small(147, 702, 'Faster', () => speed(.05), <svg width="20" height="20" stroke="currentColor" strokeWidth="2"><path d="M1 10h18M10 1v18" /></svg>)}
    {small(211, 702, 'Flat', () => tx.set({ pitch: step(s.pitch, -1, -12, 12) }), <span style={{ fontSize: 24 }}>♭</span>)}
    <T center x={90} y={711} w={620}>{s.pitch.toFixed(2)} st</T>
    {small(327, 702, 'Sharp', () => tx.set({ pitch: step(s.pitch, 1, -12, 12) }), <span style={{ fontSize: 24 }}>♯</span>)}
    <T center x={-90} y={746} h={16} s={12} color={c('muted')}>SPEED</T><T center x={90} y={746} h={16} s={12} color={c('muted')}>PITCH</T>
    </div>
    {s.menu === 'formats' && f && <Pop x={164} y={132} w={190} items={exportItems(format => { void shareFile(f.name, format) })} />}
    {s.menu === 'more' && <Pop x={157} y={76} w={229} items={[{ label: 'Import new song', icon: 'plus', run: open }, { label: 'Settings', icon: 'hex' }, { label: 'Reset tooltips', icon: 'reset' }, { label: 'Share link', icon: 'share' }, { label: 'What is AudioStretch?', icon: 'help', run: () => tx.set({ sheet: 'intro' }) }]} />}
    {s.sheet === 'intro' && <Sheet top={252} onClose={() => tx.set({ sheet: null })}>
      <Para y={44} s={20} h={28} style={{ fontWeight: 600 }}>{'Transcribe and learn any song with\nAudioStretch'}</Para>
      <Box x={32} y={115} w={338} h={179} style={{ background: c('link'), clipPath: 'polygon(0 11%,100% 0,93% 100%,3% 100%)' }} />
      <Box x={68} y={154} w={265} h={140} style={{ background: c('bg'), borderRadius: '16px 16px 0 0' }} />
      <T center y={165} h={19} s={14}>AudioStretch</T>
      <Wave x={68} y={198} w={265} h={24} color={c('text')} /><Wave x={200} y={270} w={133} h={24} color={c('tick-bar')} />
      <Para y={310} h={24} s={16}>{'Use AudioStretch to speed up or slow down\nany audio or video file without changing the\npitch. Add markers for easy reference.\nLive–scrub audio or even freeze it at zero\nspeed to work out tricky passages. Identify\nany note with the spectrum keyboard.'}</Para>
      <button role="checkbox" aria-checked={s.check} aria-label="Don’t show again" onClick={() => tx.set({ check: !s.check })} style={at(16, 462, 48, 48)}><i style={{ width: 16, height: 16, borderRadius: 3, border: `1px solid ${c('tick')}`, background: s.check ? c('link') : c('surface-2') }} /></button>
      <T x={60} y={477} h={19} s={14}>Don’t show again</T>
      <B x={32} y={519} w={338} run={() => tx.set({ sheet: null })} style={{ borderRadius: 24, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>Get Started</B>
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
      <Box x={72} y={266} w={258} h={234} style={{ background: 'linear-gradient(135deg, var(--track-7), var(--pink) 60%, var(--track-3))', borderRadius: '42% 30% 12% 12%' }} />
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

const SURVEY: [string, string[]][] = [
  ['Which of the following best describes\nyour current singing level?', ['I’m a professional vocalist looking to refine\nmy skills', 'I’m an aspiring rockstar playing in a band,\nor seriously considering joining one', 'I’m a regular at the karaoke bar', 'I sing, but only in the shower', 'I don’t usually sing, but want to start']],
  ['What do you want to improve first?', ['Pitch accuracy', 'Breath control', 'Vocal range', 'Tone', 'Confidence']],
  ['How often do you want to practice?', ['Every day', 'A few times a week', 'Once a week', 'Now and then']],
  ['How long is a session for you?', ['5 minutes', '10 minutes', '20 minutes', '30 minutes or more']],
  ['What is your voice range?', ['Low', 'Middle', 'High', 'I am not sure']],
]
export function VoiceTrainer({ close }: SlotProps) {
  const s = tx.use()
  const [q, options] = SURVEY[Math.min(4, s.step)]
  return <div className="tx-screen" data-top="card">
    <Box x={0} y={0} w={402} h={80} style={{ background: c('light-card') }} />
    <div style={{ color: c('light-text') }}><Head title="VoiceTrainer" light onBack={close} /></div>
    {s.page === '' ? <>
      <Box x={62} y={227} w={300} h={260} style={{ background: c('surface-1'), clipPath: 'polygon(0 12%,100% 0,92% 100%,7% 100%)', opacity: .9 }} />
      <Box x={112} y={200} w={178} h={260} style={{ border: `1px solid ${c('text', 70)}`, borderBottom: 0, borderRadius: '24px 24px 0 0', background: c('bg') }} />
      <div style={{ position: 'absolute', left: 'calc(50% - 32px)', top: 317 }}><Ic n="fork" s={64} w={1.2} /></div>
      {([['danger', 'fork', 272, 257], ['track-7', 'music', 80, 305], ['pink', 'updown', 296, 393]] as const).map(([col, i, x, y]) => <Box key={col} x={x} y={y} w={44} h={44} style={{ borderRadius: 22, background: c(col), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i === 'fork' ? <Icon name="mic" size={22} /> : <Ic n={i} s={22} />}</Box>)}
      <Para y={526} s={20} h={28} style={{ fontWeight: 600 }}>{'Ready to take your singing to the next\nlevel?'}</Para>
      <Para y={589} s={16} h={24} color={c('muted')}>{'Whether you’re practicing for a gig, warming up\nbefore recording, or out to impress at your next\nkaraoke session, VoiceTrainer is here to help\nwith vocal exercises crafted just for you.'}</Para>
      <B x={40} y={710} w={322} run={() => tx.set({ page: 'survey', step: 0, answer: -1 })} style={{ borderRadius: 24, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>I’m In</B>
    </> : s.step > 4 ? <>
      <Para y={360} s={20} h={28}>{'Your plan is ready.'}</Para>
      <B x={40} y={666} w={322} run={close} style={{ borderRadius: 24, background: c('text'), color: c('ink'), fontSize: 16 }}>Done</B>
    </> : <>
      <Para y={200} s={18} h={28} style={{ fontWeight: 600 }}>{q}</Para>
      <div style={{ ...at(24, 280, 354), border: `1px solid ${c('line-strong')}`, borderRadius: 8, padding: '4px 0' }}>
        {options.map((o, i) => <button key={o} aria-pressed={s.answer === i} onClick={() => tx.set({ answer: i })} style={{ width: '100%', minHeight: o.includes('\n') ? 76 : 52, padding: '0 16px', justifyContent: 'flex-start', textAlign: 'left', whiteSpace: o.includes('\n') ? 'pre' : 'normal', fontSize: 16, lineHeight: '24px', background: s.answer === i ? c('surface-3') : 'none' }}>{o}</button>)}
      </div>
      {SURVEY.map((_, i) => <i key={i} style={{ position: 'absolute', top: 626, left: `calc(50% + ${(i - 2) * 16 - 4}px)`, width: 8, height: 8, borderRadius: 4, background: i === s.step ? c('text') : c('tick') }} />)}
      <B x={40} y={666} w={322} run={() => s.answer >= 0 && tx.set({ step: s.step + 1, answer: -1 })} style={{ borderRadius: 24, background: s.answer >= 0 ? c('text') : c('surface-1'), color: s.answer >= 0 ? c('ink') : c('faint'), fontSize: 16 }}>Next</B>
    </>}
  </div>
}

export function VideoMix({ close }: SlotProps) {
  const s = tx.use()
  useEffect(() => { if (!still()) { close(); ui.set({ toast: 'Video recording is not available yet' }) } }, [])
  if (!still()) return null
  return <div className="tx-screen">
    {s.page === 'denied' && <>
      <B x={15} y={23} label="Close" run={close}><Ic n="close" s={22} w={2} /></B>
      <T x={48} y={414} h={23} style={{ whiteSpace: 'pre' }}>{'Video Mix needs access to your camera\nto record video.'}</T>
    </>}
    {s.page === 'camera' && <>
      <Box x={0} y={0} w={402} h={874} style={{ background: 'linear-gradient(160deg, var(--surface-3), var(--bg))' }} />
      <B x={15} y={23} label="Close" run={close}><Ic n="close" s={22} w={2} /></B>
      <button aria-label="Record" aria-pressed={s.playing} onClick={() => tx.set({ playing: !s.playing })} style={{ position: 'absolute', left: 'calc(50% - 36px)', top: 750, width: 72, height: 72, borderRadius: 36, border: `4px solid ${c('text')}` }}><i style={{ width: s.playing ? 28 : 52, height: s.playing ? 28 : 52, borderRadius: s.playing ? 6 : 26, background: c('danger') }} /></button>
    </>}
    {s.page === '' && <div role="dialog" style={{ ...at(26, 268, 350, 339), background: c('light-bg'), color: c('light-text'), borderRadius: 28 }}>
      <div style={{ position: 'absolute', left: 'calc(50% - 16px)', top: 18, color: c('link') }}><Ic n="copy" s={32} /></div>
      <Para y={65} s={20} h={24}>{'Allow Studio to take pictures\nand record video?'}</Para>
      {['While using the app', 'Only this time', 'Don’t allow'].map((l, i) => <button key={l} onClick={() => tx.set({ page: i < 2 ? 'camera' : 'denied' })} style={{ position: 'absolute', left: 24, right: 24, width: 'calc(100% - 48px)', top: 139 + i * 60, height: 56, borderRadius: 4, background: c('link', 20, '--light-card'), fontSize: 14 }}>{l}</button>)}
    </div>}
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
    ['1. Make a track', 'Tap "+ Add Track". Choose Voice/Audio to sing, or an instrument to play with your fingers.'],
    ['2. Record', 'Tap the red button. A count-in plays first. Tap the button again to stop.'],
    ['3. Hear it', 'Tap Play. The arrow button goes back to the start. Drag the ruler to go to another place.'],
    ['4. Make it sound good', 'Open a track and tap "+FX" for effects. On a voice track, AutoPitch puts wrong notes in tune.'],
    ['5. Move the parts', 'Tap a region to choose it. Drag it to move it. Drag an end to make it shorter. The small bar has more tools.'],
    ['6. Save and share', 'Tap the cloud at the top right. Save keeps the project in your Library. Export makes a sound file.'],
  ],
  'Quick Tips': [
    ['Use wired headphones', 'Then the microphone does not record the other tracks, and you can hear yourself with Monitoring.'],
    ['Late recordings?', 'Do the latency test in Settings, "Latency Fix". Then your recordings start at the right time.'],
    ['More than one try', 'Record again over the same part, or turn the cycle on. All tries stay as takes. Choose the best one.'],
    ['Choose many regions', 'Tap a region, then hold other regions. Move, copy or delete them together.'],
    ['Pinch', 'Two fingers make the time wider or narrower.'],
    ['Record on a sampler pad', 'Tap an empty pad, then hold the microphone. Pull up to close the lock.'],
    ['Undo', 'Every change has an undo step. A wrong tap is no problem.'],
  ],
}
/** The help texts of this app. */
export function HelpPage({ close }: SlotProps) {
  const title = ui.use(u => u.panel) ?? 'Getting Started'
  useBack(close)
  return <div className="page tx-help"><button className="abs" aria-label="Go Back" style={{ left: 4, top: 4, width: 48, height: 48 }} onClick={close}><Ic n="back" /></button>
    <span className="t abs" style={{ left: 52, top: 16, fontSize: 18, lineHeight: '24px', fontWeight: 600 }}>{title}</span>
    <div className="list">{(HELP[title] ?? []).map(([h, p]) => <section key={h}><h2>{h}</h2><p>{p}</p></section>)}</div></div>
}
