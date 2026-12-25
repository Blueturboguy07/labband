import { arr, type State } from '../../refs'
import { tx, type Tx } from './parts'

const on = (slot: string, view: Partial<Tx> = {}) => (): State => { tx.reset({ live: false, ...view }); return [{}, { screen: 'create', slot }] }
const tun = (view: Partial<Tx> = {}) => on('tuner', view)
const met = (view: Partial<Tx> = {}) => on('metronomeTool', view)
const mas = (view: Partial<Tx> = {}) => on('mastering', { page: 'loaded', ...view })
const spl = (view: Partial<Tx> = {}) => on('splitter', { page: 'result', ...view })
const lib = (view: Partial<Tx> = {}) => on('library', view)
const prj = (view: Partial<Tx> = {}) => lib({ page: 'project', ...view })
const profiles = Object.fromEntries(['Guitar', 'Bass', 'Ukulele', 'Violin', 'Viola', 'Cello', 'Mandolin', 'Banjo'].map(n => [`tun-profiles-${n.toLowerCase()}`, tun({ page: 'modes', open: n })]))

export const refs: Record<string, () => State> = {
  'tun-guitar': tun(),
  'tun-guitar-string': tun({ string: 0, auto: false, tip: 'Switch back to Auto mode here' }),
  'tun-profiles': tun({ page: 'modes' }), ...profiles,
  'tun-settings': tun({ page: 'settings' }),
  'met-top': met({ tip: 'Change the number of beats\nhere' }),
  'met-sounds': met({ menu: 'sounds' }),
  'met-subdivisions': met({ sheet: 'sub' }),
  'met-timesig': met({ sheet: 'timesig' }),
  'met-beat-tap': met({ playing: false, beat: -1 }),
  'met-playing': met({ playing: true }),
  'mas-import': on('mastering'),
  'mas-menu': on('mastering', { menu: 'more' }),
  'mas-loaded': mas({ playing: true, tip: 'Scroll to access more presets' }),
  'mas-eq': mas({ eq: true }),
  'mas-export': mas({ scroll: 94, toast: 'File saved to Downloads' }),
  'mas-presets-scroll1': mas({ scroll: 94, playing: true, tip: 'Drag the handles to adjust the\nloop region' }),
  'spl-top': on('splitter'),
  'spl-menu': on('splitter', { menu: 'more' }),
  'spl-processing': spl({ page: 'processing', tip: 'Feel free to minimize the app and\nwe‘ll let you know once your tracks\nare ready' }),
  'spl-options': spl({ page: 'options' }),
  'spl-options-scroll1': spl({ page: 'options', scroll: 999 }),
  'spl-result': spl(),
  'spl-result-menu': spl({ menu: 'more' }),
  'spl-speed': spl({ sheet: 'speed' }),
  'spl-pitch': spl({ sheet: 'pitch', loop: true }),
  'spl-loop': spl({ loop: true }),
  'spl-download': spl({ toast: 'File saved to Downloads' }),
  'ast-intro': on('audioStretch', { sheet: 'intro' }),
  'ast-loaded': on('audioStretch'),
  'ast-menu': on('audioStretch', { menu: 'more' }),
  'sst-top': on('songStarter'),
  'sst-generating': on('songStarter', { page: 'generating' }),
  'sst-result': on('songStarter', { page: 'result', playing: true }),
  'sst-mixer': on('songStarter', { page: 'result', playing: true, sheet: 'mixer' }),
  'vtr-top': on('voiceTrainer'),
  'vtr-main': on('voiceTrainer', { page: 'survey' }),
  'vmx-permission': on('videoMix'),
  'vmx-denied': on('videoMix', { page: 'denied' }),
  'lib-top': lib(),
  'lib-filter-menu': lib({ menu: 'filter' }),
  'lib-sort-menu': lib({ menu: 'sort' }),
  'lib-project-menu': lib({ menu: 'project' }),
  'lib-project-settings': lib({ page: 'settings' }),
  'lib-project-settings-additional': lib({ page: 'settings', extra: true }),
  'lib-albums': lib({ tab: 'Albums' }),
  'lib-playlists': lib({ tab: 'Playlists' }),
  'lib-bands': lib({ tab: 'Bands' }),
  'lib-communities': lib({ tab: 'Communities' }),
  'prj-page': prj({ tip: 'Publish this version 🙌' }),
  'prj-menu': prj({ menu: 'projectPage' }),
  'prj-version-menu': prj({ menu: 'version' }),
  'prj-download': prj({ sheet: 'saveas' }),
  'prj-download-audio': prj({ sheet: 'mixdown' }),
  'welcome-sheet': () => arr([], { past: [] }, { slot: 'help' }),
}
