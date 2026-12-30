// Report f3831260: after the five questions VoiceTrainer said "Your plan is ready." and closed. No exercise came, and it began at the first page each time.
// First the rules with a made voice (30 readings a second, like the detector), then the pages and the detector.
import { strict as is } from 'node:assert'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { TABLE } from './lang/table.ts'
import { beatsOf, clean, EXERCISES, exercise, finish, held, NEW, noteOf, NORMAL, normal, overRoom, PARTS, plan, readKept, rounds, score, tempoOf, today, total, wayIn, week, words, wrong, type Heard, type Level, type Range, type Step } from './packs/tools/singing.ts'

const RATE = 30, near = (a: number, b: number, by: number, what: string) => is.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`)
/** `note(t)` in seconds. */
const voice = (seconds: number, note: (t: number) => number | null): Heard[] => Array.from({ length: Math.round(seconds * RATE) }, (_, i) => [i / RATE, note(i / RATE)])
const vibrato = (t: number, cents = 50) => Math.sin(t * 2 * Math.PI * 5.6) * cents / 100

// ---- a steady note ----
is.equal(noteOf(60), 'C4'); is.equal(noteOf(69), 'A4'); is.equal(noteOf(40), 'E2'); is.equal(noteOf(61.4), 'C♯4')
{
  const steady = held(voice(1.5, t => 45.2 + vibrato(t, 35)))!
  is.ok(steady.seconds > 1.3); near(steady.note, 45.2, .1, 'the middle of a vibrato')
  is.equal(held(voice(1, () => null)), null, 'silence')
  is.ok(held(voice(.35, () => 50))!.seconds < .5, 'a cough is short')
  // Speech: the tone moves all the time, with gaps.
  const speech = voice(8, t => t % .5 > .36 ? null : 47 + 4 * Math.sin(t * 7) + 2 * Math.sin(t * 17))
  for (let i = 10; i < speech.length; i++) is.ok((held(speech.slice(Math.max(0, i - 75), i))?.seconds ?? 0) < 1, 'speech is no note')
  // Noise has no tone at all, or a tone that jumps.
  let seed = 5
  is.ok((held(voice(3, () => (seed = seed * 16807 % 2147483647) % 3 ? null : 40 + seed % 40))?.seconds ?? 0) < 1, 'noise is no note')
  // The person goes to the note, and then holds it.
  const slide = held(voice(2, t => t < .8 ? 52 - 9 * t : 45))!
  near(slide.note, 45, .3, 'the end of a slide'); is.ok(slide.seconds > 1 && slide.seconds < 1.5)
}
{ // A breathy voice: the detector falls to a half, a third or a quarter of the tone, for one or two readings.
  const falls = voice(2, t => 64 - [0, 0, 12, 0, 19.02, 0, 0, 24][Math.round(t * RATE) % 8])
  is.ok(clean(falls).every(([, n]) => n === null || Math.abs(n - 64) < .1), 'no fall is left')
  near(held(falls)!.note, 64, .1, 'the note of a breathy voice'); is.ok(held(falls)!.seconds > 1)
  is.deepEqual(clean(voice(1, t => t < .5 ? 48 : 60)).map(([, n]) => Math.round(n!)), voice(1, t => t < .5 ? 48 : 60).map(([, n]) => n), 'a sung octave stays')
}
{ // A fan in the room hums B2. Nobody sings, so it is no note; a voice over it is one, also a soft one and a long one.
  const loud = overRoom(), all = (from: number, to: number, level: (i: number) => number) => Array.from({ length: (to - from) * RATE }, (_, i) => loud(level(i), from + i / RATE))
  is.ok(all(0, 9, i => .005 + (i % 7) * .0003).every(x => !x), 'a fan is no voice')
  is.ok(all(9, 26, i => .06 + (i % 5) * .02).every(x => x), 'a voice over the fan, 17 s without a breath')
  is.ok(all(26, 40, () => .005).every(x => !x), 'only the fan again')
  const quiet = overRoom(); is.ok([.001, 0, 0, .012].map((l, i) => quiet(l, i / RATE)).at(-1), 'a soft voice in a quiet room')
  is.ok(overRoom()(.1, 900), 'the person sings when the page opens')
}

// ---- the range ----
is.equal(wrong([45, 64]), null); is.equal(wrong([50, 47]), 'under'); is.equal(wrong([50, 50]), 'small'); is.equal(wrong([50, 54]), 'small'); is.equal(wrong([50, 55]), null)
for (const r of NORMAL) is.equal(wrong(r), null)
is.deepEqual([0, 1, 2, 3].map(normal), [...NORMAL, NORMAL[1]], '"I am not sure" is the middle')

// ---- the exercises ----
const LEVELS: Level[] = [0, 1, 2]
for (const level of LEVELS) for (const range of [...NORMAL, [50, 55], [52, 60], [40, 64], [45, 81]] as Range[]) for (const e of EXERCISES) if (e.make) {
  const list = rounds(e, range, level, 3), what = `${e.id}, level ${level}, ${range}`
  is.equal(list.length, 3 + level, what)
  for (const { root, steps } of list) {
    is.ok(steps.length && steps.every(s => s.len > 0 && [s.from, s.to].every(n => root + n >= range[0] && root + n <= range[1])), `${what}: inside of the range`)
    steps.reduce((at, s) => { is.equal(s.at, at, `${what}: no gap`); return at + s.len }, 0)
  }
  list.slice(1).forEach((r, i) => is.ok([0, 1].includes(r.root - list[i].root), `${what}: up in half steps`))
}
is.deepEqual(rounds(exercise('five')!, [45, 64], 1).map(r => r.root), [48, 49, 50, 51])
is.deepEqual(rounds(exercise('five')!, [45, 64], 1)[0].steps.map(s => s.from), [0, 2, 4, 5, 7, 5, 4, 2, 0])
is.notDeepEqual(rounds(exercise('tune')!, [45, 64], 1, 1), rounds(exercise('tune')!, [45, 64], 1, 2), 'another day, another tune')
for (const level of LEVELS) for (const range of [[50, 55], [48, 67]] as Range[]) { // For a beginner it was the same tune again and again.
  const all = Array.from({ length: 30 }, (_, day) => rounds(exercise('tune')!, range, level, 2_000_000 + day * 100).map(r => JSON.stringify(r.steps)))
  is.ok(all.every(l => l.every((x, i) => x !== l[i - 1])), 'the next round brings another tune'); is.ok(new Set(all.flat()).size >= 6, `level ${level}: many tunes`)
}
is.ok(LEVELS.every(l => tempoOf(l, true) < tempoOf(l, false)))

// ---- the score ----
{
  const five = rounds(exercise('five')!, [45, 64], 1)[0], beat = 60 / 92, notes: Step[] = five.steps.map(s => ({ at: s.at * beat, len: s.len * beat, from: five.root + s.from, to: five.root + s.to })), end = beatsOf(notes)
  const at = (t: number) => notes.find(s => t < s.at + s.len) ?? notes.at(-1)!, sung = (off: number, more: (t: number) => number = () => 0) => score(notes, voice(end, t => at(t).from + off + more(t)))
  is.ok(sung(0)!.value >= 95); is.equal(words(sung(0)), 'Great, in tune')
  is.ok(sung(0, t => vibrato(t, 60))!.value >= 90, 'vibrato is no fault')
  is.ok(sung(.3)!.value >= 90, '30 cents')
  is.ok(sung(-.7)!.value <= 25, '70 cents flat'); is.equal(words(sung(-.7)), 'A little low'); is.equal(words(sung(.8)), 'A little high'); is.equal(words(sung(-3)), 'Too low. Listen again.'); is.equal(words(sung(4)), 'Too high. Listen again.')
  is.ok(sung(-12)!.value >= 95 && sung(12)!.value >= 95, 'one octave beside is right'); is.equal(sung(-12)!.octave, -12)
  is.ok(sung(-12.7)!.value <= 25, 'flat stays flat in the other octave')
  is.equal(score(notes, voice(end, () => null)), null, 'silence has no number'); is.equal(score(notes, []), null)
  is.equal(score(notes, voice(end, t => t > 1 && t < 1.4 ? 60 : null)), null, 'a word in the room has no number'); is.match(words(null), /did not hear/)
  is.ok(score(notes, voice(end, t => t < end / 2 ? at(t).from : null))!.value < 70, 'half of the notes')
  is.equal(words(score(notes, voice(end, t => t < end * .3 ? at(t).from : null))), 'Listen again and follow the notes.', 'a few right notes are not "nearly"')
  is.ok(score(notes, voice(end, t => at(Math.max(0, t - .1)).from))!.value >= 90, 'a little late')
  // A singer who comes late with right notes got "Keep each note steady".
  const late = (by: number, off = 0) => score(notes, voice(end + .2, t => t < by ? null : at(t - by).from + off))
  for (const by of [.4, .5, .65]) { is.ok(late(by)!.value < 80, `${by} s late is not in tune`); is.match(words(late(by)), /Right notes, but late/, `${by} s`) }
  is.equal(late(.1)!.late, 0); is.equal(sung(-.7)!.late, 0, 'flat is not late'); is.doesNotMatch(words(late(.4, -.7)), /late/, 'late and flat'); is.doesNotMatch(words(score(notes, voice(end, () => notes[0].from))), /late/, 'one note for all')
  // The safe way of Android hears the voice 0.13 s later than a quick phone: that is no fault of the singer.
  is.equal(wayIn({ usedMs: 0, outMs: 0 }), .04); near(wayIn({ usedMs: 300, outMs: 170 }), .15, .001, 'large sound blocks'); is.equal(wayIn({ usedMs: 5000, outMs: 0 }), .52)
  const slide: Step[] = [{ at: 0, len: 2, from: 48, to: 57 }, { at: 2, len: 2, from: 57, to: 48 }], way = (t: number) => t < 2 ? 48 + 4.5 * t : 57 - 4.5 * (t - 2)
  is.ok(score(slide, voice(4, way))!.value >= 95, 'a slide'); is.ok(score(slide, voice(4, () => 48))!.value < 50, 'no slide')
  is.equal(total([sung(0)!, sung(0)!]), sung(0)!.value); is.equal(total([]), null)
}

// ---- the plan and what the phone keeps ----
const answers = (level: number, wish: number, long: number, often = 1) => [level, wish, often, long, 1]
for (let day = 0; day < 9; day++) for (let wish = 0; wish < 5; wish++) for (const [long, count] of [3, 5, 7, 9].entries()) {
  const list = plan(answers(1, wish, long), day)
  is.equal(new Set(list).size, count); is.equal(list.length, count); is.equal(new Set(list.map(e => e.part)).size, PARTS.length, 'each part')
}
is.deepEqual([0, 1, 2].map(w => plan(answers(1, w, 0), 5)[0].id), ['hold', 'sss', 'siren'], 'the wish comes first')
is.notDeepEqual(plan(answers(1, 0, 0), 1), plan(answers(1, 0, 0), 2), 'the next day brings others')
{
  const day = today(new Date(2026, 11, 29, 23, 50))
  is.equal(today(new Date(2026, 11, 30, 0, 10)), day + 1, 'the day of the clock of the phone')
  let k = finish({ ...NEW, answers: answers(1, 0, 0), range: [45, 64] }, 'five', day, 70)
  k = finish(k, 'five', day, 60); k = finish(k, 'box', day)
  is.deepEqual(k.done, ['five', 'box']); is.deepEqual(k.best, { five: 70 }, 'the best one stays'); is.deepEqual(week(k, day), { days: 1, goal: 3 })
  is.deepEqual(readKept(JSON.parse(JSON.stringify(k))), k, 'as it was')
  const next = finish(k, 'hum', day + 1, 90); is.deepEqual(next.done, ['hum']); is.deepEqual(next.best, { five: 70, hum: 90 }); is.equal(week(next, day + 1).days, 2); is.equal(week(next, day + 7).days, 1)
}
for (const x of [undefined, null, 7, 'x', [], { answers: 'x', range: [60], done: 3, days: null, best: null }, { answers: [1, 2], range: [60, 50], done: ['none'], best: { none: 3, five: 'x' } }]) is.deepEqual(readKept(x), NEW)

// ---- the words ----
const lines = new Set(TABLE.split('\n').map(l => l.split(' | ')[0]))
for (const text of [...PARTS, ...EXERCISES.flatMap(e => [e.name, e.how]), 'Sing your lowest note and hold it', 'Sing your highest note and hold it', 'I hear a sound, but no clear note. Sing “ah” a little higher and hold it.', 'I hear a sound, but no clear note. Sing “ah” a little lower and hold it.', 'These two notes are very close. Sing the low one as low as you can, and the high one as high as you can.']) is.ok(lines.has(text), `its own line in table.ts: ${text}`)

// ---- the pages ----
const none = () => {}, events = { addEventListener: none, removeEventListener: none }, detector: boolean[] = [], reply = (result: unknown) => ({ reply: JSON.stringify({ ok: true, result, state: { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} } }) })
const calls: Record<string, (o: any) => Promise<unknown>> = { command: async ({ json }) => { const v = JSON.parse(json); if (v.cmd === 'ear.set') detector.push(v.on); return reply(v.cmd === 'file.read' ? { text: null } : null) }, start: async () => ({ ...reply(null), mic: true }), volume: async () => ({ volume: 9 }) }
Object.assign(globalThis, events, { window: globalThis, innerWidth: 384, innerHeight: 832, location: { hash: '' }, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: { PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }], nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: () => '1' },
  document: { ...events, hidden: false, documentElement: {}, querySelector: () => null }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
console.warn = none
// The pages are drawn as text here. React then wants a second way to read a store: the same one does.
createRequire(import.meta.url)('react').useSyncExternalStore = (_: unknown, get: () => unknown) => get()
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ slots }, { tx }, { shelf, ui }, { device }, native, sound] = await Promise.all(['/packs/tools/index.tsx', '/packs/tools/parts.tsx', '/store.ts', '/device.ts', '/native.ts', '/engine.ts'].map(f => vite.ssrLoadModule(f)))
const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
const draw = (trainer?: object, page = {}) => { shelf.set({ extra: trainer ? { trainer } : {} }); tx.reset(page); return renderToStaticMarkup(createElement(slots.voiceTrainer, { close: none })) }
device.set({ mic: true })
const mine = { ...NEW, answers: answers(1, 0, 0), range: [45, 64], tested: true, day: today(), done: [plan(answers(1, 0, 0), today())[0].id], days: [today()], best: { five: 88 } }
is.match(draw(), /I’m In/, 'the first time: the intro')
is.match(draw(undefined, { page: 'survey', step: 0 }), /"Close"/); is.match(draw(undefined, { page: 'survey', step: 2 }), /"Go Back".*How often/s, 'back goes to the question before')
is.match(draw({ answers: mine.answers }), /Sing your lowest note and hold it.*Nothing is recorded, nothing is sent\..*Skip the test/s, 'after the questions: the range test')
is.match(draw(mine), /A2 – E4.*19 half steps.*Take the test again.*Change my answers.*Plan of today.*1 of 3.*Continue.*Best 88%.*Copy the tune/s, 'the next time: the plan')
for (const e of EXERCISES) is.match(draw(mine, { page: 'do', id: e.id }), new RegExp(`${e.name}.*${e.id === 'sss' ? 'Tap to begin' : 'Begin'}`, 's'), e.name)
is.match(draw(mine, { page: 'survey' }), /aria-pressed="true">I’m an aspiring rockstar/, 'the old answer is there')
is.match(draw({ answers: [9, 9, 9, 9, 9], range: [45, 64] }), /Plan of today/, 'answers that make no sense')
device.set({ mic: false })
is.match(draw(mine, { page: 'do', id: 'five' }), /LabBand needs the microphone.*Allow the microphone/s); is.match(draw(mine, { page: 'do', id: 'box' }), /Sit or stand straight.*Begin/s, 'breathing needs no microphone')

// ---- the detector ----
sound.useSound(native.phone)
await native.open()
for (const slot of ['voiceTrainer', null, 'tuner', 'metronome']) { ui.set({ slot }); await new Promise(r => setTimeout(r, 5)) }
is.deepEqual(detector, [false, true, false, true, false], 'the detector runs only for the tuner and VoiceTrainer')
console.log('trainer: ok')
process.exit()
