import './voice.css'
import { AutoPitch } from './autopitch'
import { Effects } from './fx'
import { VoiceChanger, VoiceCleaner } from './ai'
import { Harmonizer } from './harmony'
import { Retune, RetuneHelp } from './retune'

export const slots = { autopitch: AutoPitch, fx: Effects, voiceCleaner: VoiceCleaner, voiceChanger: VoiceChanger, harmonizer: Harmonizer, retune: Retune, retuneHelp: RetuneHelp }
