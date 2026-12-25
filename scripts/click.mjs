// node scripts/click.mjs NAME...   (run `npm run build` first)
// Clicks every button of each #/ref/NAME state once. Reports crashes, blank screens, dead buttons and unbuilt targets.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url)), ref = join(root, '../ref'), out = join(root, '../compare'), dist = process.env.DIST ? resolve(process.env.DIST) : join(root, 'dist')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const names = process.argv.slice(2)
if (!names.length || !existsSync(join(dist, 'index.html'))) { console.error('usage: npm run build && node scripts/click.mjs NAME...'); process.exit(1) }
mkdirSync(out, { recursive: true })

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }
const server = createServer((q, s) => {
  const path = join(dist, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html'))
  if (!path.startsWith(dist) || !existsSync(path)) return s.writeHead(404).end()
  s.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path))
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/`

const profile = mkdtempSync(join(tmpdir(), 'compare-'))
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const portFile = join(profile, 'DevToolsActivePort')
for (let i = 0; i < 100 && !(existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n')); i++) await sleep(100)
const port = readFileSync(portFile, 'utf8').split('\n')[0]
const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise(r => socket.addEventListener('open', r, { once: true }))
let id = 0
const waiting = new Map(), errors = []
socket.addEventListener('message', e => {
  const m = JSON.parse(e.data)
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description)
  waiting.get(m.id)?.(m); waiting.delete(m.id)
})
const send = (method, params = {}) => new Promise((res, rej) => { waiting.set(++id, m => m.error ? rej(new Error(m.error.message)) : res(m.result)); socket.send(JSON.stringify({ id, method, params })) })
const evaluate = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
const size = (width, height, deviceScaleFactor, mobile = true) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile })
const shot = async () => (await send('Page.captureScreenshot', { format: 'png' })).data
await send('Runtime.enable'); await send('Page.enable')


await size(402, 874, 1)
const ready = async () => { for (let i = 0; i < 60; i++) { if (await evaluate(`!!document.querySelector('.app')`)) return; await sleep(20) } }
let run = 0
const load = async name => { await send('Page.navigate', { url: `${base}?${++run}#/ref/${name}` }); await sleep(30); await ready() }
let clicks = 0, bad = 0
const dead = new Map(), unbuilt = new Map()
const note = (map, label, name) => map.set(label, [...(map.get(label) ?? []), name])
for (const name of names) {
  await load(name)
  const count = await evaluate(`document.querySelectorAll('button').length`)
  for (let i = 0; i < count; i++) {
    if (i) await load(name)
    const before = errors.length
    const r = await evaluate(`(async () => {
      const b = document.querySelectorAll('button')[${i}]; if (!b || b.disabled) return { skip: 1 }
      const label = (b.getAttribute('aria-label') || b.textContent || '?').trim().slice(0, 30)
      const q = b.getBoundingClientRect(), x = q.x + q.width / 2, y = q.y + q.height / 2
      if (!q.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { skip: 1 }
      const top = document.elementFromPoint(x, y); if (!top || !(b.contains(top) || top.contains(b) && 0)) return { skip: 1 }
      const html = () => document.getElementById('root').innerHTML
      const a = html(); b.click(); await new Promise(r => setTimeout(r, 60))
      return { label, same: a === html(), blank: !document.querySelector('.app') || !document.getElementById('root').textContent.trim(), unbuilt: document.body.textContent.includes('not built yet') }
    })()`)
    if (!r || r.skip) continue
    clicks++
    if (errors.length > before || r.blank) { bad++; console.log(`CRASH ${name} > ${r.label}: ${String(errors.at(-1)).split('\n')[0]}`) }
    if (r.same) note(dead, r.label, name)
    if (r.unbuilt) note(unbuilt, r.label, name)
  }
}
const list = m => [...m].map(([k, v]) => `${k} (${[...new Set(v)].slice(0, 3).join(', ')})`).join(' | ')
console.log(`clicks ${clicks}, crashes ${bad}\nDEAD: ${list(dead)}\nUNBUILT: ${list(unbuilt)}`)
socket.close(); chrome.kill(); server.close()
await sleep(300)
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
