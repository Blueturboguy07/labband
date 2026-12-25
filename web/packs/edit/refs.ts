import { arr, three, type Shown, type State } from '../../refs'
import type { Region, UI } from '../../store'

/** Three tracks, melody region selected; `r` changes that region. */
const reg = (view: Partial<UI> = {}, more: Shown = {}, r: Partial<Region> = {}) => () =>
  arr(three().map((t, i) => i === 2 ? { ...t, regions: [{ ...t.regions[0], ...r }] } : t), { position: 0, selectedTrack: 'm', selectedRegion: 'rm', ...more }, view)
const tool = (panel: string | null, more: Shown = {}, r: Partial<Region> = {}, view: Partial<UI> = {}) => reg({ slot: 'regionToolbar', panel, ...view }, more, r)
const clip: Region = { id: 'c', start: 0, dur: 12, wave: 'melody' }

const flat = (slot: string, panel: string | null = null, view: Partial<UI> = {}, more: Shown = {}) => () =>
  arr(three(), { position: 0, selectedTrack: 'v', ...more }, { slot, panel, ...view })
const mix = (view: Partial<UI> = {}, patch: (i: number) => object = () => ({})) => () =>
  arr(three().map((t, i) => ({ ...t, ...patch(i) })), { position: 0, selectedTrack: 'm' }, { mixer: true, ...view })
const points = () => three().map((t, i) => i ? t : { ...t, auto: { volume: [[1.65, .74], [3.72, 0]] as [number, number][] } })

export const refs: Record<string, () => State> = {
  'reg-selected': reg(), 'reg-toolbar': tool(null),
  'reg-toolbar-full': tool(null, { position: 13.5 }, { start: 10 }, { clip }), 'reg-toolbar-split': tool(null, { position: 11 }, { start: 7.4, dur: 4.6 }),
  'reg-toolbar-paste': tool(null, { position: 10 }, { start: 6, dur: 4 }, { clip }), 'reg-menu': tool('menu'), 'reg-ai-menu': tool('ai', { position: 11 }, { start: 7.4, dur: 4.6 }),
  'reg-gain': tool('gain'), 'reg-fade': tool('fade'), 'reg-fade-set': tool('fade', {}, { fadeIn: 3, fadeOut: 3 }),
  'reg-transpose': tool('transpose'), 'reg-shift': tool('shift'), 'reg-timestretch': tool('timestretch'),
  'reg-loop': tool('loop'), 'reg-loop-repeats': tool('loop', { position: 10 }, { loop: 8 }), 'reg-denoise-progress': tool('denoise'),
  'reg-paste': tool('paste', { position: 10, selectedRegion: null }, {}, { clip, pasteAt: { track: 'm', x: 321, y: 262 } }),

  'aut-on': flat('automation'), 'aut-param-menu': flat('automation', 'param'), 'aut-pan': flat('automation', 'pan'),
  'aut-points': () => arr(points(), { position: 0, selectedTrack: 'v' }, { slot: 'automation' }),
  'lyr-empty': flat('lyrics'), 'lyr-filled': flat('lyrics', null, {}, { lyrics: 'test lyrics' }),

  'mix-open': mix(), 'mix-mute': mix({}, i => ({ muted: i === 0 })), 'mix-solo': mix({}, i => ({ solo: i === 0 })),
  'mix-vol-tip-max': mix({ tip: 'vol' }, i => i ? {} : { vol: 1 }), 'mix-pan-tip-left': mix({ tip: 'pan' }, i => i ? {} : { vol: 0, pan: 0 }),
  'mix-mastering': flat('studioMastering'), 'mix-mastering-eq': flat('studioMastering', 'eq'), 'mix-mastering-intensity-light': flat('studioMastering', 'light'),
  'mix-mastering-menu': flat('studioMastering', 'menu'), 'mix-mastering-discard': flat('studioMastering', 'discard'),

  'sav-sheet': flat('save'), 'pab-actions': flat('save'), 'sav-form': flat('save', 'form'), 'sav-form-scroll1': flat('save', 'form:173'),
  'sav-form-additional': flat('save', 'form:383'), 'pub-form': flat('save', 'publish'), 'pub-form-scroll1': flat('save', 'publish:435'), 'pub-additional': flat('save', 'publish:478'),
  'ext-save-dialog': flat('exit'), 'exp-track-m4a-progress': flat('exportAudio', null, { mixer: true }),
  'imp-progress': flat('import'),
  'imp-done': () => arr(three().slice(0, 2), { position: 0, selectedTrack: 'b', selectedRegion: 'rb' }),
  'set-input': flat('inputDevice', null, { screen: 'settings', settingsScroll: 560 }), 'set-latency': flat('latency'), 'set-latency-step2': flat('latency', 'step2'),

  'arr-narrow-headers': () => arr(three().slice(0, 2), { position: 2.499, selectedTrack: 'b' }),
  'arr-imported': () => arr(three().slice(0, 2).map((t, i) => i ? t : { ...t, regions: [] }), { position: 3, selectedTrack: 'v' }),
  'arr-snap-off': () => arr(three(), { position: 0, snap: false, selectedTrack: 'm' }),
}
