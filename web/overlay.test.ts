// Texts and stickers: the video shows them where the edit page shows them. From the main folder: node web/overlay.test.ts
import { strict as is } from 'node:assert'
import { boxOf, linesOf, paint, placeOf, pull, WIDE, type Item, type Pen } from './overlay.ts'
import { inside } from './film.ts'
import { STICKERS } from './packs/video/stickers.ts'

/** A canvas without a picture: each letter is 0.6 of the size wide. It writes down where the middle and the right end of a drawing come to stand. */
function canvas() {
  let m = [1, 0, 0, 1, 0, 0]
  const stack: number[][] = [], marks: { x: number; y: number }[] = [], times = (n: number[]) => { const [a, b, c, d, e, f] = m; m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f] }
  const mark = (x: number, y: number) => marks.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] })
  const pen = { save: () => stack.push(m), restore: () => { m = stack.pop()! }, translate: (x: number, y: number) => times([1, 0, 0, 1, x, y]), scale: (x: number, y: number) => times([x, 0, 0, y, 0, 0]), rotate: (a: number) => times([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]),
    measureText: (s: string) => ({ width: s.length * 60 }), fillText: (s: string, x: number, y: number) => { mark(x, y); mark(x + s.length * 30, y) }, fill: () => { mark(60, 60); mark(120, 0) }, stroke() {}, clearRect() {} } as unknown as Pen
  return { pen, marks }
}
const text = (more: Partial<Item> = {}) => ({ id: 1, kind: 'text', text: 'HELLO', color: '#fff', x: .5, y: .5, size: .066, turn: 0, ...more }) as Item
const items = [text(), text({ x: .12, y: .93, size: .2, turn: 37 }), text({ text: 'My new song is out now, listen to it', x: .7, y: .2, turn: 340 }), { id: 4, kind: 'sticker', name: 'Drum', x: .31, y: .77, size: .5, turn: 200 }, { id: 5, kind: 'sticker', name: 'DEMO', x: 1, y: 0, size: .1, turn: 0 }] as Item[]
const at = (w: number, h: number) => { const c = canvas(); paint(c.pen, items, w, h, STICKERS, d => d as unknown as Path2D); return c.marks }

// All page sizes and film shapes: the place on the page, times the scale, is the place in the PNG.
let worst = 0
for (const [width, height] of [[720, 1280], [1280, 720], [720, 720], [404, 720]]) for (const [w, h] of [[402, 714.67], [320, 568], [820, 1180], [1180, 820]]) {
  const box = inside({ width, height }, { x: 0, y: 0, w, h }), page = at(box.w, box.h), video = at(width, height), k = width / box.w
  is.equal(page.length, video.length); is.ok(page.length > 20)
  page.forEach((p, i) => { worst = Math.max(worst, Math.abs(p.x * k - video[i].x), Math.abs(p.y * k - video[i].y)) })
}
is.ok(worst < 2, `${worst} px beside its place`)
is.deepEqual(placeOf(items[0], 720, 1280), { x: 360, y: 640, unit: .066 * 720, turn: 0 })

// Lines: they break between words, a long word breaks in the middle, and an empty line stays.
const { pen } = canvas(), lines = (s: string) => linesOf(pen, s)
is.deepEqual(lines('HELLO'), ['HELLO'])
is.deepEqual(lines('My new song is out now, listen to it'), ['My new song is out', 'now, listen to it'])
is.deepEqual(lines('a\n\nb'), ['a', '', 'b'])
is.ok(lines('x'.repeat(50)).every(l => l.length * .6 <= WIDE)); is.equal(lines('x'.repeat(50)).join(''), 'x'.repeat(50))
is.deepEqual(boxOf(pen, items[0]), { w: 3, h: 1.25 })

// Fingers.
const p = (x: number, y: number) => ({ x, y }), one = pull(items[0], [p(100, 100)], [p(180.4, 242.94)], 402, 714.7)
is.deepEqual([one.x, one.y].map(v => +v.toFixed(3)), [.7, .7]); is.equal(one.size, .066)
is.deepEqual([pull(items[0], [p(0, 0)], [p(999, -999)], 402, 714)].map(i => [i.x, i.y]), [[1, 0]], 'the middle stays on the film, so nobody loses an item')
const two = pull(items[0], [p(100, 100), p(200, 100)], [p(150, 50), p(150, 250)], 402, 714)
is.deepEqual([two.turn, +two.size.toFixed(3), +(two.y * 714).toFixed(1)], [90, .132, 407])
is.equal(pull(items[0], [p(100, 100), p(200, 100)], [p(100, 100), p(200, 103)], 402, 714).turn, 0, 'nearly straight is straight')
is.equal(pull(items[0], [p(100, 100), p(101, 100)], [p(0, 100), p(400, 100)], 402, 714).size, .6)

// The set: 24 stickers with their own names, and each number in a path is a number.
is.equal(new Set(STICKERS.map(s => s.name)).size, 24)
for (const s of STICKERS) for (const [d] of s.rows) is.ok(/^M[-\d. a-zA-Z]+$/.test(d) && !/NaN|undefined/.test(d), s.name)
console.log(`texts and stickers ok (at most ${worst.toFixed(6)} px beside their place)`)
