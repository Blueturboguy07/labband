// The sound of Video Mix: a hidden song with the voice and one track under it. It is not a project: only the core has it, and `leave` gives the Studio its song back.
import { engine, levels, stage, type Listener } from '../../engine'
import { device, say } from '../../device'
import { readProject } from '../../keep'
import { fader, LONG, type Backing, type Mix, type Voice } from '../../mix'
import { emptyProject, heardEnd, songEnd, stop as stopSong, track, ui, type Project, type Region, type Transport } from '../../store'
import { ended } from '../../spec'
import { chainFor } from '../voice/state'

/** The Studio knows no track with this id, so a take of an app that closed is not offered there. */
const VOICE = 'video-mix'
const region = (id: string, clip: string, len: number, offset = 0): Region => ({ id, start: 0, dur: Math.min(LONG, len - offset), len, offset, clip, wave: 'silent' })
let chain: { of: string | null; links: ReturnType<typeof chainFor> } = { of: null, links: [] }
/** One bar has 2 s. */
export function songOf(m: Mix, transport: Transport): Project {
  if (chain.of !== m.preset) chain = { of: m.preset, links: m.preset ? chainFor(m.preset) : [] }
  return {
    ...emptyProject, transport, selectedTrack: VOICE, cycle: !!m.take, cycleFrom: 0, cycleTo: (m.take?.seconds ?? 2) / 2,
    tracks: [
      track(VOICE, 'Video', 1, m.take?.clip ? [region('video', m.take.clip, m.take.seconds)] : [], { vol: fader(m.volume.video), chain: chain.links }),
      ...m.track ? [track('video-track', 'Track', 2, [region('track', m.track.clip, m.track.seconds, m.track.from)], { vol: fader(m.volume.track) })] : [],
    ],
  }
}

export function voice(on: { time: (t: number) => void; quiet: () => void }): Voice & { enter(): Promise<void> } {
  let was: Listener | null = null, failed = false, starting = false, number = 0, playing = false, silent = 0
  /** The person hears the microphone on the camera page, but not under the finished take. */
  let wish = false
  const before = device.get().monitor, hear = (want: boolean) => { if (device.get().monitor !== want) engine.monitor(want).catch(() => {}) }
  return {
    async enter() {
      await stopSong()
      was = engine.tell()
      engine.on({
        time: t => {
          on.time(t)
          // A microphone that works is never exactly 0 for a second.
          if (silent >= 0 && !playing) { if (levels.input > 0) silent = -1; else if (t > silent + 2) { silent = -1; ui.set({ toast: say('mic_silent') }) } }
        },
        recording() {}, stopped: () => { if (starting) failed = true; else on.quiet() },
      })
    },
    ready: () => engine.ready(),
    song: m => {
      stage(songOf(m, 'stopped'))
      if (m.take && device.get().monitor) { wish = true; hear(false) } else if (!m.take && wish) { wish = false; hear(true) }
    },
    async record(m) {
      failed = false; starting = true; playing = false; silent = device.get().on ? 0 : -1
      stage(songOf(m, 'recording'))
      try { await engine.record(VOICE, 0, 0) } finally { starting = false }
      if (failed) await engine.stop('recording')
      return !failed
    },
    async stop(recording) { if (!recording && !playing) return null; playing = false; return engine.stop(recording ? 'recording' : 'playing') },
    play: () => { playing = true; silent = -1; engine.play(0) },
    render: (m, progress) => { stage(songOf(m, 'stopped')); return engine.render(`video-mix-${++number}`, m.take!.seconds, progress) },
    bring: (sound, name) => engine.bring(sound.path, name || 'Video', sound),
    forget: names => engine.forget(names),
    delay: () => device.get().latency.usedMs,
    leave() {
      if (!was) return
      engine.on(was)
      was = null
      stage(null)
      hear(before)
    },
  }
}

/** A song of LabBand as one sound: at most 15 minutes, because the person chooses the part that plays. A silent track that goes on after the others gives only their echoes time, as in an export. */
export async function fromSong(song: Project | null, name: string, progress: (part: number) => void): Promise<Backing> {
  const end = song ? Math.min(900, songEnd(song), heardEnd(song) + 4) : 0
  if (!end) throw new Error('nothing_to_export')
  stage({ ...ended(song!, heardEnd(song!)), transport: 'stopped', cycle: false, metronome: false })
  const file = await engine.render('video-mix-track', end, progress), { clip, seconds } = await engine.bring(file, name)
  return { name, clip, seconds, from: 0 }
}
export const fromProject = async (id: string, name: string, progress: (part: number) => void) => fromSong(await readProject(id), name, progress)
/** A sound file of the phone. null = the person closed the picker. */
export async function fromFile(progress: (part: number) => void): Promise<Backing | null> {
  const file = await engine.pick(progress)
  return file && { name: file.name.replace(/\.[^.]*$/, ''), clip: file.clip, seconds: file.seconds, from: 0 }
}
