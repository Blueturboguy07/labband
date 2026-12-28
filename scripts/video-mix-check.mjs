// Video Mix on an Android emulator, like a person: touches on the real page, the questions of the phone, and the saved file read back with ffmpeg.
//
//   node scripts/video-mix-check.mjs app-debug.apk OUT       OUT gets results.txt, a picture of each page and the saved videos. Ends with 1 when a check failed
//   LOCAL=PORT node scripts/video-mix-check.mjs - OUT        only the pages, in a browser with this DevTools port: a try of the steps
//
// The phone goes offline, and a file says that it is signed in: the test talks to nobody.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [apk, out = 'video-mix'] = process.argv.slice(2), LOCAL = process.env.LOCAL, APP = 'com.publikhq.soundtest', PORT = LOCAL ?? 9334
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'results.txt'), '')
let bad = 0
const write = line => { console.log(line); appendFileSync(join(out, 'results.txt'), line + '\n') }
const check = (what, ok, text = '') => { if (!ok) bad++; write(`${ok ? 'PASS' : 'FAIL'} ${what}${text && ': ' + text}`) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (what, f, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) { const r = await f(); if (r) return r } throw new Error(`not in ${seconds} s: ${what}`) }

// ---- the phone ----
const adb = (args, o = {}) => execFileSync('adb', args, { maxBuffer: 3e8, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], ...o })
const sh = text => LOCAL ? '' : adb(['shell', text]).toString()
const put = (name, data) => { adb(['shell', '-T', `run-as ${APP} sh -c 'mkdir -p "$(dirname ${name})" && cat > ${name}'`], { input: data, stdio: ['pipe', 'pipe', 'pipe'] }) }
const files = folder => sh(`run-as ${APP} ls files/project/${folder} 2>/dev/null || true`).trim().split(/\s+/).filter(Boolean)
const shot = async name => writeFileSync(join(out, `${name}.png`), LOCAL ? Buffer.from((await send('Page.captureScreenshot')).data, 'base64') : adb(['exec-out', 'screencap', '-p']))
/** A button of the phone: the text or the id of it. */
const press = (what, seconds = 40) => until(`"${what}" of the phone`, () => {
  let xml = ''
  try { sh('uiautomator dump /sdcard/w.xml'); xml = sh('cat /sdcard/w.xml') } catch { return false }
  const at = xml.match(/<node [^>]*>/g)?.find(n => n.includes(what))?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!at) return false
  sh(`input tap ${(+at[1] + +at[3]) >> 1} ${(+at[2] + +at[4]) >> 1}`)
  return true
}, seconds)

// ---- the page ----
let ws, n = 0
const waiting = new Map()
const send = (method, params = {}) => new Promise((ok, no) => {
  const id = ++n, late = setTimeout(() => no(new Error(`the page gives no answer (${method})`)), 60_000)
  waiting.set(id, m => { clearTimeout(late); m.error ? no(new Error(m.error.message)) : ok(m.result) })
  ws.send(JSON.stringify({ id, method, params }))
})
const js = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
  return r.result.value
}
async function connect() {
  const url = await until('the page of the app', async () => {
    try {
      if (!LOCAL) adb(['forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${sh(`pidof ${APP}`).trim()}`])
      return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && /localhost|127\.0/.test(p.url))?.webSocketDebuggerUrl
    } catch { return null }
  }, 90)
  ws?.close()
  ws = new WebSocket(url)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no socket to the page')) })
  ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  await until('the first page', () => js(`!!document.querySelector('.app')`), 60)
}
/** The middle of the control with this name, when it stands still and nothing covers it. */
const spot = async (name, part = .5) => {
  const look = () => js(`(() => { const all = [...document.querySelectorAll('button, [role=slider]')].filter(e => (e.getAttribute('aria-label') || e.textContent).trim().startsWith(${JSON.stringify(name)}))
    for (const e of all) { let q = e.getBoundingClientRect(); if (q.right > innerWidth) { e.scrollIntoView({ inline: 'center', block: 'nearest' }); q = e.getBoundingClientRect() }
      const x = q.x + q.width * ${part}, y = q.y + q.height / 2, t = document.elementFromPoint(x, y); if (q.width && t && (e.contains(t) || t.contains(e))) return [x, y] } return null })()`)
  const at = await look()
  if (!at) return null
  await sleep(120)
  return JSON.stringify(at) === JSON.stringify(await look()) ? at : null
}
const tap = async (name, part, seconds) => {
  const [x, y] = await until(`"${name}" on the page`, () => spot(name, part), seconds)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await sleep(40)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(600)
}
const reads = text => js(`document.body.innerText.includes(${JSON.stringify(text)})`)
const see = (text, seconds) => until(`the text "${text}"`, () => reads(text), seconds)
const back = async () => { if (LOCAL) await js('window.studioBack()'); else sh('input keyevent 4'); await sleep(700) }
const core = async (cmd, more) => {
  const r = JSON.parse(await js(`Capacitor.Plugins.Studio.command({ json: ${JSON.stringify(JSON.stringify({ cmd, ...more }))} }).then(r => r.reply)`))
  if (!r.ok) throw new Error(`core ${cmd}: ${r.error}`)
  return r.result
}

// ---- the saved video ----
const TONE = 440, VOICE = 'Radio Pop'
/** Newest video of the phone: its tracks, and the level of the tone in each half second (dBFS, sine). */
function read(name, old) {
  const dir = '/sdcard/Movies/LabBand', list = sh(`ls -t ${dir}`).trim().split('\n').filter(f => f.endsWith('.mp4') && !old.includes(f)), file = join(out, name)
  if (list.length !== 1) throw new Error(`${list.length} new videos in the phone`)
  adb(['pull', `${dir}/${list[0]}`, file])
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file])).streams
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1e9 })
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3))), tone = []
  for (let at = 0; at + 24000 <= x.length; at += 24000) {
    let a = 0, b = 0
    for (let i = 0; i < 24000; i++) { const w = 2 * Math.PI * TONE * i / 48000; a += x[at + i] * Math.cos(w); b += x[at + i] * Math.sin(w) }
    tone.push(20 * Math.log10(Math.max(1e-6, Math.hypot(a, b) / 12000)))
  }
  const v = info.find(s => s.codec_type === 'video'), s = info.find(s => s.codec_type === 'audio')
  return { file: list[0], v, s, seconds: x.length / 48000, tone, text: `${info.length} tracks, ${v?.codec_name} ${v?.width} x ${v?.height} ${(+v?.duration).toFixed(2)} s, ${s?.codec_name} ${s?.sample_rate} Hz ${s?.channels} ch ${(+s?.duration).toFixed(2)} s, tone ${tone.map(t => t.toFixed(1)).join(' ')} dB` }
}
const middle = v => { const t = v.tone.slice(0, -1).sort((a, b) => a - b); return t[t.length >> 1] }

async function run() {
  if (!LOCAL) {
    adb(['install', '-r', '-t', apk], { timeout: 180_000 })
    sh(`pm clear ${APP}; svc wifi disable; svc data disable; cmd connectivity airplane-mode enable; rm -rf /sdcard/Movies/LabBand; settings put secure immersive_mode_confirmations confirmed; svc power stayon true; cmd media_session volume --stream 3 --set 10 || true`)
    put('no_backup/publik/install', JSON.stringify({ key: 'pk_offline_test', installId: 'test', embedUrl: null, claimed: true }))
    put('files/project/files/shelf.json', JSON.stringify({ favs: [], presets: [], recentFx: [], favFx: [], extra: { warned: 1, moved: 1 }, verbs: 4 }))
    put('files/tone.f32', Buffer.from(Float32Array.from({ length: 48000 * 20 }, (_, i) => .1 * Math.sin(2 * Math.PI * TONE * i / 48000)).buffer))
    sh(`am start -W -n ${APP}/.MainActivity`)
    await connect()
    // A project of the person with a tone of -20 dBFS.
    const { clip, seconds } = await core('clip.import', { path: `/data/data/${APP}/files/tone.f32`, rate: 48000, channels: 1, name: 'Tone' }), date = Date.now()
    const track = { id: 'a', name: 'Beat', kind: 'voice', color: 1, muted: false, solo: false, vol: .7079, pan: .5, fx: null, collapsed: false, frozen: false, regions: [{ id: 'r', start: 0, dur: seconds, len: seconds, offset: 0, wave: 'silent', clip, loop: 0 }] }
    await core('file.write', { name: 'song-r1.json', text: JSON.stringify({ verbs: 4, tracks: [track], tempo: 120, beats: 4, note: 4, key: '-', master: .7079, cycle: false, cycleFrom: 0, cycleTo: 1 }) })
    await core('file.write', { name: 'library.json', text: JSON.stringify([{ id: 'p1', name: 'Night Drive', date, made: date, revs: [{ id: 'r1', date }], tracks: 1, seconds, tempo: 120, key: '-' }]) })
    await sleep(500)
    sh(`am force-stop ${APP}; am start -W -n ${APP}/.MainActivity`)
  }
  await connect()
  await sleep(1500)
  await shot('01-create')
  const before = LOCAL ? '' : sh(`run-as ${APP} cat files/project/files/song-r1.json files/project/files/library.json`), clips = files('clips')
  await tap('Produce')
  await tap('Video Mix')

  // The questions of the phone: first "no" to the camera, then yes in the settings.
  if (!LOCAL) {
    await press('permission_deny_button')
    await see('Video Mix needs access to your camera to record video.')
    await shot('02-denied')
    sh(`pm grant ${APP} android.permission.CAMERA; input keyevent 3`)
    await sleep(1500)
    sh(`am start -W -n ${APP}/.MainActivity`)
    await press('permission_allow_foreground_only_button')
    check('permission', true, 'camera "no", settings, back; microphone "yes"')
  }
  await see('Make your music more discoverable', 40)
  await sleep(1000)
  await shot('03-first')
  await back()
  await until('the button Record', () => spot('Record'))
  await sleep(1000)
  await shot('04-camera')
  await tap('Change Camera')
  await tap('Change Camera')
  await tap('Use Headphones')
  await shot('05-headphones')
  await sleep(4500) // the message goes away
  await tap('Open FX')
  await shot('06-fx')
  await tap('Soul')
  await shot('07-fx-chosen')
  await back()

  // The track of a LabBand project.
  await tap('Add Track')
  await shot('08-pick')
  await tap('Night Drive')
  await until('the part of the track', () => spot('Done'), 60)
  await tap('Done')
  await until('the track on the button', () => spot('Remove Track'), 60)
  await sleep(500)
  await shot('09-track')

  // A tap in the countdown cancels it. Then 5 s.
  await tap('Record')
  await tap('Cancel')
  await until('the camera page after a cancel', () => spot('Record'))
  check('cancel in the countdown', await reads('Night Drive') || !!await spot('Night Drive'))
  await tap('Record')
  await shot('10-count')
  await until('the recording', () => spot('Stop'), 40)
  await until('5 s', () => js(`/0:0[5-9] \\/ 3:00/.test(document.body.innerText)`), 60)
  await shot('11-record')
  await tap('Stop')
  await until('the edit page', () => spot('Download'), 40)
  await sleep(2500)
  await shot('12-edit')
  const places = []
  for (let i = 0; i < 12; i++) { places.push(await js(`(() => { const v = document.querySelector('video.vm-film'); return v ? [v.currentTime, v.videoWidth, v.videoHeight, v.error?.message ?? ''] : null })()`)); await sleep(250) }
  const moves = places.slice(1).filter((p, i) => p?.[0] !== places[i]?.[0]).length
  check('the film plays on the edit page', LOCAL || moves > 6 && places[0]?.[1] === 720 && places[0]?.[2] === 1280 && !places[0]?.[3], `${places.map(p => p?.[0].toFixed(2)).join(' ')} s, ${places[0]?.slice(1)}`)

  const save = async (picture, name, old) => {
    await tap('Download')
    await shot(picture)
    if (!LOCAL) await until('the message about the saved video', () => reads('Video saved to your photos'), 90)
    await shot(`${picture}-ready`)
    await until('the edit page after the save', () => spot('Download'))
    return LOCAL ? null : read(name, old)
  }
  const one = await save('13-making', 'one.mp4', [])
  if (one) {
    check('the saved video', one.v?.codec_name === 'h264' && one.v.width === 720 && one.v.height === 1280 && one.s?.codec_name === 'aac' && one.v && one.s && +one.s.duration > 4.8 && +one.s.duration < 12 && Math.abs(one.v.duration - one.s.duration) < .4, one.text)
    check('the track is in the whole video', one.tone.slice(0, -1).every(t => t > -26 && t < -15), `made at -20 dB, ${middle(one).toFixed(1)} dB in the video`)
  }

  // Another effect and other volumes after the take: the film stays, and the sound is new.
  await tap('Open FX')
  await tap(VOICE)
  await shot('14-edit-fx')
  await back()
  await tap('Change Volume')
  await tap('Video', .01)
  await tap('Track', .98)
  await shot('15-volume')
  await tap('Done')
  const two = await save('16-making-2', 'two.mp4', one ? [one.file] : [])
  if (two) check('the volume of the track after the take', Math.abs(middle(two) - middle(one) - 6) < 1.5 && Math.abs(two.seconds - one.seconds) < .05, `${(middle(two) - middle(one)).toFixed(1)} dB louder (6 expected), ${two.text}`)

  if (!LOCAL) {
    await tap('Share')
    const top = await until('the share sheet', () => sh('dumpsys activity activities').match(/topResumedActivity=.*(?:Chooser|intentresolver).*/)?.[0], 60)
    await sleep(2500)
    await shot('17-share')
    check('share', true, top.trim())
    await back()
    await until('the edit page after the share sheet', () => spot('Download'))
  }
  await back()
  await see('Discard your recording?')
  await shot('18-discard')
  await tap('Discard')
  await until('the camera after Discard', () => spot('Record'), 40)
  await tap('Close')
  await until('the page Create', () => spot('Video Mix'))
  await sleep(2500)
  await shot('19-closed')
  if (!LOCAL) {
    check('nothing is left', !files('video').length && !files('files/export').length && files('clips').join() === clips.join(), `video: ${files('video')}, export: ${files('files/export')}, clips: ${files('clips')} (before: ${clips})`)
    check('the projects are the same', before === sh(`run-as ${APP} cat files/project/files/song-r1.json files/project/files/library.json`))
    const log = sh(`logcat -d`).split('\n').filter(l => /FATAL EXCEPTION|F DEBUG|ANR in com\.publikhq/.test(l))
    check('no crash', !log.length, log.slice(0, 3).join(' | '))
  }
}
if (!LOCAL) adb(['logcat', '-c'])
await run().catch(async e => { check('the test ran to its end', false, e.message); await shot('99-stopped').catch(() => {}) })
if (!LOCAL) writeFileSync(join(out, 'logcat.txt'), adb(['logcat', '-d']))
write(`END ${bad} failed`)
process.exit(bad ? 1 : 0)
