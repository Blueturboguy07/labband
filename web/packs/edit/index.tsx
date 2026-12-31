import { AutoMix, MixChanges } from './mix'
import { Automation, Lyrics } from './timeline'
import { Mastering } from './master'
import { BeatTempo, Exit, Export, ExportAs, Import, InputChannel, InputDevice, Latency, Save } from './project'
import { RegionTools, ToSampler } from './region'

export const slots = {
  toSampler: ToSampler,
  regionToolbar: RegionTools, automation: Automation, lyrics: Lyrics, studioMastering: Mastering, save: Save, exit: Exit,
  autoMix: AutoMix, mixChanges: MixChanges, exportAudio: Export, exportAs: ExportAs, import: Import, inputDevice: InputDevice, inputChannel: InputChannel, latency: Latency, beatTempo: BeatTempo,
}
