// Which page may turn with the phone.
import { readFileSync } from 'node:fs'
import { strict as is } from 'node:assert'
import { TURNS, isTablet, mayTurn, pagesOf, tabletFits, tabletTurns, type Open } from './turns.ts'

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
for (const panel of ['m4a', 'wav', 'mp3', 'flac', 'ogg']) is.equal(mayTurn(open({ slot: 'exportAudio', panel })), true)
// A part never stands in the list without its page.
for (const p of TURNS) if (p.includes('/') && !p.startsWith('sheet/')) is.ok(TURNS.has(p.split('/')[0]), p)
// The keyboard of an iPhone lies over the page: the phone tells its height, and .app ends above it. Without this, the buttons at the top go behind the clock.
const text = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
is.match(text('../ios/App/App/CapacitorView.swift'), /triggerWindowJSEvent\(eventName: "keyboard", data: "\{ height: /)
is.match(text('./wide.ts'), /addEventListener\('keyboard'[^]*height[^]*'--keys'/)
is.match(text('./ui/ui.css'), /\.app \{[^}]*bottom: calc\(var\(--sb\) \+ var\(--keys, 0px\)\)/)
// The menu of the app's icon opens "Report a Bug" before the sign-in, so the keyboard is heard from the start.
is.match(text('./app.tsx'), /watchKeys\(\)[^]*await gate\(\)/)
// Report fb325113: on a tablet every page turns (600 dp or more on the short side). Phones, and all devices of Apple, stay as they are.
is.deepEqual([[854, 1278], [1278, 854], [600, 960]].map(([w, h]) => isTablet(w, h, false)), [true, true, true])
is.deepEqual([[412, 915], [915, 412], [599, 960]].map(([w, h]) => isTablet(w, h, false)), [false, false, false]); is.equal(isTablet(834, 1194, true), false)
for (const slot of ['library', 'sounds', 'mastering', 'splitter', 'metronomeTool', 'voiceTrainer']) { const u = open({ screen: 'create', slot }); is.deepEqual([mayTurn(u), tabletTurns(u), tabletFits(u)], [false, true, false], slot) }
is.equal(tabletTurns(open({ screen: 'create', report: true })), true)
is.equal(tabletTurns(open({ screen: 'create', slot: 'videoMix' })), false, 'the camera films upright')
// The Tuner covers Create: on a tablet it has its layout for the side there too, and a phone stays upright.
{ const u = open({ screen: 'create', slot: 'tuner' }); is.deepEqual([mayTurn(u), tabletFits(u)], [false, true]) }
// Android: the app starts upright. A tablet gets its own setting back before the first page, so the sign-in turns too.
is.match(text('../android/app/src/main/java/com/publikhq/soundtest/MainActivity.java'), /smallestScreenWidthDp >= 600\) setRequestedOrientation\(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED\)[^]*super\.onCreate/)
// A menu stands beside its button. It closes at each turn, also on a page that keeps its upright layout.
is.match(text('./wide.ts'), /function useTurned[^}]*view\.use\(v => v\.side\)/)
is.match(text('./packs/tools/library.tsx'), /function Drop\([^]{0,160}useTurned\(onClose\)/)
console.log('turns: ok')
