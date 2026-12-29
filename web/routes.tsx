// Plug-in slots. To build a target screen: write a component and set it as `component` here.
// No other file needs a change. A component gets `close` and draws itself (use <Sheet> or a full overlay).
import type { ComponentType } from 'react'
import { Sheet } from './ui'
import { Feed, Home } from './screens/Create'
import { TakesHelp } from './screens/Takes'
import { SetKey } from './screens/Panel'
import { Hello } from './screens/Report'

export type SlotProps = { close: () => void }
export type Slot = { title: string; component?: ComponentType<SlotProps> }
const slot = (title: string, component?: ComponentType<SlotProps>): Slot => ({ title, component })

export const slots = {
  autopitch: slot('AutoPitch'),
  fx: slot('Effects'),
  mixer: slot('AutoMix'),
  mastering: slot('Mastering'),
  regionToolbar: slot('Region toolbar'),
  automation: slot('Automation'),
  lyrics: slot('Lyrics'),
  save: slot('Project Actions'),
  addSample: slot('Add Sample'),
  tuner: slot('Tuner'),
  retune: slot('Retune'),
  voiceCleaner: slot('Voice Cleaner'),
  voiceChanger: slot('Voice Changer'),
  guitar: slot('Guitar'),
  bass: slot('Bass'),
  looper: slot('Looper'),
  virtualInstruments: slot('Virtual Instruments'),
  sampler: slot('Sampler'),
  drumMachine: slot('Drum Machine'),
  palette: slot('Palette'),
  songStarter: slot('SongStarter'),
  import: slot('Import'),
  sounds: slot('Sounds'),
  beats: slot('Beats'),
  inputDevice: slot('Input Device'),
  inputChannel: slot('Input Channel'),
  latency: slot('Latency Fix'),
  help: slot('Help'),
  exportAudio: slot('Export'),
  splitter: slot('Splitter'),
  audioStretch: slot('AudioStretch'),
  metronomeTool: slot('Metronome'),
  voiceTrainer: slot('VoiceTrainer'),
  videoMix: slot('Video Mix'),
  aiVideo: slot('AI Video'),
  musicQuiz: slot('Music Quiz'),
  home: slot('Home', Home),
  feed: slot('Feed', Feed),
  library: slot('Library'),
  takes: slot('Takes', TakesHelp),
  setKey: slot('Set Key', SetKey),
  hello: slot('Welcome', Hello),
}
export type SlotId = keyof typeof slots

// Packs plug in here. Each web/packs/NAME/index.tsx exports `slots` (slot id -> component; new ids are allowed).
const packs = import.meta.glob<{ slots?: Record<string, ComponentType<SlotProps>> }>('./packs/*/index.tsx', { eager: true })
const fromPacks: Record<string, ComponentType<SlotProps>> = Object.assign({}, ...Object.values(packs).map(p => p.slots ?? {}))

export function SlotHost({ id, close }: { id: string; close: () => void }) {
  const Pack = fromPacks[id]
  if (Pack) return <Pack close={close} />
  const s = slots[id as SlotId]
  if (!s) return null
  if (s.component) return <s.component close={close} />
  return <Sheet top={600} onClose={close}>
    <div className="sheet-title" style={{ top: 32 }}>{s.title}</div>
    <p style={{ textAlign: 'center', marginTop: 90, color: 'var(--muted)' }}>This screen is not built yet.</p>
  </Sheet>
}
