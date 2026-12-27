// Which page may turn with the phone.
import { strict as is } from 'node:assert'
import { TURNS, mayTurn, pagesOf, type Open } from './turns.ts'

const open = (more: Partial<Open> = {}): Open => ({ screen: 'studio', slot: null, trackView: null, sheet: null, ...more })
// What a person needs to record keys.
is.equal(mayTurn(open()), true)
is.equal(mayTurn(open({ slot: 'virtualInstruments' })), true)
is.equal(mayTurn(open({ trackView: 'the voice track' })), true)
is.equal(mayTurn(open({ sheet: 'new' })), true)
// The question after the keys, and the tools of a region, do not turn the phone back.
is.equal(mayTurn(open({ slot: 'setKey' })), true)
is.equal(mayTurn(open({ slot: 'regionToolbar', panel: 'menu' })), true)
// A page without a wide layout holds the phone upright, also as a part of another page.
is.equal(mayTurn(open({ slot: 'a page that nobody knows' })), false)
is.equal(mayTurn(open({ slot: 'virtualInstruments', view: 'a new page' })), false)
is.equal(mayTurn(open({ report: true })), false)
is.equal(mayTurn(open({ more: ['a page with its own state'] })), false)
// A sheet that may turn does not turn an upright page.
is.equal(mayTurn(open({ screen: 'a new screen', sheet: 'new' })), false)
// The mode of the keys counts only while the keys are open.
is.deepEqual(pagesOf(open({ slot: 'fx', midi: true })), ['studio', 'fx'])
is.deepEqual(pagesOf(open({ slot: 'virtualInstruments', midi: true, sheet: 'new' })), ['studio', 'virtualInstruments', 'virtualInstruments/midi', 'sheet/new'])
// The place in a long page is not a part of its name.
is.deepEqual(pagesOf(open({ slot: 'save', panel: 'form:173' })), ['studio', 'save', 'save/form'])
// The presets and the effect editor turn, with the lowest bar at rest.
is.equal(mayTurn(open({ trackView: 'the voice track', slot: 'fx', full: true })), true)
// The track menu opens the export with its kind as the panel.
for (const panel of ['m4a', 'wav']) is.equal(mayTurn(open({ slot: 'exportAudio', panel })), true)
// A part never stands in the list without its page.
for (const p of TURNS) if (p.includes('/') && !p.startsWith('sheet/')) is.ok(TURNS.has(p.split('/')[0]), p)
console.log('turns: ok')
