import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Icon, ListRow, Repeat, Slider, Toggle } from '../ui'
import { edit, project, ui } from '../store'
import { channelName, device, inputs, lookInputs, toggleMonitor } from '../device'
import { Account } from './Account'
import { openReport } from '../report'
import { own } from '../lang'
import { findBluetooth, keyboards } from '../midi-in'
import { isPhone } from '../studio'
import { tapFour } from '../rules'

const taps: number[] = []
const tapTempo = (now: number) => { const tempo = tapFour(taps, now); if (tempo && tempo !== project.get().tempo) edit({ tempo }) }
const clampTempo = (v: number) => edit({ tempo: Math.min(240, Math.max(40, v || 120)) })
const Title = ({ children, top }: { children: ReactNode; top: number }) => <h2 style={{ marginTop: top }}><span className="t">{children}</span></h2>

export function Settings() {
  const p = project.use(), { settingsScroll } = ui.use()
  const ref = useRef<HTMLDivElement>(null), d = device.use(), can = d.headphones && !d.bluetooth, mics = inputs.use(), mine = mics.list.find(x => x.key === mics.chosen), keys = keyboards.use(k => k.list.map(x => own(x.name)).join(', '))
  useEffect(() => { lookInputs() }, [d.route, d.mic])
  useLayoutEffect(() => { ref.current!.scrollTop = settingsScroll }, [settingsScroll])
  const set = (k: keyof typeof p.settings) => (v: boolean) => project.set({ settings: { ...p.settings, [k]: v } })
  const open = (slot: string) => () => ui.set({ slot })
  const step = (label: string, by: number) => <Repeat style={{ width: 63, height: 61 }} run={() => clampTempo(project.get().tempo + by)}><span aria-label={label} style={{ display: 'flex' }}><Icon name={by > 0 ? 'plus' : 'minus'} /></span></Repeat>
  const sw = (k: keyof typeof p.settings, label: string) => <Toggle label={label} checked={p.settings[k]} onChange={set(k)} />
  const toggleRow = (k: keyof typeof p.settings, title: string, height: number, sub?: string, note?: string) => <ListRow title={title} sub={sub} note={note} height={height} right={sw(k, title)} />

  return <div className="settings" ref={ref}>
    <div style={{ height: 12 }} />
    <Title top={0}>Project Settings</Title>
    <div className="card" style={{ marginTop: 17 }}>
      <div style={{ height: 162, padding: '11px 16px 0' }}>
        <span className="t" style={{ fontSize: 16, lineHeight: '22px' }}>Tempo</span>
        <div style={{ marginTop: 9, height: 110, border: '1px solid var(--line-strong)', borderRadius: 8 }}>
          <div style={{ display: 'flex', height: 61, borderBottom: '1px solid var(--line-strong)' }}>
            {step('Decrease Tempo', -1)}
            <input key={p.tempo} aria-label="Tempo" inputMode="numeric" defaultValue={p.tempo} onBlur={e => +e.target.value !== p.tempo && clampTempo(+e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
              style={{ flex: 1, minWidth: 0, height: 48, alignSelf: 'center', padding: 0, textAlign: 'center', background: 'none', border: 0, borderInline: '1px solid var(--line-strong)', fontSize: 32, fontWeight: 620 }} />
            {step('Increase Tempo', 1)}
          </div>
          <button style={{ width: '100%', height: 47, fontWeight: 620, background: 'var(--surface-2)', borderRadius: '0 0 7px 7px' }} onClick={e => tapTempo(e.timeStamp)}><span className="t">Tap Tempo</span></button>
        </div>
      </div>
      <ListRow title="Time Signature" value={`${p.beats}/${p.note}`} height={47} onClick={() => ui.set({ sheet: 'timesig' })} />
      <ListRow title="Project Key" value={p.key} height={48} onClick={() => ui.set({ sheet: 'key' })} />
    </div>

    <Title top={24}>Studio Settings</Title>
    <div className="card" style={{ marginTop: 16 }}>
      {toggleRow('sounds', 'Display Sounds Shortcut', 64)}
      <ListRow title="Count In" value={['Off', '1 bar', '2 bars'][p.countInBars]} height={47} onClick={() => ui.set({ sheet: 'countin' })} />
      <div style={{ position: 'relative', height: 76 }}>
        <ListRow title="Metronome Volume" value={`${Math.round(p.metVol * 100)}%`} height={48} />
        <Slider label="Metronome volume" value={p.metVol} onChange={metVol => project.set({ metVol })} style={{ position: 'absolute', left: 22, right: 22, top: 47 }} />
      </div>
      {toggleRow('overdub', 'MIDI Overdub', 77, 'Enabling this will merge new MIDI recordings with existing regions')}
      {toggleRow('quantize', 'Quantize MIDI recordings', 97, 'With this enabled, notes in MIDI recordings will be adjusted to the nearest 1/16th')}
      {toggleRow('velocity', 'Velocity slider', 77, 'A slider above the keys and the pads makes the next notes softer')}
      <ListRow title="Input Device" sub={mine ? [own(mine.name), mine.kind].filter(Boolean).join(' · ') : 'System Preference'} height={57} onClick={open('inputDevice')} />
      {mics.channels > 1 && <ListRow title="Input Channel" sub={channelName(mics.channel, mics.phone)} height={57} onClick={open('inputChannel')} />}
      <ListRow title="Connected MIDI Devices" sub={keys || 'No MIDI Device'} height={57} onClick={() => ui.set({ toast: keys || 'No MIDI Device' })} />
      {isPhone && <ListRow title="Bluetooth MIDI Devices" chevron height={48} onClick={findBluetooth} />}
      {can ? <ListRow title="Monitoring" sub="Hear yourself in your headphones while you record." height={64} right={<Toggle label="Monitoring" checked={d.monitor} onChange={toggleMonitor} />} />
        : <ListRow title="Monitoring" sub="Track monitoring has been disabled to prevent audio feedback. Plug in your headphones to enable monitoring." height={97} disabled right={<Toggle label="Monitoring" checked={false} disabled onChange={() => {}} />} />}
      <ListRow title="Latency Fix" sub={d.latency.measuredMs === null ? 'Your recordings will be out of sync.' : `${Math.round(d.latency.measuredMs)} ms`} height={57} chevron onClick={open('latency')} />
    </div>

    <h3><span className="t">Troubleshooting</span></h3>
    <div className="card">{toggleRow('safeMode', 'Audio Safe Mode', 97, 'Toggle on if you‘re having issues with recording quality or screen recording.', 'Note: may cause higher latency')}</div>

    <Title top={24}>Tools</Title>
    <div className="card" style={{ marginTop: 16 }}><ListRow title="Tuner" chevron height={48} onClick={open('tuner')} /></div>

    <Title top={24}>Help</Title>
    <div className="card" style={{ marginTop: 16 }}>
      <ListRow title="Shortcuts" height={48} right={<span className="kbd" style={{ marginRight: 4 }}><span className="t key">Ctrl</span><span className="t">+</span><span className="t key">/</span></span>} />
      {['Getting Started', 'Welcome to Studio tutorial', 'Video Tutorials', 'Quick Tips', 'Report a Problem'].map(t => <ListRow key={t} title={t} chevron height={47.67} onClick={t.startsWith('Report') ? openReport : t.startsWith('Welcome') ? open('help') : t === 'Getting Started' || t === 'Quick Tips' ? () => ui.set({ slot: 'helpPage', panel: t }) : () => ui.set({ toast: `${t}: not available yet` })} />)}
    </div>
    <Account />
  </div>
}
