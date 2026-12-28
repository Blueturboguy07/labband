// Tests only (scripts/drive.mjs --sound): the plugin over HTTP. The real Rust core runs beside the browser with a made-up microphone.
import { WebPlugin } from '@capacitor/core'
import type { StudioPlugin } from './studio'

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
    return { reply: await ask('{"cmd":"state.get"}'), mic: o.mic }
  }
  async command({ json }: { json: string }) { return { reply: await ask(json) } }
  async pickAudio() { this.notifyListeners('picked', {}); return { reply: await ask('PICK') } }
  async pickFiles() { const files = JSON.parse(await ask('FILES')); this.notifyListeners('picked', {}); return files.length ? { files } : { cancelled: true } }
  async decode({ file }: { file: string }) { const r = JSON.parse(await ask('DECODE ' + file)); if (r.error) throw new Error(r.error); return r }
  async share({ path, m4a }: { path: string; m4a?: boolean }) { ((window as { __shared?: string[] }).__shared ??= []).push(path + (m4a ? ' as m4a' : '')) }
  // Two microphones, like a phone with a headset.
  private input = ''
  async inputs() { return { list: [{ key: '15', name: 'Test Phone', kind: 'Built–in' }, { key: '3', name: 'Test Phone', kind: 'Wired Headset' }], chosen: this.input } }
  async setInput({ key }: { key: string }) { this.input = key; return this.inputs() }
  async volume() { return { volume: (window as { __volume?: number }).__volume ?? 7 } }
  async haptic() {}
  async strip(o: { top: number; high: number }) { Object.assign(window, { __strip: o }) }
  // The hidden browser stays upright while this is false.
  async turn({ free, awake }: { free: boolean; awake: boolean }) { Object.assign(window, { __free: free, __awake: awake }) }
}
export const host = new Host() as unknown as StudioPlugin
