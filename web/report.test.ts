// The bug report names the last take and the tool that was used, so that "it did not record my voice" shows its reason.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
Object.assign(globalThis, events, { window: globalThis, innerWidth: 384, innerHeight: 832, location: { hash: '' }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [store, { useSound }, { details, openReport, report }] = await Promise.all(['/store.ts', '/engine.ts', '/report.ts'].map(f => vite.ssrLoadModule(f)))
const { project, ui, clock, record, stop, addTrack, editTrack } = store
let take: object | null = { clip: 'take-1', seconds: 12.4 }, peak = -46.2
useSound({ sync: none, seek: none, ready: async () => true, record: none, stop: async () => take, measure: async () => ({ peak }) })
const line = async () => { openReport(); await new Promise(r => setTimeout(r, 20)); return details().split('\n').find((l: string) => l.startsWith('Last take')) }
const sing = async () => { clock.set(0); await record(); clock.set(12.4); await stop() }

addTrack('My secret song', 'voice'); addTrack('Drums', 'voice')
const [voice, other] = project.get().tracks.map((t: { id: string }) => t.id)
project.set({ selectedTrack: voice })
is.equal(await line(), 'Last take: none')
await sing()
is.equal(await line(), 'Last take: 12.4 s, peak -46 dB, play line after it')
clock.set(2); editTrack(voice, { muted: true, vol: 0 }); editTrack(other, { solo: true })
is.equal(await line(), 'Last take: 12.4 s, peak -46 dB, track muted, another track solo, track volume 0')
// Denoise and Merge give the sound of the take a new file name. The take is still in the song.
const whole = project.get().tracks.find((t: { id: string }) => t.id === voice).regions
editTrack(voice, { muted: false, vol: .7, regions: whole.map((r: object) => ({ ...r, clip: 'clean-1' })) }); editTrack(other, { solo: false }); clock.set(2)
is.equal(await line(), 'Last take: 12.4 s, peak -46 dB, other sound in its place')
editTrack(voice, { regions: whole.map((r: object) => ({ ...r, clip: 'far-1', start: 60 })) })
is.equal(await line(), 'Last take: 12.4 s, peak -46 dB, not in the song now')
editTrack(voice, { regions: [] }); peak = -120
is.equal(await line(), 'Last take: 12.4 s, only zeros, not in the song now')
// After Save and Exit, or Discard Changes, no song is open, but its tracks are still in the memory: they say why the person did not hear the take.
editTrack(voice, { regions: whole, muted: true }); clock.set(60); ui.set({ screen: 'create' })
is.equal(await line(), 'Last take: 12.4 s, only zeros, no song open, track muted')
editTrack(voice, { regions: [], muted: false })
is.equal(await line(), 'Last take: 12.4 s, only zeros, no song open')
// A new empty song is open.
const { tracks } = project.get(); project.set({ tracks: [] }); ui.set({ screen: 'studio' })
is.equal(await line(), 'Last take: 12.4 s, only zeros, not in the song now')
project.set({ tracks })
take = null; await sing()
is.equal(await line(), 'Last take: 12.4 s, no sound file')

// The page list names the opened tool. With 8 such pages and a long line about the sound, the take and the pages are all there.
for (const panel of ['timestretch', 'transpose', 'denoise', 'gain', 'shift', 'fade', 'loop', 'timestretch', 'denoise']) ui.set({ screen: 'studio', slot: 'regionToolbar', panel })
report.set({ phone: 'samsung SM-A276B, Android 16, LabBand 0.1.23', sound: 'x'.repeat(320) })
is.match(details(), /Last take: /)
is.match(details(), /Pages: .*regionToolbar\/gain > .*regionToolbar\/denoise$/)

await vite.close()
console.log('report ok')
process.exit()
