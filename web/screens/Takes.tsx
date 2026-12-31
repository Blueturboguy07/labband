// Takes: all recordings of the same part. Rows under the lane in the arrangement, and the four help pages.
import { useRef, useState } from 'react'
import { Icon, Pop, Sheet } from '../ui'
import { hold, muteClick } from '../feel'
import { dropTake, makeStore, pickTake, project, takesOf, ui, type Track } from '../store'
import { Waveform } from './Timeline'

/** The tracks that show their takes under their lane in the arrangement. */
export const takeLanes = makeStore<{ open: string[] }>({ open: [] })
export const TAKE = 36
const most = (t: Track) => Math.max(0, ...t.regions.map(r => r.takes?.length ?? 0))
/** How many rows of takes show under a track. */
export const takeRows = (t: Track) => !t.collapsed && takeLanes.get().open.includes(t.id) ? most(t) : 0
export const hasTakes = (t: Track) => most(t) > 0
export const showTakes = (id: string, on: boolean) => takeLanes.set({ open: [...takeLanes.get().open.filter(x => x !== id), ...(on ? [id] : [])] })

/** The takes of one track: tap = use it, hold = the bin comes. */
export function TakeLane({ t, px, top }: { t: Track; px: number; top: number }) {
  const [ask, setAsk] = useState<{ r: string; i: number; x: number } | null>(null), idle = project.use(p => p.transport !== 'recording' && p.transport !== 'countin')
  return <>
    {t.regions.flatMap(r => !r.takes ? [] : takesOf(r).map((l, i) => <button key={r.id + i} className={['tk', i === r.used && 'used', ask?.r === r.id && ask.i === i && 'held'].filter(Boolean).join(' ')} aria-label={`Take ${i + 1}`} aria-pressed={i === r.used} style={{ left: r.start * px, width: r.dur * px + 1, top: top + i * TAKE }}
      onPointerDown={e => { const x = e.clientX - e.currentTarget.offsetParent!.getBoundingClientRect().left; if (idle) hold(e, () => { muteClick(); setAsk({ r: r.id, i, x }) }) }}
      onClick={e => { e.stopPropagation(); if (!idle) return; pickTake(r.id, i); project.set({ selectedTrack: t.id, selectedRegion: r.id }) }}><span className="wave"><Waveform r={{ ...r, ...l, notes: undefined }} px={px} /></span></button>))}
    {ask && <Pop onClose={() => setAsk(null)} className="tk-bin" origin="bottom" style={{ left: ask.x - 26, top: top + ask.i * TAKE - 39 }}><button aria-label="Remove Take" onClick={e => { e.stopPropagation(); setAsk(null); dropTake(ask.r, ask.i) }}><Icon name="trash" size={24} /></button></Pop>}
  </>
}
/** The numbers of the takes at the left edge. */
export const TakeNumbers = ({ n }: { n: number }) => <div className="tk-nums" style={{ height: n * TAKE }}>{Array.from({ length: n }, (_, i) => <b key={i} style={{ top: i * TAKE + 8 }}>{i + 1}</b>)}</div>
/** The bar under the takes. Rows that fill more than half of the screen push that place out of sight. Then the bar stays above the round button, so a person sees what the numbers are and how they go away (report 5dd4c773). A phone on its side has room for one or two rows, so there it always stays.
 *  `inside`: in the open mixer. There the takes have empty rows, and under them is the next card, so the bar is in the last row. */
export const TakesBar = ({ id, top, n, wide, inside }: { id: string; top: number; n: number; wide?: boolean; inside?: boolean }) => <div className={inside ? 'tk-foot in' : 'tk-foot'} style={{ top, height: n * TAKE + (inside ? -4 : 31) }}><div className={wide || inside || n * TAKE > innerHeight / 2 ? 'tk-bar stay' : 'tk-bar'}>
  <button onClick={e => { e.stopPropagation(); ui.set({ slot: 'takes' }) }}><Icon name="lines" size={16} /><span className="t">Takes</span><Icon name="info" size={15} /></button>
  <button aria-label="Hide Takes" onClick={e => { e.stopPropagation(); showTakes(id, false) }}><Icon name="close" size={16} /></button></div></div>

const PAGES = [
  ['About Takes', 'Takes are multiple recordings of the same section. Edit and combine your favorite takes for the perfect recording.', 'See How It Works'],
  ['Select Takes', 'The Takes button will show the recorded takes. Select a take to use it.', 'Next'],
  ['Edit Takes', 'To slice a take, set the playhead and use the region menu. To move a take, move the region.', 'Next'],
  ['Remove Takes', 'To remove unused takes, press and hold a take or use the region and track menus. Note that takes are lost when reinstalling the app.', 'Got It'],
]
const wave = (x: number, w: number, y: number, h: number, seed: number) => { let s = ''; for (let i = 0; i <= w; i += 4) { const a = h / 2 * (.15 + .75 * Math.abs(Math.sin(i * .11 + seed) * Math.cos(i * .037 + seed * 2))); s += `M${x + i} ${y - a}V${y + a}` } return s }
/** An own drawing for each page: the region on top, its takes under it. */
function Drawing({ page }: { page: number }) {
  const cut = page === 2 ? 150 : 0, rows = page === 3 ? 1 : 2, used = page ? 1 : 0
  const box = (y: number, h: number, seed: number, on: boolean, key: string) => (cut ? [[40, cut - 4], [40 + cut, 250 - cut]] : [[40, 250]]).map(([x, w], k) => { const lit = cut && !key.startsWith('top') ? (k ? on : !on) : on; return <g key={key + k} opacity={lit ? 1 : .38}><rect x={x} y={y} width={w} height={h} rx="6" fill="color-mix(in srgb, var(--track-2) 45%, #000)" /><path d={wave(x + 6, w - 12, y + h / 2, h - 10, cut && !k ? 3 - seed : seed)} stroke="var(--track-2)" strokeWidth="2.400" strokeLinecap="round" /></g> })
  return <svg width="330" height="190" viewBox="0 0 330 190" fill="none" aria-hidden>
    {box(14, 72, used ? 2 : 1, true, 'top')}
    {Array.from({ length: rows }, (_, i) => box(96 + i * 44, 36, i + 1, i === used || rows === 1, 'row' + i))}
    {page === 2 && <path d="M188 4V184" stroke="var(--text)" strokeWidth="2" />}
    {page === 3 && <rect x="40" y="140" width="250" height="36" rx="6" stroke="var(--danger)" strokeWidth="2" strokeDasharray="6 6" />}
    {(page === 1 || page === 3) && <circle cx="236" cy="158" r="16" fill="var(--text)" opacity=".85" />}
  </svg>
}
/** Help in a few pages: a drawing, a title and a text. A swipe or the button goes on. */
export function Pages({ pages, draw, top, pill, close }: { pill?: boolean; pages: string[][]; draw: (page: number) => React.ReactNode; top: number; close: () => void }) {
  const [page, setPage] = useState(0), box = useRef<HTMLDivElement>(null)
  const next = () => { if (page === pages.length - 1) return close(); const b = box.current!; b.scrollTo({ left: (page + 1) * b.clientWidth, behavior: 'smooth' }) }
  return <Sheet top={top} onClose={close}>
    <div ref={box} className="takes-pages" onScroll={e => setPage(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
      {pages.map(([title, text], i) => <section key={title}>{draw(i)}<h2 className="t">{title}</h2><p>{text}</p></section>)}
    </div>
    <div className="takes-dots" aria-label={`Page ${page + 1} of ${pages.length}`}>{pages.map((_, i) => <i key={i} className={i === page ? 'on' : ''} />)}</div>
    <button className={pill ? 'takes-next pill' : 'takes-next'} onClick={next}>{pages[page][2]}</button>
  </Sheet>
}
export const TakesHelp = ({ close }: { close: () => void }) => <Pages pages={PAGES} top={288} close={close} draw={page => <Drawing page={page} />} />
