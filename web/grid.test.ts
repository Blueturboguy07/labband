import { strict as is } from 'node:assert'
import { grid } from './grid.ts'
// Width of a beat in BandLab (px of its screen, 3 for one of ours) and the grid of its playhead, in beats.
for (const [wide, beats] of [[9, 4], [12.6, 4], [15.7, 1], [28.7, 1], [30.8, .5], [48.1, .5], [60, 1], [107.3, .5], [146, .25], [199, .25], [272, .125], [371, .125]]) is.equal(grid(.5, 4, wide / 3 / .5) / .5, beats, `beat ${wide} px`)
console.log('grid ok')
