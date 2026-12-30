// The rules of VoiceTrainer: what the microphone heard, the range, the exercises, the score and the plan of today.
// No page and no sound, so web/trainer.test.ts runs them without a browser.

/** Seconds, and the note as a MIDI number with cents. null = no tone. */
export type Heard = [t: number, note: number | null]
export type Range = [low: number, high: number]
/** Beats, and half steps over the first note. `from` = `to` is a note, else a slide. */
export type Step = { at: number; len: number; from: number; to: number }

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const noteOf = (m: number) => `${NAMES[(Math.round(m) % 12 + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`
const middle = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]
const fit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// ---- what the microphone heard ----
/** With a breathy voice the detector falls to 1/2, 1/3, 1/4 … of the tone for a moment. Now and then it jumps up an octave. */
const FALLS = [0, 12, 19.02, 24, 27.86, 31.02, -12]
/** Takes the falls out, and vibrato gives its middle. A tone that stays for 0.13 s is real, also after a jump. */
export function clean(l: Heard[]): Heard[] {
  const sure = l.map(() => false), out: Heard[] = []
  for (let i = 0; i < l.length;) {
    let k = i + 1
    while (k < l.length && l[i][1] !== null && l[k][1] !== null && Math.abs(l[k][1]! - l[k - 1][1]!) < 1) k++
    if (l[i][1] !== null && l[k - 1][0] - l[i][0] >= .13) sure.fill(true, i, k)
    i = k
  }
  l.forEach(([t, n], i) => {
    if (n !== null && !sure[i]) {
      const round = l.filter((x, k) => k !== i && x[1] !== null && Math.abs(x[0] - t) < .25)
      let best = 1, to: number | null = null
      for (const f of FALLS) {
        const c = n + f, votes = round.some(x => Math.abs(x[1]! - c) < 1) ? round.filter(x => FALLS.some(g => g >= 0 && Math.abs(x[1]! + g - c) < 1)).length : 0
        if (votes > best) { best = votes; to = c }
      }
      n = to
    }
    out.push([t, n])
  })
  return out.map(([t, n], i) => {
    if (n === null) return [t, n]
    let sum = 0, count = 0
    for (const step of [-1, 1]) for (let k = step < 0 ? i : i + 1; out[k] && Math.abs(out[k][0] - t) < .1; k += step) if (out[k][1] !== null && Math.abs(out[k][1]! - n) < 1.4) { sum += out[k][1]!; count++ }
    return [t, sum / count]
  })
}
/** A fan or a refrigerator hums one note all the time. A voice is 2 times louder than the quietest moment before it. `level` 0..1, `t` in seconds. */
export function overRoom() {
  const MOST = .02
  let room = MOST, last = 0
  return (level: number, t: number) => { if (level > 0) room = Math.min(MOST, level, room * 1.05 ** (t - last)); last = t; return level > room * 2 }
}
/** The note that is held now and for how long. Speech moves too much, and a cough is too short. */
export function held(l: Heard[]): { seconds: number; note: number } | null {
  const now = l.at(-1)?.[0] ?? 0, notes: number[] = []
  let from = now
  for (const [t, n] of clean(l).reverse()) {
    if (from - t > .15) break
    if (n === null) continue
    if (Math.max(n, ...notes) - Math.min(n, ...notes) > .9) break
    notes.push(n)
    from = t
  }
  return notes.length ? { seconds: now - from, note: middle(notes) } : null
}

// ---- the range ----
/** A smaller range has no place for an exercise. */
export const LEAST = 5
/** For a person who takes no test: a voice of this kind sings this without training. */
export const NORMAL: Range[] = [[41, 62], [48, 67], [55, 74]]
export const normal = (voice: number) => NORMAL[voice] ?? NORMAL[1]
export const wrong = ([low, high]: Range) => high < low ? 'under' : high - low < LEAST ? 'small' : null

// ---- the exercises ----
export type Level = 0 | 1 | 2
export const PARTS = ['Warm-Up', 'Breathing', 'Conditioning'] as const
export type Exercise = { id: string; name: string; part: typeof PARTS[number]; how: string
  /** The pattern. `room`: the half steps of the range. */ make?: (room: number, level: Level, seed: number) => Step[]
  /** Its place in the range: 0 = low, 1 = high. */ place?: number }

const row = (list: [half: number, beats: number][]): Step[] => { let at = 0; return list.map(([n, len]) => { at += len; return { at: at - len, len, from: n, to: n } }) }
/** Equal notes, the last one is longer. What does not fit into the range is left out. */
const run = (list: number[], room: number, len: number) => row(list.filter(n => n <= room).filter((n, i, l) => n !== l[i - 1]).map((n, i, l) => [n, i === l.length - 1 ? 2 : len]))
const dice = (seed: number) => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
/** A short tune of the major pentatonic, in small steps. The next seed begins on another note, so it is another tune. */
function tune(room: number, level: Level, seed: number) {
  const rnd = dice(seed), pool = [0, 2, 4, 7, 9, 12].filter(n => n <= Math.min(room, [7, 9, 12][level]))
  let i = seed % pool.length
  const list: [number, number][] = [[pool[i], 1]]
  for (let beats = 1; beats < [3, 4, 5][level];) {
    const ways = [-2, -1, 1, 2].filter(d => pool[i + d] !== undefined && (level > 0 || Math.abs(d) < 2)), len = level > 0 && rnd() < .4 ? .5 : 1
    i += ways[Math.floor(rnd() * ways.length)]
    beats += len
    list.push([pool[i], len])
  }
  return row([...list, [pool[i ? i - 1 : 1], 2]])
}
export const EXERCISES: Exercise[] = [
  { id: 'hum', name: 'Humming', part: 'Warm-Up', place: .3, how: 'Close your lips and hum “mmm” on these five notes.', make: room => run([0, 2, 4, 2, 0], room, 1) },
  { id: 'siren', name: 'Lip trill slide', part: 'Warm-Up', place: .35, how: 'Let your lips flutter, or sing “oo”. Slide up and down without a step.', make: (room, level) => { const top = Math.min(room, [7, 9, 12][level]); return [{ at: 0, len: 3, from: 0, to: top }, { at: 3, len: 3, from: top, to: 0 }] } },
  { id: 'five', name: 'Five-note scale', part: 'Warm-Up', place: .35, how: 'Sing “ah” up five notes and down again.', make: room => run([0, 2, 4, 5, 7, 5, 4, 2, 0], room, 1) },
  { id: 'box', name: '4-4-8 breathing', part: 'Breathing', how: 'Breathe in with the circle, hold, and let the air out slowly.' },
  { id: 'sss', name: 'Long “sss”', part: 'Breathing', how: 'Take a deep breath. Tap the circle and hold a long, even “sss”. Tap again when your air is out.' },
  { id: 'hold', name: 'Hold a note', part: 'Conditioning', place: .4, how: 'Sing “ah” and keep the note steady to its end.', make: (_, level) => row([[0, [4, 6, 8][level]]]) },
  { id: 'scale', name: 'Major scale', part: 'Conditioning', place: .4, how: 'Sing “la” up the scale and down again.', make: (room, level) => run([0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0], room, level ? .5 : 1) },
  { id: 'jump', name: 'Octave jumps', part: 'Conditioning', place: .5, how: 'Sing “no” and jump to the high note and back.', make: (room, level) => { const top = [12, 7, 5].find(n => n <= room) ?? 0; return run([0, top, 0, top, 0], room, level === 2 ? 1 : 2) } },
  { id: 'tune', name: 'Copy the tune', part: 'Conditioning', place: .5, how: 'Listen to the short tune and sing it back on “la”.', make: tune },
]
export const exercise = (id?: string) => EXERCISES.find(e => e.id === id)
export const beatsOf = (steps: Step[]) => Math.max(0, ...steps.map(s => s.at + s.len))

export type Round = { root: number; steps: Step[] }
/** The rounds of an exercise. The pattern goes up in half steps, and no note is outside of the range. */
export function rounds(e: Exercise, [low, high]: Range, level: Level, seed = 1): Round[] {
  const room = high - low, list = Array.from({ length: [3, 4, 5][level] }, (_, i) => e.make!(room, level, seed * 31 + i))
  const free = room - Math.max(...list.flatMap(l => l.flatMap(s => [s.from, s.to])))
  const start = Math.round(fit(fit(e.place! + [-.1, 0, .15][level], 0, 1) * free - (list.length - 1) / 2, 0, Math.max(0, free - list.length + 1)))
  return list.map((steps, i) => ({ root: low + Math.min(free, start + i), steps }))
}
export const tempoOf = (level: Level, slow: boolean) => Math.round([80, 92, 104][level] * (slow ? .7 : 1))

// ---- the score ----
/** In tune: at most 50 cents beside the note. A singer can also come this early or late (s); a slide has no clear moment, so it gets more. */
const TUNE = .5, EARLY = .15, SLIDE = .3
export type Score = { /** 0..100. */ value: number; /** The middle of the voice: half steps over the notes. */ off: number; /** 0..1 for each step. */ steps: number[]; /** The octave in which the person sang: -12, 0 or 12. */ octave: number; /** The notes are right, but so many seconds late. 0 = no. */ late: number }
/** How far a tone is from the nearest note of this moment, and which note that is. */
export function beside(notes: Step[], t: number, n: number): [off: number, step: number] {
  let best = Infinity, step = 0
  notes.forEach((s, i) => {
    const slack = s.from === s.to ? EARLY : SLIDE, end = s.at + s.len
    if (t + slack < s.at || t - slack > end) return
    const [x, y] = [t - slack, t + slack].map(v => s.from + (s.to - s.from) * (fit(v, s.at, end) - s.at) / s.len), off = n - fit(n, Math.min(x, y), Math.max(x, y))
    if (t >= s.at && t < end ? Math.abs(off) <= Math.abs(best) : Math.abs(off) < Math.abs(best)) { best = off; step = i }
  })
  return [best, step]
}
export const inTune = (off: number) => Math.abs(off) <= TUNE
/** The voice against the notes (seconds, MIDI numbers). The whole round may be one octave lower or higher. */
export function match(notes: Step[], voice: Heard[]) {
  const end = beatsOf(notes)
  return [0, -12, 12].map(octave => {
    let good = 0, sung = 0
    const off: number[] = [], steps = notes.map(() => 0)
    voice.forEach(([t, n], i) => {
      if (n === null || t < 0 || t >= end) return
      const time = fit((voice[i + 1]?.[0] ?? t + .03) - t, 0, .1), [d, step] = beside(notes, t, n - octave)
      sung += time
      off.push(d)
      if (inTune(d)) { good += time; steps[step] += time / notes[step].len }
    })
    return { good, sung, off: off.length ? middle(off) : 0, steps: steps.map(x => Math.min(1, x)), octave }
  }).reduce((a, b) => b.good > a.good + .05 || a.good < .05 && Math.abs(b.off) < Math.abs(a.off) - 1 ? b : a)
}
/** null = the app did not hear a voice. */
export function score(notes: Step[], heard: Heard[]): Score | null {
  const voice = clean(heard), { good, sung, off, steps, octave } = match(notes, voice), end = beatsOf(notes)
  if (sung < end * .25) return null
  // A breath and the start of a word have no tone: a fifth of the time is free.
  const worth = (m: { good: number; sung: number }) => Math.round(Math.min(1, m.good / Math.max(m.sung, end * .8)) * 100), value = worth({ good, sung })
  let late = 0, most = Math.max(GOOD, value + 10)
  if (value < GOOD) for (let d = .1; d < .85; d += .05) { const v = worth(match(notes, voice.map(([t, n]) => [t - d, n]))); if (v >= most) { most = v + 1; late = d } }
  return { value, off, steps, octave, late }
}
export const GOOD = 80
/** The sound of the voice needs this long (s) to the detector: the phone tells its way in, the detector needs 0.01 to 0.02 s for a new note, and a report comes each 0.03 s. */
export const wayIn = (l: { usedMs: number; outMs: number }) => .02 + fit((l.usedMs - l.outMs) / 1000, .02, .5)
/** Small words after a round. */
export const words = (s: Score | null) => !s ? 'I did not hear you. Come closer to the phone.' : s.value >= GOOD ? 'Great, in tune' : s.late ? 'Right notes, but late. Sing with the line.' : Math.abs(s.off) < .3 ? s.value < 50 ? 'Listen again and follow the notes.' : 'Nearly. Keep each note steady.'
  : s.off < -1.5 ? 'Too low. Listen again.' : s.off > 1.5 ? 'Too high. Listen again.' : s.off < 0 ? 'A little low' : 'A little high'
/** The number of the whole exercise. */
export const total = (l: Score[]) => l.length ? Math.round(l.reduce((a, s) => a + s.value, 0) / l.length) : null

// ---- the plan ----
/** The place of each answer to the five questions. */
export type Kept = { answers: number[]; range: Range | null; /** The range comes from the test. */ tested: boolean; slow: boolean
  /** The day of `done`, the exercises of that day, the days with an exercise, and the best results. */ day: number; done: string[]; days: number[]; best: Record<string, number> }
export const NEW: Kept = { answers: [], range: null, tested: false, slow: false, day: 0, done: [], days: [], best: {} }
/** Days since 1970 on the clock of the phone. */
export const today = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 864e5)

const whole = (x: unknown): x is number => Number.isInteger(x)
/** What the phone has kept. A part that makes no sense is left out. */
export function readKept(x: unknown): Kept {
  const k = (x && typeof x === 'object' ? x : {}) as Partial<Record<keyof Kept, unknown>>, list = (v: unknown) => Array.isArray(v) ? v : []
  const answers = list(k.answers).filter(whole), range = list(k.range).filter(whole)
  return { answers: answers.length === 5 ? answers : [], range: range.length === 2 && !wrong(range as Range) ? range as Range : null, tested: k.tested === true, slow: k.slow === true, day: whole(k.day) ? k.day : 0,
    done: list(k.done).filter(id => exercise(id as string)), days: list(k.days).filter(whole), best: Object.fromEntries(Object.entries(k.best ?? {}).filter(([id, v]) => exercise(id) && Number.isFinite(v))) as Record<string, number> }
}
export const levelOf = (answers: number[]): Level => ([2, 1, 1, 0, 0] as const)[answers[0]] ?? 0
/** The wish of the person: the order of the parts, and the exercise that comes first. */
const WISH: [string, ...typeof PARTS[number][]][] = [['hold', 'Conditioning', 'Warm-Up', 'Breathing'], ['sss', 'Breathing', 'Warm-Up', 'Conditioning'], ['siren', 'Warm-Up', 'Conditioning', 'Breathing'], ['hum', 'Warm-Up', 'Breathing', 'Conditioning'], ['five', 'Warm-Up', 'Conditioning', 'Breathing']]
const COUNT = [3, 5, 7, 9]
/** Days of practice in a week. 0 = no wish. */
const GOAL = [7, 3, 1, 0]
/** The exercises of a day. Each part has a place, the wish comes first, and the next day brings others. */
export function plan(answers: number[], day: number): Exercise[] {
  const [first, ...parts] = WISH[answers[1]] ?? WISH[4], count = COUNT[answers[3]] ?? 3
  const lists = parts.map(p => { const l = EXERCISES.filter(e => e.part === p), n = day % l.length; return [...l.slice(n), ...l.slice(0, n)].sort((a, b) => +(b.id === first) - +(a.id === first)) })
  const many = parts.map(() => 0)
  for (let i = 0, left = count; left > 0 && i < 99; i++) if (many[i % 3] < lists[i % 3].length) { many[i % 3]++; left-- }
  return lists.flatMap((l, i) => l.slice(0, many[i]))
}
/** Practice in the last seven days, and the wish of the person. */
export const week = (k: Kept, day: number) => ({ days: k.days.filter(d => d > day - 7 && d <= day).length, goal: GOAL[k.answers[2]] ?? 0 })
export const doneOn = (k: Kept, day: number) => k.day === day ? k.done : []
/** An exercise is over. `result`: its number, when it has one. */
export function finish(k: Kept, id: string, day: number, result?: number): Kept {
  const done = doneOn(k, day)
  return { ...k, day, done: done.includes(id) ? done : [...done, id], days: [...new Set([...k.days, day])].slice(-7), best: result === undefined ? k.best : { ...k.best, [id]: Math.max(result, k.best[id] ?? 0) } }
}
