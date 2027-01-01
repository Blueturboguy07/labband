// Writes the notes of a track as a standard MIDI file (format 0, 480 ticks a beat).
import { barSeconds, beatSeconds, loopSeconds, project, songEnd, type Project, type Region, type Track } from './store'
import { source } from './engine'
import { REAL_KIT, drums, force, keys, sampler, stepSeconds } from './packs/beats/song'
import { drumNotes, programOf } from './packs/beats/gm'
import { isPhone, run, shareOut } from './studio'

/** Sounds of our drum rows as General MIDI drum notes. */
const GM = [36, 37, 38, 39, 40, 41, 42, 45, 46, 63, 49, 56]
export type Hit = { at: number; dur: number; m: number; v: number }   // song seconds
/** All notes of a track in song time, with loops and patterns written out. `raw`: drums as the number of our sound, not as a MIDI note. `p` is the song of the track: the Library exports a song that is not open. */
export function hitsOf(t: Track, raw = false, p: Pick<Project, 'tempo' | 'beats' | 'note' | 'tracks'> = source()): Hit[] {
  const beat = beatSeconds(p), step = stepSeconds(p), out: Hit[] = []
  for (const r of t.regions) {
    const end = r.start + loopSeconds(p, r)
    if (r.pattern !== undefined) {
      const d = drums(t), pat = d.patterns[r.pattern], n = pat.bars * 16, late = d.swing / 100 * step * .66, skip = Math.round((r.offset ?? 0) / step) // a sliced region starts inside its pattern
      for (let base = r.start; base < end - .001; base += Math.min(r.dur, n * step) || barSeconds(p)) for (let i = 0; i < n && i * step < r.dur - .001; i++) {
        const at = base + i * step + (i % 2 ? late : 0)
        if (at < end - .001) pat.rows.forEach((row, k) => { const hit = row[(i + skip) % n]; if (hit !== '0') out.push({ at, dur: step * .9, m: raw ? d.sounds[k] : GM[d.sounds[k]], v: force(hit) }) })
      }
    } else for (let base = r.start; base < end - .001; base += r.dur) for (const x of r.notes ?? []) {
      const at = base + x.t * beat, stop = Math.min(base + r.dur, end)
      if (x.t > -.01 && at < stop - .001) out.push({ at, dur: Math.min(x.d * beat, stop - at), m: x.m, v: x.v })
    }
  }
  return out.sort((a, b) => a.at - b.at)
}
/** The turns of the wheels in song time, for each copy of a loop. A region begins where its wheels stand, and behind it they are at rest. */
export function wheelsOf(regions: Region[], p: Pick<Project, 'tempo' | 'beats' | 'note' | 'tracks'> = source()): { at: number; k: 0 | 1; v: number }[] {
  const beat = beatSeconds(p), out: { at: number; k: 0 | 1; v: number }[] = []
  for (const r of regions) if (r.wheels?.length) for (let base = r.start, end = r.start + loopSeconds(p, r); base < end - .001; base += r.dur) {
    const stop = Math.min(base + r.dur, end)
    for (const k of [0, 1] as const) {
      const all = r.wheels.filter(w => w.k === k), first = all.findLast(w => w.t <= 0)?.v ?? 0, own = all.filter(w => w.t > 0 && base + w.t * beat < stop - .001)
      if (first) out.push({ at: base, k, v: first })
      for (const w of own) out.push({ at: base + w.t * beat, k, v: w.v })
      if (own.at(-1)?.v ?? first) out.push({ at: stop, k, v: 0 })
    }
  }
  return out.sort((a, b) => a.at - b.at)
}
export function midiFile(t: Track): Uint8Array {
  const p = project.get(), end = songEnd(p) - .001, ticks = 480 * p.tempo / 60, hits = hitsOf(t).filter(h => h.at < end)
  // The drums of a ready kit are drums for all apps. The name of the kit goes along, so LabBand finds it again.
  const own = t.kind === 'sampler' ? drumNotes(sampler(t), hits.map(h => h.m)) : undefined, kit = own && !sampler(t).own ? sampler(t).kit ?? '' : ''
  const channel = own || t.kind === 'drums' || t.kind === 'instrument' && keys(t).inst === REAL_KIT ? 9 : 0
  const vlq = (n: number) => { const b = [n & 127]; while (n >>= 7) b.unshift(n & 127 | 128); return b }
  const events: [number, number[]][] = hits.flatMap(h => { const m = own?.get(h.m) ?? h.m; return [[Math.round(h.at * ticks), [0x90 | channel, m, Math.max(1, Math.round(h.v * 127))]], [Math.round((h.at + h.dur) * ticks), [0x80 | channel, m, 0]]] as [number, number[]][] })
  for (const w of wheelsOf(t.regions)) if (w.at < end) { const n = Math.round(w.k ? w.v * 127 : 8192 + w.v * (w.v < 0 ? 8192 : 8191)); events.push([Math.round(w.at * ticks), w.k ? [0xb0 | channel, 1, n] : [0xe0 | channel, n & 127, n >> 7]]) }
  events.sort((a, b) => a[0] - b[0] || a[1][0] - b[1][0])
  const program = t.kind === 'instrument' ? programOf(keys(t)) : undefined
  const text = (kind: number, s: string) => { const b = [...new TextEncoder().encode(s)].slice(0, 120); return [0, 0xff, kind, b.length, ...b] }, tempo = Math.round(6e7 / p.tempo)
  // The place of the fader and of the pan knob. `levelsOf` in packs/beats/gm.ts reads them back: our name says that they are ours, 127 = the top of the fader.
  const set = (k: number, v: number) => [0, 0xb0 | channel, k, v], level = [...text(1, 'LabBand'), ...set(7, t.vol > 0 ? Math.max(1, Math.round(t.vol * 127)) : 0), ...set(10, t.pan < .5 ? Math.round(t.pan * 128) : 64 + Math.round((t.pan - .5) * 126))]
  const body = [...text(3, t.name), ...kit ? text(4, kit) : [], 0, 0xff, 0x51, 3, tempo >> 16 & 255, tempo >> 8 & 255, tempo & 255, 0, 0xff, 0x58, 4, p.beats, Math.log2(p.note), 24, 8, ...program === undefined ? [] : [0, 0xc0 | channel, program], ...level]
  let last = 0
  for (const [at, e] of events) { body.push(...vlq(at - last), ...e); last = at }
  body.push(0, 0xff, 0x2f, 0)
  const n = body.length
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 480 >> 8, 480 & 255, 0x4d, 0x54, 0x72, 0x6b, n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255, ...body])
}
/** Gives a file to the share sheet of the phone. A browser downloads it. */
export async function shareFile(name: string, bytes: Uint8Array, type: string) {
  if (isPhone) {
    const { result } = await run<{ path: string }>('file.write', { name: `export/${name}`, base64: btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')) })
    return shareOut({ path: result.path })
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type })); a.download = name; a.click(); URL.revokeObjectURL(a.href)
}
export const exportMidi = (t: Track) => shareFile(`${t.name.replace(/[^\w -]/g, '') || 'Track'}.mid`, midiFile(t), 'audio/midi')

/** One drum pattern as notes, for the preview in the grid. */
export function patternHits(t: Track, n: number) {
  const step = stepSeconds(project.get()), d = drums(t), pat = d.patterns[n], late = d.swing / 100 * step * .66
  return { seconds: pat.bars * 16 * step, hits: pat.rows.flatMap((row, k) => [...row].flatMap((c, i) => c === '0' ? [] : [[i * step + (i % 2 ? late : 0), step * .9, d.sounds[k], force(c)]])) }
}
