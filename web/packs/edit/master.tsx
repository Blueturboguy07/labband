import { useEffect, useRef, useState } from 'react'
import { Ask, Badge, Icon, Knob, Menu, Pop, Solid, Toggle, type IconName } from '../../ui'
import type { SlotProps } from '../../routes'
import { drag, still, useTwice } from '../../feel'
import { clock, heardEnd, play, project, seek, stop, ui, useClock } from '../../store'
import { engine } from '../../engine'
import { say } from '../../device'
import { Range, T, at } from './common'
import { GAIN0, autoGain } from './master-sound'
import { Reference, TINT, tint } from './reference'

const PRESETS: [string, IconName][] = [['Universal', 'mNote'], ['Fire', 'mFlame'], ['Clarity', 'mGem'], ['Tape', 'mTape'], ['Natural', 'mLotus'], ['Spatial', 'mSpiral'], ['Cinematic', 'mReel'], ['Punch', 'mBurst']]

/** Eleven steps from light to heavy. A tap on the line goes to its place, like in the reference. */
const Level = ({ value, dim, onChange }: { value: number; dim?: boolean; onChange: (v: number) => void }) => { const to = (node: HTMLElement, x: number) => { const box = node.getBoundingClientRect(); onChange(Math.round(Math.min(1, Math.max(0, (x - box.left) / box.width)) * 10) / 10) }
return <div className={dim ? 'ed-level dim' : 'ed-level'} role="slider" aria-label="Intensity" aria-valuenow={Math.round(value * 100)} onPointerDown={e => {
  const node = e.currentTarget
  drag(e, { axis: 'x', move: (_, __, m) => to(node, m.clientX) })
}} onClick={e => to(e.currentTarget, e.clientX)}>
  {Array.from({ length: 11 }, (_, i) => <i key={i} style={{ left: `${i * 10}%` }} />)}<b style={{ left: `${value * 100}%` }} /></div> }

/** The gain before the mastering: -20 dB at the bottom, +20 dB at the top. A double tap sets 0 dB. */
function InputGain({ value, onChange, auto, close }: { value: number; onChange: (v: number) => void; auto: () => void; close: () => void }) {
  const middle = { left: '50%', transform: 'translateX(-50%)' }, twice = useTwice(), to = (node: HTMLElement, y: number) => { const box = node.getBoundingClientRect(); onChange(Math.round((20 - Math.min(1, Math.max(0, (y - box.top) / box.height)) * 40) * 10) / 10) }
  return <Pop onClose={close} className="ed-gain" style={{ right: 28, top: 52 }}>
    <T x={0} y={15} size={12} line={16} weight={620} style={middle}>Input Gain</T>
    <T x={0} y={35} line={20} color="var(--muted)" style={middle}>{`${value < 0 ? '' : '+'}${value.toFixed(1)} dB`}</T>
    <div className="ed-vert" role="slider" aria-label="Input Gain" aria-valuenow={value} onPointerDown={e => { const node = e.currentTarget; twice.down(e); drag(e, { axis: 'y', move: (_, __, m) => to(node, m.clientY) }) }} onClick={e => twice.tap(e) ? onChange(0) : to(e.currentTarget, e.clientY)}>
      <i style={{ height: `${(value + 20) * 2.5}%` }} /><b style={{ bottom: `${(value + 20) * 2.5}%` }} />
    </div>
    <button onClick={auto}><span className="t">Auto</span></button>
  </Pop>
}

export function Mastering({ close }: SlotProps) {
  const { panel } = ui.use()
  const ready = !!panel && ['eq', 'light', 'menu', 'discard'].includes(panel), was = useRef({ mastering: project.get().mastering, masterMix: project.get().masterMix, savedTracks: project.get().savedTracks }), old = was.current
  const [on, setOn] = useState(ready || !!old.mastering), [preset, setPreset] = useState(ready ? 1 : Math.max(0, PRESETS.findIndex(x => x[0] === old.mastering))), [eqOn, setEq] = useState(ready || !!old.masterMix?.eq)
  const [eq, setBands] = useState<number[]>(old.masterMix?.eq ?? [.5, .5, .5]), [level, setLevel] = useState(panel === 'light' || panel === 'menu' ? 0 : old.masterMix?.level ?? .5)
  const [gain, setGain] = useState(old.masterMix?.gain ?? GAIN0), [gaining, setGaining] = useState(false), [past, setPast] = useState(old.masterMix?.old)
  const [open, setOpen] = useState(true), [menu, setMenu] = useState(panel === 'menu'), [ask, setAsk] = useState(panel === 'discard'), [tight, setTight] = useState(false)
  const playing = project.use(p => p.transport === 'playing'), end = project.use(heardEnd), pos = useClock(t => Math.min(1, Math.round(t / Math.max(.01, end) * 400) / 400)), sec = useClock(Math.floor), [changed, setChanged] = useState(ready)
  const touch = () => { setChanged(true); setOn(true) }
  /** All goes back to the start, also in the sound. A mastering that the song already has goes away with "Apply". */
  const reset = () => { setPreset(0); setBands([.5, .5, .5]); setLevel(.5); setGain(GAIN0); setPast(undefined); setOn(false); setChanged(!!old.mastering); if (!still()) project.set({ mastering: undefined }) }
  // The song changes at once, so the player hears each choice. Leaving without "Apply" brings the old sound back.
  const look = { mastering: on ? PRESETS[preset][0] : undefined, masterMix: { eq: eqOn ? eq as [number, number, number] : null, level, ...(gain === GAIN0 ? {} : { gain }), ...(past && { old: past }) } }, kept = useRef(false)
  useEffect(() => { if (changed && !still()) project.set(look) }, [changed, on, preset, eqOn, eq, level, gain, past])
  useEffect(() => () => { if (!kept.current && !still()) project.set(old) }, [])
  // The preview plays the song again and again. It stops when the page closes.
  useEffect(() => clock.on(t => { if (!still() && project.get().transport === 'playing' && t >= heardEnd(project.get())) seek(0) }), [])
  useEffect(() => () => { if (!still()) void stop() }, [])
  const apply = () => { kept.current = true; project.set({ ...look, savedTracks: undefined }); close() }
  /** Reads the whole mix without the mastering. */
  const auto = () => { if (on) engine.mix(true).then(l => { setGain(autoGain(l.peak)); setChanged(true) }, e => ui.set({ toast: say(e) })) }
  const time = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
  const tall = on && eqOn, tuned = level !== .5 || eq.some(x => x !== .5)
  return <div className={gaining ? 'page ed-page dim' : 'page ed-page'} style={{ ...tint(PRESETS[preset][0]), ...(on ? {} : { '--lc': 'var(--text)' }) } as React.CSSProperties}>
    <button aria-label="Close" style={at(4, 4, { width: 48, height: 48 })} onClick={() => changed ? setAsk(true) : close()}><Icon name="close" /></button>
    <T x={52} y={16} size={18} line={24} weight={620}>Mastering</T>
    <button aria-label="Input Gain" aria-expanded={gaining} style={{ position: 'absolute', right: 52, top: 4, width: 48, height: 48, zIndex: gaining ? 21 : undefined }} onClick={() => setGaining(!gaining)}><Icon name="speaker" /></button>
    <button aria-label="More" style={{ position: 'absolute', right: 4, top: 4, width: 48, height: 48 }} onClick={() => setMenu(true)}><Icon name="dots" /></button>

    {/* The preset card takes the height that is free. */}
    <div className="ed-mid">
      <Reference own={() => engine.mix(true)} now={{ preset: PRESETS[preset][0], eq: eq as [number, number, number], level }} playing={playing} quiet={() => { if (project.get().transport === 'playing') void stop() }}
        use={m => { setPreset(PRESETS.findIndex(x => x[0] === m.preset)); setBands(m.eq); setLevel(m.level); setPast(undefined); setEq(true); setOpen(true); touch() }} onOpen={setTight} />
      <div className="ed-card" style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <div style={at(8, 8)}><Toggle small label="Mastering on" checked={on} onChange={v => { setOn(v); setChanged(true) }} /></div>
        <T x={66} y={21} size={16} line={22}>Mastering</T>
        <button disabled={!on || !tuned} style={{ position: 'absolute', right: 107, top: 23, color: on && tuned ? undefined : 'var(--faint)', fontWeight: 620 }} onClick={reset}><span className="t">Reset</span></button>
        <button aria-pressed={eqOn} disabled={!on} style={{ position: 'absolute', right: 8, top: 17, width: 70, height: 31, borderRadius: 16, gap: 6, background: on && eqOn ? 'color-mix(in srgb, var(--pc) 25%, var(--bg))' : 'var(--surface-2)', color: !on ? 'var(--faint)' : eqOn ? 'var(--pc)' : undefined, fontWeight: 620 }} onClick={() => { setEq(!eqOn); setChanged(true) }}><Icon name="dial" size={18} /><span className="t">EQ</span></button>
        <div className={['ed-presets', tall && 'tall', tall && tight && 'tight'].filter(Boolean).join(' ')} >
          {PRESETS.map(([name, icon], k) => <button key={name} className="ed-preset" aria-pressed={preset === k} data-off={!on || undefined} onClick={() => { setPreset(k); setPast(undefined); touch() }}>
            <span style={{ color: on ? `var(${TINT[name]})` : 'var(--muted)', display: 'flex', marginBottom: tall ? tight ? 2 : 8 : 6 }}><Icon name={icon} size={tall ? 32 : 48} stroke={tall ? 1.4 : 1.2} /></span><span className="t" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 620 }}>{name}</span>
            {preset === k && on && tuned && <i style={{ position: 'absolute', right: 7, top: 7, width: 4, height: 4, borderRadius: 2, background: 'var(--pc)' }} />}</button>)}
        </div>
        {tall && <div className="ed-card" style={{ left: 16, right: 16, bottom: 16, height: 132, background: 'var(--surface-2)' }}>
          <T x={12} y={14} size={12} line={16} weight={500}><span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>EQ<Badge kind="BETA" word="Beta" /></span></T>
          <div style={{ position: 'absolute', right: 6, top: -1 }}><Toggle small label="EQ on" checked={eqOn} onChange={v => { setEq(v); setChanged(true) }} /></div>
          {['Low', 'Mid', 'High'].map((l, k) => <div key={l}>
            <span style={{ position: 'absolute', left: `calc(50% + ${(k - 1) * 80 - 24}px)`, top: 54 }}><Knob label={l} size={48} arc="var(--pc)" value={eq[k]} onChange={v => { setBands(eq.map((x, j) => j === k ? v : x)); setChanged(true) }} /></span>
            <span style={{ position: 'absolute', left: `calc(50% + ${(k - 1) * 80 - 20}px)`, width: 40, textAlign: 'center', top: 102, fontSize: 12, color: 'var(--muted)' }}>{l}</span></div>)}
        </div>}
      </div>
      <div className="ed-card" style={{ position: 'relative', flex: 'none', height: open ? 93 : 44 }}>
        <button style={at(0, 0, { right: 0, height: 44, justifyContent: 'space-between', padding: '0 16px', fontWeight: 620 })} onClick={() => setOpen(!open)}><span className="t">Intensity{!open && <span style={{ color: 'var(--muted)', fontWeight: 450 }}> {Math.round(level * 100)}</span>}</span><Icon name={open ? 'down' : 'up'} size={16} /></button>
        {open && <><Level dim={!on} value={level} onChange={v => { setLevel(v); setChanged(true) }} />
          {['Light', 'Normal', 'Heavy'].map((l, k) => <button key={l} style={{ position: 'absolute', top: 60, height: 28, padding: '0 8px', fontSize: 12, lineHeight: '16px', fontWeight: 450, color: 'var(--muted)', ...(k === 0 ? { left: 8 } : k === 1 ? { left: '50%', transform: 'translateX(-50%)' } : { right: 8 }) }} onClick={() => { setLevel(k / 2); setChanged(true) }}><span className="t">{l}</span></button>)}</>}
      </div>
    </div>

    <div className="ed-foot">
    <button aria-label={playing ? 'Pause' : 'Play'} style={at(16, 0, { width: 48, height: 48, borderRadius: 24, background: 'var(--surface-2)' })} onClick={() => { if (playing) return void stop(); if (clock.get() >= end - .05) seek(0); play() }}><Solid name={playing ? 'pause' : 'play'} size={30} /></button>
    <Range label="Preview position" values={[pos]} style={{ position: 'absolute', left: 77, right: 22, top: 1 }} onChange={([v]) => seek(v * end)} />
    <T x={73} y={26} size={12} line={16} color="var(--muted)">{time(Math.min(sec, end))}</T>
    <T x={0} y={26} size={12} line={16} color="var(--muted)" style={{ left: 'auto', right: 17 }}>{still() ? '00:24' : time(end)}</T>
    <button className="ed-apply" disabled={!changed} style={at(16, 64, { right: 16, height: 48 })} onClick={apply}><span className="t" style={{ fontSize: 16, lineHeight: '22px' }}>Apply</span></button>
    </div>

    {menu && <Menu left={212} top={52} items={[{ label: 'Reset All', run: reset }, { label: 'What is mastering?', run: () => ui.set({ toast: 'Mastering makes the final mix loud and clear' }) }]} onClose={() => setMenu(false)} />}
    {gaining && <InputGain value={gain} onChange={v => { setGain(v); touch() }} auto={auto} close={() => setGaining(false)} />}
    {ask && <Ask title="Discard changes without applying?" text="Your Mastering changes won’t be saved." onClose={() => setAsk(false)} buttons={[['Apply Changes', apply], ['Discard Changes', close, true]]} />}
  </div>
}
