// The chain editor: cards of the effects, one open effect with its settings, blend. Behavior: map/journeys/J2-vocal-sound.md.
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { device, toggleMonitor } from '../../device'
import { cardAfter, limiterBars } from '../../rules'
import { Icon, Pop, Slider, Toggle } from '../../ui'
import { OUT, SLOP, drag, hold, still, useTwice } from '../../feel'
import { BANDS, FX, MS, ONE_KNOB, START, dropsOf, help, standard, type Drop, type Param } from './data'
import { engine, levels } from '../../engine'
import { clock, makeStore, ui, useClock, type OwnPreset } from '../../store'
import { laneOf, lineAt, settingsOf, valueOn } from '../../auto'
import { own as asIs } from '../../lang'
import { cover, current, drafts, gesture, kept, letGo, presetOf, renamePreset, titleOf, vx, type Link } from './state'
import { B, Choices, Full, I, Mark, Setting, T, at, clamp, type Moving } from './parts'
import { Face, Marks, TINT, dialColor } from './faces'
import { useWide } from '../../wide'

const set = vx.set
export function Blend({ y, label, from, box, edge, info }: { y: number; label: number | string; from: number | string; box: number; edge: number; info?: boolean }) {
  const v = vx.use(), points = current()?.auto?.blend, moves = !!points?.length, now = useClock(t => moves ? Math.round(lineAt(points, t) * 100) / 100 : -1), blend = moves ? now : v.blend, [ask, setAsk] = useState(false)
  return <>
    <T x={label} y={y} h={15} style={{ fontSize: 12, lineHeight: '15px', fontWeight: 600, letterSpacing: 0 }}>Blend</T>
    <Slider label="Blend" className={moves ? 'moved' : ''} value={blend} start={1} onChange={blend => moves ? setAsk(true) : set({ blend })} style={at({ x: from, y: y - 5, r: box + edge + 14 })} />
    <div className="vx-val" style={at({ r: edge, y: y - 7, w: box, h: 28 })}>{Math.round(blend * 100)} <em>%</em></div>
    {moves && ask && <Mark m={{ lane: 'blend', open: ask, ask: setAsk }} bare style={{ ...at({ x: from, y: y - 4 }), zIndex: 5 }} />}
    {info && <T x={label} r={edge} y={y + 25} h={15} cls="vx-help" style={{ textAlign: 'center' }}>How much of the whole chain you hear</T>}
  </>
}

type Item = [icon: string, label: string, run: () => void, danger?: boolean]
/** The small menu under three dots, with icons. */
export function Items({ items, onClose, style, origin }: { items: Item[]; onClose: () => void; style: React.CSSProperties; origin?: string }) {
  return <Pop onClose={onClose} origin={origin} className="vx-pop" style={style}>
    {items.map(([icon, label, run, danger]) => <button key={label} role="menuitem" className={danger ? 'danger' : ''} onClick={() => { onClose(); run() }}><I n={icon} size={22} /><span className="vx-t">{label}</span></button>)}
  </Pop>
}

const GAP = 8
/** Hold a card and drag it to another place. A swipe scrolls the row. The chosen card stands at the left edge, after `wait` ms (a swipe ends first). */
function Cards({ chain, sel, wait, pick, move }: { chain: Link[]; sel?: Link; wait: { current: number }; pick: (i: number) => void; move: (from: number, to: number) => void }) {
  const box = useRef<HTMLDivElement>(null), [held, setHeld] = useState<{ i: number; to: number } | null>(null), busy = useRef(false)
  useEffect(() => { // the browser must not scroll while a card is held
    const node = box.current!, stop = (e: TouchEvent) => { if (busy.current) e.preventDefault() }
    node.addEventListener('touchmove', stop, { passive: false })
    return () => node.removeEventListener('touchmove', stop)
  }, [])
  const high = useWide() ? 48 : 56, wide = (l: Link) => (FX[l.name].w || 48) * high / 56, first = useRef(true), index = chain.indexOf(sel!)
  useLayoutEffect(() => {
    const left = chain.slice(0, Math.max(0, index)).reduce((x, l) => x + wide(l) + GAP, 0), quick = first.current, ms = wait.current
    first.current = false; wait.current = 0
    if (still()) return
    if (quick) { box.current!.scrollLeft = left; return } // before the first picture
    const t = setTimeout(() => box.current?.scrollTo({ left, behavior: 'smooth' }), ms)
    return () => clearTimeout(t)
  }, [sel?.uid, index, chain.length])
  const lift = (e: PointerEvent<HTMLElement>, i: number) => {
    const node = e.currentTarget, pointer = { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId }, start = box.current!.scrollLeft
    hold(pointer, () => {
      busy.current = true
      pick(i)
      let to = i
      setHeld({ i, to })
      const centers = chain.map((_, k) => 16 + chain.slice(0, k).reduce((x, l) => x + wide(l) + GAP, 0) + wide(chain[k]) / 2)
      const follow = (m: globalThis.PointerEvent) => {
        if (m.pointerId !== pointer.pointerId) return
        const dx = m.clientX - pointer.clientX + box.current!.scrollLeft - start, x = centers[i] + dx
        node.style.transform = `translateX(${dx}px) scale(1.1)`
        const next = centers.filter((c, k) => k !== i && (k < i ? c < x : c < x)).length
        if (next !== to) { to = next; setHeld({ i, to }) }
      }
      const end = () => {
        window.removeEventListener('pointermove', follow); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end)
        busy.current = false
        const was = node.getBoundingClientRect().left
        flushSync(() => { node.style.transform = ''; setHeld(null); if (to !== i) move(i, to) })
        node.animate([{ transform: `translateX(${was - node.getBoundingClientRect().left}px) scale(1.1)` }, { transform: 'none' }], { duration: 160, easing: OUT })
      }
      window.addEventListener('pointermove', follow); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
    }, true)
  }
  let x = 16
  return <div ref={box} className="vx-scroll-x vx-cards">
    <div style={{ position: 'relative', height: high, width: chain.reduce((w, l) => w + wide(l) + GAP, 32 - GAP) }}>
      {chain.map((l, i) => {
        const left = x, w = wide(l)
        x += w + GAP
        const aside = !held || i === held.i ? 0 : i > held.i && i <= held.to ? -1 : i < held.i && i >= held.to ? 1 : 0
        return <button key={l.uid} aria-label={l.name} className={`vx-thumb ${l === sel ? 'sel' : ''} ${held?.i === i ? 'held' : ''} ${l.on ? '' : 'off'}`} onContextMenu={e => e.preventDefault()}
          style={{ ...at({ x: left, y: 0, w, h: high }), ...(held && held.i !== i ? { transform: `translateX(${aside * (wide(chain[held.i]) + GAP)}px)`, transition: 'transform .2s' } : {}) }}
          onPointerDown={e => lift(e, i)} onClick={() => pick(i)}><Face name={l.name} size={high === 48 ? w : undefined} /></button>
      })}
    </div>
  </div>
}

const MOVE = 300
/** The open effects side by side. The finger moves the row and one swipe goes one card on. Only the cards next to the open one are drawn. `near` tells which card is in the middle now. */
function Pages({ chain, sel, wait, near, pick }: { chain: Link[]; sel: number; wait: { current: number }; near: (i: number | null) => void; pick: (i: number) => void }) {
  const row = useRef<HTMLDivElement>(null), run = useRef<Animation | null>(null), at = (i: number) => `translateX(${-i * 100}%)`
  // Another card without a swipe: no motion.
  useLayoutEffect(() => { if (!wait.current) run.current?.cancel() }, [sel, chain.length])
  const down = (e: PointerEvent) => {
    const node = row.current!, w = node.offsetWidth
    let from = sel, x = sel, mid = sel
    drag(e, {
      axis: 'x',
      start: () => { from = -new DOMMatrix(getComputedStyle(node).transform).m41 / w; run.current?.cancel() }, // the finger takes a moving card
      move: dx => {
        const to = from - (dx - Math.sign(dx) * SLOP) / w, end = chain.length - 1
        x = to < 0 ? to / 4 : to > end ? end + (to - end) / 4 : to
        node.style.transform = at(x)
        const m = Math.min(end, Math.max(0, Math.round(x)))
        if (m !== mid) near(mid = m)
      },
      end: ({ dx, vx: speed, ok }) => {
        const to = ok ? cardAfter(x, sel, dx, speed, chain.length, w) : sel
        wait.current = to === sel ? 0 : MOVE
        node.style.transform = at(to)
        if (Math.abs(to - x) > .001) run.current = node.animate([{ transform: at(x) }, { transform: at(to) }], { duration: MOVE, easing: OUT })
        near(null); pick(to)
      },
    })
  }
  return <div className="vx-pages" onPointerDown={down}><div ref={row} style={{ transform: at(sel) }}>
    {chain.map((l, i) => Math.abs(i - sel) < 2 && <div key={l.uid} className="vx-scroll-y vx-open" inert={i !== sel} style={{ left: `${i * 100}%` }}><Effect l={l} /></div>)}
  </div></div>
}

/** Presets that wait for the answer to "Delete this preset?". */
export const gone = makeStore<{ ids: string[] }>({ ids: [] })

export function Editor() {
  const v = vx.use(), index = Math.min(v.sel, v.chain.length - 1), [mid, setMid] = useState<number | null>(null), sel = v.chain[mid ?? index], name = v.preset ? asIs(titleOf(v.preset)) : v.chain.length ? 'Custom' : 'None', down = v.fxInfo ? 20 : 0, wait = useRef(0), wide = useWide(), up = wide ? 244 : 0
  const loaded = presetOf(v.preset), draft = drafts.use()[v.preset ?? ''], own = loaded?.mine && !draft ? loaded as OwnPreset : null
  const change = (chain: Link[], more = {}) => set({ chain, ...more })
  const hear = device.use(d => d.monitor)
  const back = () => { set({ page: 'browser', fxInfo: false, menu: false, presetTab: v.chain.length && (!v.preset || v.dirty) ? 'My Presets' : v.presetTab }); letGo() }
  useLayoutEffect(() => { if (!still()) letGo() }, []) // Undo in the song can bring back a changed preset
  const add = () => set({ page: 'picker', from: 'editor', group: '', query: '', searching: false })
  return <Full back={back} bar late>
    <B x={4} y={4} w={48} h={48} label="Go Back" onClick={back}><I n="back" /></B>
    <i style={{ ...at({ x: 53, y: 16, w: 24, h: 24 }), background: cover(v.preset ?? 'Custom'), borderRadius: 4 }} />
    <T x={81} y={17} h={23} cls="vx-title" style={{ maxWidth: wide ? 'calc(44.7% - 89px)' : 'calc(100% - 232px)', display: 'flex' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>{v.dirty && '*'}</T>
    <B r={100} y={4} w={48} h={48} label="Refine" onClick={() => set({ page: 'gen', from: 'editor', refine: true, query: '' })}><I n="spark" /></B>
    <B r={52} y={4} w={48} h={48} label="Monitoring" onClick={toggleMonitor}><span style={{ display: 'flex', color: hear ? 'var(--accent)' : undefined }}><Icon name="headphones" size={26} /></span></B>
    <B r={4} y={4} w={48} h={48} label="View More" onClick={() => set({ menu: true })}><I n="vdots" /></B>
    {wide ? <Blend y={21} label="44.7%" from="calc(44.7% + 46px)" box={53} edge={152} info={v.fxInfo} /> : <Blend y={71} label={16} from={62} box={53} edge={16} info={v.fxInfo} />}
    <div className="vx-board" style={{ top: (wide ? 56 : 104) + down }}>
      <Cards chain={v.chain} sel={sel} wait={wait} pick={i => set({ sel: i })} move={(from, to) => { const c = [...vx.get().chain]; c.splice(to, 0, ...c.splice(from, 1)); change(c, { sel: to }) }} />
      <B r={16} y={wide ? 26 : 22} w={wide ? 36 : 40} h={wide ? 48 : 56} label="Add effect" cls="vx-add" onClick={add}><Icon name="plus" /></B>
      {sel ? <Pages chain={v.chain} sel={index} wait={wait} near={setMid} pick={i => set({ sel: i })} />
        : <>
          <i className="vx-blob" style={at({ x: 'calc(50% - 48px)', y: 280 - up, w: 96, h: 80 })}><I n="fx" size={38} /></i>
          <T x={16} r={16} y={382 - up} h={23} cls="vx-h">Add your first effect</T>
          <T x={24} r={24} y={413 - up} style={{ textAlign: 'center', whiteSpace: 'normal' }}>Reverbs, EQs, Distortion, and more to customize your sound.</T>
          <B x="calc(50% - 124px)" y={468 - up} w={127} h={38} cls="vx-chip2" onClick={() => set({ page: 'gen', from: 'editor', refine: false, query: '' })}><I n="spark" size={18} /><span className="vx-t">Generate</span></B>
          <B x="calc(50% + 11px)" y={468 - up} w={112} h={38} cls="vx-chip2" onClick={add}><I n="search" size={18} /><span className="vx-t">Explore</span></B>
        </>}
    </div>
    {v.menu && <Items onClose={() => set({ menu: false })} style={{ right: 16, top: 52, width: 210 }} items={[
      ['spark', 'Refine With Prompt', () => set({ page: 'gen', from: 'editor', refine: true, query: '' })],
      own && v.dirty && v.chain.length ? ['check', 'Save', () => { renamePreset(v.preset!, { ...own, chain: kept(v.chain) }); ui.set({ toast: 'Preset saved' }) }] : ['copy', 'Save as', () => set({ page: 'save', from: 'editor' })],
      ...(own && !v.dirty ? [['pen', 'Edit Details', () => set({ page: 'save', from: 'editor', edit: true })] as Item] : []),
      ['clear', 'Clear All', () => change([], { sel: 0 })],
      ...(own && !v.dirty ? [['trash', 'Delete', () => gone.set({ ids: [v.preset!] }), true] as Item] : [])]} />}
  </Full>
}

type Get = (k: string) => number | string
const Effect = memo(function Effect({ l }: { l: Link }) {
  const v = vx.view(s => ({ fxInfo: s.fxInfo, drop: s.drop && vx.isOpen(l.uid) ? s.drop : null })), f = FX[l.name], tint = TINT[l.name], one = ONE_KNOB.has(l.name), [band, setBand] = useState(1), many = !!BANDS[l.name], zigzag = l.name === 'Graphic EQ', flat = useWide()
  const patch = (q: Partial<Link>) => set({ chain: vx.get().chain.map(x => x.uid === l.uid ? { ...x, ...q } : x) })
  const remove = () => { const { chain } = vx.get(), i = chain.findIndex(x => x.uid === l.uid); set({ chain: chain.filter(x => x.uid !== l.uid), sel: Math.max(0, i - 1) }) }
  // A setting with points shows the value of its line at the playhead, and a finger does not change it.
  const lines = settingsOf(l.name).filter(s => l.auto?.[s.key]?.length), live = (t: number) => lines.map(s => valueOn(s, lineAt(l.auto![s.key], t)))
  useClock(t => lines.length ? live(t).join() : '')
  const now = live(clock.get()), [ask, setAsk] = useState(''), moving = (key: string): Moving | undefined => lines.some(s => s.key === key) ? { lane: laneOf(l, key), open: ask === key, ask: open => setAsk(open ? key : '') } : undefined
  const get: Get = k => { const i = lines.findIndex(s => s.key === k); return i < 0 ? l.vals[k] ?? standard(l.name, k) ?? 0 : now[i] }
  // A new value switches an effect on that is off, like in BandLab. A setting that keeps its line does not.
  const put = (vals: Link['vals']) => {
    const held = Object.keys(vals).find(moving), free = Object.entries(vals).filter(([k]) => !moving(k))
    if (held) setAsk(held)
    if (free.length) patch({ on: true, vals: { ...vx.get().chain.find(c => c.uid === l.uid)!.vals, ...Object.fromEntries(free) } })
  }
  const rows: { y: number; p?: Param; d?: Drop }[] = [...f.params.map(p => ({ y: p.y, p: /^1: /.test(p.n) && band > 1 ? { ...p, n: p.n.replace('1', String(band)) } : p })), ...dropsOf(l).map(d => ({ y: d.y, d }))].sort((a, b) => a.y - b.y)
  const drop = v.drop ? dropsOf(l).find(d => d.n === v.drop) ?? (v.drop.endsWith(': Type') ? { n: v.drop, d: '', y: 0, o: ['Lowshelf', 'Peak', 'Highshelf', 'Lowpass', 'Highpass', 'Notch'].map(x => [x, '']) } : null) : null
  return <section className={`vx-fx ${tint ? 'tint' : ''} ${tint?.ink ? 'ink' : ''} ${zigzag ? 'zigzag' : ''} ${l.on ? '' : 'off'}`} style={tint ? { '--fx': tint.bg, minHeight: flat ? undefined : one ? 502 : 470 } as React.CSSProperties : undefined}>
    <Toggle label={`${l.name} enabled`} checked={l.on} onChange={on => patch({ on })} />
    <B x={48} y={2} w={48} h={48} label="Effect info" onClick={() => set({ fxInfo: !v.fxInfo })}><Icon name="info" size={22} /></B>
    <B r={2} y={1} w={48} h={48} label="Delete effect" onClick={remove}><I n="trash" size={20} /></B>
    <div className="vx-off">
      <T x={97} r={97} y={17.5} h={22} style={{ textAlign: 'center', fontSize: 16, fontWeight: 600, letterSpacing: 0 }}>{l.name}</T>
      <span className="vx-cat" style={{ top: 42 }}>{f.cat}</span>
      {v.fxInfo && <T x={16} r={16} y={64} h={15} cls="vx-help" style={{ textAlign: 'center' }}>{f.desc}</T>}
      <div style={{ paddingTop: 74 + (v.fxInfo ? 24 : 0), paddingBottom: zigzag ? 61 : 12 }}>
        {one && <OneKnob name={l.name} value={Number(get('amount'))} onChange={amount => put({ amount })} moving={moving('amount')} />}
        <Special uid={l.uid} name={l.name} get={get} put={put} band={band} setBand={setBand} />
        {rows.map(({ p, d }) => d ? <Row key={d.n} d={d} value={String(get(d.n))} pick={o => put({ [d.n]: o })} info={v.fxInfo} />
          : p!.n.endsWith('Crossover') ? band < 4 && <div key={p!.n} className="vx-row" style={{ height: 64 }}><T x={24} y={19} h={19} cls="vx-m">{p!.n}</T><div className="vx-val" style={at({ r: 24, y: 14, h: 28 })}>{Math.round(Number(get(p!.n)))} <em>Hz</em></div></div>
          : <Fragment key={p!.n}>{l.name === 'Multi-Band Comp' && p!.n === 'Input' && <hr className="vx-hr" />}<Line of={l.uid} moving={moving(p!.n)} p={p!} start={Number(START[l.name]?.[p!.n] ?? standard(l.name, p!.n))} get={get} put={put} info={v.fxInfo} dim={l.name === 'Visual EQ' && p!.n.endsWith('Width') && /shelf/.test(String(get(`${band}: Type`))) || l.name === 'Multi Filter' && p!.n === 'Gain' && !/Peak|shelf|Bell/i.test(String(get('Filter')))}
            left={many && p!.n.endsWith('Frequency') ? <span className="vx-bandname"><Toggle label={`Band ${band}`} checked={get(`${band}: On`) !== 'Off'} onChange={on => put({ [`${band}: On`]: on ? 'On' : 'Off' })} />{band}</span> : undefined}
            extra={many && (p!.n.endsWith('Frequency') ? <button className="vx-val type" aria-label="Type" onClick={() => set({ drop: `${band}: Type` })}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.500"><path d={TYPE[String(get(`${band}: Type`))]} /></svg>{get(`${band}: Type`)}</button> : p!.n.endsWith('Threshold') ? <span className="vx-solo"><Toggle label="Solo" checked={get(`${band}: Solo`) === 'On'} onChange={on => put({ [`${band}: Solo`]: on ? 'On' : 'Off' })} />Solo</span> : null)} /></Fragment>)}
      </div>
    </div>
    {drop && <Choices title={drop.n} options={drop.o} value={String(get(drop.n))} pick={o => put({ [drop.n]: o })} close={() => set({ drop: null })} />}
  </section>
})

/** One slider. A time in beats can also be in ms: both values are kept. */
function Line({ p, start, get, put, info, ...rest }: { of: number; p: Param; start: number; get: Get; put: (v: Link['vals']) => void; info: boolean; dim?: boolean; left?: ReactNode; extra?: ReactNode; moving?: Moving }) {
  const unit = `${p.n} unit`, ms = MS(p), free = `${p.n} ${ms.u}`, other = p.u === 'beat' && get(unit) === ms.u
  return <Setting p={other ? ms : p} value={Number(get(other ? free : p.n))} start={other ? ms.d : start} onChange={x => put({ [other ? free : p.n]: x })} info={info ? help(p.n) : undefined}
    onUnit={p.u === 'beat' ? () => put(other ? { [unit]: 'beat' } : { [unit]: ms.u, [free]: Number(get(free)) || ms.d }) : undefined} {...rest} />
}
function Row({ d, value, pick, info }: { d: Drop; value: string; pick: (o: string) => void; info: boolean }) {
  if (d.show === 'chips') return <div className="vx-chips">{d.o.map(([o]) => <button key={o} className={o === value ? 'sel' : ''} onClick={() => pick(o)}><span className="vx-t">{o}</span></button>)}</div>
  return <div className="vx-row" style={{ height: info ? 83 : 64 }}>
    <T x={24} y={19} h={19} cls="vx-m">{d.n}</T>
    {d.show === 'two' ? <span className="vx-two" style={at({ r: 24, y: 12 })}>{d.o.map(([o]) => <button key={o} aria-pressed={o === value} onClick={() => pick(o)}><span className="vx-t">{o}</span></button>)}</span>
      : d.show === 'switch' ? <span className="vx-solo" style={at({ r: 17, y: 4 })}><Toggle label={d.n} checked={value === 'On'} onChange={on => pick(on ? 'On' : 'Off')} /></span>
      : <button className="vx-select" aria-label={d.n} style={at({ r: 24, y: 10, w: 132, h: 32 })} onClick={() => set({ drop: d.n })}><span className="vx-t">{value}</span><I n="down" size={16} /></button>}
    {info && <T x={24} y={50} h={15} cls="vx-help">{help(d.n)}</T>}
  </div>
}

function OneKnob({ name, value, onChange, moving }: { name: string; value: number; onChange: (v: number) => void; moving?: Moving }) {
  const [turn, setTurn] = useState(false), color = dialColor(name), twice = useTwice()
  const down = (e: PointerEvent) => {
    e.stopPropagation()
    twice.down(e)
    drag(e, { axis: 'y', start: () => { gesture.start(); setTurn(true) }, move: (_, dy) => onChange(clamp(value - (dy - Math.sign(dy) * SLOP) / 260)), end: () => { gesture.end(); setTurn(false) } })
  }
  return <div className="vx-one" role="slider" aria-label="Amount" aria-valuenow={Math.round(value * 100)}>
    <svg viewBox="-100 -100 200 200" width="200" height="200" aria-hidden="true">
      <Marks name={name} v={value} color={color} />
      <circle r="64" fill={color} opacity={color === '#000' ? .55 : .45} />
      <line y1="-44" y2="-24" stroke="#fff" strokeWidth="5" style={{ transform: `rotate(${value * 270 - 135}deg)`, transition: turn || still() ? undefined : 'transform .2s ease-out' }} />
    </svg>
    <b onPointerDown={down} onClick={e => { if (twice.tap(e)) onChange(0) }} /><span>{Math.round(value * 100)}%</span>{moving && <Mark m={moving} />}
  </div>
}

const W = 370, H = 185, LOG = (hz: number) => W * Math.log(hz / 20) / Math.log(1000), HZ = (x: number) => 20 * 1000 ** (Math.min(W, Math.max(0, x)) / W)
const near = (n: number, d: number) => Number(n.toFixed(d)), limit = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const TICKS = [30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000].map(f => `M${LOG(f).toFixed(1)} 0V${H}`).join('')
const lines = (step: number) => Array.from({ length: Math.floor(H / step) + 1 }, (_, i) => `M0 ${(i * step).toFixed(1)}H${W}`).join('')
const Hertz = () => <>{['30', '100', '300', '1k', '3k', '10k'].map(t => <text key={t} x={LOG(parseFloat(t) * (t.endsWith('k') ? 1000 : 1))} y="177">{t}</text>)}</>
/** The points on the pad of Shimmer: 9 x 4. */
const DOTS = [1, 2, 3, 4].flatMap(j => Array.from({ length: 9 }, (_, i) => `M${(16 + 33.8 * (i + 1)).toFixed(1)} ${(36.4 * j).toFixed(1)}h0`)).join('')
/** A white round handle with two small arrows. */
const Grip = ({ x, y, side }: { x: number; y: number; side?: boolean }) => <g transform={`translate(${x} ${y})${side ? ' rotate(90)' : ''}`}><circle r="22" fill="transparent" /><circle r="8" fill="var(--text)" /><path d="M-2.500 -1.800 0 -4.300 2.500 -1.800M-2.500 1.800 0 4.300 2.500 1.800" fill="none" stroke="var(--ink)" strokeWidth="1.200" /></g>
const TYPE: Record<string, string> = { Lowshelf: 'M1 3h4c5 0 5 5 10 5M1 13h4c5 0 5-5 10-5', Highshelf: 'M15 3h-4c-5 0-5 5-10 5M15 13h-4c-5 0-5-5-10-5', Peak: 'M1 8c4 0 4-5 7-5s3 5 7 5M1 8c4 0 4 5 7 5s3-5 7-5', Lowpass: 'M1 4h7c4 0 4 4 6 9', Highpass: 'M15 4H8c-4 0-4 4-6 9', Notch: 'M1 4h3c3 0 2 9 4 9s1-9 4-9h3' }
/** The picture of the open effect moves with its sound. `start` gives what draws one frame.
 *  Android paints the whole page again for each write, also for the same value. So `put` writes only what is new. */
function useSound(uid: number, start: () => (put: (e: Element | null, name: string, value: string) => void, now: number) => void) {
  const slot = vx.view(() => vx.isOpen(uid) ? (current()?.chain ?? []).filter(l => FX[l.name]).findIndex(l => l.uid === uid) : -1), track = current()?.id
  useEffect(() => {
    if (slot < 0 || !track) return
    engine.scope(track, slot)
    const draw = start(), put = (e: Element | null, name: string, value: string) => { if (e && e.getAttribute(name) !== value) e.setAttribute(name, value) }
    let frame = requestAnimationFrame(function next(now) { draw(put, now); frame = requestAnimationFrame(next) })
    return () => { cancelAnimationFrame(frame); engine.scope(null) }
  }, [slot, track])
}
/** The sound behind the open effect as one thin line. A full sine reaches the top, the lower edge is -72 dB. */
function Tones({ uid }: { uid: number }) {
  const path = useRef<SVGPathElement>(null)
  useSound(uid, () => {
    const now = Array<number>(121).fill(H)
    return put => {
      now.forEach((y, i) => { now[i] = y + (limit((levels.tones?.[i] ?? -72) * -H / 72, 0, H) - y) * .4 })
      put(path.current, 'd', `M${now.map((y, i) => `${(i * W / 120).toFixed(1)} ${Math.min(H - .5, y).toFixed(1)}`).join('L')}`)
    }
  })
  return <path ref={path} className="tones" d={`M0 ${H - .5}H${W}`} />
}
/** Clean Limiter: how loud the sound goes in and out, left and right. The word "Out" is red as long as one of its bars. */
function Bars({ uid }: { uid: number }) {
  const g = useRef<SVGGElement>(null)
  useSound(uid, () => {
    const over = [-1e9, -1e9]
    return (put, now) => {
      const all = limiterBars(levels.bars, over, now)
      all.forEach(({ high, red }, k) => { const e = g.current!.children[k]; put(e, 'y', (H - high * H).toFixed(1)); put(e, 'height', (high * H).toFixed(1)); put(e, 'fill', `url(#vx-${red ? 'over' : 'bar'})`) })
      put(g.current, 'class', all.some(b => b.red) ? 'over' : '')
    }
  })
  return <><g ref={g}>{[0, 1, 2, 3].map(k => <rect key={k} x={k * W / 4} y={H} width={W / 4} height="0" />)}{['In', 'Out'].map((t, i) => <text key={t} x={W * (i * 2 + 1) / 4} y="178" className="c" fontSize="14" fontWeight="600">{t}</text>)}</g>
    {['bar', 'over'].map((id, i) => <linearGradient key={id} id={`vx-${id}`} gradientUnits="userSpaceOnUse" x2="0" y2={H}>{[[0, .5], [.33, .31], [.67, .146], [1, .08]].map(([at, o]) => <stop key={at} offset={at} stopColor={i ? 'var(--rec)' : 'var(--wave)'} stopOpacity={o} />)}</linearGradient>)}</>
}
/** Multi-Band Comp: how far each band is held down now, from the top. `X`: the borders of the bands. */
function Cuts({ uid, X }: { uid: number; X: number[] }) {
  const g = useRef<SVGGElement>(null)
  useSound(uid, () => put => levels.cut?.forEach((db, k) => put(g.current!.children[k], 'height', limit(db * H / 30, 0, H).toFixed(1))))
  return <g ref={g} fill="var(--wave)" opacity=".2">{[0, 1, 2, 3].map(k => <rect key={k} x={X[k]} width={Math.max(0, X[k + 1] - X[k])} height="0" />)}</g>
}
/** The pictures of some effects are controls: a pad, an EQ curve, bands, two level lines. */
function Special({ uid, name, get, put, band, setBand }: { uid: number; name: string; get: Get; put: (v: Link['vals']) => void; band: number; setBand: (b: number) => void }) {
  const box = useRef<SVGSVGElement>(null), h = FX[name].gap
  const grab = (move: (x: number, y: number) => void, tap?: () => void) => (e: PointerEvent) => {
    e.stopPropagation()
    tap?.()
    drag(e, { slop: 3, start: gesture.start, end: gesture.end, move: (_, __, m) => { const b = box.current!.getBoundingClientRect(); move((m.clientX - b.left) / b.width * W, (m.clientY - b.top) / b.height * h) } })
  }
  const svg = (children: ReactNode, props = {}, look = '') => <svg ref={box} className={`vx-graph ${look}`} viewBox={`0 0 ${W} ${h}`} height={h} {...props}>{children}</svg>
  if (name === 'Shimmer') {
    const x = 16 + 338 * Number(get('Tail')) / 100, y = 182 - 182 * Number(get('Diffusion')) / 100
    return svg(<><radialGradient id="vx-glow"><stop offset=".45" stopColor="#00c6d1" /><stop offset="1" stopColor="#00c6d1" stopOpacity="0" /></radialGradient>
      <rect x="16" y=".5" width="338" height="181" rx="12" fill="#133e43" stroke="var(--wave)" strokeOpacity=".5" /><path d={DOTS} stroke="var(--wave)" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" />
      <text className="c" x="185" y="176">Tail</text><text className="c" transform="translate(31 91) rotate(-90)">Diffusion</text>
      <g transform={`translate(${Math.min(338, Math.max(32, x))} ${Math.min(166, Math.max(16, y))})`}><circle r="27.5" fill="url(#vx-glow)" /><circle r="14" fill="#fff" /></g></>,
      { onPointerDown: grab((px, py) => put({ Tail: near(clamp((px - 16) / 338) * 100, 0), Diffusion: near(clamp(1 - py / 182) * 100, 0) })) }, 'pad')
  }
  if (name === 'Visual EQ') {
    const Y = (db: number) => H / 2 - db * H / 40, bands = BANDS[name].map((_, i) => ({ n: i + 1, on: get(`${i + 1}: On`) !== 'Off', f: Number(get(`${i + 1}: Frequency`)), g: Number(get(`${i + 1}: Gain`)), w: Number(get(`${i + 1}: Width`)), type: String(get(`${i + 1}: Type`)) }))
    const curve = Array.from({ length: 75 }, (_, i) => { const x = i * 5; let db = 0; for (const b of bands) if (b.on) { const d = (x - LOG(b.f)) / 37; db += b.type === 'Lowshelf' ? b.g / (1 + Math.exp(d * 3)) : b.type === 'Highshelf' ? b.g / (1 + Math.exp(-d * 3)) : b.type === 'Lowpass' ? -Math.max(0, d) * 12 : b.type === 'Highpass' ? Math.min(0, d) * 12 : (b.type === 'Notch' ? -24 : b.g) * Math.exp(-(d * d) / (.2 + b.w * 3)) } return `${x} ${limit(Y(db), 1, H - 1).toFixed(1)}` }).join('L')
    return svg(<>
      <path d={TICKS + lines(H / 8)} className="g" />
      {[15, 10, 5, 0, -5, -10, -15].map(db => <text key={db} className="e" x={364} y={Y(db) - 4}>{db > 0 ? `+${db}` : db || '0 dB'}</text>)}<Hertz />
      <Tones uid={uid} /><path d={`M${curve}`} fill="none" stroke="var(--wave)" strokeWidth="2" />
      {[...bands].sort((a, b) => +(a.n === band) - +(b.n === band)).map(b => { const sel = b.n === band; return <g key={b.n} opacity={b.on ? 1 : .4} transform={`translate(${LOG(b.f)} ${limit(Y(b.g), 0, H)})`} onPointerDown={grab((px, py) => put({ [`${b.n}: Frequency`]: near(HZ(px), 0), [`${b.n}: Gain`]: near(limit((H / 2 - py) * 40 / H, -20, 20), 1) }), () => setBand(b.n))}>
        <circle r="22" fill="transparent" /><circle r={sel ? 18 : 13} fill="#000" stroke={sel ? '#fff' : 'none'} /><circle r={sel ? 16 : 12} fill="var(--wave)" /><text y={sel ? 5 : 4} className="n" fontSize={sel ? 15 : 11}>{b.n}</text></g> })}
    </>, {}, 'eq')
  }
  if (name === 'Multi-Band Comp') {
    const cross = [1, 2, 3].map(n => Number(get(`${n}: Crossover`))), X = [0, ...cross.map(LOG), W], Y = (db: number) => limit(-db * H / 30, 0, H)
    return svg(<><path d={TICKS + lines(H / 6)} className="g" /><Cuts uid={uid} X={X} />
      {[0, 1, 2, 3].map(i => { const n = i + 1, y = Y(Number(get(`${n}: Threshold`))), sel = n === band; return <g key={n} onPointerDown={grab((_, py) => put({ [`${n}: Threshold`]: near(limit(-py * 30 / H, -30, 0), 1) }), () => setBand(n))}>
        <rect x={X[i]} y="-20" width={Math.max(0, X[n] - X[i])} height={H + 20} fill="transparent" /><rect x={X[i]} y={y} width={Math.max(0, X[n] - X[i])} height={H - y} fill="var(--wave)" opacity={sel ? .5 : .07} /><path d={`M${X[i]} ${y}H${X[n]}`} stroke={sel ? 'var(--text)' : 'var(--wave)'} strokeWidth="2" /><text x={X[i] + 10} y={Math.min(y + 15, H - 5)} className="c" fontSize="14">{n}</text></g> })}
      {[-5, -10, -15, -20, -25].map(db => <text key={db} className="e" x={364} y={Y(db) - 4}>{db}</text>)}<Hertz />
      {cross.map((_, i) => { const near2 = i === band - 1 || i === band - 2; return <g key={i} onPointerDown={grab(px => put({ [`${i + 1}: Crossover`]: near(HZ(limit(px, (X[i] || 0) + 12, X[i + 2] - 12)), 0) }))}><path d={`M${X[i + 1]} 0V${H}`} stroke={near2 ? 'var(--text)' : '#324145'} />{near2 && <Grip x={X[i + 1]} y={177} side />}</g> })}
      <g pointerEvents="none"><Grip x={(X[band - 1] + X[band]) / 2} y={Y(Number(get(`${band}: Threshold`)))} /></g>
    </>, { overflow: 'visible' })
  }
  if (name === 'Clean Limiter') {
    const half = (k: string, x: number, min: number, max: number) => { const y = H * (max - Number(get(k))) / (max - min); return <g onPointerDown={grab((_, py) => put({ [k]: near(limit(max - py * (max - min) / H, min, max), 1) }))}>
      <rect x={x} y="-20" width={W / 2} height={H + 20} fill="transparent" /><path d={`M${x} ${y}h${W / 2}`} stroke="var(--text)" strokeWidth="2" /><Grip x={x + W / 4} y={y} /></g> }
    return svg(<><path d={`M${W / 2} 0V${H}M0 ${H}H${W}`} className="g" />
      {['+24 dB', '+12', '0', '-12'].map((t, i) => <text key={t} className="s" x={6} y={15 + i * H / 4}>{t}</text>)}{['0 dB', '-6', '-12', '-18'].map((t, i) => <text key={t} className="e" x={364} y={15 + i * H / 4}>{t}</text>)}
      <Bars uid={uid} />{half('Input', 0, -24, 24)}{half('Threshold', W / 2, -24, 0)}</>, { overflow: 'visible' })
  }
  return null
}
