// Names of tracks and songs from file names, and the fader and pan of a measured level. Test: node web/packs/move/names.test.ts
export const last = (path: string) => path.split(/[/\\]/).pop()!
/** The BandLab app adds the time of the export: "2-Bass 2026-12-25 05_55.m4a", and to the finished song a number: "Artist - Song - 1798166547734 2026-12-24 18_42.m4a". */
const TIME = /\s\d{4}-\d\d-\d\d[ _T]\d\d[_:.-]\d\d([_:.-]\d\d)?(\s*\(\d+\))?$/, DONE = /^.+? - (.+) - \d{10,16}$/
const raw = (name: string) => last(name).replace(/\.[^.\s]{1,5}$/, '').replace(TIME, '').trim()
/** The name of a finished song of the BandLab app, or ''. */
export const doneSong = (name: string) => DONE.exec(raw(name))?.[1] ?? ''
export const bare = (name: string) => doneSong(name) || raw(name)
export const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '')
export const DRUMS = /drum|beat|perc|kick|snare|hat|clap|cymbal/i
const letters = (s: string) => /\p{L}/u.test(s)

/** "My Song (stems) (1).zip" is the song "My Song". */
export const songName = (zip: string) => bare(zip).replace(/_+/g, ' ').replace(/\s*\(\d+\)$/, '').replace(/[\s\-–]*\(?\b(all ?)?(stems?|tracks|multi ?tracks?)\)?$/i, '').trim()

/** Words of a folder with a part of one song: "Lead Vocals", "Drums 2", "Final Mix". */
const PART = /^(\d+|leads?|back(ing|up|ground)?|main|final|full|acoustic|electric|drums?|kicks?|snares?|(hi)?hats?|claps?|cymbals?|perc(ussion)?|beats?|loops?|samples?|sampler|looper|machine|bass|808s?|guitars?|piano|keys|keyboards?|synths?|pads?|strings?|brass|horns?|sax|choir|vocals?|vox|voices?|verse|chorus|ad|libs?|adlibs?|harmon(y|ies)|doubles?|s?fx|effects?|instruments?|instrumentals?|music|audio|midi|wavs?|mp3s?|m4a|stems?|(multi)?tracks?|mix(es|down)?|master(s|ed)?|files?|exports?|bounces?|takes?|recordings?|voz|voces|vozes|bater[ií]a|bajo|baixo|guitarras?|teclados?|percus[a-zãóõ]+|coros?|pistas?|faixas?|mezcla|mixagem)$/i
/** The song of each file in a ZIP: its folder, when the ZIP has one folder for each song. '' = all files are one song. */
export function songFolders(paths: string[]): string[] {
  const of = (p: string) => p.split(/[/\\]/).slice(0, -1).join('/'), all = paths.map(of), alone = all.filter(d => d && all.indexOf(d) === all.lastIndexOf(d))
  // "Rain/Rain.wav" is the finished song of "Rain/Stems".
  const home = all.map(d => alone.find(x => d.startsWith(`${x}/`)) ?? d), songs = [...new Set(home)]
  // One file alone in its folder is a song with one track, but not in the folder "Drums".
  const song = (d: string) => home.filter(h => h === d).length > 1 || !!d && !last(d).split(/[^\p{L}\p{N}]+/u).filter(Boolean).every(w => PART.test(w))
  return songs.length > 1 && songs.every(song) ? home : paths.map(() => '')
}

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
  // A file name has no "/", but the first track of BandLab has one.
  return { names: out.map(x => x.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^Voice Audio(?= \d+$|$)/, 'Voice/Audio') || 'Track'), song: found }
}
/** The phone app of BandLab writes the number of the track first: "2-Bass". Gives the numbers, or null for other files. The finished song has no number (0). */
const FIRST = /^([1-9]\d?)-(?=\S)/
export function numbers(names: string[]): number[] | null {
  const n = names.map(x => Number(FIRST.exec(x)?.[1] ?? 0)), without = n.filter(x => !x).length
  return n.length > without && without <= (n.length > 2 ? 1 : 0) ? n : null
}
export const unnumbered = (name: string) => name.replace(FIRST, '')
/** The sound track that each MIDI track belongs to (by name), or -1. The second "Drums" goes to the second "Drums". */
export function pairs(sounds: string[], notes: string[]): number[] {
  const all = sounds.map(plain), used: Record<string, number> = {}
  return notes.map(plain).map(n => { const at = all.flatMap((x, i) => x === n ? [i] : []); used[n] = (used[n] ?? -1) + 1; return at[Math.min(used[n], at.length - 1)] ?? -1 })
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
