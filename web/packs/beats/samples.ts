// The sample list with its tags. The core makes each sound from its name (native/core/src/loops.rs), so a name says what is in it.
export type Sample = { n: string; loop: boolean; inst: string; char: string; genre: string; bpm: number; key: string }

export const INSTRUMENTS = ['808s', 'Arp', 'Bass', 'Bass Guitar', 'Bells', 'Brass', 'Choir', 'Clap', 'Cymbal', 'Drums', 'Electric Guitar', 'Electric Piano', 'Flute', 'FX', 'Guitar', 'Harp', 'Hi-Hat', 'Keys', 'Kick', 'Marimba', 'Melody', 'Organ', 'Pad', 'Percussion', 'Piano', 'Pluck', 'Rim', 'Sax', 'Snare', 'Strings', 'Synth', 'Top Loop', 'Trumpet', 'Vocal']
export const CHARACTERS = ['Acoustic', 'Bright', 'Chill', 'Chord', 'Clean', 'Dark', 'Distorted', 'Dreamy', 'Dry', 'Groovy', 'Hard', 'Vintage', 'Warm']
export const GENRES = ['Afrobeats', 'Blues', 'Bollywood', 'Boom Bap', 'Chillwave', 'Cinematic', 'Country', 'Dancehall', 'Disco', 'DnB', 'Drill', 'Dubstep', 'EDM', 'Electronic', 'Folk', 'Funk', 'Hip Hop', 'House', 'Indie', 'Jazz', 'K-Pop', 'Latin', 'Lofi', 'Metal', 'Pop', 'Reggae', 'R&B', 'Rock', 'Techno', 'Trap']
const TEMPO: Record<string, number> = { Afrobeats: 104, Blues: 88, Bollywood: 112, 'Boom Bap': 90, Chillwave: 96, Cinematic: 80, Country: 108, Dancehall: 98, Disco: 118, DnB: 174, Drill: 142, Dubstep: 140, EDM: 128, Electronic: 124, Folk: 100, Funk: 106, 'Hip Hop': 92, House: 124, Indie: 116, Jazz: 110, 'K-Pop': 122, Latin: 96, Lofi: 82, Metal: 150, Pop: 114, Reggae: 74, 'R&B': 84, Rock: 126, Techno: 132, Trap: 144 }
const ONE = new Set(['808s', 'Clap', 'Cymbal', 'Hi-Hat', 'Kick', 'Rim', 'Snare']), DRY = new Set([...ONE, 'Drums', 'FX', 'Percussion', 'Top Loop'])
const NOTES = ['Am', 'C', 'F#m', 'G', 'Em', 'D', 'Bm', 'F', 'Dm', 'A', 'Gm', 'E']

const FIRST: Sample[] = ([
  ['DreamPop_Kick_OneShot_01', 'Kick', 'Dreamy', 'Pop'], ['kit_hh_8', 'Hi-Hat', 'Dry', 'Hip Hop'], ['Tenor_Sax_Rising_High_Ab', 'Sax', 'Warm', 'Jazz', 0, 'Ab'], ['Found Sound Metallic Hit 02', 'Percussion', 'Hard', 'Cinematic'], ['AT_DRMV1_808_06', '808s', 'Dark', 'Trap'],
  ['Rave_Percussive_155_G', 'Percussion', 'Hard', 'Techno', 155, 'G'], ['Coast_Muted_F#min_Guitar', 'Guitar', 'Clean', 'Indie', 0, 'F#m'], ['LNR_K2L_Pluck_Koto_4bars', 'Pluck', 'Acoustic', 'Lofi'], ['DeepcoreLoop_Bass_04_4bars', 'Bass', 'Dark', 'House'], ['Sick Synth FX 03', 'FX', 'Distorted', 'Electronic'], ['Tape_Chord_Am_90', 'Keys', 'Chord', 'Lofi', 90, 'Am'], ['Break_Full_174', 'Drums', 'Vintage', 'DnB', 174],
] as [string, string, string, string, number?, string?][]).map(([n, inst, char, genre, bpm = 0, key = '']) => ({ n, inst, char, genre, bpm, key, loop: /loop|4bars|Guitar|Chord|Full|_155/i.test(n) }))

/** Three sounds for each instrument. The tags go around, so each genre and character has sounds. */
const more = INSTRUMENTS.flatMap((inst, i) => [0, 1, 2].map((k): Sample => {
  const j = i * 3 + k, genre = GENRES[(j * 7) % 30], loop = !ONE.has(inst), chords = /Keys|Piano|Organ|Guitar/.test(inst) && inst !== 'Bass Guitar'
  const char = chords && k === 1 ? 'Chord' : CHARACTERS.filter(c => c !== 'Chord')[(j * 5 + k) % 12], bpm = loop ? TEMPO[genre] : 0, key = loop && !DRY.has(inst) ? NOTES[(j * 7 + (j >> 3)) % 12] : ''
  return { inst, genre, char, loop, bpm, key, n: [genre.replace(/\W/g, ''), inst.replace(/ /g, ''), char, ...(loop ? [bpm, key, '4bars'] : ['OneShot', String(k + 1).padStart(2, '0')])].filter(Boolean).join('_') }
}))
export const SAMPLES: Sample[] = [...FIRST, ...more]
export const KEYS = [...new Set(SAMPLES.map(s => s.key).filter(Boolean))].sort()
