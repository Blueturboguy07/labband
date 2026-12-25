// The chain editor: cards of the effects, one open effect with its settings, blend. Behavior: map/journeys/J2-vocal-sound.md.
import { Fragment, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { device, toggleMonitor } from '../../device'
import { Icon, Pop, Slider, Toggle } from '../../ui'
import { OUT, SLOP, drag, hold, still } from '../../feel'
import { BANDS, FX, MS, ONE_KNOB, help, standard, type Drop, type Param } from './data'
import { cover, gesture, titleOf, vx, type Link } from './state'
import { B, Choices, Full, I, Setting, T, at, clamp } from './parts'
import { Face, Marks, TINT, dialColor } from './faces'

const set = vx.set
export function Blend({ y, label, from, box, edge, info }: { y: number; label: number; from: number; box: number; edge: number; info?: boolean }) {
  const v = vx.use()
  return <>
    <T x={label} y={y} h={15} cls="vx-m" style={{ fontSize: 12, lineHeight: '15px' }}>Blend</T>
    <Slider label="Blend" value={v.blend} onChange={blend => set({ blend })} style={at({ x: from, y: y - 4, r: box + edge + 14 })} />
    <div className="vx-val" style={at({ r: edge, y: y - 7, w: box, h: 28 })}>{Math.round(v.blend * 100)} <em>%</em></div>
    {info && <T x={label} r={edge} y={y + 25} h={15} cls="vx-help" style={{ textAlign: 'center' }}>How much of the whole chain you hear</T>}
  </>
}

/** The small menu under three dots, with icons. */
export function Items({ items, onClose, style, origin }: { items: [icon: string, label: string, run: () => void, danger?: boolean][]; onClose: () => void; style: React.CSSProperties; origin?: string }) {
  return <Pop onClose={onClose} origin={origin} className="vx-pop" style={style}>
    {items.map(([icon, label, run, danger]) => <button key={label} role="menuitem" className={danger ? 'danger' : ''} onClick={() => { onClose(); run() }}><I n={icon} size={22} /><span className="vx-t">{label}</span></button>)}
  </Pop>
}

const GAP = 8
/** Hold a card and drag it to another place. A swipe scrolls the row. */
function Cards({ chain, sel, pick, move }: { chain: Link[]; sel?: Link; pick: (i: number) => void; move: (from: number, to: number) => void }) {
  const box = useRef<HTMLDivElement>(null), [held, setHeld] = useState<{ i: number; to: number } | null>(null), busy = useRef(false)
  useEffect(() => { // the browser must not scroll while a card is held
    const node = box.current!, stop = (e: TouchEvent) => { if (busy.current) e.preventDefault() }
    node.addEventListener('touchmove', stop, { passive: false })
    return () => node.removeEventListener('touchmove', stop)
  }, [])
  useEffect(() => { if (!still()) box.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }) }, [sel?.uid, chain.length])
  const wide = (l: Link) => FX[l.name].w || 48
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
    <div style={{ position: 'relative', height: 56, width: chain.reduce((w, l) => w + wide(l) + GAP, 16) }}>
      {chain.map((l, i) => {
        const left = x, w = wide(l)
        x += w + GAP
        const aside = !held || i === held.i ? 0 : i > held.i && i <= held.to ? -1 : i < held.i && i >= held.to ? 1 : 0
        return <button key={l.uid} aria-label={l.name} className={`vx-thumb ${l === sel ? 'sel' : ''} ${held?.i === i ? 'held' : ''} ${l.on ? '' : 'off'}`} onContextMenu={e => e.preventDefault()}
          style={{ ...at({ x: left, y: 0, w, h: 56 }), ...(held && held.i !== i ? { transform: `translateX(${aside * (wide(chain[held.i]) + GAP)}px)`, transition: 'transform .2s' } : {}) }}
          onPointerDown={e => lift(e, i)} onClick={() => pick(i)}><Face name={l.name} /></button>
      })}
    </div>
  </div>
}

export function Editor() {
  const v = vx.use(), index = Math.min(v.sel, v.chain.length - 1), sel = v.chain[index], name = v.preset ? titleOf(v.preset) : 'Custom', down = v.fxInfo ? 20 : 0
  const change = (chain: Link[], more = {}) => set({ chain, ...more })
  const patch = (q: Partial<Link>) => { const now = vx.get(); change(now.chain.map(x => x.uid === sel.uid ? { ...x, ...q } : x)) }
  const hear = device.use(d => d.monitor)
  const back = () => set({ page: 'browser', fxInfo: false, menu: false, presetTab: v.chain.length && (!v.preset || v.dirty) ? 'My Presets' : v.presetTab })
  const add = () => set({ page: 'picker', from: 'editor', group: '', query: '', searching: false })
  return <Full back={back} bar>
    <B x={4} y={4} w={48} h={48} label="Go Back" onClick={back}><I n="back" /></B>
    <i style={{ ...at({ x: 53, y: 16, w: 24, h: 24 }), background: cover(v.preset ?? 'Custom'), borderRadius: 4 }} />
    <T x={81} y={16} h={23} cls="vx-title" style={{ maxWidth: 'calc(100% - 232px)', display: 'flex' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>{v.dirty && '*'}</T>
    <B r={100} y={4} w={48} h={48} label="Refine" onClick={() => set({ page: 'gen', from: 'editor', refine: true, query: '' })}><I n="spark" /></B>
    <B r={52} y={4} w={48} h={48} label="Monitoring" onClick={toggleMonitor}><span style={{ display: 'flex', color: hear ? 'var(--accent)' : undefined }}><Icon name="headphones" /></span></B>
    <B r={4} y={4} w={48} h={48} label="View More" onClick={() => set({ menu: true })}><I n="vdots" /></B>
    <Blend y={70} label={36} from={83} box={53} edge={16} info={v.fxInfo} />
    <div className="vx-board" style={{ top: 105 + down }}>
      <Cards chain={v.chain} sel={sel} pick={i => set({ sel: i })} move={(from, to) => { const c = [...vx.get().chain]; c.splice(to, 0, ...c.splice(from, 1)); change(c, { sel: to }) }} />
      <B r={16} y={20} w={40} h={56} label="Add effect" cls="vx-add" onClick={add}><Icon name="plus" /></B>
      {sel ? <div key={sel.uid} className="vx-scroll-y vx-open"><Effect l={sel} patch={patch} remove={() => change(v.chain.filter(c => c !== sel), { sel: Math.max(0, index - 1) })} /></div>
        : <>
          <i className="vx-blob" style={at({ x: 'calc(50% - 48px)', y: 290, w: 96, h: 88 })}><I n="fx" size={38} /></i>
          <T x={16} r={16} y={392} h={23} cls="vx-h">Add your first effect</T>
          <T x={32} r={32} y={424} style={{ textAlign: 'center', whiteSpace: 'normal' }}>Reverbs, EQs, Distortion, and more to customize your sound.</T>
          <B x="calc(50% - 124px)" y={479} w={127} h={38} cls="vx-chip2" onClick={() => set({ page: 'gen', from: 'editor', refine: false, query: '' })}><I n="spark" size={18} /><span className="vx-t">Generate</span></B>
          <B x="calc(50% + 11px)" y={479} w={112} h={38} cls="vx-chip2" onClick={add}><I n="search" size={18} /><span className="vx-t">Explore</span></B>
        </>}
    </div>
    {v.menu && <Items onClose={() => set({ menu: false })} style={{ right: 16, top: 52, width: 210 }} items={[
      ['spark', 'Refine With Prompt', () => set({ page: 'gen', from: 'editor', refine: true, query: '' })], ['copy', 'Save as', () => set({ page: 'save', from: 'editor' })], ['x', 'Clear All', () => change([], { sel: 0 })]]} />}
  </Full>
}

type Get = (k: string) => number | string
function Effect({ l, patch, remove }: { l: Link; patch: (q: Partial<Link>) => void; remove: () => void }) {
  const v = vx.use(), f = FX[l.name], tint = TINT[l.name], one = ONE_KNOB.has(l.name), [band, setBand] = useState(1), many = !!BANDS[l.name]
  const get: Get = k => l.vals[k] ?? standard(l.name, k) ?? 0
  const put = (vals: Link['vals']) => patch({ vals: { ...vx.get().chain.find(c => c.uid === l.uid)!.vals, ...vals } })
  const rows: { y: number; p?: Param; d?: Drop }[] = [...f.params.map(p => ({ y: p.y, p: /^1: /.test(p.n) && band > 1 ? { ...p, n: p.n.replace('1', String(band)) } : p })), ...f.drops.map(d => ({ y: d.y, d }))].sort((a, b) => a.y - b.y)
  const drop = v.drop ? f.drops.find(d => d.n === v.drop) ?? (v.drop.endsWith(': Type') ? { n: v.drop, d: '', y: 0, o: ['Lowshelf', 'Peak', 'Highshelf', 'Lowpass', 'Highpass', 'Notch'].map(x => [x, '']) } : null) : null
  return <section className={`vx-fx ${tint ? 'tint' : ''} ${tint?.ink ? 'ink' : ''} ${l.on ? '' : 'off'}`} style={tint ? { '--fx': tint.bg, minHeight: one ? 502 : 470 } as React.CSSProperties : undefined}>
    <Toggle label={`${l.name} enabled`} checked={l.on} onChange={on => patch({ on })} />
    <B x={48} y={2} w={48} h={48} label="Effect info" onClick={() => set({ fxInfo: !v.fxInfo })}><Icon name="info" size={20} /></B>
    <B r={2} y={0} w={48} h={48} label="Delete effect" onClick={remove}><I n="trash" size={20} /></B>
    <div className="vx-off">
      <T x={97} r={97} y={14} h={22} style={{ textAlign: 'center', fontSize: 16, fontWeight: 600 }}>{l.name}</T>
      <span className="vx-cat" style={{ top: 40 }}>{f.cat}</span>
      {v.fxInfo && <T x={16} r={16} y={64} h={15} cls="vx-help" style={{ textAlign: 'center' }}>{f.desc}</T>}
      <div style={{ paddingTop: 74 + (v.fxInfo ? 24 : 0), paddingBottom: 12 }}>
        {one && <OneKnob name={l.name} value={Number(get('amount'))} onChange={amount => put({ amount })} />}
        <Special name={l.name} get={get} put={put} band={band} setBand={setBand} />
        {rows.map(({ p, d }) => d ? <Row key={d.n} d={d} value={String(get(d.n))} pick={o => put({ [d.n]: o })} info={v.fxInfo} />
          : p!.n.endsWith('Crossover') ? band < 4 && <div key={p!.n} className="vx-row" style={{ height: 64 }}><T x={24} y={19} h={19} cls="vx-m">{p!.n}</T><div className="vx-val" style={at({ r: 24, y: 14, h: 28 })}>{Math.round(Number(get(p!.n)))} <em>Hz</em></div></div>
          : <Fragment key={p!.n}>{l.name === 'Multi-Band Comp' && p!.n === 'Input' && <hr className="vx-hr" />}<Line p={p!} get={get} put={put} info={v.fxInfo} dim={l.name === 'Multi Filter' && p!.n === 'Gain' && !/Peak|shelf|Bell/i.test(String(get('Filter')))}
            left={many && p!.n.endsWith('Frequency') ? <span className="vx-bandname"><Toggle label={`Band ${band}`} checked={get(`${band}: On`) !== 'Off'} onChange={on => put({ [`${band}: On`]: on ? 'On' : 'Off' })} />{band}</span> : undefined}
            extra={many && (p!.n.endsWith('Frequency') ? <button className="vx-val type" aria-label="Type" onClick={() => set({ drop: `${band}: Type` })}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.500"><path d={TYPE[String(get(`${band}: Type`))]} /></svg>{get(`${band}: Type`)}</button> : p!.n.endsWith('Threshold') ? <span className="vx-solo"><Toggle label="Solo" checked={get(`${band}: Solo`) === 'On'} onChange={on => put({ [`${band}: Solo`]: on ? 'On' : 'Off' })} />Solo</span> : null)} /></Fragment>)}
      </div>
    </div>
    {drop && <Choices title={drop.n} options={drop.o} value={String(get(drop.n))} pick={o => put({ [drop.n]: o })} close={() => set({ drop: null })} />}
  </section>
}

/** One slider. A time in beats can also be in ms: both values are kept. */
function Line({ p, get, put, info, ...rest }: { p: Param; get: Get; put: (v: Link['vals']) => void; info: boolean; dim?: boolean; left?: ReactNode; extra?: ReactNode }) {
  const unit = `${p.n} unit`, ms = MS(p), free = `${p.n} ${ms.u}`, other = p.u === 'beat' && get(unit) === ms.u
  return <Setting p={other ? ms : p} value={Number(get(other ? free : p.n))} onChange={x => put({ [other ? free : p.n]: x })} info={info ? help(p.n) : undefined}
    onUnit={p.u === 'beat' ? () => put(other ? { [unit]: 'beat' } : { [unit]: ms.u, [free]: Number(get(free)) || ms.d }) : undefined} {...rest} />
}
function Row({ d, value, pick, info }: { d: Drop; value: string; pick: (o: string) => void; info: boolean }) {
  if (d.show === 'chips') return <div className="vx-chips">{d.o.map(([o]) => <button key={o} className={o === value ? 'sel' : ''} onClick={() => pick(o)}><span className="vx-t">{o}</span></button>)}</div>
  return <div className="vx-row" style={{ height: info ? 83 : 64 }}>
    <T x={24} y={19} h={19} cls="vx-m">{d.n}</T>
    {d.show === 'two' ? <span className="vx-two" style={at({ r: 24, y: 12 })}>{d.o.map(([o]) => <button key={o} aria-pressed={o === value} onClick={() => pick(o)}><span className="vx-t">{o}</span></button>)}</span>
      : d.show === 'switch' ? <span className="vx-solo" style={at({ r: 13, y: 4 })}><Toggle label={d.n} checked={value === 'On'} onChange={on => pick(on ? 'On' : 'Off')} /></span>
      : <button className="vx-select" aria-label={d.n} style={at({ r: 24, y: 10, w: 132, h: 32 })} onClick={() => set({ drop: d.n })}><span className="vx-t">{value}</span><I n="down" size={16} /></button>}
    {info && <T x={24} y={50} h={15} cls="vx-help">{help(d.n)}</T>}
  </div>
}

function OneKnob({ name, value, onChange }: { name: string; value: number; onChange: (v: number) => void }) {
  const [turn, setTurn] = useState(false), color = dialColor(name)
  const down = (e: PointerEvent) => {
    e.stopPropagation()
    drag(e, { axis: 'y', start: () => { gesture.start(); setTurn(true) }, move: (_, dy) => onChange(clamp(value - (dy - Math.sign(dy) * SLOP) / 260)), end: () => { gesture.end(); setTurn(false) } })
  }
  return <div className="vx-one" role="slider" aria-label="Amount" aria-valuenow={Math.round(value * 100)} onPointerDown={down}>
    <svg viewBox="-100 -100 200 200" width="200" height="200" aria-hidden="true">
      <Marks name={name} v={value} color={color} />
      <circle r="64" fill={color} opacity={color === '#000' ? .55 : .45} />
      <line y1="-44" y2="-24" stroke="#fff" strokeWidth="5" style={{ transform: `rotate(${value * 270 - 135}deg)`, transition: turn || still() ? undefined : 'transform .2s ease-out' }} />
    </svg>
    <span>{Math.round(value * 100)}%</span>
  </div>
}

const W = 370, H = 185, LOG = (hz: number) => W * Math.log(hz / 20) / Math.log(1000), HZ = (x: number) => 20 * 1000 ** (Math.min(W, Math.max(0, x)) / W)
const near = (n: number, d: number) => Number(n.toFixed(d)), limit = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const TICKS = [30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000].map(f => `M${LOG(f).toFixed(1)} 0V${H}`).join('')
const lines = (step: number) => Array.from({ length: Math.floor(H / step) + 1 }, (_, i) => `M0 ${(i * step).toFixed(1)}H${W}`).join('')
const Hertz = () => <>{['30', '100', '300', '1k', '3k', '10k'].map(t => <text key={t} x={LOG(parseFloat(t) * (t.endsWith('k') ? 1000 : 1))} y="177">{t}</text>)}</>
/** A white round handle with two small arrows. */
const Grip = ({ x, y, side }: { x: number; y: number; side?: boolean }) => <g transform={`translate(${x} ${y})${side ? ' rotate(90)' : ''}`}><circle r="22" fill="transparent" /><circle r="8" fill="var(--text)" /><path d="M-2.500 -1.800 0 -4.300 2.500 -1.800M-2.500 1.800 0 4.300 2.500 1.800" fill="none" stroke="var(--ink)" strokeWidth="1.200" /></g>
const TYPE: Record<string, string> = { Lowshelf: 'M1 3h4c5 0 5 5 10 5M1 13h4c5 0 5-5 10-5', Highshelf: 'M15 3h-4c-5 0-5 5-10 5M15 13h-4c-5 0-5-5-10-5', Peak: 'M1 8c4 0 4-5 7-5s3 5 7 5M1 8c4 0 4 5 7 5s3-5 7-5', Lowpass: 'M1 4h7c4 0 4 4 6 9', Highpass: 'M15 4H8c-4 0-4 4-6 9', Notch: 'M1 4h3c3 0 2 9 4 9s1-9 4-9h3' }
/** The pictures of some effects are controls: a pad, an EQ curve, bands, two level lines. */
function Special({ name, get, put, band, setBand }: { name: string; get: Get; put: (v: Link['vals']) => void; band: number; setBand: (b: number) => void }) {
  const box = useRef<SVGSVGElement>(null), h = FX[name].gap
  const grab = (move: (x: number, y: number) => void, tap?: () => void) => (e: PointerEvent) => {
    e.stopPropagation()
    tap?.()
    drag(e, { slop: 3, start: gesture.start, end: gesture.end, move: (_, __, m) => { const b = box.current!.getBoundingClientRect(); move((m.clientX - b.left) / b.width * W, (m.clientY - b.top) / b.height * h) } })
  }
  const svg = (children: ReactNode, props = {}) => <svg ref={box} className="vx-graph" viewBox={`0 0 ${W} ${h}`} height={h} {...props}>{children}</svg>
  if (name === 'Shimmer') {
    const x = 16 + 338 * Number(get('Tail')) / 100, y = 182 - 182 * Number(get('Diffusion')) / 100
    return svg(<><rect x="16" y="0" width="338" height="182" rx="12" fill="#3a424d" stroke="#7b889a" /><text x="185" y="175">Tail</text><text transform="translate(31 91) rotate(-90)">Diffusion</text><circle cx={Math.min(338, Math.max(32, x))} cy={Math.min(166, Math.max(16, y))} r="13" fill="#9fadc0" stroke="#dfe6ee" strokeWidth="2" /></>,
      { onPointerDown: grab((px, py) => put({ Tail: near(clamp((px - 16) / 338) * 100, 0), Diffusion: near(clamp(1 - py / 182) * 100, 0) })) })
  }
  if (name === 'Visual EQ') {
    const Y = (db: number) => H / 2 - db * H / 40, bands = BANDS[name].map((_, i) => ({ n: i + 1, on: get(`${i + 1}: On`) !== 'Off', f: Number(get(`${i + 1}: Frequency`)), g: Number(get(`${i + 1}: Gain`)), w: Number(get(`${i + 1}: Width`)), type: String(get(`${i + 1}: Type`)) }))
    const curve = Array.from({ length: 75 }, (_, i) => { const x = i * 5; let db = 0; for (const b of bands) if (b.on) { const d = (x - LOG(b.f)) / 37; db += b.type === 'Lowshelf' ? b.g / (1 + Math.exp(d * 3)) : b.type === 'Highshelf' ? b.g / (1 + Math.exp(-d * 3)) : b.type === 'Lowpass' ? -Math.max(0, d) * 12 : b.type === 'Highpass' ? Math.min(0, d) * 12 : (b.type === 'Notch' ? -24 : b.g) * Math.exp(-(d * d) / (.2 + b.w * 3)) } return `${x} ${limit(Y(db), 1, H - 1).toFixed(1)}` }).join('L')
    return svg(<>
      <path d={TICKS + lines(H / 8)} className="g" />
      {[15, 10, 5, 0, -5, -10, -15].map(db => <text key={db} className="e" x={364} y={Y(db) - 4}>{db > 0 ? `+${db}` : db || '0 dB'}</text>)}<Hertz />
      <path d={`M${curve}L370 ${H}L0 ${H}Z`} fill="var(--wave)" opacity=".14" /><path d={`M${curve}`} fill="none" stroke="var(--wave)" strokeWidth="2" />
      {[...bands].sort((a, b) => +(a.n === band) - +(b.n === band)).map(b => { const sel = b.n === band; return <g key={b.n} opacity={b.on ? 1 : .4} transform={`translate(${LOG(b.f)} ${limit(Y(b.g), 0, H)})`} onPointerDown={grab((px, py) => put({ [`${b.n}: Frequency`]: near(HZ(px), 0), [`${b.n}: Gain`]: near(limit((H / 2 - py) * 40 / H, -20, 20), 1) }), () => setBand(b.n))}>
        <circle r="22" fill="transparent" />{sel && <circle r="18.5" fill="none" stroke="var(--text)" />}<circle r={sel ? 16 : 12} fill={sel ? 'var(--wave)' : '#657585'} stroke="#181b1f" strokeWidth="2" /><text y={sel ? 5 : 4} className="n" fontSize={sel ? 15 : 11}>{b.n}</text></g> })}
    </>)
  }
  if (name === 'Multi-Band Comp') {
    const cross = [1, 2, 3].map(n => Number(get(`${n}: Crossover`))), X = [0, ...cross.map(LOG), W], Y = (db: number) => limit(-db * H / 30, 0, H)
    return svg(<><path d={TICKS + lines(H / 6)} className="g" />
      {[0, 1, 2, 3].map(i => { const n = i + 1, y = Y(Number(get(`${n}: Threshold`))), sel = n === band; return <g key={n} onPointerDown={grab((_, py) => put({ [`${n}: Threshold`]: near(limit(-py * 30 / H, -30, 0), 1) }), () => setBand(n))}>
        <rect x={X[i]} y="-20" width={Math.max(0, X[n] - X[i])} height={H + 20} fill="transparent" /><rect x={X[i]} y={y} width={Math.max(0, X[n] - X[i])} height={H - y} fill="var(--wave)" opacity={sel ? .5 : .07} /><path d={`M${X[i]} ${y}H${X[n]}`} stroke={sel ? 'var(--text)' : 'var(--wave)'} strokeWidth="2" /><text x={X[i] + 10} y="15" className="c" fontSize="14">{n}</text></g> })}
      {[-5, -10, -15, -20, -25].map(db => <text key={db} className="e" x={364} y={Y(db) - 4}>{db}</text>)}<Hertz />
      {cross.map((_, i) => { const near2 = i === band - 1 || i === band - 2; return <g key={i} onPointerDown={grab(px => put({ [`${i + 1}: Crossover`]: near(HZ(limit(px, (X[i] || 0) + 12, X[i + 2] - 12)), 0) }))}><path d={`M${X[i + 1]} 0V${H}`} stroke={near2 ? 'var(--text)' : '#324145'} />{near2 && <Grip x={X[i + 1]} y={177} side />}</g> })}
      <g pointerEvents="none"><Grip x={(X[band - 1] + X[band]) / 2} y={Y(Number(get(`${band}: Threshold`)))} /></g>
    </>, { overflow: 'visible' })
  }
  if (name === 'Clean Limiter') {
    const half = (k: string, x: number, min: number, max: number) => { const y = H * (max - Number(get(k))) / (max - min); return <g onPointerDown={grab((_, py) => put({ [k]: near(limit(max - py * (max - min) / H, min, max), 1) }))}>
      <rect x={x} y="-20" width={W / 2} height={H + 20} fill="transparent" /><path d={`M${x} ${y}h${W / 2}`} stroke="var(--text)" strokeWidth="2" /><Grip x={x + W / 4} y={y} /><text x={x + W / 4} y="178" className="c" fontSize="14" fontWeight="600">{x ? 'Out' : 'In'}</text></g> }
    return svg(<><path d={`M${W / 2} 0V${H}M0 ${H}H${W}`} className="g" />
      {['+24 dB', '+12', '0', '-12'].map((t, i) => <text key={t} className="s" x={6} y={15 + i * H / 4}>{t}</text>)}{['0 dB', '-6', '-12', '-18'].map((t, i) => <text key={t} className="e" x={364} y={15 + i * H / 4}>{t}</text>)}
      {half('Input', 0, -24, 24)}{half('Threshold', W / 2, -24, 0)}</>, { overflow: 'visible' })
  }
  return null
}
