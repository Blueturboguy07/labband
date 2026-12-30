// Report 50acb703: "no input selection" with an audio interface on an iPhone. The phone here is only the plugin: it lists its microphones while the app may use them.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, hears: Record<string, (d: unknown) => void> = {}, asked: string[] = [], calm: boolean[] = []
const state = { recording: false, monitor: false, notice: null, route: { name: 'USBAudio', headphones: true, bluetooth: false }, latency: {} }, reply = JSON.stringify({ ok: true, result: null, state })
/** A box with two sockets is in the phone. */
const phone = { allowed: true, open: false, channels: 2, channel: 1, chosen: '', busy: false, one: false }
const now = () => ({ list: phone.open ? [{ key: 'in', name: 'iPhone Microphone', kind: 'Built–in' }, { key: 'box', name: 'Test Box', kind: 'USB' }] : [], chosen: phone.chosen, channels: phone.open ? phone.channels : 1, channel: phone.channels > 1 && phone.channel <= phone.channels ? phone.channel : 1 })
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: async () => ({ reply }), start: async ({ mic, safe }) => { asked.push(`start ${mic}`); calm.push(safe); if (mic) phone.open = phone.allowed; return { reply, mic: phone.allowed && (mic || phone.open) } },
  inputs: async () => now(), setInput: async ({ key }) => { phone.chosen = key; return now() },
  facts: async () => ({ text: 'to USBAudio, from USBAudio, channel 2 of 2, microphone allowed' }),
  setChannel: async ({ channel }) => { if (phone.busy) throw new Error('recording'); phone.channel = phone.one ? 1 : channel; return now() },
}
Object.assign(globalThis, events, { window: globalThis, innerWidth: 402, innerHeight: 874, CapacitorCustomPlatform: { name: 'ios', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, requestAnimationFrame: () => 0, cancelAnimationFrame: none, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
console.warn = none
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ project, ui }, { open, showInputs }, { channelName, chooseChannel, chooseInput, device, inputs }, { mayTurn }, { slots }, { details, openReport }] = await Promise.all(['/store.ts', '/native.ts', '/device.ts', '/turns.ts', '/packs/edit/index.tsx', '/report.ts'].map(f => vite.ssrLoadModule(f)))

ui.set({ screen: 'create' })
await open()
is.deepEqual(asked, ['start false'], 'the first pages do not ask for the microphone')

// The person does not allow the microphone: the page says it, and it does not show an empty list without a word.
phone.allowed = false
is.equal(await showInputs(), 'Allow the microphone in the phone settings to record')
is.deepEqual(inputs.get().list, [])

// Allowed: the page opens the microphone first, and the box is in the list.
phone.allowed = true; asked.length = 0
is.equal(await showInputs(), '')
is.deepEqual(asked, ['start true'], 'the microphone opens before the list')
is.equal(device.get().mic, true)
is.deepEqual(inputs.get().list.map((x: { name: string }) => x.name), ['iPhone Microphone', 'Test Box'])
is.equal(await showInputs(), ''); is.equal(asked.length, 1, 'an open microphone does not open again')

// The channel of the box.
is.deepEqual([inputs.get().channels, inputs.get().channel], [2, 1])
await chooseChannel(2); is.equal(inputs.get().channel, 2)
await chooseInput('box'); is.deepEqual([inputs.get().chosen, inputs.get().channel], ['box', 2])
await chooseChannel(0); is.equal(inputs.get().channel, 0)
is.deepEqual([1, 2, 0, -1].map(n => channelName(n)), ['Channel 1', 'Channel 2', 'Channel 1 + 2', 'Stereo (1 + 2)'])
// Stereo: a choice for a box and for the phone. The phone has only two words, because nobody sees its microphones. Mono is the start value.
await chooseChannel(-1); is.equal(inputs.get().channel, -1)
is.deepEqual([1, -1].map(n => channelName(n, true)), ['Mono', 'Stereo']); await chooseChannel(0)
// The phone opens only the first socket: the page shows it and says it. Channel 2 with a silent take is what the report was about.
phone.one = true; await chooseChannel(2)
is.deepEqual([ui.get().toast, inputs.get().channel], ['This device gives LabBand only its first channel', 1])
phone.one = false; ui.set({ toast: null }); await chooseChannel(0); is.equal(ui.get().toast, null)
phone.busy = true; await chooseChannel(1)
is.deepEqual([ui.get().toast, inputs.get().channel], ['Stop the recording first', 0]); phone.busy = false

// The box goes out while the page is open: the phone tells it, also when the loudspeaker stays the same.
phone.channels = 1; hears.inputs(now())
is.deepEqual([inputs.get().channels, inputs.get().channel], [1, 1]) // the row is gone
is.ok(slots.inputChannel && mayTurn({ screen: 'settings', slot: 'inputChannel', trackView: null, sheet: null }), 'the sheet is there, and it turns with the phone like Input Device')

// A bug report of an iPhone has a line about the sound, like Android.
openReport(); await new Promise(r => setTimeout(r, 20))
is.match(details(), /Sound: to USBAudio, from USBAudio, channel 2 of 2/)
// Audio Safe Mode: the switch reaches the iPhone at once, and the sound opens again with it. Another change of the song asks nothing.
calm.length = 0; asked.length = 0
const safeMode = async (on: boolean) => { project.set({ settings: { ...project.get().settings, safeMode: on } }); await new Promise(r => setTimeout(r, 20)) }
await safeMode(true); project.set({ snap: !project.get().snap }); await new Promise(r => setTimeout(r, 20))
is.deepEqual([asked, calm, device.get().mic], [['start false'], [true], true], 'on')
await safeMode(false); is.deepEqual(calm, [true, false], 'off')

await vite.close()
console.log('inputs ok')
process.exit()
