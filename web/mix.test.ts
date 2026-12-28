// Video Mix with a made-up camera, microphone and clock. From the main folder: node web/mix.test.ts
import { strict as is } from 'node:assert'
import { director, fader, frame, gain, clockText, type Mix } from './mix.ts'

// ---- the slider and the time ----
is.equal(gain(.5), 1, 'the middle is the volume as recorded')
is.ok(Math.abs(fader(.5) - 10 ** (-6 / 40)) < 1e-12, 'the middle is 0 dB of a fader')
is.equal(fader(0), 0); is.equal(fader(1), 1)
is.ok(Math.abs(40 * Math.log10(fader(.25)) + 6 + 6.02) < .01, 'a quarter is half as loud')
is.equal(clockText(180), '3:00'); is.equal(clockText(6.9), '0:06')

// ---- the places ----
const at = (w: number, h: number, t = 24, b = 0) => { const f = frame(w, h, t, b); return [f.picture.y, f.picture.h, f.record, f.pill, f.up].map(Math.round) }
is.deepEqual(at(402, 874), [80, 715, 684, 779, 0], 'the phone of the reference')
is.deepEqual(at(412, 915), [80, 732, 702, 797, 0])
is.deepEqual(at(360, 640), [0, 640, 450, 545, 0], 'a low phone: the buttons stay on the picture')
is.deepEqual(at(402, 874, 62, 34), [70, 715, 674, 769, 38], 'an iPhone with a notch')

// ---- a phone without a phone ----
function phone(o: { camera?: 'granted' | 'denied'; mic?: boolean; seconds?: number; starts?: boolean; slowRecord?: number } = {}) {
  const log: string[] = [], said: unknown[] = [], files = new Set<string>(), sounds = new Set<string>()
  let now = 0, n = 0, film: { path: string; from: number } | null = null, last: any = null, isOpen = false, joinStops: ((e: unknown) => void) | null = null, stopped = false
  const timers: [number, () => void][] = [], wait = (ms: number) => new Promise<void>(r => timers.push([now + ms, r]))
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
  const pass = async (ms: number) => { const end = now + ms; for (;;) { await settle(); const t = timers.filter(t => t[0] <= end).sort((a, b) => a[0] - b[0])[0]; if (!t) break; timers.splice(timers.indexOf(t), 1); now = t[0]; t[1]() } now = end; await settle() }
  const no = (code: string) => Object.assign(new Error(code), { code })
  const cam: any = {
    permission: async () => ({ camera: o.camera ?? 'granted' }),
    open: async () => { isOpen = true; log.push('open'); return { facing: 'front', both: true, flash: false } },
    place: async () => {}, flip: async () => ({ facing: 'back', both: true, flash: true }), flash: async (x: { on: boolean }) => x, mark: async () => ({ nowMs: now }),
    record: async () => { if (film) throw no('busy'); if (o.slowRecord) await wait(o.slowRecord); film = { path: `film${++n}`, from: now + 100 }; files.add(film.path); stopped = false; log.push('film'); return { firstMs: film.from } },
    stop: async ({ discard }: { discard: boolean }) => {
      if (!film && !stopped) throw no('not_open')
      if (film) { last = { path: film.path, seconds: (now - film.from) / 1000, firstMs: film.from, width: 720, height: 1280 }; film = null; stopped = true }
      if (discard) { files.delete(last.path); last = null }
      return { film: last }
    },
    close: async () => { isOpen = false; if (film) { files.delete(film.path); film = null } },
    join: async (x: any) => { log.push(`join ${x.film} ${Math.round(x.cutMs)}`); await new Promise<void>((ok, bad) => { joinStops = bad; wait(500).then(ok) }); const path = `video${++n}`; files.add(path); return { path, seconds: 1 } },
    cancel: async () => { joinStops?.(no('cancelled')) },
    save: async (x: any) => { log.push(`save ${x.path}`) }, share: async (x: any) => { log.push(`share ${x.path}`) },
    drop: async ({ paths }: { paths?: string[] }) => { if (!paths) files.clear(); else paths.forEach(p => files.delete(p)) },
  }
  let began = 0, song: Mix | null = null
  const voice = {
    ready: async () => o.mic ?? true, song: (m: Mix) => { song = m }, play: () => { log.push('play') }, delay: () => 40, leave: () => { log.push('leave') },
    record: async () => { if (o.starts === false) return false; began = now; log.push('record'); return true },
    stop: async (recording: boolean) => { if (!recording) return null; const clip = `take${++n}`; sounds.add(clip); return { clip, seconds: o.seconds ?? (now - began) / 1000, firstMs: began + 5 } },
    render: async () => { sounds.add('mix'); await wait(300); return 'mix' },
    forget: async (l: string[]) => { l.forEach(x => sounds.delete(x)) },
  }
  const d = director(cam, voice, { say: e => { said.push(typeof e === 'string' ? e : (e as any).code ?? (e as Error).message) }, wait })
  return { d, cam, log, said, files, sounds, pass, step: () => d.get().step, song: () => song!, isOpen: () => isOpen, clean: () => { is.deepEqual([...files, ...sounds], [], 'nothing stays on the disk'); is.equal(isOpen, false) } }
}
const ready = async (o = {}) => { const p = phone(o); p.d.open(); await p.pass(0); is.equal(p.step(), 'camera'); return p }
const taken = async (o = {}, seconds = 4) => { const p = await ready(o); p.d.record(); await p.pass(3000); is.equal(p.step(), 'record'); await p.pass(seconds * 1000); p.d.stop(); await p.pass(0); return p }

{ // permissions
  const a = phone({ camera: 'denied' }); a.d.open(); await a.pass(0); is.equal(a.step(), 'denied'); is.equal(a.isOpen(), false)
  await a.d.again(); is.equal(a.step(), 'denied', 'still not allowed in the settings')
  const b = phone({ mic: false }); b.d.open(); await b.pass(0); is.equal(b.step(), 'deaf')
}
{ // the countdown, and a tap that stops it
  const p = await ready(); p.d.record(); await p.pass(1500)
  is.deepEqual([p.step(), p.d.get().count], ['count', 2])
  p.d.cancel(); await p.pass(5000)
  is.equal(p.step(), 'camera'); is.equal(p.log.includes('record'), false); is.equal(p.files.size, 0, 'the film of the countdown is gone')
  // At once again, while the last film still starts.
  const q = await ready({ slowRecord: 700 }); q.d.record(); await q.pass(100); q.d.cancel(); q.d.record(); await q.pass(6000)
  is.equal(q.step(), 'record'); is.equal(q.files.size, 1); is.deepEqual(q.said, [])
  await q.d.close(); await q.pass(0); q.clean()
}
{ // a take, other volumes, two videos, the way back
  const p = await taken()
  is.equal(p.step(), 'edit'); is.equal(p.isOpen(), false)
  is.equal(Math.round(p.d.get().cutMs), 2905, 'the film began 2.9 s before the sound')
  p.d.make('save'); await p.pass(2000)
  p.d.make('share'); await p.pass(2000)
  is.equal(p.log.filter(l => l.startsWith('join')).length, 1, 'nothing changed: the same video')
  p.d.volume({ video: .2, track: .5 }); is.equal(p.song().volume.video, .2)
  p.d.make('share'); await p.pass(2000)
  is.equal(p.log.filter(l => l.startsWith('join')).length, 2, 'a new volume makes a new video')
  is.equal(p.files.size, 2, 'the film and the newest video'); is.equal(p.sounds.has('mix'), false)
  // Cancel in the middle.
  p.d.preset('Soul'); p.d.make('save'); await p.pass(400); is.equal(p.step(), 'making'); p.d.cancel(); is.equal(p.step(), 'edit'); await p.pass(2000)
  is.equal(p.log.filter(l => l.startsWith('save')).length, 1); is.equal(p.files.size, 1); is.deepEqual(p.said, [])
  p.d.discard(); await p.pass(0)
  is.equal(p.step(), 'camera'); is.equal(p.files.size + p.sounds.size, 0); is.equal(p.d.get().preset, 'Soul', 'the effect stays for the next try')
  await p.d.close(); p.clean()
}
{ // under one second, the limit, a microphone that does not start
  const p = await taken({}, .6); is.equal(p.step(), 'camera'); is.deepEqual(p.said, ['take_short']); is.equal(p.files.size + p.sounds.size, 0)
  const q = await ready(); q.d.record(); await q.pass(3000)
  q.d.time(42.7); is.equal(q.d.get().time, 42); await q.pass(180_000); q.d.time(180.02); await q.pass(0)
  is.equal(q.step(), 'edit'); is.ok(q.d.get().take!.seconds <= 180)
  const r = await ready({ starts: false }); r.d.record(); await r.pass(4000); is.equal(r.step(), 'camera'); is.equal(r.files.size, 0)
}
{ // a call, the background, a camera that goes away
  const p = await ready(); p.d.record(); await p.pass(6000); p.d.quiet(); await p.pass(0); is.equal(p.step(), 'edit', 'the part before the call stays')
  const q = await ready(); q.d.record(); await q.pass(6000); q.d.ended('disk'); q.d.quiet(); await q.pass(0); is.equal(q.step(), 'edit'); is.deepEqual(q.said, ['disk_full'])
  const r = await ready(); r.d.record(); await r.pass(1500); r.d.ended('camera'); await r.pass(4000); is.equal(r.step(), 'camera'); is.equal(r.log.includes('record'), false)
}
{ // the track: another one takes its place, a fault keeps the old one
  const p = await ready(), load = (clip: string) => async () => { p.sounds.add(clip); return { name: clip, clip, seconds: 9, from: 0 } }
  await p.d.add(load('one')); await p.d.add(load('two')); await p.pass(0)
  is.equal(p.song().track!.clip, 'two'); is.deepEqual([...p.sounds], ['two'])
  await p.d.add(async () => { throw new Error('decode_failed') }); await p.d.add(async () => null)
  is.equal(p.d.get().track!.clip, 'two'); is.deepEqual(p.said, ['decode_failed']); is.equal(p.d.get().adding, null)
  p.d.removeTrack(); await p.pass(0); is.equal(p.sounds.size, 0)
  // The page closes while a track loads.
  let done = () => {}; p.d.add(() => new Promise(r => { done = () => { p.sounds.add('late'); r({ name: 'late', clip: 'late', seconds: 1, from: 0 }) } })); await p.pass(0)
  await p.d.close(); done(); await p.pass(0); p.clean()
}
// The X, or the end of the app page, at each moment: nothing stays, and the Studio gets its song back.
for (const ms of [0, 50, 900, 2999, 3000, 3500, 9000]) {
  const p = await ready({ slowRecord: ms === 900 ? 1500 : 0 }); await p.d.add(async () => { p.sounds.add('song'); return { name: 's', clip: 'song', seconds: 9, from: 0 } })
  if (ms) p.d.record(); await p.pass(ms); p.d.close(); await p.pass(9000)
  p.clean(); is.equal(p.step(), 'closed'); is.equal(p.log.filter(l => l === 'leave').length, 1)
}
for (const ms of [0, 100, 400, 700, 3000]) { const p = await taken(); p.d.make('save'); await p.pass(ms); p.d.close(); await p.pass(9000); p.clean() }
console.log('video mix ok')
