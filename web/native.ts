// The sound of the phone: gives the song to the Rust core and brings back position, levels, takes and notices.
import { fileName, type Format } from './formats'
import { engine, levels, source, type Clip, type Look, type Print, type Sound, type Take } from './engine'
import { barSeconds, clock, endTake, heardEnd, lastTake, project, songEnd, ui, type Project, type Track, type Transport } from './store'
import { lineAfter } from './rules'
import { Line, type Loop } from './line'
import { patternHits } from './midi'
import { ended, specOf } from './spec'
import { flush } from './keep'
import { own, t } from './lang'
import { LOADING, device, ear, inputs, lastSplit, lookInputs, noMic, real, say, unasked } from './device'
import { back, during, isIphone, plugin, read, run, shareOut, type Incoming, type Live, type State } from './studio'

const swing = (text: string) => Float32Array.from(atob(text), c => (c.charCodeAt(0) - 128) / 127)
/** The core tells the place of a pad after each block of sound, and a block has 2 to 85 ms: small differences are its jitter, with a Bluetooth headset up to 0.1 s. Within one sound the line never jumps for that. The core counts the starts and the rounds, also in a fast roll. */
export function padAt(was: typeof levels.pad, now: Live['pad'], at: number): typeof levels.pad {
  if (!now) return null
  const [note, x, pace, start] = now
  if (was?.note !== note || was.pace !== pace || was.start !== start) return { note, x, pace, at, start }
  const want = was.x + (at - was.at) / 1000 * pace, off = x - want
  return { note, x: Math.abs(off) > .3 * pace ? x : want + off * .1, pace, at, start }
}
/** The bar of an import, as in packs/move/bring.ts: `part` of the decoder, then `core`. It moves from the first moment on, in 25 steps: each paint takes time from the decoder. */
export const importBar = (ms: number, part: number, core: number) => Math.round(25 * (.1 * (1 - Math.exp(-ms / 1000)) + .9 * (.6 * part + .4 * core))) / 25
/** A drag changes the song 60 times a second. The core gets the newest state at most this often (ms). */
const PACE = 40
/** A new tempo makes the sounds of all regions again. While nothing plays, the core waits until the person has stopped looking for it (ms): each step of a held + took its time from the last one. */
const REST = 300
const tell = (e: unknown) => ui.set({ toast: say(e) })
const NOTES = new Set(['instrument', 'sampler', 'looper', 'drums'])

const isReal = (t?: Track) => /^Real /.test(String(t?.data?.inst ?? t?.data?.kit))
/** The page of a real instrument says it below its name. A message would lie on its keys. */
const sayLoading = () => { const p = source(); if (!(/^(virtualInstruments|drumMachine)$/.test(ui.get().slot ?? '') && isReal(p.tracks.find(t => t.id === p.selectedTrack)))) ui.set({ toast: LOADING }) }

let hushed = isIphone
/** Once for each start of the app: the user plays, and the phone is silent. VoiceTrainer says it on its own page. */
const hush = async () => {
  if (hushed || ui.get().slot === 'voiceTrainer') return
  const { volume } = await plugin.volume().catch(() => ({ volume: 1 }))
  if (volume === 0 && !hushed) { hushed = true; ui.set({ toast: 'Your phone’s media volume is 0' }) }
}

class Phone implements Sound {
  private sent: unknown[] = []
  private text = ''
  private sending: Promise<void> | null = null
  private timer = 0
  private frame = 0
  /** The screen counts on between the reports. */
  private line = new Line()
  private moving = false
  private counting = false
  /** Reports from before this moment can still show the old state. */
  private trust = 0
  private rounds = 0
  private jam: { track: string; pattern: number; text: string } | null = null
  /** A take that the phone ended (a call, a pulled cable). */
  private rescued: Take | null | undefined
  /** `stop` waits for the answer of the core. */
  private ending = false
  /** Play or Record waits for the core, and this is its place. The core can be at other work for seconds (Denoise, a large song). Until its answer the line stands still
   *  and no report counts: they still say "not playing". Stop takes the wish back. */
  private due: { at: number } | null = null

  // ---- the song ----
  sync() {
    if (!this.changed()) return
    const rest = this.scale !== 1 && !this.moving
    if (this.timer) { if (!rest) return; clearTimeout(this.timer) }
    this.timer = window.setTimeout(() => { this.timer = 0; this.push() }, rest ? REST : PACE)
  }
  private changed() {
    const p = source(), now = [p.tracks, p.tempo, p.beats, p.note, p.key, p.metronome, p.metVol, p.cycle && p.cycleFrom, p.cycle && p.cycleTo, p.master, p.mastering, p.masterMix, p.selectedTrack]
    return now.some((x, i) => x !== this.sent[i]) ? now : null
  }
  /** Sends the song now. Commands stay in their order, so the next command already meets the new song. */
  private push(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = 0
    const now = this.changed()
    if (!now) return this.sending ?? Promise.resolve()
    if (this.sending) return this.sending.then(() => this.push())
    this.sent = now
    const song = JSON.stringify(specOf(source()))
    this.loopAgain()
    const scale = this.scale
    this.scale = 1
    const tracks = source().tracks
    if (tracks.some(t => t.frozen && this.has.some(o => o.id === t.id && !o.frozen))) this.froze = true
    if (song === this.text) { this.has = tracks; return Promise.resolve() }
    this.text = song
    this.late = scale !== 1
    return this.sending = plugin.command({ json: `{"cmd":"session.set","scale":${scale},"song":${song}}` }).then(r => { read(r.reply); this.has = tracks }).catch(e => { this.sent = []; this.text = ''; this.has = []; console.warn('session.set', e) }).finally(() => { this.sending = null; if (this.late) { this.late = false; this.trust = performance.now() + 250 } if (this.changed()) this.sync() })
  }

  // ---- transport ----
  private go(at: number) { const now = performance.now(); this.line.set(at, now); this.trust = now + 250; this.moving = true; cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(this.tick) }
  /** Levels that nobody heard yet: when, left, right. */
  private loud: [number, Live][] = []
  private halt() { this.moving = false; cancelAnimationFrame(this.frame); this.loud = []; levels.left = levels.right = 0; levels.tones = levels.bars = levels.cut = null }
  /** The cycle goes around between two reports too. The core counts in samples (21 µs): a song that begins less than half of one before the end is at the end, and goes on. */
  private cycle(): Loop { const p = source(), bar = barSeconds(p); return p.cycle && !this.counting ? [p.cycleFrom * bar, p.cycleTo * bar - 1e-5] : null }
  private place(when: number) { return this.line.place(when, this.cycle()) }
  /** `now`: the time of this picture. The page comes to it some ms later, each time another number, and the steps were not even. */
  private tick = (now = performance.now()) => {
    if (!this.moving) return
    engine.tell().time(this.line.go(now, this.cycle()))
    this.frame = requestAnimationFrame(this.tick)
  }
  /** The core is ahead of the loudspeaker. */
  heardAt(when: number) {
    const p = source(), bar = barSeconds(p), t = this.place(when - device.get().latency.outMs)
    return levels.round && p.cycle && t < p.cycleFrom * bar ? t + (p.cycleTo - p.cycleFrom) * bar : t
  }
  /** Play and Record begin when the real instruments of the song are there: a long note that began before its instrument was silent up to its end. The word "Loading" shows until then. */
  private async loaded(wanted: () => boolean) {
    for (let n = 0; wanted() && source().tracks.some(isReal); n++) {
      if ((await run<boolean>('sounds.ready', { again: !n })).result !== false || !wanted()) return
      if (n % 40 === 0 && real.get().loading) sayLoading()
      await new Promise(r => setTimeout(r, 60))
      if (this.changed()) await this.push()
    }
  }
  play(at: number) {
    this.halt()
    this.jam = null
    const due = this.due = { at }, wanted = () => this.due === due
    const start = async () => {
      await this.push()
      // The song can change while it waits.
      if (this.changed()) await this.push()
      await this.loaded(wanted)
      if (!wanted()) return
      this.card(source() === project.get() ? t(own(project.get().name ?? 'Untitled')) : undefined)
      await run('transport.play', { at: due.at })
      if (!wanted()) return
      this.due = null
      this.go(due.at)
      await hush()
    }
    start().catch(e => { if (wanted()) { this.due = null; tell(e); engine.tell().stopped() } })
  }
  private card(title?: string) { plugin.card({ title, play: t('Play'), pause: t('Pause'), close: t('Close'), song: t('Song') }).catch(() => {}) }
  /** Play on a headset means the song, and under a tool nobody sees it. So the phone has no song until the next Play of the page. */
  guest() { this.card() }
  /** The song began or ended without the page: on the card of the phone, with a headset, or behind another app. The core did it already. */
  outside(playing: boolean, at: number) {
    const { transport } = project.get()
    if (playing && transport === 'stopped' && source() === project.get()) { project.set({ transport: 'playing' }); this.go(at) }
    if (playing || transport !== 'playing') return
    this.rescued = null // so `stop` sends no command: a new Play can be on its way
    engine.tell().time(at)
    engine.tell().stopped()
  }
  /** The sound came back after another app had it. Its first reports still show the old state. */
  woke() { this.trust = performance.now() + 250 }
  private scale = 1
  /** A song with a new speed is on its way to the core. */
  private late = false
  /** The new speed and the new place come in one command, so the sound goes on without a jump. */
  retime(k: number) {
    this.scale *= k
    if (Math.abs(this.scale - 1) < 1e-9) this.scale = 1 // + and then Undo
    if (this.aim !== null) this.aim *= k
    if (this.due) this.due.at *= k
    if (this.moving) { const now = performance.now(); this.line.set(this.place(now) * k, now); this.trust = now + 250 }
  }
  private aim: number | null = null
  private seeking = false
  /** A drag of the song sends many places: only the newest one counts. */
  seek(at: number) {
    this.aim = at
    if (this.due) this.due.at = at
    if (this.moving) { const now = performance.now(); this.line.set(at, now); this.trust = now + 250 }
    if (this.seeking) return
    this.seeking = true
    // A place counts in the newest song.
    const next = async () => { while (this.aim !== null) { if (this.changed()) await this.push(); const to = this.aim; this.aim = null; await run('transport.seek', { at: to }) } }
    next().catch(() => {}).finally(() => { this.seeking = false })
  }
  /** The first start of the microphone takes about a second. On some phones it does not start at all. */
  async ready() {
    if (device.get().mic) return true
    const slow = setTimeout(() => ui.set({ toast: 'Starting the microphone' }), 400)
    const on = await askMic()
    clearTimeout(slow)
    if (!on) tell(noMic())
    return on
  }
  async record(track: string, at: number, lead: number) {
    const notes = NOTES.has(project.get().tracks.find(t => t.id === track)?.kind ?? '')
    levels.take = []; levels.wave = []; levels.since = 0; levels.round = 0; this.rounds = 0; this.jam = null; this.rescued = undefined
    this.counting = lead > 0
    const due = this.due = { at }, wanted = () => this.due === due
    try {
      if (!notes && !await askMic()) throw noMic()
      await this.push()
      await this.loaded(wanted)
      if (!wanted()) return
      // The picture waits for the sound: the recording starts a few hundredths after the tap.
      await run('record.start', { track, at, lead, notes })
      if (!wanted()) return
      this.due = null
      this.go(at - lead)
    } catch (e) { if (!wanted()) return; this.due = null; tell(e); this.rescued = null; engine.tell().stopped() }
  }
  async stop(was: Transport): Promise<Take | null> {
    this.halt()
    this.due = null
    this.counting = false
    try {
      if (this.rescued !== undefined) return this.rescued
      this.ending = true
      return (await run<Take | null>(was === 'playing' ? 'transport.stop' : 'record.stop')).result ?? this.rescued ?? null
    } catch (e) { if (this.rescued) return this.rescued; tell(e); return null } finally {
      this.ending = false; this.rescued = undefined
      // The store puts the take in first. Then the song goes to the disk at once: the core remembers the take only until a file names it.
      if (was === 'recording') setTimeout(flush)
    }
  }

  async sample(on: boolean): Promise<Take | null> {
    if (!on) return (await run<Take | null>('record.stop')).result
    if (!await askMic()) throw noMic()
    await run('record.start', { track: 'pad', at: 0, quiet: true })
    return null
  }

  // ---- files ----
  async pick(progress: (part: number) => void, how?: { track?: true; late?: true }, archive?: (files: Incoming[]) => void): Promise<Clip | null> {
    // The iPhone tells no progress, and it is quick: the bar gets slower and slower and ends with the file. On a slow Android phone this bar stood still at its end for seconds.
    let timer = 0, part = -1, old = -1
    const heard = [await plugin.addListener('decoding', d => { if (!d.file) { part = d.part; old = levels.done } }), await plugin.addListener('picked', () => { const from = performance.now(); progress(0); timer = window.setInterval(() => {
      // The core begins when the decoder is ready. Its number still shows the end of the work before, until then.
      if (old >= 0 && levels.done !== old) old = -2
      progress(part < 0 ? 1 - Math.exp((from - performance.now()) / 1500) : importBar(performance.now() - from, part, old === -2 ? levels.done / 100 : 0))
    }, 60) })]
    try { const r = await during(plugin.pickAudio(how)); if (r.files) archive?.(r.files); return r.cancelled || !r.reply ? null : read<Clip>(r.reply).result } finally { clearInterval(timer); heard.forEach(h => h.remove()) }
  }
  async peaks(clip: string) {
    const { result } = await run<{ rate: number; seconds?: number; base64: string }>('clip.peaks', { clip, rate: 50 })
    return { rate: result.rate, seconds: result.seconds, values: Uint8Array.from(atob(result.base64), c => c.charCodeAt(0)) }
  }
  async ends(clip: string, from: number, to: number, count: number) { return swing((await run<string>('clip.ends', { clip, from, to, count })).result) }
  private asking = 0
  /** The wave of the running take comes from the file that it writes, so it is the same wave as later. */
  private look() {
    if (this.asking > performance.now()) return
    const wave = levels.wave
    this.asking = performance.now() + 2000
    run<string | null>('record.wave', { from: wave.length / 2 }).then(({ result }) => { if (result && wave === levels.wave) for (const v of swing(result)) wave.push(v) }).catch(() => {}).finally(() => { this.asking = performance.now() + 50 })
  }
  async key(track: string, audio?: object[]) { await this.push(); return (await run<{ root: number; minor: boolean } | null>('clip.key', { track, audio })).result }

  // ---- played by hand ----
  /** The tracks that the core has now, and the touches that wait in its queue. */
  private has: Track[] = []
  private waiting = 0
  /** The keys that went down on the short way of Android. Before each block of sound the core empties the queue first and the short way after it, so their up must not take the queue: the key would hang. */
  private short = new Set<string>()
  touch(track: string, note: number, vel: number) {
    // The short way passes the queue. So a finger comes down on it only when its track is ready, and no touch may pass an older one.
    const t = source().tracks.find(t => t.id === track), key = `${track} ${note}`, up = !vel && this.short.delete(key)
    if ((up || t && !this.waiting && this.has.includes(t)) && window.studioFingers?.touch(track, note, vel)) { if (vel) this.short.add(key); return }
    if (this.changed()) this.push()
    this.waiting++
    plugin.command({ json: `{"cmd":"live.touch","track":"${track}","note":${note},"vel":${vel}}` }).catch(() => {}).finally(() => { this.waiting-- })
  }
  loop(track: string, pattern: number | null) {
    if (pattern === null) { if (this.jam) run('live.loop', { track }).catch(() => {}); this.jam = null; return }
    this.jam = { track, pattern, text: '' }
    this.push().then(() => this.loopAgain()).then(hush)
  }
  /** An edit of the pattern is heard in the running loop. */
  private loopAgain() {
    const t = this.jam && project.get().tracks.find(t => t.id === this.jam!.track)
    if (!this.jam || !t) return
    const loop = patternHits(t, this.jam.pattern), text = JSON.stringify(loop)
    if (text === this.jam.text) return
    this.jam.text = text
    run('live.loop', { track: t.id, ...loop }).catch(() => {})
  }
  scope(track: string | null, slot = 0) { this.loud = []; levels.tones = levels.bars = levels.cut = null; run('scope.set', { track, slot }).catch(() => {}) }
  watch(track: string | null, note = 0) { levels.pad = null; run('pad.watch', { track, note }).catch(() => {}) }
  private field = ''
  live(track: string, name: string, x?: number, y?: number) {
    const text = JSON.stringify({ cmd: 'live.fx', track, name, x, y })
    if (text === this.field) return
    this.field = text
    plugin.command({ json: text }).catch(() => {})
  }
  private turn = 0
  async preview(clip: string | null) {
    // The core waits for a real instrument, and each other command behind it. So the page waits first, and Pause ends that.
    const turn = ++this.turn, name = /^play:\w+\|(Real [^|]+)/.exec(clip ?? '')?.[1]
    for (let again = true; name; again = false) {
      const { ready, fault } = (await run<{ ready: boolean; fault?: string }>('sounds.load', { name, again })).result
      if (turn !== this.turn) return
      if (ready) break
      if (fault) throw new Error(fault) // `heard` says why
      await new Promise(r => setTimeout(r, 60))
    }
    return (await run<{ seconds: number | null }>('live.preview', { clip })).result.seconds ?? undefined
  }
  hand(at: number, file?: { clip: string; semis: number }) { plugin.command({ json: JSON.stringify(file ? { cmd: 'live.preview', ...file, at } : { cmd: 'live.hand', at }) }).catch(() => {}) }
  async tones(clip: string, at: number, semis: number) { return (await run<number[]>('clip.tones', { clip, at, semis })).result }
  async notes(track: string, audio?: object[]) { await this.push(); return (await run<[number, number, number, number][]>('clip.notes', { track, audio })).result ?? [] }
  async midi(track: string) { await this.push(); return (await run<{ kind: 'drums' | 'voice'; notes: [number, number, number, number][] }>('clip.midi', { track })).result }
  /** The core tells its progress with the live reports. */
  private async slow<T>(work: Promise<{ result: T }>, progress?: (part: number) => void): Promise<T> {
    levels.done = 0
    const timer = progress && window.setInterval(() => progress(levels.done / 100), 60)
    try { return (await work).result } finally { clearInterval(timer) }
  }
  print(clip: string, how: Print, progress?: (part: number) => void) { return this.slow(run<{ clip: string; seconds: number; silent?: boolean }>('clip.print', { clip, ...how }), progress) }
  merge(audio: object[], from: number, to: number, progress?: (part: number) => void) { return this.slow(run<{ clip: string; seconds: number; fadeIn: number; fadeOut: number }>('clip.merge', { audio, from, to }), progress) }
  /** The Splitter works on a thread of its own in the core (native/core/src/apart.rs). `id`: a split that is over cannot stop the next one. */
  async split(clip: string, how: { from: number; to: number; quiet?: boolean }, names: string[], progress: (part: number, left?: number) => void, alive: () => boolean) {
    const began = Date.now()
    let by = 'no engine', end = 'failed after'
    try {
      const { id } = (await run<{ id: number }>('split.start', { clip, ...how, stems: names })).result
      for (;;) {
        if (!alive()) { end = 'stopped after'; await run('split.stop', { id }); throw new Error('stopped') }
        const now = (await run<{ part: number; left?: number | null; engine?: string; clips?: string[]; seconds?: number }>('split.step', { id })).result
        by = now.engine || by
        progress(now.part, now.left ?? undefined)
        if (now.clips) { end = `${Math.round(now.seconds!)} s of sound in`; return { clips: now.clips, seconds: now.seconds! } }
        await new Promise(r => setTimeout(r, 100))
      }
    } finally { lastSplit.text = `${by}, ${names.length} tracks, ${end} ${Math.round((Date.now() - began) / 1000)} s` }
  }
  async measure(clip: string) { return (await run<Look>('clip.measure', { clip })).result }
  mix(whole: true): Promise<Look>
  mix(whole?: false): Promise<(Look & { track: string })[]>
  async mix(whole?: boolean): Promise<never> { await this.push(); return (await run('mix.measure', { whole: !!whole })).result as never }
  async hits(clip: string, from: number, to: number) { return (await run<[number, number][]>('clip.hits', { clip, from, to })).result }
  private files = new Map<string, Promise<void>>()
  private last: Promise<void> = Promise.resolve()
  /** The same request again waits for the file that is on its way. Another request comes after it, with the song of the moment of its tap. */
  share(name: string, format: Format, track?: string, saved?: Project) {
    const p = saved ?? source(), song = JSON.stringify(specOf(ended(p, (track ? songEnd : heardEnd)(p)))), key = JSON.stringify([name, format, track, song])
    let file = this.files.get(key)
    if (!file) {
      file = during(this.last.then(() => this.send(song, name, format, track, saved && 'Audio saved'))).finally(() => { this.files.delete(key) })
      this.files.set(key, file)
      this.last = file.catch(() => {})
    }
    return file
  }
  /** The core writes all files but M4A: the phone makes that one from a WAV. */
  private async send(song: string, name: string, format: Format, track?: string, message?: string) {
    // Another song in the core would break a recording that started in between.
    if (/recording|countin/.test(project.get().transport)) throw new Error('recording')
    const m4a = format === 'm4a'
    // The core exports the song that it has. So both commands go out together, and then it gets the open song again.
    let given: Promise<void> | undefined
    if (song !== this.text || this.sending) {
      given = plugin.command({ json: `{"cmd":"session.set","song":${song}}` }).then(r => { read(r.reply); this.push() }).catch(e => { this.text = ''; this.push(); throw e })
      this.text = song; this.sent = []; this.has = []
    }
    const [{ result }] = await Promise.all([run<{ path: string }>('export.render', { format: m4a ? 'wav' : format, title: name, name: fileName(name), track }), given])
    // A share sheet does not open while another app is on the screen.
    if (document.hidden) await new Promise<void>(r => document.addEventListener('visibilitychange', () => r(), { once: true }))
    await shareOut({ path: result.path, m4a }, message)
  }
  async render(name: string, seconds: number, progress: (part: number) => void) { await this.push(); return (await this.slow(run<{ path: string }>('export.render', { name, from: 0, to: seconds }), progress)).path }
  async bring(path: string, name: string, raw?: { rate: number; channels: number }) {
    if (raw) return (await run<Clip>('clip.import', { path, name, rate: raw.rate, channels: raw.channels })).result
    try { return (await run<Clip>('clip.import', { path, wav: true, name })).result } finally { await this.forget([path]) }
  }
  async forget(names: string[]) {
    // No song of the core may hold a sound that goes away.
    await this.push()
    for (const f of names.filter(n => n.includes('/'))) await run('file.write', { name: `export/${f.split('/').pop()}`, text: null })
    const clips = names.filter(n => !n.includes('/'))
    if (clips.length) await run('clip.drop', { clips })
  }
  async delay() {
    if (!await askMic()) throw noMic()
    const r = await run<{ medianMs: number }>('latency.calibrate')
    this.state(r.state)
    return r.result.medianMs
  }
  async setDelay(ms: number | null) { this.state((await run('latency.set', { ms })).state) }
  /** The newest wish. The person can leave the Studio before the question for the microphone or the core answers. */
  private hears = false
  async monitor(on: boolean) {
    this.hears = on
    if (on && !await askMic()) throw noMic()
    if (this.hears !== on) return
    // Video Mix switches it on again by itself. In between, another device can be there.
    if (on && unasked()) throw new Error('monitor_bluetooth')
    const { state } = await run('monitor.set', { on, port: device.get().port })
    this.state({ ...state, monitor: state.monitor && this.hears })
  }
  /** On the first pages nobody hears the microphone: the reference app closes its sound engine with the Studio. Only Video Mix has its own headphones button there. In the Studio it stays off until the person switches it on again. */
  calm() {
    const u = ui.get()
    if (u.screen !== 'create' || u.slot === 'videoMix') return
    if (device.get().asks) device.set({ asks: false })
    if (!this.hears && !device.get().monitor) return
    this.hears = false
    device.set({ monitor: false })
    // An older report of the phone can say "on" before this answer.
    run('monitor.set', { on: false }).then(({ state }) => this.state({ ...state, monitor: state.monitor && this.hears }), () => {})
  }

  // ---- reports ----
  /** The person froze a track, and nobody said yet that it got no room. A song that opens says nothing. */
  private froze = false
  private refused = 0
  /** When a real instrument began to load (ms), and how many times one was missing. The first report only gives the number: a page that starts again finds an old one. */
  private loads = 0
  private missing = -1
  heard(l: Live) {
    const now = performance.now(), { loading = 0, missing = 0 } = l
    if (!loading) this.loads = 0; else this.loads ||= now
    const long = !!loading && now - this.loads > 300
    if (long !== real.get().loading) {
      real.set({ loading: long })
      if (long) sayLoading()
    }
    if (missing !== this.missing) { if (this.missing >= 0) tell(l.full ? 'sound_full' : 'sound_broken'); this.missing = missing }
    if ((l.refused ?? 0) !== this.refused) { this.refused = l.refused ?? 0; if (this.froze) { this.froze = false; tell(l.tight ? 'disk_full' : 'freeze_full') } }
    // The core is ahead of the loudspeaker: the master level and the picture of an effect wait until the person hears it. A report comes each 33 ms.
    this.loud.push([now + device.get().latency.outMs - 16, l])
    while (this.loud[0]?.[0] <= now) { const [at, { left, right, tones = null, bars = null, cut = null, pad }] = this.loud.shift()!; Object.assign(levels, { left, right, tones, bars, cut, pad: padAt(levels.pad, pad, at) }) }
    levels.input = l.input; levels.done = l.progress
    Object.assign(ear, l.tuner)
    if (!this.moving) return
    // Until the core has the new speed, it counts in the old time.
    if (this.late || this.scale !== 1 || now < this.trust && !(l.playing && Math.abs(l.position - this.place(now)) < .3)) return
    // The line stands here too: a tool does not say Stop after it, and its line ran on in the Studio.
    if (!l.playing) { this.halt(); return engine.tell().stopped() }
    this.trust = Math.min(this.trust, now)
    this.line.hear(l.position, now, this.cycle())
    if (this.counting && l.counting <= 0) { this.counting = false; engine.tell().recording() }
    if (project.get().transport !== 'recording' || this.counting) return
    if (l.rounds !== this.rounds) { this.rounds = l.rounds; levels.round = Math.max(1, levels.take.length); const p = project.get(), bar = barSeconds(p); levels.since = p.cycleTo * bar - lastTake.start + (l.rounds - 1) * (p.cycleTo - p.cycleFrom) * bar }
    levels.take.push(Math.min(1, l.input))
    // A microphone that works is never exactly 0 for a second. The phone gives zeros when another app has it or the user switched it off.
    if (levels.take.length === 30 && !levels.take.some(x => x > 0) && !NOTES.has(project.get().tracks.find(t => t.id === lastTake.track)?.kind ?? '')) tell('mic_silent')
    this.look()
  }
  state(s: State) {
    const { name, headphones, bluetooth, speaker, port } = s.route
    // The question is for one device. When another one plays, it closes.
    device.set({ route: name, headphones, bluetooth, speaker, port, monitor: s.monitor, latency: s.latency, asks: device.get().asks && bluetooth && !speaker && port === device.get().port })
    if (s.notice === 'headphones_removed') { if (source().transport !== 'stopped') engine.tell().stopped() }
    else if (s.notice) tell(s.notice)
  }
  /** The connector ended the take by itself. Its report "not playing" can come before the take: then `stop` already waits for it. */
  ended(take: Take | null) { if (this.ending) this.rescued = take; else if (this.moving || project.get().transport !== 'stopped') { this.rescued = take; engine.tell().stopped() } }
}
export const phone = new Phone()

const listen = async () => {
  await plugin.addListener('live', d => phone.heard(JSON.parse(d.json)))
  await plugin.addListener('state', d => { try { const r = read<Take | null>(d.reply); phone.state(r.state); if (r.result && 'clip' in r.result) phone.ended(r.result) } catch { /* the core is not open */ } })
  await plugin.addListener('card', d => phone.outside(d.playing, d.at))
  await plugin.addListener('inputs', d => inputs.set(d))
  await plugin.addListener('saved', ({ fault }) => { const words = back(); if (fault) tell({ code: fault }); else ui.set({ toast: words }) })
  await plugin.addListener('stream', d => {
    device.set({ on: d.running, ...(d.running && d.mic === false && device.get().mic ? { mic: false } : {}) })
    if (d.running) phone.woke()
    if (d.running || d.reason === 'microphone') return
    if (d.reason === 'audio_failed') tell(d.reason)
    if (project.get().transport === 'playing') engine.tell().stopped()
  })
}
/** Opens the sound without the microphone, for the lists on the first pages. */
export async function open() {
  await listen()
  let calm = safe()
  engineOn = plugin.start({ mic: false, safe: calm }).then(r => { const { state } = read(r.reply); phone.state(state); device.set({ on: true, ...(r.mic ? { mic: true } : {}), fault: r.fault ?? '' }) }).catch(tell)
  project.on(() => phone.sync())
  phone.sync()
  run<{ name: string; credit: string }[]>('sounds.list').then(({ result: list }) => real.set({ list }), () => {})
  // The detector of the tuner costs more than a page with pads. It runs only while the tuner or VoiceTrainer shows.
  let tuner: boolean | null = null
  const tune = () => { const on = /^(tuner|voiceTrainer)$/.test(ui.get().slot ?? ''); if (on !== tuner) { tuner = on; run('ear.set', { on }).catch(() => {}) } }
  ui.on(tune)
  tune()
  // Each way out of the Studio. A page that starts again finds the switch as the core still has it.
  for (const s of [ui, device]) s.on(() => phone.calm())
  // Audio Safe Mode: the phone opens its sound again, in the plain way with large buffers. An iPhone does it after a take that runs.
  project.on(() => { if (safe() !== calm) { calm = safe(); device.set({ mic: null, fault: '' }); engineOn = engineOn.then(() => start(false)).then(() => {}, tell) } })
  // The Studio opens: now the phone asks for the microphone, like the reference app.
  let asked = false
  const look = () => { if (!asked && ui.get().screen !== 'create') { asked = true; if (!device.get().fault) askMic() } }
  ui.on(look)
  look()
}
let engineOn: Promise<void> = Promise.resolve(), asking: Promise<boolean> | null = null
const safe = () => project.get().settings.safeMode
/** Android opens the microphone also for `mic: false`, when the user allowed it before. */
const start = async (mic: boolean) => {
  const r = await plugin.start({ mic, safe: safe() })
  phone.state(read(r.reply).state)
  device.set({ on: true, ...(mic || r.mic ? { mic: r.mic !== false } : {}), fault: r.fault ?? '' })
  return r.mic !== false
}
export function askMic(): Promise<boolean> {
  if (device.get().mic) return Promise.resolve(true)
  return asking ??= engineOn.then(() => start(true)).catch(e => { device.set({ mic: false, fault: String(e?.message ?? e) }); return false }).finally(() => { asking = null })
}
/** For the page Input Device. An iPhone lists its microphones only while it may use them, so the microphone opens first, like in the Studio.
 *  Gives the reason when it does not open. */
export async function showInputs(): Promise<string> {
  const why = isIphone && !await askMic() ? say(noMic()) : ''
  await lookInputs()
  return why
}

/** The app closed during a recording or before the song with the take was written: the take comes back to its track. */
export async function rescue() {
  const { result } = await run<{ clip: string; track: string; at: number; seconds: number } | null>('take.recovered')
  const t = result && project.get().tracks.find(t => t.id === result.track)
  if (!result || !t || JSON.stringify(project.get().tracks).includes(`"${result.clip}"`)) return
  endTake(t, result.clip, result.at, result.seconds)
  const p = project.get(), bar = barSeconds(p)
  clock.set(lineAfter(result.at, result.seconds, p.cycle ? [p.cycleFrom * bar, p.cycleTo * bar] : null))
  lastTake.track = t.id
  ui.set({ toast: 'Your last recording is back' })
  flush()
}
