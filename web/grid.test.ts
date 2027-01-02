import { strict as is } from 'node:assert'
import { grid, noteGrid } from './grid.ts'
import { bandEnd, edgeWay } from './rules.ts'
// Width of a beat in BandLab (px of its screen, 3 for one of ours) and the grid of its playhead, in beats.
for (const [wide, beats] of [[9, 4], [12.6, 4], [15.7, 1], [28.7, 1], [30.8, .5], [48.1, .5], [60, 1], [107.3, .5], [146, .25], [199, .25], [272, .125], [371, .125]]) is.equal(grid(.5, 4, wide / 3 / .5) / .5, beats, `beat ${wide} px`)
// The end of a loop goes on the same grid (BandLab Android 11.39.2, Dec 30 2026): tempo, width of a bar (px of its screen), smallest step in beats.
for (const [bpm, bar, beats] of [[120, 68, 1], [120, 195, .5], [120, 240, 1], [120, 540, .25], [90, 219, .5], [90, 365, .5]]) is.ok(Math.abs(grid(60 / bpm, 4, bar / 4 / 3 / (60 / bpm)) / (60 / bpm) - beats) < 1e-9, `loop at ${bpm}, bar ${bar} px`)

// Ours goes on after the largest zoom of BandLab (report 0f462014): the lines stay 20 to 40 px apart, and at the largest zoom, 8000 px for a second, one step is under 5 ms.
for (const [px, part] of [[320, 8], [639, 8], [640, 16], [1280, 32], [8000, 128]]) is.equal(.5 / grid(.5, 4, px), part, `${px} px for a second`)
// The note editor: width of a beat in BandLab (Dec 30 2026) and its grid in beats, on both sides of each limit.
for (const [wide, beats] of [[32, 1], [50.3, 1], [51.3, .5], [84.7, .5], [85.7, .25], [128, .25], [189.7, .25], [192.3, .125], [256, .125]]) is.equal(noteGrid(wide), beats, `notes, beat ${wide} px`)

// The cycle band, measured in BandLab on a screen of 360 px: an end goes in beats, with Snap off it stays under the finger, and one beat is the shortest band.
is.deepEqual([bandEnd([0, 1], 1, 2.68, 4, true), bandEnd([0, 1], 1, 2.68, 4, false), bandEnd([0, 1], 1, -3, 4, true), bandEnd([1, 3], 0, 9, 4, true), bandEnd([1, 3], 0, -2, 4, true)], [2.75, 2.68, .25, 2.75, 0])
// The song scrolls under a finger at 335 px (670 of 720), not yet at 330. On the left side at 75 px, not yet at 102.
is.deepEqual([358, 335, 330, 180, 102, 75, 20].map(x => edgeWay(x, 56, 360)), [1, 1, 0, 0, 0, -1, -1])
console.log('grid ok')
