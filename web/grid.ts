/** Lines of the ruler and of the grid are never nearer than this (px). */
export const LINE = 4.8
/** Grid in seconds for the playhead and for moves, measured in BandLab: a bar, a beat (from zoom .25), half a beat (.5), a quarter (2), an eighth (4).
 *  `beat` in seconds, `beats` in a bar, `px` per second. */
export const grid = (beat: number, beats: number, px: number) => {
  const wide = beat * px
  // Zoom 1 is the zoom of a new song. There the grid is one beat.
  return wide < LINE ? beat * beats : wide < 9.9 || Math.abs(wide - 20) < .01 ? beat : wide < 40 ? beat / 2 : wide < 80 ? beat / 4 : beat / 8
}
