// View state of the beats pack, plus shared bits (icons, art, panel).
import type { CSSProperties, ReactNode } from 'react'
import { makeStore, project, type Track } from '../../store'
import { Icon, Slider } from '../../ui'
import { kindIcon } from '../../screens/Mixer'
import { closePanel } from '../../screens/Panel'
import type { Like } from './similar'
import './beats.css'
import { own } from '../../lang'

export const initial = {
  view: '' as string,                       // page of a slot: kits, samples
  pop: '' as string,                        // open menu, box or sheet
  // drum machine
  page: 0, rowSel: 0, vel: false, tip: false,
  // instrument: keyboard or note editor
  mode: 'keys' as 'keys' | 'midi', dials: true,
  // sampler and looper
  pad: 0, editing: false, edit: 'wave' as 'wave' | 'knobs' | 'color', fx: 'pads' as 'pads' | 'fx',
  // browsers
  tab: '' as string, sort: 'Random', packSort: 'Newest', like: null as Like | null, pack: '', mine: '' as '' | 'Favorites' | 'Recent' | 'Uploads' | 'Collections', pins: [] as string[],
  genre: 'Pop', bpm: '84 BPM', pkey: 'G♯ Minor', chosen: false,
}
export type S = typeof initial
const store = makeStore<S>(initial)
export const bx = { ...store, reset: (p: Partial<S> = {}) => store.set({ ...initial, ...p }) }
export const toggle = <T,>(a: T[], v: T) => a.includes(v) ? a.filter(x => x !== v) : [...a, v]
export const pop = (id: string) => bx.set({ pop: bx.get().pop === id ? '' : id })

const P: Record<string, string> = {
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4', drumm: 'M4 4h16v16H4zM4 9h16M8 13h1M12 13h1M16 13h1M8 16h1M12 16h1M16 16h1',
  speaker: 'M4 10v4h3l5 4V6l-5 4zM16 9v6M19 7v10', down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', right: 'M9 5l7 7-7 7', left: 'M15 5l-7 7 7 7',
  back: 'M20 12H5M11 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20',
  dots: 'M12 5v.1M12 12v.1M12 19v.1', check: 'M4 12.5l5 5L20 7', plus: 'M12 5v14M5 12h14', star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
  piano: 'M6 4h6v7c4 0 7 1 7 4v5H6z', keys: 'M4 5h16v14H4zM9.3 5v14M14.7 5v14M8 5v7h2.6V5M13.4 5v7H16V5', midi: 'M10 17V6l8-1M4 9h3M4 13h3M13 17h7M7.5 17a2.5 2 0 105 0 2.5 2 0 00-5 0',
  mesh: 'M9 4v.1M15 4v.1M12 5.500v.1M6 7v.1M9 8v.1M15 8v.1M18 7v.1M4 11v.1M7.500 11.500v.1M12 9.500v.1M12 14v.1M16.500 11.500v.1M20 11v.1M6 15.500v.1M9 16v.1M15 16v.1M18 15.500v.1M12 18v.1M9 20v.1M15 20v.1',
  smart: 'M4 5h16v14H4zM8 5v14M12 5v14M16 5v14', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', wave: 'M4 10v4M8 5v14M12 8v8M16 10v4M20 11v2',
  dotsgrid: 'M6 6v.1M12 6v.1M18 6v.1M6 12v.1M12 12v.1M18 12v.1M6 18v.1M12 18v.1M18 18v.1', pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  phones: 'M5 17v-4a7 7 0 0114 0v4M5 14h3v6H5zM16 14h3v6h-3z', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  roller: 'M5 4h13v6H5zM18 7h2v5h-8v3M10.5 15h3v6h-3z',
  dials: 'M12 6.200a6 6 0 100 12 6 6 0 000-12M12.300 12l4-1.900M12 2.600v.8M7 4.200l.5.7M17 4.200l-.5.7M3.800 7.800l.8.400M20.200 7.800l-.8.400M2.700 12.800h.8M20.500 12.800h.8M4 17.900l.7-.4M20 17.900l-.7-.4',
  norm: 'M6 4h12M6 20h12M12 8v8M9 10l3-3 3 3M9 14l3 3 3-3', crop: 'M7 3v14h14M3 7h14v14', rev: 'M5 9h14l-4-4M19 15H5l4 4', cut: 'M8 6l11 11M8 18L19 7M5.5 3.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5M5.5 15.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5',
  cloud: 'M7 18a4 4 0 01-.5-8 6 6 0 0111.500 1.500A3.3 3.300 0 0117 18zM9 14l2 2 4-4', sliders: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5v6M9 13v6', history: 'M5 8a8 8 0 111 9M5 4v5h5M12 8v5l3 2',
  swap: 'M4 12V9a2 2 0 012-2h13M16 4l3 3-3 3M20 12v3a2 2 0 01-2 2H5M8 20l-3-3 3-3',
  play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', ring: 'M12 3a9 9 0 019 9M21 12a9 9 0 01-9 9M12 21a9 9 0 01-9-9M3 12a9 9 0 019-9',
  hand: 'M7 13V7M10 12V4M13 12V5M16 13V8M7 12c0 9 9 11 10 1', guitar: 'M14 4l6 6M17 7l-6 6M11 13a3 3 0 00-5 1c-4 1-2 7 3 6 3-1 2-4 2-7z', note: 'M9 18V7h9M9 18a2.500 2 0 11-5 0 2.500 2 0 015 0M16 4v6M13 7h6',
  k0: 'M12 3.500a8.500 8.500 0 1 0 .01 0M12 9.500a2 2 0 1 0 .01 0M12 13.500v2.500M9 20c0-4.500 6-4.500 6 0M3.500 20.500v.1M20.500 20.500v.1',
  k1: 'M3.500 11c0-3.600 17-3.600 17 0v5.500c0 3.600-17 3.600-17 0zM3.500 11c0 3.400 17 3.400 17 0M8.500 14v4M12 14.500v4M15.500 14v4M4 4.500l8.500 6',
  k2: 'M3.500 9c0-3.600 17-3.600 17 0v6c0 3.600-17 3.600-17 0zM3.500 9c0 3.400 17 3.400 17 0M8.500 12v4.500M12 12.500v4.500M15.500 12v4.500',
  k3: 'M5.300 12.500l-1.800-2.800M8.500 11.500L5.500 6.700M11.500 10.500L8.700 5.500M14 10.500l-2-3.500M3.500 9.700c-1.500 2 3.500 11.300 9 11.300 5 0 7.500-4 6.500-8l-1.200-5c-1.500-.8-2.500 0-2.300 1.500M16.500 3.500v.1M20 4.500v.1M21.500 8v.1',
  k4: 'M3.500 9c0-3.600 17-3.600 17 0v6c0 3.600-17 3.600-17 0zM3.500 9c0 3.400 17 3.400 17 0M8 12.500v.6M12 13.300v.6M16 12.500v.6M8 16.500v.6M12 17.300v.6M16 16.500v.6',
  k5: 'M3.500 6.500c0-3.200 17-3.200 17 0v11c0 3.200-17 3.200-17 0zM3.500 6.500c0 3.200 17 3.200 17 0',
  k6: 'M3 12c0-2.800 18-2.800 18 0s-18 2.800-18 0zM12 4v8M12 17.500V21', k7: 'M3.500 8c0-3.200 17-3.200 17 0v7.500c0 3.200-17 3.200-17 0zM3.500 8c0 3.200 17 3.200 17 0',
  k8: 'M3 9.700c0-2.700 18-2.700 18 0s-18 2.700-18 0zM3 14.500c0 2.700 18 2.700 18 0M3 14.500v-.6M21 14.500v-.6M12 3v6.500M12 18v3',
  k9: 'M6.500 9.500c0-2.600 11-2.600 11 0v5c0 2.600-11 2.600-11 0zM6.500 9.500c0 2.600 11 2.600 11 0',
  k10: 'M3.800 17.700c-1.500-1.900 2.700-7.200 7.300-10.900s8.700-4.900 9.300-3.500-2.800 7.100-7.400 10.800-7.800 5.100-9.200 3.600zM9.500 7l3 3.500M14 13.500V21',
  k11: 'M8 7h8l3 12.500H5zM6 15.500h12M9.500 7a2.500 2.800 0 015 0',
}
export const I = ({ n, s = 24, w = 1.8, fill }: { n: string; s?: number; w?: number; fill?: boolean }) =>
  <svg width={s} height={s} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={n === 'dots' || n === 'dotsgrid' ? 3.4 : n === 'mesh' ? 2.2 : w} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[n]} /></svg>

/** Absolute box in screen px. */
export const at = (x: number, y: number, w?: number, h?: number): CSSProperties => ({ position: 'absolute', left: x, top: y, width: w, height: h })
export const T = ({ x, y, h = 19, s = 14, c, children, style }: { x: number; y: number; h?: number; s?: number; c?: string; children: ReactNode; style?: CSSProperties }) =>
  <span className="t" style={{ ...at(x, y), fontSize: s, lineHeight: `${h}px`, color: c, fontWeight: s < 13 || c === 'var(--muted)' ? 450 : 620, ...style }}>{children}</span>

const ART = [['#7a1f5c', '#f2a13a'], ['#123a6b', '#2fd0c0'], ['#3d1470', '#e0407a'], ['#0d4a35', '#b8d94a'], ['#8a2a12', '#ffb347'], ['#20242c', '#8b9bb8'], ['#4a0f1f', '#ff5a4e'], ['#0b2e52', '#7a6cff']]
export const art = (i: number) => `radial-gradient(circle at 70% 25%, ${ART[i % 8][1]}, transparent 60%), linear-gradient(${135 + i * 23}deg, ${ART[i % 8][0]}, ${ART[(i + 3) % 8][0]})`
/** Deterministic bar heights for drawn waveforms. */
export const bars = (seed: number, n: number) => Array.from({ length: n }, (_, i) => .2 + .8 * Math.abs(Math.sin(seed * 7 + i * 1.7) * Math.cos(i * .63 + seed)))
export const Wave = ({ seed, n, w, h, c = 'var(--muted)', mid }: { seed: number; n: number; w: number; h: number; c?: string; mid?: boolean }) =>
  <svg width={w} height={h} style={{ display: 'block' }} aria-hidden>{bars(seed, n).map((v, i) => <rect key={i} x={i * w / n} y={mid ? (h - v * h) / 2 : h - v * h} width={Math.max(1, w / n - 2)} height={v * h} fill={c} />)}</svg>

/** The height of the Velocity slider over the keys and the pads. 0 = it is off in the settings. */
export const slider = (p = project.get()) => p.settings.velocity ? 36 : 0
/** How hard the next notes of the fingers sound. One hand plays, and the other one moves it. */
export function Velocity({ top }: { top?: number }) {
  const hard = project.use(p => p.hard)
  return <div className="bx-hard" style={{ top }}><span className="t">Velocity</span><Slider label="Velocity" value={hard} step={.1} start={1} free onChange={hard => project.set({ hard })} /></div>
}
/** The name of the track ends where these buttons begin. */
export const room = (e: HTMLElement | null) => {
  const head = e?.parentElement
  if (!e || !head) return
  const o = new ResizeObserver(() => head.style.setProperty('--taken', `${e.offsetWidth + parseFloat(getComputedStyle(e).right) + 6}px`))
  o.observe(e)
  return () => { o.disconnect(); head.style.removeProperty('--taken') }
}

/** Top of an instrument panel: icon, track name, sound name, close. */
export function Head({ t, sub, onSub, y = 106, accent, children }: { t: Track; sub?: string; onSub?: () => void; y?: number; accent?: boolean; children?: ReactNode }) {
  // `bx-head`: on a low phone on its side the head goes up a little, so the pads stay high enough for a finger.
  return <>
    <span className="bx-grab" />
    <div className={y === 106 ? 'bx-head' : 'bx-top'}>
    <span style={{ ...at(6, y + 3), color: 'var(--c)', display: 'flex' }}><Icon name={kindIcon(t.kind)} size={28} /></span>
    <span className="t bx-name" style={{ top: y, right: children ? 'var(--taken, 190px)' : 60 }}>{own(t.name)}</span>
    {sub && <button className="bx-sound" style={{ top: y + 11, color: accent ? 'var(--c)' : undefined }} aria-label={sub} disabled={!onSub} onClick={onSub}><span className="t">{sub}</span>{onSub && <Icon name="chevron" size={13} />}</button>}
    {children}
    <button style={{ position: 'absolute', right: 0, top: y - 7, width: 48, height: 48 }} aria-label="Close" onClick={closePanel}><Icon name="close" size={24} /></button>
    </div>
  </>
}
