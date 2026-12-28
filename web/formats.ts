import { locale } from './lang/index.ts'

/** The files that a song, a track or a stem can become. */
export type Format = 'm4a' | 'wav' | 'mp3' | 'flac' | 'ogg'
const LABELS: [Format, string][] = [['m4a', 'Export as M4A'], ['wav', 'Export as WAV'], ['mp3', 'Export as MP3'], ['flac', 'Export as FLAC'], ['ogg', 'Export as OGG']]
/** Bytes in one second. WAV: 48 kHz, stereo, 24 bit (wav.rs). MP3: 320 kbit/s (encode.rs). M4A: 256 kbit/s (M4a.kt, BeatDecoder.swift).
 *  The size of FLAC and OGG depends on the sound: a number would be a guess. */
const RATE: Partial<Record<Format, number>> = { wav: 48_000 * 2 * 3, mp3: 320_000 / 8, m4a: 256_000 / 8 }
/** Size of the file in bytes, or null = only the file itself knows it. After its end, a song goes on until half a second is silent. */
export const sizeOf = (format: Format, seconds: number) => RATE[format] && seconds > 0 ? RATE[format] * (seconds + .5) : null
/** Like the phones count it: 1 MB = 1000000 bytes. */
export const sizeText = (bytes: number) => `${Math.max(.1, bytes / 1e6).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
/** One line of a menu for each format: the same words everywhere. `seconds` = the length of the song, for the size at the right. */
export const exportItems = (run: (format: Format) => void, seconds = 0) => LABELS.map(([format, label]) => { const size = sizeOf(format, seconds); return { label, note: size === null ? undefined : sizeText(size), run: () => run(format) } })
