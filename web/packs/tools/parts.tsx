import type { CSSProperties, ReactNode } from 'react'
import { makeStore, ui } from '../../store'
import { Icon, type IconName } from '../../ui'
import type { FolderAsk } from './folders'
import './tx.css'

export type Tx = {
  /** The open folder of the Library (or "My Projects", "Deleted Projects"), and the box for a folder. */ folder?: string; ask: FolderAsk | null
  page: string; id?: string; /** The version to download. Without it: the newest. */ rev?: string; menu: string | null; sheet: string | null; tip: string | null
  auto: boolean; string: number; mode: string; open: string | null; freq: boolean; chime: boolean
  playing: boolean; beat: number; bpm: number; beats: number; note: number; sub: number; sound: string
  preset: string; master: boolean; eq: boolean; eqOn: boolean; knobs: number[]; intensity: number; scroll: number
  split: number; speed: number; pitch: number; loop: boolean; mutes: string[]; progress: number; live: boolean
  genre: string; mood: string; tempo: number; part: number; marks: string[]; check: boolean
  sort: string; /** The text of the Library search. null = closed. */ find: string | null; name: string; desc: string; extra: boolean; step: number; toast: string | null
}
const start: Tx = {
  folder: undefined, ask: null,
  page: '', id: undefined, rev: undefined, menu: null, sheet: null, tip: null, auto: true, string: -1, mode: 'Guitar Standard', open: null, freq: true, chime: true,
  playing: false, beat: 0, bpm: 120, beats: 4, note: 4, sub: 1, sound: 'Side-stick',
  preset: 'Universal', master: true, eq: false, eqOn: true, knobs: [.5, .5, .5], intensity: 5, scroll: 0,
  split: 0, speed: 1, pitch: 0, loop: false, mutes: [], progress: 28, live: true,
  genre: 'Drift Phonk', mood: 'Bright', tempo: 138, part: 1, marks: [], check: false,
  sort: 'Date Modified', find: null, name: 'Night Drive', desc: '', extra: false, step: 0, toast: null,
}
const store = makeStore<Tx>(start)
export const tx = { ...store, reset: (p: Partial<Tx> = {}) => store.set({ ...start, ...p }) }

/** x and widths are in the 402 px design and stretch with the screen. */
export const pc = (n: number) => `${(n / 402) * 100}%`
/** The width of a square or round thing: on a tablet it does not stretch. */
export const least = (n: number) => `min(${pc(n)}, ${n}px)`
export const at = (x: number, y: number, w?: number, h?: number | string): CSSProperties => ({ position: 'absolute', left: pc(x), top: y, width: w === undefined ? undefined : pc(w), height: h })
export const c = (v: string, pct?: number, mix = 'transparent') => pct === undefined ? `var(--${v})` : `color-mix(in srgb, var(--${v}) ${pct}%, ${mix.startsWith('-') ? `var(${mix})` : mix})`

const PATHS = {
  back: 'M20 12H5 M11 5l-7 7 7 7', close: 'M5 5l14 14 M19 5 5 19', down: 'M5 9l7 7 7-7', up: 'M5 15l7-7 7 7',
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14', globe: 'M12 3a9 9 0 1 0 .01 0 M3 12h18 M12 3c-6 6-6 12 0 18 6-6 6-12 0-18',
  lock: 'M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3', person: 'M12 4a4 4 0 1 0 .01 0 M5 20c0-8 14-8 14 0',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5', copy: 'M9 9h11v11H9z M5 15H4V4h11v1', edit: 'M4 20l1-5L16 4l4 4L9 19z M14 6l4 4',
  search: 'M11 4a7 7 0 1 0 .01 0 M16 16l5 5', history: 'M4 6h16 M4 12h8 M4 18h8 M18 13a4 4 0 1 0 .01 0 M18 15v2h2',
  sort: 'M5 7h14 M5 12h10 M5 17h6', record: 'M12 3a9 9 0 1 0 .01 0 M10 15a2 2 0 1 0 .01 0 M12 17V8c1 3 5 2 4 6', check: 'M4 13l5 5L20 7',
  share: 'M14 5l7 6-7 6v-4c-6 0-9 2-11 6 0-7 4-10 11-10z', help: 'M12 3a9 9 0 1 0 .01 0 M9.500 9.500c0-3 5-3 5 0 0 2-2.500 2-2.500 4 M12 17v.2', reset: 'M5 12a7 7 0 1 0 2-5 M6 3v5h5', refresh: 'M19 12a7 7 0 1 1-2-5 M18 3v5h-5',
  hex: 'M12 2.500 20 7v10l-8 4.500L4 17V7z M12 9a3 3 0 1 0 .01 0', loop: 'M5 11V9a3 3 0 0 1 3-3h11 M16 3l3 3-3 3 M19 13v2a3 3 0 0 1-3 3H5 M8 21l-3-3 3-3', stopwatch: 'M9.500 7.400a7 7 0 1 1 0 11.200 M13.500 9v4.500 M11.500 3h4 M5 8.500h4 M2.500 13h5 M5 17.500h4', updown: 'M5.500 15a2.200 2.200 0 1 0 .01 0 M7.700 17V7 M16.500 4v5.500 M13.800 6.500l2.700-2.700 2.700 2.700 M16.500 14.500V20 M13.800 17.500l2.700 2.700 2.700-2.700',
  tracks: 'M3 4.500h18 M14 9.700h7 M3 12h9 M14 14.300h7 M3 19.500h18', recent: 'M4.800 7.500a8.500 8.500 0 1 1-1.300 5 M4 3v4.700h4.700 M12 7.500V12l3 2', marker: 'M12 8a3 3 0 1 0 .01 0 M12 11v10', swap: 'M4 8c2-4 8-4 10 0 M14 4v4h-4 M20 16c-2 4-8 4-10 0 M10 20v-4h4', music: 'M9 18V5l11-2v13 M6 16a3 2.500 0 1 0 .01 0 M17 14a3 2.500 0 1 0 .01 0',
  sun: 'M12 8a4 4 0 1 0 .01 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.500 1.500 M17.500 17.500 19 19 M5 19l1.500-1.500 M17.500 6.500 19 5', chill: 'M8 15a4 4 0 0 1 8 0 M3 15h18 M6 19h12 M12 5v3 M5 8l2 2 M19 8l-2 2', moon: 'M19 15A8 8 0 0 1 9 5a8 8 0 1 0 10 10z',
  clave: 'M3 18 21 6 M10 5l5 14', hat: 'M3 9c4-3 14-3 18 0z M3 12c4 3 14 3 18 0z M12 3v3 M12 15v6', wave: 'M2 13h3l2-7 3 13 3-15 3 13 2-6 2 2h2', mute: 'M3 9h4l5-4v14l-5-4H3z M17 9v6 M21 7v10 M4 3l17 18', snare: 'M3 9c0-4 18-4 18 0s-18 4-18 0v8c0 4 18 4 18 0V9 M7 12v7 M17 12v7 M12 13v7',
  spark: 'M10 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2z M19 3v4 M17 5h4', head: 'M7 3h6l5 5-9 9-6-5z M9 17l-3 4 M17 3h4v4', fork: 'M5 19l6-6 M8 9l8-7 M15 16l7-8 M8 9c-1 3 4 8 7 7',
  vol: 'M3 9h4l5-4v14l-5-4H3z M16 9c2 2 2 4 0 6 M19 6c4 4 4 8 0 12',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M4.500 11.500c0 5 3.500 7 7.500 7s7.500-2 7.500-7 M12 18.500V21', kit: 'M12 5.300a8.200 8.200 0 1 0 .01 0 M2.500 4 11 13v.2 M19.500 3.500 14 16v.2', neck: 'M3 21c1-1.500 0-2.500 2-4.500L17 5a2.900 2.900 0 0 1 4 4c-1 1.300-3 1.200-4 2-.5 2.500-1 5-3 6.500-2 1.300-4.500 1-5.500 3 M3.200 11.500v.01 M6 8.700v.01 M8.800 5.900v.01 M11.800 3.200v.01',
  folder: 'M3 18.500V6a1.500 1.500 0 0 1 1.500-1.500h4.700l2.300 2.500h8A1.500 1.500 0 0 1 21 8.500v10a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500z', folderPlus: 'M3 18.500V6a1.500 1.500 0 0 1 1.500-1.500h4.700l2.300 2.500h8A1.500 1.500 0 0 1 21 8.500v10a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500z M12 10.500v6 M9 13.500h6',
  plusDoc: 'M4 6h5l2-2h9v16H4z M12 17a2 2 0 1 0 .01 0 M14 17V9l3 2 M6 9v4 M4 11h4',
} as const
export type P = keyof typeof PATHS
export const Ic = ({ n, s = 24, w = 1.8, fill }: { n: P; s?: number; w?: number; fill?: boolean }) =>
  <svg width={s} height={s} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={PATHS[n]} /></svg>
export const Tri = ({ s = 28, d = 'M6 4l15 8-15 8z' }: { s?: number; d?: string }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="currentColor"><path d={d} /></svg>
/** The three dots of a menu, the plus of a button, and the two colors of the light pages. */
export const Dots = () => <svg width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
export const Plus = ({ s = 14 }) => <svg width={s} height={s} viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.8"><path d="M1 7h12M7 1v12" /></svg>
export const card: CSSProperties = { background: c('light-card') }, dark: CSSProperties = { background: c('light-text'), color: c('light-ink') }
export const PAUSE = 'M6 4h4v16H6z M14 4h4v16h-4z', PREV = 'M4 4h3v16H4z M20 4 9 12l11 8z', NEXT = 'M17 4h3v16h-3z M4 4l11 8-11 8z', STOP = 'M5 5h14v14H5z'

/** One line of text at a design position. `center` centers it on the screen, moved by x. */
export function T({ x = 0, y, h = 22, s = 16, center, color, w, children, style }: { x?: number; y: number; h?: number; s?: number; center?: boolean; color?: string; w?: number; children: ReactNode; style?: CSSProperties }) {
  return <span className="t" style={{ position: 'absolute', top: y + .7, left: center ? `calc(50% + ${x}px)` : pc(x), transform: center ? 'translateX(-50%)' : undefined, fontSize: s, lineHeight: `${h}px`, color, fontWeight: w, ...style }}>{children}</span>
}
/** Centered paragraph; use \n for the reference line breaks. */
export const Para = ({ y, s = 14, h = 19, color, children, style }: { y: number; s?: number; h?: number; color?: string; children: ReactNode; style?: CSSProperties }) =>
  <p className="tx-p" style={{ left: 0, right: 0, top: y + .7, fontSize: s, lineHeight: `${h}px`, color, ...style }}>{children}</p>
export function B({ x, y, w = 48, h = 48, label, on, run, style, children, role }: { x: number; y: number; w?: number; h?: number; label?: string; on?: boolean; run?: () => void; style?: CSSProperties; children?: ReactNode; role?: string }) {
  return <button aria-label={label} aria-pressed={on} role={role} onClick={run} style={{ ...at(x, y, w, h), ...style }}>{children}</button>
}
export const Box = ({ x, y, w, h, style, children, className }: { x: number; y: number; w: number; h: number | string; style?: CSSProperties; children?: ReactNode; className?: string }) => <div className={className} style={{ ...at(x, y, w, h), ...style }}>{children}</div>
export function Head({ title, sub, back, onBack, light }: { title: string; sub?: string; back?: boolean; onBack: () => void; light?: boolean }) {
  return <>
    <B x={4} y={28} label={back ? 'Go Back' : 'Close'} run={onBack} style={{ color: light ? c('light-text') : undefined }}><Ic n={back ? 'back' : 'close'} s={back ? 24 : 22} w={2} /></B>
    <T x={52} y={sub ? 31 : 40} h={24} s={18} w={600}>{title}</T>
    {sub && <T x={52} y={54} h={19} s={14} color={c('muted')}>{sub}</T>}
  </>
}
export type Item = { label: string; /** Quiet text at the right end. */ note?: string; icon?: P | IconName; own?: boolean; danger?: boolean; on?: boolean; check?: boolean; dot?: boolean; run?: () => void }
export function Pop({ x, y, w, items, right }: { x: number; y: number; w: number; items: Item[]; right?: boolean }) {
  const icon = (i: Item) => !i.icon ? null : i.icon in PATHS ? <Ic n={i.icon as P} /> : <Icon name={i.icon as IconName} />
  return <>
    <button className="tx-dismiss" aria-label="Close menu" onClick={() => tx.set({ menu: null })} />
    <div className="tx-menu" role="menu" style={at(x, y, w)}>
      {items.map(i => <button key={i.label} role="menuitem" className={i.danger ? 'danger' : i.on ? 'on' : ''} onClick={() => { tx.set({ menu: null }); i.run ? i.run() : ui.set({ toast: `${i.label} is not available yet` }) }}>
        {!right && icon(i)}<span className="t">{i.label}</span>{i.dot && <i style={{ width: 6, height: 6, borderRadius: 3, background: c('link'), marginLeft: -6 }} />}{i.note && <small className="note">{i.note}</small>}
        {right && <span style={{ marginLeft: 'auto', display: 'flex' }}>{icon(i)}</span>}{i.check && <span style={{ marginLeft: 'auto', display: 'flex' }}><Ic n="check" /></span>}
      </button>)}
    </div>
  </>
}
/** The real loudness of a file between two places (0..1). */
export function Peaks({ x, y, w, h, values, from = 0, to = 1, color, bg }: { x: number; y: number; w: number; h: number | string; values: Uint8Array | null; from?: number; to?: number; color: string; bg?: string }) {
  const n = 160, a = Array.from({ length: n + 1 }, (_, i) => { if (!values?.length) return 1; const p = (from + (to - from) * i / n) * values.length, q = p + (to - from) / n * values.length; let top = 0; for (let k = Math.floor(p); k < Math.max(p + 1, q); k++) top = Math.max(top, values[k] ?? 0); return 1 + top / 255 * 46 })
  return <svg style={{ ...at(x, y, w, h), background: bg }} viewBox={`0 0 ${n} 100`} preserveAspectRatio="none"><polygon points={[...a.map((v, i) => `${i},${50 - v}`), ...a.map((_, i) => `${n - i},${50 + a[n - i]}`)].join(' ')} fill={color} /></svg>
}
/** Our own drawn waveform. */
export function Wave({ x, y, w, h, color, bg, spikes = 40, decay }: { x: number; y: number; w: number; h: number; color: string; bg?: string; spikes?: number; decay?: boolean }) {
  const n = spikes * 6
  const amp = (i: number) => { const k = i % 6; const a = decay ? Math.exp(-((i % 24) / 9)) : [1, .55, .3, .75, .45, .25][k]; return a * (.65 + .35 * Math.abs(Math.sin(i * 2.7))) }
  const top = Array.from({ length: n + 1 }, (_, i) => `${i},${50 - amp(i) * 46}`)
  const bottom = Array.from({ length: n + 1 }, (_, i) => `${n - i},${50 + amp(n - i) * 46}`)
  return <svg style={{ ...at(x, y, w, h), background: bg }} viewBox={`0 0 ${n} 100`} preserveAspectRatio="none"><polygon points={[...top, ...bottom].join(' ')} fill={color} /></svg>
}
