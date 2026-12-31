// Effects of a track: preset browser, search, effect picker, preset details, generator. The chain editor is in chain.tsx.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { gesture, makeStore, shelf, ui, type OwnPreset } from '../../store'
import { Ask, Icon, Sheet } from '../../ui'
import { OUT, drag, hold, still, useBack, useMotion } from '../../feel'
import type { SlotProps } from '../../routes'
import { Late, Panel, closePanel, low } from '../../screens/Panel'
import { freeName, presetName, ranked } from '../../rules'
import { ABOUT, FX, GROUPS, START } from './data'
import { own as asIs, t } from '../../lang'
import { bringSaved, chainFor, cover, current, drafts, dropPreset, idOf, kept, link, presetOf, renamePreset, savePreset, savedOf, switchCustom, titleOf, toggleFav, vx } from './state'
import { B, Bar, Full, I, T, TrackHead, at } from './parts'
import { MOST, PRESETS, PRESET_TABS, SHARED, fromWords, refine, titleFrom } from './presets'
import { Blend, Editor, Items, gone } from './chain'
import { Face } from './faces'
import { useWide } from '../../wide'
import { canRead } from '../../shots'
import { Shots } from './shots'

const set = vx.set, MINE = 'My Presets', FAV = 'fav'
const load = (id: string | null) => {
  set({ preset: id, chain: id ? chainFor(id) : [], sel: 0 })
  if (id) { const { extra } = shelf.get(), old = (extra.recent as string[] | undefined) ?? []; shelf.set({ extra: { ...extra, recent: [id, ...old.filter(x => x !== id)].slice(0, 12) } }) }
}
const tip = (name: string) => { const { extra } = shelf.get(), first = !extra[name]; if (first) shelf.set({ extra: { ...extra, [name]: true } }); return first }

export function Effects(_: SlotProps) {
  const page = vx.use().page
  // A new visit starts with the list, on the tab of the loaded preset.
  const [ready, setReady] = useState(still())
  useLayoutEffect(() => {
    if (still()) return
    bringSaved()
    const v = vx.get(), p = presetOf(v.preset)
    set({ page: 'browser', presetMenu: false, tooltip: false, menu: false, drop: null, number: null, presetInfo: null, several: null, presetTab: !v.chain.length ? v.aside || shelf.get().presets.length ? MINE : 'New' : v.dirty || !p ? MINE : shelf.get().favs.includes(v.preset!) ? FAV : p.mine ? MINE : p.tab })
    setReady(true)
  }, [])
  return ready && <>
    <Browser /><Unsaved />
    {page === 'search' && <Search />}
    {(page === 'editor' || (page === 'picker' || page === 'gen' || page === 'save') && vx.get().from === 'editor') && <Editor />}
    {page === 'picker' && <Picker />}
    {page === 'save' && <Save />}
    {page === 'gen' && <Generator />}
    {page === 'shots' && <Shots />}
    <Gone />
  </>
}

/** Pages side by side. A swipe goes to the next or the previous one, a tap on a far tab slides it in. */
function Pager({ ids, value, bottom, onChange, children }: { ids: string[]; value: string; bottom: number; onChange: (id: string) => void; children: (id: string) => ReactNode }) {
  const row = useRef<HTMLDivElement>(null), i = Math.max(0, ids.indexOf(value)), last = useRef(i), swiped = useRef(false)
  useLayoutEffect(() => {
    const from = last.current
    last.current = i
    if (from !== i && !swiped.current && !still()) row.current!.animate([{ transform: `translateX(${i > from ? 100 : -100}%)` }, { transform: 'none' }], { duration: 220, easing: OUT })
    swiped.current = false
  }, [i])
  const down = (e: PointerEvent) => {
    const node = row.current!, w = node.offsetWidth
    let x = 0
    drag(e, {
      axis: 'x', move: dx => { x = dx > 0 && !i || dx < 0 && i === ids.length - 1 ? dx / 4 : dx; node.style.transform = `translateX(${x}px)` },
      end: ({ vx: speed, ok }) => {
        const to = !ok ? i : x < 0 && (speed < -.3 || x < -w / 2) ? Math.min(ids.length - 1, i + 1) : x > 0 && (speed > .3 || x > w / 2) ? Math.max(0, i - 1) : i
        if (to !== i) { swiped.current = true; flushSync(() => onChange(ids[to])) }
        node.style.transform = ''
        node.animate([{ transform: `translateX(${x + (to - i) * w}px)` }, { transform: 'none' }], { duration: 240, easing: OUT })
      },
    })
  }
  return <div className="vx-pager" style={{ bottom }} onPointerDown={down}><div ref={row}>
    {ids.slice(Math.max(0, i - 1), i + 2).map(id => <div key={id} className="vx-scroll-y vx-page" style={{ left: `${(ids.indexOf(id) - i) * 100}%` }}>{children(id)}</div>)}
  </div></div>
}

function Browser() {
  vx.use()
  const t = current()
  return <Panel close={closePanel} late>
    <TrackHead name={t?.name ?? 'Voice/Audio'} color={t?.color ?? 1} close={closePanel} />
    <Late top={150}><Presets /></Late>
  </Panel>
}
function Presets() {
  const v = vx.use(), many = v.several, { favs, presets } = shelf.use(s => ({ favs: s.favs, presets: s.presets })), tabs = useRef<HTMLDivElement>(null), first = useRef(true), wide = useWide()
  const loaded = v.chain.length > 0, custom = loaded && (!v.preset || v.dirty), tile = custom || !!v.aside, own = tile || presets.length > 0 || canRead(), ids = [FAV, ...(own ? [MINE] : []), ...PRESET_TABS], tab = ids.includes(v.presetTab) ? v.presetTab : 'New'
  const [tipAt, setTipAt] = useState<string | null>(null)
  useLayoutEffect(() => {
    const row = tabs.current, el = row?.querySelector<HTMLElement>('.sel')
    if (!row || !el) return
    if (still()) { row.scrollLeft = Math.max(0, el.offsetLeft + el.offsetWidth + 4 - row.clientWidth); return }
    // The chosen tab stands in the middle.
    row.scrollTo({ left: el.offsetLeft + (el.offsetWidth - row.clientWidth) / 2, behavior: first.current ? 'instant' : 'smooth' })
    first.current = false
  }, [tab, own, !many])
  const pick = (id: string) => {
    if (many) return set({ several: many.includes(id) ? many.filter(x => x !== id) : [...many, id] })
    setTipAt(null)
    if (v.preset === id && !custom && loaded) return load(null)
    guard(() => {
      load(id)
      if (tip('tipSelect')) setTipAt(id)
      else if (!SHARED.has(presetOf(id)?.tab ?? '') && tip('tipEdit')) set({ tooltip: true })
    })
  }
  const grid = (id: string) => {
    const list = id === FAV ? favs.filter(presetOf) : id === MINE ? presets.map(idOf) : PRESETS.filter(p => p.tab === id).map(idOf)
    return <>
      {id === FAV && !list.length ? <>
        <i className="vx-blob" style={at({ x: 'calc(50% - 48px)', y: 52, w: 96, h: 88 })}><I n="note" size={36} /></i>
        <T x={16} r={16} y={145} h={23} cls="vx-h">No favorite presets</T>
        <T x={32} r={32} y={175} style={{ textAlign: 'center', whiteSpace: 'normal' }}>Presets that you have marked as “Favorite” will appear here</T>
        <B x="calc(50% - 79px)" y={229} w={158} h={38} cls="vx-light" onClick={() => set({ presetTab: 'Browse' })}>Browse Presets</B>
      </> : <div className="vx-grid">
        {id === MINE && tile && !many && <button className={custom ? 'sel' : ''} onClick={switchCustom}><i style={{ background: cover('Custom') }} /><span>Custom</span></button>}
        {id === MINE && canRead() && !many && <button onClick={() => set({ page: 'shots' })}><i className="vx-new"><I n="camera" size={32} /></i><span>From Screenshots</span></button>}
        {list.map(n => <button key={n} className={(many ? many.includes(n) : loaded && !custom && v.preset === n) ? 'sel' : ''} onClick={() => pick(n)} onContextMenu={e => e.preventDefault()}
          onPointerDown={id === MINE && !many ? e => hold(e, () => { setTipAt(null); set({ several: [n] }) }, true) : undefined}>
          <i style={{ background: cover(n) }}>{id === 'New' && <b>New</b>}{many?.includes(n) && <em className="vx-tick"><Icon name="check" size={16} /></em>}</i><span>{favs.includes(n) && <I n="star" size={12} fill />}{asIs(titleOf(n))}</span>
          {tipAt === n && <em className="vx-tip2" onClick={e => { e.stopPropagation(); setTipAt(null) }}>Select again to unselect the preset</em>}
        </button>)}
      </div>}
    </>
  }
  if (wide) return <>
    <OneRow mine={presets.map(idOf)} favs={favs.filter(presetOf)} custom={custom ? 'on' : tile ? 'off' : null} sel={loaded && !custom ? v.preset : null} pick={pick} />
    {loaded && <PresetBar />}
    {tipAt && <B x={16} y={low(657)} h={38} cls="vx-tip" onClick={() => setTipAt(null)}>Select again to unselect the preset</B>}
  </>
  return <>
    {many ? <Several ids={many} /> : <div ref={tabs} className="vx-scroll-x vx-ptabs" style={at({ x: 0, r: 0, y: 169, h: 48 })}>
      <button aria-label="Favorites" className={tab === FAV ? 'sel' : ''} style={{ marginLeft: 4, width: 64, padding: 0 }} onClick={() => set({ presetTab: FAV })}><I n="star" fill={tab === FAV} /></button>
      {ids.slice(1).map(n => <button key={n} className={tab === n ? 'sel' : ''} onClick={() => set({ presetTab: n })}><span className="vx-t">{n}</span>{(n === 'New' || n === 'Browse') && <sup />}</button>)}
    </div>}
    <Pager ids={ids} value={tab} bottom={loaded && !many ? 163 : 55} onChange={presetTab => { setTipAt(null); set({ presetTab, several: null }) }}>{grid}</Pager>
    {loaded && !many && <PresetBar />}
    <div className="vx-foot" inert={!!many} style={{ opacity: many ? .4 : 1 }}>
      <B x={8} r={169} y={5} h={38} cls="vx-chip2" onClick={() => guard(() => set({ page: 'gen', from: 'browser', refine: false, query: '' }))}><I n="spark" size={20} /><span className="vx-t">Generate</span><b className="badge">AI</b></B>
      <B r={54} y={5} w={107} h={38} cls="vx-chip2" onClick={() => guard(() => set({ page: 'picker', from: 'browser', group: '', query: '', searching: false }))}><Icon name="plus" size={20} /><span className="vx-t">Create</span></B>
      <B r={8} y={5} w={38} h={38} label="Search" cls="vx-round" onClick={() => set({ page: 'search', group: '', query: '' })}><I n="search" size={20} /></B>
    </div>
  </>
}

/** Own presets to delete together. It stands in the place of the tabs. */
function Several({ ids }: { ids: string[] }) {
  const shut = () => set({ several: null })
  useBack(shut)
  return <div className="vx-several" style={at({ x: 0, r: 0, y: 169, h: 48 })}>
    <span className="vx-t">{ids.length === 1 ? '1 preset selected' : `${ids.length} presets selected`}</span>
    <button className="vx-chip2" onClick={shut}><span className="vx-t">Cancel</span></button>
    <button className="vx-chip2 danger" disabled={!ids.length} onClick={() => gone.set({ ids })}><I n="trash" size={18} /><span className="vx-t">Delete</span></button>
  </div>
}
function Gone() {
  const { ids } = gone.use(), shut = () => gone.set({ ids: [] })
  if (!ids.length) return null
  return <Ask title={ids.length === 1 ? 'Delete this preset?' : `Delete ${ids.length} presets?`} text="You won’t be able to undo this action." onClose={shut} buttons={[['Cancel', shut], ['Delete', () => { shut(); ids.forEach(dropPreset); set({ several: null }) }, true]]} />
}

/** On a phone on its side, all presets stand in one row: the own ones and the favorites, a line, and then the others. */
function OneRow({ mine, favs, custom, sel, pick }: { mine: string[]; favs: string[]; custom: 'on' | 'off' | null; sel: string | null; pick: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null), own = [...new Set([...mine, ...favs])]
  // The chosen preset is in sight.
  useLayoutEffect(() => { const r = row.current!, el = r.querySelector<HTMLElement>('.sel'); if (el && (el.offsetLeft < r.scrollLeft || el.offsetLeft + 58 > r.scrollLeft + r.clientWidth)) r.scrollLeft = el.offsetLeft - 90 }, [sel, custom])
  const card = (id: string, isNew?: boolean) => <button key={id} aria-label={titleOf(id)} aria-pressed={id === sel} className={id === sel ? 'sel' : ''} style={{ background: cover(id) }} onClick={() => pick(id)}>
    {isNew && <sup />}{id !== sel && <>{favs.includes(id) && <I n="star" size={12} fill />}<span>{asIs(titleOf(id))}</span></>}
  </button>
  return <div ref={row} className="vx-scroll-x vx-onerow">
    {custom && <button aria-label="Custom" aria-pressed={custom === 'on'} className={custom === 'on' ? 'sel' : ''} style={{ background: cover('Custom') }} onClick={switchCustom}>{custom === 'off' && <span>Custom</span>}</button>}
    {own.map(id => card(id))}
    {(custom || own.length > 0) && <hr />}
    {PRESETS.map(p => ({ id: idOf(p), isNew: p.tab === 'New' })).filter(p => !own.includes(p.id)).map(p => card(p.id, p.isNew))}
  </div>
}

/** A generated or changed chain that nobody saved would be lost: ask first. */
const ask = makeStore<{ next: (() => void) | null }>({ next: null })
const unsaved = () => { const v = vx.get(); return !!v.aside || v.chain.length > 0 && (!v.preset || v.dirty || !!drafts.get()[v.preset]) }
/** Forgets a generated preset. */
const dropDraft = () => { const v = vx.get(), id = v.aside ? v.aside.preset : v.preset; if (id && drafts.get()[id]) { drafts.set({ [id]: 0 }); shelf.set({ presets: shelf.get().presets.filter(p => idOf(p) !== id) }) } }
const guard = (next: () => void) => unsaved() ? ask.set({ next }) : next()
function Unsaved() {
  const { next } = ask.use(), shut = () => ask.set({ next: null })
  if (!next) return null
  return <Ask title="Unsaved Preset" text="Would you like to save it before continuing?" onClose={shut} buttons={[['Discard', () => { shut(); gesture.start(); dropDraft(); load(null); next(); gesture.end() }], ['Save', () => { shut(); if (vx.get().aside) switchCustom(); set({ page: 'save', from: 'browser' }) }]]} />
}

/** The loaded preset with its actions. It comes up from the buttons below. */
function PresetBar() {
  const v = vx.use(), favs = shelf.use(s => s.favs), ref = useRef<HTMLDivElement>(null), draft = drafts.use()[v.preset ?? ''], custom = (!v.preset || v.dirty) && !draft, id = custom ? 'Custom' : v.preset!, p = custom ? undefined : presetOf(id), shared = !!p && !p.mine && SHARED.has(p.tab), wide = useWide()
  useMotion(ref, () => [[{ transform: 'translateY(100%)' }, { transform: 'none' }], 220, OUT], () => null)
  const tweak = () => set({ page: 'gen', from: 'browser', refine: true, query: '' }), edit = () => set({ page: 'editor', tooltip: false })
  const menu = v.presetMenu && <Items origin="85% 100%" onClose={() => set({ presetMenu: false })} style={wide ? { right: 60, bottom: 100, width: 210 } : { right: 16, bottom: 145, width: 210 }} items={[
    ['spark', 'Refine With Prompt', tweak], ['adjust', 'Edit FX Chain', edit], ['star', favs.includes(id) ? 'Remove from Favorites' : 'Add to Favorites', () => toggleFav(id)], ['copy', 'Save as', () => set({ page: 'save', from: 'browser' })],
    ...(p?.mine ? [['pen', 'Edit Details', () => set({ page: 'save', from: 'browser', edit: true })], ...(wide ? [] : [['check', 'Select Multiple…', () => set({ several: [id], presetTab: MINE })]]), ['trash', 'Delete', () => gone.set({ ids: [id] }), true]] as [string, string, () => void, boolean?][] : [])]} />
  return <>
    <div className="vx-slot"><div ref={ref} className="vx-pbar">
      <i style={{ ...at({ x: 12, y: 12, w: 40, h: 40 }), background: cover(id), borderRadius: 6 }} />
      <T x={60} y={shared || draft || p?.mine ? 15 : 23.5} h={19} cls="vx-m" style={{ maxWidth: wide ? 'calc(45% - 68px)' : `calc(100% - ${draft ? 226 : 215}px)`, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 16 }}>{asIs(titleOf(id))}</T>
      {shared ? <>
        <button className="vx-by" style={at({ x: 60, y: 35 })} onClick={() => set({ presetInfo: id })}>by @studio<Icon name="info" size={14} /></button>
        <SaveShared id={id} style={{ right: 12, top: 16.5 }} more={{ presetTab: MINE }} />
      </> : draft ? <>
        <T x={60} y={35} h={16} cls="vx-help">{`Version ${draft}`}</T>
        <button className="vx-save ref" style={{ right: 84, top: 16.5 }} onClick={() => { shelf.set({ extra: { ...shelf.get().extra, refined: true } }); tweak() }}><I n="spark" size={18} />Refine{!shelf.get().extra.refined && <i className="newdot" style={{ right: 8, top: 5 }} />}</button>
        <button className="vx-save gen" style={{ right: 12, top: 16.5 }} onClick={() => set({ page: 'save', from: 'browser' })}>Save</button>
      </> : <>
        {p?.mine && <T x={60} y={35} h={16} cls="vx-help">{p.from ? 'by @studio' : 'By you'}</T>}
        <B r={custom ? 128 : 102} y={8.5} w={48} h={48} label="Refine" onClick={tweak}><I n="spark" size={22} /></B>
        <B r={custom ? 80 : 54} y={8.5} w={48} h={48} label="Edit FX Chain" onClick={edit}><I n="adjust" size={22} /></B>
        {custom ? <button className="vx-save" style={{ right: 12, top: 16.5 }} onClick={() => set({ page: 'save', from: 'browser' })}>Save</button>
          : <B r={6} y={8.5} w={48} h={48} label="View More" onClick={() => set({ presetMenu: true, tooltip: false })}><I n="vdots" /></B>}
      </>}
      {wide ? <Blend y={25} label="45%" from="calc(45% + 46px)" box={53} edge={shared ? 116 : draft || custom ? 184 : 156} /> : <Blend y={70.5} label={12} from={58} box={53} edge={12} />}
    </div></div>
    {v.tooltip && !shared && <B r={5} y={low(657)} h={38} cls="vx-tip" onClick={() => set({ tooltip: false })}>Edit the preset here</B>}
    {menu && (wide ? createPortal(menu, document.querySelector('.app')!) : menu)}
    {v.presetInfo && <About id={v.presetInfo} />}
  </>
}
/** "Save" puts a copy into My Presets, a tap on "Saved" takes it away again. A copy that the user changed asks first. */
function SaveShared({ id, style, more }: { id: string; style?: React.CSSProperties; more?: Parameters<typeof set>[0] }) {
  shelf.use(s => s.presets)
  const own = savedOf(id)
  return <button className="vx-save" style={style} onClick={e => {
    e.stopPropagation()
    if (!own) { const v = vx.get(), to = savePreset(id); set({ ...v.preset === id && !v.dirty && { preset: to }, ...more }); return ui.set({ toast: 'Preset saved' }) }
    if (JSON.stringify(own.chain) === JSON.stringify(presetOf(id)!.chain)) dropPreset(idOf(own)); else gone.set({ ids: [idOf(own)] })
  }}>{own ? 'Saved' : 'Save'}</button>
}
function About({ id }: { id: string }) {
  const p = presetOf(id)
  return <Sheet top={634} onClose={() => set({ presetInfo: null })}>
    <div className="sheet-title" style={{ top: 30 }}>{asIs(titleOf(id))}</div>
    <T x={16} r={16} y={76} style={{ textAlign: 'center', whiteSpace: 'normal', color: 'var(--muted)' }}>{p?.text}</T>
    <div className="vx-card" style={{ ...at({ x: 0, r: 0, y: 118 }), minHeight: 0 }}><i style={{ background: cover(id), borderRadius: 36 }} /><div><b>Studio</b><p className="vx-help">@studio</p><p className="vx-help">This preset comes with the app.</p></div></div>
  </Sheet>
}

/** The chips over a long list. One chosen chip leaves only its group; X shows all again. */
function Groups({ names, dots, recent }: { names: string[]; dots?: string[]; recent: boolean }) {
  const group = vx.use().group
  return <div className="vx-scroll-x vx-groups" style={at({ x: 0, r: 0, y: 64, h: 48 })}>
    {group ? <><button className="round" aria-label="Show all" onClick={() => set({ group: '' })}><I n="x" size={20} /></button><button className="sel">{group === 'Recent' ? <I n="history" size={20} /> : <span className="vx-t">{group}</span>}</button></>
      : <>{recent && <button className="sel pill" aria-label="Recent" onClick={() => set({ group: 'Recent' })}><I n="history" size={20} /></button>}
        {names.map(n => <button key={n} onClick={() => set({ group: n })}><span className="vx-t">{n}</span>{dots?.includes(n) && <sup />}</button>)}</>}
  </div>
}
/** Long list with group names that stay at the top. Only the first cards are drawn at once. */
function Sections({ top, groups, children }: { top: number; groups: { name: string; about?: string; items: string[] }[]; children: (n: string) => ReactNode }) {
  const { group, query } = vx.use(), box = useRef<HTMLDivElement>(null), one = group || query
  useEffect(() => { if (box.current) box.current.scrollTop = 0 }, [group, query])
  return <div ref={box} className="vx-scroll-y" style={at({ x: 0, r: 0, y: one ? 115 : top, h: `calc(100% - ${one ? 115 : top}px)` })}>
    {groups.map(g => <section key={g.name}>{!one && <h3 className="vx-sec">{g.name}{g.about && <small>{g.about}</small>}</h3>}{g.items.map(children)}</section>)}
    {one && !groups.some(g => g.items.length) && <T x={32} r={32} y={60} style={{ textAlign: 'center', color: 'var(--muted)' }}>No results</T>}
  </div>
}
const Input = () => {
  const query = vx.use().query, ref = useRef<HTMLInputElement>(null)
  return <><input ref={ref} autoFocus={!still()} enterKeyHint="done" className="vx-search" aria-label="Search" placeholder="Search..." value={query} onChange={e => set({ query: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    {query && <B r={4} y={4} w={48} h={48} label="Clear" onClick={() => { set({ query: '' }); ref.current?.focus() }}><I n="x" /></B>}</>
}
const has = (q: string, ...texts: string[]) => [...texts, ...texts.map(t)].some(x => x.toLowerCase().includes(q))

function Search() {
  const v = vx.use(), { favs, extra, presets } = shelf.use(), recent = ((extra.recent as string[]) ?? []).filter(presetOf), q = v.query.trim().toLowerCase(), all = [...presets, ...PRESETS]
  const sections = PRESET_TABS.map(name => ({ name, items: PRESETS.filter(p => p.tab === name).map(idOf) }))
  const groups = q ? [{ name: 'Results', items: all.filter(p => has(q, p.name, p.text)).map(idOf) }] : v.group === 'Recent' ? [{ name: 'Recent', items: recent }] : v.group ? sections.filter(s => s.name === v.group) : sections
  const back = () => set({ page: 'browser', query: '', group: '' })
  return <Full back={back}>
    <B x={4} y={4} w={48} h={48} label="Go Back" onClick={back}><I n="back" /></B>
    <Input />
    <Groups names={PRESET_TABS} dots={['New', 'Browse']} recent={recent.length > 0} />
    <Sections top={115} groups={groups}>{id => {
      const p = presetOf(id)!, shared = !p.mine && SHARED.has(p.tab), on = v.preset === id && v.chain.length > 0 && !v.dirty
      return <div key={id} className="vx-card" onClick={() => on ? load(null) : guard(() => load(id))}>
        <i className={on ? 'sel' : ''} style={{ background: cover(id) }} />
        <div>
          <b>{asIs(p.name)}{p.tab === 'New' && <u>New</u>}</b>
          {shared && <button className="vx-by" onClick={e => { e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur(); set({ presetInfo: id }) }}>by @studio<Icon name="info" size={14} /></button>}
          <span className="vx-text">{p.text}</span>
          <p className="vx-list"><em>FX</em>{p.chain.map(([n], i) => <span key={i}>{n}</span>)}</p>
        </div>
        {shared ? <SaveShared id={id} />
          : <button className="vx-star" aria-label="Favorite" aria-pressed={favs.includes(id)} onClick={e => { e.stopPropagation(); toggleFav(id) }}><I n="star" fill={favs.includes(id)} size={22} /></button>}
      </div>
    }}</Sections>
    {v.presetInfo && <About id={v.presetInfo} />}
  </Full>
}

function Picker() {
  const v = vx.use(), { recentFx, favFx } = shelf.use(s => ({ recentFx: s.recentFx, favFx: s.favFx })), q = v.query.trim().toLowerCase()
  const add = (n: string) => {
    // "Create" starts a new chain with this effect.
    const now = vx.get(), old = now.from === 'browser' ? [] : now.chain
    if (old.length >= MOST) return ui.set({ toast: `You can add up to ${MOST} effects` })
    const i = old.length ? Math.min(now.sel, old.length - 1) + 1 : 0, c = [...old]
    c.splice(i, 0, link(n, true, START[n]))
    shelf.set({ recentFx: [n, ...recentFx.filter(x => x !== n)].slice(0, 12) })
    set({ ...now.from === 'browser' && { preset: null }, chain: c, sel: i, page: 'editor', query: '', group: '', searching: false })
  }
  const all = Object.entries(GROUPS).map(([name, items]) => ({ name, about: ABOUT[name], items })), names = [...(favFx.length ? ['Favorites'] : []), ...Object.keys(GROUPS)]
  const pool = v.group === 'Recent' ? [{ name: 'Recent', items: recentFx }] : v.group === 'Favorites' ? [{ name: 'Favorites', items: favFx }] : v.group ? all.filter(g => g.name === v.group) : all
  const found = q ? ranked(q, [...new Set(all.flatMap(g => g.items))], n => n, n => FX[n].cat, n => FX[n].desc, n => t(FX[n].cat), n => t(FX[n].desc)) : [], some = (items: string[]) => items.some(n => found.includes(n))
  const groups = q ? [{ name: 'Results', items: found.filter(n => pool.some(g => g.items.includes(n))) }] : pool
  // A search shows only the groups in which it finds something.
  const seen = q ? names.filter(n => some(n === 'Favorites' ? favFx : GROUPS[n])) : names
  const back = () => v.searching ? set({ searching: false, query: '' }) : set({ page: v.from === 'browser' ? 'browser' : 'editor', group: '', query: '' })
  return <Full back={back}>
    {v.searching ? <><B x={4} y={4} w={48} h={48} label="Go Back" onClick={back}><I n="back" /></B><Input /></> : <Bar title="Effects" back={back}><B r={4} y={4} w={48} h={48} label="Search" onClick={() => set({ searching: true })}><I n="search" size={27} /></B></Bar>}
    <Groups names={seen} recent={q ? some(recentFx) : recentFx.length > 0} />
    <Sections top={115} groups={groups}>{n => <div key={n} className="vx-item">
      <button className="vx-pick" onClick={() => add(n)}>
        <i><Face name={n} size={Math.min(46, FX[n].w * 47 / 56)} /></i>
        <span className="vx-cat2">{FX[n].cat}</span><span className="vx-name">{n}</span><span className="vx-desc">{FX[n].desc}</span>
      </button>
      <button className="vx-star" aria-label={`Favorite ${n}`} aria-pressed={favFx.includes(n)} onClick={() => shelf.set({ favFx: favFx.includes(n) ? favFx.filter(x => x !== n) : [n, ...favFx] })}><I n="star" fill={favFx.includes(n)} size={26} /></button>
    </div>}</Sections>
  </Full>
}

function Save() {
  const v = vx.use(), old = presetOf(v.preset), fixed = v.edit || !!drafts.get()[v.preset ?? '']
  // The fields start in the language of the user. What the user does not change is saved in English.
  const [raw] = useState(() => ({ name: fixed ? titleOf(v.preset!) : presetName(v.preset ? titleOf(v.preset) : null, shelf.get().presets.map(p => p.name)), text: (old?.text ?? '').slice(0, 50) }))
  const [first] = useState(() => ({ name: t(asIs(raw.name)), text: t(raw.text).slice(0, 50), tile: old?.tile ?? (v.edit ? 0 : 1), photo: old?.photo }))
  const [name, setName] = useState(first.name), [text, setText] = useState(first.text), [tile, setTile] = useState(first.tile), [photo, setPhoto] = useState(first.photo), [leave, setLeave] = useState(false), file = useRef<HTMLInputElement>(null)
  const away = () => set({ page: v.from === 'editor' ? 'editor' : 'browser', edit: false }), same = name === first.name && text === first.text && tile === first.tile && photo === first.photo, ok = !!name.trim() && v.chain.length > 0 && !(v.edit && same)
  const wide = useWide(), side = wide ? 'max(16px, 50% - 324px)' : 16
  const back = () => leave || same ? away() : setLeave(true)
  const done = () => {
    const was = v.edit || v.preset && drafts.get()[v.preset] ? titleOf(v.preset!) : null, others = shelf.get().presets.filter(p => p.name !== was)
    const own: OwnPreset = { name: freeName(name === first.name ? raw.name : name.trim(), others.map(p => p.name)), tab: MINE, text: text === first.text ? raw.text : text, chain: kept(vx.get().chain), mine: true, tile, photo, ...v.edit && { from: old?.from } }
    if (v.edit) { renamePreset(v.preset!, own); away(); return ui.set({ toast: 'Preset saved' }) }
    shelf.set({ presets: [own, ...others] })
    if (v.preset) drafts.set({ [v.preset]: 0 })
    set({ preset: idOf(own), page: 'browser', presetTab: MINE })
    ui.set({ toast: 'Preset saved' })
  }
  const read = async (f?: File) => {
    if (!f) return
    try {
      const pic = await createImageBitmap(f), n = Math.min(pic.width, pic.height), c = document.createElement('canvas')
      c.width = c.height = 224
      c.getContext('2d')!.drawImage(pic, (pic.width - n) / 2, (pic.height - n) / 2, n, n, 0, 0, 224, 224)
      setPhoto(c.toDataURL('image/jpeg', .8))
      setTile(0)
    } catch { ui.set({ toast: 'This picture does not open' }) }
  }
  return <Full back={back}>
    <Bar title="Preset Details" back={back}><B r={4} y={4} w={48} h={48} label="Done" off={!ok} style={{ opacity: ok ? 1 : .35 }} onClick={done}><Icon name="check" /></B></Bar>
    <T x={side} y={64} h={18}>Name</T>
    <input className="vx-field" aria-label="Name" maxLength={50} style={at({ x: side, r: side, y: 87, h: 38 })} value={name} onChange={e => setName(e.target.value)} />
    <T x={side} y={wide ? 141 : 159} h={19}>Description</T>
    <T r={side} y={wide ? 141 : 159} h={19} cls="vx-mute">{text.length}/50</T>
    <textarea className="vx-field" aria-label="Description" maxLength={50} placeholder="Describe your preset in a few words…" style={at({ x: side, r: side, y: wide ? 164 : 182, h: wide ? 82 : 116 })} value={text} onChange={e => setText(e.target.value)} />
    <div className="vx-scroll-x vx-tiles">
      <button aria-label="Photo" className={!tile && photo ? 'sel' : ''} style={photo ? { background: `center / cover url(${photo})` } : undefined} onClick={() => file.current?.click()}><I n="camera" /></button>
      {Array.from({ length: 10 }, (_, i) => i + 1).map(i => <button key={i} aria-label={`Tile ${i}`} className={tile === i ? 'sel' : ''} style={{ background: cover(`tile${i}`) }} onClick={() => setTile(i)} />)}
    </div>
    <input ref={file} type="file" accept="image/*" hidden onChange={e => { read(e.target.files?.[0]); e.target.value = '' }} />
    {leave && <Ask text="Discard all changes?" onClose={() => setLeave(false)} buttons={[['Cancel', () => setLeave(false)], ['Discard', away, true], ...(ok ? [['Save', done] as [string, () => void]] : [])]} />}
  </Full>
}

const IDEAS = ['Make my vocals sound crisp, balanced, and ready for a high–quality release', 'Deep, punchy vocal tone that cuts through a hard trap or hip hop track', 'Dreamy, wide voice with a long echo', 'Old radio voice for an intro']
const TWEAKS = ['More spacious and atmospheric, push the depth and room around it', 'Brighter and more open, bring out the airy top end', 'Punchier and more upfront, increase perceived loudness and presence']
/** Makes a new preset from words, or changes the loaded chain with them. */
function Generator() {
  const v = vx.use(), [busy, setBusy] = useState(false), old = v.refine && v.chain.length > 0, close = () => set({ page: v.from === 'editor' ? 'editor' : 'browser', query: '' })
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => {
      const now = vx.get(), words = now.query.trim()
      if (old) {
        const chain = refine(now.chain, words, (n, vals) => link(n, true, vals)), id = now.preset, n = drafts.get()[id ?? '']
        // The next version takes the place of the old one in My Presets.
        if (id && n) { shelf.set({ presets: shelf.get().presets.map(p => idOf(p) === id ? { ...p, chain: kept(chain) } : p) }); drafts.set({ [id]: n + 1 }) }
        set({ chain })
      }
      else {
        const mine = shelf.get().presets, name = titleFrom(words, mine.map(p => p.name)), line = words[0].toUpperCase() + words.slice(1), text = line.length > 50 ? line.slice(0, 50).replace(/[\s,]+\S*$/, '') : line
        const own: OwnPreset = { name, tab: MINE, text, chain: fromWords(words), mine: true, tile: 1 + [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 10 }
        shelf.set({ presets: [own, ...mine] })
        drafts.set({ [idOf(own)]: 1 })
        set({ preset: idOf(own), chain: own.chain.map(([n, vals]) => link(n, true, vals)), presetTab: MINE })
      }
      set({ sel: 0 }); close()
    }, 900)
    return () => clearTimeout(t)
  }, [busy])
  const word = old ? 'Refine' : 'Generate', go = () => {
    (document.activeElement as HTMLElement | null)?.blur()
    const words = v.query.trim(), known = old ? JSON.stringify(refine(v.chain, words, (n, vals) => link(n, true, vals))) !== JSON.stringify(v.chain) : fromWords(words).length > 0
    if (known) setBusy(true); else ui.set({ toast: old ? 'Nothing changed. Try "brighter", "less echo" or "more room".' : 'No known sound in this text. Try "bright", "deep", "echo" or "robot".' })
  }
  return <Sheet top={502} onClose={close}>
    <B x={4} y={12} w={48} h={48} label="Close" onClick={close}><I n="x" /></B>
    <T x={60} r={60} y={24} h={23} cls="vx-h">FX Preset Generator</T>
    {v.query && <B r={8} y={13} w={72} h={48} onClick={() => set({ query: '' })}>Clear</B>}
    <textarea autoFocus={!still()} className="vx-prompt" aria-label="Prompt" maxLength={260} placeholder={old ? 'Describe the changes you want to make' : 'Describe the sound you want to get'} style={at({ x: 16, r: 16, y: 84, h: 116 })} value={v.query} onChange={e => set({ query: e.target.value })} />
    {old && <div className="vx-used" style={at({ x: 16, r: 80, y: 202, h: 19 })}><i style={{ background: cover(v.preset ?? 'Custom') }} /><b>{v.preset ? asIs(titleOf(v.preset)) : 'Custom'}</b> <span>used as reference</span></div>}
    <T r={16} y={204} h={15} cls="vx-help">{v.query.length}/260</T>
    <div className="vx-scroll-x vx-ideas">{(old ? TWEAKS : IDEAS).map(s => <button key={s} className="vx-sugg" onClick={() => set({ query: t(s) })}><span>{s}</span></button>)}</div>
    <B x={16} r={16} y={308} h={48} cls={`vx-wide ${v.query.trim() && !busy ? 'go' : 'vx-mute'}`} off={!v.query.trim() || busy} onClick={go}>{busy ? <i className="vx-spin" style={{ width: 20, height: 20 }} /> : <><I n="spark" size={20} /><span style={{ marginLeft: 8 }}>{word}</span></>}</B>
  </Sheet>
}
