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

/** Where the picture of a film stands in a box, whole and in the middle: a film from another app can be wide or square.
 *  The place of a text or sticker counts in parts of this picture, so it is the same place in the video. */
export function inside(film: Pick<Film, 'width' | 'height'>, box: { x: number; y: number; w: number; h: number }) {
  const scale = Math.min(box.w / film.width, box.h / film.height), w = film.width * scale, h = film.height * scale
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

/** What the film must do to stay with the sound, or null = it is right. `at`: where the film is, `heard`: the place of the sound that the person hears (s). */
export function follow(at: number, heard: number, cutMs: number): { seek: number } | { rate: number } | null {
  const aim = Math.max(0, heard + cutMs / 1000), off = aim - at
  if (Math.abs(off) > .25) return { seek: aim }
  if (Math.abs(off) < .015) return null
  return { rate: 1 + Math.max(-.1, Math.min(.1, off)) }
}

/** `follow` for a player in which a jump takes time. The sound goes on in that time, so a slow phone would jump again and again
 *  and never play: each jump aims ahead by the time of the jump before it. Call it only when no jump is in progress; `now` in s. */
export function chase(cutMs: number) {
  let asked: number | null = null, lead = 0
  return (at: number, heard: number, now: number): ReturnType<typeof follow> => {
    if (asked !== null) { lead = Math.min(2, now - asked); asked = null }
    const todo = follow(at, heard, cutMs)
    if (!todo || !('seek' in todo)) return todo
    asked = now
    return { seek: todo.seek + lead }
  }
}
