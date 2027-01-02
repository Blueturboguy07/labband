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

// On a screen of 360 x 640 the knob of AutoPitch lay over the button for key and scale, and a tap on it did nothing.
assert.match(read('packs/voice/voice.css'), /\.vx-key, \.vx-key \+ \.vx-round \{ z-index: 1; \}/, 'the button for key and scale lies over the knob')
// Latency Fix at 360 x 640: "Start Test" was cut at the bottom and nobody reached "Advanced Settings". In Spanish "Empezar la prueba" was wider than its button.
assert.match(read('packs/edit/project.tsx'), /minWidth: width, width: 'max-content'/); assert.match(read('packs/edit/project.tsx'), /'ed-flow' : step === 1 \? 'ed-low' : 'ed-low up'/); assert.match(read('packs/edit/pack.css'), /\.ed-low \{[^}]*overflow-y: auto/)

// The Splitter: at 360 px "Kick, Snare, Cymbals, Toms, Other Drums, Others" stood in one row and was cut at both sides. On a phone of 568 x 320 the list showed only its first choice.
assert.match(read('packs/tools/split.tsx'), /<Para [^\n]*>\{SPLITS\[s\.split\]\[1\]\}<\/Para>/); assert.match(read('packs/tools/tx.css'), /\.wide \.tx-honest \{ height: 26px; \} \.wide \.tx-splits\.in \{ bottom: calc\(var\(--sb\) \+ 97px\); \}/)

// Report 4daf7a85: more colors for tracks. The seven of BandLab stay as they are. On each of ours white text is easy to read, its wave shows on its region as well as with those seven, and no two of all look the same.
const colorsOf = (kind: string) => [...theme.matchAll(new RegExp(`--${kind}-(\\d+): #([0-9a-f]{6});`, 'g'))].map(m => [+m[1], m[2].match(/../g)!.map(x => parseInt(x, 16) / 255)] as const), tracks = colorsOf('track')
const line = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, shine = (c: number[]) => .05 + .2126 * line(c[0]) + .7152 * line(c[1]) + .0722 * line(c[2])
const eye = (c: number[]) => { const [r, g, b] = c.map(line), [l, m, s] = [.4122 * r + .5363 * g + .0514 * b, .2119 * r + .6807 * g + .1074 * b, .0883 * r + .2817 * g + .63 * b].map(Math.cbrt); return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s] }
const apart = (a: number[], b: number[]) => { const x = eye(a), y = eye(b); return Math.hypot(...x.map((v, i) => v - y[i])) }, wave = (c: number[]) => shine(c) / shine(c.map(v => v / 2))
const choice = Array.from({ length: +/TRACK_COLORS = Array\.from\(\{ length: (\d+) \}/.exec(read('store.ts'))![1] }, (_, i) => i + 1)
assert.ok(choice.length >= 19)
for (const kind of ['track', 'mute']) assert.deepEqual(colorsOf(kind).map(c => c[0]), choice, `each color that a person can choose is in theme.css: --${kind}`)
assert.equal(tracks.slice(0, 7).map(c => c[1].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')).join(), '6c5cff,2f93f6,b300ff,00c67a,ffaf13,00c6d1,ff6a10', 'an old song keeps its colors')
const least = Math.min(...tracks.slice(0, 7).map(c => wave(c[1])))
for (const [n, c] of tracks.slice(7)) {
  assert.ok(1.05 / shine(c) >= 3, `white text on color ${n}`)
  assert.ok(wave(c) >= least - .02, `the wave of color ${n}`)
  for (const [k, other] of tracks) if (k !== n) assert.ok(apart(c, other) > .1, `colors ${n} and ${k} look different: ${apart(c, other)}`)
}

// A color name that no file sets gives no color: the headphones on the page of the effects looked the same with the monitoring on and off.
const all = globSync('**/*.{css,ts,tsx}', { cwd: import.meta.dirname }).filter(f => !f.includes('.test.')).map(read).join('\n'), sets = new Set([...all.matchAll(/(--[\w-]+)['"`]?\]?(?: as string\])?\s*[:,]/g)].map(m => m[1]))
assert.deepEqual([...new Set([...all.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]))].filter(n => !sets.has(n)), [], 'each color has a value')

// A song from another person can have a name of any length. Its question keeps the buttons on the screen.
assert.match(read('ui/ui.css'), /\.ask h2 \{[^}]*-webkit-line-clamp: 6/)

const { isDark } = await import('./look.ts')
assert.deepEqual([undefined, '', 'dark', 'light'].map(c => [isDark(c, false), isDark(c, true)]), [[false, true], [false, true], [true, true], [false, false]])
console.log('look: ok')
