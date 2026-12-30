// The photo picker of an Android emulator: closed, a film, and a film while the system closes the app behind the picker.
//
//   node scripts/pick-film-check.mjs app-debug.apk film.mp4 OUT      OUT gets pick.txt and pictures. Ends with 1 when a check failed
//
// The phone goes offline, and a file says that it is signed in: the test talks to nobody.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [apk, film, out = 'video-mix'] = process.argv.slice(2), APP = 'com.publikhq.soundtest', PORT = 9335, PHONE = '/sdcard/Movies/pick-me.mp4'
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'pick.txt'), '')
let bad = 0
const write = line => { console.log(line); appendFileSync(join(out, 'pick.txt'), line + '\n') }
const check = (what, ok, text = '') => { if (!ok) bad++; write(`${ok ? 'PASS' : 'FAIL'} ${what}${text && ': ' + text}`) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (what, f, seconds = 40) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(300)) { const r = await f(); if (r) return r } throw new Error(`not in ${seconds} s: ${what}`) }
const adb = args => execFileSync('adb', args, { maxBuffer: 1e8, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] })
const sh = text => adb(['shell', text]).toString()
const pid = () => sh(`pidof ${APP} || true`).trim()
const shot = name => writeFileSync(join(out, `${name}.png`), adb(['exec-out', 'screencap', '-p']))
const put = (name, data) => execFileSync('adb', ['shell', '-T', `run-as ${APP} sh -c 'mkdir -p "$(dirname ${name})" && cat > ${name}'`], { input: data, timeout: 60_000 })
const top = () => sh('dumpsys activity activities').match(/topResumedActivity=.*/)?.[0] ?? ''
const open = () => /photopicker|PhotoPicker|documentsui/i.test(top())
let xml = ''
const press = test => {
  try { sh('uiautomator dump /sdcard/w.xml'); xml = sh('cat /sdcard/w.xml') } catch { return false }
  const at = xml.match(/<node [^>]*>/g)?.find(test)?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!at) return false
  sh(`input tap ${(+at[1] + +at[3]) >> 1} ${(+at[2] + +at[4]) >> 1}`)
  return true
}
/** Taps the first film in the picker. Some pickers also want "Add" or "Done". */
const choose = async () => {
  await until('a film in the picker', () => press(n => /text="0?0:03"/.test(n)) || press(n => /content-desc="[^"]*(Video|Media|taken)[^"]*"/.test(n) || n.includes('icon_thumbnail')))
  await sleep(2000)
  if (open()) press(n => /text="(Add|Done|Select)[^"]*"/.test(n))
}

let ws, n = 0
const waiting = new Map()
const js = async expression => {
  const m = await new Promise((ok, no) => { const id = ++n, late = setTimeout(() => no(new Error('the page gives no answer')), 30_000); waiting.set(id, m => { clearTimeout(late); ok(m) }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })) })
  if (m.error || m.result.exceptionDetails) throw new Error(`page: ${m.error?.message ?? m.result.exceptionDetails.text}`)
  return m.result.result.value
}
async function connect() {
  const url = await until('the page of the app', async () => {
    try {
      adb(['forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid()}`])
      return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && /localhost/.test(p.url))?.webSocketDebuggerUrl
    } catch { return null }
  }, 90)
  ws?.close()
  ws = new WebSocket(url)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no socket to the page')) })
  ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  await until('the bridge', () => js(`typeof window.Capacitor?.nativePromise === 'function' && !!document.querySelector('.app')`), 60)
}
const ask = () => js(`window.answer = null; Capacitor.nativePromise('Camera', 'pickFilm', { maxSeconds: 180 }).then(r => window.answer = r, e => window.answer = { error: e.code + ' ' + e.message }); 1`)
const answer = () => until('the answer of pickFilm', () => js('window.answer'))
const files = () => sh(`run-as ${APP} ls files/project/video 2>/dev/null || true`).trim().split(/\s+/).filter(Boolean)
const good = r => r?.film?.width === 640 && r.film.height === 360 && r.film.firstMs === null && Math.abs(r.film.seconds - 3) < .05 && r.sound?.rate === 48000 && r.cut === false && files().length === 2

async function run() {
  adb(['install', '-r', '-t', apk])
  // CameraTest leaves a video on the phone, and the picker shows the newest film first: only the film of this test may be there.
  sh('content delete --uri content://media/external/video/media; rm -rf /sdcard/Movies/LabBand')
  adb(['push', film, PHONE])
  sh(`content call --uri content://media --method scan_file --arg ${PHONE} || am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${PHONE}`)
  sh(`pm clear ${APP}; svc wifi disable; svc data disable; cmd connectivity airplane-mode enable; input keyevent 82`)
  put('no_backup/publik/install', JSON.stringify({ key: 'pk_offline_test', installId: 'test', embedUrl: null, claimed: true }))
  put('files/project/files/shelf.json', JSON.stringify({ favs: [], presets: [], recentFx: [], favFx: [], extra: { warned: 1, moved: 1, feedback: 1 }, verbs: 4 }))
  sh(`am start -W -n ${APP}/.MainActivity`)
  await connect()
  // 8 s after its start the page deletes the films that belong to nobody. An open Video Mix stops that, but here the test asks the phone without it.
  await sleep(12_000)

  await ask()
  await until('the picker', open)
  await sleep(2000)
  shot('20-picker')
  sh('input keyevent 4')
  const closed = await answer()
  check('the picker closes without a film', closed.cancelled === true, JSON.stringify(closed))

  await ask()
  await sleep(2000)
  await choose()
  const one = await answer()
  check('a film of the picker', good(one), `${JSON.stringify(one)} ${files()}`)
  await js(`Capacitor.nativePromise('Camera', 'drop', {}).then(() => 1)`)

  await ask()
  await sleep(2500)
  const old = pid()
  // The picker lets the app shine through. Android keeps the state of a page only when another app covers it, and it closes only such an app.
  sh('am start -W -a android.settings.SETTINGS')
  await sleep(4000)
  sh(`am kill ${APP}`)
  await sleep(1000)
  if (pid() === old) sh(`run-as ${APP} kill -9 ${old}`)
  await sleep(1000)
  const gone = pid()
  sh('input keyevent 4')
  await sleep(3000)
  shot('21-picker-again')
  check('the app is closed and the picker is open', gone !== old && open(), `${old} -> "${gone}", ${top().trim()}`)
  await choose()
  await connect()
  // Nobody asked for the film on this page: it opens Video Mix by itself, and the raw sound of the film goes away.
  const edit = () => js(`(() => { const v = document.querySelector('.vm video.vm-film'); return v && v.readyState > 1 && document.querySelector('.vm [aria-label="Share"]') ? { width: v.videoWidth, height: v.videoHeight, seconds: v.duration, at: v.currentTime } : null })()`)
  const late = await until('the edit page with the film', edit, 60)
  check('the film opens on the edit page when the system closes the app', late.width === 640 && late.height === 360 && Math.abs(late.seconds - 3) < .1, `${JSON.stringify(late)} ${files()}`)
  await sleep(12_000) // the page deletes old films 8 s after its start
  const places = []
  // The film has no picture for a moment when it starts from new, so only its clock counts here.
  for (let i = 0; i < 8; i++) { places.push(await js(`document.querySelector('.vm video.vm-film')?.currentTime`)); await sleep(400) }
  shot('22-edit')
  check('it stays there and plays', files().length === 1 && new Set(places).size > 4 && !places.includes(undefined), `${places.map(p => p?.toFixed(2))} ${files()}`)
  const tap = label => js(`(() => { const b = [...document.querySelectorAll('.app button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === '${label}'); b?.click(); return !!b })()`)
  await tap('Go Back')
  await until('the question', () => tap('Discard'))
  check('Discard deletes it', await until('no file', () => !files().length).catch(() => false), `${files()}`)
  sh(`am force-stop ${APP}`) // the system asks for the camera now
}
await run().catch(e => { check('the test ran to its end', false, e.message); try { shot('29-pick-stopped') } catch { /* no phone */ } writeFileSync(join(out, 'pick.xml'), xml); writeFileSync(join(out, 'pick-logcat.txt'), adb(['logcat', '-d'])) })
sh(`rm -f ${PHONE}; content call --uri content://media --method scan_file --arg ${PHONE} || true`)
write(`END ${bad} failed`)
process.exit(bad ? 1 : 0)
