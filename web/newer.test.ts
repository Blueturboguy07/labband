import { strict as is } from 'node:assert'
import { newer } from './newer.ts'
for (const [a, b, yes] of [['0.1.10', '0.1.9', true], ['0.1.9', '0.1.10', false], ['v0.2.0', '0.1.9', true], ['0.1.8', '0.1.8', false], ['1.0', '0.9.9', true], ['0.1', '0.1.0', false], ['', '0.1.8', false]] as const) is.equal(newer(a, b), yes, `${a} > ${b}`)
console.log('versions ok')
// iOS 16.0 to 16.3 cannot read a pattern that looks back. One such pattern, and the app does not start there.
import { readdirSync, readFileSync } from 'node:fs'
is.deepEqual(readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && /\(\?<[!=]/.test(readFileSync(`${import.meta.dirname}/${f}`, 'utf8'))), [])
console.log('patterns ok')
