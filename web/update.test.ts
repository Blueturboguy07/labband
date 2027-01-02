// Updates on Android: when the card shows, and that the phone never hears "free" while something runs or a change is not on the disk.
// The page is the real one. The phone answers like UpdatePlugin. The iPhone runs in a second process: it shows nothing new and asks nothing new.
import { strict as is } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { look, tableOf } from './lang/index.ts'

const name = process.argv[2] ?? 'android'
const none = () => {}, events = { addEventListener: none, removeEventListener: none }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }
/** What the phone heard, in this order. */
const heard: string[] = [], files = new Map<string, string>(), hears: Record<string, (s: unknown) => void> = {}
let slow = 0, full = false, free = false, hold: Promise<void> | null = null
let now = { offered: true, card: false, settings: false, step: 'none', version: null as string | null, detail: '', why: false, progress: 0, moving: false, line: 'You have version 0.1.18.', automatic: true, automaticDetail: '' }
const update = (what: string) => async () => { heard.push(what); return now }
const calls: Record<string, Record<string, (o: any) => Promise<unknown>>> = {
  Studio: {
    command: async ({ json }) => {
      const v = JSON.parse(json)
      if (v.cmd === 'file.write') { if (slow) await wait(slow); if (full) return { reply: '{"ok":false,"error":"full"}' }; files.set(v.name, v.text); heard.push(`disk ${v.name}`) }
      return { reply: JSON.stringify({ ok: true, result: v.cmd === 'file.read' ? { text: files.get(v.name) ?? null } : v.cmd === 'export.render' ? { path: 'a.wav' } : v.cmd === 'bring.list' ? { zip: false, files: [] } : null, state }) }
    },
    share: async () => { await hold },
  },
  Update: {
    ...Object.fromEntries(['state', 'update', 'later', 'ok', 'check', 'automatic'].map(k => [k, update(k)])),
    free: async o => { free = o.free; heard.push(o.free ? 'free' : 'busy'); return now },
  },
  Camera: { drop: async () => {} },
}
const local = new Map<string, string>(), seen: (() => void)[] = []
Object.assign(globalThis, events, { window: globalThis, innerWidth: 402, innerHeight: 874, location: { hash: '' }, localStorage: { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => local.set(k, v) }, CapacitorCustomPlatform: { name, plugins: {} }, Capacitor: {
  PluginHeaders: Object.entries(calls).map(([name, all]) => ({ name, methods: [...Object.keys(all).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] })),
  nativePromise: (plugin: string, name: string, o: unknown) => calls[plugin][name](o), nativeCallback: (plugin: string, _: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[`${plugin} ${o.eventName}`] = cb; return '1' } },
  document: { addEventListener: (what: string, f: () => void) => { if (what === 'visibilitychange') seen.push(f) }, removeEventListener: none, hidden: false, documentElement: {}, querySelector: () => null } })
console.warn = none
// The pages are drawn as text here. React then wants a second way to read a store: the same one does.
createRequire(import.meta.url)('react').useSyncExternalStore = (_: unknown, get: () => unknown) => get()
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [page, { ui, project, addTrack, shelf }, keep, { job }, { report }, { tx }, { phone }, { Create }, { Library }, { UpdateRows }, { Account }, { APP_VERSION }] = await Promise.all(
  ['/update.ts', '/store.ts', '/keep.ts', '/packs/voice/job.tsx', '/report.ts', '/packs/tools/parts.tsx', '/native.ts', '/screens/Create.tsx', '/packs/tools/library.tsx', '/screens/Update.tsx', '/screens/Account.tsx', '/publik.ts'].map(f => vite.ssrLoadModule(f)))
const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
const draw = (f: unknown) => renderToStaticMarkup(createElement(f as () => null))

if (name === 'ios') {
  now = { ...now, card: true, step: 'ready', version: '9.0.0' }
  await keep.start(); ui.set({ screen: 'create' }); await page.watch(); await wait(400)
  is.deepEqual(heard.filter(h => !h.startsWith('disk')), [], 'the iPhone does not know the new plugin')
  is.doesNotMatch(draw(Create) + draw(Library) + draw(Account), /upd|Check for updates|Update automatically/)
  shelf.set({ extra: { version: { asked: Date.now(), version: '9.0.0', later: '' } } })
  is.match(draw(Create), /<div class="toast dark update" role="status"><span class="t">LabBand 9.0.0 is here. Iris installs the update.<\/span><button>Later<\/button><\/div>/)
  shelf.set({ extra: { version: { asked: Date.now(), version: '9.0.0', later: '9.0.0' } } })
  is.doesNotMatch(draw(Create), /is here/)
  process.exit()
}
execFileSync(process.execPath, [import.meta.filename, 'ios'], { stdio: 'inherit' })

// ---- "free" ----
await keep.start()
ui.set({ screen: 'create' })
await page.watch()
is.equal(free, false, 'nobody said free yet')
await wait(1100)
is.equal(free, true)
is.ok(heard.indexOf('disk session.json') < heard.indexOf('free'), 'first the disk, then free')
/** `begin` makes the page busy in the same moment. `end` makes it free again. */
const stops = async (what: string, begin: () => unknown, end: () => unknown) => {
  begin(); await Promise.resolve()
  is.equal(free, false, what); is.equal(page.runs(), true, what)
  await wait(400); is.equal(free, false, `${what}, later`)
  end(); await wait(1100); is.equal(free, true, `after: ${what}`)
}
for (const screen of ['studio', 'lyrics', 'settings']) await stops(screen, () => ui.set({ screen }), () => ui.set({ screen: 'create' }))
for (const slot of ['import', 'exportAudio', 'move', 'videoMix', 'tuner', 'hello']) await stops(slot, () => ui.set({ slot }), () => ui.set({ slot: null }))
for (const transport of ['countin', 'recording', 'playing']) await stops(transport, () => project.set({ transport }), () => project.set({ transport: 'stopped' }))
await stops('a job', () => job.set({ text: 'Retune is in action...' }), () => job.set({ text: null }))
await stops('the report page', () => report.set({ open: true }), () => report.set({ open: false }))
await stops('a report that is not sent', () => report.set({ text: 'The mixer' }), () => report.set({ text: '' }))
ui.set({ slot: 'library' }); await wait(1100)
is.equal(free, true, 'the list of songs is free')
await stops('the name of a song', () => tx.set({ page: 'settings' }), () => tx.set({ page: '' }))
await stops('the name of a folder', () => tx.set({ ask: { kind: 'name' } }), () => tx.set({ ask: null })); await stops('songs for a folder', () => tx.set({ page: 'add' }), () => tx.set({ page: '' }))
// Sign out starts the page again. The phone must hear "not free" before that, or Android closes LabBand during the next sign-in.
await stops('My Profile', () => tx.set({ page: 'me' }), () => tx.set({ page: '' }))
ui.set({ slot: null }); await wait(1100)
// An export goes on after the person left the Studio. Another app reads the file from LabBand, so an update also waits until the person is back from the share sheet.
let sent = none
hold = new Promise(r => { sent = r })
const file = phone.share('Song', 'wav')
await wait(700)
is.equal(free, false, 'an export')
sent(); await file; await wait(700)
is.equal(free, false, 'the share sheet is open')
const { back } = await vite.ssrLoadModule('/studio.ts')
is.equal(back(), 'File saved to Downloads'); ui.set({ toast: null }); await wait(700)
is.equal(free, true, 'after an export')
calls.Studio.share = async () => { throw new Error('no sheet') }
await phone.share('Song', 'wav').catch(none); await wait(700)
is.equal(free, true, 'after an export without a sheet')

// ---- Android closed LabBand behind the photo picker: its film comes to the new page ----
const { late, waitForFilm } = await vite.ssrLoadModule('/late.ts')
waitForFilm(); await wait(20)
const film = { film: { path: 'late.mp4', seconds: 5, firstMs: null, width: 640, height: 360 }, sound: null, name: 'beach', cut: false }, slot = () => ui.get().slot
/** The film comes while something stands open. It waits there, and Video Mix opens after it. */
const waits = async (what: string, begin: () => unknown, end: () => unknown, then: string | null = 'videoMix') => {
  begin(); const was = slot()
  hears['Camera brought'](film); await wait(400)
  is.equal(slot(), was, `${what}: the film does not open over it`); is.equal(late.get().film, film, `${what}: the film waits`); is.equal(free, false, `${what}: a film waits, so no update`)
  end(); await wait(20); is.equal(slot(), then, what)
}
/** What the page of Video Mix does with it. */
const done = async () => { is.equal(late.get().film, film); late.set({ film: null }); ui.set({ slot: null, screen: 'create' }); await wait(1100); is.equal(free, true) }
// The first pages: "Skip".
await waits('the first page', () => ui.set({ slot: 'move', panel: 'first' }), () => ui.set({ slot: 'move', panel: 'first' }), 'move')
ui.set({ slot: null, panel: null }); is.equal(slot(), 'videoMix'); is.equal(ui.get().panel, null); await done()
await waits('a recording in the Studio', () => { ui.set({ screen: 'studio' }); project.set({ transport: 'recording' }) }, () => project.set({ transport: 'stopped' })); await done()
await waits('the report page', () => report.set({ open: true }), () => report.set({ open: false })); await done()
await waits('another app', () => { (document as any).hidden = true }, () => { (document as any).hidden = false; seen.forEach(f => f()) }); await done()
await waits('an open Video Mix takes it itself', () => ui.set({ slot: 'videoMix' }), none); await done()
// Nothing is in the way: at once. The phone still makes the film ready: no update either.
hears['Camera progress']({ part: .1 }); await wait(400); is.equal(free, false, 'the phone imports a film'); is.equal(slot(), null)
hears['Camera brought'](film); is.equal(slot(), 'videoMix'); await done()

// ---- another app sends songs while a video that nobody saved stands in Video Mix: its page deletes film and sound when it closes, so nothing closes it ----
const [{ arrive }, { move, cancel }] = await Promise.all(['/packs/move/index.tsx', '/packs/move/bring.ts'].map(f => vite.ssrLoadModule(f)))
ui.set({ slot: 'videoMix', toast: null })
arrive([{ file: 'in/1.wav', name: 'drums.wav', size: 1 }]); arrive([{ file: 'in/2.wav', name: 'bass.wav', size: 1 }]); await wait(50)
is.equal(slot(), 'videoMix', 'the video stays'); is.deepEqual([ui.get().toast, move.get().songs, move.get().busy], ['Close Video Mix to import your files', [], false], 'no work for the core beside the video')
ui.set({ slot: null }); await wait(50)
is.equal(slot(), 'move'); is.deepEqual(move.get().songs.flatMap((s: any) => s.rows.map((r: any) => r.name)), ['drums.wav', 'bass.wav'], 'both files come after the video')
ui.set({ slot: null, toast: null }); cancel(); await wait(1100); is.equal(slot(), null, 'only once')
// No Video Mix: at once.
arrive([{ file: 'in/3.wav', name: 'keys.wav', size: 1 }]); is.deepEqual([slot(), ui.get().toast], ['move', null]); ui.set({ slot: null }); cancel(); await wait(1100); is.equal(free, true)

// ---- the song is on the disk before the update starts ----
slow = 250
addTrack('Voice', 'voice')
project.set({ tracks: project.get().tracks.map((t: object) => ({ ...t, name: 'Last change' })) })
await Promise.resolve()
is.equal(free, false, 'a change that is not on the disk')
heard.length = 0
await page.update()
is.match(files.get('session.json')!, /Last change/)
is.deepEqual(heard.filter(h => !h.startsWith('disk')), ['free', 'update'])
is.ok(heard.indexOf('disk session.json') >= 0 && heard.indexOf('disk session.json') < heard.indexOf('free'), 'disk, free, update')
// A disk that takes nothing: the phone hears the press, but never "free". It says why the update waits.
full = true; slow = 0
project.set({ tempo: 90 })
heard.length = 0
await page.update(); await wait(900)
is.deepEqual([heard, free], [['busy', 'update'], false])
full = false
await page.update()
is.equal(free, true)
await wait(700)

// ---- the card ----
const say = (s: Partial<typeof now>) => { now = { ...now, ...s }; hears['Update change'](now) }, both = () => [draw(Create), draw(() => createElement(Library, { close: none }))]
const shown = (text: RegExp) => both().forEach(p => is.match(p, text)), silent = (why: string) => both().forEach(p => is.doesNotMatch(p, /upd/, why))
silent('no version')
say({ card: true, settings: true, step: 'ready', version: '0.1.99', detail: 'A better mixer.\nThe download uses 45 MB of mobile data.' })
shown(/<div class="upd" role="status"><b>Version 0.1.99 is ready<\/b><p class="note">A better mixer.<\/p><p class="note">The download uses 45 MB of mobile data.<\/p><div><button>Later<\/button><button class="yes">Update<\/button>/)
// Of long notes, the first line and the line about mobile data stay. Each one has two lines on the screen at most (screens.css).
say({ detail: 'A better mixer.\nThree more effects are as loud as before.\nThe download uses 45 MB of mobile data.' })
shown(/is ready<\/b><p class="note">A better mixer.<\/p><p class="note">The download uses 45 MB of mobile data.<\/p><div>/)
// The old notice does not show beside it.
shelf.set({ extra: { ...shelf.get().extra, version: { asked: 0, version: '9.0.0', later: '' } } })
both().forEach(p => is.doesNotMatch(p, /is here/))
// Why an update waits is never cut.
say({ why: true, detail: 'Something in LabBand is not finished, for example a recording, a call or a report. Finish it first. Then press Update.' })
shown(/is ready<\/b><p>Something in LabBand is not finished, for example a recording, a call or a report. Finish it first. Then press Update.<\/p><div>/)
say({ step: 'allow', why: false }); shown(/To update, Android must allow LabBand to install apps.*Later.*Open settings/)
say({ step: 'loading', detail: '40% (38.51 MB of 96 MB)', progress: 40 }); shown(/Downloading version 0.1.99<\/b><p>40% \(38.51 MB of 96 MB\)<\/p><i class="upd-bar"><i style="width:40%"><\/i><\/i><\/div>/)
// A part with an unknown length has a bar that moves, so the card never looks dead.
const moves = '.*<i class="upd-bar moving"><i></i></i></div>'
say({ detail: 'Waiting for the connection…', moving: true }); shown(new RegExp(`Downloading version 0.1.99</b><p>Waiting for the connection…</p>${moves}`))
say({ step: 'checking', detail: 'Then Android asks you. Tap Install.' }); shown(new RegExp(`Checking the file</b><p>Then Android asks you. Tap Install.</p>${moves}`))
say({ step: 'asking', detail: 'Tap Install.' }); shown(new RegExp(`Android asks you now</b><p>Tap Install.</p>${moves}`))
say({ step: 'installing', detail: 'LabBand closes for the update. Open it again after a few seconds.' }); shown(new RegExp(`Installing version 0.1.99</b><p>LabBand closes for the update. Open it again after a few seconds.</p>${moves}`))
// The card answers to the press at once, also when the disk is slow. A second press does nothing.
say({ step: 'ready', detail: '', moving: false }); slow = 400
project.set({ tempo: 91 })
const press = page.update(); await Promise.resolve()
shown(/is ready<\/b><i class="upd-bar moving"><i><\/i><\/i><div><button disabled="">Later<\/button><button class="yes" disabled="">Update<\/button>/)
await press; slow = 0; shown(/is ready<\/b><div><button>Later<\/button><button class="yes">Update<\/button>/)
say({ step: 'failed' }); shown(/The update did not work. Nothing changed.<\/b><div><button>OK<\/button>/)
say({ step: 'updated', version: null, detail: 'New pads.' }); shown(new RegExp(`Updated to ${APP_VERSION}</b><p class="note">New pads.</p><div><button>OK</button>`))
// It stays on the screen until OK, although the phone forgot it.
now = { ...now, card: false, settings: false, step: 'none', detail: '' }
heard.length = 0
await page.seen()
is.ok(heard.includes('ok')); shown(/New pads/)
// A slow phone draws the page two times, and the phone forgot the notes in between.
await page.seen(); shown(/New pads/)
page.ok(); silent('after OK')
// A version that installs without a question has no card. The settings tell of it, and then the Create page has it.
say({ settings: true, step: 'ready', version: '0.1.99' }); silent('it installs without a question')
is.match(draw(UpdateRows), /Version 0.1.99 is ready. Update is on the Create page./)
news(true); shown(/Version 0.1.99 is ready/)
function news(told: boolean) { page.news.set({ told }) }
now = { ...now, settings: false }
await page.later(); silent('Later')
is.match(draw(UpdateRows), /You have version 0.1.18.*role="switch" aria-label="Update automatically" aria-checked="true"/)
say({ offered: false, card: true, settings: true }); silent('an app from a store'); is.equal(draw(UpdateRows), '')

// Every sentence of Android that the page shows has a line in each language.
const words = [...readFileSync(`${import.meta.dirname}/../android/app/src/main/res/values/publik_update.xml`, 'utf8').matchAll(/<string name="(\w+)">(.*)<\/string>/g)].map(m => m[2].replace('%1$d%% (%2$s of %3$s)', '40% (38.51 MB of 96 MB)').replaceAll('%1$s', '7')).map(s => s.replace(/7(?= (closes|to install|downloads|is not finished))/, 'LabBand'))
is.ok(words.length > 20)
for (const l of ['es', 'pt'] as const) is.deepEqual(words.filter(w => !['Updates', 'OK'].includes(w) && look(w.replace('in 7 is', 'in LabBand is'), tableOf(l)) === undefined), [], l)
console.log('updates ok')
process.exit()
