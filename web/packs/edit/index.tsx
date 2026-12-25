import { Automation, Lyrics } from './timeline'
import { Mastering } from './master'
import { Exit, Export, Import, InputDevice, Latency, Save } from './project'
import { RegionTools, ToSampler } from './region'

export const slots = {
  toSampler: ToSampler,
  regionToolbar: RegionTools, automation: Automation, lyrics: Lyrics, studioMastering: Mastering, save: Save, exit: Exit,
  exportAudio: Export, import: Import, inputDevice: InputDevice, latency: Latency,
}
