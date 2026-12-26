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
