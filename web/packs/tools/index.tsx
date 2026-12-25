import type { ComponentType } from 'react'
import type { SlotProps } from '../../routes'
import { useEffect } from 'react'
import { tx } from './parts'
import { enter, leave } from './deck'
import { Metronome, Tuner } from './tools'
import { Mastering } from './produce'
import { SplitRegion, Splitter } from './split'
import { SongStarter, Stretch, VideoMix, VoiceTrainer, Welcome, HelpPage } from './more'
import { Library } from './library'

/** Closing a tool forgets its view state. */
const tool = (Screen: ComponentType<SlotProps>) => function Tool({ close }: SlotProps) {
  useEffect(() => { enter(); return leave }, [])
  return <Screen close={() => { close(); tx.reset() }} />
}

export const slots = {
  tuner: tool(Tuner), metronomeTool: tool(Metronome), mastering: tool(Mastering), splitter: tool(Splitter), audioStretch: tool(Stretch),
  songStarter: tool(SongStarter), voiceTrainer: tool(VoiceTrainer), videoMix: tool(VideoMix), splitRegion: SplitRegion, library: Library, help: Welcome, helpPage: HelpPage,
}
