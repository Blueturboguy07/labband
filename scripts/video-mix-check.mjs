// Video Mix on an Android emulator, like a person: touches on the real page, the questions of the phone, and the saved file read back with ffmpeg.
// Two parts, on a screen of 411 x 923 and on one of 360 x 740 dp: a take of the camera (`take`), and a film from the photo picker with a text, a sticker and a part of the track (`film`).
//
//   node scripts/video-mix-check.mjs app-debug.apk OUT       OUT gets results.txt, a picture of each page in the dark look (its name begins with the width) and the saved videos. Ends with 1 when a check failed
//   LOCAL=PORT node scripts/video-mix-check.mjs - OUT        a try of the steps and of the rulers in a browser with this DevTools port (drive.mjs start NAME --sound).
//                                                            A browser joins nothing, so here ffmpeg makes the video from the order of the page. That says nothing about the app
//
// The phone goes offline, and a file says that it is signed in: the test talks to nobody.
import { execFile, execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const [apk, out = 'video-mix'] = process.argv.slice(2), LOCAL = process.env.LOCAL, APP = 'com.publikhq.soundtest', PORT = LOCAL ?? 9334
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'results.txt'), '')
/** Width and height in dp, and how the emulator gets them. `wide`: the width, in front of each line and picture. */
const SCREENS = LOCAL ? [['page']] : [['411', '1080x2424', 420], ['360', '1080x2220', 480]]
let bad = 0, wide = ''
const write = line => { console.log(line); appendFileSync(join(out, 'results.txt'), line + '\n') }
const check = (what, ok, text = '') => { if (!ok) bad++; write(`${ok ? 'PASS' : 'FAIL'} ${wide && wide + ' '}${what}${text && ': ' + text}`) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (what, f, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) { const r = await f(); if (r) return r } throw new Error(`not in ${seconds} s: ${what}`) }

// ---- the phone ----
const adb = (args, o = {}) => execFileSync('adb', args, { maxBuffer: 3e8, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], ...o })
const sh = text => LOCAL ? '' : adb(['shell', text]).toString()
const put = (name, data) => { adb(['shell', '-T', `run-as ${APP} sh -c 'mkdir -p "$(dirname ${name})" && cat > ${name}'`], { input: data, stdio: ['pipe', 'pipe', 'pipe'] }) }
const files = folder => sh(`run-as ${APP} ls files/project/${folder} 2>/dev/null || true`).trim().split(/\s+/).filter(Boolean)
const shot = async name => { const file = join(out, `${wide}-${name}.png`); writeFileSync(file, LOCAL ? Buffer.from((await send('Page.captureScreenshot')).data, 'base64') : adb(['exec-out', 'screencap', '-p'])); return file }
const top = () => sh('dumpsys activity activities').match(/topResumedActivity=.*/)?.[0].trim() ?? ''
const start = () => sh(`am start -W -n ${APP}/.MainActivity`)
/** All sounds, films and pictures in the folders of the app, and all that is in the folder of the films. */
const media = () => sh(`run-as ${APP} find . -type f; find /sdcard/Android/data/${APP} -type f 2>/dev/null || true`).split('\n').map(f => f.trim()).filter(f => /\.(mp4|mov|webm|f32|wav|m4a|aac|in|film|raw|pcm|part|tmp)$/i.test(f) || /project\/(video|import)\//.test(f)).sort()
/** A button of the phone: the text or the id of it. */
const press = (what, seconds = 40) => until(`"${what}" of the phone`, () => {
  let xml = ''
  try { sh('uiautomator dump /sdcard/w.xml'); xml = sh('cat /sdcard/w.xml') } catch { return false }
  const at = xml.match(/<node [^>]*>/g)?.find(n => what instanceof RegExp ? what.test(n) : n.includes(what))?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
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
    for (const e of all) { let q = e.getBoundingClientRect(); if (q.right > innerWidth || q.bottom > innerHeight) { e.scrollIntoView({ inline: 'center', block: 'nearest' }); q = e.getBoundingClientRect() }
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
/** Where the page stands on the screen of the phone (px), and its px for one dp. */
let origin = null
/** One touch on a place without a button measures it: the page does not begin at the top of the screen. */
async function aim(x, y) {
  if (LOCAL) return
  await js(`window.__finger = null; addEventListener('pointerdown', e => { window.__finger ??= [e.clientX, e.clientY, devicePixelRatio] }, true); 1`)
  sh(`input tap ${x} ${y}`)
  const [px, py, k] = await until('the first touch', () => js('window.__finger'))
  origin = { x: x - px * k, y: y - py * k, k }
  check('a touch of the phone reaches the page', Math.abs(origin.x) < 2 && origin.y >= -2 && origin.y < 80 * k, `the page begins ${(origin.y / k).toFixed(1)} dp under the top, ${k} px for one dp`)
}
const place = ([x, y]) => `${Math.round(origin.x + x * origin.k)} ${Math.round(origin.y + y * origin.k)}`
const dot = ([x, y], id = 0) => ({ x, y, id })
/** Like `tap`, but the finger comes from Android and not from the web view. */
const finger = async at => {
  if (LOCAL) { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [dot(at)] }); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) } else sh(`input tap ${place(at)}`)
  await sleep(700)
}
const touch = async (name, seconds) => finger(await until(`"${name}" on the page`, () => spot(name), seconds))
/** A finger of Android pulls. `picture`: the page while the finger is on its way. */
async function pull(from, to, ms, picture) {
  if (LOCAL) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [dot(from)] })
    for (let i = 1; i <= 20; i++) { await sleep(ms / 20); await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [dot(from.map((a, k) => a + (to[k] - a) * i / 20))] }) }
    if (picture) await shot(picture)
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else {
    const going = promisify(execFile)('adb', ['shell', `input swipe ${place(from)} ${place(to)} ${ms}`], { timeout: 60_000 })
    if (picture) { await sleep(ms * .6); await shot(picture) }
    await going
  }
  await sleep(700)
}
/** Two fingers side by side. `adb` has no second finger, so these come from the DevTools of the web view: the page gets normal pointer events. */
async function pinch([x, y], from, to) {
  const two = d => [dot([x - d / 2, y], 0), dot([x + d / 2, y], 1)]
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(from).slice(0, 1) })
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(from) })
  for (let i = 0; i <= 12; i++) { await sleep(30); await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: two(from + (to - from) * i / 12) }) }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(700)
}
const isDark = () => js(`document.documentElement.classList.contains('dark')`)
/** The phone changes its look, and the page follows. */
async function look(dark) {
  if (LOCAL) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] }); else sh(`cmd uimode night ${dark ? 'yes' : 'no'}`)
  const follows = await until('the look', async () => await isDark() === dark, 8).catch(() => false)
  await sleep(1000)
  return follows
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
/** Height of a tone of `f` Hz in `n` samples from `at` on (1 = full scale). */
function level(x, f, at, n) {
  let a = 0, b = 0
  if (at < 0 || at + n > x.length) return 0
  for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * i / 48000; a += x[at + i] * Math.cos(w); b += x[at + i] * Math.sin(w) }
  return Math.hypot(a, b) * 2 / n
}
const videos = () => sh('ls -t /sdcard/Movies/LabBand 2>/dev/null || true').trim().split('\n').filter(f => f.endsWith('.mp4'))
/** The new video of the phone: its tracks, and the level of the tone in each half second (dBFS, sine). */
function read(name, old) {
  const list = videos().filter(f => !old.includes(f)), file = join(out, `${wide}-${name}`)
  if (list.length !== 1) throw new Error(`${list.length} new videos in the phone`)
  adb(['pull', `/sdcard/Movies/LabBand/${list[0]}`, file])
  return { ...tracks(file), name: list[0] }
}
function tracks(file) {
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file])).streams
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1e9 })
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3))), tone = []
  for (let at = 0; at + 24000 <= x.length; at += 24000) tone.push(20 * Math.log10(Math.max(1e-6, level(x, TONE, at, 24000))))
  const v = info.find(s => s.codec_type === 'video'), s = info.find(s => s.codec_type === 'audio')
  return { file, v, s, x, seconds: x.length / 48000, tone, text: `${info.length} tracks, ${v?.codec_name} ${v?.width} x ${v?.height} ${(+v?.duration).toFixed(2)} s, ${s?.codec_name} ${s?.sample_rate} Hz ${s?.channels} ch ${(+s?.duration).toFixed(2)} s, tone ${tone.map(t => t.toFixed(1)).join(' ')} dB` }
}
const middle = v => { const t = v.tone.slice(0, -1).sort((a, b) => a - b); return t[t.length >> 1] }

// ---- the films and the song that the test makes ----
/** The film of the test has one color, and a short high tone at these seconds. */
const PAPER = [40, 70, 120], BEEP = 6000, BEEPS = [2, 5.5], LONG = 8
/** A second film: wide, and at `TURN` s it gets another color and has its tone. */
const TURN = 2, WIDE = { w: 640, h: 360, seconds: 4 }
/** The song "Stairs": each second has its own height, so the sound of a video tells which part of the song it is. */
const stair = second => 600 + 200 * second
const hex = c => '0x' + c.map(v => v.toString(16).padStart(2, '0')).join('')
function makeFilm(name, w, h, seconds, colors, beeps) {
  const file = join(out, name)
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...colors.flatMap(c => ['-f', 'lavfi', '-i', `color=c=${hex(c)}:s=${w}x${h}:r=30:d=${seconds / colors.length}`]),
    '-f', 'lavfi', '-i', `aevalsrc='.3*sin(2*PI*${BEEP}*t)*(${beeps.map(b => `between(t,${b},${b + .1})`).join('+')})':s=48000:d=${seconds}`,
    '-filter_complex', `${colors.map((_, i) => `[${i}]format=gbrp[c${i}];`).join('')}${colors.map((_, i) => `[c${i}]`).join('')}concat=n=${colors.length},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`, '-map', '[v]', '-map', `${colors.length}:a`,
    '-c:v', 'libx264', '-bf', '0', '-g', '30', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '128k', file])
  return file
}

// ---- the rulers ----
/** The seconds at which a tone of `f` Hz begins. */
function begins(x, f) {
  const a = [], list = []
  for (let i = 0; i + 480 <= x.length; i += 48) a.push(level(x, f, i, 480))
  const half = Math.max(...a.slice(0, 1e6)) / 2
  for (let i = 1; i < a.length; i++) if (half > .01 && a[i - 1] < half && a[i] >= half) { const t = (i * 48 + 240) / 48000; if (!list.length || t - list.at(-1) > .05) list.push(t) }
  return list
}
/** How late each step of the stairs comes in a video that begins at the second `from` of the song (s). NaN = the step is not there. */
function stairs(x, from) {
  const late = []
  for (let k = Math.ceil(from + .3); k - from < x.length / 48000 - .3; k++) {
    const due = k - from, at = (f, t) => level(x, f, Math.round(t * 48000) - 480, 960)
    let found = NaN
    if (at(stair(k - 1), due - .15) > .03 && at(stair(k), due + .15) > .03) for (let t = due - .1; t < due + .1; t += .001) if (at(stair(k), t) >= at(stair(k - 1), t)) { found = t - due; break }
    late.push(found)
  }
  return late
}
const ms = list => list.map(v => (v * 1000).toFixed(0)).join(' ')
/** A picture, or the picture of a film at a second: its size, and red, green, blue of each pixel. */
function pixels(file, at) {
  const { width: w, height: h } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', file])).streams[0]
  const rgb = execFileSync('ffmpeg', ['-v', 'error', ...at === undefined ? [] : ['-ss', String(at)], '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e9 })
  if (rgb.length !== w * h * 3) throw new Error(`no picture in ${file} at ${at} s`)
  const p = { w, h, color: (x, y) => { const i = (Math.floor(y) * w + Math.floor(x)) * 3; return [rgb[i], rgb[i + 1], rgb[i + 2]] }, light: (x, y) => { const i = (y * w + x) * 3; return .299 * rgb[i] + .587 * rgb[i + 1] + .114 * rgb[i + 2] } }
  return p
}
const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
/** Where the film of one color stands in a picture of the phone (px of the picture). No button stands on the lines that this looks at. */
function filmIn(p) {
  const paper = p.color(p.w * .09, p.h * .45), is = (x, y) => far(p.color(x, y), paper) < Math.max(...paper) / 2.5, x = Math.floor(p.w * .09)
  let up = 0, down = p.h - 1, left = 0, right = p.w - 1
  // The film begins where a whole strip has its color. One pixel alone can be the edge of a digit of the phone's clock.
  while (up < p.h - 24 && ![0, 8, 16, 24].every(d => is(x, up + d))) up++
  while (down > up && !is(x, down)) down--
  const y = Math.floor(up + (down - up) * .9)
  while (left < p.w && !is(left, y)) left++
  while (right > left && !is(right, y)) right--
  return { x: left, y: up, w: right + 1 - left, h: down + 1 - up, paper }
}
/** Parts of the film in which the text and the sticker stand, without the buttons of the page: from x, y to x, y. */
const TEXT = [0, .15, .8, .42], STICKER = [0, .48, .8, .86]
/** Left, top, right and bottom of what is lighter than the film, in px of a film of 720 x 1280. An edge is where the light is half. */
function edges(p, film, [fx, fy, tx, ty]) {
  const x0 = Math.ceil(film.x + fx * film.w), x1 = Math.floor(film.x + tx * film.w), y0 = Math.ceil(film.y + fy * film.h), y1 = Math.floor(film.y + ty * film.h), paper = .299 * film.paper[0] + .587 * film.paper[1] + .114 * film.paper[2]
  const cols = new Float64Array(x1 - x0), rows = new Float64Array(y1 - y0)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = p.light(x, y) - paper; if (v > cols[x - x0]) cols[x - x0] = v; if (v > rows[y - y0]) rows[y - y0] = v }
  const top = Math.max(...cols)
  if (top < 40) return null
  const find = a => { let i = 0; while (a[i] < top / 2) i++; return i ? i - .5 + (top / 2 - a[i - 1]) / (a[i] - a[i - 1]) : 0 }, ends = (a, from) => [from + find(a), from + a.length - find(a.toReversed())]
  const [l, r] = ends(cols, x0), [t, b] = ends(rows, y0)
  return [(l - film.x) / film.w * 720, (t - film.y) / film.h * 1280, (r - film.x) / film.w * 720, (b - film.y) / film.h * 1280]
}
const px = e => e ? e.map(v => v.toFixed(1)).join(' ') : 'nothing'
/** The largest difference to the color of the film outside of the given parts, 0 to 255. */
function dirt(p, paper, parts = []) {
  let most = 0
  for (let y = 0; y < p.h; y += 2) for (let x = 0; x < p.w; x += 2) if (!parts.some(a => x >= a[0] * p.w && x < a[2] * p.w && y >= a[1] * p.h && y < a[3] * p.h)) most = Math.max(most, far(p.color(x, y), paper))
  return most
}
/** The second at which the film gets its other color. */
function turns(file) {
  const times = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'json', file], { maxBuffer: 1e8 })).frames.map(f => +f.pts_time)
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-an', '-fps_mode', 'passthrough', '-vf', 'scale=2:2', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']), first = raw[0], last = raw[raw.length - 4]
  for (let i = 0; i < times.length; i++) if (Math.abs(raw[i * 4] - last) < Math.abs(raw[i * 4] - first)) return times[i]
  return NaN
}

/** Looks at the edit page for 3 s: does the film go on, and which film is it? */
async function plays() {
  const places = []
  for (let i = 0; i < 12; i++) { places.push(await js(`(() => { const v = document.querySelector('video.vm-film'); return v ? [v.currentTime, v.videoWidth, v.videoHeight, v.error?.message ?? '', v.src] : null })()`)); await sleep(250) }
  const [first] = places
  return { good: places.slice(1).filter((p, i) => p?.[0] !== places[i]?.[0]).length > 6 && !!first && !first[3], w: first?.[1], h: first?.[2], src: first?.[4], text: `${places.map(p => p?.[0].toFixed(2)).join(' ')} s, ${first?.slice(1, 4)}` }
}
const save = async (picture, name, old) => {
  await touch('Download')
  await shot(picture)
  const order = LOCAL && await localVideo(name)
  if (!LOCAL) await until('the message about the saved video', () => reads('Video saved to your photos'), 240)
  await shot(`${picture}-ready`)
  await until('the edit page after the save', () => spot('Download'))
  return LOCAL ? order : read(name, old)
}
/** LOCAL: the video that a connector would make from the order of the page. The film in it is the one of the test, because the browser draws its own. */
let localFilm = null
async function localVideo(name) {
  const order = await until('the order of the video', () => js(`(() => { const j = window.__camera?.joined; if (window.__camera) window.__camera.joined = undefined; return j ?? null })()`)), wav = join(out, 'order.wav'), png = join(out, 'order.png'), file = join(out, `${wide}-${name}`)
  copyFileSync(order.sound, wav)
  if (!localFilm) return null
  if (order.overlays) writeFileSync(png, Buffer.from(order.overlays[0].png, 'base64'))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', localFilm, '-i', wav, ...order.overlays ? ['-i', png, '-filter_complex', '[0:v]format=gbrp[f];[f][2:v]overlay=format=gbrp,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]', '-map', '[v]', '-c:v', 'libx264', '-colorspace', 'bt709'] : ['-map', '0:v', '-c:v', 'copy'], '-map', '1:a', '-c:a', 'aac', file])
  return { ...tracks(file), name: file }
}

/** A clean app with two songs of the person: "Night Drive" is one tone of -20 dBFS, "Stairs" has another height in each second. */
const SHELF = { favs: [], presets: [], recentFx: [], favFx: [], extra: { warned: 1, moved: 1, feedback: 1 }, verbs: 4 }
async function setUp([, size, density]) {
  const wave = f => Buffer.from(Float32Array.from({ length: 48000 * 20 }, (_, i) => .1 * Math.sin(2 * Math.PI * f(Math.floor(i / 48000)) * i / 48000)).buffer), songs = { tone: wave(() => TONE), stairs: wave(stair) }
  if (!LOCAL) {
    try { adb(['uninstall', APP]) } catch { /* it is not there */ }
    adb(['install', '-r', '-t', apk], { timeout: 180_000 })
    sh(`pm clear ${APP}; svc wifi disable; svc data disable; cmd connectivity airplane-mode enable; settings put secure immersive_mode_confirmations confirmed; settings put secure show_ime_with_hard_keyboard 1; svc power stayon true; cmd media_session volume --stream 3 --set 10 || true`)
    sh(`wm size ${size}; wm density ${density}; cmd uimode night yes`)
    // The photo picker shows only the two films of this test.
    sh('content delete --uri content://media/external/video/media; rm -rf /sdcard/Movies/LabBand /sdcard/Movies/film-*.mp4')
    for (const name of ['film-plain.mp4', 'film-wide.mp4']) {
      adb(['push', join(out, name), `/sdcard/Movies/${name}`])
      sh(`content call --uri content://media --method scan_file --arg /sdcard/Movies/${name} || am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Movies/${name}`)
    }
    put('no_backup/publik/install', JSON.stringify({ key: 'pk_offline_test', installId: 'test', embedUrl: null, claimed: true }))
    put('files/project/files/shelf.json', JSON.stringify(SHELF))
    for (const name in songs) put(`files/${name}.f32`, songs[name])
    await sleep(2000)
    start()
  } else for (const name in songs) writeFileSync(join(out, `${name}.f32`), songs[name])
  await connect()
  const list = [], date = Date.now()
  if (LOCAL) await core('file.write', { name: 'shelf.json', text: JSON.stringify(SHELF) })
  for (const [n, name, file] of [[1, 'Night Drive', 'tone'], [2, 'Stairs', 'stairs']]) {
    const { clip, seconds } = await core('clip.import', { path: LOCAL ? resolve(out, `${file}.f32`) : `/data/data/${APP}/files/${file}.f32`, rate: 48000, channels: 1, name })
    const track = { id: 'a', name: 'Beat', kind: 'voice', color: 1, muted: false, solo: false, vol: .7079, pan: .5, fx: null, collapsed: false, frozen: false, regions: [{ id: 'r', start: 0, dur: seconds, len: seconds, offset: 0, wave: 'silent', clip, loop: 0 }] }
    await core('file.write', { name: `song-r${n}.json`, text: JSON.stringify({ verbs: 4, tracks: [track], tempo: 120, beats: 4, note: 4, key: '-', master: .7079, cycle: false, cycleFrom: 0, cycleTo: 1 }) })
    list.push({ id: `p${n}`, name, date, made: date, revs: [{ id: `r${n}`, date }], tracks: 1, seconds, tempo: 120, key: '-' })
  }
  await core('file.write', { name: 'library.json', text: JSON.stringify(list) })
  if (LOCAL) { await look(true); await send('Page.reload'); await sleep(1500) } else {
    // An old web view can miss the dark look of the phone. Then the person chooses "Dark" in the settings of LabBand.
    if (!await look(true)) { write(`NOTE ${wide} the page does not follow the dark look of the phone: the test uses the setting of LabBand`); await core('file.write', { name: 'shelf.json', text: JSON.stringify({ ...SHELF, extra: { ...SHELF.extra, look: 'dark' } }) }) }
    await sleep(500)
    sh(`am force-stop ${APP}`)
    start()
  }
  await connect()
  await sleep(1500)
}
const projects = () => sh(`run-as ${APP} cat files/project/files/song-r1.json files/project/files/song-r2.json files/project/files/library.json`)

/** A take of the camera: the questions of the phone, the countdown, the edit page, the home screen, Download and Share. */
async function take([, size, density]) {
  await shot('01-create')
  const before = LOCAL ? '' : projects(), clips = files('clips')
  if (!LOCAL) await aim(parseInt(size) / 2, Math.round(99 * density / 160)) // beside the title "Create"
  await touch('Produce')
  await touch('Video Mix')

  // The questions of the phone: first "no" to the camera, then yes in the settings.
  if (!LOCAL) {
    await press('permission_deny_button')
    await see('Video Mix needs access to your camera to record video.')
    await shot('02-denied')
    sh(`pm grant ${APP} android.permission.CAMERA; input keyevent 3`)
    await sleep(1500)
    start()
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
  await shot('08-part')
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
  const first = await plays()
  check('the film plays on the edit page', LOCAL || first.good && first.w === 720 && first.h === 1280, first.text)

  if (!LOCAL) {
    sh('input keyevent 3')
    await sleep(5000)
    const away = !top().includes(APP)
    await shot('12-home')
    start()
    await until('the edit page after the home screen', () => spot('Download'), 40)
    await sleep(2500)
    await shot('12-edit-again')
    const again = await plays(), kept = files('video')
    check('the take is there after the home screen, and it plays', away && again.good && again.src === first.src && kept.some(f => first.src.endsWith(f)), `${again.text}, files: ${kept}`)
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
  const two = await save('16-making-2', 'two.mp4', one ? [one.name] : [])
  if (two) check('the volume of the track after the take', Math.abs(middle(two) - middle(one) - 6) < 1.5 && Math.abs(two.seconds - one.seconds) < .05, `${(middle(two) - middle(one)).toFixed(1)} dB louder (6 expected), ${two.text}`)

  if (!LOCAL) {
    await tap('Share')
    const sheet = await until('the share sheet', () => /Chooser|intentresolver/.test(top()) && top(), 60)
    await sleep(2500)
    await shot('17-share')
    check('share', true, sheet)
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
    check('the projects are the same', before === projects())
  }
}

/** A film from the photo picker: a text, a sticker and a part of the track on it, and each of them in the saved video. Then a film without them. */
async function film() {
  const before = media(), all = JSON.stringify(before), HELLO = 'Make your music more discoverable'
  await touch('Video Mix')
  await until('the camera page', async () => { if (await reads(HELLO)) await back(); return spot('Record') }, 60)
  await sleep(1000)
  /** Brings the film of so many seconds, like a person. */
  const bring = async (seconds, w, h, picture) => {
    if (LOCAL) await js(`(window.__camera ??= {}).pick = { width: ${w}, height: ${h}, seconds: ${seconds} }; if (!document.getElementById('plain')) document.head.append(Object.assign(document.createElement('style'), { id: 'plain', textContent: '.vm-film { filter: brightness(0) invert(.25) }' })); 1`)
    await touch('Import')
    if (!LOCAL) {
      const open = () => /photopicker|documentsui/i.test(top())
      await until('the photo picker', open)
      await sleep(2000)
      if (picture) await shot(`${picture}-picker`)
      await press(new RegExp(`text="0?0:0${seconds}"`))
      await sleep(1000)
      if (open()) await press(/text="(Add|Done|Select)[^"]*"/, 5).catch(() => {})
    }
    // The import of a short film can be too fast for a picture.
    if (picture && await until('the bar', () => reads('Importing...'), 6).catch(() => false)) { const file = await shot(`${picture}-importing`); if (!await reads('Importing...')) rmSync(file) }
    await until('the edit page of the film', () => spot('Download'), 90)
    await until('the first picture of the film', () => js(`document.querySelector('video.vm-film').readyState > 1`))
    await sleep(1500)
    const length = await js(`document.querySelector('video.vm-film').duration`), is = await plays()
    check(`the chosen film of ${seconds} s is on the edit page, and it plays`, is.good && is.w === w && is.h === h && (LOCAL || Math.abs(length - seconds) < .1), `${w} x ${h} and ${seconds} s expected, ${length} s, ${is.text}`)
  }
  /** The things on the film: name, middle and width on the page. And the film itself. */
  const things = () => js(`[...document.querySelectorAll('[data-item]')].map(e => { const q = e.getBoundingClientRect(); return { name: e.getAttribute('aria-label'), at: [q.x + q.width / 2, q.y + q.height / 2], w: q.width } })`)
  const thing = async name => until(`"${name}" on the film`, async () => (await things()).find(t => t.name === name))
  const box = await js(`(() => { const q = document.querySelector('.vm-hole').getBoundingClientRect(); return [q.width, q.height] })()`)
  /** Pulls a thing to a place on the film (parts of its width and height). */
  const move = async (name, fx, fy, picture) => {
    const f = await js(`(() => { const q = document.querySelector('video.vm-film').getBoundingClientRect(); return [q.x, q.y, q.width, q.height] })()`), to = [f[0] + fx * f[2], f[1] + fy * f[3]]
    await pull((await thing(name)).at, to, 2500, picture)
    const { at } = await thing(name)
    check(`"${name}" goes with the finger`, Math.hypot(at[0] - to[0], at[1] - to[1]) < 4, `at ${at.map(Math.round)}, the finger at ${to.map(Math.round)}`)
  }
  const high = await js('innerHeight'), still = () => until('the page without the keyboard', () => js(`innerHeight === ${high} && !document.querySelector('.vm-text')`))

  await bring(LONG, 720, 1280, '20')
  await shot('21-edit-film')

  // The text: write it, then open it again for another color, then move it.
  const WORD = 'LabBand', letters = () => js(`document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.value`)
  await touch('Add Text')
  await until('the field for the text', async () => await letters() === '')
  await sleep(1500)
  await shot('22-text')
  if (LOCAL) await send('Input.insertText', { text: WORD }); else sh(`input text ${WORD}`)
  await until(`the letters "${WORD}"`, async () => await letters() === WORD)
  await touch('Done')
  await still()
  await shot('23-text-white')
  await finger((await thing(WORD)).at)
  await until('the text page again', async () => await letters() === WORD)
  await sleep(1500)
  await touch('Yellow')
  const chosen = () => js(`document.querySelector('.vm-text [aria-label=Yellow]')?.getAttribute('aria-pressed') === 'true'`)
  check('a finger reaches the colors over the keyboard', await chosen())
  if (!await chosen()) await tap('Yellow')
  await shot('24-text-color')
  await touch('Done')
  await still()
  await move(WORD, .38, .25, '25-text-moves')

  // The sticker: move it, then two fingers.
  await touch('Stickers')
  await until('the stickers', () => spot('Vinyl'))
  await sleep(500)
  await shot('26-stickers')
  await touch('Vinyl')
  await move('Vinyl', .38, .67)
  const small = await thing('Vinyl')
  await pinch(small.at, 60, 100)
  const large = await thing('Vinyl')
  check('two fingers make the sticker larger', large.w / small.w > 1.4 && large.w / small.w < 1.8, `${small.w.toFixed(0)} -> ${large.w.toFixed(0)} px`)

  // The song, and the part of it that plays.
  await touch('Add Track')
  await until('the list of songs', () => spot('Stairs'))
  await shot('27-pick')
  await touch('Stairs')
  await until('the part of the track', () => spot('Done'), 60)
  await sleep(500)
  const [wx, wy, ww] = await js(`(() => { const a = document.querySelector('.vm-trim .window').getBoundingClientRect(), b = document.querySelector('.vm-trim .wave').getBoundingClientRect(); return [a.x + a.width / 2, b.y + b.height / 2, b.width] })()`)
  await pull([wx, wy], [wx + ww * .33, wy], 1200)
  await shot('28-part')
  const [min, sec] = (await js(`document.querySelector('.vm-trim .wave').getAttribute('aria-valuetext')`)).split(':'), from = +min * 60 + +sec
  check('a finger chooses the part of the track', Math.abs(from - 6.6) < .4, `it begins at ${from} s (6.6 expected)`)
  await touch('Done')
  await until('the track on the button', () => spot('Remove Track'))
  await sleep(2000)

  // Where the text and the sticker stand on the page, in px of the film.
  const page = pixels(await shot('29-edit-ready')), on = filmIn(page), seen = { text: edges(page, on, TEXT), sticker: edges(page, on, STICKER) }
  check('the film, the text and the sticker are on the page', Math.abs(on.w / on.h - 9 / 16) < .003 && Math.abs(on.w / page.w - box[0] / await js('innerWidth')) < .01 && !!seen.text && !!seen.sticker, `film ${on.x} ${on.y} ${on.w} x ${on.h} of ${page.w} x ${page.h}, color ${on.paper}, text ${px(seen.text)}, sticker ${px(seen.sticker)}`)

  const follows = await look(false), was = JSON.stringify(await things())
  if (!follows) { write(`NOTE ${wide} the page does not follow the light look of the phone: the test changes it on the page`); await js(`document.documentElement.classList.remove('dark')`); await sleep(500) }
  await shot('30-edit-light')
  check('the edit page stays in the light look', !!await spot('Download') && (await things()).length === 2 && JSON.stringify(await things()) === was)
  if (!await look(true)) await js(`document.documentElement.classList.add('dark')`)

  localFilm = join(out, 'film-plain.mp4')
  const one = await save('31-making', 'film.mp4', videos())
  check('the saved film', one.v?.codec_name === 'h264' && one.v.width === 720 && one.v.height === 1280 && one.s?.codec_name === 'aac' && Math.abs(one.v.duration - LONG) < .1 && Math.abs(one.s.duration - LONG) < .1, one.text)
  const heard = begins(one.x, BEEP), late = stairs(one.x, from)
  if (!LOCAL) check('the sound of the film is at its time', heard.length === BEEPS.length && heard.every((t, i) => Math.abs(t - BEEPS[i]) < .03), `${heard.map(t => t.toFixed(3))} s (${BEEPS} expected)`)
  check('the chosen part of the track is in the video', late.length >= LONG - 2 && late.every(t => Math.abs(t) < .03), `the steps come ${ms(late)} ms late`)
  for (const at of [1, LONG - 1]) {
    const p = pixels(one.file, at), whole = { x: 0, y: 0, w: p.w, h: p.h, paper: p.color(p.w * .09, p.h * .45) }
    for (const [name, area, want] of [['text', TEXT, seen.text], ['sticker', STICKER, seen.sticker]]) {
      const got = edges(p, whole, area), off = got && want ? Math.max(...got.map((v, i) => Math.abs(v - want[i]))) : NaN
      check(`the ${name} stands at the same place in the video, ${at} s`, off <= 2, `${off.toFixed(1)} px beside; page ${px(want)}, video ${px(got)}`)
    }
    // The color in the middle of the thick stem of the first letter.
    const e = edges(p, whole, TEXT), ink = e ? p.color(e[0] + 3, (e[1] + e[3]) / 2) : [0, 0, 0], rest = dirt(p, whole.paper, [TEXT, STICKER])
    check(`the colors of the video, ${at} s`, far(whole.paper, PAPER) < 16 && ink[0] > 200 && ink[1] > 180 && ink[2] < 110 && rest < 16, `film ${whole.paper} (${PAPER} made), text ${ink} (255,230,0 chosen), other pixels at most ${rest} beside the film`)
  }

  // Discard: no film stays. The song waits for the next film.
  const discard = async picture => {
    await back()
    await see('Discard your recording?')
    if (picture) await shot(picture)
    await touch('Discard')
    await until('the camera after Discard', () => spot('Record'), 40)
    await sleep(3000)
  }
  await discard('32-discard')
  if (!LOCAL) {
    const now = media().filter(f => !before.includes(f))
    check('Discard leaves no film in the folders of the app', now.length === 1 && /\/clips\/[^/]+$/.test(now[0]), `new files: ${now.join(' ')} (only the sound of the song is right)`)
  }
  await touch('Remove Track')

  // The second film has no text, and its picture changes together with its sound.
  await bring(WIDE.seconds, WIDE.w, WIDE.h)
  check('the second film has no text and no sticker', !(await things()).length)
  await shot('33-edit-wide')
  localFilm = join(out, 'film-wide.mp4')
  const two = await save('34-making', 'wide.mp4', videos()), tone = begins(two.x, BEEP), turn = turns(two.file)
  check('the second saved film', two.v?.codec_name === 'h264' && two.v.width === WIDE.w && two.v.height === WIDE.h && two.s?.codec_name === 'aac' && Math.abs(two.v.duration - WIDE.seconds) < .1 && Math.abs(two.s.duration - WIDE.seconds) < .1, two.text)
  if (!LOCAL) check('its picture and its sound change together', tone.length === 1 && Math.abs(tone[0] - TURN) < .03 && Math.abs(turn - TURN) < .034, `picture ${turn.toFixed(3)} s, sound ${tone.map(t => t.toFixed(3))} s (${TURN} expected)`)
  const flat = [1, 3].map(at => { const p = pixels(two.file, at); return dirt(p, p.color(p.w * .09, p.h * .45)) })
  check('no pixel of a text or a sticker in the second film', flat.every(v => v < 12), `at most ${flat} of 255 beside the color of the film`)

  await discard()
  await tap('Close')
  await until('the page Create', () => spot('Video Mix'))
  await sleep(2500)
  if (!LOCAL) check('no film and no sound stays after Video Mix', JSON.stringify(media()) === all, media().filter(f => !before.includes(f)).join(' '))
}

makeFilm('film-plain.mp4', 720, 1280, LONG, [PAPER], BEEPS)
makeFilm('film-wide.mp4', WIDE.w, WIDE.h, WIDE.seconds, [PAPER, [120, 60, 40]], [TURN])
{ // The rulers first: they must be right on the films of the test.
  const a = begins(tracks(join(out, 'film-plain.mp4')).x, BEEP), b = begins(tracks(join(out, 'film-wide.mp4')).x, BEEP), t = turns(join(out, 'film-wide.mp4'))
  check('the rulers', a.length === 2 && a.every((v, i) => Math.abs(v - BEEPS[i]) < .012) && b.length === 1 && Math.abs(b[0] - TURN) < .012 && Math.abs(t - TURN) < .001, `sound ${a.map(v => v.toFixed(3))} and ${b.map(v => v.toFixed(3))} s, picture ${t} s`)
}
if (!LOCAL) adb(['logcat', '-c'])
for (const screen of SCREENS) {
  wide = screen[0]
  origin = null
  for (const part of [setUp, take, film]) {
    const good = await part(screen).then(() => true, async e => { check(`the test "${part.name}" ran to its end`, false, e.message); await shot(`99-stopped-${part.name}`).catch(() => {}); return false })
    if (good) continue
    // The next part begins on the page Create of an app that starts again.
    if (part === setUp || LOCAL) break
    try { sh(`input keyevent 3; pm grant ${APP} android.permission.CAMERA; pm grant ${APP} android.permission.RECORD_AUDIO; am force-stop ${APP}; cmd uimode night yes`); start(); await connect(); await sleep(9000); await touch('Produce') } catch (e) { check('the app starts again', false, e.message); break }
  }
}
if (!LOCAL) {
  const log = sh('logcat -d').split('\n').filter(l => /FATAL EXCEPTION|F DEBUG|ANR in com\.publikhq/.test(l))
  check('no crash', !log.length, log.slice(0, 3).join(' | '))
  writeFileSync(join(out, 'logcat.txt'), adb(['logcat', '-d']))
  sh('wm size reset; wm density reset; cmd uimode night no; settings delete secure show_ime_with_hard_keyboard')
}
write(`END ${bad} failed`)
process.exit(bad ? 1 : 0)
