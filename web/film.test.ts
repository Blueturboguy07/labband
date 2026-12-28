// The time of picture and sound. From the main folder: node web/film.test.ts
import { strict as is } from 'node:assert'
import { chase, cut, follow, inside, pilot, type Film, type Player } from './film.ts'

const film: Film = { path: 'f', seconds: 10, firstMs: 50_000, width: 720, height: 1280 }
is.equal(cut(film, { firstMs: 53_120 }), 3120, 'the film starts in the countdown, so its first 3.12 s go away')
is.equal(cut(film, { firstMs: 49_900 }), -100, 'the first picture came 0.1 s after the sound')
is.equal(cut(film, { firstMs: null }, 53_000, 40), 3040, 'a phone that does not know the time: the mark and the delay')
is.equal(cut({ ...film, firstMs: null }, { firstMs: 5 }), 0, 'an imported film starts with its sound')
is.equal(follow(3.12, 0, 3120), null)
is.deepEqual(follow(9, 0, 3120), { seek: 3.12 }, 'the song starts again')
is.deepEqual(follow(0, -1, 0), null, 'nothing is before the film')

// A player that starts 200 ms late and runs 0.5 % slow: after 3 s it is under 40 ms and stays there.
let at = 0, rate = 1, worst = 0
for (let t = 0; t < 30; t += 1 / 30) {
  const now = t < .2 ? 0 : at, todo = follow(now, t, 0)
  rate = todo && 'rate' in todo ? todo.rate : 1
  if (todo && 'seek' in todo) at = todo.seek
  if (t > 3) worst = Math.max(worst, Math.abs(t - at))
  if (t >= .2) at += rate * .995 / 30
}
is.ok(worst < .04, `the film is ${Math.round(worst * 1000)} ms beside the sound`)
console.log(`film ok (at most ${Math.round(worst * 1000)} ms beside the sound)`)

// A slow phone: each jump takes 0.6 s and the sound goes on. The film must play after a few jumps, not jump for ever.
for (const slow of [.3, .6, 1.5, 5]) {
  const step = chase(0)
  let film = 0, until = -1, speed = 1, jumps = 0
  for (let t = 0; t < 20; t += 1 / 30) {
    if (t < until) continue
    const todo = step(film, t + 2, t)  // the sound is 2 s ahead at the start, as after a slow load
    speed = todo && 'rate' in todo ? todo.rate : 1
    if (todo && 'seek' in todo) { film = todo.seek; until = t + slow; if (t > 6 + slow) jumps++ } else film += speed / 30
  }
  is.equal(jumps, 0, `a jump of ${slow} s: the film still jumps after ${6 + slow} s`)
}
console.log('film ok on a slow phone')


// ---- the player of the edit page, on a phone where a jump is slow or never ends ----
/** A `<video>` with the times of a slow phone. `jump`: how long jump number n takes (s). A new place in a jump starts it again, and so does `load`. */
function phone(jump: (n: number) => number, length: number, load = .3) {
  let t = 0, at = 0, to = 0, ends: number | null = null, ready = load, paused = true, rate = 1
  const seen = { jumps: 0, loads: 0, early: 0 }
  const v: Player = {
    get readyState() { return t >= ready ? 4 : 0 }, get seeking() { return ends !== null }, get paused() { return paused },
    get currentTime() { return ends === null ? at : to },
    set currentTime(x) { seen.jumps++; if (t < ready) seen.early++; to = x; ends = t < ready ? Infinity : t + jump(seen.jumps) }, // iOS 16: a jump before the film has its length can hang
    get playbackRate() { return rate }, set playbackRate(x) { rate = x },
    play: async () => { paused = false }, load() { seen.loads++; ready = t + load; at = 0; ends = null; paused = true },
  }
  return { v, seen, now: () => t, at: () => at, step(dt: number) { t += dt; if (ends !== null) { if (t >= ends) { at = to; ends = null } } else if (!paused && t >= ready) at = Math.min(length, at + dt * rate) } }
}
/** The sound goes round and round. How much of the time does the film play at the right place, from second `from` on? */
function plays(jump: (n: number) => number, take: number, { cutMs = 0, from = 30, until = 90, load = .3 } = {}) {
  const film = { path: 'f', seconds: take + cutMs / 1000 + .2, firstMs: null, width: 720, height: 1280 }, p = phone(jump, film.seconds, load), go = pilot(p.v, film, cutMs, take)
  let good = 0, all = 0
  for (; p.now() < until; p.step(1 / 60)) {
    const heard = p.now() % take
    go(heard, p.now())
    if (p.now() < from) continue
    all++
    if (!p.v.seeking && p.v.readyState && !p.v.paused && Math.abs(p.at() - cutMs / 1000 - heard) < .3) good++
  }
  return { part: good / all, ...p.seen }
}
const report: string[] = [], share = (what: string, r: ReturnType<typeof plays>, least: number, jumps: number) => { report.push(`${what} ${Math.round(r.part * 100)} %`); is.ok(r.part >= least, `${what}: the film plays ${Math.round(r.part * 100)} % of the time`); is.ok(r.jumps <= jumps, `${what}: ${r.jumps} jumps in 90 s`); is.equal(r.early, 0, `${what}: a jump before the film has its length`) }
share('a quick phone', plays(() => .08, 10, { cutMs: 2905 }), .95, 14)
share('a film that loads slowly', plays(() => .08, 10, { cutMs: 2905, load: 4 }), .95, 14)
// Each new round needs one jump, so a jump of 5 s costs 5 s of each round.
share('jumps of 2.3 s, take of 10 s', plays(() => 2.3, 10, { cutMs: 2905 }), .7, 14)
share('jumps of 5 s, take of 60 s', plays(() => 5, 60, { cutMs: 2905 }), .85, 6)
share('jumps of 5 s, take of 12 s', plays(() => 5, 12), .5, 12)
// Shorter than the jump: it lands in a later round, at the right place of it, and plays to the end of that round.
share('jumps of 5 s, take of 3 s', plays(() => 5, 3), .14, 20)
share('jumps of 5 s, take of 4 s', plays(() => 5, 4), .3, 20)
share('jumps of 5 s, take of 1.2 s', plays(() => 5, 1.2), .1, 20)
// No jump takes as long as the one before.
share('jumps of 2 to 3 s', plays(n => 2 + n * .37 % 1, 30), .8, 8)
// A jump that never ends: a new one helps, or only a new load. And a player that never comes back gets no endless work.
share('jump 1 hangs', plays(n => n === 1 ? Infinity : .1, 30), .95, 8)
{ const r = plays(n => n < 3 ? Infinity : .1, 30); share('only a new load helps', r, .95, 8); is.equal(r.loads, 1) }
{ const r = plays(() => Infinity, 30, { until: 600 }); is.ok(r.jumps < 10 && r.loads < 5, `a dead player: ${r.jumps} jumps and ${r.loads} loads in 10 min`) }
console.log(`film ok: ${report.join(', ')}`)

// ---- a film of another app in the box of the edit page ----
const box = { x: 0, y: 0, w: 402, h: 714 }, stands = (width: number, height: number, b = box) => { const p = inside({ width, height }, b); return [p.x, p.y, p.w, p.h].map(v => Math.round(v * 100) / 100) }
is.deepEqual(stands(1280, 720), [0, 243.94, 402, 226.13], 'a wide film')
is.deepEqual(stands(720, 720), [0, 156, 402, 402], 'a square film')
is.deepEqual(stands(720, 1280, { x: 8, y: 0, w: 720, h: 1280 }), [8, 0, 720, 1280])
