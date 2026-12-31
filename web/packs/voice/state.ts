// The vocal and effects screens. AutoPitch and the effect chain belong to a track, so undo and save include them. The rest is view state.
import { editTrack, gesture, makeStore, project, shelf, ui, type Link, type OwnPreset, type Pitch, type Track } from '../../store'
import { art as drawn } from '../../ui/art'
import { freeName } from '../../rules'
import { FX, standard } from './data'
import { PRESETS, SHARED, WAS, type Preset } from './presets'
export type { Link } from '../../store'

type Screen = {
  keyMenu: boolean; detect: boolean; adv: boolean; info: boolean
  page: 'browser' | 'editor' | 'picker' | 'save' | 'search' | 'gen' | 'shots'; from: 'browser' | 'editor'
  presetTab: string; presetMenu: boolean; tooltip: boolean
  sel: number; fxInfo: boolean; menu: boolean; drop: string | null; number: string | null
  group: string; searching: boolean; query: string; refine: boolean; presetInfo: string | null
  /** The page "Preset Details" changes the loaded own preset and makes no new one. */
  edit: boolean
  /** Own presets that are chosen to delete them together. */
  several: string[] | null
}
type Sound = Pitch & { preset: string | null; chain: Link[]; blend: number; aside?: Track['aside'] }
export type View = Screen & Sound & { dirty: boolean }

let uid = Date.now() % 1e9
export const link = (name: string, on = true, vals: Link['vals'] = {}, old?: true): Link => ({ uid: ++uid, name: FX[name] ? name : 'Gain', on, vals, ...old && { old } })
const screen0: Screen = {
  keyMenu: false, detect: false, adv: false, info: false,
  page: 'browser', from: 'browser', presetTab: 'New', presetMenu: false, tooltip: false,
  sel: 0, fxInfo: false, menu: false, drop: null, number: null,
  group: '', searching: false, query: '', refine: false, presetInfo: null, edit: false, several: null,
}
/** Every note of the custom scale is free. */
export const ALL = '111111111111'
export const pitch0: Pitch = { tab: 0, effect: 'Classic', on: false, knob: 1, keyRoot: 'C', scale: 'Chromatic', harmony: 1, algo: 'Original', notes: ALL }
const sound0: Sound = { ...pitch0, preset: null, chain: [], blend: 1 }
const PITCH = Object.keys(pitch0) as (keyof Pitch)[]
const store = makeStore<Screen>(screen0)

/** Own presets have the id "my/NAME", so they can have the name of a preset of ours. */
export const idOf = (p: Preset) => p.mine ? `my/${p.name}` : p.name
export const presetOf = (id: string | null) => id?.startsWith('my/') ? shelf.get().presets.find(p => p.name === id.slice(3)) : PRESETS.find(p => p.name === id)
export const titleOf = (id: string) => id.replace(/^my\//, '')
export const chainFor = (name: string) => presetOf(name)?.chain.map(([n, vals, on, old]) => link(n, on !== false, vals, old)) ?? []
/** A chain as a preset keeps it. An effect that is off has the third value, one with the sound of an older version the fourth. */
export const kept = (chain: Link[]): OwnPreset['chain'] => chain.map(l => l.old ? [l.name, l.vals, l.on ? null : false, true] : l.on ? [l.name, l.vals] : [l.name, l.vals, false])
export const cover = (name: string) => { const p = presetOf(name); return p?.photo ? `center / cover url(${p.photo})` : drawn(p?.tile ? 'tile' + p.tile : p?.from ?? titleOf(name)) }
/** The chain without the ids of its parts: two chains with the same text have the same settings. Old effects count only in own presets, so an old song keeps the name of a preset of ours. */
const text = (c: Link[], own: boolean) => JSON.stringify(c.map(l => [l.name, l.on, Object.entries(l.vals).filter(([k, v]) => v !== standard(l.name, k)).sort(), own && !!l.old]))
const isPreset = (chain: Link[], name: string | null | undefined, own = !!name?.startsWith('my/')) => !!name && (text(chain, own) === text(chainFor(name), own) || !own && !!WAS[name]?.some(old => text(chain, own) === text(old.map(([n, vals]) => link(n, true, vals)), own)))

export const current = (): Track | undefined => { const p = project.get(), id = ui.get().trackView ?? p.selectedTrack; return p.tracks.find(t => t.id === id) ?? p.tracks[0] }
const view = (s: Screen, t?: Track): View => { const chain = t?.chain ?? [], preset = t?.preset && presetOf(t.preset) ? t.preset : null; return { ...s, ...pitch0, ...t?.pitch, preset, chain, blend: t?.blend ?? 1, aside: chain.length ? undefined : t?.aside, dirty: !!preset && !isPreset(chain, preset) } }

export const vx = {
  get: () => view(store.get(), current()),
  set: (p: Partial<View>) => {
    const rest: Record<string, unknown> = {}, pitch: Record<string, unknown> = {}, t = current(), patch: Partial<Track> = {}
    for (const [k, v] of Object.entries(p)) {
      if ((PITCH as string[]).includes(k)) pitch[k] = v
      else if (k === 'preset' || k === 'chain' || k === 'blend' || k === 'aside') (patch as Record<string, unknown>)[k] = v
      else if (k !== 'dirty') rest[k] = v
    }
    if (patch.chain && t?.aside && !p.aside) patch.aside = undefined
    if (Object.keys(pitch).length) {
      const was = t?.pitch, next: Pitch = { ...pitch0, ...was, ...pitch }
      if (next.old && (next.knob !== was!.knob || next.effect !== was!.effect)) delete next.old
      patch.pitch = next
    }
    if (t && (patch.chain || 'preset' in patch)) {
      const chain = patch.chain ?? t.chain ?? [], preset = 'preset' in patch ? patch.preset : t.preset
      patch.fx = !chain.length ? null : isPreset(chain, preset) ? titleOf(preset!) : 'Custom'
    }
    if (Object.keys(rest).length) store.set(rest)
    if (t && Object.entries(patch).some(([k, v]) => JSON.stringify((t as never)[k] ?? null) !== JSON.stringify(v ?? null))) editTrack(t.id, patch)
  },
  use: (): View => { store.use(); shelf.use(); project.use(p => p.tracks); ui.use(u => u.trackView); project.use(p => p.selectedTrack); return vx.get() },
  /** Only the view part. It draws again only when the picked values change. */
  view: store.use,
  /** Is this effect the open one? */
  isOpen: (uid: number) => { const c = current()?.chain ?? []; return c[Math.min(store.get().sel, c.length - 1)]?.uid === uid },
  /** For the reference pictures: the view part here, the sound part into the track. */
  reset: (p: Partial<View> = {}) => { const s = { ...screen0 } as Record<string, unknown>; for (const k in screen0) if (k in p) s[k] = p[k as keyof View]; store.set(s) },
}
/** AutoDetect Key found a key. The voice follows it at once: AutoPitch goes on. */
export const tuneTo = (keyRoot: string, minor: boolean) => vx.set({ detect: false, keyRoot, scale: minor ? 'Minor' : 'Major', on: true, knob: vx.get().knob || 1 })
/** A tap on a key. In Chromatic no key counts, so the scale becomes Major. BandLab has dim keys there: a planned difference. */
export const pickKey = (keyRoot: string) => vx.set({ keyRoot, ...vx.get().scale === 'Chromatic' && { scale: 'Major' } })
/** The tile "Custom" is a switch: a tap takes the own effects off, the next one brings the same ones back. */
export const switchCustom = () => { const { aside, preset, chain } = vx.get(); vx.set(aside ?? { preset: null, chain: [], aside: { preset, chain } }) }
export const soundPart = (p: Partial<View>): Partial<Track> => {
  const s = { ...sound0, ...p }
  return { pitch: Object.fromEntries(PITCH.map(k => [k, s[k]])) as unknown as Pitch, preset: s.preset, fx: !s.chain.length ? null : s.preset && isPreset(s.chain, s.preset) ? titleOf(s.preset) : 'Custom', chain: s.chain, blend: s.blend }
}
export const toggleFav = (name: string) => { const { favs } = shelf.get(); shelf.set({ favs: favs.includes(name) ? favs.filter(x => x !== name) : [name, ...favs] }) }
/** Generated presets that are not saved yet, with the number of the version. They live until another preset comes. */
export const drafts = makeStore<Record<string, number>>({})
/** A changed preset that nobody saved is only "Custom" when its page closes. This is no step for Undo. */
export function letGo() {
  const v = vx.get(), t = current()
  if (t && v.dirty && !drafts.get()[v.preset!]) project.set({ tracks: project.get().tracks.map(x => x.id === t.id ? { ...x, preset: null } : x) })
}
/** Puts an own preset in the place of `id`. Its name can be another one, but not the name of another own preset. */
export function renamePreset(id: string, own: OwnPreset) {
  const to = idOf(own), { presets, favs } = shelf.get()
  shelf.set({ presets: presets.map(p => idOf(p) === id ? own : p), favs: [...new Set(favs.map(x => x === id ? to : x))] })
  if (to !== id) for (const t of project.get().tracks) if (t.preset === id) editTrack(t.id, { preset: to, fx: t.fx === titleOf(id) ? own.name : t.fx })
}
/** The own copy of a preset of another person. */
export const savedOf = (id: string) => shelf.get().presets.find(p => p.from === id)
/** "Save" on a preset of another person: a copy comes into My Presets. Only there its effects can be edited. */
export function savePreset(id: string) {
  const { presets, favs } = shelf.get(), own: OwnPreset = { ...presetOf(id)!, name: freeName(titleOf(id), presets.map(p => p.name)), tab: 'My Presets', mine: true, from: id }
  shelf.set({ presets: [own, ...presets], favs: favs.map(x => x === id ? idOf(own) : x) })
  return idOf(own)
}
/** Until version 0.1.12, "Save" made such a preset a favorite, and nobody could edit it. */
export const bringSaved = () => shelf.get().favs.filter(id => SHARED.has(presetOf(id)?.tab ?? '')).reverse().forEach(savePreset)
/** The tracks keep its effects as their own chain. */
export function dropPreset(id: string) {
  const { presets, favs } = shelf.get()
  shelf.set({ presets: presets.filter(p => idOf(p) !== id), favs: favs.filter(x => x !== id) })
  for (const t of project.get().tracks) if (t.preset === id) editTrack(t.id, { preset: null, fx: t.fx && 'Custom' })
}
export { gesture, type Preset }
