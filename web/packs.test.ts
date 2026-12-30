// Sounds and beats: a pack holds real sounds, a list has a true order, every genre tile has beats, and no old clip gets another name.
import { strict as is } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ PACKS, BEAT_PACKS, packOf, count, madeFor, order, shuffle, topBeats }, { SAMPLES }, { BEATS, libClip, exampleOf }, { shelf }] = await Promise.all(['/packs/beats/packs.ts', '/packs/beats/samples.ts', '/packs/beats/library.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))
const page = readFileSync(`${import.meta.dirname}/packs/beats/browse.tsx`, 'utf8'), names = SAMPLES.map((s: { n: string }) => s.n)
type Pack = { name: string; by: 'genre' | 'inst' | 'char'; tags: string[]; list: string[] }

// The clip name makes the sound, so the names of version 0.1.22 must stay. Two beats played only drums until 0.1.24: a new clip of them says "full", and an old one keeps its sound.
is.deepEqual(BEATS.slice(0, 11).map((b: [string]) => libClip(b[0], 8, { tempo: 100 })), ['Daybreak|8|100||Hip Hop|full', 'Lantern|8|100||Hip Hop', 'Rooks|8|100||Trap', 'Rooftops|8|100||R&B & Soul|full', 'Basilica|8|100||Trap', 'If You Stay|8|100||R&B & Soul', 'Rosewater|8|100||Trap', 'Say It Twice|8|100||Dance & EDM', 'Turning Back|8|100||Rock', 'Like Coming Home Again|8|100||Pop', 'Small Hours|8|100||Lofi'].map(c => `lib:${c}`))
is.equal(exampleOf('hero'), 'lib:Rooftops|8|85||R&B & Soul|full')
// The core looks for words like "top" in the name of a loop and then plays only that part. A beat with such a word needs "full".
const core = readFileSync(`${import.meta.dirname}/../native/core/src/loops.rs`, 'utf8').split('let v = rng.below(3);')[1].split('s.beat(v)')[0], words: string[] = [...core.matchAll(/"([^"]+)"/g)].map(m => m[1]).filter(w => w === w.toLowerCase())
is.ok(words.includes('top') && words.includes('break') && words.length > 30, 'the words of the core')
for (const [n] of BEATS) is.equal(libClip(n, 8).endsWith('|full'), words.some(w => n.toLowerCase().includes(w)), `${n} plays all its parts`)
is.equal(names.length, 114)

for (const p of PACKS as Pack[]) {
  is.ok(p.list.length > 3, `${p.name} has sounds`)
  is.ok(p.list.every(n => names.includes(n)) && new Set(p.list).size === p.list.length, `${p.name}: sounds of the app, each one time`)
  for (const t of p.tags) is.ok(SAMPLES.some((s: Record<string, string>) => s[p.by] === t && p.list.includes(s.n)), `${p.name} has ${t}`)
}
is.equal(new Set(PACKS.map((p: Pack) => p.name)).size, PACKS.length)
for (const n of names) { is.ok(packOf(n)?.list.includes(n), `${n} has its pack`); is.equal(PACKS.filter((p: Pack) => p.by === 'genre' && p.list.includes(n)).length, 1) }

// Instruments: each one stands in one group, and the knobs of the plain waves start where the core has only the wave.
const [{ GROUPS }, { DIALS, keysData }, { specOf }, { emptyProject, track }] = await Promise.all(['/packs/beats/library.ts', '/packs/beats/song.ts', '/spec.ts', '/store.ts'].map(f => vite.ssrLoadModule(f)))
const all = GROUPS.flatMap((g: [string, string[]]) => g[1]), waves = ['Sine', 'Triangle', 'Square', 'Saw'], plain = /PLAIN: \[f32; 5\] = \[(.*?)\]/.exec(readFileSync(`${import.meta.dirname}/../native/core/src/synth.rs`, 'utf8'))![1].split(',').map(Number)
is.equal(new Set(all).size, all.length, 'no instrument stands two times')
is.deepEqual(GROUPS.find((g: string[]) => g[0] === 'Synth')[1].slice(0, 4), waves)
for (const w of waves) {
  is.deepEqual(DIALS[w].map((d: [string, number]) => d[1]), plain, `${w}: the start of the knobs`)
  is.deepEqual(specOf({ ...emptyProject, tracks: [track('t', w, 1, [], { kind: 'instrument', data: { ...keysData(w), dials: [.5, .1, 0, .2, .3] } })] }).tracks[0].sound, { k: 'keys', inst: w, dials: [.5, .1, 0, .2, .3] }, `${w}: all five knobs go to the core`)
  is.equal(exampleOf(w), `play:keys|${w}|||${plain}`)
}

// The words of the page.
for (const w of ['NEW<', '>New<', 'Popular', 'Claimed', 'Downloaded', 'Free sounds', 'Fresh sounds', 'Monday', 'SATIN', 'Satin', '"cloud" s={15}', '5 beats', 'Trending', 'Studio Picks', 'Creator Kits', 'Recent Releases']) is.ok(!page.includes(w), `the page does not say ${w}`)

// The order of a list.
const by = (o: string) => order(['b', 'c', 'a'], o, (x: string) => [x])
is.deepEqual([by('Name'), by('Newest'), by('Most used')], [['a', 'b', 'c'], ['a', 'c', 'b'], ['a', 'b', 'c']])
count('c'); count('c'); count('b')
is.deepEqual([by('Most used'), shelf.get().extra.uses], [['c', 'b', 'a'], { c: 2, b: 1 }])
is.deepEqual(order([['x', 'a'], ['y', 'c'], ['z', 'b']], 'Most used', (x: string[]) => x).map((x: string[]) => x[0]), ['y', 'z', 'x'], 'a pack counts the uses of its sounds')
const some = () => order(names, 'Random', (x: string) => [x]).join(), first = some()
is.equal(some(), first, 'the order stays while the page is open'); is.notEqual(first, names.join()); shuffle(); is.notEqual(some(), first)
is.deepEqual(first.split(',').sort(), [...names].sort())

// "Made For You" knows the genres of the songs of this person and the sounds in them. Nothing known = no row.
const made = (...songs: (string | undefined)[]) => madeFor(songs).map((p: Pack) => p.name)
is.deepEqual([made(), made('Other', undefined, 'Classical')], [[], []])
is.deepEqual(made('Hip Hop'), ['Block Party']); is.deepEqual(made('R&B & Soul', 'Lo–fi', 'Lo–fi'), ['Quiet Hours', 'Soul & Groove'], 'the most used genre stands first')
is.deepEqual([made('Dance & EDM'), made('Afro'), made('K–Pop')], [['Circuit Board'], ['Night Heat'], ['Pop Colors']], 'the names of the genres differ a little')
{
  const metal = SAMPLES.find((s: { genre: string }) => s.genre === 'Metal').n, old = shelf.get().extra
  count(metal); count(metal); count('Rooks'); is.deepEqual(made('Pop'), ['Distortion Room', 'Pop Colors', 'Trap & Drill'], 'sounds in songs count')
  shelf.set({ extra: old })
}

// Beats.
is.deepEqual(topBeats(), [])
count('Rooks'); count('Lantern'); count('Rooks'); is.deepEqual(topBeats().map((b: [string]) => b[0]), ['Rooks', 'Lantern'])
const tiles = /TILES = (\[.*?\])/.exec(page)
is.ok(tiles, 'the genre tiles')
for (const g of eval(tiles![1])) is.ok(BEATS.some((b: string[]) => b[1] === g), `${g} has beats`)
is.deepEqual(BEAT_PACKS.map((p: Pack) => p.list.length > 1), BEAT_PACKS.map(() => true)); is.equal(BEAT_PACKS[0].list.length, 5)
// A beat in an empty song plays in its own tempo and is 8 bars long: the tempo of the song must not stretch it. One Undo takes back both.
const [{ addSound }, { project, ui, undo }] = await Promise.all(['/packs/beats/browse.tsx', '/store.ts'].map(f => vite.ssrLoadModule(f)))
ui.set({ screen: 'studio' })
addSound('Daybreak', 8, 91)
const region = () => project.get().tracks[0].regions[0]
is.deepEqual([project.get().tempo, region().dur, region().speed], [91, 8 * 240 / 91, undefined], 'a beat in an empty song')
is.equal(region().clip, exampleOf('Daybreak'), 'the song gets the sound that the page plays')
undo(); is.deepEqual([project.get().tempo, project.get().tracks.length], [120, 0], 'one Undo')
await vite.close()
console.log('packs ok')
