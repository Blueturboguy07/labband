import { arr, three, type State } from '../../refs'
import type { UI } from '../../store'
import { link, soundPart, vx, type Link, type View } from './state'

const trk = (slot: string, view: Partial<View>, ui: Partial<UI> = {}): State => {
  vx.reset(view)
  return arr(three().map(t => t.id === 'm' ? { ...t, ...soundPart(view) } : t), { position: 2.499, selectedTrack: 'm', cycle: true }, { trackView: 'm', slot, ...ui })
}
const ap = (v: Partial<View> = {}) => () => trk('autopitch', v)
const fx = (v: Partial<View> = {}) => () => trk('fx', v)
const on = { effect: 'Classic', on: true }
const cmaj = { ...on, keyRoot: 'C', scale: 'Major' }
const gtr = 'Retro Strummer'
const chain = () => [link('GTR Squeeze', true, { Sustain: 6.5, Volume: 4.6 }), link('Auto Filter'), link('Graphic EQ'), link('Tape Simulator'), link('Space Maker')]
const ed = (c: Link[], v: Partial<View> = {}) => fx({ page: 'editor', preset: gtr, chain: c, ...v })

export const refs: Record<string, () => State> = {
  'apt-tab1-off': ap(),
  'apt-tab1-classic-on': ap(on),
  'apt-tab2': ap({ tab: 1, effect: 'Modern Rap', on: true }), 'apt-tab3': ap({ tab: 2, effect: 'Simulacrum', on: true }), 'apt-tab4': ap({ tab: 3, effect: 'Robot', on: true }),
  'apt-knob-min': ap({ ...on, knob: 0 }), 'apt-knob-lightest': ap({ ...on, knob: .15 }), 'apt-knob-medium': ap({ ...on, knob: .5 }),
  'key-menu': ap({ keyMenu: true }),
  'key-menu-major': ap({ ...cmaj, keyMenu: true }),
  'key-autodetect-progress': ap({ ...on, knob: .15, scale: 'Major', detect: true, keyMenu: true }),
  'adv-sliders': ap({ ...cmaj, adv: true }),
  'adv-info': ap({ ...cmaj, adv: true, info: true }),
  'fxb-browser': fx(),
  'fxb-tab-favorites': fx({ presetTab: 'fav' }),
  'fxb-tab-vintage': fx({ presetTab: 'Vintage' }),
  'fxb-preset-bar': fx({ presetTab: 'Vintage', preset: gtr, chain: chain(), tooltip: true }),
  'fxb-preset-menu': fx({ presetTab: 'Vintage', preset: gtr, chain: chain(), presetMenu: true }),
  'fxb-search-nokeyboard': fx({ page: 'search' }),
  'fxg-generate': fx({ page: 'gen', preset: gtr, chain: chain() }),
  'fxc-chain': ed(chain()),
  'fxc-two-effects': ed([link('Studio Reverb'), link('DeEsser')], { sel: 1 }),
  'fxc-menu': ed(chain(), { menu: true }),
  'fxe-empty': ed([]),
  'fxp-picker': fx({ page: 'picker' }),
  'fxs-save-as': fx({ page: 'save', preset: gtr, chain: chain() }),
}
const one = (file: string, name: string, v: Partial<View> = {}) => { refs['fxl-' + file] = ed([link(name)], v) }
one('d-delay', 'D-Delay'); one('space-maker', 'Space Maker'); one('gain', 'Gain'); one('eq3-m', 'EQ3-M'); one('compander', 'Compander')
one('multi-cab-pro', 'Multi Cab Pro'); one('gater', 'Gater'); one('vocal-verb', 'Vocal Verb'); one('brighter', 'Brighter'); one('graphiceq', 'Graphic EQ'); one('auto-filter', 'Auto Filter')
one('univerb-dropdown-1', 'Univerb', { drop: 'Type' }); one('guitar-amp-dropdown-1', 'Guitar Amp', { drop: 'Cabinet' })
