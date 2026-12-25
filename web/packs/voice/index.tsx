import './voice.css'
import { AutoPitch } from './autopitch'
import { Effects } from './fx'
import { Harmonizer, Retune, VoiceChanger, VoiceCleaner } from './ai'

export const slots = { autopitch: AutoPitch, fx: Effects, voiceCleaner: VoiceCleaner, voiceChanger: VoiceChanger, harmonizer: Harmonizer, retune: Retune }
