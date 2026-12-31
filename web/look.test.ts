// The light pages have a dark theme with the colors of BandLab, and no rule of these pages has a fixed color.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8')
const theme = read('theme.css'), names = (s: string) => Object.fromEntries([...s.matchAll(/(--light-[a-z]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]))
const [light, dark] = theme.split(':root.dark').map(names)
assert.deepEqual(Object.keys(dark ?? {}), Object.keys(light), 'every color of the light pages needs a dark one')
assert.equal(dark['--light-bg'], '#010101'); assert.equal(dark['--light-card'], '#101214'); assert.equal(dark['--light-fill'], '#262a2f'); assert.equal(dark['--light-text'], '#fff')

// White text on --light-text can not be seen in the dark theme: there --light-text is white.
for (const f of ['ui/ui.css', 'screens/screens.css', 'screens/crop.css', 'packs/tools/tx.css', 'packs/beats/beats.css'])
  for (const rule of read(f).match(/[^{}]*\{[^}]*background: var\(--light-text\)[^}]*\}/g) ?? []) assert.doesNotMatch(rule, /[; ]color: (#fff|var\(--light-card\))/, `${f}: ${rule.trim()}`)

// Two animations with one name: the last one wins everywhere (report c81d0101: the rings of the Looper turned beside their place).
const moves = globSync('**/*.css', { cwd: import.meta.dirname }).flatMap(f => [...read(f).matchAll(/@keyframes ([\w-]+)/g)].map(m => m[1]))
assert.ok(moves.length > 5)
assert.deepEqual(moves.filter((n, i) => moves.indexOf(n) < i), [], 'each animation has its own name')

// Such a rule makes each element that gets a new place compute the style of its whole inside again: half of the style time in a zoom of the song.
for (const f of globSync('**/*.css', { cwd: import.meta.dirname })) assert.doesNotMatch(read(f), /\[style/, `${f}: use a class`)
assert.doesNotMatch(read('screens/screens.css'), /\.song:has\(/, 'a new region would do the same for the whole song')

// A tab with a fixed place lies over its neighbour when the words are long and the text of the phone is large ("Explorar" over "Packs").
assert.doesNotMatch(read('packs/beats/browse.tsx'), /`bx-tab [^>]*style=\{/, 'tabs stand in a row')

const { isDark } = await import('./look.ts')
assert.deepEqual([undefined, '', 'dark', 'light'].map(c => [isDark(c, false), isDark(c, true)]), [[false, true], [false, true], [true, true], [false, false]])
console.log('look: ok')
