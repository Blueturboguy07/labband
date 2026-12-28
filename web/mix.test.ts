// Video Mix with a made-up camera, microphone and clock. From the main folder: node web/mix.test.ts
import { strict as is } from 'node:assert'
import { director, fader, frame, gain, clockText, latest, type Mix } from './mix.ts'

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

is.deepEqual([frame(402, 874, 24, 24), frame(402, 874, 62, 34), frame(393, 852, 59, 34), frame(360, 740, 24, 48)].map(f => f.bare), [true, false, false, false], 'Close has a circle where it stands on the camera picture: a white cross is not visible on a white wall')
{ const f = frame(1180, 820, 24, 20); is.deepEqual([f.picture.x, f.picture.w, f.picture.h].map(Math.round), [359, 461, 820], 'a tablet on its side: the whole film in the middle') }

// ---- a phone without a phone ----
function phone(o: { camera?: 'granted' | 'denied'; mic?: boolean; seconds?: number; starts?: boolean; slowRecord?: number; pick?: any; bring?: string; /** `drop` without paths leaves these files (`brought`). */ kept?: string[] } = {}) {
  const log: string[] = [], said: unknown[] = [], files = new Set<string>(), sounds = new Set<string>()
  let now = 0, n = 0, film: { path: string; from: number } | null = null, last: any = null, isOpen = false, joinStops: ((e: unknown) => void) | null = null, stopped = false
  const timers: [number, () => void][] = [], wait = (ms: number) => new Promise<void>(r => timers.push([now + ms, r]))
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
  const pass = async (ms: number) => { const end = now + ms; for (;;) { await settle(); const t = timers.filter(t => t[0] <= end).sort((a, b) => a[0] - b[0])[0]; if (!t) break; timers.splice(timers.indexOf(t), 1); now = t[0]; t[1]() } now = end; await settle() }
  const no = (code: string) => Object.assign(new Error(code), { code })
  const cam: any = {
    permission: async () => { log.push('ask'); return { camera: o.camera ?? 'granted' } },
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
    pickFilm: async (x: any) => {
      if (!o.pick) return { cancelled: true }
      d.picked(); d.progress(.5)
      await new Promise<void>((ok, bad) => { joinStops = bad; wait(1000).then(ok) })
      if (o.pick.code) throw no(o.pick.code)
      const film = { path: `film${++n}`, seconds: Math.min(x.maxSeconds, o.pick.seconds), firstMs: null, width: 1280, height: 720 }, sound = o.pick.silent ? null : { path: `raw${n}`, rate: 44100, channels: 2 }
      files.add(film.path); if (sound) files.add(sound.path)
      return { film, sound, name: 'beach', cut: o.pick.seconds > x.maxSeconds }
    },
    join: async (x: any) => { log.push(`join ${x.film} ${Math.round(x.cutMs)}${x.overlays ? ' + ' + x.overlays[0].png : ''}`); await new Promise<void>((ok, bad) => { joinStops = bad; wait(500).then(ok) }); const path = `video${++n}`; files.add(path); return { path, seconds: 1 } },
    cancel: async () => { joinStops?.(no('cancelled')) },
    save: async (x: any) => { log.push(`save ${x.path}`) }, share: async (x: any) => { log.push(`share ${x.path}`) },
    drop: async ({ paths }: { paths?: string[] }) => { if (!paths) files.forEach(f => o.kept?.includes(f) || files.delete(f)); else paths.forEach(p => files.delete(p)) },
  }
  let began = 0, song: Mix | null = null
  const voice = {
    ready: async () => o.mic ?? true, song: (m: Mix) => { song = m }, play: () => { log.push('play') }, delay: () => 40, leave: () => { log.push('leave') },
    record: async () => { if (o.starts === false) return false; began = now; log.push('record'); return true },
    stop: async (recording: boolean) => { if (!recording) { log.push('silent'); return null } const clip = `take${++n}`; sounds.add(clip); return { clip, seconds: o.seconds ?? (now - began) / 1000, firstMs: began + 5 } },
    render: async () => { sounds.add('mix'); await wait(300); return 'mix' },
    bring: async (s: any) => { is.ok(files.has(s.path)); if (o.bring) throw no(o.bring); const clip = `file${++n}`; sounds.add(clip); return { clip } },
    forget: async (l: string[]) => { l.forEach(x => sounds.delete(x)) },
  }
  const d = director(cam, voice, { say: e => { said.push(typeof e === 'string' ? e : (e as any).code ?? (e as Error).message) }, wait, overlays: async m => [{ png: m.items.map(i => i.id).join(), x: .5, y: .5, w: 1, h: 1 }] })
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
// The person goes to another app and comes back, as the page tells it: the take stays, and the film never plays in the back.
const other = async (p: Awaited<ReturnType<typeof ready>>, away = 5000) => { p.d.away(true); const n = p.log.length; await p.pass(away); is.equal(p.log.slice(n).includes('play'), false, 'no sound in the back'); p.d.away(false); p.d.again(); await p.pass(3000) }
{
  const p = await taken(); await other(p); is.equal(p.step(), 'edit', 'Home and back'); is.equal(p.files.size + p.sounds.size, 2); is.equal(p.log.filter(l => l === 'play').length, 2, 'and it plays again')
  p.d.make('share'); await p.pass(2000); await other(p); is.equal(p.step(), 'edit', 'Share and back'); is.equal(p.files.size, 2, 'the film and the video')
  // The file window of the phone lies over the page while a track loads.
  await p.d.add(async () => { await other(p); p.sounds.add('song'); return { name: 's', clip: 'song', seconds: 9, from: 0 } })
  is.equal(p.step(), 'edit', 'Add Track and back'); is.equal(p.song().track!.clip, 'song'); is.equal(p.log.at(-1), 'play'); is.equal(p.log.filter(l => l === 'open').length, 1, 'the camera stays closed')
  p.d.make('save'); await p.pass(200); await other(p); is.equal(p.step(), 'edit', 'a video that is made in the back'); await p.d.close(); p.clean()
  // The same window on the camera page: the camera of the phone opens again by itself.
  const c = await ready(); await c.d.add(async () => { await other(c); return null }); is.equal(c.step(), 'camera'); is.equal(c.d.get().adding, null)
  // A take that ends in the back.
  const q = await ready(); q.d.record(); await q.pass(8000); q.d.away(true); q.d.ended('background'); q.d.quiet(); await q.pass(3000); is.equal(q.step(), 'edit'); is.equal(q.log.includes('play'), false)
  q.d.away(false); q.d.again(); await q.pass(100); is.equal(q.step(), 'edit'); is.equal(q.log.at(-1), 'play')
  // The camera was forbidden, and the person allows it in the settings.
  const o = { camera: 'denied' as 'denied' | 'granted' }, s = phone(o); s.d.open(); await s.pass(0); is.equal(s.step(), 'denied'); o.camera = 'granted'; await other(s); is.equal(s.step(), 'camera')
}
{ // the phone stops the sound on the edit page: it starts again, once a second at most, and not in the back or while a track loads
  const p = await taken(), plays = () => p.log.filter(l => l === 'play').length
  await p.pass(3000); p.d.quiet(); await p.pass(0); is.equal(plays(), 2)
  for (let i = 0; i < 90; i++) { p.d.quiet(); await p.pass(33) } is.ok(plays() >= 4 && plays() <= 5, `${plays()} starts in 3 s`)
  await p.pass(3000); const n = plays(); p.d.away(true); p.d.quiet(); await p.pass(3000); is.equal(plays(), n)
  p.d.away(false); is.equal(plays(), n + 1); p.d.discard(); p.d.quiet(); await p.pass(3000); is.equal(plays(), n + 1, 'the camera page is silent')
}
{ // a film of the phone: straight to the edit page, with its sound, and longer than 3:00
  const p = await ready({ pick: { seconds: 400 } }); p.d.bring(); await p.pass(500)
  is.deepEqual([p.step(), p.d.get().importing, p.d.get().adding], ['camera', 'work', .5]); await other(p, 100); await p.pass(1000)
  is.equal(p.step(), 'edit'); is.equal(p.isOpen(), false); is.deepEqual(p.said, ['film_cut'])
  is.deepEqual([p.d.get().take!.seconds, p.d.get().cutMs, p.d.get().adding, p.d.get().importing], [180, 0, null, null]); is.equal(p.log.at(-1), 'play'); is.deepEqual([...p.files].map(f => f.slice(0, 4)), ['film'], 'the raw sound is gone'); is.equal(p.sounds.size, 1)
  p.d.make('save'); await p.pass(2000); is.ok(p.log.some(l => /^join film\d+ 0$/.test(l)), 'no picture on it: no overlay')
  // A sticker makes a new video, and the next film has none.
  p.d.items([{ id: 7, kind: 'sticker', name: 'Star', x: .5, y: .5, size: .3, turn: 0 }]); p.d.make('save'); await p.pass(2000); is.ok(p.log.some(l => /^join film\d+ 0 \+ 7$/.test(l))); is.equal(p.files.size, 2)
  p.d.discard(); await p.pass(0); is.equal(p.step(), 'camera'); is.equal(p.files.size + p.sounds.size, 0, 'the film and its sound are gone'); is.deepEqual(p.d.get().items, []); await p.d.close(); p.clean()
}
{ // no sound, too short, a file that does not open, a closed picker, Cancel, a full phone
  const p = await ready({ pick: { seconds: 5, silent: true } }); p.d.bring(); await p.pass(1500); is.equal(p.step(), 'edit'); is.deepEqual(p.d.get().take, { clip: null, seconds: 5 }); p.d.make('share'); await p.pass(2000); is.equal(p.log.at(-2)!.startsWith('share'), true); await p.d.close(); p.clean()
  for (const [o, said] of [[{ pick: { seconds: .4 } }, ['film_short']], [{ pick: { code: 'film_unread' } }, ['film_unread']], [{}, []], [{ pick: { seconds: 5 }, bring: 'disk_full' }, ['disk_full']]] as const) {
    const q = await ready(o); q.d.bring(); await q.pass(1500); is.equal(q.step(), 'camera'); is.deepEqual(q.said, said); is.deepEqual([q.d.get().adding, q.d.get().importing], [null, null]); is.equal(q.files.size + q.sounds.size, 0); is.equal(q.isOpen(), true); await q.d.close(); q.clean()
  }
  const c = await ready({ pick: { seconds: 5 } }); c.d.bring(); await c.pass(300); c.d.cancel(); await c.pass(2000); is.equal(c.step(), 'camera'); is.deepEqual(c.said, []); is.equal(c.files.size, 0)
  for (const ms of [0, 300, 1000, 1500]) { const x = await ready({ pick: { seconds: 5 } }); x.d.bring(); await x.pass(ms); x.d.close(); await x.pass(3000); x.clean() }
}
{ // Android closed LabBand behind the photo picker. The film comes to the new page, and only its path deletes it.
  const kept = ['late.mp4', 'late.f32'], late = (seconds: number, o: any = {}, cut = false) => {
    const p = phone({ kept, ...o }); kept.forEach(f => p.files.add(f))
    return { ...p, film: { film: { path: 'late.mp4', seconds, firstMs: null, width: 640, height: 360 }, sound: { path: 'late.f32', rate: 48000, channels: 2 }, name: 'beach', cut } }
  }
  const p = late(180, {}, true); p.d.open(p.film); await p.pass(0)
  is.equal(p.step(), 'edit'); is.deepEqual(p.log, ['play'], 'no question and no camera before the edit page'); is.deepEqual([p.d.get().take!.seconds, p.d.get().cutMs, p.d.get().adding, p.d.get().importing], [180, 0, null, null])
  is.deepEqual([...p.files], ['late.mp4'], 'the raw sound is gone'); is.equal(p.sounds.size, 1); is.deepEqual(p.said, ['film_cut'])
  // Android takes back a "only this time" when it closes the app: after Discard the page asks for the camera again.
  p.d.discard(); await p.pass(0); is.equal(p.step(), 'camera'); is.equal(p.log.includes('ask'), true); is.equal(p.files.size + p.sounds.size, 0, 'Discard deletes the film by its path'); await p.d.close(); p.clean()
  const no = late(5, { camera: 'denied' }); no.d.open(no.film); await no.pass(0); is.equal(no.step(), 'edit'); no.d.discard(); await no.pass(0); is.equal(no.step(), 'denied'); await no.d.close(); no.clean()
  // The same rules as for the picker: then the camera page opens.
  for (const [seconds, o, said] of [[.4, {}, ['film_short']], [5, { bring: 'disk_full' }, ['disk_full']]] as const) { const q = late(seconds, o); q.d.open(q.film); await q.pass(0); is.equal(q.step(), 'camera'); is.equal(q.isOpen(), true); is.deepEqual(q.said, said); is.equal(q.files.size + q.sounds.size, 0); await q.d.close(); q.clean() }
  // The person opened Video Mix by hand before the film was ready. The X at once leaves nothing.
  const c = late(5); c.d.open(); await c.pass(0); is.equal(c.step(), 'camera'); is.equal(c.files.size, 2); c.d.bring(c.film); await c.pass(0); is.equal(c.step(), 'edit'); is.equal(c.isOpen(), false); await c.d.close(); c.clean()
  const x = late(5); x.d.open(x.film); x.d.close(); await x.pass(0); x.clean()
}
{ // the part of the track: only the track moves
  const p = await ready(); await p.d.add(async () => { p.sounds.add('song'); return { name: 's', clip: 'song', seconds: 100, from: 0 } })
  is.equal(latest(p.d.get().track!, null), 99); is.equal(latest(p.d.get().track!, { clip: 'x', seconds: 15 }), 85); is.equal(latest(p.d.get().track!, { clip: 'x', seconds: 120 }), 0)
  p.d.trim(60); is.equal(p.song().track!.from, 60); is.equal(p.log.at(-1), 'play')
  p.d.record(); is.equal(p.log.includes('silent', p.log.lastIndexOf('play')), true, 'the countdown is silent'); await p.pass(7000); p.d.stop(); await p.pass(0); const { take, film, cutMs } = p.d.get()
  p.d.make('save'); await p.pass(2000); p.d.trim(60); p.d.make('save'); await p.pass(2000); is.equal(p.log.filter(l => l.startsWith('join')).length, 1, 'the same part: the same video')
  p.d.trim(30); is.equal(p.song().track!.from, 30); is.deepEqual([p.d.get().take, p.d.get().film, p.d.get().cutMs], [take, film, cutMs], 'voice and picture stay'); p.d.make('save'); await p.pass(2000); is.equal(p.log.filter(l => l.startsWith('join')).length, 2)
  await p.d.close(); p.clean()
}
// The X, or the end of the app page, at each moment: nothing stays, and the Studio gets its song back.
for (const ms of [0, 50, 900, 2999, 3000, 3500, 9000]) {
  const p = await ready({ slowRecord: ms === 900 ? 1500 : 0 }); await p.d.add(async () => { p.sounds.add('song'); return { name: 's', clip: 'song', seconds: 9, from: 0 } })
  if (ms) p.d.record(); await p.pass(ms); p.d.close(); await p.pass(9000)
  p.clean(); is.equal(p.step(), 'closed'); is.equal(p.log.filter(l => l === 'leave').length, 1)
}
for (const ms of [0, 100, 400, 700, 3000]) { const p = await taken(); p.d.make('save'); await p.pass(ms); p.d.close(); await p.pass(9000); p.clean() }
console.log('video mix ok')
