// Cover pictures that we draw ourselves: a name always gives the same picture. As CSS on the pages, as an image for a file.
type Stop = [color: string, at: number]
type Layer = { linear: number; stops: Stop[]; repeat?: boolean } | { circle: [x: number, y: number]; size?: [w: number, h: number]; stops: Stop[]; repeat?: boolean } | { cone: number; at: [x: number, y: number]; stops: Stop[] }
const CLEAR = 'transparent'

function layers(s: string): Layer[] {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const r = (n: number) => { h = Math.imul(h ^ h >>> 13, 1540483477) >>> 0; return h % n }
  const a = r(360), b = (a + 40 + r(90)) % 360, c = (a + 180 + r(60)) % 360, dark = `hsl(${a} 60% ${8 + r(10)}%)`, one = `hsl(${b} ${70 + r(25)}% ${50 + r(12)}%)`, two = `hsl(${c} ${65 + r(30)}% ${45 + r(18)}%)`, mid = `hsl(${a} 70% ${30 + r(15)}%)`
  const x = 10 + r(80), y = 10 + r(80), u = 10 + r(80), v = 10 + r(80), turn = r(360), n = 4 + r(7)
  const base: Layer = { linear: turn, stops: [[dark, 0], [mid, 100]] }
  const spot = 12 + r(14), edge = 27 + r(6), low = 60 + r(40), high = r(45), band = 56 + r(16), cut = turn + 60 + r(60)
  const kinds: Layer[][] = [
    [{ circle: [x, y], stops: [[one, 0], [CLEAR, 55]] }, { circle: [u, v], stops: [[two, 0], [CLEAR, 50]] }, base],
    [{ linear: turn, repeat: true, stops: [[CLEAR, 0], [CLEAR, n], [dark, n], [dark, n * 1.5]] }, { linear: turn + 70, stops: [[one, 0], [two, 100]] }],
    [{ circle: [x, y], repeat: true, stops: [[CLEAR, 0], [CLEAR, n], [dark, n + .5], [dark, n * 1.6]] }, { linear: turn, stops: [[two, 0], [one, 100]] }],
    [{ circle: [x, y], stops: [[dark, 0], [dark, spot], [CLEAR, edge]] }, { cone: turn, at: [x, y], stops: [[one, 0], [mid, 25], [two, 50], [dark, 75], [one, 100]] }],
    [{ circle: [x, low], size: [90, 34], stops: [[two, 0], [CLEAR, 80]] }, { circle: [u, high], size: [80, 30], stops: [[one, 0], [CLEAR, 80]] }, base],
    [{ linear: turn, stops: [[CLEAR, 49.5], [one, 50], [one, band], [CLEAR, band]] }, { linear: cut, stops: [[CLEAR, 58], [two, 58.5]] }, base],
  ]
  return kinds[r(kinds.length)]
}

const kept = new Map<string, string>()
export const art = (s: string) => {
  const old = kept.get(s)
  if (old) return old
  const out = layers(s).map(l => {
    const stops = l.stops.map(([color, at]) => `${color} ${at}%`).join(', '), again = 'repeat' in l && l.repeat ? 'repeating-' : ''
    if ('linear' in l) return `${again}linear-gradient(${l.linear}deg, ${stops})`
    if ('cone' in l) return `conic-gradient(from ${l.cone}deg at ${l.at[0]}% ${l.at[1]}%, ${stops})`
    return `${again}radial-gradient(${l.size ? `ellipse ${l.size[0]}% ${l.size[1]}%` : 'circle'} at ${l.circle[0]}% ${l.circle[1]}%, ${stops})`
  }).join(', ')
  kept.set(s, out)
  return out
}

/** The same picture on a square canvas. */
export function drawArt(s: string, size: number) {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!
  canvas.width = canvas.height = size
  for (const l of layers(s).reverse()) {
    let fill: CanvasGradient
    g.save()
    if ('linear' in l) {
      const a = l.linear * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), half = size * (Math.abs(dx) + Math.abs(dy)) / 2, m = size / 2
      fill = g.createLinearGradient(m - dx * half, m - dy * half, m + dx * half, m + dy * half)
    } else if ('cone' in l) fill = g.createConicGradient((l.cone - 90) * Math.PI / 180, l.at[0] / 100 * size, l.at[1] / 100 * size)
    else {
      const [x, y] = l.circle.map(n => n / 100 * size), far = Math.hypot(Math.max(x, size - x), Math.max(y, size - y))
      g.translate(x, y)
      if (l.size) g.scale(l.size[0] / 100 * size, l.size[1] / 100 * size); else g.scale(far, far)
      fill = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    }
    const end = l.stops.at(-1)![1], rounds = 'repeat' in l && l.repeat ? Math.ceil(100 / end) : 1
    for (let k = 0; k < rounds; k++) l.stops.forEach(([color, at], i) => {
      const where = (at + k * end) / 100
      // A canvas mixes toward clear black. The neighbor's color without weight gives the same as CSS.
      const next = l.stops[i + 1]?.[0] ?? CLEAR, before = l.stops[i - 1]?.[0] ?? CLEAR, solid = next !== CLEAR ? next : before
      if (where <= 1) fill.addColorStop(where, color !== CLEAR ? color : solid !== CLEAR ? solid.replace(')', ' / 0)') : 'rgba(0,0,0,0)')
    })
    g.fillStyle = fill
    if ('circle' in l) g.fillRect(-1e4, -1e4, 2e4, 2e4); else g.fillRect(0, 0, size, size)
    g.restore()
  }
  return canvas
}
/** Icon of an AutoPitch effect (names of packs/voice/parts.tsx). */
export const PITCH_SETS = [
  ['Classic', 'Duet', 'Big Harmony', 'Natural', 'Third', 'Chip'],
  ['Modern Rap', 'Stone', 'Yummy', 'Play Card', 'Ocean', 'Telephone'],
  ['Simulacrum', 'Ultrashift', 'Hyper', 'Bitz', 'Amped', 'AppleX'],
  ['Robot', 'Futurescape', 'Krafty', 'Gorgon', 'Halo', 'Drone'],
]
const GLYPHS = ['diamond', 'glasses', 'waves', 'atom', 'rings', 'chip']
export const pitchGlyph = (name: string) => { const tab = Math.max(0, PITCH_SETS.findIndex(s => s.includes(name))); return GLYPHS[(Math.max(0, PITCH_SETS[tab].indexOf(name)) + tab) % 6] }
