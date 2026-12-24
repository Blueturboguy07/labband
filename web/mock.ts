// Development only: a silent stand-in for the phone, so the screen runs in a desktop browser.
import { WebPlugin } from '@capacitor/core'
import type { State } from './studio'

class Mock extends WebPlugin {
  pos = 0
  playing = false
  s: State = {
    revision: 1, beat: null, take: null, recording: false, monitor: false,
    tune: { on: true, key: 0, scale: 0, amount: 1, retune: 0.8, smooth: 0.1, shift: 0 },
    mix: { beatDb: -3, voiceDb: 0, beatMuted: false, voiceMuted: false },
    route: { name: 'Speaker', headphones: false, bluetooth: false },
    latency: { reportedMs: 24.3, measuredMs: null, offsetMs: 0, usedMs: 24.3, tunerMs: 26.7 }, notice: null,
  }
  reply(result: unknown = null) { this.s.revision++; return { reply: JSON.stringify({ ok: true, result, state: this.s }) } }
  timer = 0
  async start() {
    clearInterval(this.timer)
    this.timer = window.setInterval(() => {
      if (this.playing) this.pos += 1 / 30
      this.notifyListeners('live', { json: JSON.stringify({ position: this.pos, playing: this.playing, recording: this.s.recording, monitor: this.s.monitor, inputPeak: Math.random() * 0.6, outputPeak: 0, tuner: { voiced: this.s.recording, sung: 56.7, target: 57 }, xruns: 0, callbacks: 1, bufferFrames: 128, fault: false, progress: 0 }) })
    }, 33)
    return this.reply()
  }
  async pickBeat() { this.s.beat = { name: 'A beat with a very long file name that does not fit on one line.mp3', seconds: 30 }; return this.reply() }
  async share() {}
  async command({ json }: { json: string }) {
    const { cmd, ...a } = JSON.parse(json)
    const wave = (n: number) => Array.from({ length: 300 }, (_, i) => Math.abs(Math.sin(i / n)) * 0.8)
    if (cmd === 'peaks.get') return { reply: JSON.stringify({ ok: true, result: { beat: this.s.beat && wave(9), take: this.s.take && wave(4) }, state: this.s }) }
    if (cmd === 'tune.set') Object.assign(this.s.tune, a)
    if (cmd === 'mix.set') Object.assign(this.s.mix, a)
    if (cmd === 'latency.offset') this.s.latency.offsetMs = a.ms
    if (cmd === 'monitor.set' && a.on) return { reply: JSON.stringify({ ok: false, error: 'monitor_needs_headphones' }) }
    if (cmd === 'record.start') { this.pos = 0; this.playing = true; this.s.recording = true }
    if (cmd === 'record.stop') { this.playing = false; this.s.recording = false; this.s.take = { start: 0, seconds: this.pos } }
    if (cmd === 'transport.play') { this.playing = true; this.pos = a.position ?? this.pos }
    if (cmd === 'transport.stop') this.playing = false
    if (cmd === 'transport.seek') this.pos = a.position
    return this.reply({ runsMs: [24.1, 24.2, 24.2, 24.3, 24.3] })
  }
}

// One copy: Capacitor can ask for the stand-in more than once at startup.
export const mock = new Mock()
