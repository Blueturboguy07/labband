import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type Tune = { on: boolean; key: number; scale: number; amount: number; retune: number; smooth: number; shift: number }
export type Mix = { beatDb: number; voiceDb: number; beatMuted: boolean; voiceMuted: boolean }
export type State = {
  revision: number
  beat: { name: string; seconds: number } | null
  take: { start: number; seconds: number } | null
  recording: boolean
  monitor: boolean
  tune: Tune
  mix: Mix
  route: { name: string; headphones: boolean; bluetooth: boolean }
  latency: { reportedMs: number; measuredMs: number | null; offsetMs: number; usedMs: number; tunerMs: number }
  notice: string | null
}
export type Live = {
  position: number; playing: boolean; recording: boolean; monitor: boolean
  inputPeak: number; outputPeak: number
  tuner: { voiced: boolean; sung: number; target: number }
  xruns: number; callbacks: number; bufferFrames: number; fault: boolean; progress: number
}
type Reply<T> = { ok: true; result: T; state: State } | { ok: false; error: string }

interface StudioPlugin {
  start(): Promise<{ reply: string }>
  command(options: { json: string }): Promise<{ reply: string }>
  pickBeat(): Promise<{ reply?: string; cancelled?: boolean }>
  share(options: { path: string }): Promise<void>
  addListener(event: 'live', cb: (data: { json: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'state', cb: (data: { reply: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'stream', cb: (data: { running: boolean; reason: string }) => void): Promise<PluginListenerHandle>
}

export const plugin = registerPlugin<StudioPlugin>('Studio', import.meta.env.DEV ? { web: () => import('./mock').then(m => m.mock) } : {})

export function read<T = unknown>(text: string): { result: T; state: State } {
  const reply = JSON.parse(text) as Reply<T>
  if (!reply.ok) throw new Error(reply.error)
  return reply
}

export async function run<T = unknown>(cmd: string, args: object = {}) {
  return read<T>((await plugin.command({ json: JSON.stringify({ cmd, ...args }) })).reply)
}
