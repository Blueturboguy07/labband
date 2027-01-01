// Retune: one note of a voice moves, and nothing else. The sound itself is measured in native/core/tests/retune.rs.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
console.warn = none
const [{ project }, { pieces }, sound, sung] = await Promise.all(['/store.ts', '/spec.ts', '/engine.ts', '/packs/voice/sung.ts'].map(f => vite.ssrLoadModule(f)))
const region = (more = {}) => ({ id: 'r', start: 0, dur: 10, offset: 0, len: 10, wave: 'silent', clip: 'take-a-1', ...more })
const all = (more = {}) => pieces(project.get(), region(more)).sort((a: any, b: any) => a.at - b.at), near = (x: number) => +x.toFixed(3)
const shape = (l: any[]) => l.map(x => [near(x.at), near(x.dur), near(x.from), x.semis, x.rise, x.fall])

// The parts overlap by 6 ms. The fades of the region stay at its ends, also for a sound that goes backwards.
const tunes = [[4, 5, 1]]
is.deepEqual(shape(all({ tunes, fadeIn: .5, fadeOut: 2 })), [[0, 4.006, 0, 0, .5, .006], [4, 1.006, 4, 1, .006, .006], [5, 5, 5, 0, .006, 2]])
is.deepEqual(shape(all({ tunes, fadeIn: .5, fadeOut: 2, reversed: true })), [[0, 5, 5, 0, .5, .006], [4.994, 1.006, 4, 1, .006, .006], [5.994, 4.006, 0, 0, .006, 2]])
is.ok(all({ tunes, fadeIn: .5 }).every((x: any) => !x.long && !x.wide))
// A fade over a cut belongs to all parts.
for (const reversed of [false, true]) is.deepEqual(all({ tunes, fadeIn: 7, fadeOut: 1, reversed }).map((x: any) => [x.long, x.rise, x.fall]), [[[0, 7, 10, 1], 0, .006], [[0, 7, 10, 1], .006, .006], [[0, 7, 10, 1], .006, 0]])
// The region ends in the moved note: the core makes the whole note, so that the next region goes on in it.
is.deepEqual(all({ tunes, dur: 4.5 }).map((x: any) => x.wide), [undefined, [4, 5]])
is.deepEqual(all({ tunes, dur: 5.5, offset: 4.5 }).map((x: any) => x.wide), [[4, 5], undefined])

// The notes that the core finds: a long take comes in pieces, the one near the playhead first, and no note comes twice.
const asked: any[] = [], voice = Array.from({ length: 80 }, (_, i) => [i, .9, 57 + i % 3 - .23])
sound.engine.notes = async (_: string, [x]: any[]) => { asked.push(x); return voice.filter(n => n[0] + n[1] > x.from && n[0] < x.from + x.dur).map(([at, len, m]) => { const a = Math.max(at, x.from); return [a - x.from + x.at, Math.min(at + len, x.from + x.dur) - a, m, 1] }) }
const long = region({ dur: 80, len: 80, transpose: 2, gain: -9, tunes: [[1, 2, 5]] }) as any
let found: any, near60: any, told = 0
await sung.notesOf('t', [long], 65, (f: any, first: boolean) => { if (first) near60 = f.get('r'); found = f.get('r'); told++ }, () => true)
is.deepEqual([asked.length, told, asked[0].from, found.notes.length, found.from, found.to], [3, 3, 59.5, 80, 0, 80])
is.ok(asked.every(x => !x.semis && x.gain === 0), 'as it was sung: without the moves')
await sung.notesOf('t', [long], 0, none, () => true)
is.equal(asked.length, 3, 'the page knows them when it opens again')
const cuts = sung.known(long, found)
is.deepEqual([cuts.length, cuts[1], near(sung.pitchOf(long, cuts[1], found.notes))], [80, [1, 2, 5], 59.77], 'a block shows how high the note sounds')
// While the core still listens, only blocks with both borders are there. A move keeps the borders of all others open.
is.deepEqual([near60.from, sung.known(long, near60).length, sung.known(long, near60)[0]], [60, 19, [61, 62, 0]])
const one = { ...long, tunes: sung.withCuts(long, [62, 63, 0], ([a, b]: number[]) => [[a, b, -1]]) }
is.deepEqual([one.tunes, sung.known(one, found).length], [[[1, 2, 5], [62, 63, -1]], 80])
is.deepEqual(sung.withCuts(one, [1, 1.5, 5], ([a, b]: number[]) => [[a, b, 0]]), [[1, 2, 0], [62, 63, -1]], 'a region that has only a part of the note')
const back = { ...long, reversed: true }
is.deepEqual([sung.inFile(back, 10), sung.inSong(back, 70), sung.part(back, 0, 5).offset], [70, 10, 75])

// A take that begins 2 s after its region: its notes stand where they sound.
const late = region({ dur: 8, offset: -2, len: 5, takes: [{}, {}], used: 0 })
await sung.notesOf('t', [late], 0, (f: any) => { found = f.get('r') }, () => true)
is.deepEqual([found.notes.map((n: number[]) => near(n[0])), sung.known(late, found).map((c: number[]) => c.slice(0, 2).map(near))], [[2, 3, 4, 5, 6], [[-2, 1], [1, 2], [2, 3], [3, 4], [4, 6]]])

// To the key: the nearest note that the key has, from the place where the note is now.
const minor = sung.keyOf({ pitch: { on: true, scale: 'Minor', keyRoot: 'A' } }, 'C Major')
is.deepEqual([minor.name, sung.onKey(56.77, 0, minor), sung.onKey(60.9, 0, minor), sung.onKey(60.9, 1.5, minor), sung.onKey(56.77, 0, null)], ['A Minor', .23, -.9, 1.1, .23])
is.deepEqual(['E♭ Major', 'B♭ Minor', 'F♯ Major', '-'].map(k => sung.keyOf({}, k)?.root), [3, 10, 6, undefined])
// The Harmonizer reads the key of the project with the same words. It did not know the roots with a flat.
const { KEYS } = await vite.ssrLoadModule('/screens/Sheets.tsx'), steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
is.equal(KEYS.length, 31)
for (const k of KEYS.slice(0, -1)) is.deepEqual([sung.keyNamed(k)?.root, sung.keyNamed(k)?.scale.length], [(steps[k[0]] + (k[1] === '♯' ? 1 : k[1] === '♭' ? 11 : 0)) % 12, 7], k)
is.equal(sung.keyNamed('-'), null)
is.deepEqual(sung.keyOf({ pitch: { on: true, scale: 'Custom', keyRoot: 'D', notes: '100000010000' } }, '-').scale, [0, 7])
is.deepEqual([sung.moveBy(1.2, 1), sung.moveBy(11.5, 1), sung.moveBy(.29, .01), sung.moveBy(-12, -1)], [2.2, 12, .3, -12])
await vite.close()
console.log('retune ok')
