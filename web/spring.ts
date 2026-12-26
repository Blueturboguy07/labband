/** How the mixer moves: a spring without a bounce, like the reference (measured points: packs/move/names.test.ts). It has no fixed time, so it goes on with the speed of the finger.
 *  `x` = way to the end in px and `v` = speed in px per ms, both at the start. Gives the way that is left after `t` ms. */
export const spring = (x: number, v: number, t: number) => (x + (v + .02 * x) * t) * Math.exp(-.02 * t)
/** After this time (ms) less than one px is left. */
export const SPRING = 480
