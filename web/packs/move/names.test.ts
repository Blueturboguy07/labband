import assert from 'node:assert/strict'
import { bare, doneSong, level, numbers, pairs, shortNames, songName, tempoIn, unnumbered } from './names.ts'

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
console.log('names ok')
