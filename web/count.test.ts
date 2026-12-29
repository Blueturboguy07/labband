// Report 50acb703: on an iPhone the plugin answered `undefined` for a value that is not there. So no iPhone counted its use, and the settings page had an error.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }
const phone = { name: 'ios', plugins: {} }, kept = new Map<string, string>(), sent: any[] = [], errors: string[] = []
/** What the plugin answers when a value is not there. The iPhone up to 0.1.21: nothing. Android up to 0.1.21: an object without a value. Now both: null. */
let empty: unknown
const calls: Record<string, (o: any) => Promise<unknown>> = {
  'Publik.read': async ({ name }) => kept.has(name) ? { value: kept.get(name) } : empty,
  'Publik.write': async ({ name, value }) => { value === null ? kept.delete(name) : kept.set(name, value) },
  'CapacitorHttp.request': async ({ url, data }) => { if (url.endsWith('/telemetry')) sent.push(data); return { status: 200, data: { claim_state: 'claimed' } } },
}
const headers = ['Publik', 'CapacitorHttp'].map(name => ({ name, methods: Object.keys(calls).filter(c => c.startsWith(name + '.')).map(c => ({ name: c.split('.')[1], rtype: 'promise' })) }))
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: phone, Capacitor: { PluginHeaders: headers, nativePromise: (plugin: string, name: string, o: unknown) => calls[`${plugin}.${name}`](o) }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none } })
process.on('unhandledRejection', e => errors.push(String(e)))
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })

const faults: string[] = [], check = (name: string, now: unknown, want: unknown) => { try { is.deepEqual(now, want) } catch { faults.push(`${name}: ${JSON.stringify(now)}, not ${JSON.stringify(want)}`) } }
for (const [os, name, answer] of [['ios', 'an iPhone with the old plugin', undefined], ['android', 'an Android phone with the old plugin', {}], ['ios', 'an iPhone', { value: null }], ['android', 'an Android phone', { value: null }]] as const) {
  phone.name = os; empty = answer
  vite.moduleGraph.invalidateAll()
  const { countsUse, ensureSignedIn, setCountsUse, signOut } = await vite.ssrLoadModule('/publik.ts')
  /** The app starts, and the person is signed in. */
  const start = async () => { sent.length = 0; kept.set('install', JSON.stringify({ key: 'pk_test', installId: 'x', embedUrl: null, claimed: true })); await ensureSignedIn(none); await new Promise(r => setTimeout(r, 20)); return sent.map(e => [e.event, e.os, e.install_id]) }
  const on = await countsUse().catch((e: Error) => e.message)
  check(`${name}: the switch in the settings`, on, true)
  const first = await start(), id = kept.get('counter')
  check(`${name}: the first start counts`, first, [['app_opened', os, id]])
  check(`${name}: the counter has an id`, typeof id, 'string')
  check(`${name}: the next start has the same id`, await start(), [['app_opened', os, id]])
  await setCountsUse(false)
  check(`${name}: the person switched it off`, [await countsUse(), await start()], [false, []])
  await setCountsUse(true)
  check(`${name}: and on again`, [await countsUse().catch((e: Error) => e.message), (await start()).length], [true, 1])
  await signOut()
  kept.clear()
}
check('no error', errors, [])
if (faults.length) { console.error(faults.join('\n')); process.exit(1) }
console.log('count of the use ok')
process.exit()
