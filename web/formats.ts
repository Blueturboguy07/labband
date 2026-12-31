import { locale } from './lang/index.ts'

/** The files that a song, a track or a stem can become. */
export type Format = 'm4a' | 'wav' | 'mp3' | 'flac' | 'ogg'
const LABELS: [Format, string][] = [['m4a', 'Export as M4A'], ['wav', 'Export as WAV'], ['mp3', 'Export as MP3'], ['flac', 'Export as FLAC'], ['ogg', 'Export as OGG']]
/** Bytes in one second. WAV: 48 kHz, stereo, 24 bit (wav.rs). MP3: 320 kbit/s (encode.rs). M4A: 256 kbit/s (M4a.kt, BeatDecoder.swift), but an iPhone takes less for a quiet sound.
 *  FLAC and OGG depend on the sound: 27 to 80 % of a WAV, and 100 to 235 kbit/s in eight songs. */
const RATE: Record<Format, number> = { wav: 48_000 * 2 * 3, mp3: 320_000 / 8, m4a: 256_000 / 8, flac: 48_000 * 2 * 3 * .55, ogg: 180_000 / 8 }
/** Size of the file in bytes. After its end, a song goes on until half a second is silent. `full`: the part of the time with sound, because silence needs no room in a FLAC or OGG. */
export const sizeOf = (format: Format, seconds: number, full = 1) => RATE[format] * (seconds + .5) * (format === 'flac' || format === 'ogg' ? full : 1)
/** The size is right within 10 %. Echoes can go on for 4 s, and that is much for a short song. */
const sure = (format: Format, seconds: number) => (format === 'wav' || format === 'mp3') && seconds >= 34.5
/** Like the phones count it: 1 MB = 1000000 bytes. */
export const sizeText = (bytes: number) => bytes < 99_500 ? `${Math.max(.1, bytes / 1e3).toLocaleString(locale(), { maximumFractionDigits: bytes < 9_950 ? 1 : 0 })} kB` : `${(bytes / 1e6).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
/** One line of a small menu for each format: the same words everywhere. `seconds` = the length of the song, for the size at the right. There is no room for "about", so FLAC and OGG have no size here. */
export const exportItems = (run: (format: Format) => void, seconds = 0) => LABELS.map(([format, label]) => ({ label, note: seconds > 0 && !/flac|ogg/.test(format) ? sizeText(sizeOf(format, seconds)) : undefined, run: () => run(format) }))
/** The list behind "Export" of a track: each format with its size. */
export const exportTypes = (seconds: number, full: number) => LABELS.map(([format]) => { const size = sizeText(sizeOf(format, seconds, full)); return { format, size: !seconds ? undefined : sure(format, seconds) ? size : `about ${size}` } })

/** The name of a song as the name of a file. */
export const fileName = (name: string) => name.replace(/[/\\:]/g, '-').replace(/^\.+/, '').trim() || 'Untitled'
