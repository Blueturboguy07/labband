/** The files that a song, a track or a stem can become. */
export type Format = 'm4a' | 'wav' | 'mp3' | 'flac' | 'ogg'
const LABELS: [Format, string][] = [['m4a', 'Export as M4A'], ['wav', 'Export as WAV'], ['mp3', 'Export as MP3'], ['flac', 'Export as FLAC'], ['ogg', 'Export as OGG']]
/** One line of a menu for each format: the same words everywhere. */
export const exportItems = (run: (format: Format) => void) => LABELS.map(([format, label]) => ({ label, run: () => run(format) }))
