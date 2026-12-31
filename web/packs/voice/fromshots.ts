// Makes an effect chain from screenshots of an effect editor with the layout of ours: the name in the middle, the group below it, and one row for each setting.
// The phone reads the text (web/shots.ts). Here the text becomes settings. What is not certain gets a mark, and the person looks at it.
import { BANDS, BEATS, FX, MS, ONE_KNOB, place, standard, valueText, type Param } from './data'
import type { Link } from '../../store'

/** One line of text. The places are parts of the width and the height of the picture, from the left top corner. */
export type Line = { t: string; x: number; y: number; w: number; h: number }
/** How bright each point of the picture is, 0 to 255. */
export type Gray = { width: number; height: number; data: Uint8Array }
export type Shot = { lines: Line[]; gray: Gray }
/** Why a picture gives no effect. */
export type Why = 'none' | 'dark' | 'small' | 'language' | 'cut' | 'side' | 'unknown'
/** `check`: it was read, but it can be wrong. `missing`: it is in no picture, so it has its start value. */
export type Doubt = 'check' | 'missing'
export type Read = { name: string; on: boolean; vals: Link['vals']; doubts: Record<string, Doubt>; /** The numbers of its pictures. */ from: number[]; /** Why a person must look at the whole effect. */ notes: Note[] }
export type Note = 'locked' | 'switch' | 'twice' | 'more'

/** Some readers take a letter from another alphabet that looks the same. */
const TWINS = new Map([...'АВЕЅІКМНОРСТХУаеѕіорсху'].map((c, i) => [c, 'abesikmhopctxyaesiopcxy'[i]]))
const latin = (s: string) => s.replace(/\p{Script=Cyrillic}/gu, c => TWINS.get(c) ?? c)
/** Letters that look the same become the same. */
const fold = (s: string) => latin(s).toLowerCase().replace(/[^a-z0-9+]/g, '').replace(/[il]/g, '1').replace(/o/g, '0')
type Spot = Line & { right: number; mid: number; cy: number; f: string }
/** All places in parts of the width: a long phone and a short phone have the same rows. */
const spots = ({ lines, gray }: Shot): Spot[] => { const k = gray.height / gray.width; return lines.map(l => ({ ...l, y: l.y * k, h: l.h * k, right: l.x + l.w, mid: l.x + l.w / 2, cy: (l.y + l.h / 2) * k, f: fold(l.t) })) }

// ---- the picture: switches, chosen buttons, sliders ----
const at = ({ width, height, data }: Gray, x: number, y: number) => data[Math.min(height - 1, Math.max(0, Math.round(y * width))) * width + Math.min(width - 1, Math.max(0, Math.round(x * width)))]
const middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]

/** The round handle of the slider below a row, as a part of its line 0..1. Undefined: it is not in the picture. */
function handle(g: Gray, row: number, left: number): number | undefined {
  const W = g.width, x0 = Math.round((left - .0045) * W), x1 = W - x0, top = Math.round((row + .076) * W), end = Math.min(g.height - Math.round(.03 * W), Math.round((row + .112) * W)), r = Math.round(.0135 * W)
  let best = 0
  const spots: [x: number, y: number, how: number][] = []
  for (let y = top; y < end; y++) {
    for (let x = x0; x <= x1; x++) {
      // A full disc on an even ground: its points differ from the ground above and below it.
      const here = g.data[y * W + x]
      let least = 255
      for (const [dx, dy] of [[0, -.8], [0, .8], [.6, .55], [-.6, .55], [.6, -.55], [-.6, -.55]]) {
        const inside = g.data[Math.round(y + dy * r) * W + Math.round(x + dx * r)]
        if (Math.abs(inside - here) > 24) { least = 0; break }
      }
      if (!least) continue
      for (const [dx, dy] of [[0, -1.75], [0, 1.75], [1.24, -1.24], [-1.24, -1.24], [1.24, 1.24], [-1.24, 1.24]]) least = Math.min(least, Math.abs(g.data[Math.round(y + dy * r) * W + Math.round(x + dx * r)] - here))
      // The line of the slider goes on at one side of it.
      if (least > 21 && ![-2.4, 2.4].some(dx => { const lx = Math.round(x + dx * r), on = (dy: number) => g.data[(y + dy) * W + lx]; return lx > x0 && lx < x1 && [-1, 0, 1].some(dy => Math.abs(on(dy) - (on(-r) + on(r)) / 2) > 9) && Math.abs(on(-r) - on(r)) < 12 })) least = 0
      if (least > 21) spots.push([x, y, least]); best = Math.max(best, least)
    }
  }
  if (best < 22) return
  // The middle of all places where the disc fits.
  const good = spots.filter(s => s[2] > best * .85), [mx, my] = good.find(s => s[2] === best)!, near = good.filter(s => Math.abs(s[0] - mx) < r && Math.abs(s[1] - my) < r)
  return Math.min(1, Math.max(0, (near.reduce((n, s) => n + s[0], 0) / near.length - x0) / (x1 - x0)))
}
/** A switch between `x0` and `x1`: its knob has the color of the ground. Right = on. */
function isOn(g: Gray, x0: number, x1: number, cy: number): boolean | undefined {
  const ground = middle([-.036, -.032, .032, .036].flatMap(dy => [x0, (x0 + x1) / 2, x1].map(x => at(g, x, cy + dy)))), W = g.width
  let a = -1, b = -1
  // The edges of the switch have no knob in them, so all its rows together show the whole length. How high they are depends on the width of the phone and on the letters of the name.
  const seen = (x: number) => { for (let dy = -.028; dy < .02; dy += .002) if (Math.abs(at(g, x / W, cy + dy) - ground) > 30) return true; return false }
  // After a gap comes the info button.
  for (let x = Math.round(x0 * W); x <= x1 * W; x++) if (seen(x)) { if (a < 0) a = x; else if (x - b > .02 * W) break; b = x }
  const long = (b - a) / W
  if (a < 0 || long < .055 || long > .11) return
  const side = (x: number) => middle([-.008, -.004, 0, .004, .008].map(dy => Math.abs(at(g, x, cy + dy) - ground))), left = side(a / W + .026), right = side(b / W - .026)
  return Math.abs(left - right) < 30 ? undefined : right < left
}
/** The chosen one of some buttons in a row has another ground. */
function chosen(g: Gray, words: Spot[]): Spot | undefined {
  const ground = words.map(w => middle([[w.x - .012, 0], [w.right + .012, 0], [w.mid, -.024], [w.mid, .024]].map(([x, dy]) => at(g, x, w.cy + dy)))), most = Math.max(...ground), least = Math.min(...ground)
  return most - least < 40 ? undefined : words[ground.indexOf(most)]
}

// ---- one picture ----
type Part = Omit<Read, 'from' | 'notes'> & { locked: boolean; seen: boolean; /** The picture has a row that we do not have. */ more: boolean }
/** `name` is empty when the picture shows rows but no name: it goes on below the picture before it. */
export type Page = { part: Part | null; rows: Set<string>; why: Why | null; blend?: number; /** The rows of this picture as settings of another effect. */ as: (name: string) => Part }

const NAMES = Object.keys(FX), CATS = new Set(Object.values(FX).map(f => fold(f.cat)))
/** These sliders have other steps than ours. Measured is only the place of 1/4, their start value. */
const QUARTER: Record<string, number> = { 'D-Delay +': .775, Pumper: .773, Gater: .897 }
const NUMBER = /^([+-]?\d+(?:\.\d+)?)(%|dB|Hz|ms|st|bits|:1)?$/i
/** The text of a value box without spaces, with the usual slips of a text reader taken back. */
const clean = (s: string) => latin(s).replace(/[−–—]/g, '-').replace(/,/g, '.').replace(/[\s•·]+/g, '').replace(/^[|[(]+|[\])|]+$/g, '').replace(/^[oO](?=$|\.|%|dB)/, '0').replace(/\.[oO]/g, '.0')

function settings(name: string, all: Spot[], g: Gray): Part {
  const fx = FX[name], vals: Link['vals'] = {}, doubts: Record<string, Doubt> = {}, banded = name in BANDS, bands = banded ? BANDS[name].map((_, i) => i + 1) : [0]
  const put = (key: string, value: number | string, sure: boolean) => { vals[key] = value; if (!sure) doubts[key] = 'check' }
  const right = (l: Spot) => all.filter(o => o !== l && o.x > Math.max(l.right, .45) - .01 && Math.abs(o.cy - l.cy) < .026 && o.f !== 's010').sort((a, b) => a.x - b.x)
  const labels = (word: string) => all.filter(o => o.f === fold(word) && o.x < .4 && o.x > .03)
  const number = (p: Param, key: string, l: Spot, texts: string[]) => {
    const text = clean(texts.join(''))
    const knob = handle(g, l.cy, l.x), near = (p: Param, n: number) => knob === undefined || Math.abs(place(p, n) - knob) < .0145, bare = (s: string) => s.replace('+', '')
    // The text has the form of this value. Without a slider in the picture, a plus must be there too: a lost minus would show nothing.
    const like = (p: Param, n: number, text: string) => near(p, n) && bare(valueText(p, n)) === bare(text) && (knob !== undefined || p.min >= 0 || n <= 0 || text[0] === '+')
    if (p.u === 'beat') {
      const other = /^([\d.]+)(ms|Hz)$/i.exec(text), beat = /^(1\/\d+[T.]?)(beat)?$/i.exec(text)
      if (other) {
        const m = MS(p), n = Number(other[1]), ok = m.u.toLowerCase() === other[2].toLowerCase() && n >= m.min && n <= m.max
        if (!ok) return
        put(`${key} unit`, m.u, true)
        return put(`${key} ${m.u}`, n, like(m, n, other[1]))
      }
      const step = beat ? BEATS.findIndex(b => b.toLowerCase() === beat[1].toLowerCase()) : -1
      if (step >= 0) return put(key, step, step === 7 && QUARTER[name] !== undefined ? knob === undefined || Math.abs(QUARTER[name] - knob) < .0145 : near(p, step) && !(name in QUARTER))
      return knob === undefined ? undefined : put(key, Math.round(knob * p.max), false)
    }
    // Some readers put "1" before a minus: the edge of the box.
    const fixed = text.replace(/^1(?=-\d)/, ''), m = NUMBER.exec(fixed), n = m ? Number(m[1]) : NaN
    if (Number.isFinite(n) && n >= p.min && n <= p.max) return put(key, n, like(p, n, m![1]) && (!m![2] || m![2].toLowerCase() === p.u.replace(/ /g, '').toLowerCase()))
    if (knob === undefined) return
    // Only the slider tells it, and not to the last step.
    const x = p.log ? p.min * (p.max / p.min) ** knob : p.min + knob * (p.max - p.min)
    put(key, Number(Math.min(p.max, Math.max(p.min, x)).toFixed(p.dec)), false)
  }
  for (const band of bands) for (const p of fx.params) {
    const key = band ? p.n.replace('1', String(band)) : p.n
    if (banded && band > 1 && !/^1: /.test(p.n)) continue
    const l = labels(key)[0]
    if (l) { number(p, key, l, right(l).map(o => o.t)); continue }
    if (name === 'Visual EQ' && p.n === '1: Frequency') {
      // This row has only the number of the band, with its switch, its form and its frequency.
      const row = all.find(o => o.x < .25 && new RegExp(`(^|\\W|0|o)${band}$`, 'i').test(o.t.trim()) && right(o).some(r => /Hz$/i.test(r.t)))
      if (!row) continue
      const rest = right(row), form = ['Lowshelf', 'Peak', 'Highshelf', 'Lowpass', 'Highpass', 'Notch'].find(o => rest.some(r => r.f.endsWith(fold(o)))), hz = rest.filter(r => /Hz$/i.test(r.t)), on = isOn(g, .07, .2, row.cy)
      number(p, key, { ...row, x: .099 }, hz.map(o => o.t))
      if (form) put(`${band}: Type`, form, true)
      if (on !== undefined) put(`${band}: On`, on ? 'On' : 'Off', true)
    }
  }
  for (const d of fx.drops) {
    if (d.show === 'chips') {
      const words = d.o.map(([o]) => all.find(l => l.f === fold(o))).filter(l => l !== undefined)
      // No picture showed how a chosen chip looks there, so this one always gets a mark.
      if (words.length) { const pick = chosen(g, words); put(d.n, d.o.find(([o]) => fold(o) === pick?.f)?.[0] ?? d.d, false) }
      continue
    }
    const l = labels(d.n).find(l => right(l).length || d.show === 'switch')
    if (!l) continue
    if (d.show === 'switch') { const on = isOn(g, .8, .93, l.cy); if (on !== undefined) put(d.n, on ? 'On' : 'Off', true); continue }
    const words = right(l), found = d.o.map(([o]) => o).filter(o => words.some(w => w.f === fold(o)))
    if (d.show === 'two') {
      const pick = words.length === 2 && found.length === 2 ? chosen(g, words) : undefined
      if (pick) put(d.n, d.o.find(([o]) => fold(o) === pick.f)![0], true)
    } else if (found.length === 1) put(d.n, found[0], true)
    else {
      // Two readings side by side, or an arrow in the same line.
      const near = d.o.map(([o]) => o).filter(o => fold(words.map(w => w.t).join('')).includes(fold(o))).sort((a, b) => b.length - a.length)[0]
      if (near) put(d.n, near, false)
    }
  }
  if (ONE_KNOB.has(name)) {
    const l = all.find(o => Math.abs(o.mid - .5) < .06 && /^[\dO]{1,3}\s?%$/.test(o.t.trim())), n = l ? Number(clean(l.t).replace('%', '')) : NaN
    if (n >= 0 && n <= 100) put('amount', n / 100, true)
  }
  const ours = new Set(keysOf(name).map(fold))
  return { name, on: true, vals, doubts, locked: false, seen: true, more: name !== 'Visual EQ' && valued(all).some(l => !ours.has(l.f)) }
}

/** Every setting of an effect, with the names of the other bands. */
export const keysOf = (name: string): string[] => ONE_KNOB.has(name) ? ['amount'] : [
  ...(name in BANDS ? BANDS[name].flatMap((_, i) => FX[name].params.filter(p => /^1: /.test(p.n) && !(p.n === '1: Crossover' && i === 3)).map(p => p.n.replace('1', String(i + 1))).concat(name === 'Visual EQ' ? [`${i + 1}: Type`] : [])) : []),
  ...FX[name].params.filter(p => !(name in BANDS) || !/^1: /.test(p.n)).map(p => p.n), ...FX[name].drops.map(d => d.n)]

export function page(shot: Shot): Page {
  const all = spots(shot), g = shot.gray, as = (name: string) => settings(name, all, g), nothing = (why: Why): Page => ({ part: null, rows: new Set(), why, as })
  // The name stands in the middle, and its group below it.
  const below = (l: Spot) => all.find(o => CATS.has(o.f) && o.cy - l.cy > .025 && o.cy - l.cy < .1 && Math.abs(o.mid - l.mid) < .05)
  const plain = (s: string) => fold(s).replace(/\+/g, ''), central = all.filter(l => Math.abs(l.mid - .5) < .12), titles = central.filter(l => NAMES.some(n => plain(n) === plain(l.t)))
  const rowsOf = (part: Part) => new Set(Object.keys(part.vals))
  const get = all.map(l => /^Get access to (.+?) and other/i.exec(l.t)?.[1]).find(n => n && NAMES.some(x => fold(x) === fold(n))), locked = !!get || all.some(l => /^getmembersh/i.test(l.t.replace(/\s/g, '')))
  const title = titles.find(below) ?? titles.find(l => rowsOf(as(NAMES.find(n => plain(n) === plain(l.t))!)).size > 0)
  // The name and its group stand exactly in the middle. If not, a side of the picture is gone, and the places of the switches and the sliders are wrong.
  // One of the two is enough: around the dim name of an effect that is off, the reader sometimes takes a part of the ground too.
  if (title && ![title, below(title)].some(l => l && Math.abs(l.mid - .5) <= .02)) return nothing(g.width < 480 ? 'small' : 'side')
  const amount = all.find(l => l.f.endsWith(fold('Blend')) && l.x < .25), blend = amount && all.find(l => l.x > .7 && Math.abs(l.cy - amount.cy) < .03 && /^\d+\s?%$/.test(l.t))
  const wet = blend ? { blend: parseInt(blend.t) } : {}
  if (title || get) {
    // "D-Delay" and "D-Delay +" differ only in a sign. Their rows differ too.
    const same = title ? NAMES.filter(n => plain(n) === plain(title.t)) : [NAMES.find(n => fold(n) === fold(get!))!], reads = same.map(as).sort((a, b) => rowsOf(b).size - rowsOf(a).size || +(fold(b.name) === title?.f) - +(fold(a.name) === title?.f)), part = reads[0], rows = rowsOf(part)
    const on = title && isOn(g, .06, .19, title.cy)
    // Names of settings are gone, but there are values: another language.
    if (!rows.size && !locked && values(all)) return nothing(g.width < 480 ? 'small' : 'language')
    return { part: { ...part, on: on ?? true, seen: on !== undefined, locked }, rows, why: null, as, ...wet }
  }
  const known = NAMES.map(n => ({ n, rows: rowsOf(as(n)) })).sort((a, b) => b.rows.size - a.rows.size)[0]
  if (g.width < 480) return nothing('small')
  if (known.rows.size > 1 && values(all)) return { ...nothing(central.some(l => all.some(o => o !== l && CATS.has(o.f) && o.cy - l.cy > .025 && o.cy - l.cy < .1 && Math.abs(o.mid - l.mid) < .05)) ? 'unknown' : 'cut'), rows: known.rows, ...wet }
  // A name in the middle with a switch at its left, and values: an effect, but in another language.
  if (values(all) && central.some(l => Math.abs(l.mid - .5) < .02 && central.some(o => o.cy - l.cy > .03 && o.cy - l.cy < .1 && Math.abs(o.mid - .5) < .02) && isOn(g, .06, .19, l.cy) !== undefined)) return nothing('language')
  // Also a dark page has some white in it.
  const bright = g.data.filter((_, i) => i % 7 === 0).sort()
  if (bright[Math.floor(bright.length * .999)] < 110) return nothing('dark')
  return nothing('none')
}
/** The names at the left that have a number at the right. */
const valued = (all: Spot[]) => all.filter(l => l.x < .2 && /\p{L}{3}/u.test(l.t) && !l.f.endsWith(fold('Blend')) && all.some(v => v.x > .6 && l.right < v.x && /^[+-]?\d+([.,/]\d+)?\s*(%|dB|Hz|ms|st|beat|bits|:\s?1)?$/i.test(v.t.trim()) && Math.abs(l.cy - v.cy) < .026))
const values = (all: Spot[]) => valued(all).length

// ---- all pictures ----
/** The chain in the order of the pictures. A second picture of the same effect adds its settings. `lost`: pictures that gave nothing. */
export function chainOf(pages: Page[]): { chain: Read[]; lost: { at: number; why: Why }[]; blend?: number } {
  const chain: (Read & { rows: Set<string> })[] = [], lost: { at: number; why: Why }[] = []
  let blend: number | undefined
  pages.forEach((p, i) => {
    if (p.blend !== undefined) blend ??= p.blend
    const equal = (a: Part, b: Part | Read, keys: string[]) => keys.every(k => a.vals[k] === b.vals[k] || a.doubts[k] || b.doubts[k])
    let part = p.part, to = chain.at(-1)
    // Rows without a name belong to the effect of the picture before. Or to another one, when that one has a part of the same rows with the same values.
    if (!part && p.why === 'cut') {
      const fits = (e: typeof chain[number], least: number) => { const more = p.as(e.name), rows = Object.keys(more.vals), both = rows.filter(k => e.rows.has(k)); return rows.length >= p.rows.size && both.length >= least && equal(more, e, both) }
      to = to && to.from.at(-1) === i - 1 && fits(to, 0) ? to : chain.filter(e => fits(e, 1)).length === 1 ? chain.find(e => fits(e, 1)) : undefined
      if (to) part = { ...p.as(to.name), seen: false }
    }
    if (!part) return void lost.push({ at: i, why: p.why ?? 'none' })
    const rows = Object.keys(part.vals), both = to?.name === part.name && (!p.part || to.from.at(-1) === i - 1) ? rows.filter(k => to.rows.has(k)) : null
    if (to && both && (!part.seen || to.on === part.on) && equal(part, to, both)) {
      for (const k of rows) if (!to.rows.has(k) || to.doubts[k] && !part.doubts[k]) { to.vals[k] = part.vals[k]; if (part.doubts[k]) to.doubts[k] = part.doubts[k]; else delete to.doubts[k]; to.rows.add(k) }
      to.from.push(i)
      if (part.more && !to.notes.includes('more')) to.notes.push('more')
      // The same settings again: one effect with two pictures, or two effects that are equal.
      if (both.length === rows.length && p.part && !to.notes.includes('twice')) to.notes.push('twice')
      return
    }
    chain.push({ name: part.name, on: part.on, vals: { ...part.vals }, doubts: { ...part.doubts }, from: [i], rows: new Set(rows), notes: [...(part.locked ? ['locked' as const] : []), ...(part.seen ? [] : ['switch' as const]), ...(part.more ? ['more' as const] : [])] })
  })
  return { chain: chain.map(({ rows, ...e }) => {
    for (const k of keysOf(e.name)) {
      if (e.vals[k] === undefined && e.vals[`${k} unit`] === undefined) { e.vals[k] = standard(e.name, k) ?? 0; e.doubts[k] = 'missing' }
      else if (e.notes.includes('locked')) e.doubts[e.vals[`${k} unit`] ? `${k} ${e.vals[`${k} unit`]}` : k] ??= 'check'
    }
    return e
  }), lost, blend }
}
