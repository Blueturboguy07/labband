/** Lines of the ruler and of the grid are never nearer than this (px). */
export const LINE = 4.8
/** Grid in seconds for the playhead and for moves, measured in BandLab: a bar, a beat (from zoom .25), half a beat (.5), a quarter (2), an eighth (4).
 *  Our largest zoom goes on after that of BandLab, and its grid too: the lines stay 20 to 40 px apart.
 *  `beat` in seconds, `beats` in a bar, `px` per second. */
export const grid = (beat: number, beats: number, px: number) => {
  const wide = beat * px
  // Zoom 1 is the zoom of a new song. There the grid is one beat.
  return wide < LINE ? beat * beats : wide < 9.9 || Math.abs(wide - 20) < .01 ? beat : wide < 40 ? beat / 2 : wide < 80 ? beat / 4 : beat / Math.max(8, 2 ** Math.floor(Math.log2(wide / 20)))
}
/** Grid of the note editor in beats, measured in BandLab: a beat, a half (from zoom .4), a quarter (2/3), an eighth (1.5). At zoom 1 a beat is 128 px `wide`; it goes from 32 to 256. */
export const noteGrid = (wide: number) => wide < 51.2 ? 1 : wide < 85.3 ? .5 : wide < 192 ? .25 : .125
export const NOTE_WIDE = [32, 128, 256] as const
