// Our own effect presets. One line each: name | text | effects with the values that differ from their defaults | dB of make-up.
// The make-up goes into a Clean Limiter at the end, so no preset is much quieter than the dry voice and none clips. As in BandLab, phone sounds stay quiet.
import type { OwnPreset } from '../../store'
import { FX } from './data'
import { SOUND, english } from '../../lang/words'

export type Preset = OwnPreset
/** Tabs with presets of other people: their bar shows the author and a Save button. */
export const SHARED = new Set(['New', 'Trending', 'From LabBand'])
const TEXT = `
@New
East Bay Preset (lead) | Bright lead with a tight slap. | Noise Gate:Threshold=-42; EQ3-M:Low=-5,High=4; FBK Compressor:Threshold=4,Ratio=5,Gain=1.5; D-Delay:Time=2.6,Feedback=12,Wet Level=16; Studio Reverb:Mix=12,Size=20 | 3
Marlowe Preset (lead) | Dark, close lead vocal. | DeEsser:Threshold=-26; EQ3-M:Low=1,Mid=-2,High=-2,Mid Sweep=900; TecLab BA-2A:Squeeze=60,Gain=68; Space Maker:Mix=12,Size=4
Soul | Warm voice with a short room. | FBK Compressor:Threshold=5,Ratio=3,Gain=2.5; Tape Simulator:Drive=35,Flutter=8,Volume=0; Univerb:Mix=18
Cordero LA Mix | Finished vocal sound in one step. | Noise Gate:Threshold=-44; EZ EQ:High Pass=110,Frequency=3200,Gain=3,Low Pass=10000; DIGI Comp:Threshold=-20,Ratio=4; DeEsser:Threshold=-24; Studio Reverb:Mix=14; Ping Pong Delay:Mix=14,Feedback=22 | -1
NIGHTOWL PRESET | Wide, wet and dark. | EQ3-M:Low=-3,High=-3; ST Chorus:Speed=22,Depth=40; Ping Pong Delay:Mix=28,Feedback=38,Cutoff=5200; Studio Reverb:Mix=38,Size=70,Tone=55
Voice Memo | Small phone microphone. | EZ EQ:High Pass=380,Frequency=1800,Gain=5,Width=2,Low Pass=4200; Bitcrusher:Bits=9,Intensity=30,Mix=35; DIGI Comp:Threshold=-26,Ratio=8 | 1
Sunday 3.1 (RAW) V4 | Raw and loud. | Noise Gate:Threshold=-40; BL 1176:Input=20,Attack=1,Release=8; BL Driver:Drive=1.6,Volume=5,Tone=5000; EQ3-M:Low=-3,High=3 | 0
Haze | Slow wash behind the voice. | Filter Echo +:Mix=34,Feedback=46,Cutoff=3400; Studio Reverb:Mix=48,Size=85,Tone=60
Stereo Echo Bounce Delay | Echo from side to side. | EQ3-M:Low=-4; Ping Pong Delay:Mix=42,Feedback=46,Cutoff=7000,Spread=100
Glass Hook | Thin, shiny chorus voice. | Pitch Shifter:Shift=12,Mix=22; EQ3-M:Low=-8,High=6; ST Chorus:Speed=30,Depth=55; Studio Reverb:Mix=26,Tone=100 | 2
Low Tide | Deep double under the voice. | Pitch Shifter:Shift=-12,Mix=30; EQ3-M:Low=3,High=-2; FBK Compressor:Threshold=4,Gain=0.5; Space Maker:Mix=16,Size=6
Paper Choir | A soft group from one voice. | Multi Shifter:Dry=80,Fourth Up=20,Fifth Down=22,Octave Down=18; ST Chorus:Speed=18,Depth=50; Studio Reverb:Mix=36,Size=60 | 3
@Recommended
Clear Rap | Dry, loud and in front. | Noise Gate:Threshold=-42; EZ EQ:High Pass=100,Frequency=4200,Gain=3,Low Pass=10000; DIGI Comp:Threshold=-22,Ratio=6; DeEsser:Threshold=-24; Clean Limiter:Input=-5,Threshold=-5 | -5
Soft Pop | Smooth voice with a warm hall. | DeEsser:Threshold=-24; EQ3-M:Low=-3,High=3; FBK Compressor:Threshold=4,Ratio=4,Gain=1.5; Studio Reverb:Mix=24,Size=45 | 3
Octave Shadow | A low voice behind yours. | Pitch Shifter:Shift=-12,Mix=36; EQ3-M:Low=2,High=1; Studio Reverb:Mix=14
Slow Ballad | Long hall for slow songs. | FBK Compressor:Threshold=4,Ratio=3,Gain=2; EQ3-M:High=2; Studio Reverb:Mix=40,Size=80,Tone=75 | 2
Radio Pop | Loud and shiny. | EZ EQ:High Pass=120,Frequency=5200,Gain=4,Low Pass=10000; BL 1176:Input=18; Vocal Enhancer:Mix=40; Clean Limiter:Input=-4,Threshold=-5 | -7
Sub Boom | More low end for bass and kicks. | EQ3-M:Low=6,Mid=-2,Mid Sweep=400; Puff Pie:Volume=5,Tone=3,Sustain=4.8; Clean Limiter:Threshold=-6,Input=-8 | 11
Wide Double | Two takes left and right. | Vocal Doubler:Depth=45,Spread=100; FBK Compressor:Threshold=4,Gain=0.5 | 2
Clean Guitar | Light compression and room. | GTR Squeeze:Sustain=6,Volume=5; EQ3-M:Low=-2,High=2; Univerb:Mix=18 | 9
Drum Glue | Holds a drum loop together. | BL 1176:Input=17,Attack=6,Release=7; Tape Simulator:Drive=40,Flutter=0,Volume=0 | -5
@Trending
Blue Hour Lead | Soft, wide and tuned feeling. | DeEsser:Threshold=-26; EQ3-M:Low=-4,High=4; Vocal Doubler:Depth=28; Ping Pong Delay:Mix=18,Feedback=30; Studio Reverb:Mix=28,Size=55
Basement Take | Rough room and tape. | Tape Simulator:Drive=62,Flutter=22; EQ3-M:Low=-2,High=-3; Univerb:Mix=30
Rage Stack | Hard and wide. | Noise Gate:Threshold=-38; BL Driver:Drive=3.2,Volume=4.6,Tone=7000; DIGI Comp:Threshold=-28,Ratio=10; Vocal Doubler:Depth=38 | -2
Whisper Tape | Very close, very soft. | Noise Gate:Threshold=-54; TecLab BA-2A:Gain=85.5,Squeeze=85; EZ EQ:High Pass=140,Frequency=7000,Gain=4,Low Pass=10000; Tape Simulator:Drive=30,Flutter=14,Volume=0
Phone Hook | Phone voice for an intro. | EZ EQ:High Pass=420,Frequency=1500,Gain=6,Width=2,Low Pass=3400; Distortion++:Distortion=1.4,Volume=5
Late Train | Echo that goes away slowly. | EQ3-M:Low=-3; Filter Echo +:Mix=36,Feedback=58,Cutoff=4200; Studio Reverb:Mix=18
Angel Stack | High voices above you. | Pitch Shifter:Shift=12,Mix=30; ST Chorus:Speed=26,Depth=60; Studio Reverb:Mix=42,Size=70,Tone=100
Trunk Test | Heavy low end. | EQ3-M:Low=7,High=2; DIGI Comp:Threshold=-20,Ratio=5; Clean Limiter:Threshold=-7,Input=-8 | -5
Half Asleep | Slow vibrato and tape. | VibeToo:Speed=1.2,Depth=2.4; Tape Simulator:Drive=48,Flutter=46; Studio Reverb:Mix=30,Tone=45
@From LabBand
First Verse | The sound for a verse. | Noise Gate:Threshold=-44; EQ3-M:Low=-4,High=3; FBK Compressor:Threshold=4,Ratio=4,Gain=1.5; Studio Reverb:Mix=10 | 2
Big Chorus | The sound for a chorus. | EQ3-M:Low=-4,High=4; Vocal Doubler:Depth=40; FBK Compressor:Threshold=5,Gain=1; Studio Reverb:Mix=26,Size=50; Ping Pong Delay:Mix=16 | 5
Ad Lib Space | Far away words between lines. | EZ EQ:High Pass=300,Frequency=2600,Gain=3,Low Pass=7000; Ping Pong Delay:Mix=46,Feedback=48; Studio Reverb:Mix=40,Size=70 | 2
Bridge Drop | Filtered voice for a break. | Multi Filter:Frequency=900,Resonance=3; Space Maker:Mix=26,Size=8
Talk Box | Moves with your voice. | Auto Wah:Depth=70,Amount=80,Sensitivity=60; BL Driver:Drive=2,Volume=5
Stadium | Big, long and wide. | EQ3-M:Low=-2,High=3; D-Delay:Time=1,Feedback=34,Wet Level=26; Studio Reverb:Mix=46,Size=95 | 2
@Vocals
Vocal Leveler | Clean limiting for an even level. | Vocal Enhancer:Mix=22; Graphic EQ:100 Hz=-4,3.2k Hz=2; DeEsser:Threshold=-24; Clean Limiter:Input=-4,Threshold=-7
Vocal Chorus | Bright, shimmering voice. | FBK Compressor:Threshold=4,Ratio=4,Gain=1.5; Space Maker:Mix=12,Size=8.8; ST Chorus:Speed=32,Depth=60
Vocal Octaver | Deep and dark. | Dual Octaver:Low Octave=6,Sub Octave=2,Mix=5; Valve Screamer:Drive=2,Volume=5; Dimension B:Preset=02 | 13
Vocal Phase | A little movement and reverb. | Phase 45:Speed=2.4; Space Maker:Mix=8,Size=8,Dampening=5700
Close Whisper | Every breath is in front. | Noise Gate:Threshold=-56; TecLab BA-2A:Gain=83,Squeeze=88; EQ3-M:Low=-3,High=4 | 4
Podcast | Clear speech. | Noise Gate:Threshold=-46; EZ EQ:High Pass=90,Frequency=3000,Gain=2.5,Low Pass=10000; DIGI Comp:Threshold=-24,Ratio=4,Release=300; DeEsser:Threshold=-22 | -1
Megaphone | Loud street speaker. | EZ EQ:High Pass=600,Frequency=1600,Gain=9,Width=1.5,Low Pass=3600; Distortion++:Distortion=3.6,Volume=4.8 | 6
Church Voice | A voice in a stone church. | EQ3-M:Low=-3; Space Maker:Type=Church,Mix=44,Size=10,Dampening=5200
Robot Friend | Metal voice. | Bitcrusher:Bits=6,Intensity=62,Mix=80; Phase 72:Speed=6
@Enhanced
Air Lift | More breath and light. | Exciter:Tune=5200,Harmonics=60,Mix=-6; EQ3-M:High=4
Loud Master | Level for a finished song. | EQ3-M:Low=1,High=1.5; DIGI Comp:Threshold=-14,Ratio=2.5; Clean Limiter:Input=-3,Threshold=-5 | -6
Punch Up | More attack. | BL 1176:Input=18,Attack=8,Release=8; EQ3-M:Low=2,High=2 | -4
Clean Up | Takes noise and boom away. | Noise Gate:Threshold=-44; EZ EQ:High Pass=130,Gain=0,Low Pass=10000; DeEsser:Threshold=-24
Wide Screen | Bigger from side to side. | Stereowise:Low=60,High=100,Spread=8.4; EQ3-M:High=2
Presence | Brings a sound to the front. | EZ EQ:High Pass=80,Frequency=3400,Gain=5,Width=1.2,Low Pass=10000; FBK Compressor:Threshold=4,Gain=1 | 2
@Tones
Warm Wood | Round and brown. | EQ3-M:Low=3,High=-4; Tape Simulator:Drive=38,Flutter=6,Volume=0
Cold Steel | Hard and bright. | EQ3-M:Low=-4,Mid=2,High=6; Exciter:Tune=4200,Mix=-8
Hollow | The middle goes away. | EQ3-M:Mid=-14,Mid Sweep=1000; Space Maker:Mix=12 | 2
Telephone | Only the middle. | EZ EQ:High Pass=400,Frequency=1800,Gain=4,Low Pass=3200
Under Water | Only the low part. | Multi Filter:Frequency=620,Resonance=2; ST Chorus:Speed=16,Depth=70
Soft Edge | Takes the sharp part away. | DeEsser:Threshold=-30; EQ3-M:High=-3; TecLab BA-2A:Squeeze=40,Gain=64.5
@Ambient
Cathedral | A very long hall. | EQ3-M:Low=-4; Studio Reverb:Mix=60,Size=100,Tone=70 | 3
Cloud Pad | Turns notes into a carpet. | Shimmer:Mix=62,Tail=80; Studio Reverb:Mix=50,Size=90 | 3
Night Drive | Echo and dark hall. | Filter Echo +:Mix=38,Feedback=52,Cutoff=2600; Studio Reverb:Mix=36,Size=75,Tone=40
Frozen Lake | Cold and wide. | Pitch Shifter:Shift=12,Mix=26; Shimmer:Mix=50; Ping Pong Delay:Mix=22
Small Room | A real room, no more. | Univerb:Type=Classroom,Mix=26
Backwards | The sound turns around. | Reverser:Mix=70; Studio Reverb:Mix=40,Size=80 | 4
@Modulated
Slow Chorus | Wide and lazy. | Chorus Ensemble:Amount=6,Depth=6,Speed=1
Jet Phase | A phaser that you hear. | Phase 72:Speed=2.2; ST Tremolo:Speed=10,Depth=12
Tremolo Night | On and off, softly. | ST Tremolo:Speed=46,Spread=90,Depth=66; Spring Reverb:Amount=30 | 2
Spin | Goes around your head. | Auto Pan:Spread=100; ST Chorus:Speed=40,Depth=50 | 4
Wah Line | The filter follows the level. | Auto Wah:Depth=80,Amount=80,Sensitivity=62
Pump | Moves with the beat. | Pumper:Amount=78; EQ3-M:Low=2
@Pushed
Hot Tape | Tape at its limit. | Tape Simulator:Drive=88,Flutter=10,Volume=-3; EQ3-M:High=2
Crunch Voice | Dirt on the words. | BL Driver:Drive=5,Volume=4.2,Tone=4200; DIGI Comp:Threshold=-22,Ratio=6 | -4
8 Bit | An old game. | Bitcrusher:Bits=4,Intensity=82,Mix=100
Broken Speaker | It almost works. | Compander:Mode=Broken Speaker,Compress=-30; Fuzz Screamer:Drive=6,Volume=4.6 | 11
Fuzz Wall | Thick and rude. | Buzz Face:Fuzz=8.4,Volume=5; EQ3-M:Low=3,High=-2 | 12
Smash | Drums through a wall. | BL 1176:Input=19,Attack=0.4,Release=9; Distortion++:Distortion=1.6,Volume=5 | -3
@Amped
Clean Twin | Clear amp with spring reverb. | Guitar Amp:Drive=2,Bass=5,Mid=5,Treble=6,Cabinet=Classic American; Spring Reverb:Amount=26 | 2
Brit Crunch | Half dirty chords. | Guitar Amp:Drive=6.4,Bass=4,Mid=7,Treble=6,Cabinet=Classic Brit; Univerb:Mix=12 | 2
Lead Solo | Long notes with echo. | Valve Screamer:Drive=5,Volume=7; Guitar Amp:Drive=8,Mid=7.5,Cabinet=Cali Cab; D-Delay:Time=1.4,Feedback=26,Wet Level=24 | 2
Metal Gate | Tight and heavy. | Noise Gate:Threshold=-34; House of Metal:Distortion=8,Bass=6,Treble=6.4; Guitar Cab:Cabinet=Cali Cab | 7
Bass Stack | A bass amp with grip. | GTR Squeeze:Sustain=8,Volume=5; Guitar Amp:Drive=3,Bass=7,Mid=5,Treble=3; Guitar Cab:Cabinet=8x10 American | 3
Surf | Wet and shaking. | Guitar Amp:Drive=2.4,Treble=7,Cabinet=Vintage Tweed; ST Tremolo:Speed=58,Depth=50; Spring Reverb:Amount=62
@Vintage
Old Reel Bass | Bass from a tape machine. | GTR Squeeze:Sustain=7,Volume=5; Tape Simulator:Drive=58,Flutter=12,Volume=0; EQ3-M:High=-5 | 3
Lounge Jazz | Small club, late. | EQ3-M:Low=2,High=-4; Tape Simulator:Drive=26,Flutter=10,Volume=0; Univerb:Mix=20
Garage Rock | One microphone, one garage. | Delta Driver:Volume=5,Drive=6; EQ3-M:Low=-2,High=-2; Univerb:Type=Classroom,Mix=28 | 6
Spinning Cab | An organ speaker that turns. | VibeToo:Speed=6,Depth=2; ST Tremolo:Speed=52,Spread=180,Depth=34; EQ3-M:High=-4
Retro Strummer | Soft glow of worn tape saturation for guitars. | GTR Squeeze:Sustain=6.5,Volume=4.6; Auto Filter; Graphic EQ; Tape Simulator; Space Maker | 5
Vintage Velvet | Dark plate and tape. | Tape Simulator:Drive=44,Flutter=14,Volume=0; Space Maker:Type=Long Plate,Mix=30,Size=7,Dampening=4200
Warm Vintage Organ | Slow chorus and tape. | Chorus Ensemble:Amount=6,Speed=3.4; Tape Simulator:Drive=50,Flutter=20,Volume=0
`
const chainOf = (text: string): Preset['chain'] => text.split(';').map(part => {
  const [name, vals = ''] = part.trim().split(/:(.*)/s)
  return [name, Object.fromEntries(vals.split(',').filter(Boolean).map(v => { const [k, x] = v.split('='); return [k.trim(), Number.isFinite(+x) && !FX[name]?.drops.some(d => d.n === k.trim()) ? +x : x] }))]
})
export const PRESETS: Preset[] = []
export const PRESET_TABS: string[] = []
/** What a preset had in an older version: name | (no text) | settings that were other ones | dB of make-up, when that was another one. */
const older = (text: string) => Object.fromEntries(text.trim().split('\n').map(line => { const [name, , set, up] = line.split('|').map(s => s.trim()); return [name, { set: Object.fromEntries(set ? chainOf(set).map(([n, vals]) => [n, vals]) : []), up: up ? +up : undefined }] }))
/** Up to version 0.1.17 eight compressors and limiters did not have the level of BandLab. */
const WAS17 = older(`
East Bay Preset (lead) |  | FBK Compressor:Gain=0 |
Marlowe Preset (lead) |  | TecLab BA-2A:Gain=60 |
Soul |  | FBK Compressor:Gain=0 |
Low Tide |  | FBK Compressor:Gain=0 |
Clear Rap |  | Clean Limiter:Input=3,Threshold=-1 |
Soft Pop |  | FBK Compressor:Gain=0 |
Slow Ballad |  | FBK Compressor:Gain=0 |
Radio Pop |  | Clean Limiter:Input=4,Threshold=-1 |
Sub Boom |  | Clean Limiter:Input=0,Threshold=-2 |
Wide Double |  | FBK Compressor:Gain=0 |
Whisper Tape |  | TecLab BA-2A:Gain=70 |
Trunk Test |  | Clean Limiter:Input=0,Threshold=-3 |
First Verse |  | FBK Compressor:Gain=0 |
Big Chorus |  | FBK Compressor:Gain=0 |
Vocal Leveler |  | Clean Limiter:Input=4,Threshold=-3 |
Vocal Chorus |  | FBK Compressor:Gain=0 |
Close Whisper |  | TecLab BA-2A:Gain=68 |
Loud Master |  | Clean Limiter:Input=5,Threshold=-1 |
Presence |  | FBK Compressor:Gain=0 |
Soft Edge |  | TecLab BA-2A:Gain=60 |
Broken Speaker |  |  | 13
`)
/** Up to version 0.1.16 also DIGI Comp, GTR Squeeze and BL 1176. */
const WAS16 = older(`
Cordero LA Mix |  |  | 8
Voice Memo |  |  | 17
Sunday 3.1 (RAW) V4 |  | BL 1176:Input=14 | 13
Clear Rap |  |  | 7
Radio Pop |  | BL 1176:Input=12 | 8
Clean Guitar |  | GTR Squeeze:Sustain=4 | 6
Drum Glue |  | BL 1176:Input=11 | 8
Rage Stack |  |  | 14
Trunk Test |  |  | 7
Podcast |  |  | 11
Loud Master |  |  | 0
Punch Up |  | BL 1176:Input=12 | 11
Crunch Voice |  |  | 8
Smash |  |  | 10
Bass Stack |  | GTR Squeeze:Sustain=6 | 3
Old Reel Bass |  | GTR Squeeze:Sustain=5 | 2
Retro Strummer |  |  | 6
`)
/** The older chains of a preset: without make-up as in version 0.1.15, and with it as in 0.1.16 and 0.1.17. An old song with one of them keeps its sound and the name of the preset. */
export const WAS: Record<string, Preset['chain'][]> = {}
/** The make-up in a Clean Limiter that ends at -1 dBFS. This effect adds 8 dB and has its ceiling 4 dB over Threshold; up to version 0.1.17 (`old`) it did neither. */
const louder = (chain: Preset['chain'], up?: number, old = false): Preset['chain'] => { const [name, vals] = chain.at(-1)!; return up === undefined ? chain : name === 'Clean Limiter' ? [...chain.slice(0, -1), [name, { ...vals, Input: Number(vals.Input ?? 0) + up }]] : [...chain, ['Clean Limiter', old ? { Input: up, Threshold: -1 } : { Input: up - 8, Threshold: -5 }]] }
const withOld = (chain: Preset['chain'], w?: { set: Record<string, Preset['chain'][number][1]> }): Preset['chain'] => chain.map(([n, vals]) => [n, { ...vals, ...w?.set[n] }])
for (const line of TEXT.trim().split('\n')) {
  if (line[0] === '@') { PRESET_TABS.push(line.slice(1)); continue }
  const [name, text, fx, dB] = line.split('|').map(s => s.trim()), chain = chainOf(fx), up = dB ? +dB : undefined
  const c17 = withOld(chain, WAS17[name]), up17 = WAS17[name]?.up ?? up, c16 = withOld(c17, WAS16[name])
  WAS[name] = [c16, louder(c16, WAS16[name]?.up ?? up17, true), louder(c17, up17, true)]
  PRESETS.push({ name, text, tab: PRESET_TABS.at(-1)!, chain: louder(chain, up) })
}

/** Builds a chain from words. It runs on the phone, no server is needed. */
const RULES: [RegExp, number, string][] = [
  [/nois|clean|clear|crisp|podcast|speech|tight/, 0, 'Noise Gate:Threshold=-44'],
  [/crisp|bright|shin|clear|clarity|air|modern|glass|pop/, 1, 'EQ3-M:Low=-4,High=4'],
  [/warm|soft|smooth|velvet|soul|jazz/, 1, 'EQ3-M:Low=2,High=-2'],
  [/lowcut/, 1, 'EQ3-M:Low=-4'],
  [/dark|deep|moody|night/, 1, 'EQ3-M:Low=3,High=-4'],
  [/phone|radio|small|thin|lo-?fi|old/, 1, 'EZ EQ:High Pass=380,Frequency=1800,Gain=5,Width=2,Low Pass=4200'],
  [/bass|low end|808|boom|heavy/, 1, 'EQ3-M:Low=6,Mid=-2,Mid Sweep=400'],
  [/vocal|voice|sing|rap|balanced|sibil|harsh/, 2, 'DeEsser:Threshold=-24'],
  [/presence|upfront|enhanc|sparkl/, 2, 'Vocal Enhancer:Mix=68'],
  [/punch|loud|trap|hip ?hop|drill|rap|cut|balanced|release|mix|compress|profession/, 3, 'BL 1176:Input=8,Output=-2.5'],
  [/close|intimate|whisper|even|level/, 3, 'TecLab BA-2A:Gain=84,Squeeze=78'],
  [/^(?!.*high octave).*octave|monster|demon|deep voice/, 4, 'Pitch Shifter:Shift=-12,Mix=40'],
  [/high (?:voice|pitch|octave)|higher|angel|chipmunk|choir|harmon/, 4, 'Pitch Shifter:Shift=12,Mix=30'],
  [/robot|digital|8 ?bit|game|crush/, 5, 'Bitcrusher:Bits=6,Intensity=60,Mix=70'],
  [/tape|vintage|retro|analog|lo-?fi|worn/, 5, 'Tape Simulator:Drive=52,Flutter=18,Volume=0'],
  [/distort|dirty|rage|grit|crunch|aggress/, 5, 'BL Driver:Drive=4,Volume=4.6,Tone=5000'],
  [/guitar|amp|rock/, 5, 'Guitar Amp:Drive=5'],
  [/wide|stereo|double|big/, 6, 'Vocal Doubler:Depth=36,Spread=100'],
  [/chorus|dream|80s|swirl/, 6, 'ST Chorus:Speed=28,Depth=55'],
  [/phas|psyche|spin/, 6, 'Phase 72:Speed=2.4'],
  [/echo|delay|repeat|bounce/, 7, 'Ping Pong Delay:Mix=34,Feedback=42'],
  [/space|spacious|ambient|wet|hall|church|cathedral|dream|huge|atmos|ether/, 8, 'Studio Reverb:Mix=44,Size=80'],
  [/room|natural|real|live|release|balanced|profession/, 8, 'Studio Reverb:Mix=14,Size=25'],
  [/reverb/, 8, 'Studio Reverb:Mix=28,Size=50'],
  [/loud|master|release|profession/, 9, 'Clean Limiter:Input=-5.5,Threshold=-5'],
]
/** The effects that the words ask for, in the order of a good chain. */
const wanted = (words: string) => { const seen = new Set<string>(); return RULES.filter(([r]) => r.test(words)).sort((a, b) => a[1] - b[1]).map(r => ({ at: r[1], fx: chainOf(r[2])[0] })).filter(({ fx: [n] }) => !seen.has(n) && seen.add(n)) }
const GONE = /\b(?:no|not(?! so| too| enough)|without|remove|drop|delete|kill|(?:don'?t|do not) (?:want|add|use|like|need))\s+(?:(?:the|any|all|more|an?|very|too|much)\s+)*([\w-]+)/g, LESS = /\b(?:less|reduce|lower|softer|fewer|not so|not too)\s+(?:(?:of|the|much)\s+)*([\w-]+)/g
/** "No noise" and "less harsh" ask for the effect that takes this away. */
const CURE: [RegExp, string][] = [[/^(nois|hiss|hum|back)/, 'noise'], [/^(harsh|sibil|sharp|shrill)/, 'harsh'], [/^(mud|box|boom)/, 'lowcut']], cure = (w: string) => CURE.find(([r]) => r.test(w))?.[1] ?? ''
/** The words without the things that the person does not want. */
const left = (p: string) => p.replace(GONE, (_, w) => ` ${cure(w)} `).replace(LESS, (_, w) => ` ${cure(w)} `)
/** The English words. With an English app, a text in Spanish or Portuguese is heard too. */
const inEnglish = (prompt: string) => { const p = english(prompt, SOUND); return wanted(left(p)).length || left(p) !== p ? p : english(prompt, SOUND, true) }
/** An empty chain: no word is known. */
export function fromWords(prompt: string): Preset['chain'] {
  const hits = wanted(left(inEnglish(prompt))).map(x => x.fx).slice(0, 6), has = (n: string, k: string, over: number) => hits.some(([x, vals]) => x === n && Number(vals[k]) > over)
  // The big hall takes 2 dB from the voice and the echo adds 2 dB. The compressor evens it out.
  const even = (has('Studio Reverb', 'Mix', 30) ? 2 : 0) - (has('Ping Pong Delay', 'Mix', 30) ? 2 : 0)
  return hits.map(([n, vals]) => [n, n === 'BL 1176' ? { ...vals, Output: Number(vals.Output) + even } : vals])
}
const WET = ['Reverb', 'Delay']
type Part = { name: string; vals: Record<string, number | string>; on: boolean }
/** 60 % of the way to the goal. A value that is already past the goal goes a little further. */
const toward = (name: string, key: string, at: number, goal: number) => {
  const p = FX[name]?.params.find(q => q.n === key), min = p?.min ?? 0, max = p?.max ?? 100, way = key === 'Mix' ? 1 : Math.sign(goal - Number(p?.d ?? 0)) || 1
  return Number(Math.min(max, Math.max(min, (at - goal) * way >= 0 ? at + way * (max - min) * .12 : at + (goal - at) * .6)).toFixed(p?.dec ?? 0))
}
/** Changes a chain with words: "less" and "no" come first, then each wanted effect moves nearer to its goal or comes in new. The same chain comes back when no word is known. */
export function refine<L extends Part>(chain: L[], prompt: string, make: (name: string, vals: Part['vals']) => L): L[] {
  const p = inEnglish(prompt), names = (r: RegExp) => [...p.matchAll(r)].map(m => m[1].replace(/s$/, '')).filter(w => !cure(w)), gone = names(GONE), less = names(LESS), dry = /\bdry|\bdrier|upfront|up front|closer/.test(p)
  const is = (l: L, words: string[]) => words.some(w => w.length > 1 && (l.name.toLowerCase().includes(w) || (FX[l.name]?.cat ?? '').toLowerCase().includes(w) || wanted(w).some(x => x.fx[0] === l.name)))
  const now = (l: L, k: string) => Number(l.vals[k] ?? FX[l.name]?.params.find(q => q.n === k)?.d ?? 0), wet = (l: L) => WET.some(w => (FX[l.name]?.cat ?? '').includes(w))
  let out = chain.filter(l => !is(l, gone)).map(l => (is(l, less) || dry && wet(l)) && FX[l.name]?.params.some(q => q.n === 'Mix') ? { ...l, vals: { ...l.vals, Mix: Math.round(now(l, 'Mix') / 2) } } : l)
  for (const { at, fx } of wanted(left(p))) {
    // A chain with a compressor keeps it: that one works harder, and the level of a loud voice stays. A limiter gets 3 dB more.
    const press = fx[0] === 'BL 1176', digi = press && out.find(l => l.name === 'DIGI Comp'), fet = press && out.find(l => l.name === 'BL 1176')
    const [name, vals] = digi ? ['DIGI Comp', { Threshold: -22, Ratio: 5 }] : fx
    if (dry && WET.some(w => FX[name].cat.includes(w))) continue
    const i = out.findIndex(l => l.name === name)
    if (i >= 0) out = out.map((l, k) => k !== i ? l : { ...l, on: true, vals: { ...l.vals, ...fet ? { Input: Math.min(20, now(l, 'Input') + 3), Output: Math.max(-15, now(l, 'Output') - .5) } : name === 'Clean Limiter' ? { Input: Math.min(24, now(l, 'Input') + 3) } : Object.fromEntries(Object.entries(vals).map(([key, v]) => [key, typeof v === 'number' ? toward(name, key, now(l, key), v) : v])) } })
    else if (out.length < MOST) { const end = at < 7 ? out.findIndex(wet) : -1; out.splice(end < 0 ? out.length : end, 0, make(name, vals as Part['vals'])) }
  }
  return out
}
/** The longest chain. */
export const MOST = 20
const SKIP = new Set('a an the and or for of to in on with that this my me i it is be as at by so very more most make give want get sound sounds sounding like ready through cuts cut bring out up get tone feel quality high track'.split(' ')), NOUN = /^(vocals?|voices?|guitars?|drums?|bass|keys|piano|intro|chorus|verse|hook|echo|reverb)$/
/** A short title from the words: "Make my vocals sound crisp, balanced" gives "Crisp Balanced Vocals". */
export function titleFrom(prompt: string, taken: string[]) {
  const words = [...new Set(inEnglish(prompt).match(/[a-z][a-z'-]+/g) ?? [])].filter(w => !SKIP.has(w)), noun = words.find(w => NOUN.test(w)), kind = words.filter(w => !NOUN.test(w)).slice(0, noun ? 2 : 3)
  const base = [...kind, noun].filter(Boolean).map(w => w![0].toUpperCase() + w!.slice(1)).join(' ').slice(0, 40) || 'New Preset'
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base} (${n})`
  return name
}
