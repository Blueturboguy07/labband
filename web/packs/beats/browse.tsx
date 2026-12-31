// Full pages: instruments and drum kits, sampler kits, looper packs, sounds, beats, palette.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Ask, BugButton, Dialog, DialogButtons, Field, Menu, Sheet } from '../../ui'
import { real, say } from '../../device'
import { similar, type Like } from './similar'
import { useBack } from '../../feel'
import { engine } from '../../engine'
import { library, newProject } from '../../keep'
import { clock, edit, freshId, nextColor, project, shelf, track, ui, barSeconds, type Track } from '../../store'
import { I, T, Wave, art, at, bx, pop, toggle } from './state'
import { BEATS, DRUMS, GROUPS, KINDS, KIT_LIST, PACK_LIST, barsOf, exampleOf, libClip, libSeconds, paletteLoops } from './library'
import { CHARACTERS, GENRES as SOUND_GENRES, INSTRUMENTS, KEYS, SAMPLES } from './samples'
import { BEAT_PACKS, PACKS, count, madeFor, order, packOf, shuffle, topBeats, type Pack } from './packs'
import type { MyKit } from './pads'
import { REAL, type Pad } from './song'
import { own, t as shown } from '../../lang'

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
/** A search finds the English words and the words that the user sees. */
const has = (q: string, ...t: string[]) => !q || [t, t.map(shown)].some(w => w.join(' ').toLowerCase().includes(q.trim().toLowerCase()))
const Nothing = ({ text }: { text: string }) => <p className="bx-sub" style={{ padding: '120px 24px 0', fontSize: 16 }}>{text}</p>
const recent = (key: string) => (shelf.get().extra[key] ?? []) as string[]
const remember = (key: string, id: string) => shelf.set({ extra: { ...shelf.get().extra, [key]: [id, ...recent(key).filter(x => x !== id)].slice(0, 20) } })



const REALS = 'Real Instruments', CHIPS: [string, string, number][] = [[REALS, 'mic', 180], ['808s', 'drumm', 99], ['Brass', 'note', 92], ['Drum Kits', 'k4', 119], ['Drum Pads', 'grid', 139], ['Piano', 'piano', 100], ['Strings', 'guitar', 105], ['Synth', 'wave', 100]]


const COVER: Record<string, string> = { '808s': 'art', Piano: 'red', 'Synth Basses': 'blue', 'Synth Lead': 'art', Strings: 'red', Brass: 'blue', 'Drum Pads': 'gold', 'Drum Kit': 'gold', Organ: 'red', Bass: 'blue', Guitar: 'gold', Woodwinds: 'blue', Choir: 'violet' }
const TYPES: Record<string, string> = { 'Drum Kits': 'Drum Kit', 'Drum Pads': 'Drum Pads' }, ofType = (t: string, type: string) => type === 'Synth' ? t === 'Synths' || t === 'Synth Lead' : t === (TYPES[type] ?? type)
/** Instruments, or the drum kits of the drum machine. */
export function KitList({ drum, close, pick }: { drum?: boolean; close: () => void; pick: (name: string) => void }) {
  const [type, setType] = useState(''), [got, setGot] = useState(false), [find, setFind] = useState<string | null>(null), used = recent('instruments')
  const have = real.use(s => s.list), reals = REAL.filter(([n, t]) => have.some(x => x.name === n) && (!drum || t === 'Drum Kit')), rows = GROUPS.map(([g, names, t]) => [g, names.map(n => [n, KINDS[n] ?? t]), t] as [string, [string, string][], string])
  // The real ones stand below the first group.
  if (reals.length) rows.splice(1, 0, [REALS, reals, ''])
  // Keys play only the real drum kit. The computed kits stay in the drum machine.
  const all = drum ? [...reals, ...DRUMS] : rows.flatMap(r => r[1]), q = find ?? ''
  const chips = CHIPS.filter(c => drum ? TYPES[c[0]] : c[0] === REALS ? reals.length : !TYPES[c[0]] || all.some(r => ofType(r[1], c[0])))
  const list = all.filter(([n, t]) => (!type || (type === REALS ? reals.some(r => r[0] === n) : ofType(t, type))) && (!got || used.includes(n)) && has(q, n, t)), flat = drum || type || got || q
  const Row = ([name, t]: [string, string]) => <div key={name} className={`bx-kit ${KINDS[name] ? 'art' : COVER[t] ?? 'art'}`} role="button" aria-label={name} onClick={() => { remember('instruments', name); pick(name) }}>
    <Play id={name} style={at(12, 16)} /><T x={56} y={11} h={23} s={16}>{name}</T><T x={56} y={36} h={15} s={12}>{used.includes(name) && <span style={{ display: 'inline-block', verticalAlign: -3, marginRight: 4, height: 15 }}><I n="history" s={15} w={2} /></span>}{t}</T><Fav id={name} style={{ position: 'absolute', right: 10, top: 18, width: 28, height: 28 }} /></div>
  return <Page back={close}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={close}><I n="back" /></button>
    {find === null ? <><T x={52} y={16} h={24} s={18}>Virtual Instruments</T><button style={right(350, 4, 48, 48)} aria-label="Search" onClick={() => setFind('')}><I n="search" /></button></> : <Search value={find} set={setFind} close={() => setFind(null)} />}
    <button className={got ? 'bx-pill bx-got on' : 'bx-pill bx-got'} style={at(20, 64, 52, 40)} aria-label="Recently used" aria-pressed={got} onClick={() => setGot(!got)}><I n="history" s={22} /></button>
    <div className="bx-hscroll bx-kinds" style={{ position: 'absolute', left: 80, right: 0, top: 64, height: 40 }}><div className="bx-chips">{chips.map(([l, ic, w]) => <button key={l} style={{ width: drum && l === 'Drum Kits' ? 132 : w }} aria-pressed={type === l} className={type === l ? 'on' : ''} onClick={() => setType(type === l ? '' : l)}><I n={ic} s={22} />{l}</button>)}</div></div>
    <div className="bx-scroll bx-mid" style={{ position: 'absolute', left: 0, right: 0, top: 112, bottom: 0 }}>
      {flat ? list.length ? list.map(Row) : <Nothing text="No instruments found" /> : rows.map(([g, list, t]) => <section key={g}>
        <h3>{g}<button className="bx-viewall" onClick={() => setType(CHIPS.find(c => c[0] === g || c[0] === t)?.[0] ?? '')}>View All</button></h3>{list.map(Row)}</section>)}
    </div>
  </Page>
}

const COLLECT = [['Hot Trap', 'Trap'], ['Deep Hip Hop', 'R&B'], ['Night Drive', 'House']]
type Filter = { kind: '' | 'recent' | 'star'; Genre: string; Character: string; Key: string; BPM: string }
const NONE: Filter = { kind: '', Genre: '', Character: '', Key: '', BPM: '' }
/** A name of the user ends before the button at the right of its row. */
const short = (right: number) => ({ right, width: 'auto', overflow: 'hidden', textOverflow: 'ellipsis' }) as const
const BPMS: Record<string, [number, number]> = { 'Under 90': [0, 89], '90 - 119': [90, 119], '120 - 139': [120, 139], '140 and more': [140, 999] }

/** Sampler kits and looper packs. */
export function KitPage({ looper, back, pick }: { looper?: boolean; back: () => void; pick: (name: string, pads?: (Pad | null)[]) => void }) {
  const [mine, setMine] = useState(false), [find, setFind] = useState<string | null>(null), [f, setF] = useState(NONE), [open, setOpen] = useState<null | 'Genre' | 'Character' | 'Key' | 'BPM'>(null), kits = shelf.use(s => (s.extra.kits ?? []) as MyKit[]), favs = shelf.use(s => s.favs)
  const [dots, setDots] = useState<{ kit: MyKit; left: number; top: number } | null>(null), [gone, setGone] = useState<MyKit | null>(null), keepIt = () => setGone(null) // the three dots of an own kit, and the question before it goes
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
    {mine ? kits.length ? <div className="bx-scroll bx-mid" style={{ position: 'absolute', left: 0, right: 0, top: 60, bottom: 0 }}>{kits.map(k => <div key={k.name} className="bx-kit violet tall" role="button" aria-label={own(k.name)} onClick={() => pick(k.name, k.pads)}><T x={16} y={20} h={22} s={16} style={short(58)}>{own(k.name)}</T><T x={16} y={45} h={15} s={11}>{(n => `${n} pad${n === 1 ? '' : 's'}`)(k.pads.filter(Boolean).length)}</T>
      <button aria-label={`View More, ${own(k.name)}`} style={{ position: 'absolute', right: 6, top: 16, width: 48, height: 48 }} onClick={e => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); setDots({ kit: k, left: b.right - 186, top: b.top + 32 }) }}><I n="dots" s={20} /></button></div>)}</div> : <Nothing text="No saved kits yet" />
      : <div className="bx-scroll bx-mid" style={{ position: 'absolute', left: 0, right: 0, top: 106, bottom: 0 }}>
        {flat ? list.length ? list.map(Row) : <Nothing text="No packs found" /> : <>
          <h3 style={{ marginTop: looper ? 0 : 8 }}>{looper ? 'Trap & Hip Hop Packs' : 'Urban Beats & Vibes'}</h3>
          <div className="bx-hscroll" style={{ height: 370 }}><div className="bx-cards" style={{ display: 'flex', gap: 8, width: 'max-content' }}>{COLLECT.map(([n, g], i) => <div key={n} className="bx-feature" style={{ background: art(i + (looper ? 6 : 1)) }}><Play id={n} size={54} style={at(158, 142)} /><footer /><T x={12} y={317} h={24} s={18}>{n}</T><T x={12} y={340} h={14} s={11}>{`${all.filter(p => p[3] === g).length} Packs`}</T><button className="bx-white-pill" style={at(284, 321, 74, 32)} onClick={() => setF({ ...NONE, Genre: g })}>Explore</button></div>)}</div></div>
          <h3 style={{ marginTop: 18 }}>{looper ? 'All Packs' : 'All Kits'}</h3>
          {all.map(Row)}</>}
      </div>}
    {dots && createPortal(<div className="bx-over"><Menu left={dots.left} top={dots.top} onClose={() => setDots(null)} items={[{ label: 'Delete', danger: true, run: () => setGone(dots.kit) }]} /></div>, document.querySelector('.app') ?? document.body)}
    {gone && <Ask title={`Delete “${own(gone.name)}”?`} text="You won’t be able to undo this action." onClose={keepIt} buttons={[['Cancel', keepIt], ['Delete', () => { keepIt(); shelf.set({ extra: { ...shelf.get().extra, kits: kits.filter(x => x !== gone) } }) }, true]]} />}
    {open && <Sheet top={874 - 110 - options.length * 48} onClose={() => setOpen(null)}><span className="t bx-title" style={{ top: 14 }}>{open}</span><div className="bx-patlist" style={{ top: 62 }}>{options.map(o => <button key={o} onClick={() => { setF({ ...f, [open]: f[open] === o ? '' : o }); setOpen(null) }}><span className="t" style={{ left: 16 }}>{o}</span>{f[open] === o && <span className="now"><I n="check" s={16} /></span>}</button>)}</div></Sheet>}
  </Page>
}

/** New tracks, in an empty song with their own tempo. The tempo comes first: an edit that changes it also stretches the regions that come with it.
 *  One Undo takes back both. */
function place(tracks: Track[], head?: { tempo: number; key?: string }) { if (!head) return edit({ tracks }); edit(head); project.set({ tracks }) }
/** Puts a sound of the library into the song: a new track at the playhead. */
export function addSound(name: string, bars = 4, tempo?: number, own?: { clip: string; seconds: number }) {
  if (ui.get().screen === 'create') newProject()
  const now = project.get(), first = !now.tracks.length && !!tempo, p = first ? { ...now, tempo: tempo! } : now, id = freshId(), region = freshId()
  const len = own ? own.seconds : libSeconds(bars, p.tempo), dur = own ? own.seconds : bars ? Math.min(len, bars * barSeconds(p)) : len
  place([...p.tracks, track(id, name, nextColor(), [{ id: region, start: clock.get(), dur, len, offset: 0, clip: own ? own.clip : libClip(name, bars, { tempo: p.tempo }), wave: 'silent' }])], first ? { tempo: tempo! } : undefined)
  project.set({ selectedTrack: id, selectedRegion: region })
  ui.set({ screen: 'studio', slot: null, trackView: null, mixer: false, toast: `${name} added` })
}

const about = (p: Pack) => `${p.list.length} samples • ${p.tags.join(', ')}`, openPack = (p: Pack) => bx.set({ pack: p.name, pop: '' })
/** The tabs of a page. A row, not fixed places: with long words and large text of the phone they stay apart. */
const Tabs = <N extends string>({ y, h, names, tab, go }: { y: number; h: number; names: N[]; tab: string; go: (name: N) => void }) => <div className="bx-hscroll" style={wide(0, y, h)}><div style={{ display: 'flex', gap: 'min(23px, 5vw)', padding: '0 16px', width: 'max-content', height: h }}>
  {names.map(t => <button key={t} className={`bx-tab ${tab === t ? 'on' : ''}`} aria-label={t} onClick={() => go(t)}>{t}</button>)}</div></div>
/** One pack of a list: cover, name, what is in it, star. */
const PackRow = ({ p, y }: { p: Pack; y: number }) => <div role="button" aria-label={p.name} style={wide(0, y, 88)} onClick={() => openPack(p)}>
  <span style={{ ...at(16, 8, 72, 72), background: art(PACKS.indexOf(p)), borderRadius: 4 }} />
  <p className="bx-two" style={{ position: 'absolute', left: 104, right: 56, top: 22 }}>{p.name}<small>{about(p)}</small></p><Fav id={p.name} style={right(360, 32, 28, 28)} /></div>
/** A row of packs that goes to the side. */
const PackTiles = ({ title, y, packs, big, all }: { title: string; y: number; packs: Pack[]; big?: boolean; all?: () => void }) => <div className="bx-block" style={wide(0, y, 290)}><T x={16} y={big ? 21 : 24} h={big ? 22 : 19} s={big ? 18 : 14} style={{ fontWeight: 600 }}>{title}</T>{all && <button className="bx-viewall" style={{ position: 'absolute', right: 16, top: 18 }} onClick={all}>View All</button>}
  <div className="bx-hscroll" style={wide(0, 56, 226)}><div style={{ display: 'flex', gap: 16, padding: '0 16px', width: 'max-content' }}>{packs.map(p => <div key={p.name} role="button" aria-label={p.name} style={{ position: 'relative', width: 136, height: 220 }} onClick={() => openPack(p)}><span style={{ ...at(0, 0, 136, 136), background: art(PACKS.indexOf(p)), borderRadius: 8 }} /><Play id={p.list[0]} size={48} style={at(8, 80)} /><p className="bx-two" style={{ ...at(0, 144, 136, 76), fontSize: 14 }}>{p.name}<small>{p.tags.join(', ')}</small></p></div>)}</div></div></div>
const Latest = ({ y, big }: { y: number; big?: boolean }) => <PackTiles title="Latest Packs" y={y} big={big} packs={order(PACKS, 'Newest', p => [p.name]).slice(0, 4)} all={() => bx.set({ mine: '', like: null, tab: 'Packs', packSort: 'Newest' })} />

export function Browser({ close, pick, start }: { close: () => void; pick?: (n: string, clip: string) => void; start?: string }) {
  const s = bx.use(s => ({ tab: s.tab, sort: s.sort, packSort: s.packSort, pop: s.pop, like: s.like, mine: s.mine, pack: s.pack })), near = useSimilar(s.like), [q, setQ] = useState(''), [on, setOn] = useState<string[]>([]), used = recent('sounds')
  // Real facts only: the genres of this person, and the order in which the packs came. A person without songs and sounds gets no row "Made For You".
  const [mine] = useState(() => madeFor(library.get().map(f => f.genre)))
  const tab = ['Browse', 'Packs', 'Samples'].includes(s.tab) ? s.tab : start ?? (pick ? 'Samples' : 'Browse')
  const add = (n: string) => { remember('sounds', n); count(n); if (pick) pick(n, libClip(n)); else addSound(n, barsOf(n)) }
  // Tags of one group widen the list, tags of two groups narrow it.
  const fits = (group: string[], v: string) => { const w = on.filter(x => group.includes(x)); return !w.length || w.includes(v) }
  const fit = SAMPLES.filter(x => fits(['Loop', 'One Shot'], x.loop ? 'Loop' : 'One Shot') && fits(INSTRUMENTS, x.inst) && fits(CHARACTERS, x.char) && fits(SOUND_GENRES, x.genre) && fits(KEYS, x.key)
    && (!on.some(o => BPMS[o]) || on.some(o => BPMS[o] && x.bpm >= Math.max(1, BPMS[o][0]) && x.bpm <= BPMS[o][1])) && (!on.includes('Recently used') || used.includes(x.n)))
  const samples = order(fit.filter(x => has(q, x.n.replace(/_/g, ' '), x.inst, x.genre, x.char)).map(x => x.n), s.sort, n => [n])
  const packs = order(PACKS, s.packSort, p => [p.name, ...p.list]).filter(p => has(q, p.name, ...p.tags) && fit.some(x => p.list.includes(x.n))), pack = PACKS.find(p => p.name === s.pack)
  const sort = tab === 'Packs' ? s.packSort : s.sort
  useEffect(() => () => bx.set({ like: null, mine: '', pack: '' }), [])
  const search = (v: string) => { setQ(v); if (v && tab === 'Browse') bx.set({ tab: 'Samples' }) }
  if (pack) return <PackPage pack={pack} add={add} back={() => bx.set({ pack: '' })} />
  if (s.like) return <Alike like={s.like} list={near} add={add} back={() => s.like!.region ? close() : bx.set({ like: null })} />
  return <Page back={close}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={close}><I n="back" /></button>
    <T x={60} y={16} h={24} s={18}>Studio Sounds</T>
    <BugButton style={{ top: 10 }} />
    <div className="bx-search" style={wide(16, 64, 40)}><I n="search" s={20} /><input placeholder="Search anything" aria-label="Search anything" value={q} onChange={e => search(e.target.value)} />{q && <button aria-label="Clear" onClick={() => setQ('')}><I n="close" s={18} /></button>}</div>
    <Tabs y={119} h={39} names={['Browse', 'Packs', 'Samples']} tab={tab} go={t => bx.set({ tab: t, pop: '', like: null })} />
    <div key={tab} className="bx-scroll" style={{ ...wide(0, 175), bottom: 0 }}>
      {tab === 'Browse' && <div style={{ position: 'relative', height: mine.length ? 850 : 552 }}>
        <Banners />
        {mine.length > 0 && <PackTiles title="Made For You" y={173} packs={mine} big />}
        <Latest y={mine.length ? 471 : 173} big />
      </div>}
      {tab !== 'Browse' && <div className="bx-block" style={{ position: 'relative', minHeight: '100%', height: tab === 'Packs' ? 56 + packs.length * 88 : 56 + samples.length * 64 }}>
        <T x={16} y={15} h={19} style={{ fontWeight: 700 }}>{tab === 'Packs' ? 'All Packs' : 'All Samples'}</T>
        <button style={right(238, 8, 32, 32)} aria-label="Filters" onClick={() => pop('filters')}><I n="sliders" s={24} /></button><i style={{ ...right(278, 12, 1, 24), background: 'var(--line-strong)' }} />
        <button style={{ ...right(290, 15, 96, 19), justifyContent: 'flex-start', gap: 8, fontWeight: 700 }} aria-label={sort} onClick={() => pop('sort')}>{sort}<I n={s.pop === 'sort' ? 'up' : 'down'} s={18} /></button>
        {tab === 'Samples' ? samples.map((n, i) => <SoundRow key={n} n={n} i={i} y={48 + i * 64} add={() => add(n)} />)
          : packs.map((p, i) => <PackRow key={p.name} p={p} y={48 + i * 88} />)}
        {!(tab === 'Packs' ? packs : samples).length && <Nothing text={tab === 'Packs' ? 'No packs found' : 'No sounds found'} />}
        {s.pop === 'sort' && <div className="bx-pop" role="menu" style={right(226, 47, 160, 200)}>{['Name', 'Newest', 'Most used', 'Random'].map((o, i) => <button key={o} role="menuitem" className="bx-mi" style={at(3, 3 + i * 48, 152, 48)} onClick={() => { if (o === 'Random') shuffle(); bx.set({ [tab === 'Packs' ? 'packSort' : 'sort']: o, pop: '' }) }}>{o}{sort === o && <span style={{ marginLeft: 'auto' }}><I n="check" s={18} /></span>}</button>)}</div>}
      </div>}
    </div>
    <button className="bx-white-pill bx-my" onClick={() => bx.set({ mine: 'Favorites', pop: '' })}><I n="wave" s={22} />My Sounds</button>
    {s.mine && <MySounds pick={pick} close={close} />}
    {s.pop === 'filters' && <Filters on={on} set={setOn} count={tab === 'Packs' ? packs.length : samples.length} />}
  </Page>
}
const FEW: [string, string[], number][] = [['Type', ['Loop', 'One Shot'], 2], ['Instruments', INSTRUMENTS, 4], ['Character', CHARACTERS.filter(c => SAMPLES.some(x => x.char === c)), 4], ['Genre', SOUND_GENRES, 3], ['BPM', Object.keys(BPMS), 0], ['Key', KEYS, 0]]
function Filters({ on, set, count }: { on: string[]; set: (v: string[]) => void; count: number }) {
  const shut = () => bx.set({ pop: '' }), [open, setOpen] = useState<string[]>([])
  useBack(shut)
  return <div className="bx-filters">
    <div className="list">
      <T x={0} y={28} h={24} s={16} style={{ right: 0, width: 'auto', textAlign: 'center', fontWeight: 600 }}>Filters</T>
      <div><T x={16} y={94} h={20}>Recently used</T><button className={`bx-sw ${on.includes('Recently used') ? 'on' : ''}`} style={right(334, 88, 52, 31)} role="switch" aria-checked={on.includes('Recently used')} aria-label="Recently used" onClick={() => set(toggle(on, 'Recently used'))} /></div>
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
/** The nearest library sounds, or null while the search runs. */
function useSimilar(like: Like | null) {
  const [got, set] = useState<{ to: Like; names: string[] } | null>(null)
  useEffect(() => { if (!like) return; let live = true; similar(like).then(names => { if (live) set({ to: like, names }) }, e => { if (live) { bx.set({ like: null }); ui.set({ toast: say(e) }) } }); return () => { live = false } }, [like])
  return got && got.to === like ? got.names : null
}
/** The page "Similar Sounds": the source at the top, the nearest sounds under it. */
function Alike({ like, list, add, back }: { like: Like; list: string[] | null; add: (n: string) => void; back: () => void }) {
  const time = Math.max(1, Math.round(like.seconds ?? 0)), bars = like.sample ? barsOf(like.sample) : 0
  return <Page back={back}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={back}><I n="back" /></button>
    <T x={52} y={16} h={24} s={18}>Similar Sounds</T>
    <div className="bx-like" style={wide(16, 68, 64)}>
      <i style={at(16, 8, 48, 48)}><I n="note" s={24} /></i><T x={76} y={13} h={19} s={15} style={{ maxWidth: 'calc(100% - 92px)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{like.label}</T>
      <div style={{ ...at(76, 37, 156, 14), overflow: 'hidden' }}><Wave seed={like.label.length} n={44} w={156} h={13} /></div><T x={237} y={36} h={16} s={12} c="var(--muted)">{bars ? `${bars} bars` : `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`}</T></div>
    <div className="bx-scroll" style={{ ...wide(0, 152), bottom: 0, borderRadius: '12px 12px 0 0' }}>
      <div className="bx-block" style={{ position: 'relative', borderRadius: 12, minHeight: list ? '100%' : 0, height: 56 + (list?.length ?? 3) * 64 + 8 }}>
        <T x={16} y={16} h={19} style={{ fontWeight: 600 }}>More Like This</T>
        {list ? list.map((n, i) => <SoundRow key={n} n={n} i={i} y={48 + i * 64} add={() => add(n)} />) : [0, 1, 2].map(i => <div key={i} className="bx-ghost" style={wide(0, 48 + i * 64, 64)}><i style={at(16, 8, 48, 48)} /><i style={at(76, 14, 135, 21)} /><i style={at(76, 40, 156, 9)} /></div>)}
      </div>
    </div>
  </Page>
}
/** The sounds of one pack. */
function PackPage({ pack, add, back }: { pack: Pack; add: (n: string) => void; back: () => void }) {
  return <Page back={back}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={back}><I n="back" /></button>
    <T x={52} y={16} h={24} s={18}>{pack.name}</T>
    <div style={wide(0, 60, 88)}><span style={{ ...at(16, 8, 72, 72), background: art(PACKS.indexOf(pack)), borderRadius: 4 }} />
      <p className="bx-two" style={{ position: 'absolute', left: 104, right: 56, top: 22 }}>{pack.name}<small>{about(pack)}</small></p><Fav id={pack.name} style={right(360, 32, 28, 28)} /></div>
    <div className="bx-scroll" style={{ ...wide(0, 152), bottom: 0, borderRadius: '12px 12px 0 0' }}>
      <div className="bx-block" style={{ position: 'relative', borderRadius: 12, minHeight: '100%', height: 56 + pack.list.length * 64 + 8 }}>
        <T x={16} y={16} h={19} style={{ fontWeight: 600 }}>{`${pack.list.length} samples`}</T>
        {pack.list.map((n, i) => <SoundRow key={n} n={n} i={i} y={48 + i * 64} add={() => add(n)} />)}
      </div>
    </div>
  </Page>
}
type Upload = { n: string; clip: string; seconds: number }
type Group = { name: string; items: string[] }
const extra = <T,>(key: string) => (shelf.get().extra[key] ?? []) as T[], keep = (key: string, v: unknown[]) => shelf.set({ extra: { ...shelf.get().extra, [key]: v } })
/** One sound of a list: play, name, wave, "+" and the menu. */
function SoundRow({ n, i, y, add, own, drop }: { n: string; i: number; y: number; add: () => void; own?: Upload; drop?: [string, () => void] }) {
  const [menu, setMenu] = useState(0), [box, setBox] = useState(false), fav = shelf.use(s => s.favs.includes(n)), sample = SAMPLES.find(x => x.n === n), bars = own ? 0 : barsOf(n), time = own ? Math.max(1, Math.round(own.seconds)) : 1
  const pack = bx.get().pack || own ? undefined : packOf(n)
  const items = [
    { label: 'Find Similar Sounds', run: () => bx.set({ like: own ? { label: n, clip: own.clip, seconds: own.seconds } : { label: n, sample: n }, tab: 'Samples', mine: '', pack: '' }) },
    ...(pack ? [{ label: 'Go to Pack', run: () => openPack(pack) }] : []),
    { label: fav ? 'Remove from Favorites' : 'Add to Favorites', run: () => { shelf.set({ favs: toggle(shelf.get().favs, n) }); if (!fav) ui.set({ toast: 'Added to Favorites' }) } },
    { label: 'Add to Collection', run: () => setBox(true) },
    ...(own ? [] : [{ label: 'Add to Palette', run: () => { const g = sample?.genre; bx.set({ pins: [n, ...bx.get().pins.filter(x => x !== n)], chosen: true, mine: '', ...(g && GENRES.includes(g) ? { genre: g } : {}) }); ui.set({ slot: 'palette' }) } }]),
    ...(drop ? [{ label: drop[0], danger: true, run: drop[1] }] : []),
  ]
  return <div style={wide(0, y, 64)}>
    <span style={{ ...at(16, 8, 48, 48), background: art(n.length), borderRadius: 4 }} /><Play id={n} clip={own?.clip} style={at(24, 16)} />
    <T x={76} y={13} h={19} s={15} style={{ maxWidth: 'calc(100% - 196px)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.length > 23 ? `${n.slice(0, 10)}...${n.slice(-11)}` : n}</T><div className="bx-length"><i><Wave seed={i} n={44} w={156} h={13} /></i><small>{bars ? `${bars} bars` : `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`}</small></div>
    <button className="bx-pill" style={right(292, 17, 62, 31)} aria-label={`Use ${n}`} onClick={add}><I n="plus" s={18} /></button>
    <button style={right(354, 8, 40, 48)} aria-label={`View More, ${n}`} onClick={e => setMenu(e.currentTarget.getBoundingClientRect().top)}><I n="dots" s={20} /></button>
    {menu > 0 && createPortal(<div className="bx-over"><Menu left={window.innerWidth - 194} top={menu + 32} onClose={() => setMenu(0)} items={items} /></div>, document.querySelector('.app') ?? document.body)}
    {box && <ToCollection n={n} close={() => setBox(false)} />}
  </div>
}
function ToCollection({ n, close }: { n: string; close: () => void }) {
  const all = shelf.use(s => (s.extra.collections ?? []) as Group[]), [name, setName] = useState<string | null>(null), rows = Math.min(6, all.length + 1)
  const put = (to: string) => { const old = extra<Group>('collections'), g = old.find(x => x.name === to); keep('collections', g ? old.map(x => x === g ? { ...x, items: [n, ...x.items.filter(v => v !== n)] } : x) : [{ name: to, items: [n] }, ...old]); ui.set({ toast: `Added to ${own(to)}` }); close() }
  if (name !== null) return <Dialog title="New Collection" onClose={close}><Field label="Name" value={name} onChange={setName} onEnter={() => name.trim() && put(name.trim())} /><DialogButtons yes="Create" onYes={() => name.trim() && put(name.trim())} onNo={close} /></Dialog>
  return <Sheet top={874 - 96 - rows * 48} onClose={close}><span className="t bx-title" style={{ top: 14 }}>Add to Collection</span>
    <div className="bx-patlist" style={{ top: 58, maxHeight: rows * 48, overflowY: 'auto' }}><button onClick={() => setName('')}><span className="t">New Collection</span><I n="plus" s={20} /></button>{all.map(g => <button key={g.name} onClick={() => put(g.name)}><span className="t">{own(g.name)}</span><span className="t" style={{ color: 'var(--muted)' }}>{g.items.length}</span></button>)}</div></Sheet>
}
/** Favorites (packs and sounds), used sounds, own files and collections. */
export function MySounds({ pick, close }: { pick?: (n: string, clip: string) => void; close: () => void }) {
  const tab = bx.use(s => s.mine), back = () => bx.set({ mine: '' }), [q, setQ] = useState(''), [open, setOpen] = useState(''), [busy, setBusy] = useState(false), favs = shelf.use(s => s.favs), more = shelf.use(s => s.extra)
  const [gone, setGone] = useState<{ name: string; run: () => void } | null>(null), keepIt = () => setGone(null) // the question before an own sound or a collection goes
  const uploads = (more.uploads ?? []) as Upload[], groups = (more.collections ?? []) as Group[], group = groups.find(g => g.name === open), known = (n: string) => SAMPLES.some(x => x.n === n) || uploads.some(u => u.n === n)
  const names = (tab === 'Favorites' ? favs.filter(known) : tab === 'Recent' ? ((more.sounds ?? []) as string[]).filter(known) : tab === 'Uploads' ? uploads.map(u => u.n) : group?.items.filter(known) ?? []).filter(n => has(q, n.replace(/_/g, ' ')))
  const packs = tab === 'Favorites' ? favs.map(n => PACKS.find(p => p.name === n)).filter(p => !!p).filter(p => has(q, p.name, ...p.tags)) : []
  const add = (n: string) => { const own = uploads.find(u => u.n === n); remember('sounds', n); count(n); if (own) { if (pick) pick(n, own.clip); else addSound(n, 0, undefined, own) } else if (pick) pick(n, libClip(n)); else addSound(n, barsOf(n)); if (pick) close() }
  const load = async () => {
    setBusy(true)
    try { const c = await engine.pick(() => {}); if (c) { let n = c.name.replace(/\.[^.]*$/, ''); const base = n; for (let k = 2; known(n); k++) n = `${base} (${k})`; keep('uploads', [{ n, clip: c.clip, seconds: c.seconds }, ...extra<Upload>('uploads')]) } } catch (e) { ui.set({ toast: say(e) }) }
    setBusy(false)
  }
  const drop = (n: string): [string, () => void] | undefined => tab === 'Uploads' ? ['Delete', () => setGone({ name: n, run: () => keep('uploads', extra<Upload>('uploads').filter(u => u.n !== n)) })] : group ? ['Remove from Collection', () => keep('collections', extra<Group>('collections').map(g => g.name === open ? { ...g, items: g.items.filter(x => x !== n) } : g))] : undefined
  const list = tab === 'Collections' && !group
  const NONE_YET: Record<string, [string, string]> = { Favorites: ['star', 'You don’t have favorites yet.'], Recent: ['history', 'Sounds that you use show here.'], Uploads: ['cloud', 'You don’t have uploads yet.'], Collections: ['grid', group ? 'This collection is empty.' : 'You don’t have collections yet.'] }
  return <Page back={() => open ? setOpen('') : back()}>
    <button style={at(4, 4, 48, 48)} aria-label="Go Back" onClick={() => open ? setOpen('') : back()}><I n="back" /></button>
    <T x={60} y={16} h={24} s={18}>{open || 'My Sounds'}</T>
    <div className="bx-search" style={wide(16, 64, 40)}><I n="search" s={20} /><input placeholder="Search anything" aria-label="Search anything" value={q} onChange={e => setQ(e.target.value)} />{q && <button aria-label="Clear" onClick={() => setQ('')}><I n="close" s={18} /></button>}</div>
    <Tabs y={119} h={39} names={['Favorites', 'Recent', 'Uploads', 'Collections']} tab={tab} go={t => { setOpen(''); bx.set({ mine: t }) }} />
    <div className="bx-scroll" style={{ ...wide(0, 175), bottom: 0 }}>
      {packs.length > 0 && <div className="bx-block" style={{ position: 'relative', height: 64 + packs.length * 88, marginBottom: 8 }}><T x={16} y={15} h={19} style={{ fontWeight: 600 }}>Favorite Packs</T>{packs.map((p, i) => <PackRow key={p.name} p={p} y={48 + i * 88} />)}</div>}
      {(list ? groups.length : names.length) > 0 ? <div className="bx-block" style={{ position: 'relative', height: 64 + (list ? groups.length : names.length) * 64 }}>
        <T x={16} y={15} h={19} style={{ fontWeight: 600 }}>{packs.length ? 'Favorite Samples' : list ? `${groups.length} collection${groups.length > 1 ? 's' : ''}` : `${names.length} sample${names.length > 1 ? 's' : ''}`}</T>
        {tab === 'Uploads' && <button style={{ ...right(296, 11, 90, 28), justifyContent: 'flex-end', gap: 6, fontWeight: 600 }} disabled={busy} onClick={load}><I n="plus" s={18} />Upload</button>}
        {list ? groups.map((g, i) => <div key={g.name} role="button" aria-label={own(g.name)} style={wide(0, 48 + i * 64, 64)} onClick={() => setOpen(g.name)}><span style={{ ...at(16, 8, 48, 48), background: art(g.name.length + 2), borderRadius: 4 }} /><T x={76} y={13} h={19} s={15} style={short(64)}>{own(g.name)}</T><T x={76} y={34} h={16} s={12} c="var(--muted)">{`${g.items.length} sound${g.items.length === 1 ? '' : 's'}`}</T>
          <button style={right(346, 8, 48, 48)} aria-label={`Delete ${own(g.name)}`} onClick={e => { e.stopPropagation(); setGone({ name: g.name, run: () => keep('collections', groups.filter(x => x !== g)) }) }}><I n="trash" s={20} /></button></div>)
          : names.map((n, i) => <SoundRow key={n} n={n} i={i} y={48 + i * 64} own={uploads.find(u => u.n === n)} add={() => add(n)} drop={drop(n)} />)}
      </div> : packs.length ? null : q ? <Nothing text="No sounds found" /> : <div style={{ position: 'relative', height: 580 }}>
        <span className="bx-empty" style={{ position: 'absolute', left: 'calc(50% - 48px)', top: 72, width: 96, height: 92 }}><I n={NONE_YET[tab]?.[0] ?? 'star'} s={36} /></span>
        <T x={0} y={178} h={22} s={16} style={{ right: 0, width: 'auto', padding: '0 16px', textAlign: 'center', fontWeight: 600, whiteSpace: 'normal' }}>{NONE_YET[tab]?.[1]}</T>
        {tab === 'Uploads' && <button className="bx-white-pill" style={{ position: 'absolute', left: 'calc(50% - 60px)', top: 216, width: 120, height: 39, fontWeight: 600 }} disabled={busy} onClick={load}>Upload</button>}
        <Latest y={287} />
      </div>}
    </div>
    {gone && <Ask title={`Delete “${own(gone.name)}”?`} text="You won’t be able to undo this action." onClose={keepIt} buttons={[['Cancel', keepIt], ['Delete', () => { keepIt(); gone.run() }, true]]} />}
  </Page>
}
/** The three cards at the top. They turn by themselves and with a swipe. */
function Banners() {
  const [at0, setAt] = useState(0), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const t = setTimeout(() => { const b = ref.current; if (b) b.scrollTo({ left: (at0 + 1) % 3 * b.clientWidth, behavior: 'smooth' }) }, 5000); return () => clearTimeout(t) }, [at0])
  const card = (title: string, lines: string, label: string, run: () => void, first?: boolean) => <section key={title}><div className="bx-banner"><span style={{ ...at(16, 18), color: 'var(--brand)' }}>{first && <I n="wave" />}</span>
    <T x={first ? 52 : 16} y={19} h={19} style={{ fontWeight: 600 }}>{title}</T><p style={{ ...at(first ? 52 : 16, 42, first ? 280 : 290), maxWidth: `calc(100% - ${first ? 64 : 32}px)`, color: first ? undefined : 'var(--muted)' }}>{lines}</p>
    {!first && <span className="art">{[0, 1, 2].map(i => <i key={i} style={{ background: art(i + (label === 'Explore' ? 1 : 5)) }} />)}</span>}
    <button className="bx-white-pill" style={at(first ? 52 : 16, 85, undefined, 31)} onClick={run}>{label}</button></div></section>
  return <><div ref={ref} className="bx-banners" onScroll={e => { const b = e.currentTarget, i = Math.round(b.scrollLeft / b.clientWidth); if (i !== at0) setAt(i) }}>
    {card(`${SAMPLES.length} free sounds`, 'Try samples, use them in Studio, and upload your own sounds.', 'Browse Samples', () => bx.set({ tab: 'Samples' }), true)}
    {card('Find Similar', 'Quickly search for loops and samples in a similar style.', 'Explore', () => { bx.set({ tab: 'Samples' }); ui.set({ toast: 'Tap ⋮ on a sound, then Find Similar Sounds' }) })}
    {card('Palette', 'Generate matching loops in your genre for quick inspiration.', 'Try Now', () => ui.set({ slot: 'palette' }))}</div>
    <div className="bx-dots" style={wide(0, 149, 8)}>{[0, 1, 2].map(i => <i key={i} className={i === at0 ? 'on' : ''} />)}</div></>
}
export const Sounds = ({ close }: { close: () => void }) => <Browser close={close} />
export const AddSample = ({ close }: { close: () => void }) => <Browser close={close} start="Samples" />


const TILES = ['Hip Hop', 'Pop', 'R&B & Soul', 'Trap', 'Dance & EDM', 'Afro'], LATEST = 'Latest Beats', TOP = 'My Top 10', NEWEST = [...BEATS].reverse()
export function Beats({ close }: { close: () => void }) {
  // `only`: the genre, the pack or the list that All Beats shows. `from`: the tab that opened it.
  const s = bx.use(s => ({ tab: s.tab })), [chip, setChip] = useState(''), [{ only, from }, setOnly] = useState({ only: '', from: '' }), [find, setFind] = useState<string | null>(null), favs = shelf.use(s => s.favs), list0 = useRef<HTMLDivElement>(null)
  const tab = find !== null ? 'All Beats' : ['Browse', 'Packs', 'All Beats', 'My Beats'].includes(s.tab) ? s.tab : 'Browse'
  const use = (n: string) => { count(n); addSound(n, 8, BEATS.find(b => b[0] === n)?.[2]) }
  const open = (only: string) => { setOnly({ only, from: tab }); bx.set({ tab: 'All Beats' }) }, leave = () => { setOnly({ only: '', from: '' }); bx.set({ tab: from }) }
  const all = only === TOP ? topBeats() : only === LATEST ? NEWEST : BEAT_PACKS.find(p => p.name === only)?.list ?? BEATS.filter(b => !only || b[1] === only)
  const list = all.filter(([n, g]) => has(find ?? '', n, g)), mine = BEATS.filter(b => favs.includes(b[0]))
  const Beat = ([n, g, bpm]: typeof BEATS[number], i: number) => <div key={n} style={wide(0, (only ? 48 : 24) + i * 64, 64)}><span style={{ ...at(16, 8, 48, 48), background: art(i + 4), borderRadius: 4 }} /><Play id={n} style={at(24, 16)} /><Fav id={n} style={right(284, 18, 28, 28)} /><T x={76} y={11} h={20} s={15}>{n}</T><T x={76} y={34} h={15} s={13} c="var(--muted)" style={{ maxWidth: 'calc(100% - 198px)', whiteSpace: 'normal' }}>{`LabBand • ${g} • ${bpm} BPM`}</T><button className="bx-white-pill" style={right(322, 16, 64, 32)} onClick={() => use(n)}>Use</button></div>
  const go = (top: number) => list0.current?.scrollTo({ top, behavior: 'smooth' })
  return <Page bar back={only ? leave : close}>
    <button style={at(4, 28, 48, 48)} aria-label={only ? 'Go Back' : 'Close'} onClick={only ? leave : close}><I n={only ? 'back' : 'close'} /></button>
    {find !== null ? <div style={wide(0, 24, 56)}><Search value={find} set={setFind} close={() => setFind(null)} /></div> : <T x={52} y={40} h={24} s={18}>Beats</T>}
    {find === null && <button style={right(350, 28, 48, 48)} aria-label="Search" onClick={() => { setOnly({ only: '', from: '' }); setFind('') }}><I n="search" /></button>}
    <Tabs y={85} h={41} names={['Browse', 'Packs', 'All Beats', 'My Beats']} tab={tab} go={t => { setOnly({ only: '', from: '' }); setFind(null); bx.set({ tab: t }) }} />
    <div key={tab + only} ref={list0} className="bx-scroll" style={{ ...wide(0, 126), bottom: 0 }}>
      {tab === 'Browse' && <div style={{ position: 'relative', height: 1280 }}>
        <div style={{ ...wide(0, 0, 402), background: art(5) }}><T x={0} y={180} h={50} s={40} style={{ right: 0, width: 'auto', textAlign: 'center', letterSpacing: 6, opacity: .5 }}>LABBAND</T>
          <div className="bx-now" style={wide(16, 282, 80)}><Play id="hero" size={48} style={at(16, 16)} /><T x={76} y={21} h={20}>Rooftops</T><button className="bx-pill" style={{ position: 'absolute', right: 16, top: 24, width: 64, height: 32 }} aria-label="Use Rooftops" onClick={() => use('Rooftops')}><I n="plus" s={18} /></button><T x={76} y={41} h={19} s={13} style={{ right: 84, width: 'auto', overflow: 'hidden', textOverflow: 'ellipsis' }}>LabBand • R&B & Soul</T></div></div>
        <div className="bx-hscroll" style={wide(0, 426, 31)}><div style={{ display: 'flex', gap: 8, padding: '0 16px', width: 'max-content' }}>{([['≡', () => open('')], [LATEST, () => go(473)], [TOP, () => open(TOP)], ['Genres', () => go(743)], ['Packs', () => bx.set({ tab: 'Packs' })]] as const).map(([l, run]) => <button key={l} className={`bx-fchip ${chip === l ? 'on' : ''}`} style={{ height: 31, padding: l === '≡' ? '0 10px' : '0 14px' }} aria-label={l === '≡' ? 'All Beats' : l} onClick={() => { setChip(l); run() }}>{l}</button>)}</div></div>
        <div className="bx-block" style={wide(0, 481, 262)}><T x={16} y={20} h={22} s={18}>{LATEST}</T><button style={right(350, 6, 48, 48)} aria-label="View All" onClick={() => open(LATEST)}><I n="right" s={20} /></button>
          <div className="bx-hscroll" style={wide(0, 59, 176)}><div style={{ position: 'relative', width: 420, height: 176 }}>{NEWEST.slice(0, 3).map(([n], i) => <button key={n} style={at(16 + i * 132, 0, 124, 176)} aria-label={n} onClick={() => use(n)}><span style={{ ...at(0, 0, 124, 124), background: art(i + 5), borderRadius: 8 }} /><T x={0} y={135} h={20}>{n}</T><T x={0} y={155} h={19} c="var(--muted)">LabBand</T></button>)}</div></div></div>
        <div className="bx-block" style={wide(0, 751, 235)}><T x={16} y={20} h={22} s={18}>Genres</T><div className="bx-hscroll" style={wide(0, 51, 168)}><div style={{ position: 'relative', width: 492, height: 168 }}>{TILES.map((g, i) => <button key={g} className="bx-genre" style={at(16 + (i % 3) * 156, Math.floor(i / 3) * 88, 148, 80)} onClick={() => open(g)}><T x={12} y={10} h={20}>{g}</T><i style={{ background: `var(--track-${[4, 1, 3, 2, 5, 6][i]})` }} /></button>)}</div></div></div>
      </div>}
      {tab === 'Packs' && <div className="bx-block" style={wide(0, 8, 36 + Math.ceil(BEAT_PACKS.length / 2) * 250)}>{BEAT_PACKS.map((p, i) => <button key={p.name} style={{ position: 'absolute', left: i % 2 ? 'min(205px, 50% + 4px)' : 16, width: 'min(181px, 50% - 20px)', top: 16 + Math.floor(i / 2) * 250, height: 250 }} aria-label={p.name} onClick={() => open(p.name)}><span style={{ ...at(0, 0), right: 0, height: 181, background: art(i + 1), borderRadius: 8 }} /><T x={0} y={193} h={20}>{p.name}</T><T x={0} y={213} h={19} c="var(--muted)">{`${p.list.length} beats`}</T></button>)}</div>}
      {tab === 'All Beats' && <div className="bx-block" style={{ position: 'relative', minHeight: '100%', height: list.length * 64 + (only ? 54 : 30) }}>{only && <><T x={16} y={15} h={19} style={{ fontWeight: 700 }}>{only}</T><button className="bx-viewall" style={{ position: 'absolute', right: 8, top: 7 }} onClick={() => setOnly({ only: '', from: '' })}>View All</button></>}{!list.length && <Nothing text={only === TOP ? 'Beats that you use show here.' : 'No beats found'} />}{list.map(Beat)}</div>}
      {tab === 'My Beats' && !!mine.length && <div className="bx-block" style={{ position: 'relative', minHeight: '100%', height: mine.length * 64 + 30 }}>{mine.map(Beat)}</div>}
      {tab === 'My Beats' && !mine.length && <div style={{ position: 'relative', height: 600 }}><span className="bx-empty" style={at(153, 164, 96, 80)}><I n="play" s={32} /></span><T x={0} y={393 - 126} h={24} s={16} style={{ right: 0, width: 'auto', textAlign: 'center' }}>No favorites yet</T><T x={0} y={426 - 126} h={19} style={{ right: 0, width: 'auto', textAlign: 'center' }}>Beats you have favorited will show up here</T><button className="bx-white-pill" style={at(130, 334, 143, 39)} onClick={() => bx.set({ tab: 'Browse' })}>Browse Beats</button></div>}
    </div>
  </Page>
}

const GENRES = ['Pop', 'Hip Hop', 'R&B', 'Reggae', 'Lofi', 'House', 'Trap', 'Electronic', 'Rock', 'World']

export function Palette({ close }: { close: () => void }) {
  const s = bx.use()
  const all = [...new Set([...s.pins, ...paletteLoops(s.genre, s.bpm, s.pkey)])], [off, setOff] = useState<string[]>([]), [more, setMore] = useState(Math.max(2, s.pins.length + 1))
  const loops = all.filter(n => !off.includes(n)).slice(0, more), bpmNow = parseInt(s.bpm)
  const send = () => {
    if (ui.get().screen === 'create') newProject()
    const p = project.get(), fresh = !p.tracks.length, tempo = fresh ? bpmNow : p.tempo, len = libSeconds(4, tempo), dur = Math.min(len, 4 * barSeconds({ ...p, tempo }))
    place([...p.tracks, ...loops.map(n => track(freshId(), n, nextColor(), [{ id: freshId(), start: clock.get(), dur, len, offset: 0, clip: libClip(n, 4, { tempo, key: s.pkey, genre: s.genre }), wave: 'silent' as const }]))], fresh ? { tempo, key: s.pkey } : undefined)
    project.set({ selectedTrack: project.get().tracks.at(-1)!.id }); bx.set({ pins: [] }); ui.set({ screen: 'studio', slot: null, trackView: null, mixer: false, toast: 'Added to Studio' })
  }
  const drop = (k: 'genre' | 'bpm' | 'pkey', x: number, w: number, list: string[]) => <label className="bx-drop" style={{ ...at(0, 96, undefined, 36), left: `${x / 4.02}%`, width: `${w / 4.02}%` }}><select aria-label={k} value={s[k]} onChange={e => bx.set({ [k]: e.target.value })}>{list.map(o => <option key={o}>{o}</option>)}</select><I n="down" s={20} /></label>
  return <Page bar light back={() => s.chosen ? bx.set({ chosen: false }) : close()}>
    <button style={at(4, 28, 48, 48)} aria-label="Close" onClick={close}><I n="close" /></button>
    <T x={52} y={40} h={24} s={18}>Palette</T>
    {!s.chosen ? <>
      {/* One block, so with large text of the phone the second text goes down. */}
      <div style={wide(16, 212)}><p className="bx-lead">Find matching loops on Studio<br />Sounds for inspiration</p><p className="bx-sub" style={{ marginTop: 10 }}>Pick a genre to discover sounds:</p></div>
      {GENRES.map((g, i) => <button key={g} className="bx-gtile" style={{ position: 'absolute', left: i % 2 ? 'calc(50% + 4px)' : 16, width: 'calc(50% - 20px)', top: 374 + Math.floor(i / 2) * 72, height: 64, background: art(i) }} onClick={() => bx.set({ genre: g, chosen: true })}><I n="note" s={20} />{g}</button>)}
    </> : <>
      {drop('genre', 16, 118, GENRES)}{drop('bpm', 142, 118, ['70 BPM', '84 BPM', '120 BPM', '140 BPM'])}{drop('pkey', 268, 118, ['C Major', 'G♯ Minor', 'A Minor', 'F Major'])}
      {loops.map((n, i) => <div key={n} className="bx-loopcard" style={wide(16, 148 + i * 88, 80)}><span style={{ ...at(16, 16, 48, 48), background: art(i + 2), borderRadius: 6 }} /><T x={80} y={17} h={19} s={15}>{n}</T><div style={at(80, 43, 218, 23)}><Wave seed={i + 4} n={48} w={218} h={22} c="var(--light-text)" /></div><button style={right(328, 24, 32, 32)} aria-label={`Remove ${n}`} onClick={() => { setOff([...off, n]); setMore(more - 1) }}><I n="close" s={20} /></button></div>)}
      <button className="bx-loopcard" style={{ ...wide(16, 148 + loops.length * 88, 80), gap: 8, fontWeight: 620 }} onClick={() => { if (off.length && loops.length + off.length >= all.length) setOff(off.slice(1)); setMore(Math.min(all.length, loops.length + 1)) }}><I n="plus" />Add Instrument</button>
      <Play id="all" size={48} style={{ position: 'absolute', left: 16, bottom: 8, width: 48, height: 48, background: 'var(--light-fill)', color: 'var(--light-text)', border: 0 }} />
      <button className="bx-round light" style={{ position: 'absolute', left: 80, bottom: 8, width: 48, height: 48 }} aria-label="Sliders" onClick={() => bx.set({ chosen: false })}><I n="sliders" /></button>
      <button className="bx-dark-pill" style={{ position: 'absolute', right: 16, bottom: 8, width: 192, height: 48 }} disabled={!loops.length} onClick={send}>Add to Studio</button>
    </>}
  </Page>
}

