import assert from 'node:assert/strict'
import { level, shortNames, songName, tempoIn } from './names.ts'

const t = (names: string[], song: string, want: string[], found = '') => assert.deepEqual(shortNames(names, song), { names: want, song: found })
t(['My Song - Vocals', 'My Song - Drums', 'My Song - Bass'], '', ['Vocals', 'Drums', 'Bass'], 'My Song')
t(['My Song', 'My Song - Vocals', 'My Song - Drums'], '', ['My Song', 'Vocals', 'Drums'], 'My Song')
t(['My_Song_Vocals', 'My_Song_Drums', 'My_Song'], 'My Song', ['Vocals', 'Drums', 'My Song'], 'My_Song')
t(['01 Vocals', '02 Drums', '03 Bass 2'], 'X', ['Vocals', 'Drums', 'Bass 2'])
t(['Song - 1 - Vocals', 'Song - 2 - Drums'], '', ['Vocals', 'Drums'], 'Song')
t(['Drum 1', 'Drum 2'], '', ['Drum 1', 'Drum 2'])
t(['Lead_Vocals', 'Lead_Synth'], '', ['Lead Vocals', 'Lead Synth'])
t(['808', '909'], '', ['808', '909'])
t(['Voice/Audio', 'Voice/Audio'].map(x => x.replace('/', '_')), 'New Project', ['Voice Audio', 'Voice Audio'])
t(['A - 1', 'A - 2'], '', ['A - 1', 'A - 2'])
t(['Song - Vocals'], '', ['Song - Vocals'])
t([], '', [])
for (const [zip, want] of [['My Song (stems) (1).zip', 'My Song'], ['My_Song_Stems.zip', 'My Song'], ['Night Drive - Tracks.zip', 'Night Drive'], ['Backtracks.zip', 'Backtracks'], ['stems.zip', ''], ['Dr. Dre type.beat.zip', 'Dr. Dre type.beat'], ['a/b/Song.zip', 'Song']]) assert.equal(songName(want === undefined ? '' : zip), want)
assert.deepEqual(['Song 92 BPM - Bass', 'x_140bpm', '1200 bpm', 'none', '5 bpm'].map(tempoIn), [92, 140, 0, 0, 0])
for (const [l, r] of [[1, 1], [.5, .25], [.2, .9], [1.9, 0], [0, 1.5], [.7, .7], [3, 1.5]] as [number, number][]) {
  const x = level([l, r]), v = 10 ** (6 / 20) * x.vol ** 2 * 10 ** (x.gain / 20)
  assert.ok(Math.abs(v * Math.min(1, 2 - 2 * x.pan) - l) < 1e-6 && Math.abs(v * Math.min(1, 2 * x.pan) - r) < 1e-6, `${l} ${r} -> ${JSON.stringify(x)}`)
}
console.log('names ok')
