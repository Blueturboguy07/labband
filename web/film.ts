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

/** What the film must do to stay with the sound, or null = it is right. `at`: where the film is, `heard`: the place of the sound that the person hears (s).
 *  `far`: from here on it jumps, under it runs faster or slower. */
export function follow(at: number, heard: number, cutMs: number, far = .25): { seek: number } | { rate: number } | null {
  const aim = Math.max(0, heard + cutMs / 1000), off = aim - at
  if (Math.abs(off) > far) return { seek: aim }
  if (Math.abs(off) < .015) return null
  return { rate: 1 + Math.max(-.1, Math.min(.1, off)) }
}

/** `follow` for a player in which a jump takes time. The sound goes on in that time, so a slow phone would jump again and again
 *  and never play: each jump aims ahead by the time of the jump before it. Call it only when no jump is in progress; `now` in s.
 *  `seconds`: the sound starts again after so long, so a long jump ends in a later round. */
export function chase(cutMs: number, seconds = Infinity) {
  let asked: number | null = null, lead = 0
  return (at: number, heard: number, now: number): ReturnType<typeof follow> => {
    if (asked !== null) { lead = Math.min(30, now - asked); asked = null }
    // Two slow jumps never take exactly the same time. A quarter of it beside the sound is no reason for one more. A new round always is.
    const todo = follow(at, heard, cutMs, Math.max(.25, Math.min(lead, seconds) / 4))
    if (!todo || !('seek' in todo)) return todo
    asked = now
    return { seek: Math.max(0, (heard + lead) % seconds + cutMs / 1000) }
  }
}

/** A `<video>`, as far as `pilot` needs it. */
export type Player = { currentTime: number; playbackRate: number; readonly seeking: boolean; readonly paused: boolean; readonly readyState: number; play(): Promise<void>; load(): void }

/** Keeps the film of the edit page at the sound. Call the answer for each picture of the screen: `heard` as in `follow`, `now` in s. It changes only the film, never the sound.
 *  `seconds`: length of the take, which plays again and again. */
export function pilot(v: Player, film: Film, cutMs: number, seconds: number) {
  const end = film.seconds - .05
  /** Start of the jump that runs, and how long it may take before the film gets help. */
  let step = chase(cutMs, seconds), since: number | null = null, patience = 2, helped = false
  const jump = (to: number, now: number) => { since = now; v.currentTime = Math.min(to, end) }
  return (heard: number, now: number) => {
    // A jump before the film has its length can hang for ever (iOS 16).
    if (!v.readyState) return
    if (v.seeking) {
      if (since === null) since = now
      if (now - since < patience) return
      // First the same jump again, then the whole film again. Each help waits 3 times longer than the one before: a phone that needs so long gets its time, and a dead player costs nothing.
      patience *= 3
      helped = !helped
      if (!helped) { step = chase(cutMs, seconds); since = null; v.load(); return }
      const again = step(Infinity, heard, now)
      if (again && 'seek' in again) jump(again.seek, now)
      return
    }
    if (since !== null) { patience = Math.max(2, 1.5 * (now - since)); since = null; helped = false }
    // The film can end a moment before the sound: its last picture stays.
    if (heard + cutMs / 1000 > end) return
    const todo = step(v.currentTime, heard, now)
    v.playbackRate = todo && 'rate' in todo ? todo.rate : 1
    if (todo && 'seek' in todo) jump(todo.seek, now)
    if (v.paused) v.play().catch(() => {})
  }
}
