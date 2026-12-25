// Takes: all recordings of the same part. Rows under the region (editor of a voice track) and the four help pages.
import { useRef, useState } from 'react'
import { Pop, Sheet } from '../ui'
import { hold, muteClick } from '../feel'
import { dropTake, makeStore, pickTake, takesOf, type Region } from '../store'
import { Waveform } from './Timeline'

export const takesView = makeStore({ on: false })
/** Half as high as the region. Many takes make the rows thinner. */
export const rowHeight = (n: number) => Math.min(20, 58 / n)

export function TakeRows({ r, px, idle }: { r: Region; px: number; idle: boolean }) {
  const list = takesOf(r), h = rowHeight(list.length), [ask, setAsk] = useState<{ i: number; x: number; y: number } | null>(null)
  if (!r.takes) return null
  return <>
    {list.map((t, i) => <button key={i} className={i === r.used ? 'region take used' : 'region take'} aria-label={`Take ${i + 1}`} aria-pressed={i === r.used} style={{ left: r.start * px, width: r.dur * px, top: `calc(${38 + i * h}% + 2px)`, height: `calc(${h}% - 4px)` }}
      onPointerDown={e => { const { clientX, clientY } = e, box = e.currentTarget.offsetParent!.getBoundingClientRect(); if (idle) hold(e, () => { muteClick(); setAsk({ i, x: clientX - box.left, y: clientY - box.top }) }) }}
      onClick={e => { e.stopPropagation(); if (idle) pickTake(r.id, i) }}>
      <span className="wave"><Waveform r={{ ...r, ...t, notes: undefined }} px={px} /></span><b>{i + 1}</b></button>)}
    {ask && <Pop onClose={() => setAsk(null)} className="menu" origin="top left" style={{ left: ask.x, top: ask.y, width: 160 }}><button role="menuitem" className="danger" onClick={e => { e.stopPropagation(); setAsk(null); dropTake(r.id, ask.i) }}><span className="t">Remove Take</span></button></Pop>}
  </>
}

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
export function TakesHelp({ close }: { close: () => void }) {
  const [page, setPage] = useState(0), box = useRef<HTMLDivElement>(null)
  const next = () => { if (page === 3) return close(); const b = box.current!; b.scrollTo({ left: (page + 1) * b.clientWidth, behavior: 'smooth' }) }
  return <Sheet top={288} onClose={close}>
    <div ref={box} className="takes-pages" onScroll={e => setPage(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
      {PAGES.map(([title, text], i) => <section key={title}><Drawing page={i} /><h2 className="t">{title}</h2><p>{text}</p></section>)}
    </div>
    <div className="takes-dots" aria-label={`Page ${page + 1} of 4`}>{PAGES.map((_, i) => <i key={i} className={i === page ? 'on' : ''} />)}</div>
    <button className="takes-next" onClick={next}>{PAGES[page][2]}</button>
  </Sheet>
}
