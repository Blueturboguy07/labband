// Picture and sound of a Video Mix on one time. The rules are in contracts/CONNECTOR.md, "The clock". No imports: a test runs this file alone.

/** A film without sound. The web side does not read the file: `Camera` gives it and takes it back. */
export type Film = {
  path: string
  /** Length of the picture. */
  seconds: number
  /** The clock (ms) when the camera saw the first picture. null = an imported film. */
  firstMs: number | null
  /** As a person sees it, after the turn. */
  width: number; height: number
}

/** The place in the film (ms) that belongs to the first sample of the sound. Under 0: the film begins later than the sound.
 *  `marked`: the clock of `Camera.mark`, for a phone that does not know when its microphone heard the take. */
export function cut(film: Film, take: { firstMs?: number | null }, marked = 0, delayMs = 0): number {
  if (film.firstMs === null) return 0
  return (take.firstMs ?? marked + delayMs) - film.firstMs
}

/** What the film must do to stay with the sound, or null = it is right. `at`: where the film is, `heard`: the place of the sound that the person hears (s). */
export function follow(at: number, heard: number, cutMs: number): { seek: number } | { rate: number } | null {
  const aim = Math.max(0, heard + cutMs / 1000), off = aim - at
  if (Math.abs(off) > .25) return { seek: aim }
  if (Math.abs(off) < .015) return null
  return { rate: 1 + Math.max(-.1, Math.min(.1, off)) }
}
