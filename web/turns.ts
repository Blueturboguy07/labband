// Which page may turn with the phone. BandLab turns on every page. LabBand turns on the pages that have a layout for a phone on its side.
// All other pages hold the phone upright (web/wide.ts tells the phone), so nobody can reach a page that loses its controls.

/** The pages that may turn. A new layout is ready: add its name here, that is all.
 *  Names: a screen ('studio'), a slot ('save'), a part of a slot ('save/form'), a sheet ('sheet/new'), or the name that a page gives to `usePage`.
 *  Menus and small boxes on top of a page need no name. */
export const TURNS = new Set([
  'studio', 'track', 'automation', 'setKey', 'exit',
  'regionToolbar', 'regionToolbar/toolbar', 'regionToolbar/menu', 'regionToolbar/ai', 'regionToolbar/paste',
  'regionToolbar/gain', 'regionToolbar/transpose', 'regionToolbar/timestretch', 'regionToolbar/shift', 'regionToolbar/fade', 'regionToolbar/loop', 'regionToolbar/denoise',
  'virtualInstruments', 'virtualInstruments/midi', 'virtualInstruments/kits', 'newInstrument',
  'sampler', 'sampler/midi', 'sampler/kits', 'sampler/mine', 'drumMachine', 'drumMachine/kits', 'insertPattern', 'choosePattern',
  'looper', 'looper/kits', 'newLooper',
  'fx', 'fx/full', 'autopitch', 'retune', 'retune/full', 'retuneHelp', 'takes', 'toSampler',
  'voiceCleaner', 'voiceChanger', 'harmonizer', 'splitRegion',
  'lyrics', 'settings', 'tuner', 'latency', 'latency/step2', 'inputDevice', 'inputChannel', 'exportAudio', 'exportAudio/m4a', 'exportAudio/wav', 'exportAudio/mp3', 'exportAudio/flac', 'exportAudio/ogg', 'import',
  'save', 'save/form', 'save/publish', 'save/leave',
  'sheet/new', 'sheet/color', 'sheet/timesig', 'sheet/key', 'sheet/countin',
])

export type Open = { screen: string; slot: string | null; trackView: string | null; sheet: string | null; panel?: string | null; full?: boolean
  /** A page inside of a slot of the beats pack, and its note editor. */
  view?: string; midi?: boolean
  report?: boolean; more?: string[] }

/** Everything that is open now, from the bottom to the top. */
export function pagesOf(u: Open) {
  const parts = u.slot ? [u.panel?.replace(/:.*/, ''), u.view, u.midi && /^(virtualInstruments|sampler)$/.test(u.slot) && 'midi', u.full && 'full'].filter(p => !!p) : []
  return [u.screen, u.trackView && 'track', u.slot, ...parts.map(p => `${u.slot}/${p}`), u.sheet && `sheet/${u.sheet}`, u.report && 'report', ...u.more ?? []].filter(p => !!p) as string[]
}
/** One open page without a wide layout is enough to hold the phone upright. So a tool on top decides, and a sheet over an upright page does not turn it. */
export const mayTurn = (u: Open) => pagesOf(u).every(p => TURNS.has(p))
