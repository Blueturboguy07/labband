// Tap Tempo, the text of automation points, and the start value of every slider. All numbers were measured in BandLab.
import { strict as is } from 'node:assert'
import { readFileSync } from 'node:fs'
import { FX } from './packs/voice/data.ts'
import { dragPair, gainAt, gainPlace, gainText, labelsOf, pointText, rewindTo, tapFour, tapThree } from './rules.ts'

/** The number after each tap. "" = the tap changes nothing. */
const run = (tap: (taps: number[], now: number) => number, ...pauses: number[]) => { const taps: number[] = []; let now = 5000; return [tap(taps, now), ...pauses.map(ms => tap(taps, now += ms))].map(n => n || '').join() }
// In a project: only each fourth tap counts.
is.equal(run(tapFour, 600, 600, 600), ',,,100')
is.equal(run(tapFour, 600, 500, 400), ',,,120')
is.equal(run(tapFour, 400, 500, 900), ',,,100')
is.equal(run(tapFour, 600, 600, 600, 800, 400, 400, 400), ',,,100,,,,120')
is.equal(run(tapFour, 600, 600, 600, 400, 400, 400, 400), ',,,100,,,,150')
is.equal(run(tapFour, 600, 3300, 500, 500), ',,,,', 'after 3 s the count starts again')
is.equal(run(tapFour, 600, 600, 2997), ',,,43')
is.equal(run(tapFour, 180, 180, 180), ',,,240'); is.equal(run(tapFour, 2500, 2500, 2500), ',,,40')
// The Metronome tool: from the third tap on, the last two pauses.
is.equal(run(tapThree, 600, 600, 600), ',,100,100')
is.equal(run(tapThree, 600, 500, 400), ',,109,133')
is.equal(run(tapThree, 600, 2100, 600), ',,,', 'after 2 s the count starts again')
is.equal(run(tapThree, 1600, 1600), ',,40'); is.equal(run(tapThree, 180, 180), ',,240')

// Return to start: a second tap within 0.4 s goes to 0:00 also while the song plays. Stopped, there is no limit. Snap moves the mark to the grid.
is.equal(rewindTo(2.1, .5, true, 4, 9999), 2); is.equal(rewindTo(2.1, .5, true, 2.3, 300), 0); is.equal(rewindTo(2.1, .5, true, 3, 500), 2)
is.equal(rewindTo(2.1, 0, false, 5, 100), 2.1); is.equal(rewindTo(2.1, 0, false, 2.1, 5000), 0); is.equal(rewindTo(7, 0, false, 3, 5000), 7)

is.deepEqual([.8613, 1, .6716, 0].map(v => pointText('volume', v)), ['+3.4 dB', '+6.0 dB', '-0.9 dB', '-∞ dB'])
// Gain of a region (report c8821f69): the left end was -24 dB and not silent.
is.deepEqual([0, .5, 1].map(v => gainText(gainAt(v))), ['-∞ dB', '+0.0 dB', '+24.0 dB'])
is.deepEqual([-200, -24, -3.5, 0, 6, 24].map(v => gainAt(gainPlace(v))), [-200, -24, -3.5, 0, 6, 24], 'a saved gain shows its own number')
// Points that stand close together: a value has 52 px. The chosen point always shows its value.
is.deepEqual(labelsOf([0, 20, 60, 100, 200]), [0, 2, 4])
is.deepEqual(labelsOf([0, 20, 60, 100, 200], 1), [1, 3, 4])
is.deepEqual(labelsOf([]), [])
is.deepEqual([.86, 1, .505, .5, .495, .195, 0].map(v => pointText('pan', v)), ['72% R', '100% R', '1% R', 'Center', '1% L', '61% L', '100% L'])
// A tap on a dot of the chosen region counts as a tap on the region. Before, it took the choice away, and the next drag moved the song and not the region.
const lane = readFileSync(`${import.meta.dirname}/screens/Arrange.tsx`, 'utf8')
for (const edge of ["'loop'", 'end']) is.ok(lane.includes(`onPointerDown={e => grip(e, ${edge})} onClick={dotTap}`), `the dot ${edge} takes a tap`)
is.ok(readFileSync(`${import.meta.dirname}/screens/TrackView.tsx`, 'utf8').includes('<RegionBox '), 'the page of one track has the same regions, with the same tools')
// A hold on a dot takes the region away, like a hold on the region.
is.match(lane, /const id = below\(e\)\?\.dataset\.id \?\? r\.id\n\s+if \(!e\.button\) hold\(/)
const text = (f: string) => readFileSync(`${import.meta.dirname}/${f}`, 'utf8')
// Android moves a touch to the nearest element that takes a tap. The ruler takes taps, so its low part does not go to the region under it. Its marks take none, so the top of the region does not go to the ruler.
is.match(text('screens/Timeline.tsx'), /className="abs ruler" [^>]*onClick=/)
is.match(text('screens/screens.css'), /\.ruler i \{[^}]*pointer-events: none/)
// The song scrolls under the small box with Paste and Add Sample. Menus keep their cover.
const tools = text('packs/edit/region.tsx')
is.match(tools, /<Pop loose [^>]*className="ed-bar"/); is.match(tools, /fits\(t\) \? \[\['Paste'/); is.match(text('ui/index.tsx'), /\{!loose && <div className="cover"/)
// Fade: the nearest handle goes as far as the finger, less the first 8 px, also from 120 px beside it. Before, it jumped to the finger. Line of 358 px.
const px = (a: number, b: number, finger: number, by: number) => dragPair([a / 358, b / 358], finger / 358, by / 358, 8 / 358).map(x => Math.round(x * 358)).join()
is.deepEqual([px(0, 358, 0, 100), px(0, 358, 120, 100), px(0, 358, 358, -100), px(0, 358, 250, -100), px(50, 60, 50, 100)], ['92,358', '92,358', '0,266', '0,266', '60,60'])
is.deepEqual([px(0, 0, 0, 100), px(358, 358, 358, -100)], ['0,92', '266,358'], 'both handles at one end')
// The back gesture of Android took the finger at the handles. The strip goes away with the slider.
is.match(text('packs/edit/common.tsx'), /tell\(\(b\.top - 14\) \/ all[^]*tell\(0, 0\)/)
is.match(readFileSync(`${import.meta.dirname}/../android/app/src/main/java/com/publikhq/soundtest/StudioPlugin.kt`, 'utf8'), /fun strip\([^]*systemGestureExclusionRects = /)
// The headphones button says the same as BandLab.
is.match(text('device.ts'), /monitor_needs_headphones: 'Track monitoring has been disabled to prevent audio feedback\. Plug in your headphones to enable monitoring\.'/)
console.log('taps ok')
