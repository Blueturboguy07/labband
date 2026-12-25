import { useEffect, useRef, type PointerEvent as Press } from 'react'
import { Knob, Sheet, Toggle } from '../../ui'
import type { SlotProps } from '../../routes'
import { ui } from '../../store'
import { clockText, deck, fileSong, load as pickFile, put, seek, shareFile, toggle } from './deck'
import { at, B, Box, c, Head, Ic, NEXT, Para, PAUSE, Peaks, Pop, PREV, T, Tri, tx, Wave, type P } from './parts'

const corners = (col: string) => <>
  <i style={{ position: 'absolute', right: 0, top: 0, width: '33%', height: 118, background: col, clipPath: 'polygon(0 25%,100% 0,100% 100%,62% 30%)' }} />
  <i style={{ position: 'absolute', left: 0, bottom: 0, width: '33%', height: 100, background: col, clipPath: 'polygon(0 45%,44% 0,30% 52%,100% 55%,0 100%)' }} />
</>
function ImportCard({ y, h, color, accent, title, sub, cy, r, run }: { y: number; h: number; color: string; accent: string; title: string; sub: string; cy: number; r: number; run: () => void }) {
  return <>
    <button aria-label={title} onClick={run} style={{ ...at(24, y, 354, h), background: color, borderRadius: 8, overflow: 'hidden' }}>{corners(accent)}</button>
    <span style={{ position: 'absolute', left: `calc(50% - ${r}px)`, top: cy - r, width: 2 * r, height: 2 * r, borderRadius: r, background: c('text'), color, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}><Ic n="close" s={0} /><svg width="28" height="28" viewBox="0 0 28 28" stroke="currentColor" strokeWidth="2.5"><path d="M2 14h24M14 2v24" /></svg></span>
  </>
}

const PRESETS: [string, P, string][] = [['Universal', 'music', 'track-3'], ['Fire', 'spark', 'danger'], ['Clarity', 'fork', 'link'], ['Tape', 'tracks', 'track-7'], ['Natural', 'head', 'track-4'], ['Spatial', 'record', 'track-6'], ['Cinematic', 'globe', 'warn'], ['Punch', 'spark', 'pink']]
export function Mastering({ close }: SlotProps) {
  const s = tx.use()
  const list = useRef<HTMLDivElement>(null)
  const loaded = s.page !== ''
  useEffect(() => { if (list.current) list.current.scrollTop = s.scroll }, [s.scroll, loaded])
  const load = () => { pickFile().then(ok => ok && tx.set({ page: 'loaded' })) }
  const d = deck.use(x => ({ file: x.file, peaks: x.peaks, playing: x.playing, end: x.end, busy: x.importing, at: Math.round(x.at * 10) / 10 })), playing = d.file ? d.playing : s.playing, at0 = d.file && d.end ? d.at / d.end : s.playing ? .41 : .2
  useEffect(() => { if (d.file) put(fileSong(d.file, {}, s.master ? { mastering: s.preset, masterMix: { eq: s.eq && s.eqOn ? s.knobs as [number, number, number] : null, level: s.intensity / 10 } } : {})) }, [d.file, s.master, s.preset, s.eq, s.eqOn, s.knobs, s.intensity])
  const scrub = (e: Press<HTMLElement>) => { if (!d.file) return; const box = e.currentTarget.getBoundingClientRect(), go = (x: number) => seek(Math.min(1, Math.max(0, (x - box.left) / box.width)) * d.end), move = (m: PointerEvent) => go(m.clientX); go(e.clientX); window.addEventListener('pointermove', move); window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true }) }
  const card = { background: c('surface-1'), borderRadius: 8 }
  return <div className="tx-screen">
    <Head title="Mastering" sub={loaded ? 'beat120' : undefined} onBack={close} />
    <B x={350} y={28} label="View More" run={() => tx.set({ menu: 'more' })}><Ic n="close" s={0} /><svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg></B>
    {!loaded ? <>
      <Para y={89} s={16} h={22} color={c('muted')}>Designed by award–winning engineers.</Para>
      <ImportCard y={134} h={609} color={c('track-3')} accent={c('link')} title="Import Your Track" sub="" cy={400} r={48} run={load} />
      <T center y={475} h={24} s={20} w={600} style={{ pointerEvents: 'none' }}>Import Your Track</T>
      <T center y={507} h={19} s={14} style={{ pointerEvents: 'none' }}>Select any audio or video file</T>
      <T center y={766} h={19} s={14} color={c('muted')}>Learn More</T>
    </> : <>
      <B x={302} y={28} label="Volume" on={!s.master} run={() => tx.set({ master: !s.master })}><Ic n="vol" /></B>
      <Box x={16} y={88} w={370} h={64} style={card} />
      <T x={28} y={102} h={19} s={14}>Reference Matching</T>
      <T x={167} y={103} h={16} s={11} style={{ background: c('link'), borderRadius: 3, padding: '0 4px' }}>Beta</T>
      <T x={28} y={123} h={15} s={12} color={c('muted')}>Import and analyze any song to match its sound</T>
      <B x={326} y={96} w={40} h={40} label="Add reference" run={() => ui.set({ toast: 'Reference Matching is not available yet' })} style={{ borderRadius: 20, background: c('surface-3') }}><svg width="20" height="20" stroke="currentColor" strokeWidth="2"><path d="M1 10h18M10 1v18" /></svg></B>
      <Box x={16} y={160} w={370} h={405} style={{ ...card, height: 'calc(405px - var(--short))' }} />
      <div style={{ ...at(30, 168), transform: 'scale(.66)', transformOrigin: '50% 50%' }}><Toggle label="Mastering" checked={s.master} onChange={master => tx.set({ master })} /></div>
      <T x={82} y={181}>Mastering</T>
      <B x={232} y={168} w={67} run={() => tx.set({ knobs: [.5, .5, .5], preset: 'Universal', intensity: 5 })} style={{ color: s.preset === 'Universal' && s.intensity === 5 && s.knobs.every(k => k === .5) ? c('faint') : undefined, fontSize: 14 }}>Reset</B>
      <B x={299} y={177} w={71} h={32} label="EQ" on={s.eq} run={() => tx.set({ eq: !s.eq })} style={{ borderRadius: 16, gap: 8, fontSize: 14, background: s.eq ? c('track-3', 28) : c('surface-3'), color: s.eq ? c('track-3') : undefined }}><Ic n="record" s={18} />EQ</B>
      <div ref={list} style={{ ...at(16, s.scroll ? 221 : 216, 370), height: `calc(${s.scroll ? 344 : 349}px - var(--short))`, overflowY: s.eq ? 'hidden' : 'auto', borderTop: s.scroll ? `1px solid ${c('line-strong')}` : 0, borderRadius: '0 0 8px 8px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${s.eq ? 4 : 2}, 1fr)`, gap: s.eq ? '4px 4px' : 8, padding: `${s.scroll ? 0 : 4}px 16px 8px`, marginTop: s.scroll ? -1 : 0 }}>
          {PRESETS.map(([name, icon, col]) => <button key={name} aria-pressed={s.preset === name} onClick={() => tx.set({ preset: name })} style={{ height: s.eq ? 'calc(91px - var(--short) / 2)' : 100, flexDirection: 'column', borderRadius: 8, border: s.preset === name ? `2px solid ${c('track-3')}` : `1px solid ${c('line-strong')}`, fontSize: s.eq ? 12 : 12, gap: s.eq ? 8 : 12, color: c(col), paddingTop: 4 }}>
            <Ic n={icon} s={s.eq ? 32 : 48} w={1.3} /><span style={{ color: c('text') }}>{name}</span></button>)}
        </div>
      </div>
      <div className="tx-low">{s.eq && <>
        <Box x={32} y={418} w={338} h={131} style={{ background: c('surface-2'), borderRadius: 8 }} />
        <T x={44} y={434} h={16} s={12}>EQ</T><T x={68} y={434} h={16} s={11} style={{ background: c('link'), borderRadius: 3, padding: '0 4px' }}>Beta</T>
        <div style={{ ...at(320, 418), transform: 'scale(.66)' }}><Toggle label="EQ" checked={s.eqOn} onChange={eqOn => tx.set({ eqOn })} /></div>
        {['Low', 'Mid', 'High'].map((n, i) => <div key={n}><div style={{ position: 'absolute', left: `calc(50% + ${(i - 1) * 80}px - 20px)`, top: 478 }}><Knob label={n} size={40} value={s.knobs[i]} onChange={v => tx.set({ knobs: s.knobs.map((k, j) => j === i ? v : k) })} /></div><T center x={(i - 1) * 80} y={522} h={16} s={12}>{n}</T></div>)}
      </>}
      <Box x={16} y={574} w={370} h={94} style={card} />
      <T x={32} y={586} h={19} s={14}>Intensity</T><Box x={354} y={587} w={16} h={16}><Ic n="down" s={16} w={2} /></Box>
      {Array.from({ length: 11 }, (_, i) => <B key={i} x={35 + i * 33.2 - 8} y={618} w={32} h={24} label={`Intensity ${i}`} run={() => tx.set({ intensity: i })}>
        <i style={{ width: i === s.intensity ? 4 : 2, height: i === s.intensity ? 12 : 6, background: i === s.intensity ? c('track-3') : c('tick') }} /></B>)}
      <Box x={35} y={630} w={332} h={1} style={{ background: c('tick'), pointerEvents: 'none' }} />
      <T x={32} y={641} h={15} s={12} color={c('muted')}>Light</T><T center y={641} h={15} s={12} color={c('muted')}>Normal</T><T x={334} y={641} h={15} s={12} color={c('muted')}>Heavy</T>
      <B x={16} y={692} label={playing ? 'Pause' : 'Play'} run={toggle} style={{ borderRadius: 24, background: c('surface-2') }}><Tri d={playing ? PAUSE : undefined} /></B>
      {d.file ? <Peaks x={76} y={692} w={306} h={49} values={d.peaks?.values ?? null} color={c('track-3', 30, 'white')} bg={c('track-3', 22, '--bg')} /> : <Wave x={76} y={692} w={306} h={49} color={c('track-3', 30, 'white')} bg={c('track-3', 22, '--bg')} />}
      <Box x={76} y={692} w={2} h={49} style={{ background: c('track-3') }} /><Box x={381} y={692} w={2} h={49} style={{ background: c('track-3') }} />
      <Box x={76 + 306 * at0} y={692} w={2} h={49} style={{ background: c('text') }} />
      <div role="slider" aria-label="Preview position" aria-valuenow={Math.round(at0 * 100)} onPointerDown={scrub} style={{ ...at(76, 688, 306, 57), touchAction: 'none' }} />
      <T x={73} y={745} h={16} s={12} color={c('muted')}>{d.file ? clockText(d.at) : s.playing ? '00:08' : '00:04'}</T><T x={352} y={745} h={16} s={12} color={c('muted')}>{d.file ? clockText(d.end) : '00:20'}</T>
      <B x={16} y={778} label="Import new track" run={load} style={{ borderRadius: 24, background: c('surface-2') }}><Ic n="plusDoc" /></B>
      <B x={80} y={778} w={306} run={() => d.file && shareFile(`${d.file.name} (Mastered)`, false)} style={{ borderRadius: 24, background: c('surface-2'), fontSize: 16, fontWeight: 600 }}>Export</B></div>
      {s.tip && <button className="tx-tip down" onClick={() => tx.set({ tip: null })} style={s.tip.startsWith('Drag') ? at(8, 621, 250) : { ...at(97, 499), ['--ax' as string]: '98px' }}>{s.tip}</button>}
      {s.toast && <button onClick={() => tx.set({ toast: null })} style={{ ...at(16, 794, 370, 48), background: c('surface-2'), borderRadius: 8, gap: 12, justifyContent: 'flex-start', padding: '0 20px' }}><Ic n="download" s={18} />{s.toast}</button>}
    </>}
    {s.menu === 'more' && <Pop x={212} y={76} w={174} items={[{ label: 'What is mastering?', run: () => ui.set({ toast: 'Mastering makes the final mix loud and clear' }) }, { label: 'Share' }]} />}
  </div>
}

const SPLITS: [string, string][] = [['2 tracks', 'Vocals, Others'], ['4 tracks', 'Vocals, Drums, Bass, Others'], ['3 tracks', 'Lead Vocals, Backing Vocals, Others'], ['5 tracks – with Guitar', 'Vocals, Drums, Bass, Guitar, Others'], ['5 tracks – with Piano', 'Vocals, Drums, Bass, Piano, Others'], ['5 tracks — with Strings', 'Vocals, Drums, Bass, Strings, Others'], ['6 tracks – Individual Drums', 'Kick, Snare, Cymbals, Toms, Other Drums, Others'], ['6 tracks', 'Vocals, Drums, Bass, Guitar, Piano, Others'], ['7 tracks', 'Vocals, Drums, Bass, Guitar, Piano, Strings, Others']]
export function Splitter({ close }: SlotProps) {
  const s = tx.use()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (list.current) list.current.scrollTop = s.scroll }, [s.scroll, s.page])
  useEffect(() => {
    if (s.page !== 'processing' || !s.live) return
    const t = setInterval(() => { const p = tx.get().progress + 6; tx.set(p >= 100 ? { page: 'result' } : { progress: p }) }, 200)
    return () => clearInterval(t)
  }, [s.page, s.live])
  const file = deck.use(d => d.file), result = s.page === 'result', options = s.page === 'options'
  const stems = SPLITS[s.split][1].split(', ')
  const n = stems.length, bw = Math.min(80, (370 - (n - 1) * 8) / n), left = 201 - (n * bw + (n - 1) * 8) / 2
  const toggle = (k: string) => tx.set({ mutes: s.mutes.includes(k) ? s.mutes.filter(m => m !== k) : [...s.mutes, k] })
  const pill = (x: number, label: string, icon: P, run: () => void, on?: boolean, name?: string) =>
    <B x={x} y={674} w={118} h={40} label={name} on={on} run={run} style={{ borderRadius: 20, gap: 8, fontSize: 16, background: on ? c('warn', 22) : c('surface-2'), color: on ? c('warn') : undefined }}><Ic n={icon} s={20} />{label}</B>
  return <div className="tx-screen">
    <Head title="Splitter" onBack={close} />
    {result && <B x={302} y={28} label="Recent Songs" style={{ color: c('faint') }}><Ic n="reset" /></B>}
    {!options && <B x={350} y={28} label="View More" run={() => tx.set({ menu: 'more' })}><svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /><circle cx="21" cy="1" r="3" fill={c('link')} /></svg></B>}
    {s.page === '' && <>
      <Para y={88} s={16} h={23} color={c('muted')}>{'Split any song into high–quality stems. Adjust\nspeed and pitch, loop and more.'}</Para>
      <ImportCard y={166} h={565} color={c('link')} accent={c('track-6')} title="Import a Song" sub="" cy={413} r={52} run={() => { pickFile().then(ok => ok && tx.set({ page: 'options' })) }} />
      <T center y={483} h={27} s={20} w={600} style={{ pointerEvents: 'none' }}>Import a Song</T>
      <T center y={517} h={19} s={14} color={c('text', 55)} style={{ pointerEvents: 'none' }}>Select any media file up to 15 minutes</T>
    </>}
    {s.page === 'processing' && <>
      <T center y={88} h={24}>beat120.wav</T><T center y={115} color={c('muted')}>{SPLITS[s.split][1]}</T>
      <Box x={24} y={342} w={354} h={389} style={{ background: c('link'), borderRadius: 8, overflow: 'hidden' }}>{corners(c('track-6'))}</Box>
      <svg width="108" height="108" viewBox="-54 -54 108 108" style={{ position: 'absolute', left: 'calc(50% - 54px)', top: 422 }}><circle r="50" fill="none" stroke={c('text', 20)} strokeWidth="4" /><circle r="50" fill="none" stroke={c('text')} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${s.progress * 3.14} 314`} transform="rotate(-140)" /></svg>
      <T center y={463} h={27} s={24} w={600}>{s.progress}%</T>
      <T center y={545} h={19} s={14} color={c('text', 55)}>2/4</T><T center y={568} h={27} s={20} w={600}>Uploading...</T>
      <button aria-label="Cancel" onClick={() => tx.set({ page: '' })} style={{ position: 'absolute', left: 'calc(50% - 42px)', top: 610, width: 84, height: 39, borderRadius: 20, background: c('text'), color: c('ink'), fontSize: 16 }}>Cancel</button>
      {s.tip && <button className="tx-tip down" onClick={() => tx.set({ tip: null })} style={{ position: 'absolute', left: 'calc(50% - 125px)', top: 325, width: 250, textAlign: 'left', ['--ax' as string]: '120px' }}>{s.tip}</button>}
    </>}
    {options && <>
      <T center y={84} h={24} s={18}>{file?.name ?? 'beat120.wav'}</T><T center y={112} color={c('muted')}>Select the number of tracks to split</T>
      <div ref={list} style={{ ...at(16, s.scroll ? 135 : 158, 370), bottom: 874 - (s.scroll ? 711 : 708), overflowY: 'auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: s.scroll ? 27 : 8, paddingTop: s.scroll ? 23 : 0 }}>
          {SPLITS.map(([t, sub], i) => <button key={t} aria-pressed={s.split === i} onClick={() => tx.set({ split: i })} style={{ minHeight: 73.4, flex: 'none', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', padding: '16px', borderRadius: 8, background: s.split === i ? c('surface-3') : c('surface-1') }}>
            <span style={{ fontSize: 14, lineHeight: '19px', color: c('muted') }}>{t}</span><span style={{ fontSize: 16, lineHeight: '23px', maxWidth: 338 }}>{sub}</span></button>)}
        </div>
      </div>
      <B x={28} y={720} w={346} h={46} run={() => ui.set({ toast: 'Splitter needs a sound model that is not in this app yet' })} style={{ borderRadius: 23, background: c('text'), color: c('ink'), fontSize: 16, fontWeight: 600 }}>Split</B>
    </>}
    {result && <>
      <T center y={104} h={27} s={20} w={600}>beat120.wav</T>
      {stems.map((name, i) => {
        const x = left + i * (bw + 8), col = i === 0 ? 'track-1' : 'track-2', half = (bw - 1) / 2
        return <div key={name}>
          <Box x={x} y={155} w={bw} h={367} style={{ borderRadius: 8, overflow: 'hidden', background: c(col, 28, '--bg') }}><i style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: 108, background: c(col, s.mutes.includes(`m${i}`) ? 30 : 70, '--bg'), borderTop: `2px solid ${c(col)}` }} /></Box>
          <T x={x + bw / 2 - 12} y={455} h={24}><Ic n={name === 'Vocals' ? 'fork' : 'music'} /></T>
          <span className="t" style={{ ...at(x, 487, bw), textAlign: 'center', fontSize: n > 4 ? 10 : 14, lineHeight: '19px', overflow: 'hidden' }}>{name}</span>
          {['M', 'S'].map((k, j) => <B key={k} x={x + j * (half + 1)} y={530} w={half} h={32} on={s.mutes.includes(k.toLowerCase() + i)} run={() => toggle(k.toLowerCase() + i)} style={{ fontSize: 14, background: s.mutes.includes(k.toLowerCase() + i) ? c('text') : c(col, 60, '--bg'), color: s.mutes.includes(k.toLowerCase() + i) ? c('ink') : undefined, borderRadius: j ? '0 4px 4px 0' : '4px 0 0 4px' }}>{k}</B>)}
        </div>
      })}
      <Wave x={18} y={590} w={366} h={53} color={s.loop ? c('warn', 70, 'white') : c('tick-bar')} bg={s.loop ? c('warn', 45, '--bg') : c('surface-1')} />
      {[16, 384].map(x => <Box key={x} x={x} y={588} w={2} h={57} style={{ background: s.loop ? c('warn') : c('tick') }} />)}
      <T x={16} y={650} h={16} s={12} color={c('muted')}>00:00</T><T x={353} y={650} h={16} s={12} color={c('muted')}>00:20</T>
      {pill(16, `${s.speed.toFixed(2)} x`, 'stopwatch', () => tx.set({ sheet: 'speed' }))}
      {pill(142, 'Loop', 'loop', () => tx.set({ loop: !s.loop }), s.loop)}
      {pill(268, `${s.pitch} st`, 'updown', () => tx.set({ sheet: 'pitch' }))}
      <T x={45} y={718} h={16} s={12} color={c('muted')}>{Math.round(120 * s.speed)} BPM</T><T x={323} y={718} h={16} s={12} color={c('muted')}>—</T>
      <B x={24} y={766} label="Tracks"><Ic n="tracks" /></B>
      <B x={117} y={766} label="Previous"><Tri d={PREV} /></B>
      <B x={177} y={766} label={s.playing ? 'Pause' : 'Play'} run={() => tx.set({ playing: !s.playing })} style={{ borderRadius: 24, background: c('text'), color: c('ink') }}><Tri d={s.playing ? PAUSE : undefined} /></B>
      <B x={237} y={766} label="Next"><Tri d={NEXT} /></B>
      <B x={330} y={766} label="Download" run={() => tx.set({ toast: 'File saved to Downloads' })}><Ic n="download" /></B>
      {s.toast && <button onClick={() => tx.set({ toast: null })} style={{ ...at(16, 818, 370, 40), background: c('surface-2'), borderRadius: 8 }}>{s.toast}</button>}
    </>}
    {s.menu === 'more' && (result
      ? <Pop x={156} y={76} w={230} right items={[{ label: 'Reset all tracks', icon: 'refresh', run: () => tx.set({ mutes: [], speed: 1, pitch: 0, loop: false }) }, { label: 'Import new song', icon: 'plus', run: () => tx.set({ page: '' }) }, { label: 'Share', icon: 'share' }, { label: 'What is Splitter?', icon: 'help', run: () => ui.set({ toast: 'Splitter takes a song apart into voice and instruments' }) }, { label: 'Change instruments', icon: 'music', dot: true, run: () => tx.set({ page: 'options' }) }]} />
      : <Pop x={143} y={76} w={243} right items={[{ label: 'Share', icon: 'share' }, { label: 'What is Splitter?', icon: 'help', run: () => ui.set({ toast: 'Splitter takes a song apart into voice and instruments' }) }]} />)}
    {(s.sheet === 'speed' || s.sheet === 'pitch') && <Sheet top={655} onClose={() => tx.set({ sheet: null })}>
      {(() => {
        const speed = s.sheet === 'speed'
        const by = (d: number) => tx.set(speed ? { speed: Math.min(2, Math.max(.25, Math.round((s.speed + d * .05) * 100) / 100)) } : { pitch: Math.min(12, Math.max(-12, s.pitch + d)) })
        return <>
          <T center y={28} h={24} s={18} w={600}>{speed ? 'Speed' : 'Pitch'}</T>
          {speed && <T x={328} y={30} h={19} s={14} color={c('muted')}>{Math.round(120 * s.speed)} BPM</T>}
          <B x={8} y={72} label="-" run={() => by(-1)}><Ic n="close" s={0} /><svg width="26" height="26" stroke="currentColor" strokeWidth="2"><path d="M1 13h24" /></svg></B>
          <T center y={76} h={41} s={32}>{speed ? `${s.speed.toFixed(2)} x` : `${s.pitch} st`}</T>
          <B x={346} y={72} label="+" run={() => by(1)}><svg width="26" height="26" stroke="currentColor" strokeWidth="2"><path d="M1 13h24M13 1v24" /></svg></B>
          <B x={173} y={120} w={56} run={() => tx.set(speed ? { speed: 1 } : { pitch: 0 })} style={{ position: 'absolute', left: 'calc(50% - 28px)', color: c('faint'), fontSize: 16 }}>Reset</B>
        </>
      })()}
    </Sheet>}
  </div>
}
