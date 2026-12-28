// Use the built app like a person: real touch events in a hidden Chrome with the iPhone 17 screen.
//
//   npm run build
//   node scripts/drive.mjs start NAME [--flat] [--sound]     one browser per NAME. --flat = no notch (the size of the reference pictures)
//                                                  --sound = with the real sound core: a made-up microphone that sings, and a loudspeaker that you can measure
//                                                  (first: cd native/core && cargo build --release --example host; CORE=path of the program "host")
//   node scripts/drive.mjs NAME 'actions' ...      does the actions, prints vibrations and errors
//   node scripts/drive.mjs stop NAME
//
//                                                  SIZE=375,667,20,0 = another screen: width, height, notch, home bar
//                                                  SIZE=402,874,62,34,62,21 = also for the phone on its side: notch at both sides, home bar
//                                                  LOCALE=es-MX = the language of the phone
//                                                  SCALE=3 HIGH=2622 OUT=folder = pictures as sharp as a phone, in another folder
//
// Actions, separated by ";" (units: CSS px = dp, screen 402 x 874):
//   T(x,y) or T(text)  tap            H(x,y,ms) or H(text,ms)  hold        S(x1,y1,x2,y2,ms)  swipe
//   D(x,y) M(x,y) U(x,y)              finger down, move, up                P(x,y,from,to,ms)  pinch: finger distance from..to
//   DD                                two-finger double tap                TT(x,y)            double tap
//   W(s)                              wait                                 K(text)            type into the focused field, "\n" = Enter
//   B                                 back button                          go(#/hash)         open a route (state stays)
//   fresh                             delete saved data and restart        reload             restart the app, keep saved data
//   shot(NAME) or shot(NAME,REF)      picture 700 px high in ../compare; with REF: ../ref/behavior/REF.png or ../ref/REF.png on the left
//   film(NAME,ms,...actions without ";": use "|")   contact sheet of what moves during the actions
//   tree or tree(text)                visible texts and controls: x1 y1 x2 y2 C=button|name
//   turn                              the phone goes on its side, or upright again. Like a real phone, the screen follows only when the open page may turn
//   eval(js)                          prints a value
//   slow(6)                           a processor that is 6 times slower (1 = normal)
//   fps(NAME,...actions with "|")      frames over 33 ms and the time from each touch to the next picture (ms) during the actions
//   with --sound:  hear(s)            level and pitch of the last s seconds of the loudspeaker    hear(s,FILE.wav)  keeps them
//                  mic(sing|off|loop|FILE.wav)   what the microphone hears      cable(in|out)   wired headphones
//                  file(PATH.wav)     the file that the next file picker gives      core(json)   one command to the sound core
//                  files(PATH|PATH)   the files that the next "Choose Files" gives  send(PATH|PATH)   another app sends these files
import { spawn, spawnSync } from 'node:child_process'
import { createServer, request } from 'node:http'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const self = fileURLToPath(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
const out = process.env.OUT ? resolve(process.env.OUT) : join(root, '../compare'), ref = join(root, '../ref')
const dist = process.env.DIST ? resolve(process.env.DIST) : join(root, 'dist')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const [cmd, ...args] = process.argv.slice(2)
const portOf = n => join(tmpdir(), `drive-${n}.port`)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ask = (port, body) => new Promise((ok, no) => { const q = request({ port, host: '127.0.0.1', method: 'POST' }, s => { let t = ''; s.on('data', d => t += d).on('end', () => ok(t)) }); q.on('error', no); q.end(body) })

if (cmd === 'start') {
  if (!existsSync(join(dist, 'index.html'))) { console.error('Run first: npm run build'); process.exit(1) }
  if (existsSync(portOf(args[0]))) { await ask(readFileSync(portOf(args[0]), 'utf8'), 'QUIT').catch(() => {}); rmSync(portOf(args[0]), { force: true }) }
  const log = openSync(join(tmpdir(), `drive-${args[0]}.log`), 'w')
  spawn(process.execPath, [self, 'serve', ...args], { detached: true, stdio: ['ignore', log, log], env: process.env }).unref()
  for (let i = 0; i < 150 && !existsSync(portOf(args[0])); i++) await sleep(100)
  console.log(existsSync(portOf(args[0])) ? `ready: ${args[0]}` : `failed, see ${join(tmpdir(), `drive-${args[0]}.log`)}`)
} else if (cmd === 'stop') {
  if (existsSync(portOf(args[0]))) await ask(readFileSync(portOf(args[0]), 'utf8'), 'QUIT').catch(() => {})
} else if (cmd === 'serve') await serve(args[0], args.includes('--flat'), args.includes('--sound'))
else if (cmd && args.length) {
  if (!existsSync(portOf(cmd))) { console.error(`No browser "${cmd}". Run: node scripts/drive.mjs start ${cmd}`); process.exit(1) }
  process.stdout.write(await ask(readFileSync(portOf(cmd), 'utf8'), JSON.stringify(args)))
} else console.log(readFileSync(self, 'utf8').split('\nimport ')[0].replace(/^\/\/ ?/gm, ''))

/** The program native/core/examples/host.rs: lines in, lines out. */
function startCore(name) {
  const dir = join(tmpdir(), `drive-${name}-project`), bin = process.env.CORE ?? join(root, 'native/core/target/release/examples/host')
  rmSync(dir, { recursive: true, force: true })
  const child = spawn(bin, [dir], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = new Map()
  let id = 0, rest = '', next = ''
  child.stdout.on('data', d => { const lines = (rest + d).split('\n'); rest = lines.pop(); for (const l of lines) { const i = l.indexOf(' '); waiting.get(l.slice(0, i))?.(l.slice(i + 1)); waiting.delete(l.slice(0, i)) } })
  child.on('error', e => console.error(e))
  const say = text => new Promise(ok => { waiting.set(String(++id), ok); child.stdin.write(`${id} ${text}\n`) })
  let many = []
  const core = { say, dir, kill: () => child.kill(),
    // The sound of a film that the photo picker gives (web/host.ts, pickFilm).
    tone(seconds) {
      const path = join(dir, 'video', `film-${Date.now()}.f32`), n = Math.round(seconds * 48_000)
      mkdirSync(join(dir, 'video'), { recursive: true })
      writeFileSync(path, Buffer.from(Float32Array.from({ length: n * 2 }, (_, i) => .1 * Math.sin(2 * Math.PI * 440 * (i >> 1) / 48_000)).buffer))
      return JSON.stringify({ path, rate: 48_000, channels: 2 })
    },
     choose: f => { next = f }, chooseMany: l => { many = l },
    // The connector copies the chosen files into the folder "import".
    files() {
      mkdirSync(join(dir, 'import'), { recursive: true })
      const list = many.map((f, i) => { const file = `import/${Date.now()}-${i}${extname(f).toLowerCase()}`; copyFileSync(f, join(dir, file)); return { file, name: f.split('/').pop() } })
      many = []
      return JSON.stringify(list)
    },
    decode(file) {
      const to = file.replace(/\.\w+$/, '.f32'), r = spawnSync('/opt/homebrew/bin/ffmpeg', ['-loglevel', 'error', '-y', '-i', join(dir, file), '-f', 'f32le', '-ar', '44100', '-ac', '2', join(dir, to)])
      rmSync(join(dir, file), { force: true })
      return JSON.stringify(r.status ? { error: 'decode_failed' } : { file: to, rate: 44100, channels: 2 })
    },
    // The phone decodes a chosen file to raw numbers first. Here: WAV with 16 bits.
    async pick() {
      if (!next) return '{"ok":false,"error":"decode_failed"}'
      const b = readFileSync(next); let at = 12, rate = 0, channels = 0, bits = 0
      while (b.toString('latin1', at, at + 4) !== 'data') { if (b.toString('latin1', at, at + 4) === 'fmt ') { channels = b.readUInt16LE(at + 10); rate = b.readUInt32LE(at + 12); bits = b.readUInt16LE(at + 22) } at += 8 + b.readUInt32LE(at + 4) }
      if (bits !== 16) return '{"ok":false,"error":"decode_failed"}'
      const n = b.readUInt32LE(at + 4) / 2, f = new Float32Array(n)
      for (let i = 0; i < n; i++) f[i] = b.readInt16LE(at + 8 + i * 2) / 32768
      const raw = join(tmpdir(), `drive-${name}.raw`); writeFileSync(raw, Buffer.from(f.buffer))
      return say(JSON.stringify({ cmd: 'clip.import', path: raw, rate, channels, name: next.split('/').pop() }))
    } }
  return core
}

async function serve(name, flat, sound) {
  mkdirSync(out, { recursive: true })
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.wav': 'audio/wav' }
  const core = sound ? startCore(name) : null
  const files = createServer((q, s) => {
    if (q.url === '/core' && core) { let b = ''; q.on('data', d => b += d).on('end', async () => s.end(b === 'PICK' ? await core.pick() : b === 'FILES' ? core.files() : b.startsWith('TONE ') ? core.tone(+b.slice(5)) : b.startsWith('DECODE ') ? core.decode(b.slice(7)) : await core.say(b))); return }
    const path = join(dist, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html'))
    if (!path.startsWith(dist) || !existsSync(path)) return s.writeHead(404).end()
    s.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(core && path.endsWith('index.html') ? readFileSync(path, 'utf8').replace('<head>', '<head><script>window.__core = true</script>') : readFileSync(path))
  })
  await new Promise(r => files.listen(0, '127.0.0.1', r))
  const base = `http://localhost:${files.address().port}/`
  const profile = mkdtempSync(join(tmpdir(), 'drive-'))
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--force-device-scale-factor=1', ...process.env.LOCALE ? [`--accept-lang=${process.env.LOCALE}`] : [], 'about:blank'], { stdio: 'ignore' })
  const portFile = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 150 && !(existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n')); i++) await sleep(100)
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise(r => socket.addEventListener('open', r, { once: true }))
  let id = 0, errors = [], frames = null
  const waiting = new Map()
  socket.addEventListener('message', e => {
    const m = JSON.parse(e.data)
    if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).split('\n').slice(0, 3).join(' '))
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300))
    if (m.method === 'Page.screencastFrame') { frames?.push([m.params.metadata.timestamp, m.params.data]); send('Page.screencastFrameAck', { sessionId: m.params.sessionId }) }
    waiting.get(m.id)?.(m); waiting.delete(m.id)
  })
  const send = (method, params = {}) => new Promise((res, rej) => { waiting.set(++id, m => m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)); socket.send(JSON.stringify({ id, method, params })) })
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? `ERROR ${r.exceptionDetails.exception?.description}` : r.result.value }
  await send('Runtime.enable'); await send('Page.enable')
  const [width, height, top, bottom, side = 0, low = 0] = (process.env.SIZE ?? '402,874,62,34').split(',').map(Number)
  // `turned`: the phone is on its side now. `shown`: the screen shows it.
  let turned = false, shown = null
  const settle = async () => {
    const on = turned && await evaluate('window.__free') !== false
    if (on === shown) return
    shown = on
    const [w, h] = on ? [height, width] : [width, height]
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: +(process.env.SCALE ?? 2), mobile: true, screenOrientation: w > h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } })
    if (!flat) await send('Emulation.setSafeAreaInsetsOverride', { insets: on ? { top: 0, topMax: 0, bottom: low, bottomMax: low, left: side, right: side } : { top, topMax: top, bottom, bottomMax: bottom, left: 0, right: 0 } })
  }
  await settle()
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const ready = async () => { for (let i = 0; i < 100; i++) { if (await evaluate(`!!document.querySelector('.app')`) === true) return; await sleep(30) } }
  const load = async url => { await send('Page.navigate', { url }); await sleep(150); await ready(); await sleep(250) }
  await load(base)

  const point = (x, y, k = 0) => ({ x: +x, y: +y, id: k, radiusX: 8, radiusY: 8, force: 1 })
  const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts })
  let last = [0, 0]
  const down = async (x, y) => { last = [x, y]; await touch('touchStart', [point(x, y)]) }
  const move = async (x, y) => { last = [x, y]; await touch('touchMove', [point(x, y)]) }
  const up = () => touch('touchEnd', [])
  const find = async text => {
    const r = await evaluate(`(() => { const want = ${JSON.stringify(text.toLowerCase())}
      const all = [...document.querySelectorAll('button,[role],input,textarea,select,span,p,h2,h3,label')].filter(e => { const q = e.getBoundingClientRect(); return q.width && q.height && q.right > 0 && q.bottom > 0 && q.left < innerWidth && q.top < innerHeight })
      const name = e => (e.getAttribute('aria-label') || e.placeholder || e.textContent || '').trim().toLowerCase()
      const hit = e => { const q = e.getBoundingClientRect(), x = Math.min(innerWidth - 1, Math.max(0, q.x + q.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, q.y + q.height / 2)), t = document.elementFromPoint(x, y); return t && (e.contains(t) || t.contains(e)) ? [x, y] : null }
      const tap = 'button,input,textarea,select,[role=slider],[role=switch],[role=button],[role=tab]', order = [...all.filter(e => e.matches(tap)), ...all.filter(e => !e.matches(tap))]
      for (const test of [n => n === want, n => n.startsWith(want), n => n.includes(want)]) for (const e of order) if (test(name(e))) { const p = hit(e); if (p) return p }
      return all.some(e => name(e).includes(want)) ? 'covered' : null })()`)
    if (!Array.isArray(r)) throw new Error(r === 'covered' ? `"${text}" is covered by something` : `"${text}" is not on the screen`)
    return r
  }
  const spot = async a => /^-?[\d.]+$/.test(a[0]?.trim() ?? '') ? [[+a[0], +a[1]], a.slice(2)] : [await find(a[0].trim()), a.slice(1)]
  const swipe = async (x1, y1, x2, y2, ms) => {
    await down(x1, y1)
    // A finger does not wait for the app, also when the app is slow.
    const n = Math.max(2, Math.round(ms / 12)), t0 = Date.now(), sent = []
    for (let i = 1; i <= n; i++) { const wait = t0 + ms * i / n - Date.now(); if (wait > 0) await sleep(wait); sent.push(move(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n)) }
    sent.push(up())
    await Promise.all(sent)
  }
  const picture = async (file, height = +(process.env.HIGH ?? 700)) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' }), raw = join(tmpdir(), `drive-${name}.png`)
    writeFileSync(raw, Buffer.from(data, 'base64'))
    spawnSync('/usr/bin/sips', ['-Z', String(height), raw, '--out', file])
  }
  const tree = filter => evaluate(`(() => { const rows = []
    for (const e of document.querySelectorAll('button,[role],input,textarea,select,.t,p,h2,small,output')) {
      const q = e.getBoundingClientRect(); if (!q.width || !q.height || q.right <= 0 || q.bottom <= 0 || q.left >= innerWidth || q.top >= innerHeight) continue
      const tap = e.matches('button,input,textarea,select,[role=slider],[role=switch],[role=button]'); if (!tap && e.closest('button') && !e.getAttribute('aria-label')) continue
      const s = getComputedStyle(e); if (s.visibility === 'hidden' || +s.opacity === 0) continue
      const name = (e.getAttribute('aria-label') || e.value || e.placeholder || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60)
      const x = Math.max(1, Math.min(innerWidth - 2, q.x + q.width / 2)), y = Math.max(1, Math.min(innerHeight - 2, q.y + q.height / 2)), t = document.elementFromPoint(x, y)
      rows.push([q.left, q.top, q.right, q.bottom].map(Math.round).join(' ') + ' ' + (tap ? 'C' : '-') + (e.disabled ? 'x' : '') + (e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-selected') === 'true' ? 'S' : '') + (tap && t && !e.contains(t) && !t.contains(e) ? ' covered' : '') + ' ' + name)
    }
    return rows.filter(r => r.toLowerCase().includes(${JSON.stringify((filter ?? '').toLowerCase())})).join('\\n') })()`)

  const act = async text => {
    const m = text.trim().match(/^(\w+)(?:\(([\s\S]*)\))?$/)
    if (!m) throw new Error(`Unknown action: ${text}`)
    const [, verb, inner = ''] = m, a = inner.split(',')
    switch (verb) {
      case 'T': { const [[x, y]] = await spot(a); await down(x, y); await sleep(35); await up(); await sleep(60); return }
      case 'TT': { const [[x, y]] = await spot(a); for (let i = 0; i < 2; i++) { await down(x, y); await sleep(30); await up(); await sleep(70) } return }
      case 'H': { const [[x, y], rest] = await spot(a); await down(x, y); await sleep(+(rest[0] ?? 800)); await up(); return }
      case 'S': return swipe(...a.slice(0, 4).map(Number), +(a[4] ?? 300))
      case 'D': return down(+a[0], +a[1])
      case 'M': return move(+a[0], +a[1])
      case 'U': if (inner) await move(+a[0], +a[1]); return up()
      case 'P': { const [x, y, from, to, ms = 400] = a.map(Number), n = Math.max(3, Math.round(ms / 16)); const two = d => [point(x - d / 2, y, 0), point(x + d / 2, y, 1)]
        await touch('touchStart', two(from)); for (let i = 1; i <= n; i++) { await sleep(ms / n); await touch('touchMove', two(from + (to - from) * i / n)) } return up() }
      case 'DD': for (let i = 0; i < 2; i++) { await touch('touchStart', [point(150, 400, 0), point(260, 400, 1)]); await sleep(40); await up(); await sleep(90) } return
      case 'W': return sleep(+inner * 1000)
      case 'K': for (const c of inner.replace(/\\n/g, '\n')) { if (c === '\n') { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }) } else await send('Input.insertText', { text: c }) } return
      case 'B': return void await evaluate(`window.studioBack ? String(window.studioBack()) : 'no back'`)
      case 'go': return void await evaluate(`location.hash = ${JSON.stringify(inner)}`)
      case 'reload': return load(base + '?' + Date.now())
      case 'hear': { const r = JSON.parse(await core.say(`HEAR ${a[0] || 1}${a[1] ? ' ' + a[1].trim() : ''}`)); return `heard ${r.seconds} s: ${r.rmsDb} dB, peak ${r.peak}` }
      case 'mic': return void await core.say(`MIC ${inner}`)
      case 'file': return void core.choose(inner)
      case 'files': return void core.chooseMany(inner.split('|'))
      case 'send': core.chooseMany(inner.split('|')); return void await evaluate('window.__send()')
      case 'cable': return void await evaluate(`window.__route(${JSON.stringify(await core.say(JSON.stringify({ cmd: 'route.set', name: inner === 'in' ? 'Headphones' : 'Speaker', headphones: inner === 'in', bluetooth: false, latencyMs: 0 })))})`)
      case 'core': return `= ${(await core.say(inner)).slice(0, 1500)}`
      case 'fresh': if (core) for (const f of ['session.json', 'library.json', 'prefs.json', 'shelf.json']) await core.say(JSON.stringify({ cmd: 'file.write', name: f, text: null })); await evaluate('window.studioWipe?.()'); await send('Storage.clearDataForOrigin', { origin: base.slice(0, -1), storageTypes: 'all' }); return load(base + '?' + Date.now())
      case 'slow': return void await send('Emulation.setCPUThrottlingRate', { rate: +inner || 1 })
      case 'fps': {
        await evaluate(`(() => { const m = window.__fps = { gaps: [], taps: new Map, run: true }; let last = performance.now()
          const step = t => { m.gaps.push(t - last); last = t; if (m.run) requestAnimationFrame(step) }; requestAnimationFrame(t => { last = t; requestAnimationFrame(step) })
          m.seen = new PerformanceObserver(l => { for (const e of l.getEntries()) if (/^(touch|pointer)(start|down|up|end)$|^click$/.test(e.name)) { const k = Math.round(e.startTime); m.taps.set(k, Math.max(m.taps.get(k) ?? 0, e.duration)) } }); m.seen.observe({ type: 'event', durationThreshold: 16 }) })()`)
        for (const x of a.slice(1).join(',').split('|').filter(Boolean)) await act(x)
        await sleep(150)
        return evaluate(`(() => { const m = window.__fps; m.run = false; m.seen.disconnect(); const g = m.gaps, t = [...m.taps.values()]
          return ${JSON.stringify(a[0])} + ': ' + g.length + ' frames, ' + g.filter(x => x > 34).length + ' over 33 ms, ' + g.filter(x => x > 100).length + ' over 100 ms, longest ' + Math.round(Math.max(0, ...g)) + ' ms; touch to picture: ' + (t.join(' ') || 'under 16') + ' ms' })()`)
      }
      case 'turn': turned = !turned; await settle(); return void await sleep(250)
      case 'eval': return `= ${JSON.stringify(await evaluate(inner))}`
      case 'tree': return tree(inner || undefined)
      case 'shot': {
        const [n, r] = a.map(s => s.trim()), file = join(out, `${n}.png`); await picture(file)
        if (!r) return `picture ${file}`
        const src = [join(ref, 'behavior', `${r}.png`), join(ref, 'small', `${r}.png`), join(ref, `${r}.png`)].find(existsSync); if (!src) return `no reference ${r}; picture ${file}`
        spawnSync('/opt/homebrew/bin/ffmpeg', ['-loglevel', 'error', '-y', '-i', src, '-i', file, '-filter_complex', '[0]scale=-2:700[a];[1]scale=-2:700[b];[a][b]hstack', join(out, `${n}-vs.png`)])
        return `picture ${join(out, `${n}-vs.png`)} (left: reference, right: ours)`
      }
      case 'film': {
        const [n, ms, ...rest] = a; frames = []
        await send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 268, maxHeight: 583, everyNthFrame: 1 }); await sleep(120)
        const t0 = Date.now(); for (const s of rest.join(',').split('|').filter(Boolean)) await act(s)
        await sleep(Math.max(0, +ms - (Date.now() - t0))); await send('Page.stopScreencast')
        const got = frames; frames = null
        const pick = got.filter((_, i) => got.length <= 24 || i % Math.ceil(got.length / 24) === 0), dir = mkdtempSync(join(tmpdir(), 'film-'))
        pick.forEach(([, d], i) => writeFileSync(join(dir, `${String(i).padStart(3, '0')}.jpg`), Buffer.from(d, 'base64')))
        const file = join(out, `${n}-film.png`)
        spawnSync('/opt/homebrew/bin/ffmpeg', ['-loglevel', 'error', '-y', '-i', join(dir, '%03d.jpg'), '-vf', `scale=134:-1,pad=136:ih+2:1:1:gray,tile=12x${Math.ceil(pick.length / 12)}`, '-frames:v', '1', file])
        rmSync(dir, { recursive: true, force: true })
        return `film ${file}: ${got.length} frames, at ms ${pick.map(([t]) => Math.round((t - got[0][0]) * 1000)).join(' ')}`
      }
    }
    throw new Error(`Unknown action: ${verb}`)
  }

  const quit = () => { core?.kill(); socket.close(); chrome.kill(); files.close(); server.close(); try { unlinkSync(portOf(name)) } catch {} setTimeout(() => { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit(0) }, 400) }
  let queue = Promise.resolve()
  const server = createServer((q, s) => {
    let body = ''
    q.on('data', d => body += d).on('end', () => {
      if (body === 'QUIT') { s.end('bye\n'); return quit() }
      queue = queue.then(async () => {
        const lines = []
        for (const list of JSON.parse(body)) {
          errors = []
          await evaluate(`window.__haptics = []; window.__t0 = performance.now()`)
          // Split at ";" outside brackets.
          const parts = []; let depth = 0, part = ''
          for (const c of list) { if (c === '(') depth++; if (c === ')') depth--; if (c === ';' && !depth) { parts.push(part); part = '' } else part += c }
          parts.push(part)
          try { for (const p of parts.filter(x => x.trim())) { const r = await act(p); if (r) lines.push(r); if (turned) await settle() } } catch (e) { lines.push(`STOPPED: ${e.message}`) }
          await sleep(30)
          const h = await evaluate(`(window.__haptics ?? []).map(([t, k]) => '+' + Math.round(t - window.__t0) + 'ms ' + k).join(' | ')`)
          lines.push(`${list.length > 90 ? list.slice(0, 87) + '...' : list}  ->  vibration: ${h || 'NONE'}${errors.length ? `\n  ERRORS: ${errors.join(' || ')}` : ''}`)
        }
        s.end(lines.join('\n') + '\n')
      }).catch(e => s.end(`FAILED ${e.stack}\n`))
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  writeFileSync(portOf(name), String(server.address().port))
  // Do not stay for ever when nobody uses it.
  let idle = Date.now(); server.on('request', () => { idle = Date.now() }); setInterval(() => { if (Date.now() - idle > 45 * 60_000) quit() }, 60_000)
}
