// #/ref/NAME puts the app in the state of the reference capture NAME. Add new states here.
import { clock, emptyProject, emptyUI, project, track, ui, type Project, type Track, type UI } from './store'

const voice = () => track('v', 'Voice/Audio', 1, [{ id: 'rv', start: 0, dur: 23.5, wave: 'silent' }])
const beat = () => track('b', 'beat120', 1, [{ id: 'rb', start: 0, dur: 20, wave: 'beat' }])
const melody = () => track('m', 'melody120', 2, [{ id: 'rm', start: 0, dur: 12, wave: 'melody' }], { fx: 'Custom' })
export const three = () => [voice(), beat(), melody()]
const emptyVoice = () => [track('v', 'Voice/Audio', 1)]
/** Undo is active in this state. */
const edited = (): Project['past'] => [{ tracks: [], tempo: 120, beats: 4, note: 4, key: '-' }]

export type Shown = Partial<Project> & { position?: number }
export type State = [Shown, Partial<UI>?]
export const arr = (tracks: Track[], more: Shown = {}, view: Partial<UI> = {}): State => [{ tracks, past: edited(), selectedTrack: tracks[0]?.id ?? null, ...more }, view]
const mixer = (tracks: Track[], view: Partial<UI> = {}) => arr(tracks, {}, { mixer: true, ...view })
const settings = (view: Partial<UI> = {}, more: Shown = {}) => arr(emptyVoice(), { past: [], ...more }, { screen: 'settings', ...view })
const trv = (more: Shown = {}, view: Partial<UI> = {}, tracks = [track('v', 'Voice/Audio', 1), beat()]) => arr(tracks, { past: [], ...more }, { trackView: 'v', ...view })
export const demo = () => arr(three(), { position: 2.499, selectedTrack: 'm', selectedRegion: 'rm' })
const take = () => [track('v', 'Voice/Audio', 1, [{ id: 'take', start: 0, dur: 23.97, wave: 'silent' }]), beat()]
const frozen = () => three().map((t, i) => i ? t : { ...t, frozen: true, collapsed: true })
const collapsed = () => three().map((t, i) => i ? t : { ...t, collapsed: true })

const REFS: Record<string, () => State> = {
  'arr-empty': () => arr([], { past: [] }),
  'arr-three-tracks': () => arr(three().map(t => ({ ...t, fx: null })), { position: 2.499, selectedTrack: 'm', selectedRegion: 'rm' }),
  'arr-recorded': () => arr([voice(), beat()], { position: 2.499, selectedRegion: 'rv' }),
  'arr-voice-empty': () => arr(emptyVoice()),
  'arr-cycle-on': () => arr(three(), { cycle: true, selectedTrack: 'm', selectedRegion: 'rm' }),
  'new-sheet': () => arr([], { past: [] }, { sheet: 'new' }),
  'trm-menu': () => mixer(three(), { menu: 'v' }),
  'trm-color': () => mixer(three(), { sheet: 'color', target: 'v' }),
  'trm-rename': () => mixer(three(), { rename: 'v' }),
  'trm-collapsed': () => mixer(collapsed()),
  'trm-menu-collapsed': () => mixer(collapsed(), { menu: 'v' }),
  'trm-frozen': () => mixer(frozen()),
  'trm-menu-frozen': () => mixer(frozen(), { menu: 'v' }),
  'trv-open': () => trv(),
  'trv-empty': () => trv({}, {}, emptyVoice()),
  'rec-countin1': () => trv({ transport: 'countin', position: -1.7, countInBars: 1 }, { warning: true, toast: 'Metronome enabled' }),
  'rec-countin2': () => trv({ transport: 'countin', position: -.8, countInBars: 1 }, { warning: true, toast: 'Metronome enabled' }),
  'rec-recording1': () => trv({ transport: 'recording', position: 3.3, metronome: true }, { warning: true }),
  'rec-stopped': () => trv({ position: 24.3, metronome: true, selectedRegion: 'take' }, {}, take()),
  'set-top': () => settings(),
  'set-scroll1': () => settings({ settingsScroll: 371 }),
  'set-scroll2': () => settings({ settingsScroll: 882 }),
  'set-timesig': () => settings({ sheet: 'timesig' }),
  'set-key': () => settings({ sheet: 'key' }),
  'set-countin': () => settings({ sheet: 'countin' }),
  'create-01': () => arr([], {}, { screen: 'create' }),
}

// Each web/packs/NAME/refs.ts exports `refs` with the same shape as REFS.
const packs = import.meta.glob<{ refs?: Record<string, () => State> }>('./packs/*/refs.ts', { eager: true })
const ALL: Record<string, () => State> = Object.assign({}, REFS, ...Object.values(packs).map(p => p.refs ?? {}))

export function applyRef(name?: string) {
  const [{ position = 0, ...p }, u] = ((name && ALL[name]) || demo)()
  project.set({ ...emptyProject, ...p })
  clock.set(position)
  ui.set({ ...emptyUI, ...u })
}
