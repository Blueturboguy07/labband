// The singers of the Voice Changer and the Harmonizer. Names, sounds and pictures are our own.
import type { ReactNode } from 'react'
import type { Print } from '../../engine'

export type Singer = { name: string; hair: 'short' | 'long' | 'curls' | 'waves' | 'bob' | 'beard'; skin: string; tint: string; cloth: string; sky: [string, string]; lamp: string; on?: 'hat' | 'cap' | 'shades' | 'phones'; voice: NonNullable<Print['voice']> }
export const SINGERS: Singer[] = [
  { name: 'Sunset Outlaw', hair: 'waves', skin: '#e8a98a', tint: '#ff7a3c', cloth: '#191320', sky: ['#5a7bd8', '#ff6a5a'], lamp: '#ffd1a0', voice: { throat: 3, grit: .15, bright: 1.5 } },
  { name: 'Groove Captain', hair: 'beard', skin: '#7a4a32', tint: '#101014', cloth: '#e6ebff', sky: ['#1a3fb0', '#8fb4ff'], lamp: '#ffffff', on: 'shades', voice: { throat: -2, bright: 1 } },
  { name: 'Copper Drifter', hair: 'beard', skin: '#a8683f', tint: '#231512', cloth: '#1c5a66', sky: ['#b0128a', '#1aa7a0'], lamp: '#ff5ad0', on: 'cap', voice: { throat: -3, grit: .3 } },
  { name: 'Late Night Bard', hair: 'short', skin: '#8a5636', tint: '#140c08', cloth: '#1a1010', sky: ['#7a2e08', '#f08a24'], lamp: '#ffc46a', on: 'cap', voice: { throat: -4, air: .25, bright: -2 } },
  { name: 'Satin Ghost', hair: 'short', skin: '#c88f76', tint: '#1a1026', cloth: '#2b1746', sky: ['#1a1038', '#7a2cc0'], lamp: '#ff8a3c', voice: { throat: -1, air: .7, bright: 1 } },
  { name: 'Electric Duchess', hair: 'bob', skin: '#d99ab8', tint: '#f3e6ff', cloth: '#2a1238', sky: ['#4a1a8a', '#ff3ca8'], lamp: '#7af0ff', on: 'phones', voice: { throat: 4, bright: 3, double: .35 } },
  { name: 'Golden Flame', hair: 'waves', skin: '#c47a4a', tint: '#2a1008', cloth: '#ffb02a', sky: ['#0a6aa8', '#ff8a2a'], lamp: '#ffe08a', voice: { throat: 2.5, grit: .25, bright: 1 } },
  { name: 'Comet Kid', hair: 'curls', skin: '#e8b49a', tint: '#2a1a2a', cloth: '#f06aa8', sky: ['#b03ce0', '#ffa0d8'], lamp: '#ffffff', voice: { throat: 1.5, bright: 2.5 } },
  { name: 'Moonlit Siren', hair: 'long', skin: '#4a5ac0', tint: '#0a0a18', cloth: '#1a1a40', sky: ['#c81a08', '#ff6a1a'], lamp: '#5a8aff', voice: { throat: 3, air: .5, double: .2 } },
  { name: 'Marble Knight', hair: 'short', skin: '#c88a78', tint: '#0c0c1a', cloth: '#10183a', sky: ['#0a1a6a', '#e02a4a'], lamp: '#6a9aff', voice: { throat: -5 } },
  { name: 'Dawn Countess', hair: 'waves', skin: '#e6b4b0', tint: '#f0d090', cloth: '#3a2a4a', sky: ['#6a1ab0', '#c87aff'], lamp: '#ffd0ff', voice: { throat: 5, air: .2, bright: 1 } },
  { name: 'Storm Rocker', hair: 'curls', skin: '#c08a6a', tint: '#120a0c', cloth: '#16090c', sky: ['#5a0818', '#e0203a'], lamp: '#ffe0e0', voice: { throat: -2, grit: .7 } },
  { name: 'Rose Meadow', hair: 'long', skin: '#e0a078', tint: '#8a4a1a', cloth: '#a05a20', sky: ['#a0601a', '#ffc46a'], lamp: '#fff0c0', on: 'hat', voice: { throat: 2, air: .35 } },
  { name: 'Night Rider', hair: 'beard', skin: '#a87058', tint: '#0c0a10', cloth: '#0a0c18', sky: ['#08103a', '#2a4ae0'], lamp: '#ff3a3a', voice: { throat: -3.5, grit: .15, double: .25, bright: -1 } },
]
export const CHOIR: Singer[] = [
  { name: 'Canyon Roamer', hair: 'long', skin: '#6a4030', tint: '#0c0808', cloth: '#14100e', sky: ['#c84a1a', '#ffc89a'], lamp: '#ffffff', voice: { throat: -1, bright: .5 } },
  { name: 'Glacier Queen', hair: 'long', skin: '#5ab0e8', tint: '#123a8a', cloth: '#0a5a7a', sky: ['#0a2a9a', '#2ae0b0'], lamp: '#a0fff0', voice: { throat: 2.5, air: .25, bright: 1.5 } },
  { name: 'Honey Oracle', hair: 'waves', skin: '#b06a3a', tint: '#2a1206', cloth: '#c8781a', sky: ['#8a2a04', '#ff9a1a'], lamp: '#ffe89a', voice: { throat: 1.5, air: .1 } },
  { name: 'Ruby Voyager', hair: 'short', skin: '#e07a8a', tint: '#3a0a1a', cloth: '#5a0a2a', sky: ['#3a0420', '#f01a5a'], lamp: '#ffa0c0', on: 'shades', voice: { throat: -2, bright: 1 } },
  { name: 'Evening Guard', hair: 'long', skin: '#c88aa8', tint: '#14081e', cloth: '#1a0e30', sky: ['#0e0a30', '#5a2ab0'], lamp: '#ff6aa8', voice: { throat: -3 } },
  { name: 'Moon Baroness', hair: 'bob', skin: '#d0c0e8', tint: '#e8e8ff', cloth: '#1a2050', sky: ['#101850', '#6a8aff'], lamp: '#ffffff', voice: { throat: 3, air: .4 } },
  { name: 'Cherry Siren', hair: 'waves', skin: '#f0a890', tint: '#d8301a', cloth: '#a0101a', sky: ['#1a0a30', '#b01a6a'], lamp: '#ff8a5a', voice: { throat: 2, grit: .08, bright: 2 } },
  { name: 'Granite Outlaw', hair: 'beard', skin: '#8ac04a', tint: '#0c1a08', cloth: '#0c2a10', sky: ['#04200c', '#8ae01a'], lamp: '#e0ff8a', on: 'hat', voice: { throat: -4.5, grit: .12 } },
]

const HAIR: Record<Singer['hair'], { back?: string; front: string }> = {
  short: { front: 'M33 42C31 24 40 18 51 18s19 7 17 24c-1-6-4-10-6-11-7 2-17 2-23-1-3 3-5 7-6 12Z' },
  long: { back: 'M50 15c-17 0-22 13-22 28 0 17-4 30-9 40h20c-3-10-3-30 0-40h22c3 10 3 30 0 40h20c-5-10-9-23-9-40 0-15-5-28-22-28Z', front: 'M33 47C31 26 39 18 51 18s19 8 17 29c-2-10-6-16-13-20-6 6-16 8-22 20Z' },
  waves: { back: 'M50 13c-19 0-25 13-24 26-7 7-3 14-6 21-2 7 2 13-3 20h24c-4-12-3-26-1-36h20c2 10 3 24-1 36h24c-5-7-1-13-3-20-3-7 1-14-6-21 1-13-5-26-24-26Z', front: 'M32 46c-3-16 6-29 19-29 14 0 20 12 17 29-2-8-4-13-9-17-8 1-18 3-22 5-3 4-4 8-5 12Z' },
  bob: { back: 'M50 14c-20 0-24 14-24 30 0 8-1 15-3 20h54c-2-5-3-12-3-20 0-16-4-30-24-30Z', front: 'M32 46C29 26 38 17 51 17s21 9 18 29l-3-13c-10 2-22 2-31 0Z' },
  curls: { front: 'M31 44c-6-3-6-10-1-13-2-7 4-12 9-11 3-6 11-7 15-3 7-3 13 2 13 8 6 3 6 11 2 14 1 3 0 5-2 7-1-8-4-12-8-14-8 2-15 2-22 0-3 3-5 7-6 12Z' },
  beard: { front: 'M34 40c-2-14 5-21 16-21s18 7 16 21c-2-6-4-9-7-10H41c-3 1-5 4-7 10Z M34.500 47c1 15 7 22 15.500 22s14.500-7 15.500-22c-3 5-6 7-9 7-3-1-10-1-13 0-3 0-6-2-9-7Z' },
}
const WEAR: Record<NonNullable<Singer['on']>, (s: Singer) => ReactNode> = {
  hat: s => <path d="M22 31c8 4 48 4 56 0-3 6-14 8-28 8s-25-2-28-8Z M35 31c0-12 6-18 15-18s15 6 15 18c-8 3-22 3-30 0Z" fill={s.cloth} />,
  cap: s => <path d="M33 36c-2-14 6-22 17-22s19 8 17 22c-10-4-24-4-34 0Z" fill={s.sky[0]} stroke={s.lamp} strokeOpacity=".4" />,
  shades: () => <path d="M36 42h11v3a5 5 0 0 1-10 0Z M53 42h11l-1 3a5 5 0 0 1-10 0Z M47 43h6" fill="#08080c" stroke="#08080c" />,
  phones: s => <path d="M32 45C30 24 39 15 50 15s20 9 18 30M29 42h5v13h-3a3 3 0 0 1-3-3Z M71 42h-5v13h3a3 3 0 0 0 3-3Z" fill="none" stroke={s.lamp} strokeWidth="3" />,
}
/** A singer on a stage, in the light of two lamps. */
export function Face({ s, size, round = 6 }: { s: Singer; size: number; round?: number }) {
  const id = s.name.replace(/\W/g, ''), hair = HAIR[s.hair]
  return <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ display: 'block', borderRadius: round, flex: 'none' }}>
    <defs>
      <linearGradient id={id + 'a'} x1="0" y1="0" x2="1" y2="1"><stop stopColor={s.sky[0]} /><stop offset="1" stopColor={s.sky[1]} /></linearGradient>
      <radialGradient id={id + 'b'}><stop stopColor={s.lamp} /><stop offset=".25" stopColor={s.lamp} stopOpacity=".55" /><stop offset="1" stopColor={s.lamp} stopOpacity="0" /></radialGradient>
      <linearGradient id={id + 'c'} x1="0" x2="1"><stop stopColor="#000" stopOpacity=".5" /><stop offset=".5" stopColor="#000" stopOpacity=".08" /><stop offset=".8" stopColor={s.lamp} stopOpacity=".1" /><stop offset="1" stopColor={s.lamp} stopOpacity=".75" /></linearGradient>
    </defs>
    <rect width="100" height="100" fill={`url(#${id}a)`} />
    <circle cx="16" cy="18" r="22" fill={`url(#${id}b)`} /><circle cx="86" cy="30" r="30" fill={`url(#${id}b)`} opacity=".8" />
    <path d="M0 70 30 0h8L10 100H0Z" fill={s.lamp} opacity=".12" />
    {hair.back && <path d={hair.back} fill={s.tint} />}
    <path d="M42 58h16v18H42Z" fill={s.skin} /><path d="M42 62c4 6 12 6 16 0v12H42Z" fill="#000" opacity=".3" />
    <path d="M4 104c2-20 20-26 37-31 4 6 14 6 18 0 17 5 35 11 37 31Z" fill={s.cloth} />
    <path d="M34 40c0-13 7-20 16-20s16 7 16 20c0 15-6 26-16 26S34 55 34 40Z" fill={s.skin} />
    <path d="M40 43.500c2-1.500 4.500-1.500 6 0M54 43.500c2-1.500 4.500-1.500 6 0M50 45l-1.500 6h3" stroke="#000" strokeOpacity=".55" strokeWidth="1.300" fill="none" strokeLinecap="round" />
    <path d="M45.500 56.500c2.500-1.500 6.500-1.500 9 0-2 3.500-7 3.500-9 0Z" fill="#5a1420" opacity=".8" />
    <path d={hair.front} fill={s.tint} />
    {s.on && WEAR[s.on](s)}
    <path d="M34 40c0-13 7-20 16-20s16 7 16 20c0 15-6 26-16 26S34 55 34 40Z" fill={`url(#${id}c)`} />
    <path d="M4 104c2-20 20-26 37-31 4 6 14 6 18 0 17 5 35 11 37 31Z" fill={`url(#${id}c)`} opacity=".7" />
    <path d="M58 65 72 98" stroke="#0a0a0c" strokeWidth="6" strokeLinecap="round" /><circle cx="56" cy="61" r="6.500" fill="#26262c" /><path d="M52 58a6 6 0 0 1 6-2" stroke="#fff" strokeOpacity=".6" strokeWidth="1.500" fill="none" strokeLinecap="round" />
  </svg>
}
