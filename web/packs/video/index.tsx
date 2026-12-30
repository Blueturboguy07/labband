// Video Mix: film yourself, record the voice over a track, then save or share the video. Places and words were measured in BandLab (402 x 874).
// What follows what is in web/mix.ts, the sound in sound.ts. The camera is a native view behind this page (contracts/CONNECTOR.md): the page has a hole for it.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { address, camera } from '../../camera'
import { device, say, toggleMonitor } from '../../device'
import { engine } from '../../engine'
import { useBack } from '../../feel'
import { inside, pilot } from '../../film'
import { library } from '../../keep'
import { late } from '../../late'
import { own } from '../../lang'
import { clockText, director, frame, latest, LONG, type Director, type Mix, type Volume } from '../../mix'
import type { SlotProps } from '../../routes'
import { ago } from '../../screens/Create'
import { Cover } from '../../screens/Crop'
import { project, shelf, ui } from '../../store'
import { Ask, Icon, Sheet, Slider } from '../../ui'
import { cover, idOf, titleOf } from '../voice/state'
import { PRESETS } from '../voice/presets'
import { added, Layer, overlays, Stickers, TextPage } from './layers'
import { fromFile, fromProject, fromSong, voice } from './sound'
import { Trim } from './trim'
import { TEXT, type Item } from '../../overlay'
import './video.css'

const PATHS = {
  close: 'M5.500 5.500l13 13 M18.500 5.500l-13 13', back: 'M20 12H4.500 M11 5.500 4.500 12l6.500 6.500', go: 'M4 12h15.500 M13 5.500l6.500 6.500-6.500 6.500', save: 'M12 3.500v11.500 M7.500 10.500 12 15l4.500-4.500 M4 20.500h16',
  flash: 'M13 2.500 5.500 13.500h5L9.500 21.500 18.500 9.500h-6z', noflash: 'M9.800 7.200 13 2.500l-.6 7h6.100l-3 4 M13.200 16.600 9.500 21.500l1-8h-5l2.300-3.400 M3.500 3.500l17 17',
  turn: 'M4 10.500A8.300 8.300 0 0 1 18.800 7.500L20.500 9.500 M20.500 4.500v5h-5 M20 13.500A8.300 8.300 0 0 1 5.200 16.500L3.500 14.500 M3.500 19.500v-5h5',
  volume: 'M3 9.200h3.800L12 5v14l-5.200-4.200H3z M15.500 9.500v5 M18.500 8v8 M21.300 9.500v5', track: 'M10 17.500V7l10-2v10.500 M7.400 15a2.600 2.600 0 1 0 .01 0 M17.400 13a2.600 2.600 0 1 0 .01 0 M3 6h5 M5.500 3.500v5',
  picture: 'M4.500 4.500h15v15h-15z M4.500 16l4.500-4.500 4 4 2.500-2.500 4 4 M14.800 8.200a.9.9 0 1 0 .01 0', sticker: 'M20 13.500V7.500A3.500 3.500 0 0 0 16.500 4h-9A3.500 3.500 0 0 0 4 7.500v9A3.500 3.500 0 0 0 7.500 20h6z M20 13.500h-3a3.500 3.500 0 0 0-3.500 3.500v3 M9 9v1 M15 9v1 M8.500 13c1.200 1.500 3 2 4.500 1.500',
} as const
const Ic = ({ n, s = 24 }: { n: keyof typeof PATHS; s?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[n]} /></svg>
const Fx = () => <i className="fx">FX</i>
/** A round button of the column. It turns white when it is on. */
const Round = ({ label, top, left, on, bare, run, children }: { label: string; top: number; left?: boolean; on?: boolean; bare?: boolean; run: () => void; children: ReactNode }) =>
  <button className={['vm-round', left && 'left', on && 'on', bare && 'bare'].filter(Boolean).join(' ')} aria-label={label} aria-pressed={on} style={{ top }} onClick={run}><span>{children}</span></button>

function useFrame(d: Director) {
  const probe = useRef<HTMLDivElement>(null), [f, setF] = useState(() => frame(innerWidth, innerHeight, 0, 0))
  useLayoutEffect(() => {
    const look = () => { if (document.activeElement?.tagName === 'TEXTAREA') return; /* the film stands still over the keyboard */ const css = getComputedStyle(probe.current!), next = frame(innerWidth, innerHeight, parseFloat(css.paddingTop) || 0, parseFloat(css.paddingBottom) || 0); d.place(next.picture); setF(next) }
    look()
    addEventListener('resize', look)
    return () => removeEventListener('resize', look)
  }, [])
  return [probe, f] as const
}

const first = () => !shelf.get().extra.videoMix
/** The film that Android brought after it closed LabBand. It comes once. */
const takeLate = () => { const { film } = late.get(); if (film) late.set({ film: null }); return film ?? undefined }
export function VideoMix({ close }: SlotProps) {
  const [d] = useState(() => {
    // The page of the sound asks the director, and the director the sound: one of them comes first.
    const sound = voice({ time: t => made.time(t), quiet: () => made.quiet() })
    const made: Director = director(camera, sound, {
      say: e => ui.set({ toast: say(typeof e === 'string' ? { code: e } : e) }),
      done: kind => { if (kind === 'save') ui.set({ toast: 'Video saved to your photos' }) },
      name: () => { const t = new Date(), two = (n: number) => String(n).padStart(2, '0'); return `LabBand ${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}.${two(t.getMinutes())}.${two(t.getSeconds())}` },
      overlays,
    })
    return Object.assign(made, { enter: sound.enter })
  })
  const m = useSyncExternalStore(d.on, d.get), [probe, f] = useFrame(d), [open, setOpen] = useState<'fx' | 'volume' | 'track' | 'discard' | 'first' | 'trim' | 'text' | 'stickers' | null>(null)
  /** The text that is open, and the sticker that a screen reader wants to remove. */
  const [item, setItem] = useState<Item | null>(null), [moving, setMoving] = useState(false)
  /** After a track came: which part of it plays? */
  const load: typeof d.add = async how => { const good = await d.add(how), { step, track, take } = d.get(); if (good && track && latest(track, take) > 0 && (step === 'camera' || step === 'edit')) setOpen(o => o ?? 'trim'); return good }
  const leave = () => { ui.set({ panel: null }); close() }

  useEffect(() => {
    let live = true
    const p = project.get(), mine = ui.get().panel === 'song' ? p : null
    const calls = [camera.addListener('progress', e => d.progress(e.part)), camera.addListener('ended', e => d.ended(e.reason)), camera.addListener('picked', d.picked)]
    const seen = () => { d.away(document.hidden); if (!document.hidden) d.again() }
    document.addEventListener('visibilitychange', seen)
    d.enter().then(() => live && d.open(takeLate())).then(() => { if (live && mine) load(part => fromSong(mine, mine.name ?? 'New Project', part)) })
    return () => { live = false; document.removeEventListener('visibilitychange', seen); calls.forEach(c => c.then(h => h.remove(), () => {})); d.close() }
  }, [])
  // The film came while this page was open.
  const waiting = late.use(l => !!l.film)
  useEffect(() => { if (waiting && m.step === 'camera' && m.adding === null) d.bring(takeLate()) }, [waiting, m.step, m.adding])
  // The camera is behind the web page: only then the page under this one goes away.
  const filming = ['camera', 'count', 'record', 'ending'].includes(m.step)
  useLayoutEffect(() => { document.documentElement.classList.toggle('film', filming); return () => document.documentElement.classList.remove('film') }, [filming])
  useEffect(() => { if (m.step === 'camera' && first()) setOpen('first'); if (m.step !== 'camera' && m.step !== 'edit') setOpen(null) }, [m.step])
  const seen = () => { shelf.set({ extra: { ...shelf.get().extra, videoMix: Date.now() } }); setOpen(null) }

  // The back button of Android. A sheet on top closes first. In a recording it stops the recording: the take stays.
  useBack(() => {
    if (m.importing === 'work') return d.cancel()
    if (m.adding !== null || m.step === 'ending') return
    if (m.step === 'count' || m.step === 'making') d.cancel(); else if (m.step === 'record') d.stop(); else if (m.step === 'edit') setOpen('discard'); else leave()
  })
  const shut = () => setOpen(null), add = <AddTrack m={m} top={f.pill} open={() => setOpen(m.track ? 'trim' : 'track')} remove={d.removeTrack} />
  const text = (s: string) => <><Round label="Close" left bare top={f.up + 23} run={leave}><Ic n="close" /></Round><p className="vm-no">{s}</p></>
  const under = { left: f.picture.x, top: f.picture.y, width: f.picture.w, height: f.picture.h } satisfies CSSProperties, film = m.film && inside(m.film, f.film)
  // A film without sound has no effects, and a volume only when it has a track.
  const loud = !!m.take?.clip, place = [23, 78, 132, 186, 241, 295], column = [
    (top: number) => <Round key="share" label="Share" on top={top} run={() => d.make('share')}><Ic n="go" /></Round>,
    (top: number) => <Round key="save" label="Download" top={top} run={() => d.make('save')}><Ic n="save" s={22} /></Round>,
    loud && ((top: number) => <Round key="fx" label="Open FX" top={top} on={!!m.preset} run={() => setOpen('fx')}><Fx /></Round>),
    (loud || m.track) && ((top: number) => <Round key="volume" label="Change Volume" on={open === 'volume'} top={top} run={() => setOpen('volume')}><Ic n="volume" s={22} /></Round>),
    (top: number) => <Round key="text" label="Add Text" top={top} run={() => { setItem(null); setOpen('text') }}><b className="aa">Aa</b></Round>,
    (top: number) => <Round key="stickers" label="Stickers" top={top} run={() => setOpen('stickers')}><Ic n="sticker" s={22} /></Round>,
  ].filter(b => !!b)
  const writes = open === 'text', still = writes || m.step === 'making' || m.adding !== null
  // On a tablet the buttons stand on the film, not at the far edges of the page.
  const inner = innerWidth < 620 ? 0 : filming || !film ? f.picture.x : film.x
  return <div className="vm" style={{ '--in': `${inner}px` } as CSSProperties}>
    <div className="vm-safe" ref={probe} />
    {m.step === 'denied' && text('Video Mix needs access to your camera to record video.')}
    {m.step === 'deaf' && text('Video Mix needs access to your microphone to record audio.')}
    {m.step === 'broken' && text('The camera did not start. Close other apps that use it and try again')}
    {m.step === 'start' && <Round label="Close" left bare top={f.up + 23} run={leave}><Ic n="close" /></Round>}

    {filming && <div className="vm-hole" style={under} />}
    {m.step === 'camera' && <>
      <Round label="Close" left bare={f.bare} top={f.up + 23} run={leave}><Ic n="close" /></Round>
      <Round label={m.flash ? 'Turn off Flash' : 'Turn on Flash'} bare={f.bare} top={f.up + 23} run={d.flash}><Ic n={m.flash ? 'flash' : 'noflash'} /></Round>
      <Round label="Change Camera" top={f.up + 78} run={d.flip}><Ic n="turn" s={22} /></Round>
      <Monitor top={f.up + 132} />
      <Round label="Open FX" top={f.up + 186} on={!!m.preset} run={() => setOpen('fx')}><Fx /></Round>
      <button className="vm-import" aria-label="Import" style={{ top: f.record + 8 }} onClick={() => d.bring()}><span><Ic n="picture" s={22} /></span></button>
      {add}
    </>}
    {m.step === 'count' && <button className="vm-cancel" aria-label="Cancel" onClick={d.cancel} />}
    {m.step === 'record' && <span className="vm-time" style={{ top: f.record - 34 }}>{`${clockText(m.time)} / ${clockText(LONG)}`}</span>}
    {(m.step === 'camera' || m.step === 'count') && <button className={m.step === 'count' ? 'vm-rec dim' : 'vm-rec'} aria-label={m.step === 'count' ? 'Cancel' : 'Record'} style={{ top: f.record }} onClick={m.step === 'count' ? d.cancel : d.record}><i />{m.step === 'count' && <><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="14" /></svg><b>{m.count}</b></>}</button>}
    {(m.step === 'record' || m.step === 'ending') && <button className="vm-rec stop" aria-label="Stop" style={{ top: f.record }} onClick={d.stop}><i /></button>}

    {(m.step === 'edit' || m.step === 'making') && m.film && <>
      <Film m={m} style={{ left: film!.x, top: film!.y, width: film!.w, height: film!.h, borderRadius: f.film.radius }} />
      <Layer items={m.items} box={film!} bin={{ x: innerWidth / 2, y: f.pill + 24 }} off={still} hidden={writes ? item?.id ?? null : null} change={d.items} write={i => { setItem(i); setOpen('text') }} moving={setMoving} remove={setItem} />
      {!writes && !moving && <>
        <Round label="Go Back" left top={f.up + 23} run={() => setOpen('discard')}><Ic n="back" /></Round>
        {column.map((b, n) => b(f.up + place[n]))}
        {add}
      </>}
    </>}
    {m.step === 'making' && <Bar text="Creating video..." part={m.part} cancel={d.cancel} />}
    {m.adding !== null && m.importing !== 'pick' && (m.importing ? <Bar text="Importing..." part={m.adding} cancel={d.cancel} /> : <Bar text="Adding track..." part={m.adding} />)}

    {open === 'first' && <First strip={f.strip} close={seen} />}
    {open === 'fx' && <Effects strip={f.strip} preset={m.preset} pick={d.preset} close={shut} />}
    {open === 'volume' && <Volumes m={m} change={d.volume} close={shut} />}
    {open === 'track' && <PickTrack add={how => { shut(); load(how) }} close={shut} />}
    {open === 'trim' && m.track && <Trim m={m} hear={d.trim} hush={d.hush} close={shut} />}
    {open === 'stickers' && <Stickers strip={f.strip} close={shut} pick={name => { d.items(added(m.items, { name })); shut() }} />}
    {writes && film && <TextPage item={item?.kind === 'text' ? item : null} size={film.w * TEXT} close={shut} done={(text, color) => {
      const old = item && m.items.find(i => i.id === item.id)
      if (old) d.items(text ? m.items.map(i => i === old ? { ...old, kind: 'text', text, color } : i) : m.items.filter(i => i !== old)); else if (text) d.items(added(m.items, { text, color }))
      shut()
    }} />}
    {!writes && item?.kind === 'sticker' && <Ask text="Remove this sticker?" onClose={() => setItem(null)} buttons={[['Cancel', () => setItem(null)], ['Remove', () => { d.items(m.items.filter(i => i.id !== item.id)); setItem(null) }]]} />}
    {open === 'discard' && <Ask text="Discard your recording?" onClose={shut} buttons={[['Cancel', shut], ['Discard', () => { shut(); d.discard() }]]} />}
  </div>
}

function Monitor({ top }: { top: number }) {
  const on = device.use(x => x.monitor)
  return <Round label="Use Headphones" top={top} on={on} run={toggleMonitor}><Icon name="headphones" size={22} /></Round>
}

function AddTrack({ m, top, open, remove }: { m: Mix; top: number; open: () => void; remove: () => void }) {
  return <div className="vm-add" style={{ top }}>
    <button aria-label={m.track ? own(m.track.name) : 'Add Track'} onClick={open}><Ic n="track" s={20} /><span className="t">{m.track ? own(m.track.name) : 'Add Track'}</span></button>
    {m.track && <button className="x" aria-label="Remove Track" onClick={remove}><Ic n="close" s={18} /></button>}
  </div>
}

/** The film has no sound: it follows the song of the core. */
function Film({ m, style }: { m: Mix; style: CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null), film = m.film!, cutMs = m.cutMs, { seconds } = m.take!, still = m.step === 'making' || m.adding !== null
  useEffect(() => {
    const v = ref.current!
    if (still) { v.pause(); return }
    let frame = 0
    const step = pilot(v, film, cutMs, seconds), look = () => step(engine.heardAt(performance.now()), performance.now() / 1000), tick = () => { frame = requestAnimationFrame(tick); look() }
    // An iPhone that saves power plays only after a touch. `play` also makes a film load.
    const touch = () => { if (v.paused) v.play().catch(() => {}) }
    touch()
    tick()
    // The first jump goes out with the length of the film, before the picture of the countdown shows.
    v.addEventListener('loadedmetadata', look)
    addEventListener('click', touch, true)
    return () => { cancelAnimationFrame(frame); v.removeEventListener('loadedmetadata', look); removeEventListener('click', touch, true) }
  }, [film.path, cutMs, seconds, still])
  return <video ref={ref} className="vm-film" src={address(film)} style={style} muted playsInline preload="auto" />
}

const Bar = ({ text, part, cancel }: { text: string; part: number; cancel?: () => void }) => <div className="vm-busy" role="progressbar" aria-label={text} aria-valuenow={Math.round(part * 100)}><span>{text}</span><div><i style={{ width: `${Math.max(3, part * 100)}%` }} /></div>{cancel && <button onClick={cancel}>Cancel</button>}</div>

function Effects({ preset, pick, close, strip }: { strip: number; preset: string | null; pick: (id: string | null) => void; close: () => void }) {
  const mine = shelf.use(s => s.presets), [ids] = useState(() => [...mine.map(idOf), ...PRESETS.map(p => p.name)]), row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { row.current!.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [])
  return <Sheet top={636 + strip} onClose={close}>
    <div className="vm-title">Sound Effects</div>
    <div className="vm-fx" ref={row}>
      <button aria-pressed={!preset} onClick={() => pick(null)}><i><Fx /></i><span>None</span></button>
      {ids.map(id => <button key={id} aria-pressed={preset === id} onClick={() => pick(id)}><i style={{ background: cover(id) }} /><span>{mine.some(p => idOf(p) === id) ? own(titleOf(id)) : titleOf(id)}</span></button>)}
    </div>
  </Sheet>
}

/** The change is heard at once. "Cancel" brings the old volumes back. */
function Volumes({ m, change, close }: { m: Mix; change: (v: Volume) => void; close: () => void }) {
  const [was] = useState(m.volume), no = () => { if (was !== m.volume) change(was); close() }
  useBack(no)
  return <>
    <button className="vm-cancel" aria-label="Close" onClick={close} />
    <div className="vm-volume" role="dialog" aria-label="Volume Level">
      <h2><Ic n="volume" s={22} /><span className="t">Volume Level</span></h2>
      {([...m.take && !m.take.clip ? [] : [['Video', 'video']], ...m.track ? [['Track', 'track']] : []] as [string, keyof Volume][]).map(([label, k]) => <label key={k}><span className="t">{label}</span><Slider label={label} value={m.volume[k]} tap start={.5} onChange={v => change({ ...m.volume, [k]: v })} /></label>)}
      <div><button onClick={no}>Cancel</button><button className="main" onClick={close}>Done</button></div>
    </div>
  </>
}

function PickTrack({ add, close }: { add: (load: Parameters<Director['add']>[0]) => void; close: () => void }) {
  const list = useSyncExternalStore(library.on, library.get)
  useBack(close)
  return <div className="page light bar24 vm-pick" data-top="bg">
    <button className="abs" aria-label="Go Back" style={{ left: 4, top: 28, width: 48, height: 48 }} onClick={close}><Ic n="back" /></button>
    <span className="t abs title">Pick a Track</span>
    <div className="list">
      <button onClick={() => add(fromFile)}><span className="pic"><Icon name="import" size={24} /></span><span><span className="t">Choose a File</span><small>A sound file from your phone</small></span></button>
      {list.map(p => <button key={p.id} disabled={!p.seconds} aria-label={own(p.name)} onClick={() => add(part => fromProject(p.id, p.name, part))}><Cover p={p} /><span><span className="t">{own(p.name)}</span><small>{`${clockText(p.seconds)} · ${ago(p.date)}`}</small></span></button>)}
      {!list.length && <p>Your saved projects show here.</p>}
    </div>
  </div>
}

function First({ close, strip }: { strip: number; close: () => void }) {
  const note = 'M9 18V5l11-2v13 M6 16a3 2.500 0 1 0 .01 0 M17 14a3 2.500 0 1 0 .01 0'
  return <Sheet top={235 + strip} onClose={close}>
    <div className="vm-art">
      <svg viewBox="0 0 324 346" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x="96" y="34" width="132" height="234" rx="20" fill="var(--track-1)" /><path d="M146 122v52l44-26z" fill="var(--text)" stroke="var(--text)" strokeWidth="8" />
        <g stroke="var(--brand)" strokeWidth="9"><path d="M24 132v34 M44 108v82 M64 128v42 M260 128v42 M280 98v102 M300 136v26" /></g>
        <g stroke="var(--tick-bar)" strokeWidth="1.500"><path transform="translate(240 28) scale(1.800)" d={note} /><path transform="translate(38 44) scale(1.200)" d={note} /></g>
      </svg>
      <div><i><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.800"><path d={note} /></svg></i><span><b>Your track</b>LabBand</span></div>
    </div>
    <div className="vm-say"><h1 className="vm-h">Make your music more discoverable</h1><p className="vm-p">Add your track to videos and share them, so listeners can explore it.</p></div>
  </Sheet>
}

export const slots = { videoMix: VideoMix }
