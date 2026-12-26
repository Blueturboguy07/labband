// Small rules without a screen and without sound, so that packs/move/names.test.ts can test them.

/** No sound comes from this track: it is muted, or another track is solo. */
export const silent = (t: { muted: boolean; solo: boolean }, tracks: { solo: boolean }[]) => t.muted || !t.solo && tracks.some(x => x.solo)

/** A copy keeps everything of its track (also mute and solo). It goes under the selected track. */
export function withCopy<T extends { id: string; name: string }>(tracks: T[], id: string, selected: string | null, own: Partial<T>): T[] {
  const t = tracks.find(x => x.id === id), k = tracks.findIndex(x => x.id === (tracks.some(y => y.id === selected) ? selected : id)) + 1
  return t ? [...tracks.slice(0, k), { ...t, name: `${t.name} Copy`, ...own }, ...tracks.slice(k)] : tracks
}

/** The card after a swipe. `x` = the place of the row in cards, `from` = the card before the swipe, `speed` in px per ms (below 0 = to the left).
 *  A fast swipe goes one card on, a slow one goes to the nearest card. One swipe never goes over a card. */
export const cardAfter = (x: number, from: number, speed: number, count: number) => {
  const to = Math.abs(speed) > .4 ? speed < 0 ? Math.floor(x) + 1 : Math.ceil(x) - 1 : Math.round(x)
  return Math.max(0, Math.min(count - 1, from + 1, Math.max(from - 1, to)))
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
