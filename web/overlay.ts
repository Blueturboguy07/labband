// Texts and stickers on a film. One function draws them for the edit page and for the video, so both show the same picture (contracts/CONNECTOR.md, "Text and stickers").
// No imports: web/overlay.test.ts runs this file alone.

/** `x`, `y`: the middle, in parts (0..1) of the picture of the film. `size`: height of the letters or side of the sticker, in parts of the width of the picture. `turn`: degrees. */
export type Spot = { x: number; y: number; size: number; turn: number }
export type Item = Spot & { id: number } & ({ kind: 'text'; text: string; color: string } | { kind: 'sticker'; name: string })
/** One line of a drawing in a square of 120 x 120. */
export type Stroke = [path: string, fill: string | null, line?: string, width?: number]
export type Sticker = { name: string; turn?: number; rows: Stroke[] }
export type Pen = Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'translate' | 'rotate' | 'scale' | 'measureText' | 'fillText' | 'fill' | 'stroke' | 'clearRect' | 'font' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'lineJoin' | 'lineCap' | 'textAlign' | 'textBaseline'>

/** The first size of a text and of a sticker. A text gets a new line after WIDE times its size. */
export const TEXT = .066, STICKER = .32, WIDE = 12.8, LINE = 1.25
const EM = 100, FONT = `600 ${EM}px "Albert Sans", system-ui, sans-serif`
/** The white edge around a sticker, like a paper sticker. */
export const EDGE = 9
const SIZES = { text: [.03, .6], sticker: [.08, 1.6] } as const

/** The lines of a text. They are measured at one size, so the breaks are the same on each phone and in the video. */
export function linesOf(pen: Pen, text: string) {
  pen.font = FONT
  const fits = (s: string) => pen.measureText(s).width <= WIDE * EM, lines: string[] = []
  for (const row of text.split('\n')) {
    let line = ''
    for (const word of row.match(/[^ ]* */g) ?? []) {
      if (fits((line + word).trimEnd())) { line += word; continue }
      if (line) lines.push(line.trimEnd())
      line = ''
      // A word that is longer than a line breaks in the middle.
      for (const letter of word) if (fits(line + letter)) line += letter; else { lines.push(line); line = letter }
    }
    lines.push(line.trimEnd())
  }
  return lines
}
/** Width and height in units of `size`. */
export function boxOf(pen: Pen, i: Item) {
  if (i.kind === 'sticker') return { w: 1, h: 1 }
  const lines = linesOf(pen, i.text)
  return { w: Math.max(.3, ...lines.map(l => pen.measureText(l).width / EM)), h: lines.length * LINE }
}
/** Where an item stands on a picture of `w` x `h` px. */
export const placeOf = (i: Spot, w: number, h: number) => ({ x: i.x * w, y: i.y * h, unit: i.size * w, turn: i.turn * Math.PI / 180 })

/** Draws all items on an empty picture. `path` makes the shape of a drawing (`new Path2D`). */
export function paint(pen: Pen, items: Item[], w: number, h: number, stickers: Sticker[], path: (d: string) => Path2D) {
  pen.clearRect(0, 0, w, h)
  for (const i of items) {
    const p = placeOf(i, w, h)
    pen.save()
    pen.translate(p.x, p.y)
    pen.rotate(p.turn)
    if (i.kind === 'text') {
      const lines = linesOf(pen, i.text)
      pen.scale(p.unit / EM, p.unit / EM)
      pen.fillStyle = i.color; pen.textAlign = 'center'; pen.textBaseline = 'alphabetic'
      // The middle of a line of this font is 0.35 above the feet of its letters.
      lines.forEach((l, n) => pen.fillText(l, 0, ((n - (lines.length - 1) / 2) * LINE + .35) * EM))
    } else {
      const s = stickers.find(s => s.name === i.name)
      if (s) {
        pen.scale(p.unit / 120, p.unit / 120)
        pen.rotate((s.turn ?? 0) * Math.PI / 180)
        pen.translate(-60, -60)
        pen.lineJoin = pen.lineCap = 'round'
        const rows = s.rows.map(r => [path(r[0]), r] as const)
        for (const [shape, [, fill, , width = 0]] of rows) { pen.lineWidth = width + EDGE; pen.fillStyle = pen.strokeStyle = '#fff'; pen.stroke(shape); if (fill) pen.fill(shape) }
        for (const [shape, [, fill, line, width = 0]] of rows) { if (fill) { pen.fillStyle = fill; pen.fill(shape) } if (line) { pen.lineWidth = width; pen.strokeStyle = line; pen.stroke(shape) } }
      }
    }
    pen.restore()
  }
}

type Point = { x: number; y: number }
/** Fingers move, grow and turn an item. `was`: the item and the fingers when the newest finger came. `w`, `h`: the picture on the page (px). */
export function pull<T extends Item>(was: T, from: Point[], to: Point[], w: number, h: number): T {
  const middle = (p: Point[]) => ({ x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length })
  const a = middle(from), b = middle(to), part = (v: number) => Math.max(0, Math.min(1, v))
  const next = { ...was, x: part(was.x + (b.x - a.x) / w), y: part(was.y + (b.y - a.y) / h) }
  if (from.length < 2 || to.length < 2) return next
  const arm = (p: Point[]) => [p[1].x - p[0].x, p[1].y - p[0].y], [ax, ay] = arm(from), [bx, by] = arm(to), [low, high] = SIZES[was.kind]
  next.size = Math.max(low, Math.min(high, was.size * Math.hypot(bx, by) / Math.max(1, Math.hypot(ax, ay))))
  const turn = was.turn + (Math.atan2(by, bx) - Math.atan2(ay, ax)) * 180 / Math.PI, right = Math.round(turn / 90) * 90
  // It holds a little when it stands straight.
  next.turn = ((Math.abs(turn - right) < 4 ? right : turn) % 360 + 360) % 360
  return next
}
