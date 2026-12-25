// Cover pictures that we draw ourselves: a name always gives the same picture.
const kept = new Map<string, string>()
export const art = (s: string) => {
  const old = kept.get(s)
  if (old) return old
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const r = (n: number) => { h = Math.imul(h ^ h >>> 13, 1540483477) >>> 0; return h % n }
  const a = r(360), b = (a + 40 + r(90)) % 360, c = (a + 180 + r(60)) % 360, dark = `hsl(${a} 60% ${8 + r(10)}%)`, one = `hsl(${b} ${70 + r(25)}% ${50 + r(12)}%)`, two = `hsl(${c} ${65 + r(30)}% ${45 + r(18)}%)`, mid = `hsl(${a} 70% ${30 + r(15)}%)`
  const x = 10 + r(80), y = 10 + r(80), u = 10 + r(80), v = 10 + r(80), turn = r(360), n = 4 + r(7)
  const base = `linear-gradient(${turn}deg, ${dark}, ${mid})`
  const kinds = [
    `radial-gradient(circle at ${x}% ${y}%, ${one}, transparent 55%), radial-gradient(circle at ${u}% ${v}%, ${two}, transparent 50%), ${base}`,
    `repeating-linear-gradient(${turn}deg, transparent 0 ${n}%, ${dark} ${n}% ${n * 1.5}%), linear-gradient(${turn + 70}deg, ${one}, ${two})`,
    `repeating-radial-gradient(circle at ${x}% ${y}%, transparent 0 ${n}%, ${dark} ${n + .5}% ${n * 1.6}%), linear-gradient(${turn}deg, ${two}, ${one})`,
    `radial-gradient(circle at ${x}% ${y}%, ${dark} 0 ${12 + r(14)}%, transparent ${27 + r(6)}%), conic-gradient(from ${turn}deg at ${x}% ${y}%, ${one}, ${mid}, ${two}, ${dark}, ${one})`,
    `radial-gradient(ellipse 90% 34% at ${x}% ${60 + r(40)}%, ${two}, transparent 80%), radial-gradient(ellipse 80% 30% at ${u}% ${r(45)}%, ${one}, transparent 80%), ${base}`,
    `linear-gradient(${turn}deg, transparent 49.5%, ${one} 50% ${56 + r(16)}%, transparent 0), linear-gradient(${turn + 60 + r(60)}deg, transparent 58%, ${two} 58.5%), ${base}`,
  ]
  const out = kinds[r(kinds.length)]
  kept.set(s, out)
  return out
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
