// "From Screenshots": the text and the drawn page of an effect become its settings. What is not certain has a mark. The pictures here are made up.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ page, chainOf, keysOf }, { FX, place, valueText }, { shelf }, s] = await Promise.all(['/packs/voice/fromshots.ts', '/packs/voice/data.ts', '/store.ts', '/packs/voice/state.ts'].map(f => vite.ssrLoadModule(f)))

/** A row: the name, the text of its value box, and where its slider stands (0 to 1). */
type Row = [name: string, text: string, slider?: number]
type Look = { on?: boolean; width?: number; points?: number; low?: number; light?: number; shift?: number; title?: boolean; more?: [string, number, number][] }
/** Draws the page of an effect, 402 x 874 points (or another width), as the phone gives it: the lines of text, and how bright each point is. */
function shot(name: string, kind: string, rows: Row[], { on = true, width = 720, points = 402, low = 0, light = 1, shift = 0, title = true, more = [] }: Look = {}) {
  const k = width / points, end = points - 402, height = Math.round(874 * k), data = new Uint8Array(width * height), lines: object[] = []
  const fill = (v: number, x: number, y: number, w: number, h: number, disc = false) => {
    for (let b = Math.round((y - h / 2) * k); b < (y + h / 2) * k; b++) for (let a = Math.round((x + shift) * k); a < (x + shift + w) * k; a++) if (a >= 0 && a < width && b >= 0 && b < height && (!disc || Math.hypot((a + .5) / k - x - shift - w / 2, (b + .5) / k - y) < w / 2)) data[b * width + a] = v * light
  }
  // `part`: 0 = `x` is the left end, .5 = the middle, 1 = the right end.
  const text = (t: string, x: number, y: number, part = 0) => { const w = t.length * 7.5; lines.push({ t, x: (x + shift - w * part) / points, y: (y - 7) / 874, w: w / points, h: 14 / 874 }) }
  fill(41, 16, 530, 370 + end, 516)
  if (title) { text(name, points / 2, 299 + low, .5); text(kind, points / 2, 322, .5); fill(255, 32, 299, 20, 20, true); fill(255, 42, 299, 10, 20); fill(255, 42, 299, 20, 20, true); fill(41, on ? 44 : 34, 299, 16, 16, true) }
  rows.forEach(([label, value, slider], i) => {
    const y = 372 + i * 80
    text(label, 40, y); fill(0, 290 + end, y, 72, 30); text(value, 352 + end, y, 1)
    const long = 326 + end
    if (slider !== undefined) { fill(90, 38, y + 37, long, 2); fill(255, 38, y + 37, long * slider, 2); fill(255, 38 + long * slider - 5.5, y + 37, 11, 11, true) }
  })
  for (const [t, x, y] of more) text(t, x, y)
  return { lines, gray: { width, height, data } }
}
/** A row with a slider at the right place. */
const row = (name: string, label: string, n: number, text?: string): Row => { const p = FX[name].params.find((p: { n: string }) => p.n === label); return [label, text ?? `${valueText(p, n)}${p.u ? ` ${p.u}` : ''}`, place(p, n)] }
const one = (...a: Parameters<typeof shot>) => chainOf([page(shot(...a))]), first = (...a: Parameters<typeof shot>) => one(...a).chain[0]

// The page that the self test of the iPhone draws too.
const bl = (more: Partial<Record<string, Row>> = {}): Row[] => [['Ratio', '8: 1'], ...[['Input', 17.5], ['Output', -3.2], ['Attack', 2.4], ['Release', 7.1]].map(([l, n]) => more[l as string] ?? row('BL 1176', l as string, n as number))] as Row[]
const all = { Ratio: '8: 1', Input: 17.5, Output: -3.2, Attack: 2.4, Release: 7.1 }
is.deepEqual(first('BL 1176', 'Compressor', bl()), { name: 'BL 1176', on: true, vals: all, doubts: {}, from: [0], notes: [] })
is.equal(first('BL 1176', 'Compressor', bl(), { on: false }).on, false, 'an effect that is off stays off')
// The name of an effect that is off is dim. The reader took a part of the ground at its left too (seen with "Delta Driver").
// On a narrow phone it took the info button into the name ("Chorus Ensemble", "Multi Amp Pro").
for (const more of [.08, .13]) {
  const dim = shot('BL 1176', 'Compressor', bl(), { on: false }), dimName = dim.lines[0] as { x: number; w: number }; dimName.x -= more; dimName.w += more
  is.deepEqual(chainOf([page(dim)]).chain.map((e: { on: boolean; vals: object }) => [e.on, e.vals]), [[false, all]], 'a wide box around the name is no cut side')
}
// A wide phone (430 points): the round info button stands nearer to the switch, as a part of the width.
for (const on of [true, false]) {
  const wide = shot('BL 1176', 'Compressor', bl(), { on }), { width, data } = wide.gray, k = width / 402
  for (let y = Math.round(290 * k); y < 308 * k; y++) for (let x = Math.round(74 * k); x < 92 * k; x++) if (Math.hypot(x / k - 83, y / k - 299) < 9) data[y * width + x] = 255
  is.deepEqual(chainOf([page(wide)]).chain.map((e: { on: boolean; notes: string[] }) => [e.on, e.notes]), [[on, []]], 'the button beside the switch is no part of it')
}
// The switch and the sliders are as large on a small phone as on a wide one, so their part of the width is not the same.
// The box around a name with a letter like "g" is lower than the switch.
for (const points of [360, 375, 393, 402, 411, 440]) for (const low of [0, 3]) for (const on of [true, false]) is.deepEqual(first('BL 1176', 'Compressor', bl(), { on, points, low }), { name: 'BL 1176', on, vals: all, doubts: {}, from: [0], notes: [] }, `a phone of ${points} points`)
is.deepEqual(first('ВL 1176', 'Compressor', bl()).vals, all, 'a letter of another alphabet that looks the same')

// The slips of a text reader. The slider says if the number is right.
const output = (text: string, slider?: number) => { const e = first('BL 1176', 'Compressor', bl({ Output: ['Output', text, slider ?? place(FX['BL 1176'].params.find((p: { n: string }) => p.n === 'Output'), -3.2)] })); return [e.vals.Output, e.doubts.Output] }
is.deepEqual(output('−3.2 dB'), [-3.2, undefined], 'a long minus')
is.deepEqual(output('1-3.2 dB'), [-3.2, undefined], 'the edge of the box is no digit')
is.deepEqual(output('-3,2dB'), [-3.2, undefined], 'a comma')
is.deepEqual(output('3.2 dB'), [3.2, 'check'], 'the minus is gone, but the slider is at the left')
is.deepEqual(output('-32 dB'), [-3.2, 'check'], 'out of our range: the slider gives the value, with a mark')
is.deepEqual(output('dB'), [-3.2, 'check'], 'no number at all')
is.deepEqual(output('-8.2 dB'), [-8.2, 'check'], 'a 3 that became an 8')

// Lists, two buttons with one that is white, and a time in milliseconds in place of beats.
is.deepEqual(first('BL 1176', 'Compressor', [['Ratio', '9: 1'], ...bl().slice(1)]).doubts, { Ratio: 'missing' }, 'a choice that we do not have')
const ping = first('Ping Pong Delay', 'Delay', [row('Ping Pong Delay', 'Mix', 28), ['Left Delay', '320 ms', .32], row('Ping Pong Delay', 'Right Delay', 5)])
is.deepEqual([ping.vals.Mix, ping.vals['Left Delay unit'], ping.vals['Left Delay ms'], ping.vals['Right Delay'], ping.doubts['Right Delay']], [28, 'ms', 320, 5, undefined])
is.deepEqual([ping.doubts.Feedback, ping.vals.Feedback], ['missing', FX['Ping Pong Delay'].params.find((p: { n: string }) => p.n === 'Feedback').d], 'a setting that is in no picture has its start value and a mark')
is.deepEqual(first('BL 1176', 'Compressor', [...bl(), ['Warmth', '12 %', .12]]).notes, ['more'], 'a row that we do not have')

// The second picture of a long effect has no name. It goes to the effect before it.
const ez = (labels: [string, number][]) => labels.map(([l, n]) => row('EZ EQ', l, n)), long = [shot('EZ EQ', 'Equalizer', ez([['High Pass', 95], ['Frequency', 3200], ['Gain', -4.5]])), shot('', '', ez([['Gain', -4.5], ['Width', 2.5], ['Low Pass', 9000]]), { title: false })].map(page)
is.deepEqual(chainOf([...long, page(shot('BL 1176', 'Compressor', bl()))]).chain.map((e: { name: string; from: number[]; doubts: object }) => [e.name, e.from, e.doubts]), [['EZ EQ', [0, 1], {}], ['BL 1176', [2], {}]])
is.deepEqual(chainOf([long[1]]), { chain: [], lost: [{ at: 0, why: 'cut' }], blend: undefined }, 'without the picture with the name')
const same = page(shot('BL 1176', 'Compressor', bl())), loud = page(shot('BL 1176', 'Compressor', bl({ Input: row('BL 1176', 'Input', 3) })))
is.deepEqual([chainOf([same, same]).chain.map((e: { notes: string[] }) => e.notes), chainOf([same, loud]).chain.length], [[['twice']], 2], 'the same picture two times, and two effects with other values')

// A sentence for each picture that gives nothing.
const why = (...a: Parameters<typeof shot>) => one(...a).lost[0]?.why, words: Row[] = [['Entrada', '17.5 dB', .875], ['Salida', '-3.2 dB', .393]]
is.equal(why('', '', [], { title: false }), 'dark')
is.equal(why('', '', [['Rename', '', 1], ['Delete', '', 1]], { title: false }), 'none')
is.equal(why('BL 1176', 'Compressor', words), 'language')
is.equal(why('Magic Box', 'Compressor', bl()), 'unknown')
is.equal(why('BL 1176', 'Compressor', bl(), { shift: -40 }), 'side')
is.equal(why('BL 1176', 'Compressor', words, { width: 300 }), 'small')
// An effect behind the card of a membership: its values may be the start values of the other app, so all of them have a mark.
const paid = first('BL 1176', 'Compressor', bl(), { more: [['Get Membership', 150, 800]] })
is.deepEqual([paid.notes, Object.keys(paid.doubts).sort()], [['locked'], keysOf('BL 1176').sort()])

// The result is a normal own preset.
const { chain } = chainOf([same, page(shot('EZ EQ', 'Equalizer', ez([['High Pass', 95]]), { on: false }))])
shelf.set({ presets: [{ name: 'Shots', tab: 'My Presets', text: '', chain: chain.map((e: { name: string; vals: object; on: boolean }) => e.on ? [e.name, e.vals] : [e.name, e.vals, false]), mine: true, tile: 1 }] })
is.deepEqual(s.chainFor('my/Shots').map((l: { name: string; on: boolean }) => [l.name, l.on]), [['BL 1176', true], ['EZ EQ', false]])
is.deepEqual(s.chainFor('my/Shots')[0].vals, all)
// The person goes back while LabBand reads, and chooses other pictures: the first round stops. On an iPhone each picture opens one time, so it would take pictures of the second round.
const { takeShots, canRead } = await vite.ssrLoadModule('/shots.ts'), rounds: string[] = []
Object.assign(globalThis, { __shots: [{}, {}, {}] })
let second: Promise<unknown[]> | undefined
await takeShots(12, (n: number) => { rounds.push(`first ${n}`); second ??= takeShots(12, (n: number) => rounds.push(`second ${n}`)) })
await second
is.deepEqual(rounds, ['first 1', 'second 1', 'second 2', 'second 3'])
// Two quick taps on the button: the second one comes before the picker of the phone covers the page. It changes nothing.
is.deepEqual((await Promise.all([takeShots(12, () => {}), takeShots(12, () => {})])).map(list => list.length), [3, 0], 'the first tap keeps its pictures')
// Android: the button shows only on a phone that has the reader (the plugin).
Object.assign(globalThis, { __shots: undefined, androidBridge: {} })
is.equal(canRead(), false, 'an Android phone without the reader')
Object.assign((globalThis as unknown as { Capacitor: object }).Capacitor, { PluginHeaders: [{ name: 'Shots', methods: [] }] })
is.equal(canRead(), true, 'an Android phone with the reader')
console.log('shots: ok')
await vite.close()
