import { useEffect, useRef, useState, type PointerEvent as Press } from 'react'
import { Icon, Knob, Toggle, type IconName } from '../../ui'
import type { SlotProps } from '../../routes'
import { songEnd, ui } from '../../store'
import { engine, source } from '../../engine'
import { exportItems } from '../../formats'
import { Reference } from '../edit/reference'
import { clockText, deck, fileSong, load as pickFile, pause, put, seek, shareFile, toggle } from './deck'
import { at, B, Box, c, Head, Ic, Para, PAUSE, Peaks, Pop, T, Tri, tx, Wave } from './parts'
import { Help } from './more'
import { own } from '../../lang'

export const corners = (col: string) => <>
  <i style={{ position: 'absolute', right: 0, top: 0, width: '33%', height: 118, background: col, clipPath: 'polygon(0 25%,100% 0,100% 100%,62% 30%)' }} />
  <i style={{ position: 'absolute', left: 0, bottom: 0, width: '33%', height: 100, background: col, clipPath: 'polygon(0 45%,44% 0,30% 52%,100% 55%,0 100%)' }} />
</>
export function ImportCard({ y, h, color, accent, title, sub, cy, r, run }: { y: number; h: number | string; color: string; accent: string; title: string; sub: string; cy: number; r: number; run: () => void }) {
  return <>
    <button aria-label={title} onClick={run} style={{ ...at(24, y, 354, h), maxHeight: `calc(100% - ${y + 16}px)`, background: color, borderRadius: 8, overflow: 'hidden' }}>{corners(accent)}</button>
    <span style={{ position: 'absolute', left: `calc(50% - ${r}px)`, top: `calc(${cy - r}px - var(--up, 0px))`, width: 2 * r, height: 2 * r, borderRadius: r, background: c('text'), color, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}><Ic n="close" s={0} /><svg width="28" height="28" viewBox="0 0 28 28" stroke="currentColor" strokeWidth="2.5"><path d="M2 14h24M14 2v24" /></svg></span>
  </>
}

const PRESETS: [string, IconName, string][] = [['Universal', 'note', 'track-3'], ['Fire', 'flame', 'danger'], ['Clarity', 'gem', 'track-2'], ['Tape', 'tape', 'track-7'], ['Natural', 'lotus', 'track-4'], ['Spatial', 'spiral', 'track-6'], ['Cinematic', 'reel', 'track-5'], ['Punch', 'burst', 'pink']]
export function Mastering({ close }: SlotProps) {
  const s = tx.use()
  const list = useRef<HTMLDivElement>(null)
  const loaded = s.page !== '', [open, setOpen] = useState(false), dy = loaded && open ? 51 : 0, pc = PRESETS.find(x => x[0] === s.preset)?.[2] ?? 'track-3', rowOnly = dy > 0 && s.eq, row = useRef<HTMLDivElement>(null)
  useEffect(() => { row.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }) }, [s.preset, rowOnly])
  useEffect(() => { if (list.current) list.current.scrollTop = s.scroll }, [s.scroll, loaded])
  const load = () => { pickFile().then(ok => ok && tx.set({ page: 'loaded' })) }
  const d = deck.use(x => ({ file: x.file, peaks: x.peaks, playing: x.playing, end: x.end, busy: x.importing, at: Math.round(x.at * 10) / 10 })), playing = d.file ? d.playing : s.playing, at0 = d.file && d.end ? d.at / d.end : s.playing ? .41 : .2
  useEffect(() => { if (d.file) put(fileSong(d.file, {}, s.master ? { mastering: s.preset, masterMix: { eq: s.eq && s.eqOn ? s.knobs as [number, number, number] : null, level: s.intensity / 10 } } : {})) }, [d.file, s.master, s.preset, s.eq, s.eqOn, s.knobs, s.intensity])
  const scrub = (e: Press<HTMLElement>) => { if (!d.file) return; const box = e.currentTarget.getBoundingClientRect(), go = (x: number) => seek(Math.min(1, Math.max(0, (x - box.left) / box.width)) * d.end), move = (m: PointerEvent) => go(m.clientX); go(e.clientX); window.addEventListener('pointermove', move); window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true }) }
  const card = { background: c('surface-1'), borderRadius: 8 }
  return <div className="tx-screen">
    <Head title="Mastering" sub={loaded ? own(d.file?.name ?? 'beat120') : undefined} onBack={close} />
    <B x={350} y={28} label="View More" run={() => tx.set({ menu: 'more' })}><Ic n="close" s={0} /><svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg></B>
    {!loaded ? <>
      <Para y={89} s={16} h={22} color={c('muted')}>Eight presets for a finished sound.</Para>
      <ImportCard y={134} h="max(402px, min(609px, 100% - 193px))" color={c('track-3')} accent={c('link')} title="Import Your Track" sub="" cy={400} r={48} run={load} />
      <T center y={475} h={24} s={20} w={600} style={{ pointerEvents: 'none' }}>Import Your Track</T>
      <T y={507} h={19} s={14} style={{ pointerEvents: 'none', left: 32, right: 32, width: 'auto', textAlign: 'center', whiteSpace: 'normal' }}>Select any audio or video file</T>
      <B x={141} y={752} w={120} run={() => tx.set({ sheet: 'help' })} style={{ top: 'max(528px, min(752px, 100% - 50px))', fontSize: 14, fontWeight: 620, color: c('muted') }}>Learn More</B>
    </> : <>
      <B x={302} y={28} label="Volume" on={!s.master} run={() => tx.set({ master: !s.master })}><Ic n="vol" /></B>
      <Reference style={{ position: 'absolute', left: 16, top: 88, right: 16 }} onOpen={setOpen} playing={d.playing} quiet={pause} own={() => d.file ? engine.measure(d.file.clip) : engine.mix(true)}
        now={{ preset: s.preset, eq: s.knobs as [number, number, number], level: s.intensity / 10 }} use={r => tx.set({ master: true, preset: r.preset, eq: true, eqOn: true, knobs: r.eq, intensity: Math.round(r.level * 10) })} />
      <Box x={16} y={160 + dy} w={370} h={405} style={{ ...card, height: `calc(${405 - dy}px - var(--short))` }} />
      <div style={{ ...at(30, 168 + dy), transform: 'scale(.66)', transformOrigin: '50% 50%' }}><Toggle label="Mastering" checked={s.master} onChange={master => tx.set({ master })} /></div>
      <T x={82} y={181 + dy}>Mastering</T>
      <B x={232} y={168 + dy} w={67} run={() => tx.set({ knobs: [.5, .5, .5], preset: 'Universal', intensity: 5 })} style={{ color: s.preset === 'Universal' && s.intensity === 5 && s.knobs.every(k => k === .5) ? c('faint') : undefined, fontSize: 14 }}>Reset</B>
      <B x={299} y={177 + dy} w={71} h={32} label="EQ" on={s.eq} run={() => tx.set({ eq: !s.eq })} style={{ borderRadius: 16, gap: 8, fontSize: 14, background: s.eq ? c(pc, 28) : c('surface-3'), color: s.eq ? c(pc) : undefined }}><Icon name="dial" size={18} />EQ</B>
      <div ref={list} style={{ ...at(16, (s.scroll ? 221 : 216) + dy, 370), height: `calc(${(s.scroll ? 344 : 349) - dy - (s.eq ? 147 : 0)}px - var(--short))`, overflowY: rowOnly ? 'hidden' : 'auto', borderTop: s.scroll ? `1px solid ${c('line-strong')}` : 0, borderRadius: '0 0 8px 8px' }}>
        <div ref={row} style={{ display: rowOnly ? 'flex' : 'grid', height: rowOnly ? '100%' : undefined, overflowX: rowOnly ? 'auto' : undefined, scrollbarWidth: 'none', gridTemplateColumns: `repeat(${s.eq ? 4 : 2}, 1fr)`, gap: s.eq ? '4px 4px' : 8, padding: `${s.scroll ? 0 : 4}px 16px 8px`, marginTop: s.scroll ? -1 : 0 }}>
          {PRESETS.map(([name, icon, col]) => <button key={name} aria-pressed={s.preset === name} onClick={() => tx.set({ preset: name })} style={{ flex: 'none', width: rowOnly ? 90 : undefined, height: rowOnly ? 'min(100px, 100%)' : s.eq ? 'max(58px, calc(91px - var(--short) / 2))' : 100, flexDirection: 'column', borderRadius: 8, border: s.preset === name ? `2px solid ${c(pc)}` : `1px solid ${c('line-strong')}`, fontSize: s.eq ? 12 : 12, gap: s.eq ? dy ? 2 : 8 : 12, color: c(col), paddingTop: 4 }}>
            <Icon name={icon} size={s.eq ? 32 : 48} stroke={s.eq ? 1.5 : 1.2} /><span style={{ color: c('text') }}>{name}</span></button>)}
        </div>
      </div>
      <div className="tx-low">{s.eq && <>
        <Box x={32} y={418} w={338} h={131} style={{ background: c('surface-2'), borderRadius: 8 }} />
        <T x={44} y={434} h={16} s={12}>EQ</T><T x={68} y={434} h={16} s={11} style={{ background: c('link'), borderRadius: 3, padding: '0 4px' }}>Beta</T>
        <div style={{ ...at(320, 418), transform: 'scale(.66)' }}><Toggle label="EQ" checked={s.eqOn} onChange={eqOn => tx.set({ eqOn })} /></div>
        {['Low', 'Mid', 'High'].map((n, i) => <div key={n}><div style={{ position: 'absolute', left: `calc(50% + ${(i - 1) * 80}px - 28px)`, top: 470 }}><Knob label={n} size={56} arc={c(pc)} value={s.knobs[i]} onChange={v => tx.set({ knobs: s.knobs.map((k, j) => j === i ? v : k) })} /></div><T center x={(i - 1) * 80} y={522} h={16} s={12}>{n}</T></div>)}
      </>}
      <Box x={16} y={574} w={370} h={94} style={card} />
      <T x={32} y={586} h={19} s={14} w={620}>Intensity</T><Box x={354} y={587} w={16} h={16}><Ic n="down" s={16} w={2} /></Box>
      {Array.from({ length: 11 }, (_, i) => <B key={i} x={35 + i * 33.2 - 8} y={618} w={32} h={24} label={`Intensity ${i}`} run={() => tx.set({ intensity: i })}>
        <i style={{ width: i === s.intensity ? 4 : 2, height: i === s.intensity ? 12 : 6, background: i === s.intensity ? c(pc) : c('tick') }} /></B>)}
      <Box x={35} y={630} w={332} h={1} style={{ background: c('tick'), pointerEvents: 'none' }} />
      <T x={32} y={641} h={15} s={12} color={c('muted')}>Light</T><T center y={641} h={15} s={12} color={c('muted')}>Normal</T><T x={334} y={641} h={15} s={12} color={c('muted')}>Heavy</T>
      <B x={16} y={692} label={playing ? 'Pause' : 'Play'} run={toggle} style={{ borderRadius: 24, background: c('surface-2') }}><Tri d={playing ? PAUSE : undefined} /></B>
      {d.file ? <Peaks x={76} y={692} w={306} h={49} values={d.peaks?.values ?? null} color={c(pc, 30, 'white')} bg={c(pc, 22, '--bg')} /> : <Wave x={76} y={692} w={306} h={49} color={c(pc, 30, 'white')} bg={c(pc, 22, '--bg')} />}
      <Box x={76} y={692} w={2} h={49} style={{ background: c(pc) }} /><Box x={381} y={692} w={2} h={49} style={{ background: c(pc) }} />
      <Box x={76 + 306 * at0} y={692} w={2} h={49} style={{ background: c('text') }} />
      <div role="slider" aria-label="Preview position" aria-valuenow={Math.round(at0 * 100)} onPointerDown={scrub} style={{ ...at(76, 688, 306, 57), touchAction: 'none' }} />
      <T x={73} y={745} h={16} s={12} color={c('muted')}>{d.file ? clockText(d.at) : s.playing ? '00:08' : '00:04'}</T><T x={352} y={745} h={16} s={12} color={c('muted')}>{d.file ? clockText(d.end) : '00:20'}</T>
      <B x={16} y={778} label="Import new track" run={load} style={{ borderRadius: 24, background: c('surface-2') }}><Ic n="plusDoc" /></B>
      <B x={80} y={778} w={306} run={() => d.file && tx.set({ menu: 'formats' })} style={{ borderRadius: 24, background: c('surface-2'), fontSize: 16, fontWeight: 600 }}>Export</B></div>
      {s.tip && <button className="tx-tip down" onClick={() => tx.set({ tip: null })} style={s.tip.startsWith('Drag') ? at(8, 621, 250) : { ...at(97, 499), ['--ax' as string]: '98px' }}>{s.tip}</button>}
      {s.toast && <button onClick={() => tx.set({ toast: null })} style={{ ...at(16, 794, 370, 48), background: c('surface-2'), borderRadius: 8, gap: 12, justifyContent: 'flex-start', padding: '0 20px' }}><Ic n="download" s={18} />{s.toast}</button>}
    </>}
    {s.menu === 'formats' && d.file && <div className="tx-low" style={{ zIndex: 6, height: 'auto', bottom: 0 }}><Pop x={150} y={766 - 48 * 5} w={236} items={exportItems(f => { void shareFile(`${d.file!.name} (Mastered)`, f) }, songEnd(source()))} /></div>}
    {s.menu === 'more' && <Pop x={212} y={76} w={174} items={[{ label: 'What is mastering?', run: () => ui.set({ toast: 'Mastering makes the final mix loud and clear' }) }, { label: 'Share', run: () => { if (d.file) void shareFile(`${d.file.name} (Mastered)`, 'm4a'); else ui.set({ toast: 'Import a song first' }) } }]} />}
    {s.sheet === 'help' && <Help title="Mastering" close={() => tx.set({ sheet: null })} />}
  </div>
}

