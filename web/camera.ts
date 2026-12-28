// The camera of Video Mix: the Capacitor plugin `Camera` (contracts/CONNECTOR.md). A browser gets a drawn camera (host.ts).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Film } from './film'

export type Facing = 'front' | 'back'
export type Allowed = 'granted' | 'denied' | 'ask'
/** CSS px of the page. `radius`: round corners. */
export type Place = { x: number; y: number; w: number; h: number; radius?: number }
/** What the open camera can do. */
export type Lens = { facing: Facing; both: boolean; flash: boolean }
/** Why the film ended without `stop`. */
export type Ended = 'background' | 'camera' | 'disk' | 'limit' | 'heat'
/** A PNG that lies on the film. Place and size are parts (0..1) of the picture as a person sees it, `x` and `y` are its middle, `turn` is in degrees.
 *  The page sends one PNG with all texts and stickers, as large as the film (`whole`). A connector may refuse any other one. */
export type Overlay = { png: string; x: number; y: number; w: number; h: number; turn?: number; /** Seconds of the new video. Not there = the whole video. */ from?: number; to?: number }
/** The only overlay of this version. */
export const whole = (png: string): Overlay => ({ png, x: .5, y: .5, w: 1, h: 1 })
export type Join = {
  film: string
  /** The place in the film (ms) for the first sample of the sound (`cut` in film.ts). */
  cutMs: number
  /** WAV file of `export.render`. Its length is the length of the video. */
  sound: string
  overlays?: Overlay[]
  /** File name without its ending. */
  name: string
}
/** Raw interleaved float32 for `engine.bring`. Its first sample belongs to the first picture, and it is as long as the film. */
export type FilmSound = { path: string; rate: number; channels: number }
/** A film of the phone, ready for the edit page. `sound: null` = a silent film. `cut` = the film was longer than `maxSeconds`, and only its start is here. */
export type Brought = { film: Film; sound: FilmSound | null; name: string; cut: boolean }
/** `code` of an error. */
export type CameraFault = 'camera_denied' | 'photos_denied' | 'no_camera' | 'camera_failed' | 'not_open' | 'busy' | 'disk_full' | 'disk_error' | 'encode_failed' | 'decode_failed' | 'film_unread' | 'bad_time' | 'not_found' | 'cancelled'

export interface CameraPlugin {
  /** `ask`: the system asks the person, when it can still ask. */
  permission(options: { ask: boolean }): Promise<{ camera: Allowed }>
  open(options: { facing: Facing; place: Place }): Promise<Lens>
  place(options: { place: Place }): Promise<void>
  flip(): Promise<Lens>
  flash(options: { on: boolean }): Promise<{ on: boolean }>
  /** Answers when the first picture is in the film. */
  record(options: { maxSeconds: number }): Promise<{ firstMs: number }>
  /** The clock now. The film gets a full picture (key frame) here, because the sound starts next. */
  mark(): Promise<{ nowMs: number }>
  /** Also after the event `ended`: then it gives the same film. */
  stop(options: { discard: boolean }): Promise<{ film: Film | null }>
  close(): Promise<void>
  pickFilm(options: { maxSeconds: number }): Promise<Brought & { cancelled?: undefined } | { cancelled: true }>
  join(options: Join): Promise<{ path: string; seconds: number }>
  /** Stops `join`, or the import of `pickFilm`: it rejects with `cancelled`. */
  cancel(): Promise<void>
  /** Puts the video into the photos of the phone. */
  save(options: { path: string }): Promise<void>
  share(options: { path: string }): Promise<void>
  /** Deletes these files. Without `paths`: all films and videos of Video Mix. */
  drop(options: { paths?: string[] }): Promise<void>
  addListener(event: 'progress', cb: (data: { part: number }) => void): Promise<PluginListenerHandle>
  addListener(event: 'ended', cb: (data: { reason: Ended; film: Film | null }) => void): Promise<PluginListenerHandle>
  /** The person chose a film, and its import starts. */
  addListener(event: 'picked', cb: () => void): Promise<PluginListenerHandle>
  /** Android closed the app behind the picker, and this is the film for the new page (late.ts). */
  addListener(event: 'brought', cb: (data: Brought) => void): Promise<PluginListenerHandle>
}

export const camera = registerPlugin<CameraPlugin>('Camera', { web: () => import('./host').then(m => m.camera) })
/** The address of a film for a `<video>`. */
export const address = (film: Film) => Capacitor.convertFileSrc(film.path)
