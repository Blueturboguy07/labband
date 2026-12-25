import { arr, three, type State } from '../../refs'
import { track, type Note, type Region, type Track } from '../../store'
import { LETTERS, drumView, kitPads, newPad } from './song'
import { bx, type S } from './state'

const basic = ['0000000000000000', '0q00000000000000', 'q0q0q0q0q0q0q0q0', '0000000000000000', '0000000000000000', '0000q0000000q000', '0000000000000000', 'q000000qq0q000q0'], none = Array(8).fill('0000000000000000') as string[]
const r = (slot: string, kind: string, name: string, color: number, data: Record<string, unknown>, view: Partial<S> = {}, undo = false, regions: Region[] = []) => (): State => {
  bx.reset(view)
  drumView.set({ letter: { t: view.page === -1 ? 1 : 0 }, copied: null, loop: null })
  if (view.page === -1) bx.set({ page: 0 })
  const own: Track = track('t', name, color, regions, { kind, data })
  return arr([...three(), own], { selectedTrack: 't', ...(undo ? {} : { past: [] }) }, { slot })
}
const drum = (view: Partial<S> = {}, undo = true, swing = 8) => r('drumMachine', 'drums', 'Drum Machine', 2, { kit: '808', swing, patterns: LETTERS.map((_, i) => ({ bars: 1, rows: i ? none : basic })) }, view, undo)
const ins = (view: Partial<S> = {}, undo = false, data = {}, notes: Note[] = []) => r('virtualInstruments', 'instrument', 'Instrument', 3, { scale: 'Major', ...data }, view, undo, notes.length ? [{ id: 'n', start: 0, dur: 2, wave: 'silent', notes }] : [])
const smp = (view: Partial<S> = {}, undo = false, pads: 'kit' | 'one' | 'none' = 'none') => r('sampler', 'sampler', 'Sampler', 4, { kit: pads === 'kit' ? 'Gumdrop Trap' : null, pads: pads === 'kit' ? kitPads() : Array.from({ length: 16 }, (_, i) => pads === 'one' && !i ? newPad('beat120', { clip: 'beat', trig: 'Gate' }) : null) }, view, undo)
const lpr = (view: Partial<S> = {}) => r('looper', 'looper', 'Looper', 5, { pack: 'Afrostep Pocket' }, view)
const page = (slot: string, view: Partial<S> = {}) => (): State => { bx.reset(view); return arr(three(), { past: [] }, { slot }) }
const live = (kind: string, name: string, color: number) => (): State => arr([...three(), track('t', name, color, [], { kind })], { past: [], selectedTrack: 't' }, { trackView: 't' })
const note = (m: number, t: number): Note => ({ m, t: t / 4, d: .25, v: .78 }), two = [note(55, 6), note(57, 9)]

export const refs: Record<string, () => State> = {
  'drm-basic': drum({ tip: true }, true, 0), 'drm-kits': drum({ view: 'kits' }), 'drm-starters': drum({ pop: 'starters' }, false, 0),
  'drm-menu': drum({ pop: 'menu' }), 'drm-swing': drum({ pop: 'swing' }, false, 0), 'drm-swing-max': drum({ pop: 'swing' }, true, 50),
  'drm-bars': drum({ pop: 'bars' }), 'drm-row-icon': drum({ pop: 'row' }), 'drm-pattern-b': drum({ page: -1 }), 'drm-playing': drum(),
  'ins-top': page('newInstrument'), 'ins-kb': ins({}, false, { scale: 'Chromatic' }), 'ins-kb-major': ins(), 'ins-kb-mode': ins({ pop: 'layout' }),
  'ins-key-menu': ins({ pop: 'key' }, true, { scale: 'Chromatic' }), 'ins-smart-keys': ins({}, false, { mode: 'smart' }), 'ins-smart-grid': ins({}, false, { mode: 'grid' }),
  'mid-editor-empty': ins({ mode: 'midi' }), 'mid-notes': ins({ mode: 'midi' }, true, {}, two), 'mid-velocity': ins({ mode: 'midi' }, false, {}, [two[1]]),
  'smp-empty': smp({ pop: 'starter' }), 'smp-kits': smp({ view: 'kits' }), 'smp-kit-loaded': smp({}, false, 'kit'),
  'smp-kit-dialog': smp({ pop: 'dialog' }, true, 'kit'), 'smp-menu': smp({ pop: 'menu' }, false, 'one'), 'smp-pad-tap': smp({ pop: 'add' }),
  'smp-edit': smp({ editing: true }, false, 'one'), 'smp-edit-knobs': smp({ editing: true, edit: 'knobs' }, true, 'one'), 'smp-edit-color': smp({ editing: true, edit: 'color' }, false, 'one'),
  'lpr-top': page('newLooper'), 'lpr-loaded': lpr(), 'lpr-dialog': lpr({ pop: 'dialog' }), 'lpr-fx-grid': lpr({ fx: 'fx' }),
  'gtr-top': live('guitar', 'Guitar', 6), 'bas-top': live('bass', 'Bass', 7),
  'snd-top': page('sounds'), 'snd-samples': page('sounds', { tab: 'Samples' }), 'snd-packs': page('sounds', { tab: 'Packs' }), 'snd-sort-menu': page('sounds', { tab: 'Samples', pop: 'sort' }), 'snd-filters': page('sounds', { pop: 'filters' }),
  'bts-top': page('beats'), 'bts-all': page('beats', { tab: 'All Beats' }), 'bts-packs': page('beats', { tab: 'Packs' }), 'bts-mybeats': page('beats', { tab: 'My Beats' }),
  'pal-top': page('palette'), 'pal-pop': page('palette', { chosen: true }),
}
