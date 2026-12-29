import { strict as is } from 'node:assert'
import { grid } from './grid.ts'
import { bandEnd, edgeWay } from './rules.ts'
// Width of a beat in BandLab (px of its screen, 3 for one of ours) and the grid of its playhead, in beats.
for (const [wide, beats] of [[9, 4], [12.6, 4], [15.7, 1], [28.7, 1], [30.8, .5], [48.1, .5], [60, 1], [107.3, .5], [146, .25], [199, .25], [272, .125], [371, .125]]) is.equal(grid(.5, 4, wide / 3 / .5) / .5, beats, `beat ${wide} px`)

// The cycle band, measured in BandLab on a screen of 360 px: an end goes in beats, with Snap off it stays under the finger, and one beat is the shortest band.
is.deepEqual([bandEnd([0, 1], 1, 2.68, 4, true), bandEnd([0, 1], 1, 2.68, 4, false), bandEnd([0, 1], 1, -3, 4, true), bandEnd([1, 3], 0, 9, 4, true), bandEnd([1, 3], 0, -2, 4, true)], [2.75, 2.68, .25, 2.75, 0])
// The song scrolls under a finger at 335 px (670 of 720), not yet at 330. On the left side at 75 px, not yet at 102.
is.deepEqual([358, 335, 330, 180, 102, 75, 20].map(x => edgeWay(x, 56, 360)), [1, 1, 0, 0, 0, -1, -1])
console.log('grid ok')
