// Names of tracks and songs from file names, and the fader and pan of a measured level. Test: node web/packs/move/names.test.ts
export const last = (path: string) => path.split(/[/\\]/).pop()!
export const bare = (name: string) => last(name).replace(/\.[^.\s]{1,5}$/, '').trim()
export const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '')
export const DRUMS = /drum|beat|perc|kick|snare|hat|clap|cymbal/i
const letters = (s: string) => /\p{L}/u.test(s)

/** "My Song (stems) (1).zip" is the song "My Song". */
export const songName = (zip: string) => bare(zip).replace(/_+/g, ' ').replace(/\s*\(\d+\)$/, '').replace(/[\s\-–]*\(?\b(all ?)?(stems?|tracks|multi ?tracks?)\)?$/i, '').trim()

/** Names without the part that all of them share: "My Song - Vocals", "My_Song_Bass" in the ZIP "My Song". `song`: the shared part. */
export function shortNames(names: string[], song = ''): { names: string[]; song: string } {
  let out = names.map(n => n.trim()), found = ''
  // The finished song has the plain name of the song, without a track name.
  const some = out.filter(n => !(song && plain(n) === plain(song)) && !(out.length > 2 && out.every(x => x.startsWith(n)))), one = some[0] ?? ''
  if (some.length > 1) {
    let n = 0
    while (n < one.length && some.every(x => x[n] === one[n])) n++
    // The shared part ends at " - ". Another sign counts only after the name of the song.
    const dash = one.slice(0, n).lastIndexOf(' - ')
    let end = dash > 0 ? dash + 3 : 0
    if (!end && song) for (let k = n; k > 1 && !end; k--) if (/[\s_\-.]/.test(one[k - 1]) && plain(one.slice(0, k)) === plain(song)) end = k
    const head = one.slice(0, end), next = out.map(x => head && x.startsWith(head) ? x.slice(end).trim() : x)
    if (end && next.every(letters)) { out = next; found = head.replace(/[\s_\-.]+$/, '').trim() }
  }
  // "01 Bass", "2_Drums", "3. Lead": numbers of the list, when every track has one.
  const number = /^\d{1,3}\s*[-_. )]+\s*(?=\p{L})/u
  if (some.length > 1 && some.every((_, i) => number.test(out[names.map(x => x.trim()).indexOf(some[i])]))) out = out.map(x => x.replace(number, ''))
  return { names: out.map(x => x.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || 'Track'), song: found }
}
/** "Song 92 BPM - Bass" has 92 beats per minute. */
export const tempoIn = (name: string) => { const n = Number(/(?:^|\D)(\d{2,3})(?:[.,]\d+)?[\s_-]?bpm/i.exec(name)?.[1]); return n >= 40 && n <= 240 ? n : 0 }

const VOL0 = 10 ** (-6 / 40), MAX = 10 ** (6 / 20)
/** Fader and pan knob for the left and right level of a track in the finished song. What the fader cannot give stays as `gain` (dB). */
export function level([l, r]: [number, number]): { vol: number; pan: number; gain: number } {
  const top = Math.max(l, r)
  if (top < 1e-4) return { vol: 0, pan: .5, gain: 0 }
  if (Math.abs(l - 1) < .02 && Math.abs(r - 1) < .02) return { vol: VOL0, pan: .5, gain: 0 }
  const near = Math.abs(l - r) < .01 * top
  return { vol: Math.sqrt(Math.min(top, MAX) / MAX), pan: near ? .5 : l >= r ? r / top / 2 : 1 - l / top / 2, gain: top > MAX ? 20 * Math.log10(top / MAX) : 0 }
}
