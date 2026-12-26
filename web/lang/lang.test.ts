// Every text in web/ that a person can see needs a line in table.ts, or in names.txt when it is a name that stays English.
// It reads the source: texts between tags, and strings that begin with a capital letter or have a space. A lower-case word in a string is not found.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'vite'
import { TABLE } from './table.ts'
import { look, tableOf } from './index.ts'

const web = join(import.meta.dirname, '..')
const texts = (file: string) => {
  const found = new Set<string>()
  const add = (s: string) => {
    // Rows of a list, like the presets: name | text | values.
    if (s.includes('\n') && s.includes(' | ')) { for (const row of s.split('\n')) { const text = row.split(' | ')[1]; if (text) found.add(text) } return }
    s = s.replace(/\s+/g, ' ').trim()
    // Not a text: paths of pictures, styles, addresses.
    if (/[A-Za-z]{2}/.test(s) && !/^M[\d.]|^[\w-]+\(|[a-z]\(var|^:is\(|^\.|--/.test(s)) found.add(s)
  }
  const CODE = /^(className|style|d|viewBox|icon|name|src|type|stroke|fill|color|transform|id|role|origin|inputMode|points|accept|data-.*)$/
  const visit = (n: any): void => {
    if (Array.isArray(n)) return n.forEach(visit)
    if (!n || typeof n !== 'object' || !n.type || /^(Import|ExportAll|TS(Type|Literal|Interface|Union|Array|Tuple|Mapped|Index|Function))/.test(n.type)) return
    if (n.type === 'JSXText') return add(n.value)
    if (n.type === 'JSXAttribute' && CODE.test(n.name.name)) return
    if (n.type === 'Property') { if (n.computed || n.key.type === 'Literal') visit(n.key); return visit(n.value) }
    if (n.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator)) return [n.left, n.right].filter(x => x.type !== 'Literal').forEach(visit)
    if (n.type === 'SwitchCase') return visit(n.consequent)
    if (n.type === 'Literal') { if (typeof n.value === 'string' && (/^[\p{Lu}‘“]/u.test(n.value.trim()) || / /.test(n.value.trim()))) add(n.value); return }
    if (n.type === 'TemplateLiteral') {
      const s = n.quasis.map((q: any) => q.value.cooked).join('*')
      if (/(^|[ *])\p{Lu}\p{Ll}| \p{Ll}/u.test(s)) add(s)
      return visit(n.expressions)
    }
    for (const k in n) visit(n[k])
  }
  visit(parseSync(file, readFileSync(file, 'utf8')).program)
  return found
}

const names = new Set(readFileSync(join(import.meta.dirname, 'names.txt'), 'utf8').split('\n')), missing: string[] = []
for (const file of readdirSync(web, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && !f.startsWith('lang')))
  for (const text of texts(join(web, file))) if (!names.has(text) && look(text.replaceAll('*', '7'), tableOf('es')) === undefined) missing.push(`${file}: ${text}`)
if (process.argv[2] === 'list') { console.log(missing.join('\n')); process.exit() }
assert.deepEqual(missing, [], 'These texts have no line in web/lang/table.ts (English | Español | Português). A name that stays English goes into web/lang/names.txt.')

// Every line has three columns and stands once, and no value gets lost.
const rows = TABLE.split('\n').filter(l => l && !l.startsWith('#') || / \| /.test(l)).map(l => l.split(' | ')), marks = (s: string) => s.replace(/[^*#]/g, '').split('').sort().join('')
for (const r of rows) {
  assert.equal(r.length, 3, `three columns: ${r.join(' | ')}`)
  for (const to of r.slice(1)) { assert.ok(to.trim(), `a text for every language: ${r[0]}`); if (to !== '=') assert.equal(marks(to), marks(r[0]), `the same values: ${r.join(' | ')}`) }
}
const keys = rows.map(r => r[0])
assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], 'These texts stand twice in table.ts')

const es = tableOf('es'), pt = tableOf('pt')
assert.equal(look('Save', es), 'Guardar')
assert.equal(look('3 tracks', pt), '3 faixas')
assert.equal(look('Take 2', es), 'Toma 2')
assert.equal(look('Vocals, Drums', pt), 'Voz, Bateria')
assert.equal(look('publik is busy. Try again later. Your text stays here.', es), 'publik está ocupado. Prueba más tarde. Tu texto se queda aquí.')
// A name of the user stays as it is, also inside of a sentence.
assert.equal(look('\u2060Stop\u2060', es), '\u2060Stop\u2060')
assert.equal(look('Delete \u2060Stop\u2060', es), 'Eliminar \u2060Stop\u2060')
console.log(`lang: ${keys.length} texts`)
