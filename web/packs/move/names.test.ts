import assert from 'node:assert/strict'
import { bare, doneSong, level, numbers, pairs, shortNames, songName, tempoIn, unnumbered } from './names.ts'
import { cardAfter, freeName, presetName, ranked, silent, speedOf, withCopy } from '../../rules.ts'
import { SPRING, spring } from '../../spring.ts'

const t = (names: string[], song: string, want: string[], found = '') => assert.deepEqual(shortNames(names, song), { names: want, song: found })
t(['My Song - Vocals', 'My Song - Drums', 'My Song - Bass'], '', ['Vocals', 'Drums', 'Bass'], 'My Song')
t(['My Song', 'My Song - Vocals', 'My Song - Drums'], '', ['My Song', 'Vocals', 'Drums'], 'My Song')
t(['My_Song_Vocals', 'My_Song_Drums', 'My_Song'], 'My Song', ['Vocals', 'Drums', 'My Song'], 'My_Song')
t(['01 Vocals', '02 Drums', '03 Bass 2'], 'X', ['Vocals', 'Drums', 'Bass 2'])
t(['Song - 1 - Vocals', 'Song - 2 - Drums'], '', ['Vocals', 'Drums'], 'Song')
t(['Drum 1', 'Drum 2'], '', ['Drum 1', 'Drum 2'])
t(['Lead_Vocals', 'Lead_Synth'], '', ['Lead Vocals', 'Lead Synth'])
t(['808', '909'], '', ['808', '909'])
t(['Voice/Audio', 'Voice/Audio'].map(x => x.replace('/', '_')), 'New Project', ['Voice/Audio', 'Voice/Audio'])
t(['A - 1', 'A - 2'], '', ['A - 1', 'A - 2'])
t(['Song - Vocals'], '', ['Song - Vocals'])
t([], '', [])
for (const [zip, want] of [['My Song (stems) (1).zip', 'My Song'], ['My_Song_Stems.zip', 'My Song'], ['Night Drive - Tracks.zip', 'Night Drive'], ['Backtracks.zip', 'Backtracks'], ['stems.zip', ''], ['Dr. Dre type.beat.zip', 'Dr. Dre type.beat'], ['a/b/Song.zip', 'Song']]) assert.equal(songName(want === undefined ? '' : zip), want)
assert.deepEqual(['Song 92 BPM - Bass', 'x_140bpm', '1200 bpm', 'none', '5 bpm'].map(tempoIn), [92, 140, 0, 0, 0])
for (const [l, r] of [[1, 1], [.5, .25], [.2, .9], [1.9, 0], [0, 1.5], [.7, .7], [3, 1.5]] as [number, number][]) {
  const x = level([l, r]), v = 10 ** (6 / 20) * x.vol ** 2 * 10 ** (x.gain / 20)
  assert.ok(Math.abs(v * Math.min(1, 2 - 2 * x.pan) - l) < 1e-6 && Math.abs(v * Math.min(1, 2 * x.pan) - r) < 1e-6, `${l} ${r} -> ${JSON.stringify(x)}`)
}
assert.deepEqual(numbers(['2-beat120', '1-Voice Audio', '10-Drum Machine']), [2, 1, 10])
assert.deepEqual(numbers(['2-beat120']), [2])
assert.deepEqual(numbers(['1-Kick', '2-Snare', 'My Song']), [1, 2, 0])
for (const none of [['1-Kick', 'Snare'], ['808-Kick'], ['01-Kick', '02-Snare'], ['1- Kick'], ['Kick'], []]) assert.equal(numbers(none), null)
assert.deepEqual(['2-beat120', '4-2-Step', '808-Kick'].map(unnumbered), ['beat120', '2-Step', '808-Kick'])
t(['Voice_Audio', 'Voice Audio 2', 'Voice Audio Low'], '', ['Voice/Audio', 'Voice/Audio 2', 'Voice Audio Low'])
assert.deepEqual(pairs(['Voice/Audio', 'Drum Machine', 'Bass', 'Drum Machine'], ['drum machine', 'Keys', 'Drum_Machine', 'Drum Machine']), [1, -1, 3, 3])
const phone = ['2-beat120 2026-12-25 05_55.m4a', '1-Voice_Audio 2026-12-25 05_56 (1).wav', 'Drum Machine 2026-12-25 05_56.mid', 'Some Person - My test - 1798166547734 2026-12-24 18_42.m4a', 'Take 2026-12-25.wav', 'Song - 90 BPM - Bass.wav']
assert.deepEqual(phone.map(bare), ['2-beat120', '1-Voice_Audio', 'Drum Machine', 'My test', 'Take 2026-12-25', 'Song - 90 BPM - Bass'])
assert.deepEqual(phone.map(doneSong).filter(Boolean), ['My test'])

// Effect chain: the card after a swipe. x = place of the row in cards, then the card before, the way of the finger, its speed in px per ms, the number of cards.
for (const [x, from, dx, speed, count, want] of [[.6, 0, -249, 0, 5, 1], [.4, 0, -169, 0, 5, 0], [.1, 0, -48, -.8, 5, 1], [1.9, 2, 48, .8, 5, 1], [.3, 0, 60, .8, 5, 0], [4.1, 4, -90, -.9, 5, 4], [-.1, 0, 90, .9, 5, 0], [2.6, 1, -90, -.9, 5, 2], [2.4, 2, -169, 0, 5, 2]]) assert.equal(cardAfter(x, from, dx, speed, count, 402), want, `${x} ${from} ${speed}`)
// The borders of the reference app: a slow finger over half of a card (185 px on a row of 402), a fast finger over 25 px. The row follows after 8 px.
for (const [dx, speed, w, want] of [[-184, 0, 402, 1], [-186, 0, 402, 2], [186, 0, 402, 0], [-163, 0, 360, 1], [-165, 0, 360, 2], [-24, -.8, 402, 1], [-26, -.8, 402, 2], [26, .8, 402, 0], [-100, -.4, 402, 1]]) assert.equal(cardAfter(1 - (dx - Math.sign(dx) * 8) / w, 1, dx, speed, 3, w), want, `${dx} ${speed} ${w}`)
// The speed of the finger. A busy phone gives one late step for a whole swipe, or many steps at once.
assert.deepEqual(speedOf([[0, 0, 0], [140, -140, 0]], [150, -140, 0]).map(v => +v.toFixed(2)), [-1.75, 0]) // one step for the whole swipe
assert.deepEqual(speedOf([0, 20, 40, 60, 80, 100].map(t => [t, t * 2, t]), [110, 200, 100]).map(v => +v.toFixed(1)), [1.8, .9])
assert.deepEqual(speedOf([[0, 0, 0], [50, 100, 0], [100, 200, 0]], [300, 200, 0]), [0, 0]) // the finger stood still
assert.deepEqual(speedOf([[0, 0, 0], [50, 100, 0], [100, 200, 0], [250, 200, 0]], [260, 200, 0]), [0, 0]) // still, with steps of the same place
assert.deepEqual(speedOf([[0, 5, 5]], [20, 5, 5]), [0, 0])
// A finger that rests and then swipes: the rest does not count. The steps of the swipe are 12 ms apart.
const swipe = (rest: number, x = 0): [number, number, number][] => [[rest + 12, x - 20, 0], [rest + 24, x - 45, 0], [rest + 36, x - 70, 0]]
for (const rest of [0, 100, 150, 300, 500]) assert.ok(speedOf([[0, 0, 0], ...swipe(rest)], [rest + 40, -70, 0])[0] < -1.4, `rest ${rest}`)
assert.ok(speedOf([[0, 0, 0], [200, -20, 0], [400, -40, 0], ...swipe(800, -40)], [840, -110, 0])[0] < -1.4) // slow, a stop, then a swipe
assert.ok(speedOf([[0, 0, 0], [100, -1, 0], [200, 0, 0], [280, -1, 0], ...swipe(300)], [340, -70, 0])[0] < -.8) // a finger that shakes at rest
// A finger that stops for 75 ms and moves 1 px when it goes up gives no speed.
assert.deepEqual(speedOf([[0, 0, 0], [12, -20, 0], [24, -45, 0], [36, -70, 0], [48, -95, 0], [60, -120, 0]], [135, -121, 0]), [0, 0])
// The mixer in the reference, from its first picture: ms and px of the way (1035) that is left. The film has pictures that are up to 30 ms late.
const opens = [[8, 990], [39, 885], [60, 639], [85, 525], [95, 423], [144, 339], [154, 162], [194, 126], [204, 75], [254, 33], [318, 15], [413, 3]], closes = [[14, 888], [57, 759], [67, 639], [104, 522], [114, 267], [144, 210], [163, 126], [195, 75], [229, 57], [262, 27], [329, 9], [380, 6]]
for (const [t, left] of [...opens, ...closes]) assert.ok(left <= spring(1035, 0, Math.max(0, t - 30)) + 4 && left >= spring(1035, 0, t + 30) - 4, `mixer ${t} ms ${left} px`)
assert.ok(spring(1035, 0, SPRING) < 1)
assert.ok(spring(200, -2, 40) < spring(200, 0, 40)) // it goes on with the speed of the finger
// A muted track and a track next to a solo track give no sound.
const tk = (id: string, muted = false, solo = false) => ({ id, name: `Track ${id}`, color: 1, muted, solo })
assert.deepEqual([tk('a'), tk('b', true)].map((x, _, all) => silent(x, all)), [false, true])
assert.deepEqual([tk('a'), tk('b', false, true), tk('c', true, true)].map((x, _, all) => silent(x, all)), [true, false, true])
// A duplicate goes under the selected track, has "Copy" in its name and keeps mute.
const three = [tk('a', true), tk('b'), tk('c')]
assert.deepEqual(withCopy(three, 'a', 'b', { id: 'x', color: 4 }).map(x => [x.id, x.name, x.muted, x.color]), [['a', 'Track a', true, 1], ['b', 'Track b', false, 1], ['x', 'Track a Copy', true, 4], ['c', 'Track c', false, 1]])
assert.deepEqual(withCopy(three, 'c', null, { id: 'x' }).map(x => x.id), ['a', 'b', 'c', 'x'])
// "Save as": the name in the field.
assert.deepEqual([presetName(null, []), presetName(null, ['My preset']), presetName('Haze', []), presetName('Haze', ['Haze', 'Haze (1)']), presetName('Haze (1)', ['Haze (1)'])], ['My preset', 'My preset (1)', 'Haze (1)', 'Haze (2)', 'Haze (2)'])
// "Edit Details" and "Save as": the name of another own preset does not delete that preset.
assert.deepEqual([freeName('Haze', []), freeName('Haze', ['Soul']), freeName('Haze', ['Haze', 'Soul']), freeName('Haze', ['Haze', 'Haze (1)'])], ['Haze', 'Haze', 'Haze (1)', 'Haze (2)'])
// Search: the exact name first, then the word, the letters, and other texts from A to Z.
const list: [string, string][] = [['D-Delay +', ''], ['Filter Echo +', 'Delays the sound'], ['Compander', ''], ['D-Delay', ''], ['Echo', 'Clean delay'], ['DIGI Comp', '']], find = (q: string) => ranked(q, list, x => x[0], x => x[1]).map(x => x[0])
assert.deepEqual(find('d-delay'), ['D-Delay', 'D-Delay +'])
assert.deepEqual(find('delay'), ['D-Delay +', 'D-Delay', 'Echo', 'Filter Echo +'])
assert.deepEqual(find('comp'), ['DIGI Comp', 'Compander'])
assert.deepEqual(find('+ ('), [])
console.log('names ok')
