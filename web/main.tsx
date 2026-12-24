import { StrictMode, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { plugin, read, run, type Live, type State, type Tune } from './studio'
import './style.css'

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const SCALES = ['Chromatic', 'Major', 'Minor', 'Major pentatonic', 'Minor pentatonic', 'Blues', 'Dorian', 'Mixolydian']
const MESSAGES: Record<string, string> = {
  mic_denied: 'The app cannot use the mic. Allow it in the phone settings.',
  audio_failed: 'The phone did not start the audio. Close other audio apps and press Try again.',
  audio_not_running: 'The audio is not running. Press Try again.',
  monitor_needs_headphones: 'Connect wired headphones to hear yourself.',
  monitor_bluetooth: 'Bluetooth is too late for live monitoring. Use wired headphones.',
  not_heard: 'The mic did not hear the test sound. Hold one earbud on the mic and turn the volume up.',
  unsteady: 'The results were not steady. Try again in a quiet room.',
  headphones_removed: 'The headphones came out. Recording stopped. Your take is safe.',
  take_recovered: 'The app closed during a take. The take is back.',
  take_has_gaps: 'The phone was too slow. This take has gaps.',
  disk_error: 'The phone could not save all of the take. Check the free storage.',
  project_damaged: 'The project file was damaged. A new project is open.',
  nothing_to_export: 'Import a beat or record a take first.',
  decode_failed: 'The app cannot read this audio file.',
  empty_take: 'The take was empty.',
}
const say = (error: unknown) => {
  const e = error as { code?: string; message?: string }
  const key = e.code ?? e.message ?? 'unknown'
  return MESSAGES[key] ?? `Something went wrong (${key}).`
}
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
const note = (midi: number) => { const n = Math.round(midi); return `${KEYS[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}` }

type Peaks = { beat: number[] | null; take: number[] | null }

function Wave({ peaks, from, seconds, total, color }: { peaks: number[] | null; from: number; seconds: number; total: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const scale = window.devicePixelRatio || 1
    const [w, h] = [canvas.clientWidth * scale, canvas.clientHeight * scale]
    canvas.width = w; canvas.height = h
    const g = canvas.getContext('2d')!
    if (!peaks?.length || !total) return
    g.fillStyle = color
    const [x0, width] = [(from / total) * w, (seconds / total) * w]
    peaks.forEach((p, i) => { const y = Math.max(scale, p * h); g.fillRect(x0 + (i / peaks.length) * width, (h - y) / 2, Math.max(1, width / peaks.length), y) })
  }, [peaks, from, seconds, total, color])
  return <canvas ref={ref} />
}

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return <label className="slider"><span>{label}</span><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} /><output>{show}</output></label>
}
function Group({ title, children }: { title: string; children: ReactNode }) { return <section><h2>{title}</h2>{children}</section> }

function App() {
  const [state, setState] = useState<State | null>(null)
  const [live, setLive] = useState<Live | null>(null)
  const [peaks, setPeaks] = useState<Peaks>({ beat: null, take: null })
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [stopped, setStopped] = useState(false)
  const [runs, setRuns] = useState<number[] | null>(null)

  const accept = useCallback((next: State) => {
    setState(old => old && old.revision > next.revision ? old : next)
    if (next.notice) setMessage(MESSAGES[next.notice] ?? next.notice)
  }, [])
  const act = useCallback(async (work: () => Promise<{ state: State } | void>, label = '') => {
    if (label) setBusy(label)
    setMessage('')
    try { const r = await work(); if (r) accept(r.state) } catch (e) { setMessage(say(e)) } finally { if (label) setBusy('') }
  }, [accept])
  const open = useCallback(() => act(async () => { const r = read((await plugin.start()).reply); setStopped(false); return r }, 'Starting audio'), [act])

  useEffect(() => {
    const handles = [
      plugin.addListener('live', d => setLive(JSON.parse(d.json))),
      plugin.addListener('state', d => { try { accept(read(d.reply).state) } catch (e) { setMessage(say(e)) } }),
      plugin.addListener('stream', d => setStopped(!d.running)),
    ]
    open()
    return () => handles.forEach(h => h.then(x => x.remove()))
  }, [open, accept])

  // Read the waveforms again only after a beat or a take changed.
  const shape = state ? `${state.beat?.name}|${state.beat?.seconds}|${state.take?.seconds}|${state.take?.start}` : ''
  useEffect(() => {
    if (!shape) return
    run<Peaks>('peaks.get', { count: 300 }).then(r => setPeaks(r.result)).catch(() => {})
  }, [shape])

  if (!state) return <main><h1>Sound Test</h1><p role="status">{message || busy || 'Starting audio'}</p>{message && <button onClick={open}>Try again</button>}</main>

  const total = Math.max(state.beat?.seconds ?? 0, state.take ? state.take.start + state.take.seconds : 0, live?.recording ? live.position : 0)
  const recording = state.recording
  const playing = !!live?.playing && !recording
  const tune = (part: Partial<Tune>) => { setState({ ...state, tune: { ...state.tune, ...part } }); act(() => run('tune.set', part)) }
  const mix = (part: Partial<State['mix']>) => { setState({ ...state, mix: { ...state.mix, ...part } }); act(() => run('mix.set', part)) }
  const locked = !!busy || recording
  const { latency } = state

  return <main>
    <header><h1>Sound Test</h1><span>{state.route.headphones ? state.route.bluetooth ? 'Bluetooth' : 'Headphones' : 'Speaker'}</span></header>
    {(message || busy || stopped) && <p className="note" role="status">{busy || message || 'The audio stopped.'}{stopped && !busy && <button onClick={open}>Try again</button>}</p>}
    {live?.fault && <p className="note" role="alert">The sound core failed. Close the app and open it again.</p>}

    <div className="lanes" onPointerUp={e => {
      if (locked || !total) return
      const box = e.currentTarget.getBoundingClientRect()
      act(() => run('transport.seek', { position: Math.max(0, (e.clientX - box.left) / box.width) * total }))
    }}>
      <div className="lane"><small>{state.beat?.name ?? 'No beat'}</small><Wave peaks={peaks.beat} from={0} seconds={state.beat?.seconds ?? 0} total={total} color="#7aa2ff" /></div>
      <div className="lane"><small>{state.take ? 'Voice' : 'No take'}</small><Wave peaks={recording ? null : peaks.take} from={state.take?.start ?? 0} seconds={state.take?.seconds ?? 0} total={total} color="#ff8f6b" /></div>
      {total > 0 && <i style={{ left: `${Math.min(100, ((live?.position ?? 0) / total) * 100)}%` }} />}
    </div>
    <div className="transport">
      <time>{clock(live?.position ?? 0)}</time>
      <button disabled={locked} onClick={() => act(() => run('transport.seek', { position: 0 }))}>Start</button>
      <button disabled={locked || !total} onClick={() => act(() => playing ? run('transport.stop') : run('transport.play', (live?.position ?? 0) >= total - 0.05 ? { position: 0 } : {}))}>{playing ? 'Pause' : 'Play'}</button>
      <button className="record" aria-pressed={recording} disabled={!!busy} onClick={() => act(() => recording ? run('record.stop') : run('record.start', { position: 0 }))}>{recording ? 'Stop' : 'Record'}</button>
    </div>
    <div className="meter" aria-label="Mic level"><b style={{ width: `${Math.min(100, (live?.inputPeak ?? 0) * 100)}%` }} /></div>

    <div className="row">
      <button disabled={locked} onClick={() => act(async () => { const r = await plugin.pickBeat(); if (r.reply) return read(r.reply) }, 'Reading the beat')}>Import beat</button>
      <button disabled={locked || !total} onClick={() => act(async () => { const r = await run<{ path: string }>('export.render'); await plugin.share({ path: r.result.path }); return r }, 'Making the WAV')}>Export WAV</button>
    </div>

    <Group title="Tuning">
      <label className="check"><input type="checkbox" checked={state.tune.on} onChange={e => tune({ on: e.target.checked })} />Autotune</label>
      <label className="check"><input type="checkbox" checked={state.monitor} onChange={e => act(() => run('monitor.set', { on: e.target.checked }))} />Hear myself</label>
      <div className="row">
        <select aria-label="Key" value={state.tune.key} onChange={e => tune({ key: +e.target.value })}>{KEYS.map((k, i) => <option key={k} value={i}>{k}</option>)}</select>
        <select aria-label="Scale" value={state.tune.scale} onChange={e => tune({ scale: +e.target.value })}>{SCALES.map((s, i) => <option key={s} value={i}>{s}</option>)}</select>
      </div>
      <Slider label="Strength" value={state.tune.amount} min={0} max={1} step={0.01} show={`${Math.round(state.tune.amount * 100)}%`} onChange={amount => tune({ amount })} />
      <Slider label="Speed" value={state.tune.retune} min={0} max={1} step={0.01} show={`${Math.round(state.tune.retune * 100)}%`} onChange={retune => tune({ retune })} />
      <p className="reading">{live?.tuner.voiced ? `${note(live.tuner.sung)} (${Math.round((live.tuner.sung - Math.round(live.tuner.sung)) * 100)} cents)${live.tuner.target >= 0 ? ` to ${note(live.tuner.target)}` : ''}` : 'Sing with Hear myself on to see the note'}</p>
    </Group>

    <Group title="Volume">
      <Slider label="Beat" value={state.mix.beatDb} min={-60} max={12} step={0.5} show={`${state.mix.beatDb} dB`} onChange={beatDb => mix({ beatDb })} />
      <Slider label="Voice" value={state.mix.voiceDb} min={-60} max={12} step={0.5} show={`${state.mix.voiceDb} dB`} onChange={voiceDb => mix({ voiceDb })} />
    </Group>

    <Group title="Delay">
      <p>Hold one earbud on the mic. The test plays 5 short sounds.</p>
      <button disabled={locked} onClick={() => act(async () => { const r = await run<{ runsMs: number[] }>('latency.calibrate'); setRuns(r.result.runsMs); return r }, 'Testing the delay')}>Test the delay</button>
      <Slider label="Nudge" value={latency.offsetMs} min={-200} max={200} step={1} show={`${latency.offsetMs} ms`} onChange={ms => { setState({ ...state, latency: { ...latency, offsetMs: ms } }); act(() => run('latency.offset', { ms })) }} />
      <dl>
        <dt>Measured</dt><dd>{latency.measuredMs == null ? 'not tested' : `${latency.measuredMs.toFixed(1)} ms`}</dd>
        {runs && <><dt>Each run</dt><dd>{runs.map(r => r.toFixed(1)).join(', ')}</dd></>}
        <dt>Phone reports</dt><dd>{latency.reportedMs.toFixed(1)} ms</dd>
        <dt>Autotune adds</dt><dd>{latency.tunerMs.toFixed(1)} ms</dd>
        <dt>Buffer</dt><dd>{live?.bufferFrames ?? 0} frames</dd>
        <dt>Sound errors</dt><dd>{live?.xruns ?? 0}</dd>
        <dt>Route</dt><dd>{state.route.name}</dd>
      </dl>
    </Group>
  </main>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
