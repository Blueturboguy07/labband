// Never merged: a person makes a preset from three screenshots with the real photo picker. person.mjs app-debug.apk OUT picture.png...
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
const [apk, out, ...pictures] = process.argv.slice(2), APP = 'com.publikhq.soundtest', PORT = 9336
mkdirSync(out, { recursive: true })
const say = [], write = l => { console.log(l); say.push(l); writeFileSync(join(out, 'person.txt'), say.join('\n')) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (what, f, seconds = 40) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(300)) { const r = await f(); if (r) return r } throw new Error(`not in ${seconds} s: ${what}`) }
const adb = args => execFileSync('adb', args, { maxBuffer: 1e8, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] }), sh = t => adb(['shell', t]).toString()
const pid = () => sh(`pidof ${APP} || true`).trim(), shot = name => writeFileSync(join(out, `${name}.png`), adb(['exec-out', 'screencap', '-p']))
const put = (name, data) => execFileSync('adb', ['shell', '-T', `run-as ${APP} sh -c 'mkdir -p "$(dirname ${name})" && cat > ${name}'`], { input: data, timeout: 60_000 })
const nodes = () => { try { sh('uiautomator dump /sdcard/w.xml'); return sh('cat /sdcard/w.xml').match(/<node [^>]*>/g) ?? [] } catch { return [] } }
const tap = node => { const at = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); sh(`input tap ${(+at[1] + +at[3]) >> 1} ${(+at[2] + +at[4]) >> 1}`) }
let ws, n = 0; const waiting = new Map()
const js = async expression => { const m = await new Promise((ok, no) => { const id = ++n, late = setTimeout(() => no(new Error('no answer')), 30_000); waiting.set(id, m => { clearTimeout(late); ok(m) }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })) }); if (m.error || m.result.exceptionDetails) throw new Error(`page: ${JSON.stringify(m.error ?? m.result.exceptionDetails).slice(0, 400)}`); return m.result.result.value }
async function open() {
  sh(`am start -W -n ${APP}/.MainActivity`)
  const url = await until('the page', async () => { try { adb(['forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid()}`]); return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && /localhost/.test(p.url))?.webSocketDebuggerUrl } catch { return null } }, 90)
  ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no socket')) }); ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  await until('the bridge', () => js(`!!window.__lb && typeof window.Capacitor?.nativePromise === 'function' && !!document.querySelector('.app')`), 60)
  await sleep(4000)
  await js(`(__lb.project.set({tracks:[{id:'v1',name:'Voice',kind:'voice',color:1,muted:false,solo:false,vol:.7,pan:.5,collapsed:false,frozen:false,regions:[]}],selectedTrack:'v1'}),__lb.ui.set({screen:'studio',slot:'fx'}),1)`); await sleep(1500)
  await js(`(__lb.vx.set({page:'browser',presetTab:'My Presets'}),1)`); await sleep(1500)
}
async function run() {
  adb(['install', '-r', '-t', apk])
  sh('content delete --uri content://media/external/images/media; mkdir -p /sdcard/Pictures/Screenshots')
  for (const p of pictures) { adb(['push', p, `/sdcard/Pictures/Screenshots/${basename(p)}`]); sh(`content call --uri content://media --method scan_file --arg /sdcard/Pictures/Screenshots/${basename(p)}`); await sleep(1500) }
  sh(`pm clear ${APP}; pm grant ${APP} android.permission.RECORD_AUDIO; svc wifi disable; svc data disable; cmd connectivity airplane-mode enable; input keyevent 82`)
  put('no_backup/publik/install', JSON.stringify({ key: 'pk_offline_test', installId: 'test', embedUrl: null, claimed: true }))
  put('files/project/files/shelf.json', JSON.stringify({ favs: [], presets: [], recentFx: [], favFx: [], extra: { warned: 1, moved: 1, feedback: 1 }, verbs: 4 }))
  await open()
  shot('1-my-presets')
  write('plugin ' + await js(`Capacitor.isPluginAvailable('Shots')`))
  const own = () => sh(`run-as ${APP} find . -type f -size +0`).split('\n').filter(f => f && !/app_webview|code_cache/.test(f)).sort().join(' ')
  const front = () => (sh('dumpsys activity activities').match(/topResumedActivity=.*? ([\w.]+\/[\w.$]+)/) ?? sh('dumpsys activity activities').match(/ResumedActivity:.*? ([\w.]+\/[\w.$]+)/))?.[1]
  const place = node => { const at = node.match(/bounds="\[(-?\d+),(-?\d+)\]\[(\d+),(\d+)\]"/); return [(+at[1] + +at[3]) >> 1, (+at[2] + +at[4]) >> 1] }
  const word = (text, seconds) => until(text, () => nodes().find(n => (n.includes(`text="${text}"`) || n.includes(`content-desc="${text}"`)) && !n.includes('bounds="[0,0][0,0]"')), seconds)
  const keep = name => writeFileSync(join(out, `${name}.xml`), nodes().join('\n'))
  /** The tiles of the picker, the newest picture first. */
  const tiles = () => until('the pictures', () => { const l = nodes().filter(n => !n.includes(APP) && /content-desc="[^"]*(Photo|Media|taken|created|Image|Screenshot)[^"]*\d[^"]*"/.test(n)); return l.length >= pictures.length && l }).catch(e => { keep('picker'); throw e })
  const chooseAll = async count => {
    const list = await tiles()
    write(`picker: ${front()}, ${list.length} pictures, ${list.slice(0, 2).map(n => n.match(/content-desc="([^"]*)"/)?.[1])}`)
    // The person takes them in the order of the effects.
    for (const node of list.slice(0, pictures.length).reverse().slice(0, count)) { tap(node); await sleep(1200) }
  }
  const add = async () => tap(await until('Add', () => nodes().find(n => /text="(Add|Done|Select)[^"]*"/.test(n) && !n.includes(APP))).catch(e => { keep('picker'); throw e }))
  const first = async () => { await js(`(__lb.vx.set({page:'browser',presetTab:'My Presets'}),1)`); await sleep(1200); tap(await word('From Screenshots')); await sleep(1500) }
  const says = () => js(`JSON.stringify({toast: __lb.ui.get().toast ?? null, effects: [...document.querySelectorAll('.sh-fx')].map(f => f.querySelector('b').textContent), first: !!document.querySelector('.sh-first')})`)
  write(`app: ${sh(`getconf PAGE_SIZE`).trim()} byte pages, ${sh('getprop ro.build.version.release').trim()}, ${sh(`dumpsys package ${APP}`).match(/primaryCpuAbi=\S+/)[0]}`)
  const before = own()

  write('--- 1. one tap on "Choose Screenshots", three pictures')
  tap(await word('From Screenshots')); await sleep(1500); shot('2-from-screenshots')
  tap(await word('Choose Screenshots')); await sleep(3000); shot('3-picker')
  await chooseAll(9); shot('4-chosen'); await add()
  await until('the effects', () => js(`document.querySelectorAll('.sh-fx').length`), 120); await sleep(1000); shot('5-read')
  write(await js(`JSON.stringify([...document.querySelectorAll('.sh-fx')].map(f => [f.querySelector('b').textContent, f.querySelector('[role=switch],input')?.getAttribute('aria-checked') ?? '', [...f.querySelectorAll('.sh-row')].map(r => r.textContent), [...f.querySelectorAll('p,.sh-more')].map(r => r.textContent)]))`))
  await js(`document.querySelector('.vx-scroll-y.sh').scrollTop = 700`); await sleep(800); shot('6-more')
  write('the pictures again: ' + await js(`Promise.all([0,1,2].map(index => Capacitor.nativePromise('Shots','read',{index}).then(() => 'STILL THERE', e => e.code))).then(String)`))
  const after = own(); write(`new files: ${after.split(' ').filter(f => !before.split(' ').includes(f)).join(' ') || 'none'}`)
  tap(await word('Save')); await sleep(1500); shot('7-save')
  await js(`([...document.querySelectorAll('button')].filter(b => b.textContent === 'Save').pop()?.click(), 1)`); await sleep(1500); shot('8-saved')
  write('presets: ' + await js(`JSON.stringify(__lb.shelf.get().presets.map(p => [p.name, p.chain.map(c => c[0])]))`))

  write('--- 2. the person closes the picker')
  await first(); tap(await word('Choose Screenshots')); await tiles(); sh('input keyevent 4'); await sleep(2500)
  write(`${front()} ${await says()}`)

  for (const old of [1, 0]) {
    write(`--- 3. two quick taps, ${old ? 'before' : 'after'} the repair`)
    await js(`(window.__old = ${old}, __lb.ui.set({toast: null}), 1)`)
    await first(); const [x, y] = place(await word('Choose Screenshots')); sh(`input tap ${x} ${y}; input tap ${x} ${y}`)
    await sleep(700); write(`at once: ${await says()}`)
    await chooseAll(1); await add(); await sleep(8000)
    write(`${front()} ${await says()}`); shot(`9-two-taps-${old ? 'before' : 'after'}`)
  }
}
/** The release has no reader for x86_64: the same app without that file. */
async function without() {
  adb(['root']); await sleep(3000); adb(['wait-for-device'])
  sh(`am force-stop ${APP}; rm $(dirname $(pm path ${APP} | cut -d: -f2))/lib/x86_64/libmlkit_google_ocr_pipeline.so`)
  await open(); write(`without the reader: plugin ${await js(`Capacitor.isPluginAvailable('Shots')`)}, tile ${await js(`document.body.textContent.includes('From Screenshots')`)}`); shot('10-without')
}
await run().then(without).catch(e => { write('STOPPED ' + e.stack); try { shot('9-stopped'); writeFileSync(join(out, 'w.xml'), nodes().join('\n')) } catch {} })
process.exit(0)
