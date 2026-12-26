import { strict as is } from 'node:assert'
import { newer } from './newer.ts'
for (const [a, b, yes] of [['0.1.10', '0.1.9', true], ['0.1.9', '0.1.10', false], ['v0.2.0', '0.1.9', true], ['0.1.8', '0.1.8', false], ['1.0', '0.9.9', true], ['0.1', '0.1.0', false], ['', '0.1.8', false]] as const) is.equal(newer(a, b), yes, `${a} > ${b}`)
console.log('versions ok')
