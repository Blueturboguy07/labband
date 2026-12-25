// node scripts/compare.mjs NAME...   (run `npm run build` first)
// Makes ../compare/NAME.png (reference | ours) and prints position differences in CSS px.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url)), ref = join(root, '../ref'), out = join(root, '../compare'), dist = process.env.DIST ? resolve(process.env.DIST) : join(root, 'dist')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const names = process.argv.slice(2)
if (!names.length || !existsSync(join(dist, 'index.html'))) { console.error('usage: npm run build && node scripts/compare.mjs NAME...'); process.exit(1) }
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

const decode = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const norm = s => decode(s).replace(/™/g, '').replace(/\s+/g, ' ').trim()
function elements(name) {
  const file = join(ref, `${name}.xml`)
  if (!existsSync(file)) return []
  return [...readFileSync(file, 'utf8').matchAll(/<node [^>]*?>/g)].flatMap(([node]) => {
    const a = k => node.match(new RegExp(` ${k}="([^"]*)"`))?.[1] ?? ''
    const [x0, y0, x1, y1] = a('bounds').match(/-?\d+/g).map(n => n / 3)
    const label = norm(a('text') || a('content-desc'))
    return label && x1 > x0 && y1 > y0 ? [{ label, x: x0, y: y0, w: x1 - x0, h: y1 - y0 }] : []
  })
}
const DOM = `[...document.querySelectorAll('#root *')].flatMap(e => {
  let { left: x0, top: y0, right: x1, bottom: y1 } = e.getBoundingClientRect()
  for (let p = e.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflow !== 'visible') { const c = p.getBoundingClientRect(); x0 = Math.max(x0, c.left); y0 = Math.max(y0, c.top); x1 = Math.min(x1, c.right); y1 = Math.min(y1, c.bottom) }
  x0 = Math.max(x0, 0); y0 = Math.max(y0, 0); x1 = Math.min(x1, innerWidth); y1 = Math.min(y1, innerHeight)
  if (x1 <= x0 || y1 <= y0) return []
  return [e.getAttribute('aria-label'), e.tagName === 'INPUT' ? e.value : e.closest('svg') ? '' : e.textContent].filter(Boolean).map(t => ({ label: t.replace(/™/g, '').replace(/\\s+/g, ' ').trim(), x: x0, y: y0, w: x1 - x0, h: y1 - y0 }))
})`

const totals = []
for (const name of names) {
  await size(402, 874, 3)
  await send('Page.navigate', { url: `${base}?${name}#/ref/${name}` })
  for (let i = 0; i < 50; i++) { await sleep(100); if (await evaluate(`!!document.querySelector('.app')`)) break }
  await evaluate('document.fonts.ready.then(() => 1)'); await sleep(250)
  const ours = await shot(), dom = await evaluate(DOM)
  const used = new Set(), rows = [], missing = []
  // Give the closest pairs first: a capture can hold two elements with one label (one hidden under a panel).
  const refs = elements(name).filter(r => r.y + r.h > 24) // the status bar is not ours
  const pairs = refs.flatMap((r, j) => dom.flatMap((d, i) => d.label === r.label ? [[Math.abs(d.x - r.x) + Math.abs(d.y - r.y) + Math.abs(d.w - r.w) + Math.abs(d.h - r.h), j, i]] : [])).sort((a, b) => a[0] - b[0])
  const done = new Set()
  for (const [, j, i] of pairs) {
    if (done.has(j) || used.has(i)) continue
    done.add(j); used.add(i)
    const r = refs[j], d = dom[i], diff = [d.x - r.x, d.y - r.y, d.w - r.w, d.h - r.h].map(Math.round)
    rows.push({ label: r.label, diff, pos: Math.max(Math.abs(diff[0]), Math.abs(diff[1])), all: Math.max(...diff.map(Math.abs)) })
  }
  missing.push(...refs.filter((_, j) => !done.has(j)).map(r => r.label))
  const median = k => rows.map(r => r[k]).sort((a, b) => a - b)[rows.length >> 1] ?? '-'
  const worst = k => rows.length ? Math.max(...rows.map(r => r[k])) : '-'
  const summary = `${name}: matched ${rows.length}, position median ${median('pos')} worst ${worst('pos')}, with size median ${median('all')} worst ${worst('all')}, missing ${missing.length}`
  totals.push(summary)
  console.log(`\n== ${summary}`)
  for (const r of rows.filter(r => r.all > 2)) console.log(`  ${r.label.slice(0, 34).padEnd(34)} dx ${r.diff[0]} dy ${r.diff[1]} dw ${r.diff[2]} dh ${r.diff[3]}`)
  if (missing.length) console.log(`  missing: ${missing.map(m => m.slice(0, 30)).join(' | ')}`)

  const png = existsSync(join(ref, `${name}.png`)) ? readFileSync(join(ref, `${name}.png`)).toString('base64') : ''
  await size(812, 874, 1, false)
  await send('Page.navigate', { url: 'about:blank' })
  await evaluate(`document.body.style.cssText='margin:0;display:flex;gap:8px;background:#f0f';document.body.innerHTML=['${png}','${ours}'].map(d=>'<img width=402 height=874 src="data:image/png;base64,'+d+'">').join('');Promise.all([...document.images].map(i=>i.decode().catch(()=>0))).then(()=>1)`)
  writeFileSync(join(out, `${name}.png`), Buffer.from(await shot(), 'base64'))
}
console.log(`\n${totals.join('\n')}`)
if (errors.length) console.log(`PAGE ERRORS:\n${[...new Set(errors)].join('\n')}`)
socket.close(); chrome.kill(); server.close()
await sleep(500)
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
