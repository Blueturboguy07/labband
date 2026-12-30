// Small rules without a screen and without sound, so that packs/move/names.test.ts can test them.

/** No sound comes from this track: it is muted, or another track is solo. */
export const silent = (t: { muted: boolean; solo: boolean }, tracks: { solo: boolean }[]) => t.muted || !t.solo && tracks.some(x => x.solo)

/** A copy keeps everything of its track (also mute and solo). It goes under the selected track. */
export function withCopy<T extends { id: string; name: string }>(tracks: T[], id: string, selected: string | null, own: Partial<T>): T[] {
  const t = tracks.find(x => x.id === id), k = tracks.findIndex(x => x.id === (tracks.some(y => y.id === selected) ? selected : id)) + 1
  return t ? [...tracks.slice(0, k), { ...t, name: `${t.name} Copy`, ...own }, ...tracks.slice(k)] : tracks
}

/** The card after a swipe. `x` = the place of the row in cards, `from` = the card before the swipe, `dx` = the way of the finger, `speed` in px per ms (below 0 = to the left), `w` = the width of the row.
 *  A fast swipe of 25 px or more goes one card on, a slow one only when the finger moved over half of a card (a card is 32 px smaller than the row, and the row follows after 8 px). One swipe never goes over a card. */
export const cardAfter = (x: number, from: number, dx: number, speed: number, count: number, w: number) => {
  const half = (w - 32) / 2 / w - 8 / w, fast = Math.abs(speed) > .4 && Math.abs(dx) >= 25
  const to = fast ? speed < 0 ? Math.floor(x) + 1 : Math.ceil(x) - 1 : x > from + half ? from + 1 : x < from - half ? from - 1 : from
  return Math.max(0, Math.min(count - 1, from + 1, Math.max(from - 1, to)))
}

/** A place of the finger: time in ms, x, y. */
export type Spot = [t: number, x: number, y: number]
/** The speed of the finger at its end, in px per ms, over the last 90 ms. It is 0 when the finger stood still for 60 ms before it went up. */
export function speedOf(path: Spot[], up: Spot): [number, number] {
  // When the finger came to its last place. A finger that goes up often moves 1 or 2 px.
  let there = up[0]
  for (let i = path.length - 1; i >= 0 && Math.hypot(path[i][1] - up[1], path[i][2] - up[2]) <= 2; i--) there = path[i][0]
  if (up[0] - there > 60) return [0, 0]
  let k = path.length - 1
  while (k > 0 && up[0] - path[k][0] < 90) k--
  const [t, x, y] = path[k], [nt, nx, ny] = path[k + 1] ?? up
  // A phone gives a place each 4 to 16 ms while the finger moves. So after a longer time without one, the finger rested and began to move just before the next place.
  // A busy phone can also give one place for a whole swipe. No finger is much faster than 2 px per ms, so a long step gets the time that it needs.
  const from = nt - t > 60 ? Math.max(t, nt - Math.max(16, Math.hypot(nx - x, ny - y) / 2)) : t
  return [(up[1] - x) / Math.max(8, up[0] - from), (up[2] - y) / Math.max(8, up[0] - from)]
}

/** The name for "Save as": "My preset" for an own chain, "NAME (1)" for a copy of a preset. A name that is in use gets the next number. */
export function presetName(name: string | null, used: string[]) {
  if (!name && !used.includes('My preset')) return 'My preset'
  const [, root, last] = (name ?? 'My preset').match(/^(.*?)(?: \((\d+)\))?$/)!
  for (let n = Number(last ?? 0) + 1; ; n++) { const next = `${root.slice(0, 44)} (${n})`; if (!used.includes(next)) return next }
}

/** The name that an own preset gets: a name that another own preset has gets a number, so that no preset is lost. */
export const freeName = (name: string, used: string[]) => used.includes(name) ? presetName(name, used) : name

/** Order of a search: the exact name, names with the word, names with the letters, then finds in the other texts from A to Z. */
export function ranked<T>(q: string, list: T[], name: (x: T) => string, ...texts: ((x: T) => string)[]): T[] {
  const word = new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`)
  const rank = (x: T) => { const n = name(x).toLowerCase(); return n === q ? 0 : word.test(n) ? 1 : n.includes(q) ? 2 : texts.some(t => t(x).toLowerCase().includes(q)) ? 3 : 4 }
  return list.map(x => [rank(x), x] as const).filter(([r]) => r < 4).sort((a, b) => a[0] - b[0] || (a[0] === 3 ? name(a[1]).localeCompare(name(b[1])) : 0)).map(([, x]) => x)
}

// Tap Tempo adds the time of a tap (ms) to `taps`. It gives the new tempo, or 0 when this tap changes nothing.
const tempoOf = (ms: number) => Math.min(240, Math.max(40, Math.round(60000 / ms)))
/** In a project the number changes only at each fourth tap: from 3 pauses, then from the 4 pauses since the last change. After more than 3 s the count starts again. */
export function tapFour(taps: number[], now: number) {
  if (now - taps[taps.length - 1] > 3000) taps.length = 0
  taps.push(now)
  const last = taps.slice(-5)
  return taps.length % 4 ? 0 : tempoOf((now - last[0]) / (last.length - 1))
}
/** In the Metronome tool it changes at each tap from the third on: from the last 2 pauses. After 2 s the count starts again. */
export function tapThree(taps: number[], now: number) {
  if (now - taps[taps.length - 1] > 2000) taps.length = 0
  taps.push(now)
  return taps.length < 3 ? 0 : tempoOf((now - taps[taps.length - 3]) / 2)
}

/** Where the button "return to start" goes, as in BandLab: to the start mark, then to 0:00. `mark`: where Play was pressed last. `line`: the grid in seconds with Snap, else 0.
 *  While the song plays, the second tap counts only when it comes within 0.4 s (`since`, ms). */
export const rewindTo = (mark: number, line: number, playing: boolean, now: number, since: number) => {
  const to = line ? Math.round(mark / line) * line : mark
  return (playing ? since < 400 : Math.abs(now - to) < .01) ? 0 : to
}
/** Where the play line stands `long` seconds after `start`. With the loop on, it goes back to the start of the loop at each end of it. */
export const lineAfter = (start: number, long: number, loop: [from: number, to: number] | null) => {
  const at = start + long
  return loop && start < loop[1] && at > loop[1] ? loop[0] + (at - loop[1]) % (loop[1] - loop[0]) : at
}
/** The regions that a box touches. `high`: the lane of a track, `size`: the lane with its takes. The box goes from one corner to the other, in seconds and in px of the list. */
export function touched(tracks: { high: number; size: number; regions: { id: string; from: number; to: number }[] }[], s: [number, number], y: [number, number]) {
  const [from, to] = [Math.min(...s), Math.max(...s)], [top, end] = [Math.min(...y), Math.max(...y)]
  let row = 0
  return tracks.flatMap(t => {
    const at = row
    row += t.size
    return at < end && at + t.high > top ? t.regions.filter(r => r.from < to && r.to > from).map(r => r.id) : []
  })
}
/** So near to the edge of the lanes (px), a finger that holds something scrolls the song: -1 = back, 1 = on. */
export const EDGE = 28
export const edgeWay = (x: number, left: number, right: number) => x < left + EDGE ? -1 : x > right - EDGE ? 1 : 0
/** The new place (in bars) of one end of the cycle band, 0 = its start. With Snap it goes in beats. The band stays one beat long. */
export function bandEnd([from, to]: [number, number], end: 0 | 1, at: number, beats: number, snap: boolean) {
  const x = snap ? Math.round(at * beats) / beats : at
  return end ? Math.max(from + 1 / beats, x) : Math.max(0, Math.min(to - 1 / beats, x))
}
/** Fader position (0..1) to dB: 0 dB at .708, +6 dB at the right end, silence at the left end. */
export const faderDb = (t: number) => t <= .0005 ? -Infinity : 6 + 40 * Math.log10(t)
export const dbText = (db: number, plus = true) => db === -Infinity ? '-∞ dB' : `${plus && db > .049 ? '+' : ''}${(Math.abs(db) < .05 ? 0 : db).toFixed(1)} dB`
/** The Gain slider of a region, like in the reference: silence at the left end, 0 dB in the middle, +24 dB at the right end. Silence is kept as -200 dB, because a saved song has no -∞. */
export const gainAt = (place: number) => { const db = 24 * Math.log2(2 * place); return db < -96 ? -200 : Math.round(db * 10) / 10 }
export const gainPlace = (db: number) => db <= -200 ? 0 : Math.min(1, 2 ** (db / 24) / 2)
export const gainText = (db: number) => db <= -200 ? '-∞ dB' : `${db < 0 ? '' : '+'}${db.toFixed(1)} dB`
/** The level of the master, like in the reference: the green part is as long as the sound is high, and 0 dB is its end. `ms`: time since the sound was over 0 dB. The red part stays on for 300 ms and goes out in 200 ms. */
export const meterOf = (v: number, ms: number) => ({ green: Math.min(1, v), red: Math.min(1, Math.max(0, (500 - ms) / 200)) })
/** The four bars of Clean Limiter, like in the reference: left and right before it, left and right behind it. A bar is the loudness on 60 dB, and behind it the top is -4 dB.
 *  Over the top the bar is red for 1.5 s, and again while the sound stays there. `over` keeps the two moments when that began. */
export const limiterBars = (db: number[] | null, over: number[], now: number) => [0, 1, 2, 3].map(k => {
  const v = db ? 1 + (db[k] + (k > 1 ? 4 : 0)) / 60 : 0, red = () => k > 1 && now < over[k - 2] + 1500
  if (k > 1 && v > 1 && !red()) over[k - 2] = now
  return { high: Math.min(1, Math.max(0, v)), red: red() }
})
/** The new place of card `i` when a finger holds it `dy` px away from its place: its middle passed the border of the next cards. */
export function placeOf(rows: number[], i: number, dy: number) {
  const top = (k: number) => rows.slice(0, k).reduce((a, h) => a + h, 0), middle = top(i) + rows[i] / 2 + dy
  return i + rows.filter((_, k) => k > i && top(k) < middle).length - rows.filter((_, k) => k < i && top(k + 1) > middle).length
}
export const panText = (pan: number) => Math.abs(pan - .5) < .005 ? 'C' : `${Math.round(Math.abs(pan - .5) * 200)}% ${pan < .5 ? 'L' : 'R'}`
/** The points that have room for their value: each label is 52 px wide. `first` (the chosen point) always has its label. */
export function labelsOf(xs: number[], first = -1, room = 52) {
  const out: number[] = first in xs ? [first] : []
  xs.forEach((x, k) => { if (out.every(o => Math.abs(xs[o] - x) >= room)) out.push(k) })
  return out.sort((a, b) => a - b)
}
/** What an automation point does: "+3.4 dB", "72% R", "Center". */
export const pointText = (k: 'volume' | 'pan', v: number) => k === 'volume' ? dbText(faderDb(v)) : Math.abs(v - .5) < .005 ? 'Center' : panText(v)

/** A slider with two handles: the nearest one goes as far as the finger, less the first px that make it a drag. When both stand on one place, the direction decides. All numbers are parts of the line. */
export function dragPair([a, b]: number[], finger: number, by: number, slop: number): number[] {
  const far = Math.abs(finger - b) - Math.abs(finger - a), go = by - Math.sign(by) * Math.min(slop, Math.abs(by))
  return far < 0 || far === 0 && by > 0 ? [a, Math.min(1, Math.max(a, b + go))] : [Math.min(b, Math.max(0, a + go)), b]
}
