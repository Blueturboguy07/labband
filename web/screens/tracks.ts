// What a track kind opens and how a new track starts.
import { addTrack, project, ui, type Track } from '../store'

const EDITORS: Record<string, string> = { drums: 'drumMachine', instrument: 'virtualInstruments', sampler: 'sampler', looper: 'looper' }
export const editorSlot = (kind: string) => EDITORS[kind] ?? null
export function openEditor(t: Track) {
  project.set({ selectedTrack: t.id })
  ui.set({ mini: false, panel: null, ...(EDITORS[t.kind] ? { slot: EDITORS[t.kind], trackView: null } : { trackView: t.id, slot: null }) })
}
/** A new voice track opens its editor at once. */
export function newVoice(name = 'Voice/Audio', kind = 'voice') { const id = addTrack(name, kind); ui.set({ screen: 'studio', trackView: id, slot: null, mixer: false }); return id }
export const selected = () => { const p = project.get(); return p.tracks.find(t => t.id === p.selectedTrack) ?? p.tracks[0] }
/** The selected track when it has this kind. */
export const useTrack = (kind: string) => project.use(p => { const t = p.tracks.find(t => t.id === p.selectedTrack); return t?.kind === kind ? t : null })
