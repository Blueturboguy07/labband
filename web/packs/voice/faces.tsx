// Small pictures of the effects. All drawings are our own: grey rack units, colored pedals, one-knob boxes and a few with a moving line.
import type { ReactNode } from 'react'
import { FX, ONE_KNOB } from './data'

/** Color of a pedal or one-knob box. `ink` = dark text on a light color. */
export const TINT: Record<string, { bg: string; ink?: boolean }> = {
  Brighter: { bg: 'var(--track-5)', ink: true }, Echo: { bg: 'var(--track-2)', ink: true }, Punchy: { bg: 'var(--danger)', ink: true }, Room: { bg: 'var(--track-4)', ink: true },
  Bassy: { bg: 'var(--track-3)', ink: true }, Leveller: { bg: 'var(--track-7)', ink: true }, Dirty: { bg: '#33260a' }, Toasty: { bg: '#331808' },
  'GTR Squeeze': { bg: '#4a5062' }, 'Graphic EQ': { bg: '#b0a899', ink: true }, 'Chorus Ensemble': { bg: '#8cbdcc', ink: true }, 'Little Rock': { bg: '#7a3429' }, 'Phase 72': { bg: '#b25c16' },
  VibeToo: { bg: '#0a0838' }, 'Buzz Face': { bg: '#872a2c' }, 'Delta Driver': { bg: '#20366c' }, 'Distortion++': { bg: '#dfa850', ink: true }, 'House of Metal': { bg: '#1c1b1a' }, 'Mouse Pro': { bg: '#141a1e' }, 'Puff Pie': { bg: '#b8c3ce', ink: true }, 'Valve Screamer': { bg: '#0b5940' },
}
const spot = (a: number, r: number, x = 0, y = 0) => `${(x + Math.sin(a) * r).toFixed(1)} ${(y - Math.cos(a) * r).toFixed(1)}`
const angle = (f: number) => (f * 270 - 135) * Math.PI / 180
const arc = (from: number, to: number, r: (f: number) => number) => { const n = Math.max(2, Math.round((to - from) * 60)); return 'M' + Array.from({ length: n + 1 }, (_, i) => { const f = from + (to - from) * i / n; return spot(angle(f), r(f)) }).join('L') }
const steps = (n: number, make: (f: number, i: number) => ReactNode) => Array.from({ length: n }, (_, i) => make(i / (n - 1), i))

/** The marks around the big knob (radius 64), each box has its own. Parts up to `v` are strong. */
export function Marks({ name, v, color = '#000' }: { name: string; v: number; color?: string }) {
  const o = (f: number) => v > 0 && f <= v + .001 ? 1 : .15
  const lines = (r: (f: number) => number, w: number, key: string, dash?: string) => <g key={key} fill="none" stroke={color} strokeWidth={w} strokeDasharray={dash}><path d={arc(0, 1, r)} opacity=".15" />{v > .01 && <path d={arc(0, v, r)} />}</g>
  switch (name) {
    case 'Brighter': return <>{[5, 11, 17, 23].map((k, i) => lines(f => 67 + i + k * f, 2, `${k}`))}</>
    case 'Echo': return <>{steps(34, (f, i) => { const [x, y] = spot(angle(f), i % 2 ? 74 + f * 4 : 82 + f * 12).split(' '); return <circle key={i} cx={x} cy={y} r={1.6 + f * 5} fill={color} opacity={o(f)} /> })}</>
    case 'Punchy': return <>{steps(74, (f, i) => <path key={i} d={`M${spot(angle(f), 69)}L${spot(angle(f), 72 + 24 * f * Math.abs(Math.sin(f * 17)) ** 2 + 2)}`} stroke={color} strokeWidth="2.2" opacity={o(f)} />)}</>
    case 'Room': return <>{steps(13, (f, i) => { const a = i / 13, b = a + .035 + f * .04; return <path key={i} d={arc(a, Math.min(1, b), () => 74 + f * 5)} stroke={color} strokeWidth={6 + f * 12} fill="none" opacity={o(a)} /> })}</>
    case 'Bassy': return <>{steps(18, (f, i) => { const [x, y] = spot(angle(f), 68 + f * 4).split(' '); return <circle key={i} cx={x} cy={y} r={5 + f * 9} fill={color} opacity={o(f)} /> })}</>
    case 'Leveller': return <>{steps(92, (f, i) => <path key={i} d={`M${spot(angle(f), 70)}L${spot(angle(f), 77 + 13 * Math.abs(Math.sin(i * 1.9) * Math.cos(i * .37)))}`} stroke={color} strokeWidth="2" opacity={o(f)} />)}</>
    case 'Dirty': return <>{lines(f => 68 + f * 6, 2.4, 'a')}{lines(f => 72 + f * 12, 2.4, 'b', '26 5')}{lines(f => 76 + f * 18, 2.4, 'c', '11 5 3 5')}</>
    default: return <>{lines(f => 69 + f * 3, 2.4, 'a')}{lines(f => 74 + f * 8 + 6 * f * Math.sin(f * 24), 2.4, 'b')}</>
  }
}
export const dialColor = (name: string) => name === 'Dirty' ? '#ffaf13' : name === 'Toasty' ? '#ff6a10' : '#000'

const GREY = '#7b889a', PANEL = '#282c31'
const knob = (x: number, y: number, r = 5) => <g key={`${x},${y}`}><circle cx={x} cy={y} r={r} fill={GREY} /><path d={`M${x} ${y - r + .6}v${r * .55}`} stroke="#fff" strokeWidth=".8" /></g>
const drop = (x: number, y: number, r = 5) => <path key={`${x},${y}`} d={`M${x} ${y - r * 1.25}L${x + r * .72} ${y - r * .7}A${r} ${r} 0 1 1 ${x - r * .72} ${y - r * .7}Z`} fill="#fff" />
const bar = (x: number, y: number, w: number) => <g key={`b${x},${y}`}><rect x={x - w / 2} y={y - 2.5} width={w} height="5" rx="2.5" fill={GREY} /><path d={`M${x + w / 2 - 6} ${y - .8}l1.500 1.700 1.500-1.700`} stroke={PANEL} fill="none" strokeWidth=".8" /></g>
const row = (n: number, y: number, w: number, r: number, make: typeof knob) => Array.from({ length: n }, (_, i) => make(w * (i + .5) / n, y, r))

/** Effects that show a line or a shape: color and drawing for a box 64 or 44 wide. */
const SHOW: Record<string, [color: string, draw: (w: number) => ReactNode]> = {
  'Visual EQ': ['#00c6d1', w => <><path d={`M0 36L10 27L24 23L38 28L52 35L${w} 27`} />{[[10, 27], [24, 23], [38, 28], [52, 35]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2" fill="#fff" stroke="none" />)}</>],
  'Multi-Band Comp': ['#00c6d1', () => <g stroke="none"><path d="M8 22h18v29H8Z" fill="#137c86" /><path d="M28 27h8v24h-8ZM38 13h13v38H38ZM53 26h5v25h-5Z" fill="#3b4048" /></g>],
  'Clean Limiter': ['#00c6d1', () => <g stroke="none"><path d="M7 17h13v3h13v7h13v2h12v22H7Z" fill="#12636b" /><path d="M7 31h25v1.200H7ZM33 16h25v1.200H33Z" fill="#fff" /></g>],
  'Filter Echo +': ['#d95cf0', w => <>{[3, 7, 11, 15].map(r => <circle key={r} cx={w / 2} cy="24" r={r} opacity={1.15 - r / 18} />)}{[20, 24, 28].map(r => <path key={r} d={`M${w / 2 - r} 16q-4 8 0 16M${w / 2 + r} 16q4 8 0 16`} opacity={1.2 - r / 28} />)}</>],
  'ST Chorus': ['#2bd9de', w => <><circle cx={w / 2} cy="23" r="9.500" /><circle cx={w / 2 + 1.500} cy="24" r="11" opacity=".35" strokeWidth="3" /></>],
  DeEsser: ['#f5c02c', w => <g strokeDasharray="1 2.500">{[8, 11, 14, 17, 21, 26, 31, 36].map((x, i) => <path key={x} d={`M${x} ${12 + i * 1.600}V40`} opacity={i < 4 ? 1 : .4} />)}{w > 0 && null}</g>],
  'Noise Gate': ['#f5c02c', w => <path d={`M0 27C6 8 14 8 ${w * .55} 28S${w * .85} 40 ${w} 26`} />],
  'D-Delay +': ['#2bd9de', w => <>{[11, 18, 25].map(r => <path key={r} d={`M${w / 2 - r} 28a${r} ${r} 0 0 1 ${r * 2} 0`} opacity={1.300 - r / 22} />)}</>],
  'Ping Pong Delay': ['#22c98a', w => <><circle cx={w / 2} cy="24" r="8.500" />{[14, 20].map(r => <path key={r} d={`M${w / 2 - r} 15q-6 9 0 18M${w / 2 + r} 15q6 9 0 18`} opacity={1.100 - r / 26} />)}</>],
  'Studio Reverb': ['#ff6a10', w => <><circle cx={w / 2} cy="24" r="9" /><circle cx={w / 2} cy="24" r="13" opacity=".3" strokeWidth="5" /></>],
  'ST Tremolo': ['#ff6a10', w => <path d={`M${w * .75} 13C${w * .2} 15 ${w * .1} 20 ${w * .4} 24S${w * .95} 28 ${w * .7} 32S${w * .3} 35 ${w * .2} 37`} />],
  Bitcrusher: ['#b300ff', w => <path d={`M0 22h4v-4h8v4h4v5h4v6h5v5h5v3h6v-4h${w - 36}`} />],
  'BL Driver': ['#f0443a', w => <path d={`M0 20l4-5 2 4 4-6 3 7 3-3 3 9 3-4 3 11 3-5 4 9 3-4 3 4 ${w - 38 > 0 ? w - 38 : 2}-6`} strokeLinejoin="round" />],
  'Spring Reverb': ['#b300ff', w => <><path d={`M${w / 2} 23a2 2 0 1 1 3 2 5 5 0 1 1-7-6 8 8 0 1 1-1 10`} /><circle cx={w / 2 + 1} cy="24" r="13" opacity=".3" strokeWidth="5" /></>],
}

/** The picture of an effect, 56 px high. */
export function Face({ name, size }: { name: string; size?: number }) {
  const f = FX[name], w = f?.w || 48, tint = TINT[name], show = SHOW[name], label = <g fill={tint?.ink ? '#0006' : '#fff5'}>{tint || show ? <rect x={w / 2 - 6.500} y="3.500" width="13" height="2.600" rx="1.300" /> : <><rect x="4" y="3.500" width={Math.min(20, w * .4)} height="1.900" rx=".9" /><rect x="4" y="6.700" width="10" height="1.900" rx=".9" /></>}</g>
  let body: ReactNode
  if (ONE_KNOB.has(name)) body = <g transform={`translate(${w / 2} 32) scale(.22)`}><Marks name={name} v={1} color={dialColor(name)} /><circle r="64" fill={dialColor(name)} opacity={tint.ink ? 1 : .6} /><path d="M22 22 38 38" stroke="#fff" strokeWidth="6" /></g>
  else if (show) {
    const n = Math.max(1, Math.min(4, Math.round(f.params.length / 2))), on = name !== 'Visual EQ' && name !== 'Multi-Band Comp' && name !== 'Clean Limiter'
    body = <><g stroke={show[0]} strokeWidth="2.200" fill="none">{show[1](w)}</g>{on && Array.from({ length: n }, (_, i) => { const x = w * (i + .5) / n, y = 45 + i * 5 % 4; return <g key={i}><path d={`M${x} 42v8`} stroke={GREY} strokeWidth="2" /><path d={`M${x} ${y}V51`} stroke={show[0]} strokeWidth="2" /><path d={`M${x - 2} ${y}h4`} stroke="#fff" strokeWidth="1.200" /></g> })}</>
  } else if (tint) {
    const n = f.params.length
    body = name === 'Graphic EQ' ? <>{[13, 23, 33, 43].map((x, i) => <g key={x}><rect x={x - 1.300} y="15" width="2.600" height="20" rx="1.300" fill="#0003" /><rect x={x - 2.200} y={22 + i % 2 * 3} width="4.400" height="6" rx="1" fill="#fff" /></g>)}{drop(28, 46, 3)}</>
      : n < 2 ? drop(w / 2, 21, 5) : n === 2 && name !== 'GTR Squeeze' ? <>{drop(w / 2, 20, 5)}{drop(w / 2, 40, 3.200)}</> : <>{row(2, 20, w, 5, drop)}{row(n - 2, 40, w, 3.200, drop)}</>
  } else {
    const n = f?.params.length ?? 1, bars = f?.drops.filter(d => d.show !== 'chips').length ?? 0, per = w >= 56 ? n > 6 ? 4 : 3 : 2, top = Math.min(per, n === 4 && w < 56 ? 2 : n), rest = n - top, small = n > 3 || w < 56 && n > 1
    body = <>{n === 1 ? knob(w / 2, bars ? 26 : 30, 8) : <>{row(top, bars && rest ? 20 : 24, w, small ? 5 : 7, knob)}{rest > 0 && row(Math.min(4, rest), bars ? 33 : 39, rest < top ? w : w, 5, knob)}</>}{bars > 0 && bar(w / 2, 46, Math.min(30, w * .6))}</>
  }
  return <svg className="vx-face" viewBox={`0 0 ${w} 56`} width={size ? size : w} height={size ? size * 56 / w : 56} style={{ background: tint?.bg ?? PANEL }} aria-hidden="true">{label}{body}</svg>
}
