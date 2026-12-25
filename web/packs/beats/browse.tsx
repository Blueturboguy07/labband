// Full pages: instruments and drum kits, sampler kits, looper packs, sounds, beats, palette.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Sheet } from '../../ui'
import { useBack } from '../../feel'
import { engine } from '../../engine'
import { newProject } from '../../keep'
import { clock, edit, freshId, nextColor, project, shelf, track, ui, barSeconds } from '../../store'
import { I, T, Wave, art, at, bx, pop, toggle } from './state'
import { BEATS, DRUMS, GROUPS, KIT_LIST, PACK_LIST, barsOf, exampleOf, libClip, libSeconds, paletteLoops } from './library'
import { CHARACTERS, GENRES as SOUND_GENRES, INSTRUMENTS, KEYS, SAMPLES } from './samples'
import type { MyKit } from './pads'
import type { Pad } from './song'

const Page = ({ children, bar, light, back }: { children: ReactNode; bar?: boolean; light?: boolean; back: () => void }) => { useBack(back); return <div className={['page', bar && 'bar24', light && 'light'].filter(Boolean).join(' ')}>{children}</div> }
const right = (x: number, y: number, w: number, h: number): CSSProperties => ({ position: 'absolute', right: 402 - x - w, top: y, width: w, height: h })
const wide = (x: number, y: number, h?: number): CSSProperties => ({ position: 'absolute', left: x, right: x, top: y, height: h })
/** Favorites stay on the phone. */
const Fav = ({ id, style }: { id: string; style: CSSProperties }) => { const on = shelf.use(s => s.favs.includes(id))
  return <button style={style} aria-label="Add to Favorites" aria-pressed={on} onClick={e => { e.stopPropagation(); shelf.set({ favs: toggle(shelf.get().favs, id) }) }}><I n="star" s={24} fill={on} /></button> }
/** One preview at a time. */
let stopLast = () => {}
const Play = ({ id, clip, style, size = 32 }: { id: string; clip?: string; style: CSSProperties; size?: number }) => { const [on, set] = useState(false), timer = useRef(0)
  const off = () => { clearTimeout(timer.current); set(false); engine.preview(null) }
  useEffect(() => () => { if (timer.current) off() }, [])
  return <button className="bx-play" style={{ ...style, width: size, height: size }} aria-label={on ? 'Pause' : 'Play'} data-id={id} onClick={e => { e.stopPropagation(); if (on) return off(); stopLast(); stopLast = off; set(true); timer.current = window.setTimeout(off, 8000)
    Promise.resolve(engine.preview(clip ?? exampleOf(id))).then(s => { if (s && timer.current && stopLast === off) { clearTimeout(timer.current); timer.current = window.setTimeout(off, Math.min(60, s) * 1000) } }, () => off()) }}><I n={on ? 'pause' : 'play'} s={size / 2} fill /></button> }
const Search = ({ value, set, close }: { value: string; set: (v: string) => void; close: () => void }) =>
  <div className="bx-search" style={{ ...wide(52, 8, 40), right: 12 }}><I n="search" s={20} /><input autoFocus placeholder="Search" aria-label="Search" value={value} onChange={e => set(e.target.value)} /><button aria-label="Clear" onClick={close}><I n="close" s={18} /></button></div>
const has = (q: string, ...t: string[]) => !q || t.join(' ').toLowerCase().includes(q.trim().toLowerCase())
const Nothing = ({ text }: { text: string }) => <p className="bx-sub" style={{ padding: '120px 24px 0', fontSize: 16 }}>{text}</p>
const recent = (key: string) => (shelf.get().extra[key] ?? []) as string[]
const remember = (key: string, id: string) => shelf.set({ extra: { ...shelf.get().extra, [key]: [id, ...recent(key).filter(x => x !== id)].slice(0, 20) } })



const CHIPS: [string, string, number][] = [['808s', 'drumm', 99], ['Brass', 'note', 92], ['Drum Kits', 'k4', 119], ['Drum Pads', 'grid', 139], ['Piano', 'piano', 100], ['Strings', 'guitar', 105]]


const COVER: Record<string, string> = { '808s': 'art', Piano: 'red', 'Synth Basses': 'blue', 'Synth Lead': 'art', Strings: 'red', Brass: 'blue', 'Drum Pads': 'gold', 'Drum Kit': 'gold' }
const TYPES: Record<string, string> = { 'Drum Kits': 'Drum Kit', 'Drum Pads': 'Drum Pads' }
/** Instruments, or the drum kits of the drum machine. */
export function KitList({ drum, close, pick }: { drum?: boolean; close: () => void; pick: (name: string) => void }) {
  const [type, setType] = useState(''), [got, setGot] = useState(false), [find, setFind] = useState<string | null>(null), used = recent('kits')
  const chips = drum ? CHIPS.filter(c => TYPES[c[0]]) : CHIPS, q = find ?? ''
  const all = drum ? DRUMS : GROUPS.flatMap(([, names, t]) => names.map(n => [n, t] as [string, string])).concat(DRUMS)
  const list = all.filter(([n, t]) => (!type || t === (TYPES[type] ?? type)) && (!got || used.includes(n)) && has(q, n, t)), flat = drum || type || got || q
  const Row = ([name, t]: [string, string]) => <div key={name} className={`bx-kit ${COVER[t] ?? 'art'}`} role="button" aria-label={name} onClick={() => { remember('kits', name); pick(name) }}>
    <Play id={name} style={at(12, 16)} /><T x={56} y={11} h={23} s={16}>{name}</T><T x={56} y={36} h={15} s={12}>{t}</T><Fav id={name} style={{ position: 'absolute', right: 10, top: 18, width: 28, height: 28 }} /></div>
  return <Page back={close}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={close}><I n="back" /></button>
    {find === null ? <><T x={52} y={16} h={24} s={18}>Virtual Instruments</T><button style={right(350, 4, 48, 48)} aria-label="Search" onClick={() => setFind('')}><I n="search" /></button></> : <Search value={find} set={setFind} close={() => setFind(null)} />}
    <button className={got ? 'bx-pill on' : 'bx-pill'} style={at(20, 64, 52, 40)} aria-label="Downloaded" aria-pressed={got} onClick={() => setGot(!got)}><I n="cloud" s={22} /></button>
    <div className="bx-hscroll" style={{ position: 'absolute', left: 80, right: 0, top: 64, height: 40 }}><div className="bx-chips">{chips.map(([l, ic, w]) => <button key={l} style={{ width: drum && l === 'Drum Kits' ? 132 : w }} aria-pressed={type === l} className={type === l ? 'on' : ''} onClick={() => setType(type === l ? '' : l)}><I n={ic} s={22} />{l}</button>)}</div></div>
    <div className="bx-scroll" style={{ position: 'absolute', left: 0, right: 0, top: 112, bottom: 0 }}>
      {flat ? list.length ? list.map(Row) : <Nothing text="No instruments found" /> : GROUPS.map(([g, names, t]) => <section key={g}>
        <h3>{g}<button className="bx-viewall" onClick={() => setType(CHIPS.some(c => c[0] === t) ? t : '')}>View All</button></h3>{names.map(n => Row([n, t]))}</section>)}
    </div>
  </Page>
}

const COLLECT = [['Hot Trap', 'Trap'], ['Deep Hip Hop', 'R&B'], ['Night Drive', 'House']]
type Filter = { kind: '' | 'recent' | 'star'; Genre: string; Character: string; Key: string; BPM: string }
const NONE: Filter = { kind: '', Genre: '', Character: '', Key: '', BPM: '' }
const BPMS: Record<string, [number, number]> = { 'Under 90': [0, 89], '90 - 119': [90, 119], '120 - 139': [120, 139], '140 and more': [140, 999] }

/** Sampler kits and looper packs. */
export function KitPage({ looper, back, pick }: { looper?: boolean; back: () => void; pick: (name: string, pads?: (Pad | null)[]) => void }) {
  const [mine, setMine] = useState(false), [find, setFind] = useState<string | null>(null), [f, setF] = useState(NONE), [open, setOpen] = useState<null | 'Genre' | 'Character' | 'Key' | 'BPM'>(null), kits = shelf.use(s => (s.extra.kits ?? []) as MyKit[]), favs = shelf.use(s => s.favs)
  const all = looper ? PACK_LIST : KIT_LIST, slot = looper ? 'packs' : 'samplerKits', q = find ?? '', one = (i: number) => [...new Set(all.map(p => String(p[i])))]
  const list = all.filter(p => has(q, p[0], p[3]) && (!f.Genre || p[3] === f.Genre) && (!f.Character || p[4] === f.Character) && (!f.Key || p[2] === f.Key) && (!f.BPM || p[1] >= BPMS[f.BPM][0] && p[1] <= BPMS[f.BPM][1]) && (f.kind !== 'recent' || recent(slot).includes(p[0])) && (f.kind !== 'star' || favs.includes(p[0])))
  const flat = q || Object.values(f).some(Boolean), take = (n: string) => { remember(slot, n); pick(n) }
  const options = open === 'Genre' ? one(3) : open === 'Character' ? one(4) : open === 'Key' ? one(2) : Object.keys(BPMS)
  const Row = (p: typeof all[number]) => looper ? <div key={p[0]} className="bx-packrow" role="button" aria-label={p[0]} onClick={() => take(p[0])}>
    <span style={{ ...at(16, 8, 72, 72), background: art(p[0].length), borderRadius: 4 }} /><Play id={p[0]} style={at(20, 44)} /><p className="bx-two" style={{ position: 'absolute', left: 104, right: 104, top: 18 }}>{p[0]}<small>{`${p[1]} BPM • ${p[2].replace('M', 'm')}`}</small></p><Fav id={p[0]} style={right(304, 30, 28, 28)} /><span style={right(344, 32, 24, 24)}><I n="plus" /></span></div>
    : <div key={p[0]} className="bx-kit violet tall" role="button" aria-label={p[0]} onClick={() => take(p[0])}><Play id={p[0]} size={48} style={at(12, 16)} /><T x={72} y={20} h={22} s={16}>{p[0]}</T><T x={72} y={45} h={15} s={11}>{p[5]}</T><Fav id={p[0]} style={{ position: 'absolute', right: 10, top: 26, width: 28, height: 28 }} /></div>
  return <Page back={back}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={back}><I n="back" /></button>
    {find !== null ? <Search value={find} set={setFind} close={() => setFind(null)} /> : <>
      {looper ? <T x={52} y={16} h={24} s={18}>Looper Packs</T> : <div className="bx-seg round" style={{ position: 'absolute', left: 53, right: 57, top: 10, height: 36 }}>{['Curated', 'My Kits'].map((t, i) => <button key={t} aria-pressed={!!i === mine} className={!!i === mine ? 'on' : ''} onClick={() => setMine(!!i)}>{t}</button>)}</div>}
      <button style={right(350, 4, 48, 48)} aria-label="Search" onClick={() => setFind('')}><I n="search" /></button></>}
    {!mine && <div className="bx-hscroll" style={{ position: 'absolute', left: 0, right: 0, top: 60, height: 38 }}><div className="bx-fchips" style={{ padding: '0 16px' }}>
      {([['recent', 'history', 'Recently used'], ['star', 'star', 'Favorites']] as const).map(([k, ic, label]) => <button key={k} style={{ width: 38 }} aria-label={label} aria-pressed={f.kind === k} className={f.kind === k ? 'on' : ''} onClick={() => setF({ ...f, kind: f.kind === k ? '' : k })}><I n={ic} s={20} fill={k === 'star'} /></button>)}
      {(['Genre', 'Character', 'Key', 'BPM'] as const).map(l => <button key={l} style={{ padding: '0 14px' }} aria-label={l} aria-pressed={!!f[l]} className={f[l] ? 'on' : ''} onClick={() => setOpen(l)}>{f[l] || l}</button>)}</div></div>}
    {mine ? kits.length ? <div className="bx-scroll" style={{ position: 'absolute', left: 0, right: 0, top: 60, bottom: 0 }}>{kits.map(k => <div key={k.name} className="bx-kit violet tall" role="button" aria-label={k.name} onClick={() => pick(k.name, k.pads)}><T x={16} y={20} h={22} s={16}>{k.name}</T><T x={16} y={45} h={15} s={11}>{`${k.pads.filter(Boolean).length} pads`}</T>
      <button aria-label={`Delete ${k.name}`} style={{ position: 'absolute', right: 6, top: 16, width: 48, height: 48 }} onClick={e => { e.stopPropagation(); shelf.set({ extra: { ...shelf.get().extra, kits: kits.filter(x => x !== k) } }) }}><I n="trash" s={20} /></button></div>)}</div> : <Nothing text="No saved kits yet" />
      : <div className="bx-scroll" style={{ position: 'absolute', left: 0, right: 0, top: 106, bottom: 0 }}>
        {flat ? list.length ? list.map(Row) : <Nothing text="No packs found" /> : <>
          <h3 style={{ marginTop: looper ? 0 : 8 }}>{looper ? 'Trap & Hip Hop Packs' : 'Urban Beats & Vibes'}</h3>
          <div className="bx-hscroll" style={{ height: 370 }}><div style={{ display: 'flex', gap: 8, padding: '0 16px', width: 'max-content' }}>{COLLECT.map(([n, g], i) => <div key={n} className="bx-feature" style={{ background: art(i + (looper ? 6 : 1)) }}><Play id={n} size={54} style={at(158, 142)} /><footer /><T x={12} y={317} h={24} s={18}>{n}</T><T x={12} y={340} h={14} s={11}>{`${all.filter(p => p[3] === g).length} Packs`}</T><button className="bx-white-pill" style={at(284, 321, 74, 32)} onClick={() => setF({ ...NONE, Genre: g })}>Explore</button></div>)}</div></div>
          <h3 style={{ marginTop: 18 }}>{looper ? 'Recent Releases' : 'Creator Kits'}<button className="bx-viewall" onClick={() => setFind('')}>View All</button></h3>
          {all.map(Row)}</>}
      </div>}
    {open && <Sheet top={874 - 110 - options.length * 48} onClose={() => setOpen(null)}><span className="t bx-title" style={{ top: 14 }}>{open}</span><div className="bx-patlist" style={{ top: 62 }}>{options.map(o => <button key={o} onClick={() => { setF({ ...f, [open]: f[open] === o ? '' : o }); setOpen(null) }}><span className="t" style={{ left: 16 }}>{o}</span>{f[open] === o && <span className="now"><I n="check" s={16} /></span>}</button>)}</div></Sheet>}
  </Page>
}

/** Puts a sound of the library into the song: a new track at the playhead. */
export function addSound(name: string, bars = 4, tempo?: number) {
  if (ui.get().screen === 'create') newProject()
  const now = project.get(), first = !now.tracks.length && !!tempo, p = first ? { ...now, tempo: tempo! } : now, id = freshId(), region = freshId()
  const len = libSeconds(bars, p.tempo), dur = bars ? Math.min(len, bars * barSeconds(p)) : len
  edit({ ...(first ? { tempo } : {}), tracks: [...p.tracks, track(id, name, nextColor(), [{ id: region, start: clock.get(), dur, len, offset: 0, clip: libClip(name, bars, { tempo: p.tempo }), wave: 'silent' }])] })
  project.set({ selectedTrack: id, selectedRegion: region })
  ui.set({ screen: 'studio', slot: null, trackView: null, mixer: false, toast: `${name} added` })
}

const PACKS = [['Soda Glitch Vol. 2', '52 samples • Pop, Electronic'], ['Soda Glitch Vol. 1', '48 samples • Pop, Electronic'], ['Flip This: Back to Club\nHouse', '102 samples • EDM, Electronic'], ['Real Keys: Frosty 808s', '101 samples • Trap'], ['Real Keys: Night Emo\nTrap', '101 samples • Trap, Rock'], ['Marlo Vee Presents Warm\nWinter Vocals', '90 samples • Pop'], ['Flip This: Late Night\nGarage House', '100 samples • House, EDM'], ['Real Keys: Coast Trap', '80 samples • Trap']]

export function Browser({ close, pick, start }: { close: () => void; pick?: (n: string, clip: string) => void; start?: string }) {
  const s = bx.use(s => ({ tab: s.tab, sort: s.sort, pop: s.pop })), [q, setQ] = useState(''), [on, setOn] = useState<string[]>([]), used = recent('sounds')
  const tab = ['Browse', 'Packs', 'Samples'].includes(s.tab) ? s.tab : start ?? (pick ? 'Samples' : 'Browse')
  const add = (n: string) => { remember('sounds', n); if (pick) pick(n, libClip(n)); else addSound(n, barsOf(n)) }
  // Tags of one group widen the list, tags of two groups narrow it.
  const fits = (group: string[], v: string) => { const w = on.filter(x => group.includes(x)); return !w.length || w.includes(v) }
  const favs = shelf.use(s => s.favs), my = on.includes('My Sounds'), genres = on.filter(x => SOUND_GENRES.includes(x))
  const samples = sorted(SAMPLES.filter(x => has(q, x.n.replace(/_/g, ' '), x.inst, x.genre, x.char) && fits(['Loop', 'One Shot'], x.loop ? 'Loop' : 'One Shot') && fits(INSTRUMENTS, x.inst) && fits(CHARACTERS, x.char) && fits(SOUND_GENRES, x.genre) && fits(KEYS, x.key)
    && (!on.some(o => BPMS[o]) || on.some(o => BPMS[o] && x.bpm >= Math.max(1, BPMS[o][0]) && x.bpm <= BPMS[o][1])) && (!on.includes('Recently used') || used.includes(x.n)) && (!my || favs.includes(x.n))).map(x => x.n), s.sort)
  const packs = sorted(PACKS, s.sort === 'Random' ? 'Newest' : s.sort).filter(([n, m]) => has(q, n, m) && (!genres.length || genres.some(w => has(w, n, m))))
  const search = (v: string) => { setQ(v); if (v && tab === 'Browse') bx.set({ tab: 'Samples' }) }
  return <Page back={close}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={close}><I n="back" /></button>
    <T x={60} y={16} h={24} s={18}>Studio Sounds</T>
    <div className="bx-search" style={wide(16, 64, 40)}><I n="search" s={20} /><input placeholder="Search anything" aria-label="Search anything" value={q} onChange={e => search(e.target.value)} />{q && <button aria-label="Clear" onClick={() => setQ('')}><I n="close" s={18} /></button>}</div>
    {[['Browse', 16], ['Packs', 95], ['Samples', 161]].map(([t, x]) => <button key={t} className={`bx-tab ${tab === t ? 'on' : ''}`} style={at(Number(x), 119, undefined, 39)} aria-label={String(t)} onClick={() => bx.set({ tab: String(t), pop: '' })}>{t}</button>)}
    <div className="bx-scroll" style={{ ...wide(0, 175), bottom: 0 }}>
      {tab === 'Browse' && <div style={{ position: 'relative', height: 900 }}>
        <div className="bx-banner" style={wide(16, 0, 133)}><span style={{ ...at(16, 18), color: 'var(--brand)' }}><I n="wave" /></span><T x={52} y={19} h={19} style={{ fontWeight: 600 }}>Fresh sounds every week</T><T x={52} y={42} h={16} s={12}>Try new samples, use them in Studio, and</T><T x={52} y={58} h={16} s={12}>upload your own sounds.</T><button className="bx-white-pill" style={at(52, 86, 143, 31)} onClick={() => bx.set({ tab: 'Samples' })}>Browse Samples</button></div>
        <div className="bx-pager" style={at(181, 149, 40, 8)}><i /><i /><i /></div>
        {[['Made For You', 173, ['Velvet Rap Trap', 'Trap'], ['Melodic Metal', 'Metal'], ['Skate Punk', 'Rock']], ['Studio Picks', 436, ['Basement Sessions', 'Indie Rock'], ['Real Keys: Drill Trap', 'Trap'], ['Vocal Chops', 'Pop']]].map(([h, y, ...tiles], k) => <div key={String(h)} className="bx-block" style={wide(0, Number(y), k ? 320 : 254)}>
          <T x={16} y={22} h={22} s={18}>{String(h)}</T>
          <div className="bx-hscroll" style={wide(0, k ? 55 : 56, 200)}><div style={{ display: 'flex', gap: 16, padding: '0 16px', width: 'max-content' }}>{(tiles as string[][]).map(([n, g], i) => <div key={n} style={{ position: 'relative', width: 136, height: 196 }}><span style={{ ...at(0, 0, 136, 136), background: art(k * 3 + i), borderRadius: 8 }} /><Play id={n} size={48} style={at(8, 80)} /><T x={0} y={144} h={19}>{n}</T><T x={0} y={163} h={19} c="var(--muted)">{g}</T></div>)}</div></div>
        </div>)}
      </div>}
      {tab !== 'Browse' && <div className="bx-block" style={{ position: 'relative', minHeight: '100%', height: tab === 'Packs' ? 56 + packs.length * 88 : 56 + samples.length * 64 }}>
        <T x={16} y={15} h={19} style={{ fontWeight: 600 }}>{tab === 'Packs' ? 'All Packs' : 'All Samples'}</T>
        <button style={right(238, 8, 32, 32)} aria-label="Filters" onClick={() => pop('filters')}><I n="sliders" s={24} /></button><i style={{ ...right(278, 12, 1, 24), background: 'var(--line-strong)' }} />
        <button style={{ ...right(290, 15, 96, 19), justifyContent: 'flex-start', gap: 8, fontWeight: 600 }} aria-label={tab === 'Packs' ? 'Newest' : s.sort} onClick={() => pop('sort')}>{tab === 'Packs' ? (s.sort === 'Random' ? 'Newest' : s.sort) : s.sort}<I n={s.pop === 'sort' ? 'up' : 'down'} s={18} /></button>
        {tab === 'Samples' ? samples.map((n, i) => <div key={n} style={wide(0, 48 + i * 64, 64)}>
          <span style={{ ...at(16, 8, 48, 48), background: art(n.length), borderRadius: 4 }} /><Play id={n} style={at(24, 16)} />
          <T x={76} y={13} h={19} s={15} style={{ maxWidth: 'calc(100% - 196px)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n}</T><div style={at(76, 37, 156, 14)}><Wave seed={i} n={44} w={156} h={13} /></div><T x={237} y={36} h={16} s={12} c="var(--muted)">{barsOf(n) ? `${barsOf(n)} bars` : '00:01'}</T>
          <button className="bx-pill" style={right(292, 17, 62, 31)} aria-label={`Use ${n}`} onClick={() => add(n)}><I n="plus" s={18} /></button><Fav id={n} style={right(362, 20, 24, 24)} /></div>)
          : packs.map(([n, m], i) => { const two = n.includes('\n'); return <div key={n} role="button" aria-label={n.replace('\n', ' ')} style={wide(0, 48 + i * 88, 88)} onClick={() => { bx.set({ tab: 'Samples' }); setQ(''); setOn(SOUND_GENRES.filter(g => has(g, m))) }}>
            <span style={{ ...at(16, 8, 72, 72), background: art(i + 1), borderRadius: 4 }} />
            <p className="bx-two" style={{ ...at(104, two ? 8 : 22, 210, 72), whiteSpace: 'pre' }}>{n}<small>{m}</small></p><span className="badge" style={right(313, two ? 16 : 30, 34, 18)}>NEW</span><Fav id={n} style={right(360, 32, 28, 28)} /></div> })}
        {s.pop === 'sort' && <div className="bx-pop" role="menu" style={right(226, 47, 160, 200)}>{['Name', 'Newest', 'Popular', 'Random'].map((o, i) => <button key={o} role="menuitem" className="bx-mi" style={at(3, 3 + i * 48, 152, 48)} onClick={() => bx.set({ sort: o, pop: '' })}>{o}{s.sort === o && <span style={{ marginLeft: 'auto' }}><I n="check" s={18} /></span>}</button>)}</div>}
      </div>}
    </div>
    <button className="bx-white-pill bx-my" aria-pressed={my} onClick={() => { if (!my && !SAMPLES.some(x => favs.includes(x.n))) return ui.set({ toast: 'No saved sounds yet' }); bx.set({ tab: 'Samples' }); setOn(toggle(on, 'My Sounds')) }}><I n="wave" s={22} />My Sounds</button>
    {s.pop === 'filters' && <Filters on={on} set={setOn} count={samples.length} />}
  </Page>
}
const sorted = <T extends string | string[]>(list: T[], by: string) => { const c = [...list], key = (x: T) => typeof x === 'string' ? x : x[0]; return by === 'Name' ? c.sort((a, b) => key(a).localeCompare(key(b))) : by === 'Popular' ? c.sort((a, b) => key(a).length - key(b).length) : by === 'Newest' && typeof list[0] === 'string' ? c.reverse() : c }
const FEW: [string, string[], number][] = [['Type', ['Loop', 'One Shot'], 2], ['Instruments', INSTRUMENTS, 4], ['Character', CHARACTERS, 4], ['Genre', SOUND_GENRES, 3], ['BPM', Object.keys(BPMS), 0], ['Key', KEYS, 0]]
function Filters({ on, set, count }: { on: string[]; set: (v: string[]) => void; count: number }) {
  const shut = () => bx.set({ pop: '' }), [open, setOpen] = useState<string[]>([])
  useBack(shut)
  return <div className="bx-filters">
    <div className="list">
      <T x={0} y={28} h={24} s={16} style={{ right: 0, width: 'auto', textAlign: 'center', fontWeight: 600 }}>Filters</T>
      {[['Free sounds', 94], ['Recently used', 166]].map(([l, y]) => <div key={l}><T x={16} y={Number(y)} h={20}>{l}</T><button className={`bx-sw ${on.includes(String(l)) ? 'on' : ''}`} style={right(334, Number(y) - 6, 52, 31)} role="switch" aria-checked={on.includes(String(l))} aria-label={String(l)} onClick={() => set(toggle(on, String(l)))} /></div>)}
      <div className="groups">{FEW.map(([name, all, few]) => {
        const wide = open.includes(name), shown = wide ? all : all.filter((x, i) => i < few || on.includes(x)), rest = all.length - shown.length, flip = () => setOpen(toggle(open, name))
        return <section key={name} className={few ? '' : 'fold'}>{few ? <h4>{name}</h4> : <button className="head" aria-expanded={wide} onClick={flip}><span>{name}</span><I n={wide ? 'up' : 'down'} /></button>}
          {!!shown.length && <div className="chips">{shown.map(l => <button key={l} className={`bx-fchip ${on.includes(l) ? 'on' : ''}`} aria-pressed={on.includes(l)} onClick={() => set(toggle(on, l))}>{l}</button>)}
            {few > 0 && all.length > few && (rest > 0 || wide) && <button className="more" onClick={flip}>{wide ? 'Show less' : `${rest} more`}</button>}</div>}</section>
      })}</div>
    </div>
    <button style={{ position: 'absolute', left: 'calc(50% - 26px)', top: 0, width: 52, height: 14 }} className="bx-grip" aria-label="Close sheet" onClick={shut} />
    <i style={{ position: 'absolute', left: 0, right: 0, bottom: 75, height: 1, background: 'var(--line)' }} />
    <button className="bx-fchip" style={{ position: 'absolute', left: 16, bottom: 14, width: 94, height: 38, opacity: on.length ? 1 : .4 }} onClick={() => set([])}>Clear All</button><button className="bx-white-pill" style={{ position: 'absolute', left: 118, right: 16, bottom: 14, height: 38 }} onClick={shut}>{`Show ${count} results`}</button>
  </div>
}
export const Sounds = ({ close }: { close: () => void }) => <Browser close={close} />
export const AddSample = ({ close }: { close: () => void }) => <Browser close={close} start="Samples" />


export function Beats({ close }: { close: () => void }) {
  const s = bx.use(s => ({ tab: s.tab })), [chip, setChip] = useState(''), [genre, setGenre] = useState(''), [find, setFind] = useState<string | null>(null), favs = shelf.use(s => s.favs)
  const tab = find !== null ? 'All Beats' : ['Trending', 'Packs', 'All Beats', 'My Beats'].includes(s.tab) ? s.tab : 'Trending'
  const use = (n: string) => addSound(n, 8, BEATS.find(b => b[0] === n)?.[3])
  const list = BEATS.filter(([n, a, g]) => (!genre || g === genre) && has(find ?? '', n, a, g)), mine = BEATS.filter(b => favs.includes(b[0]))
  const Beat = ([n, a, g, bpm]: typeof BEATS[number], i: number) => <div key={n} style={wide(0, 24 + i * 64, 64)}><span style={{ ...at(16, 8, 48, 48), background: art(i + 4), borderRadius: 4 }} /><Play id={n} style={at(24, 16)} /><Fav id={n} style={right(284, 18, 28, 28)} /><T x={76} y={11} h={20} s={15}>{n}</T><T x={76} y={32} h={19} s={13} c="var(--muted)">{`${a}  •  ${g}  •  ${bpm} BPM`}</T><button className="bx-white-pill" style={right(322, 16, 64, 32)} onClick={() => use(n)}>Use</button></div>
  const scrolled = tab === 'All Beats' || tab === 'My Beats' ? -70 : 0
  return <Page bar back={close}>
    <button style={at(4, 28, 48, 48)} aria-label="Close" onClick={close}><I n="close" /></button>
    {find !== null ? <div style={wide(0, 24, 56)}><Search value={find} set={setFind} close={() => setFind(null)} /></div> : <T x={52} y={40} h={24} s={18}>Beats</T>}
    {find === null && <button style={right(350, 28, 48, 48)} aria-label="Search" onClick={() => setFind('')}><I n="search" /></button>}
    <div className="bx-hscroll" style={wide(0, 85, 41)}><div style={{ position: 'relative', width: 402, height: 41, marginLeft: 0 }}>
      {[['Trending', 16], ['Packs', 106], ['All Beats', 172], ['My Beats', 262]].map(([t, x]) => <button key={t} className={`bx-tab ${tab === t ? 'on' : ''}`} style={at(Number(x) + (scrolled && -40), 0, undefined, 41)} aria-label={String(t)} onClick={() => { setGenre(''); setFind(null); bx.set({ tab: String(t) }) }}>{t}</button>)}</div></div>
    <div className="bx-scroll" style={{ ...wide(0, 126), bottom: 0 }}>
      {tab === 'Trending' && <div style={{ position: 'relative', height: 1280 }}>
        <div style={{ ...wide(0, 0, 402), background: art(5) }}><T x={0} y={180} h={50} s={40} style={{ right: 0, width: 'auto', textAlign: 'center', letterSpacing: 6, opacity: .5 }}>SATIN</T>
          <div className="bx-now" style={at(16, 282, 370, 80)}><Play id="hero" size={48} style={at(16, 16)} /><T x={76} y={21} h={20}>Rooftops</T><T x={76} y={41} h={19} s={13}>Satin • R&B & Soul</T><button className="bx-pill" style={at(290, 24, 64, 32)} aria-label="Use Rooftops" onClick={() => use('Rooftops')}><I n="plus" s={18} /></button></div></div>
        <div className="bx-hscroll" style={wide(0, 426, 31)}><div style={{ position: 'relative', width: 480, height: 31 }}>{[['≡', 16, 31], ['Monday Releases', 55, 136], ['Top 10', 199, 65], ['Genres', 272, 67], ['Collections', 347, 100]].map(([l, x, w]) => <button key={l} className={`bx-fchip ${chip === l ? 'on' : ''}`} style={at(Number(x), 0, Number(w), 31)} onClick={() => { setChip(String(l)); if (l === 'Collections') bx.set({ tab: 'Packs' }); if (l === 'Top 10' || l === '≡') bx.set({ tab: 'All Beats' }) }}>{l}</button>)}</div></div>
        <div className="bx-block" style={wide(0, 481, 262)}><T x={16} y={20} h={22} s={18}>Monday Releases</T><span style={at(363, 19)}><I n="right" s={20} /></span>
          {BEATS.slice(3, 6).map(([n, a], i) => <button key={n} style={at(16 + i * 132, 59, 124, 176)} aria-label={n} onClick={() => use(n)}><span style={{ ...at(0, 0, 124, 124), background: art(i + 5), borderRadius: 8 }} /><T x={0} y={135} h={20}>{n}</T><T x={0} y={155} h={19} c="var(--muted)">{a}</T></button>)}</div>
        <div className="bx-block" style={wide(0, 751, 235)}><T x={16} y={20} h={22} s={18}>Genres</T>{['Hip Hop', 'Pop', 'K–Pop', 'Trap', 'Dance & EDM', 'Afro'].map((g, i) => <button key={g} className="bx-genre" style={at(16 + (i % 3) * 156, 51 + Math.floor(i / 3) * 88, 148, 80)} onClick={() => { setGenre(g); bx.set({ tab: 'All Beats' }) }}><T x={12} y={10} h={20}>{g}</T><i style={{ background: `var(--track-${[4, 1, 3, 2, 5, 6][i]})` }} /></button>)}</div>
      </div>}
      {tab === 'Packs' && <div className="bx-block" style={wide(0, 8, 286)}><button style={at(16, 16, 181, 250)} aria-label="Winter Block Hip-Hop" onClick={() => use('Winter Block Hip-Hop')}><span style={{ ...at(0, 0, 181, 181), background: art(1), borderRadius: 8 }} /><T x={0} y={193} h={20}>Winter Block Hip-Hop</T><T x={0} y={213} h={19} c="var(--muted)">5 beats</T></button></div>}
      {tab === 'All Beats' && <div className="bx-block" style={{ position: 'relative', minHeight: '100%', height: list.length * 64 + 30 }}>{!list.length && <Nothing text="No beats found" />}{list.map(Beat)}</div>}
      {tab === 'My Beats' && !!mine.length && <div className="bx-block" style={{ position: 'relative', minHeight: '100%', height: mine.length * 64 + 30 }}>{mine.map(Beat)}</div>}
      {tab === 'My Beats' && !mine.length && <div style={{ position: 'relative', height: 600 }}><span className="bx-empty" style={at(153, 164, 96, 80)}><I n="play" s={32} /></span><T x={0} y={393 - 126} h={24} s={16} style={{ right: 0, width: 'auto', textAlign: 'center' }}>No favorites yet</T><T x={0} y={426 - 126} h={19} style={{ right: 0, width: 'auto', textAlign: 'center' }}>Beats you have favorited will show up here</T><button className="bx-white-pill" style={at(130, 334, 143, 39)} onClick={() => bx.set({ tab: 'Trending' })}>Show Trending</button></div>}
    </div>
  </Page>
}

const GENRES = ['Pop', 'Hip Hop', 'R&B', 'Reggae', 'Lofi', 'House', 'Trap', 'Electronic', 'Rock', 'World']

export function Palette({ close }: { close: () => void }) {
  const s = bx.use()
  const all = paletteLoops(s.genre, s.bpm, s.pkey), [off, setOff] = useState<string[]>([]), [more, setMore] = useState(2)
  const loops = all.filter(n => !off.includes(n)).slice(0, more), bpmNow = parseInt(s.bpm)
  const send = () => {
    if (ui.get().screen === 'create') newProject()
    const p = project.get(), fresh = !p.tracks.length, tempo = fresh ? bpmNow : p.tempo, len = libSeconds(4, tempo), dur = Math.min(len, 4 * barSeconds({ ...p, tempo }))
    edit({ ...(fresh ? { tempo, key: s.pkey } : {}), tracks: [...p.tracks, ...loops.map(n => track(freshId(), n, nextColor(), [{ id: freshId(), start: clock.get(), dur, len, offset: 0, clip: libClip(n, 4, { tempo, key: s.pkey, genre: s.genre }), wave: 'silent' as const }]))] })
    project.set({ selectedTrack: project.get().tracks.at(-1)!.id }); ui.set({ screen: 'studio', slot: null, trackView: null, mixer: false, toast: 'Added to Studio' })
  }
  const drop = (k: 'genre' | 'bpm' | 'pkey', x: number, w: number, list: string[]) => <label className="bx-drop" style={{ ...at(0, 96, undefined, 36), left: `${x / 4.02}%`, width: `${w / 4.02}%` }}><select aria-label={k} value={s[k]} onChange={e => bx.set({ [k]: e.target.value })}>{list.map(o => <option key={o}>{o}</option>)}</select><I n="down" s={20} /></label>
  return <Page bar light back={() => s.chosen ? bx.set({ chosen: false }) : close()}>
    <button style={at(4, 28, 48, 48)} aria-label="Close" onClick={close}><I n="close" /></button>
    <T x={52} y={40} h={24} s={18}>Palette</T>
    {!s.chosen ? <>
      <p className="bx-lead" style={wide(16, 212, 56)}>Find matching loops on Studio<br />Sounds for inspiration</p>
      <p className="bx-sub" style={wide(16, 278, 20)}>Pick a genre to discover sounds:</p>
      {GENRES.map((g, i) => <button key={g} className="bx-gtile" style={{ position: 'absolute', left: i % 2 ? 'calc(50% + 4px)' : 16, width: 'calc(50% - 20px)', top: 374 + Math.floor(i / 2) * 72, height: 64, background: art(i) }} onClick={() => bx.set({ genre: g, chosen: true })}><I n="note" s={20} />{g}</button>)}
    </> : <>
      {drop('genre', 16, 118, GENRES)}{drop('bpm', 142, 118, ['70 BPM', '84 BPM', '120 BPM', '140 BPM'])}{drop('pkey', 268, 118, ['C Major', 'G♯ Minor', 'A Minor', 'F Major'])}
      {loops.map((n, i) => <div key={n} className="bx-loopcard" style={wide(16, 148 + i * 88, 80)}><span style={{ ...at(16, 16, 48, 48), background: art(i + 2), borderRadius: 6 }} /><T x={80} y={17} h={19} s={15}>{n}</T><div style={at(80, 43, 218, 23)}><Wave seed={i + 4} n={48} w={218} h={22} c="var(--ink)" /></div><button style={right(328, 24, 32, 32)} aria-label={`Remove ${n}`} onClick={() => { setOff([...off, n]); setMore(more - 1) }}><I n="close" s={20} /></button></div>)}
      <button className="bx-loopcard" style={{ ...wide(16, 148 + loops.length * 88, 80), gap: 8, fontWeight: 500 }} onClick={() => { if (off.length && loops.length + off.length >= all.length) setOff(off.slice(1)); setMore(Math.min(all.length, loops.length + 1)) }}><I n="plus" />Add Instrument</button>
      <Play id="all" size={48} style={{ position: 'absolute', left: 16, bottom: 8, width: 48, height: 48, background: 'var(--light-bg)', color: 'var(--ink)', border: 0 }} />
      <button className="bx-round light" style={{ position: 'absolute', left: 80, bottom: 8, width: 48, height: 48 }} aria-label="Sliders" onClick={() => bx.set({ chosen: false })}><I n="sliders" /></button>
      <button className="bx-dark-pill" style={{ position: 'absolute', right: 16, bottom: 8, width: 192, height: 48 }} disabled={!loops.length} onClick={send}>Add to Studio</button>
    </>}
  </Page>
}

