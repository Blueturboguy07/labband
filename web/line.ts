// The play line between two reports of the phone. No imports: a test runs this file alone.
/** The newest reports (0.4 s) tell together where the song is, and the line takes this long (ms) to go there. One report alone is wrong by up to 0.1 s: the sound takes its blocks in groups, most of all with a Bluetooth headset.
 *  Before, each report moved the line, and with it all notes: the page shook (report 23d032c7). */
const REPORTS = 12, SOFT = 120
/** Two reports so far away (s) are a new place. One alone can be an old one. */
const FAR = .5
/** A page that was busy gets its reports all at once. Only the newest of them tells where the song is now (ms). */
const BURST = 15

/** From where to where the cycle goes, in seconds. */
export type Loop = [from: number, to: number] | null

export class Line {
  /** Song time (s), and the moment (ms) when the line was there. */
  private at = 0
  private when = 0
  /** Of each report: song time minus the time of the page (s). */
  private offs: number[] = []
  private came = 0
  private far = false
  /** The line begins here: Play, a seek, a new tempo. */
  set(at: number, now: number) { this.at = at; this.when = now; this.offs = Array(REPORTS).fill(at - now / 1000); this.came = 0; this.far = false }
  /** The place at another moment near this one. It moves nothing. */
  place(when: number, loop: Loop) {
    const t = this.at + (when - this.when) / 1000
    return loop && this.at < loop[1] && t >= loop[1] ? loop[0] + (t - loop[1]) % Math.max(.01, loop[1] - loop[0]) : t
  }
  /** The next picture. The line always goes forward: to come nearer to the sound it goes slower or faster. Only the cycle takes it back. */
  go(now: number, loop: Loop) {
    const d = (now - this.when) / 1000
    if (d <= 0) return this.at
    const off = this.offs.reduce((a, b) => a + b, 0) / REPORTS + now / 1000 - this.at - d, was = this.at
    this.at += Math.max(d * .1, Math.min(d * 4, d + off * (1 - Math.exp(-d * 1000 / SOFT))))
    this.when = now
    if (loop && was < loop[1] && this.at >= loop[1]) {
      const long = Math.max(.01, loop[1] - loop[0]), back = long * (1 + Math.floor((this.at - loop[1]) / long))
      this.at -= back
      this.offs = this.offs.map(o => o - back)
    }
    return this.at
  }
  /** The phone says: the song is at `said`. `at`: the same, in the round of the line. */
  hear(said: number, now: number, loop: Loop) {
    let at = said
    const here = this.at + (now - this.when) / 1000, fresh = now - this.came >= BURST
    this.came = now
    // The sound is behind the end: it missed the end (the person pulled it over the line, or Play began there) and goes on without a cycle.
    const past = !!loop && this.at < loop[1] && at >= loop[1]
    // Near the end of the cycle the line and the sound are in different rounds for a moment.
    if (loop && !past && this.at < loop[1] && at >= loop[0] && here >= loop[0]) { const long = Math.max(.01, loop[1] - loop[0]); at += long * Math.round((here - at) / long) }
    if (past || Math.abs(at - here) > FAR) {
      if (this.far && fresh) return this.set(said, now)
      this.far = true
      return
    }
    this.far = false
    if (fresh) this.offs.shift(); else this.offs.pop()
    this.offs.push(at - now / 1000)
  }
}
