// The sizes beside the formats. From the main folder: node web/formats.test.ts
import { strict as is } from 'node:assert'
import { exportItems, sizeOf, sizeText } from './formats.ts'

// Files of a real export of 20 s with an end of 0.5 s: WAV 5.9 MB, MP3 at 320 kbit/s, M4A at 256 kbit/s.
is.equal(sizeOf('wav', 20), 20.5 * 288_000); is.equal(sizeOf('mp3', 20), 820_000); is.equal(sizeOf('m4a', 20), 656_000)
is.equal(sizeOf('flac', 20), null, 'no guess'); is.equal(sizeOf('ogg', 20), null); is.equal(sizeOf('wav', 0), null, 'an empty song has no size')
is.equal(sizeText(12_700_000), '12.7 MB'); is.equal(sizeText(900), '0.1 MB'); is.equal(sizeText(1_036_800_000), '1,036.8 MB')
is.deepEqual(exportItems(() => {}, 317).map(i => i.note), ['10.2 MB', '91.4 MB', '12.7 MB', undefined, undefined])
is.deepEqual(exportItems(() => {}).map(i => i.note), Array(5).fill(undefined))
console.log('formats ok')
