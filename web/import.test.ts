// A file that does not come in: the person reads what to do, and the bug report gets the reason.
import { strict as is } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { say, faults } = await vite.ssrLoadModule('/device.ts')
const fault = (code: string, message: string) => say(Object.assign(new Error(message), { code }))

is.equal(fault('no_decoder', 'WMA, 3026b275'), 'This phone cannot open WMA files. Change it to MP3, WAV or M4A first')
is.equal(faults.at(-1), 'no_decoder: WMA, 3026b275')
is.match(fault('file_unread', 'mp3, SecurityException'), /Save it on the phone first/)
is.match(fault('phone_full', 'mp3, No space'), /^The phone is full\. Free/)
is.match(fault('not_found', 'mp3, FileNotFoundException'), /Choose it again/)
is.match(fault('busy', 'busy'), /Another window/)
// A place that takes only a sound gets a MIDI file: Android played its notes as a sound, without a word.
is.match(fault('midi_file', 'mid, notes'), /MIDI file\. Use Import in a song/)
// Both places that open one sound take their text from say().
for (const f of ['packs/edit/project.tsx', 'packs/beats/browse.tsx']) is.ok(!readFileSync(`${import.meta.dirname}/${f}`, 'utf8').includes('This file does not open'), f)
// A slow phone: 6 s in the decoder, 6 s in the core. The bar goes on all the time and is not at its end before the file.
const { importBar } = await vite.ssrLoadModule('/native.ts'), bars = Array.from({ length: 12 }, (_, s) => importBar(s * 1000, Math.min(1, s / 6), Math.max(0, (s - 6) / 6)))
is.ok(bars.every((b: number, i: number) => !i || b > bars[i - 1]) && bars[11] < .97, `${bars}`)
await vite.close()
console.log('import ok')
