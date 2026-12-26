/** Is version `a` newer than `b`? The parts count as numbers: 0.1.10 is newer than 0.1.9. */
export function newer(a: string, b: string) {
  const [x, y] = [a, b].map(v => (v.match(/\d+/g) ?? []).map(Number))
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}
