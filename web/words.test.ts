// The wishes that a person writes for AutoMix and for the FX Preset Generator: "not" and "no" turn a wish around, the words work in the three languages, and an unknown text is not a wish.
import { strict as is } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, location: { hash: '' }, document: { ...events, hidden: false, documentElement: {} }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ wishOf, heard, IDEAS }, { fromWords, refine }, { speak, t }, { link }] = await Promise.all(['/packs/edit/automix.ts', '/packs/voice/presets.ts', '/lang/index.ts', '/packs/voice/state.ts'].map(f => vite.ssrLoadModule(f)))
const sign = Math.sign, mix = (text: string) => { const w = wishOf(text, []); return [...w.db.map(sign), sign(w.bright), sign(w.side - 1)].join() }
const LOUD = { voice: '1,0,0,0,0,0', drums: '0,1,0,0,0,0', bass: '0,0,1,0,0,0' }, QUIET = { voice: '-1,0,0,0,0,0', drums: '0,-1,0,0,0,0', bass: '0,0,-1,0,0,0', music: '0,0,0,-1,0,0' }, BRIGHT = '0,0,0,0,1,0', DARK = '0,0,0,0,-1,0', NOTHING = '0,0,0,0,0,0'
const check = (l: string, list: [string, string][]) => { speak(l); for (const [text, want] of list) is.equal(mix(text), want, `${l}: ${text}`) }

check('en', [
  ['louder vocals', LOUD.voice], ['drums are not loud enough', LOUD.drums], ['not enough bass', LOUD.bass], ['the vocals are too quiet', LOUD.voice], ['drums not so quiet', LOUD.drums], ['less quiet drums', LOUD.drums],
  ['less drums', QUIET.drums], ['the drums not so loud', QUIET.drums], ['drums not too loud', QUIET.drums], ['the bass is too loud', QUIET.bass], ['I don’t want loud drums', QUIET.drums], ["I don't like loud guitars", QUIET.music], ['quieter bass', QUIET.bass],
  ['make it brighter', BRIGHT], ['not so dark', BRIGHT], ['less warm', BRIGHT], ['not bright enough', BRIGHT], ['less bright', DARK], ['not too bright', DARK], ['too bright', DARK], ['too wide', '0,0,0,0,0,-1'], ['not so wide', '0,0,0,0,0,-1'], ['wider', '0,0,0,0,0,1'],
  ["don't make the drums louder", NOTHING], ['do not touch the vocals', NOTHING], ['more reverb on the vocals', NOTHING], ['make it like a sunrise', NOTHING], ['', NOTHING],
  ["don't touch the vocals, louder drums", LOUD.drums], ['louder drums but less bass', '0,1,-1,0,0,0'],
  // The own language also works when the app is in English.
  ['más fuerte la voz', LOUD.voice], ['menos bateria', QUIET.drums],
])
check('es', [
  ['Sube la voz', LOUD.voice], ['la voz no está fuerte', QUIET.voice], ['que la batería no suene tan fuerte', QUIET.drums], ['la batería no muy fuerte', QUIET.drums], ['baja la batería', QUIET.drums], ['menos bajo', QUIET.bass], ['más graves', LOUD.bass], ['la voz más alta y menos guitarras', '1,0,0,-1,0,0'],
  ['más brillante', BRIGHT], ['menos brillante', DARK], ['no tan brillante', DARK], ['demasiado oscuro', BRIGHT], ['más amplio', '0,0,0,0,0,1'], ['más limpio', '0,0,0,-1,0,1'], ['más eco en la voz', NOTHING], ['como un amanecer', NOTHING], ['louder drums', LOUD.drums],
])
check('pt', [
  ['Aumente a voz', LOUD.voice], ['a bateria não tão alta', QUIET.drums], ['voz mais baixa', QUIET.voice], ['abaixe a bateria', QUIET.drums], ['menos graves', QUIET.bass], ['voz mais alta mas menos bateria', '1,-1,0,0,0,0'],
  ['mais brilhante', BRIGHT], ['não tão brilhante', DARK], ['menos escuro', BRIGHT], ['mais aberto', '0,0,0,0,0,1'], ['mais limpo', '0,0,0,-1,0,1'], ['mais eco na voz', NOTHING], ['como um nascer do sol', NOTHING],
])

// The generator of presets.
const fx = (text: string) => fromWords(text).map(([n]: [string]) => n).join(), has = (l: string, text: string, want: string[], not: string[] = []) => { speak(l); const got = fx(text); for (const w of want) is.ok(got.includes(w), `${l}: ${text} has ${w}: ${got}`); for (const w of not) is.ok(!got.includes(w), `${l}: ${text} has no ${w}: ${got}`) }
for (const l of ['en', 'es', 'pt']) { speak(l); is.equal(fx('qwerty'), '', 'an unknown text makes no preset'); is.deepEqual(refine([link('Room', true)], 'qwerty', (n: string, v: object) => link(n, true, v)).map((x: { name: string }) => x.name), ['Room'], 'an unknown text changes nothing') }
has('en', 'warm voice without echo', ['EQ3-M'], ['Delay']); has('en', 'no more echo, wide', ['Vocal Doubler'], ['Delay']); has('en', "don't add echo, bright", ['EQ3-M'], ['Delay']); has('en', 'not too much echo, bright', ['EQ3-M'], ['Delay'])
has('en', 'no noise', ['Noise Gate']); has('en', 'remove the background noise', ['Noise Gate']); has('en', 'less harsh', ['DeEsser']); has('en', 'a bit of reverb', ['Studio Reverb']); has('en', 'professional', ['Clean Limiter']); has('en', 'not enough echo', ['Delay'])
has('es', 'voz limpia sin eco', ['Noise Gate'], ['Delay']); has('es', 'sin ruido', ['Noise Gate']); has('es', 'no quiero eco, más cálida', ['EQ3-M'], ['Delay']); has('es', 'reverberación', ['Studio Reverb']); has('es', 'profesional', ['Clean Limiter']); has('es', 'más agudos', ['EQ3-M'])
has('pt', 'voz limpa sem eco', ['Noise Gate'], ['Delay']); has('pt', 'não quero eco, voz quente', ['EQ3-M'], ['Delay']); has('pt', 'não coloque eco, robô', ['Bitcrusher'], ['Delay']); has('pt', 'sem ruído', ['Noise Gate']); has('pt', 'reverberação', ['Studio Reverb']); has('en', 'voz con eco', ['Delay'])
speak('en')
const names = (chain: string[], text: string) => refine(chain.map(n => link(n, true)), text, (n: string, v: object) => link(n, true, v)).map((l: { name: string }) => l.name)
is.deepEqual(names(['Room'], 'no noise'), ['Noise Gate', 'Room']); is.deepEqual(names(['Noise Gate', 'Room'], 'remove the noise'), ['Noise Gate', 'Room'], 'the gate that takes the noise away stays'); is.deepEqual(names(['Ping Pong Delay', 'Room'], 'no more echo'), ['Room'])

// The page shows examples when it knows no word. These examples must work.
for (const [file, key] of [['packs/edit/mix.tsx', 'AutoMix found'], ['packs/voice/fx.tsx', 'No known sound'], ['packs/voice/fx.tsx', 'Nothing changed']]) {
  const say = new RegExp(`'(${key}[^\\n]*?)'[ ,)\\]]`).exec(readFileSync(`${import.meta.dirname}/${file}`, 'utf8'))?.[1]
  is.ok(say, `${file} tells it`)
  for (const l of ['en', 'es', 'pt']) {
    speak(l)
    if (l !== 'en') is.notEqual(t(say!), say, `${key} in ${l}`)
    const words = [...t(say!).matchAll(/"([^"]+)"/g)].map(m => m[1])
    is.ok(words.length > 2)
    for (const w of words) is.ok(key.startsWith('Auto') ? heard(wishOf(w, [])) : key.startsWith('No known') ? fromWords(w).length : refine([link('Ping Pong Delay', true)], w, (n: string, v: object) => link(n, true, v)).length !== 1 || /eco|echo/.test(w), `${l}: ${w}`)
  }
}
for (const l of ['en', 'es', 'pt']) { speak(l); for (const i of IDEAS) is.ok(heard(wishOf(t(i), [])), `${l}: ${i}`) }
await vite.close()
console.log('words ok')
