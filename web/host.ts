// Tests only. `midi`: a keyboard that `window.__midi` plays. `host`: the plugin `Studio` over HTTP (scripts/drive.mjs --sound), the real Rust core runs beside the browser with a made-up
// microphone. `camera`: the plugin `Camera` with a drawn picture, in each browser.
import { Capacitor, WebPlugin } from '@capacitor/core'
import type { Allowed, CameraFault, CameraPlugin, Ended, Facing, Join, Place } from './camera'
import type { Film } from './film'
import type { StudioPlugin } from './studio'
import type { MidiPlugin } from './midi-in'

const ask = async (body: string) => (await fetch('/core', { method: 'POST', body })).text()
class Host extends WebPlugin {
  private timer = 0
  async start(o: { mic: boolean }) {
    if (!this.timer) {
      let busy = false
      this.timer = window.setInterval(async () => { if (busy) return; busy = true; try { this.notifyListeners('live', { json: await ask('POLL') }) } catch { /* the test ends */ } busy = false }, 33)
      this.notifyListeners('stream', { running: true, reason: 'start' })
      // The test pulls or plugs the cable.
      ;(window as { __route?: (reply: string) => void }).__route = reply => this.notifyListeners('state', { reply })
      // Another app sends files.
      ;(window as { __send?: () => void }).__send = async () => this.notifyListeners('incoming', { files: JSON.parse(await ask('FILES')) })
      // The person holds the app's icon and chooses "Report a Bug".
      ;(window as { __icon?: () => void }).__icon = () => this.notifyListeners('report', {})
    }
    const mic = o.mic && !(window as { __deny?: boolean }).__deny
    this.mic ||= mic
    return { reply: await ask('{"cmd":"state.get"}'), mic }
  }
  async command({ json }: { json: string }) { return { reply: await ask(json) } }
  async pickAudio(o?: { track?: true }) { const files = o?.track ? JSON.parse(await ask('FILES')) : []; this.notifyListeners('picked', {}); return files.length ? { files } : { reply: await ask('PICK') } }
  async pickFiles() { const files = JSON.parse(await ask('FILES')); this.notifyListeners('picked', {}); return files.length ? { files } : { cancelled: true } }
  async decode({ file }: { file: string }) { const r = JSON.parse(await ask('DECODE ' + file)); if (r.error) throw new Error(r.error); return r }
  async share({ path, m4a }: { path: string; m4a?: boolean }) {
    ((window as { __shared?: string[] }).__shared ??= []).push(path + (m4a ? ' as m4a' : ''))
    // The person closes the sheet. `window.__copy`: why Android wrote no copy.
    if (Capacitor.getPlatform() !== 'ios') setTimeout(() => this.notifyListeners('saved', { fault: (window as { __copy?: string }).__copy ?? '' }), 300)
  }
  // Two microphones, like a phone with a headset. `window.__box = 2`: a USB box with two channels takes their place, and the phone uses it.
  // `window.__deny`: the person does not allow the microphone, and then an iPhone lists nothing.
  private input = ''; private channel = 1; private mic = false
  async inputs() {
    const { __box: box, __deny: deny } = window as { __box?: number; __deny?: boolean }, ios = Capacitor.getPlatform() === 'ios'
    const list = [{ key: '15', name: 'Test Phone', kind: 'Built–in' }, box ? { key: '11', name: 'Test Box', kind: 'USB' } : { key: '3', name: 'Test Phone', kind: 'Wired Headset' }]
    const channels = box && this.input !== '15' ? box : 1
    return { list: ios && (deny || !this.mic) ? [] : list, chosen: this.input, channels, channel: channels > 1 && this.channel <= channels ? this.channel : 1 }
  }
  async setInput({ key }: { key: string }) { this.input = key; return this.inputs() }
  async setChannel({ channel }: { channel: number }) { this.channel = channel; return this.inputs() }
  async volume() { return { volume: (window as { __volume?: number }).__volume ?? 7 } }
  async haptic() {}
  async card(o: object) { Object.assign(window, { __card: o }) }
  async strip(o: { top: number; high: number }) { Object.assign(window, { __strip: o }) }
  // The hidden browser stays upright while this is false.
  async turn({ free, awake }: { free: boolean; awake: boolean }) { Object.assign(window, { __free: free, __awake: awake }) }
}
export const host = new Host() as unknown as StudioPlugin

/** `window.__midi(bytes, id)`: these bytes come from a keyboard. `window.__keyboards(names)`: these keyboards are in the phone. */
class Midi extends WebPlugin {
  private list = [] as { id: string; name: string }[]
  async open() {
    Object.assign(window, { __midi: (bytes: number[], id = '0') => this.notifyListeners('bytes', { list: [{ id, at: Date.now(), bytes }] }),
      __keyboards: (names: string[]) => { this.list = names.map((name, i) => ({ id: `${i}`, name })); this.notifyListeners('keyboards', { list: this.list }) } })
    return { list: this.list }
  }
  async bluetooth() { return { found: false } }
}
export const midi = new Midi() as unknown as MidiPlugin

// ---- the camera ----
type Fakes = { /** What the person answers. */ allow?: Allowed; /** The phone has only this camera. */ only?: Facing; /** The next call of this method fails with this code. */ fail?: { method: string; code: CameraFault }
  /** What the next photo pickers give, or null = the person closes the picker. A film takes as long as it is. */ pick?: { width?: number; height?: number; seconds?: number; /** false = a silent film. */ sound?: boolean; /** The film was longer than 3:00. */ cut?: boolean; name?: string } | null
  /** Android closed the app behind the picker: a film like `pick` comes without a question. */ bring?: () => void
  /** The film ends by itself: `window.__camera.end('disk')`. */ end?: (reason: Ended) => void; /** The files that went out. */ saved?: string[]; shared?: string[]; /** The last `join`. `overlays` has the PNG that lies on the film. */ joined?: Join }
const fakes = () => ((window as { __camera?: Fakes }).__camera ??= {})
/** The clock of the program native/core/examples/host.rs. */
const clock = () => performance.timeOrigin + performance.now()
const refuse = (code: CameraFault) => Object.assign(new Error(code), { code })
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** A room with a singer. The hand goes up and down once a second and the clock runs, so a picture shows its time. */
function draw(g: CanvasRenderingContext2D, facing: Facing, flash: boolean, time: number) {
  const front = facing === 'front', beat = time / 1000 % 1, sway = Math.sin(time / 1000 * Math.PI) * 14
  const box = (color: string, x: number, y: number, w: number, h: number) => { g.fillStyle = color; g.fillRect(x, y, w, h) }
  const ball = (color: string, x: number, y: number, r: number) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() }
  box(front ? '#8d6f63' : '#5f7f8c', 0, 0, 720, 1280)
  box(front ? '#6d5148' : '#40606c', 0, 960, 720, 320)
  box('#f3d9a4', 70, 180, 190, 250); box('#7fb2d6', 84, 194, 162, 222)
  if (front) {
    box('#2f3e63', 190 + sway, 760, 340, 520); ball('#e9b996', 360 + sway, 600, 130); box('#33241d', 236 + sway, 470, 248, 84)
    ball('#222222', 315 + sway, 600, 12); ball('#222222', 405 + sway, 600, 12); ball('#a34a45', 360 + sway, 668, 12 + 14 * Math.abs(Math.sin(time / 130)))
    ball('#e9b996', 610, 980 - 260 * Math.abs(Math.sin(beat * Math.PI)), 46)
  } else { box('#8a4b2a', 250, 520, 220, 520); box('#e8c98c', 330, 200, 60, 520); ball('#241a14', 360, 830, 62) }
  if (flash) box('rgba(255, 250, 225, .3)', 0, 0, 720, 1280)
  g.fillStyle = '#ffffff'; g.font = ['600', '34px', 'sans-serif'].join(' '); g.fillText((time / 1000 % 1000).toFixed(2), 470, 150)
}

const FILM = () => ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp8'].find(t => MediaRecorder.isTypeSupported(t))
/** Width and height of a PNG. */
const pngSize = (base64: string) => { const b = Uint8Array.from(atob(base64.slice(0, 32)), c => c.charCodeAt(0)), v = new DataView(b.buffer); return v.getUint32(0) === 0x89504e47 ? `${v.getUint32(16)} x ${v.getUint32(20)}` : '' }

class Lens extends WebPlugin {
  constructor() { super(); fakes().bring = () => { this.pickFilm().then(r => this.notifyListeners('brought', r)) } }
  private canvas: HTMLCanvasElement | null = null
  private facing: Facing = 'front'
  private light = false
  private timer = 0
  private recorder: MediaRecorder | null = null
  private parts: Blob[] = []
  private first = 0
  private limit = 0
  private film: Film | null = null
  /** Width and height of each film. */
  private sizes = new Map<string, string>()
  private stopped = false
  private told(film: Film) { this.sizes.set(film.path, `${film.width} x ${film.height}`); return film }
  private fail(method: string) { const f = fakes(); if (f.fail?.method === method) { const { code } = f.fail; delete f.fail; throw refuse(code) } }
  private lens() { return { facing: this.facing, both: !fakes().only, flash: this.facing === 'back' } }
  private paint = () => { const g = this.canvas?.getContext('2d'); if (g) draw(g, this.facing, this.light, clock()) }

  async permission({ ask }: { ask: boolean }) { const f = fakes(); return { camera: f.allow ?? (ask ? f.allow = 'granted' as const : 'ask' as const) } }
  async open({ facing, place }: { facing: Facing; place: Place }) {
    this.fail('open')
    if (fakes().allow !== 'granted') throw refuse('camera_denied')
    if (!this.canvas) {
      this.canvas = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 })
      document.body.prepend(this.canvas)
      this.timer = window.setInterval(this.paint, 1000 / 30)
    }
    fakes().end = reason => { if (this.recorder) this.finish().then(film => this.notifyListeners('ended', { reason, film })) }
    this.facing = fakes().only ?? facing
    this.light = false
    await this.place({ place })
    this.paint()
    return this.lens()
  }
  async place({ place: p }: { place: Place }) {
    if (!this.canvas) throw refuse('not_open')
    this.canvas.style.cssText = `position:fixed;z-index:-1;object-fit:cover;left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px;border-radius:${p.radius ?? 0}px`
  }
  async flip() {
    if (!this.canvas) throw refuse('not_open')
    if (this.recorder) throw refuse('busy')
    if (fakes().only) throw refuse('no_camera')
    this.facing = this.facing === 'front' ? 'back' : 'front'
    this.light = false
    this.paint()
    return this.lens()
  }
  async flash({ on }: { on: boolean }) { if (!this.canvas) throw refuse('not_open'); this.light = on && this.lens().flash; return { on: this.light } }
  async record({ maxSeconds }: { maxSeconds: number }) {
    this.fail('record')
    if (!this.canvas) throw refuse('not_open')
    if (this.recorder) throw refuse('busy')
    const recorder = this.recorder = new MediaRecorder(this.canvas.captureStream(30), { mimeType: FILM(), videoBitsPerSecond: 2_000_000 })
    this.parts = []; this.film = null; this.stopped = false
    recorder.ondataavailable = e => { if (e.data.size) this.parts.push(e.data) }
    // `onstart` comes about 0.1 s after the first picture.
    this.paint()
    this.first = clock()
    await new Promise(r => { recorder.onstart = r; recorder.start(200) })
    this.limit = window.setTimeout(() => fakes().end?.('limit'), maxSeconds * 1000)
    return { firstMs: this.first }
  }
  async mark() { return { nowMs: clock() } }
  private async finish(): Promise<Film | null> {
    const recorder = this.recorder
    if (!recorder) return this.film
    clearTimeout(this.limit)
    this.recorder = null
    const seconds = (clock() - this.first) / 1000
    await new Promise(r => { recorder.onstop = r; recorder.stop() })
    this.stopped = true
    return this.film = this.told({ path: URL.createObjectURL(new Blob(this.parts, { type: recorder.mimeType })), seconds, firstMs: this.first, width: 720, height: 1280 })
  }
  async stop({ discard }: { discard: boolean }) {
    if (!this.recorder && !this.stopped) throw refuse('not_open')
    const film = await this.finish()
    if (!discard) return { film }
    if (film) await this.drop({ paths: [film.path] })
    this.film = null
    return { film: null }
  }
  async close() {
    if (this.recorder) await this.stop({ discard: true })
    clearInterval(this.timer)
    this.canvas?.remove()
    this.canvas = null
  }
  /** The drawn room, as a film of another app. With the sound core its sound is a tone of 440 Hz at -20 dBFS. */
  async pickFilm() {
    this.fail('pickFilm')
    const p = fakes().pick, { width = 720, height = 1280, seconds = 3, sound = true, cut = false, name = 'beach' } = p ?? {}
    if (p === null) return { cancelled: true }
    this.notifyListeners('picked', {})
    const mine = ++this.work, canvas = Object.assign(document.createElement('canvas'), { width, height }), g = canvas.getContext('2d')!, scale = Math.max(width / 720, height / 1280), parts: Blob[] = []
    g.setTransform(scale, 0, 0, scale, (width - 720 * scale) / 2, (height - 1280 * scale) / 2)
    const paint = () => draw(g, 'back', false, clock()), timer = window.setInterval(paint, 1000 / 30)
    paint()
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: FILM(), videoBitsPerSecond: 2_000_000 })
    recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
    recorder.start(200)
    for (let i = 1; i <= 10 && mine === this.work; i++) { await wait(seconds * 100); this.notifyListeners('progress', { part: i / 10 }) }
    await new Promise(r => { recorder.onstop = r; recorder.stop() })
    clearInterval(timer)
    if (mine !== this.work) throw refuse('cancelled')
    const film = this.told({ path: URL.createObjectURL(new Blob(parts, { type: recorder.mimeType })), seconds, firstMs: null, width, height })
    const tone = sound && (window as { __core?: boolean }).__core ? JSON.parse(await ask(`TONE ${film.seconds}`)) : { path: 'film.f32', rate: 48_000, channels: 2 }
    return { film, sound: sound ? tone : null, name, cut }
  }
  /** `join` or `pickFilm`: a newer number ends it. */
  private work = 0
  /** A browser joins nothing: the video is the film. `window.__camera.joined` has the order. Like a connector it refuses an overlay that is not one PNG as large as the film. */
  async join(order: Join) {
    this.fail('join')
    fakes().joined = order
    const list = order.overlays ?? [], o = list[0]
    if (list.length > 1 || o && (o.x !== .5 || o.y !== .5 || o.w !== 1 || o.h !== 1 || o.turn || o.from !== undefined || o.to !== undefined || pngSize(o.png) !== this.sizes.get(order.film))) throw refuse('encode_failed')
    const mine = ++this.work
    for (let i = 0; i <= 10; i++) { this.notifyListeners('progress', { part: i / 10 }); await wait(100); if (mine !== this.work) throw refuse('cancelled') }
    return { path: order.film, seconds: this.film?.seconds ?? 0 }
  }
  async cancel() { this.work++ }
  async save({ path }: { path: string }) { this.fail('save'); (fakes().saved ??= []).push(path) }
  async share({ path }: { path: string }) { this.fail('share'); (fakes().shared ??= []).push(path) }
  async drop({ paths }: { paths?: string[] }) { for (const p of paths ?? []) URL.revokeObjectURL(p) }
}
export const camera = new Lens() as unknown as CameraPlugin

/** `window.__shots`: these pictures are chosen, with the text that a phone reads in them. */
class Shots extends WebPlugin {
  private list: unknown[] = []
  async pick({ most }: { most: number }) { this.list = (window.__shots ?? []).slice(0, most); return { count: this.list.length } }
  async read({ index }: { index: number }) { const shot = this.list[index]; if (!shot) throw this.unavailable('unread'); return shot }
}
export const shots = new Shots() as unknown as import('./shots').ShotsPlugin
