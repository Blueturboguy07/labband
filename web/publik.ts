// Sign in with publik and usage counting: publikhq.com/sdk/publik.rn.md for a Capacitor app.
// The app calls ensureSignedIn() before its first screen. The sign-in page opens inside the app.
// Nothing of a song goes to publik: only the sign-in, "the app was opened", and a bug report that the person writes and sends.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { t } from './lang'

export const APP_SLUG = "labband"
export const APP_VERSION = "0.1.39"
declare const __PUBLIK_APP_TOKEN__: string
const APP_TOKEN = __PUBLIK_APP_TOKEN__
const ORIGIN = 'https://publikhq.com'
const OS = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'
const UNREACHABLE = 'publik is not reachable. Check your connection.'
const NO_LINK = 'publik did not send a sign-in link for this phone. Tap Sign in with publik to try again.'

/** The values are in the Keychain of the iPhone, and in a private file without backup on Android. */
const phone = registerPlugin<{
  read(o: { name: string }): Promise<{ value: string | null } | undefined>
  write(o: { name: string; value: string | null }): Promise<void>
  signIn(o: { url: string; close: string }): Promise<{ done: boolean }>
  about(): Promise<{ name: string }>
}>('Publik')

export interface Screen { text: string; note: string | null; button: 'Sign in with publik' | 'Retry' }
/** Draws a screen and answers when the person taps its button. */
export type Show = (screen: Screen) => Promise<void>
interface Stored { key: string; installId: string; embedUrl: string | null; claimed: boolean }
type Json = Record<string, any>

const INSTALL = 'install', COUNTER = 'counter', COUNT_USE = 'count-use'
/** null = there is no value. The iPhone up to 0.1.21 then answered nothing at all. */
const get = (name: string) => phone.read({ name }).then(r => r?.value ?? null).catch(() => null)
const set = (name: string, value: string | null) => phone.write({ name, value })

async function load(): Promise<Stored | null> {
  try { const s = JSON.parse(await get(INSTALL) ?? 'null') as Stored | null; return s?.key?.startsWith('pk_') ? s : null } catch { return null }
}
const save = (s: Stored) => set(INSTALL, JSON.stringify(s))

class Unreachable extends Error {}
/** The page and publik have different origins, so the request goes through the phone. */
async function call(method: 'GET' | 'POST', path: string, key?: string, data?: Json) {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' }
  if (key) headers.authorization = `Bearer ${key}`
  const r = await CapacitorHttp.request({ method, url: ORIGIN + path, headers, data, connectTimeout: 15_000, readTimeout: 15_000 }).catch(() => { throw new Unreachable(UNREACHABLE) })
  let body = r.data
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = null } }
  // A page that is not publik's answer (the login page of a Wi-Fi network) never signs the phone out.
  if (r.status === 408 || r.status === 429 || r.status >= 500 || !body || typeof body !== 'object') throw new Unreachable(r.status === 429 ? 'publik is busy. Try again later.' : UNREACHABLE)
  return { status: r.status, body: body as Json }
}
const embedOf = (b: Json): string | null => {
  const url = b.embed_url ?? (typeof b.claim_url === 'string' ? b.claim_url.replace('/claim/', '/embed/claim/') : null)
  return typeof url === 'string' && url.startsWith(`${ORIGIN}/embed/claim/`) && !/[\s\\]/.test(url) ? url : null
}

async function provision(): Promise<Stored> {
  if (!APP_TOKEN.startsWith('pat_')) throw new Error('This build has no publik app token. Ask the developer for a new build.')
  for (let attempt = 0; attempt < 2; attempt++) {
    const installId = crypto.randomUUID()
    const { status, body } = await call('POST', '/api/v1/installs', undefined, {
      app_token: APP_TOKEN, app_slug: APP_SLUG, app_version: APP_VERSION, os: OS,
      device_name: OS === 'ios' ? 'iPhone' : 'Android phone', install_id: installId, disclosure_version: 1, dialects: ['chat_completions'],
    })
    if (status === 201 && typeof body.key === 'string') {
      const s: Stored = { key: body.key, installId: body.install_id ?? installId, embedUrl: embedOf(body), claimed: body.claim_state === 'claimed' }
      await save(s)
      return s
    }
    if (status === 200 || body.error?.type === 'install_revoked') continue
    throw new Error(status === 401 ? 'This app token is not valid. Ask the developer for a new build.' : body.error?.message ?? `publik could not set up this phone (${status}).`)
  }
  throw new Unreachable(UNREACHABLE)
}

const refuses = (status: number, body: Json) => (status === 401 || status === 403) && !!body.error
/** A phone that signed in before waits only this long (ms) for publik. With a weak connection the app showed the waiting circle for up to some minutes. */
const PATIENCE = 2_000
const inTime = (asked: Promise<unknown>) => new Promise<boolean>(r => { setTimeout(r, PATIENCE, false); asked.then(() => r(true), () => r(true)) })
/** The app is open and the answer comes now. When the sign-in does not count any more, the next start asks for it. */
function later(s: Stored, asked: ReturnType<typeof call>) {
  asked.then(async ({ status, body }) => {
    // The person signed out, or signed in again.
    if ((await load())?.key !== s.key) return
    if (refuses(status, body)) await set(INSTALL, null)
    else if (status === 200 && typeof body.claim_state === 'string' && body.claim_state !== 'claimed') await save({ ...s, claimed: false })
  }).catch(() => {})
}

/** Ends when the person is signed in. A phone that signed in before also opens without a connection. */
export async function ensureSignedIn(show: Show): Promise<void> {
  let note: string | null = null, refused = 0
  for (;;) {
    let s = await load()
    try {
      s ??= await provision()
      const asked = call('GET', '/api/v1/wallet', s.key)
      if (s.claimed && !await inTime(asked)) { later(s, asked); return startTelemetry() }
      const { status, body } = await asked
      if (refuses(status, body)) {
        await set(INSTALL, null)
        if (++refused < 2) continue
        refused = 0
      }
      if (status !== 200 || typeof body.claim_state !== 'string') throw new Error(body.error?.message ?? UNREACHABLE)
      const claimed = body.claim_state === 'claimed'
      if (s.claimed !== claimed) await save(s = { ...s, claimed })
      if (claimed) return startTelemetry()
      await show({ text: 'This app uses your publik account. Tap Sign in with publik and sign in here. No browser opens.', note, button: 'Sign in with publik' })
      const url = embedOf(body) ?? s.embedUrl
      note = url ? null : NO_LINK
      if (url) await phone.signIn({ url, close: t('Close') }).catch(() => {})
    } catch (e) {
      if (e instanceof Unreachable && s?.claimed) return startTelemetry()
      await show({ text: e instanceof Error ? e.message : UNREACHABLE, note: null, button: 'Retry' })
    }
  }
}

/** The sign-in of this phone. publik tells no name of the account that is always there, and a new sign-in gets a new one. null = nobody, or a browser. */
export const signInName = async () => (await load())?.installId ?? null

/** Forgets the sign-in of this phone. The songs stay. */
export async function signOut() { clearInterval(timer); await set(INSTALL, null) }

/** The newest version that publik has for this phone, as "0.1.9". The answer is the same for everybody, so no key goes with it. */
export async function newestVersion(): Promise<string | null> {
  const { body } = await call('GET', `/api/iris/apps?platform=${OS}`)
  const tag = (body.apps as Json[] | undefined)?.find(a => a.slug === APP_SLUG)?.latestReleaseTag
  return typeof tag === 'string' ? /\d+(\.\d+)+/.exec(tag)?.[0] ?? null : null
}

// ---- bug reports ----
/** The version of the app, the phone and its system, and the size of the page. */
export const aboutPhone = async () => `LabBand ${APP_VERSION} on ${await phone.about().then(r => r.name, () => OS)}, ${innerWidth} x ${innerHeight}`

/** Sends a report to the people who build LabBand. publik writes to `email` when the bug is fixed. The pictures are JPEG in base64. */
export async function sendReport(description: string, email: string, pictures: string[]) {
  const text = (key: string, value: string) => ({ type: 'string', key, value })
  const data = [text('appSlug', APP_SLUG), text('surface', 'in_app'), text('appVersion', APP_VERSION), text('platform', OS), text('description', description), ...email ? [text('email', email)] : [],
    ...pictures.map((value, i) => ({ type: 'base64File', key: 'screenshots', value, fileName: `screenshot-${i + 1}.jpg`, contentType: 'image/jpeg' }))]
  const key = (await load())?.key
  const headers = { ...key ? { authorization: `Bearer ${key}` } : {}, 'content-type': `multipart/form-data; boundary=labband-${crypto.randomUUID()}`, accept: 'application/json', 'user-agent': navigator.userAgent }
  const r = await CapacitorHttp.request({ method: 'POST', url: `${ORIGIN}/api/report`, headers, data, dataType: 'formData', connectTimeout: 30_000, readTimeout: 60_000 }).catch(() => { throw new Unreachable(UNREACHABLE) })
  let body = r.data
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = null } }
  if (body?.ok !== true) throw new Error(typeof body?.error === 'string' && body.error.includes(' ') ? body.error : UNREACHABLE)
}

// ---- usage counting ----
let timer = 0
export const countsUse = async () => await get(COUNT_USE) !== '0'
export const setCountsUse = (on: boolean) => set(COUNT_USE, on ? null : '0')

async function sendEvent(event: 'app_opened' | 'active_session') {
  if (!await countsUse()) return
  let id = await get(COUNTER)
  if (!id) await set(COUNTER, id = crypto.randomUUID())
  await call('POST', '/api/v1/telemetry', (await load())?.key, { v: 1, app: APP_SLUG, install_id: id, event, app_version: APP_VERSION, os: OS })
}
function startTelemetry() {
  sendEvent('app_opened').catch(() => {})
  timer = window.setInterval(() => { if (!document.hidden) sendEvent('active_session').catch(() => {}) }, 1_800_000)
}
