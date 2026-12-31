// The drum machine: a grid of eight rows, the letters A to H, and the sheets that put patterns into the song.
import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer, type ReactNode } from 'react'
import { Icon, Menu, Pop, Sheet, Slider } from '../../ui'
import { drag } from '../../feel'
import { editRegion, gesture, project, shelf, ui, type Track } from '../../store'
import { real } from '../../device'
import { engine } from '../../engine'
import { Panel } from '../../screens/Panel'
import { colorVar } from '../../screens/Timeline'
import { useTrack } from '../../screens/tracks'
import { DRUM_NAMES, HIT, LETTERS, STARTERS, STEPS, clearPattern, drumView, drums, force, insertPattern, isEmpty, loopPattern, newPattern, pickLetter, setBars, setData, setPattern, stepSeconds, strength, usedPatterns, useStarter, type Drums } from './song'
import { Head, I, T, at, bx, pop } from './state'
import { KitList } from './browse'
import { appBox, useWide } from '../../wide'

/** x of a step, `part` of the way from the first to the end. On its side the scroll bar needs 32 px at the right. */
const stepAt = (part: number, wide: boolean) => wide ? `calc(48px + (100% - 78px) * ${part})` : `calc(49px + (100% - 56.4px) * ${part})`
const bottom = 49 // the grid ends 49 px above the panel's end
const put = (row: string, i: number, c: string) => row.slice(0, i) + c + row.slice(i + 1)
const barsText = (n: number) => n === 1 ? '1 bar' : `${n} bars`

/** The step that sounds now, or -1. */
function useStep(t: Track, steps: number) {
  const loop = drumView.use(v => v.loop?.track === t.id ? v.loop.from : 0), tempo = project.use(p => p.tempo), [step, set] = useState(-1)
  useEffect(() => {
    if (!loop) return set(-1)
    let frame = 0
    const tick = () => { set(Math.floor(Math.max(0, performance.now() - loop) / 1000 / stepSeconds({ tempo })) % steps); frame = requestAnimationFrame(tick) }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [loop, tempo, steps])
  return loop ? step : -1
}

const Row = memo(function Row({ cells, r, vel }: { cells: string; r: number; vel: boolean }) {
  return <div>{[...cells].map((c, i) => <button key={i} aria-label={`step ${r + 1} ${i + 1}`} aria-pressed={c !== '0'} style={c !== '0' ? { '--v': `${force(c) * 100}%` } as CSSProperties : undefined}>{vel && c !== '0' && <b />}</button>)}</div>
})

/** On a phone on its side the eight rows are 24 px high and scroll up and down, with a small bar at the right. Upright this box is not there. */
function Scroller({ children }: { children: ReactNode }) {
  const wide = useWide(), box = useRef<HTMLDivElement>(null), bar = useRef<HTMLElement>(null)
  const put = () => {
    const b = box.current, i = bar.current
    if (!b || !i) return
    const part = b.clientHeight / b.scrollHeight
    i.style.height = `${b.clientHeight * part}px`; i.style.transform = `translateY(${b.offsetTop + b.scrollTop * part}px)`
  }
  useLayoutEffect(put, [wide])
  return <><div ref={box} className="bx-drumgrid" onScroll={put}>{children}</div>{wide && <i ref={bar} className="bx-thumb" />}</>
}

function Grid({ t, d, n, page, vel }: { t: Track; d: Drums; n: number; page: number; vel: boolean }) {
  const wide = useWide(), pat = d.patterns[n], first = page * STEPS, box = useRef<HTMLDivElement>(null)
  const read = (r: number, c: number) => drums(project.get().tracks.find(x => x.id === t.id)!).patterns[n].rows[r][first + c]
  const write = (cells: [number, number][], v: string) => {
    const now = project.get().tracks.find(x => x.id === t.id)!, rows = [...drums(now).patterns[n].rows]
    for (const [r, c] of cells) rows[r] = put(rows[r], first + c, v)
    setPattern(now, n, { rows })
  }
  const place = (x: number, y: number) => {
    const b = box.current!.getBoundingClientRect(), fx = (x - b.left) / b.width * STEPS, fy = (y - b.top) / b.height * 8
    return { c: Math.max(0, Math.min(STEPS - 1, Math.floor(fx))), r: Math.max(0, Math.min(7, Math.floor(fy))), up: Math.max(.03, Math.min(1, 1 - (fy - Math.floor(fy)))) , y: fy }
  }
  const hear = (r: number, v = HIT) => { if (project.get().transport === 'stopped' && !drumView.get().loop) engine.touch(t.id, d.sounds[r], force(v)) }
  // A tap changes one cell. A drag paints or cleans every cell under the finger: the first cell decides.
  const tap = (e: React.MouseEvent) => {
    const { r, c, up } = place(e.clientX, e.clientY), was = read(r, c)
    if (vel) { if (was !== '0') { write([[r, c]], strength(up)); hear(r, strength(up)) } return }
    if (was === '0') hear(r) // first the sound, then the work
    write([[r, c]], was === '0' ? HIT : '0')
  }
  const down = (e: ReactPointer) => {
    if (e.button) return
    const a = place(e.clientX, e.clientY), was = read(a.r, a.c)
    let last = { x: e.clientX, y: e.clientY }, value = was === '0' ? HIT : '0'
    if (vel) return void (was !== '0' && drag(e, {
      slop: 4, start: gesture.start,
      move: (_, __, m) => { const v = strength(Math.max(.03, Math.min(1, a.r + 1 - place(m.clientX, m.clientY).y))); if (v !== read(a.r, a.c)) write([[a.r, a.c]], v) },
      end: () => { gesture.end(); hear(a.r, read(a.r, a.c)) },
    }))
    drag(e, {
      axis: wide ? 'x' : undefined, // up and down scrolls the rows
      start: () => { gesture.start(); write([[a.r, a.c]], value) },
      move: (_, __, m) => {
        const far = Math.max(1, Math.ceil(Math.hypot(m.clientX - last.x, m.clientY - last.y) / 6)), cells: [number, number][] = []
        for (let i = 1; i <= far; i++) { const q = place(last.x + (m.clientX - last.x) * i / far, last.y + (m.clientY - last.y) * i / far); if ((read(q.r, q.c) === '0') !== (value === '0')) cells.push([q.r, q.c]) }
        last = { x: m.clientX, y: m.clientY }
        if (cells.length) write(cells, value)
      },
      end: gesture.end,
    })
  }
  return <div ref={box} className={vel ? 'bx-steps vel' : 'bx-steps'} style={{ position: 'absolute', left: 49, right: 9, top: 217, bottom }} onPointerDown={down} onClick={tap}>
    {pat.rows.map((row, r) => <Row key={r} r={r} cells={row.slice(first, first + STEPS)} vel={vel} />)}
  </div>
}

/** Things that move while the pattern plays: the light column, the row icons and the block in the strip. */
function Rows({ t, d, n, page, step }: { t: Track; d: Drums; n: number; page: number; step: number }) {
  const wide = useWide(), { pop: open, rowSel } = bx.use(s => ({ pop: s.pop, rowSel: s.rowSel })), rows = d.patterns[n].rows
  return <>
    {step >= 0 && Math.floor(step / STEPS) === page && <i className="bx-now16" style={{ left: stepAt((step % STEPS) / STEPS, wide), bottom }} />}
    <div className="bx-rowicons" style={{ bottom }}>{d.sounds.map((s, r) => <button key={r} aria-label={`${DRUM_NAMES[s]}, row ${r + 1}`} className={open === 'row' && rowSel === r || step >= 0 && rows[r][step] !== '0' ? 'on' : ''}
      onClick={() => { bx.set({ rowSel: r }); pop('row'); engine.touch(t.id, s, force(HIT)) }}><I n={`k${s}`} s={20} w={2} /><i className="bx-tri" /></button>)}</div>
  </>
}

function Strip({ d, n, page, step, go }: { d: Drums; n: number; page: number; step: number; go: (page: number) => void }) {
  const p = d.patterns[n], all = p.bars * STEPS, ref = useRef<HTMLDivElement>(null)
  const pick = (x: number) => { const b = ref.current!.getBoundingClientRect(); go(Math.max(0, Math.min(p.bars - 1, Math.floor((x - b.left) / b.width * p.bars)))) }
  return <div ref={ref} className="bx-strip16" aria-label="Pattern overview" onClick={e => pick(e.clientX)} onPointerDown={e => drag(e, { axis: 'x', move: (_, __, m) => pick(m.clientX) })}>
    <svg viewBox={`0 0 ${all} 30`} preserveAspectRatio="none" aria-hidden>{p.rows.flatMap((row, r) => [...row].map((c, i) => c !== '0' && <rect key={`${r}-${i}`} x={i + .03} y={.1 + r * 3.7} width={.94} height="2" />))}</svg>
    {step >= 0 && <i className="now" style={{ left: `${step / all * 100}%`, width: `${100 / all}%` }} />}
    {p.bars > 1 && <i className="box" style={{ left: `calc(${page / p.bars * 100}% - 2px)`, width: `calc(${100 / p.bars}% + 4px)` }} />}
  </div>
}

function Inner({ t }: { t: Track }) {
  const s = bx.use(s => ({ pop: s.pop, rowSel: s.rowSel, page: s.page, vel: s.vel, tip: s.tip })), n = drumView.use(v => v.letter[t.id] ?? 0), copied = drumView.use(v => v.copied), looping = drumView.use(v => v.loop?.track === t.id)
  const playing = project.use(p => p.transport !== 'stopped'), wide = useWide()
  const d = drums(t), pat = d.patterns[n], page = Math.min(s.page, pat.bars - 1), empty = isEmpty(pat), vel = s.vel && !empty, step = useStep(t, pat.bars * STEPS), loading = real.use(s => s.loading) && /^Real /.test(d.kit)
  const close = () => bx.set({ pop: '' })
  useEffect(() => { if (playing) loopPattern(null) }, [playing])
  useEffect(() => () => loopPattern(null), [])
  const swing = d.swing ? `Swing: ${d.swing}%` : 'No Swing'
  return <>
    <Head t={t} sub={loading ? 'Loading' : d.kit} onSub={playing ? undefined : () => bx.set({ view: 'kits', pop: '' })} />
    <div className="bx-drumpills">
    <button className={vel ? 'bx-pill on' : 'bx-pill'} style={{ ...at(8, 155, 39, 31), opacity: empty ? .4 : 1 }} disabled={empty} aria-label="Velocity" aria-pressed={vel} onClick={() => bx.set({ vel: !vel })}><Icon name="speaker" size={20} /></button>
    <button className={s.pop === 'swing' ? 'bx-pill on' : 'bx-pill'} style={{ ...at(55, 155, undefined, 31), padding: '0 14px 0 16px' }} onClick={() => pop('swing')}><span className="t">{swing}</span><Icon name={s.pop === 'swing' ? 'up' : 'down'} size={16} /></button>
    <button className={s.pop === 'bars' ? 'bx-pill on' : 'bx-pill'} style={{ position: 'absolute', right: 41, top: 155, height: 31, padding: '0 14px 0 16px' }} onClick={() => pop('bars')}><span className="t">{barsText(pat.bars)}</span><Icon name={s.pop === 'bars' ? 'up' : 'down'} size={16} /></button>
    </div>
    <button className="bx-drumdots" style={{ position: 'absolute', right: -4, top: 147, width: 48, height: 48 }} aria-label="View More" onClick={() => pop('menu')}><Icon name="dots" size={22} /></button>
    {[0, 1, 2, 3].map(b => <span key={b} className="t bx-beat" style={{ left: wide ? stepAt(b / 4, true) : `calc(48px + (100% - 56.4px) * ${b / 4})` }}>{`${page + 1}:${b + 1}`}</span>)}
    <Scroller><Rows t={t} d={d} n={n} page={page} step={step} />
      <Grid t={t} d={d} n={n} page={page} vel={vel} /></Scroller>
    <button style={{ position: 'absolute', left: 0, bottom: 1, width: wide ? 48 : 44, height: 46 }} aria-label={looping ? 'Stop pattern' : 'Play pattern'} disabled={playing} onClick={() => loopPattern(looping ? null : t)}>{looping ? <i className="bx-stop" /> : <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4.500 20 12 6 19.500Z" /></svg>}</button>
    <Strip d={d} n={n} page={page} step={step} go={page => bx.set({ page })} />
    {s.pop === 'swing' && <Pop onClose={close} origin="top left" className="bx-pop" style={{ ...(wide ? { right: 90, top: 146 } : { left: 20, top: 194 }), width: 292, height: 72 }}><Slider label="Swing" className="bx-swing" value={d.swing / 100} onChange={v => setData(t.id, { swing: Math.round(v * 100) })} style={{ position: 'absolute', left: 22, right: 22, top: 23 }} /></Pop>}
    {s.pop === 'bars' && <Pop onClose={close} className="bx-pop bx-bars" style={{ right: wide ? 90 : 41, top: wide ? 146 : 194, height: 58 }}>{[1, 2, 4].map(b => <button key={b} role="menuitem" className={pat.bars === b ? 'on' : ''} onClick={() => { close(); if (b !== pat.bars) setBars(t, n, b) }}><span className="t">{barsText(b)}</span></button>)}</Pop>}
    {s.pop === 'menu' && <Menu left={wide ? appBox().width - 168 : Math.min(234, window.innerWidth - 168)} top={wide ? 146 : 192} onClose={close} items={[
      ...(empty ? [] : [{ label: 'Copy', run: () => { drumView.set({ copied: pat }); ui.set({ toast: 'Copied to clipboard' }) } }]),
      ...(copied ? [{ label: 'Paste', run: () => setPattern(t, n, copied) }] : []),
      ...(empty ? [] : [{ label: 'Clear', danger: true, run: () => clearPattern(t, n) }]),
    ]} />}
    {s.pop === 'row' && <Pop onClose={close} origin="top left" className="bx-pop bx-sounds" style={{ left: 52, top: wide ? '100%' : `calc(222px + (100% - ${217 + bottom}px) * ${s.rowSel / 8})` }} fit>
      {DRUM_NAMES.map((name, i) => { const mine = d.sounds[s.rowSel] === i, taken = !mine && d.sounds.includes(i)
        return <button key={name} aria-label={name} aria-pressed={mine} disabled={taken} onClick={() => { engine.touch(t.id, i, force(HIT)); if (!mine) setData(t.id, { sounds: d.sounds.map((x, r) => r === s.rowSel ? i : x) }) }}><I n={`k${i}`} s={24} w={2} /></button> })}
    </Pop>}
    {s.pop === 'starters' && <Starters t={t} />}
    {s.tip && <button className="bx-tip" style={at(8, 137, 188, 35)} onClick={() => bx.set({ tip: false })}><span className="t">Access sound library here</span></button>}
  </>
}

function Starters({ t }: { t: Track }) {
  const close = () => bx.set({ pop: '' })
  const use = (i: number) => { close(); useStarter(t, i); if (!shelf.get().extra.drumTip) { bx.set({ tip: true }); shelf.set({ extra: { ...shelf.get().extra, drumTip: true } }); setTimeout(() => { const off = () => { bx.set({ tip: false }); window.removeEventListener('pointerdown', off, true) }; window.addEventListener('pointerdown', off, true); setTimeout(off, 4000) }) } }
  return <Sheet top={353} onClose={close}>
    <span className="t bx-title" style={{ top: 14 }}>Beat Starters</span>
    <p className="bx-sub" style={{ position: 'absolute', left: 16, right: 16, top: 38 }}>Select pre–made patterns to kick off your beat.<br />Recommended tempo included.</p>
    {[...STARTERS, null].map((s, i) => <button key={i} className={`bx-starter s${i}`} style={{ position: 'absolute', left: 16, right: 16, top: s ? 101 + i * 62 : 427, height: 62 }} onClick={() => s ? use(i) : close()}>
      <span style={{ ...at(18, 21), ...(s ? colorVar(t) : {}), color: s ? 'var(--c)' : 'var(--muted)' }}><I n="drumm" s={20} /></span>
      <T x={56} y={12} h={22}>{s?.name ?? 'Empty'}</T><T x={56} y={34} h={16} s={12} c="var(--muted)">{s ? `${s.tempo} BPM` : 'Start from scratch'}</T>
      {i === 0 && <span className="t" style={{ position: 'absolute', right: 24, top: 20, lineHeight: '22px', color: 'var(--muted)' }}>Default</span>}
    </button>)}
  </Sheet>
}

export function DrumMachine() {
  const t = useTrack('drums'), kits = bx.use(s => s.view === 'kits')
  if (!t) return null
  return <>
    <Panel><div style={colorVar(t)}><Inner key={t.id} t={t} /></div></Panel>
    {kits && <KitList drum pick={kit => { setData(t.id, { kit }); bx.set({ view: '' }) }} close={() => bx.set({ view: '' })} />}
  </>
}

/** The letters in the chip bar. The chosen one moves to the middle. */
export function Letters({ t }: { t: Track }) {
  const n = drumView.use(v => v.letter[t.id] ?? 0), ref = useRef<HTMLDivElement>(null), first = useRef(true)
  useEffect(() => { const e = ref.current!; e.scrollTo({ left: 18 + n * 42 - e.clientWidth / 2, behavior: first.current ? 'auto' : 'smooth' }); first.current = false }, [n])
  return <div ref={ref} className="bx-letters">{LETTERS.map((l, i) => <button key={l} aria-label={`Pattern ${l}`} aria-pressed={n === i} className={n === i ? 'on' : ''} onClick={() => { pickLetter(t.id, i); bx.set({ page: 0 }) }}>{l}</button>)}<i /></div>
}

/** "Insert Pattern" (the "+" of the transport, or a tap on an empty place) and "Choose Pattern" (a pattern in the song). */
function PatternSheet({ choose, close }: { choose?: boolean; close: () => void }) {
  const t = useTrack('drums'), region = project.use(p => p.selectedRegion)
  if (!t) return null
  const list = usedPatterns(t), now = choose ? t.regions.find(r => r.id === region)?.pattern : undefined, h = list.length * 48
  return <Sheet top={874 - 158 - h} onClose={close}>
    <span className="t bx-title" style={{ top: 14 }}>{choose ? 'Choose Pattern' : 'Insert Pattern'}</span>
    <div className="bx-patlist" style={{ top: 62, ...colorVar(t) }}>{list.map(i => <button key={i} onClick={() => { close(); if (choose) editRegion(region!, { pattern: i }); else insertPattern(t, i) }}>
      <Icon name="drum" size={20} /><span className="t">{`Pattern ${LETTERS[i]}`}</span>{i === now && <span className="now"><Icon name="check" size={16} /></span>}</button>)}</div>
    <div className="bx-patlist" style={{ top: 78 + h }}><button onClick={() => { close(); newPattern(t, choose ? region! : undefined) }}><Icon name="plus" size={20} /><span className="t">New Pattern</span></button></div>
  </Sheet>
}
export const InsertPattern = ({ close }: { close: () => void }) => <PatternSheet close={close} />
export const ChoosePattern = ({ close }: { close: () => void }) => <PatternSheet choose close={close} />

