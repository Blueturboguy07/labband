// Video Mix without its pages: what follows what, and who deletes what. No phone and no React in it: web/mix.test.ts runs it with a made-up camera and sound.
// The rules are in contracts/CONNECTOR.md, "Who starts first" and "When something happens".
import { cut, type Film } from './film.ts'
import type { Brought, CameraPlugin, Ended, FilmSound, Lens, Overlay, Place } from './camera'
import type { Item } from './overlay'

/** The longest video, and the shortest take (s). */
export const LONG = 180, SHORT = 1
/** The camera stops by itself when the page hangs. */
const HANG = 190

/** `start`: black, the phone asks. `denied`: no camera allowed, `deaf`: no microphone, `broken`: the camera does not work. */
export type Step = 'start' | 'denied' | 'deaf' | 'broken' | 'camera' | 'count' | 'record' | 'ending' | 'edit' | 'making' | 'closed'
/** All ways between the pages. A call that is not on this list does nothing: a late answer of the phone cannot open a wrong page. */
const NEXT: Record<Step, Step[]> = {
  start: ['camera', 'denied', 'deaf', 'broken', 'edit', 'closed'], denied: ['start', 'closed'], deaf: ['start', 'closed'], broken: ['start', 'closed'],
  camera: ['count', 'start', 'broken', 'edit', 'closed'], count: ['camera', 'record', 'closed'], record: ['ending', 'closed'], ending: ['edit', 'start', 'closed'],
  edit: ['making', 'start', 'closed'], making: ['edit', 'closed'], closed: [],
}
/** The track under the voice. `from`: where the video begins in it (s). */
export type Backing = { name: string; clip: string; seconds: number; from: number }
/** The latest second of a track at which a video can begin. After a take: the track still reaches its end, when it is long enough. Before a take nobody knows the length, so each second is allowed. */
export const latest = (track: Backing, take: Mix['take']) => Math.max(0, take ? track.seconds - take.seconds : track.seconds - 1)
export type Volume = { video: number; track: number }
export type Mix = {
  step: Step
  lens: Lens; flash: boolean
  /** 3, 2, 1 before the recording. */ count: number
  /** Whole seconds of the recording. */ time: number
  preset: string | null; track: Backing | null; volume: Volume
  film: Film | null; /** `clip: null` = an imported film without sound. */ take: { clip: string | null; seconds: number } | null
  /** The place in the film (ms) for the first sample of the take. */ cutMs: number
  /** Part of the video that is made, 0..1. */ part: number
  /** Texts and stickers on the film, the last one on top. */ items: Item[]
  /** Part of a track or film that is loaded, or null = nothing loads. */ adding: number | null
  /** The photo picker is open (`pick`), or the chosen film is made ready (`work`). */ importing: 'pick' | 'work' | null
}
/** The sound side (web/packs/video/sound.ts). */
export type Voice = {
  /** The microphone runs. */ ready(): Promise<boolean>
  /** Puts the hidden song into the core. */ song(m: Mix): void
  /** The microphone records on the hidden song from its start. false = it did not start. */ record(m: Mix): Promise<boolean>
  stop(recording: boolean): Promise<{ clip?: string; seconds: number; firstMs?: number | null } | null>
  play(): void
  render(m: Mix, progress: (part: number) => void): Promise<string>
  /** Makes a sound of the project from the sound of a film. */ bring(sound: FilmSound, name: string): Promise<{ clip: string }>
  /** Deletes sounds. */ forget(names: string[]): Promise<void>
  /** Delay of the microphone (ms), for a phone that does not know when it heard the take. */ delay(): number
  /** The Studio gets its song back. */ leave(): void
}
/** A slider in the middle is the volume as it was recorded. The right end is twice as loud (+6 dB), the left end is silent. */
export const gain = (slider: number) => 2 * Math.max(0, Math.min(1, slider))
/** The same as a fader of a track (dbFader in store.ts). */
export const fader = (slider: number) => Math.min(1, Math.sqrt(gain(slider)) * 10 ** (-6 / 40))
export const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Where things stand (px of the page). BandLab was measured at 402 x 874: picture 0 80 402 715, record button 684, Add Track 779. `top`, `bottom`: the safe strips of the phone. */
export function frame(w: number, h: number, top: number, bottom: number) {
  // A notch higher than the 24 px of the reference moves the buttons down.
  const up = Math.max(0, top - 24), low = h - Math.max(24, bottom), high = Math.min(h, w * 16 / 9)
  // The film is always 9:16. On a tablet it stands in the middle.
  const wide = Math.min(w, high * 9 / 16), y = Math.max(0, Math.min(up + 80, low - high - 55)), pill = Math.min(y + high - 15, low - 71)
  return { up, /** The part of the lower strip that the reference has in its numbers. */ strip: Math.min(24, bottom), picture: { x: (w - wide) / 2, y, w: wide, h: high }, film: { x: 0, y: 0, w, h: high, radius: 24 }, record: pill - 95, pill, /** Close and Flash stand on black above the camera picture, so they need no circle. */ bare: y >= up + 60 }
}

const start: Mix = { step: 'start', lens: { facing: 'front', both: true, flash: false }, flash: false, count: 3, time: 0, preset: null, track: null, volume: { video: .5, track: .5 }, film: null, take: null, cutMs: 0, part: 0, items: [], adding: null, importing: null }
type Cam = Omit<CameraPlugin, 'addListener'>
type Options = { say: (e: unknown) => void; done?: (kind: 'save' | 'share') => void; wait?: (ms: number) => Promise<void>; name?: () => string; /** The pictures for `join`: all texts and stickers. */ overlays?: (m: Mix) => Promise<Overlay[]> }

export function director(cam: Cam, voice: Voice, { say, done = () => {}, wait = ms => new Promise(r => setTimeout(r, ms)), name = () => 'Video Mix', overlays = async () => [] }: Options) {
  let m = start, spot: Place = { x: 0, y: 0, w: 1, h: 1 }, marked = 0
  /** Each action gets a number. An older one that wakes up sees another number and ends. */
  let turn = 0
  /** The camera has no film any more when this ends. */
  let free: Promise<unknown> = Promise.resolve()
  let video: string | null = null
  /** The app is in the back. */
  let hidden = false
  /** The song of the edit page starts again after the phone stopped it. */
  let soon = false
  /** The person chose Cancel in an import. */
  let enough = false
  /** The camera page plays a part of the track. */
  let hearing = false
  /** The phone was asked for the camera and the microphone. */
  let asked = false
  const subs = new Set<() => void>(), quietly = (p: Promise<unknown> | undefined) => (p ?? Promise.resolve()).then(() => {}, () => {})
  const set = (patch: Partial<Mix>) => { m = { ...m, ...patch }; subs.forEach(f => f()) }
  const go = (step: Step, patch: Partial<Mix> = {}) => { if (!NEXT[m.step].includes(step)) return false; set({ ...patch, step }); return true }
  const gone = () => m.step === 'closed', codeOf = (e: unknown) => (e as { code?: string })?.code
  /** The edit page plays, but never in the back: `away` starts it when the person returns. */
  const play = () => { if (!hidden) voice.play() }
  /** Not more than once a second: a phone in a call stops each new start too. */
  async function playAgain() {
    if (soon || hidden || m.step !== 'edit' || m.adding !== null) return
    soon = true
    voice.play()
    await wait(1000)
    soon = false
  }
  const forgetVideo = () => { if (video) quietly(cam.drop({ paths: [video] })); video = null }

  /** The camera page is silent again. */
  const hush = () => { if (!hearing) return; hearing = false; if (m.step === 'camera') quietly(voice.stop(false)) }

  async function look() {
    const my = ++turn
    try {
      await free
      const lens = await cam.open({ facing: m.lens.facing, place: spot })
      if (m.step === 'closed') return void quietly(cam.close())
      if (my !== turn) return
      if (go('camera', { lens, flash: false })) voice.song(m)
    } catch (e) { if (my === turn) go(codeOf(e) === 'camera_denied' ? 'denied' : 'broken') }
  }
  /** `late`: this film goes to the edit page first, without a camera. */
  async function open(late?: Brought) {
    if (late) await bring(late)
    if (m.step !== 'start') return
    const my = ++turn
    asked = true
    await quietly(cam.drop({}))
    const { camera } = await cam.permission({ ask: true }).catch(() => ({ camera: 'denied' }))
    if (my !== turn) return
    if (camera !== 'granted') return void go('denied')
    const hears = await voice.ready()
    if (my !== turn) return
    if (!hears) return void go('deaf')
    await look()
  }
  /** The film of this moment goes away. A `record` that still starts ends first. */
  const dropFilm = () => { free = quietly(free.then(() => cam.stop({ discard: true }))) }
  /** Back to the camera page from the countdown. */
  const backOff = () => { turn++; dropFilm(); go('camera') }
  async function record() {
    if (m.adding === null) hush()
    if (m.adding !== null || !go('count', { count: 3, time: 0 })) return
    const my = ++turn, first = free.then(() => my === turn ? cam.record({ maxSeconds: HANG }) : null)
    free = quietly(first)
    first.catch(e => { if (my === turn) { turn++; go('camera'); say(e) } })
    for (const count of [2, 1, 0]) { await wait(1000); if (my !== turn) return; if (count) set({ count }) }
    try {
      await first
      if (my !== turn) return
      marked = (await cam.mark()).nowMs
      if (my !== turn) return
      const on = await voice.record(m)
      if (my !== turn) { // a tap or the X came while the microphone started
        const take = on && await voice.stop(true)
        if (take && take.clip) await quietly(voice.forget([take.clip]))
        return
      }
      if (on) go('record'); else backOff()
    } catch (e) { if (my === turn) { backOff(); say(e) } }
  }
  async function stop() {
    if (!go('ending')) return
    const my = ++turn, take = await voice.stop(true).catch(() => null), good = !!take?.clip && take.seconds >= SHORT
    const film = await cam.stop({ discard: !good }).then(r => r.film, () => null)
    const lose = () => quietly(voice.forget(take?.clip ? [take.clip] : []))
    if (my !== turn) return void await lose()
    const cutMs = film && take ? cut(film, take, marked, voice.delay()) : 0
    if (!good || !film || cutMs < -1000 || cutMs >= film.seconds * 1000) {
      go('start')
      voice.song(m)
      lose()
      if (film) quietly(cam.drop({ paths: [film.path] }))
      say(good ? 'film_lost' : 'take_short')
      return look()
    }
    await quietly(cam.close())
    if (my !== turn) return
    go('edit', { film, cutMs, take: { clip: take!.clip!, seconds: Math.min(LONG, take!.seconds) } })
    voice.song(m)
    play()
  }
  async function discard() {
    const { film, take } = m
    if (!go('start', { film: null, take: null, cutMs: 0, time: 0, items: [] })) return
    await quietly(voice.stop(false))
    voice.song(m)
    forgetVideo()
    if (take?.clip) quietly(voice.forget([take.clip]))
    if (film) quietly(cam.drop({ paths: [film.path] }))
    await (asked ? look() : open())
  }
  async function make(kind: 'save' | 'share') {
    if (m.adding !== null || !go('making', { part: video ? 1 : 0 })) return
    const my = ++turn
    await quietly(voice.stop(false))
    let sound = ''
    try {
      if (!video) {
        sound = await voice.render(m, part => { if (my === turn) set({ part: part * .3 }) })
        if (my !== turn) return
        const list = m.items.length ? await overlays(m) : []
        if (my !== turn) return
        const { path } = await cam.join({ film: m.film!.path, cutMs: m.cutMs, sound, name: name(), ...list.length && { overlays: list } })
        if (my !== turn) return void quietly(cam.drop({ paths: [path] }))
        video = path
      }
      set({ part: 1 })
      await cam[kind]({ path: video })
      if (my === turn) done(kind)
    } catch (e) { if (my === turn && codeOf(e) !== 'cancelled') say(e) } finally {
      if (sound) quietly(voice.forget([sound]))
      if (my === turn && go('edit')) play()
    }
  }
  function cancel() {
    if (m.importing === 'work') { enough = true; quietly(cam.cancel()) }
    if (m.step === 'count') backOff()
    if (m.step === 'making') { turn++; quietly(cam.cancel()); go('edit'); play() }
  }
  /** Another sound for the same film: the video that is ready is old. */
  function change(patch: Partial<Pick<Mix, 'preset' | 'volume' | 'track'>>) { forgetVideo(); set(patch); voice.song(m) }
  async function add(load: (progress: (part: number) => void) => Promise<Backing | null>) {
    if (m.adding !== null || m.step !== 'camera' && m.step !== 'edit') return false
    set({ adding: 0 })
    let track: Backing | null = null
    try { await quietly(voice.stop(false)); track = await load(adding => { if (m.adding !== null) set({ adding }) }) } catch (e) { if (gone()) return false; say(e) }
    if (gone()) { if (track) await quietly(voice.forget([track.clip])); return false }
    const old = m.track
    set({ adding: null })
    if (track) change({ track }); else voice.song(m)
    if (track && old) quietly(voice.forget([old.clip]))
    if (m.step === 'edit') play()
    return !!track
  }
  /** A film of the phone goes straight to the edit page. Its sound becomes the "Video" sound of the hidden song.
   *  `late`: Android closed the app behind the picker, and the film is already here. */
  async function bring(late?: Brought) {
    if (m.adding !== null || m.step !== 'camera' && !(late && m.step === 'start')) return
    enough = false
    set({ adding: 0, importing: late ? 'work' : 'pick' })
    let film: Film | null = null, clip: string | null = null, fault: unknown = null, cut = false
    try {
      const got: Brought & { cancelled?: undefined } | { cancelled: true } = late ?? await cam.pickFilm({ maxSeconds: LONG })
      if (!got.cancelled) {
        film = got.film; cut = got.cut
        try { if (got.sound && film.seconds >= SHORT && !enough && !gone()) clip = (await voice.bring(got.sound, got.name)).clip } finally { if (got.sound) quietly(cam.drop({ paths: [got.sound.path] })) }
        if (film.seconds < SHORT) fault = 'film_short'
      }
    } catch (e) { if (codeOf(e) !== 'cancelled') fault = e }
    const none = { adding: null, importing: null }
    if (film && !fault && !enough && !gone()) {
      turn++
      await quietly(cam.close())
      if (!gone()) {
        go('edit', { ...none, film, cutMs: 0, items: [], take: { clip, seconds: Math.min(LONG, film.seconds) } })
        voice.song(m)
        play()
        if (cut) say('film_cut')
        return
      }
    }
    if (film) quietly(cam.drop({ paths: [film.path] }))
    if (clip) quietly(voice.forget([clip]))
    if (gone()) return
    set(none)
    if (fault) say(fault)
  }
  async function close() {
    const { step, take, track, film, importing } = m
    if (!go('closed', { adding: null, importing: null })) return
    turn++
    if (importing) quietly(cam.cancel())
    const last = step === 'edit' || step === 'making' || step === 'camera' ? (await quietly(voice.stop(false)), null) : step === 'record' ? await voice.stop(true).catch(() => null) : null
    voice.leave()
    if (step === 'making') await quietly(cam.cancel())
    if (step === 'count' || step === 'record') { dropFilm(); await free }
    await quietly(cam.close())
    await quietly(cam.drop({ paths: [film?.path, video].filter(p => !!p) as string[] }))
    await quietly(cam.drop({}))
    video = null
    const clips = [take?.clip, track?.clip, last?.clip].filter(c => !!c) as string[]
    if (clips.length) await quietly(voice.forget(clips))
  }
  return {
    get: () => m,
    on: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
    open, record, stop, cancel, discard, make, add, bring, close, hush,
    /** The photo picker gave a film. */ picked: () => { if (m.importing) set({ importing: 'work' }) },
    items: (items: Item[]) => { forgetVideo(); set({ items }) },
    /** The video begins at this second of the track, and the person hears it. */
    trim: (from: number) => {
      if (!m.track || m.adding !== null || m.step !== 'camera' && m.step !== 'edit') return
      if (from !== m.track.from) change({ track: { ...m.track, from } })
      if (m.step === 'camera') hearing = true
      play()
    },
    /** The person comes back from the settings of the phone or from another app. A take stays on its page, and a file window over the camera page is no reason to ask again. */
    again: async () => {
      if (!['denied', 'deaf', 'broken', 'camera'].includes(m.step) || m.adding !== null) return
      if (m.step === 'denied' && (await cam.permission({ ask: false }).catch(() => null))?.camera !== 'granted') return
      if (go('start')) await open()
    },
    place: (p: Place) => { spot = p; if (['camera', 'count', 'record'].includes(m.step)) quietly(cam.place({ place: p })) },
    flip: async () => { try { const lens = await cam.flip(); if (m.step !== 'closed') set({ lens, flash: false }) } catch (e) { say(e) } },
    flash: async () => { try { set({ flash: (await cam.flash({ on: !m.flash })).on }) } catch (e) { say(e) } },
    preset: (preset: string | null) => change({ preset }),
    volume: (volume: Volume) => change({ volume }),
    removeTrack: () => { const old = m.track; if (!old) return; change({ track: null }); quietly(voice.forget([old.clip])) },
    /** The song is at `t`. */
    time: (t: number) => { if (m.step !== 'record') return; const time = Math.min(LONG, Math.floor(t)); if (time > m.time) set({ time }); if (t >= LONG) stop() },
    progress: (part: number) => { if (m.importing) return set({ adding: part }); if (m.step === 'making') set({ part: .3 + part * .7 }) },
    /** The phone stopped the sound: a call, the headphones, the background. */
    quiet: () => { if (m.step === 'record') stop(); else playAgain() },
    ended: (reason: Ended) => {
      if (m.step === 'count') { backOff(); if (reason !== 'background') { go('start'); look() } }
      else if (m.step === 'record') stop(); else return
      if (reason === 'disk') say('disk_full'); else if (reason === 'heat') say('heat'); else if (reason === 'camera') say('camera_failed')
    },
    /** The app goes to the background, or comes back. */
    away: (now: boolean) => { hidden = now; if (hidden) hush(); if (m.step !== 'edit' || m.adding !== null) return; if (hidden) quietly(voice.stop(false)); else play() },
  }
}
export type Director = ReturnType<typeof director>
