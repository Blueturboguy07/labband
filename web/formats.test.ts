// The sizes beside the formats. From the main folder: node web/formats.test.ts
import { strict as is } from 'node:assert'
import { exportItems, exportTypes, sizeOf, sizeText } from './formats.ts'

// Files of a real export of 20 s with an end of 0.5 s: WAV 5.9 MB, MP3 at 320 kbit/s, M4A at 256 kbit/s.
is.equal(sizeOf('wav', 20), 20.5 * 288_000); is.equal(sizeOf('mp3', 20), 820_000); is.equal(sizeOf('m4a', 20), 656_000)
is.ok(sizeOf('flac', 60, .5) < sizeOf('flac', 60) && sizeOf('wav', 60, .5) === sizeOf('wav', 60), 'silence needs no room in a FLAC')
is.equal(sizeText(12_700_000), '12.7 MB'); is.equal(sizeText(900), '0.9 kB'); is.equal(sizeText(64_000), '64 kB'); is.equal(sizeText(99_800), '0.1 MB'); is.equal(sizeText(1_036_800_000), '1,036.8 MB')
is.deepEqual(exportItems(() => {}, 317).map(i => i.note), ['10.2 MB', '91.4 MB', '12.7 MB', undefined, undefined])
is.deepEqual(exportTypes(317, 1).map(i => i.size), ['about 10.2 MB', '91.4 MB', '12.7 MB', 'about 50.3 MB', 'about 7.1 MB'])
is.deepEqual(exportTypes(20, .5).map(i => i.size), ['about 0.7 MB', 'about 5.9 MB', 'about 0.8 MB', 'about 1.6 MB', 'about 0.2 MB'], 'the echoes of a short song can be more than a tenth of it')
is.deepEqual(exportItems(() => {}).map(i => i.note), Array(5).fill(undefined))
console.log('formats ok')
