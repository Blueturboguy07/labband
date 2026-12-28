// The time of picture and sound. From the main folder: node web/film.test.ts
import { strict as is } from 'node:assert'
import { chase, cut, follow, type Film } from './film.ts'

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
for (const slow of [.3, .6, 1.5]) {
  const step = chase(0)
  let film = 0, until = -1, speed = 1, jumps = 0
  for (let t = 0; t < 20; t += 1 / 30) {
    if (t < until) continue
    const todo = step(film, t + 2, t)  // the sound is 2 s ahead at the start, as after a slow load
    speed = todo && 'rate' in todo ? todo.rate : 1
    if (todo && 'seek' in todo) { film = todo.seek; until = t + slow; if (t > 6) jumps++ } else film += speed / 30
  }
  is.equal(jumps, 0, `a jump of ${slow} s: the film still jumps after 6 s`)
}
console.log('film ok on a slow phone')
