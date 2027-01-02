// Report c74cc14d: "you have to do it two or three times before it works". An import that the person stopped must not take the files of the next one.
// The page is the real one. The phone is a small copy of Studio.kt and control.rs: one queue for the commands, a decoder beside it, and the folder `import`.
import { strict as is } from 'node:assert'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, hears: Record<string, (d: unknown) => void> = {}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), GONE = 'No such file or directory (os error 2)'
const files = new Set<string>(), clips = new Set<string>(), ends: number[][] = [], took = { copy: 5, decode: 40, sound: 20 }
/** The number of the core stays at 100 until its next work. */
let done = 0, made = 0, speed = 120, broken = '', picked = 'song.mp3', now = '', last: Promise<unknown> = Promise.resolve()
const zips: Record<string, string[]> = {}, /** Files that begin like a MIDI file. */ midis = new Set<string>()
const there = (file: string) => { if (!files.has(file)) throw GONE }
const core: Record<string, (v: any) => unknown> = {
  'bring.list': ({ file }) => { there(file); const names = zips[file]; return { zip: !!names, midi: midis.has(file.replace(/^import\/(\d+-)?/, '')), files: names?.map((name, i) => ({ i, name, size: 1 })) ?? [] } },
  'bring.take': ({ file, i }) => { there(file); const one = `import/one-${++made}-${i}.wav`; files.add(one); if (midis.has(zips[file][i])) midis.add(one.slice(7)); return { file: one } },
  'bring.sound': async ({ file, rate, whole }) => {
    there(file)
    if (broken && file.endsWith(broken)) throw 'empty_file'
    if (!rate && !file.endsWith('.wav')) throw 'not_wav'
    done = 0; await wait(took.sound / 2); done = 50; await wait(took.sound / 2); done = 100
    files.delete(file); clips.add(`file-${++made}`)
    return { n: whole ? null : made, seconds: 180, stereo: true, tempo: speed, parts: [{ clip: `file-${made}`, at: 0, seconds: 180 }] }
  },
  'bring.end': v => { if (v.files) v.files.forEach((f: string) => files.delete(f)); else files.clear(); v.drop?.forEach((c: string) => clips.delete(c)); ends.push(v.of ?? []) },
}
/** Project files: the core keeps the text as it is and gives the sounds new names. */
let packed = { text: '', clips: [] as string[] }
const disk: Record<string, string | null> = {}
Object.assign(core, {
  'file.read': ({ name }) => ({ text: disk[name] ?? null }), 'file.write': ({ name, text }) => { disk[name] = text },
  'project.pack': v => { packed = v; return { path: 'files/export/x.labband' } },
  'project.open': ({ file }) => { there(file); if (file === broken) throw 'project_damaged'; const sounds = Object.fromEntries(packed.clips.map(c => [c, `file-${++made}-1`])); Object.values(sounds).forEach(c => clips.add(c)); return { text: `{"format":1,"project":${packed.text}}`, sounds } },
} satisfies typeof core)
const state = { recording: false, monitor: false, notice: null, route: { name: '', headphones: false, bluetooth: false }, latency: {} }
const calls: Record<string, (o: any) => Promise<unknown>> = {
  command: ({ json }) => last = last.then(async () => {
    const v = JSON.parse(json)
    now = v.cmd + (v.rate ? ' raw' : '')
    try { return { reply: JSON.stringify({ ok: true, result: await core[v.cmd]?.(v) ?? null, state }) } } catch (e) { return { reply: JSON.stringify({ ok: false, error: e }) } } finally { now = '' }
  }),
  pickFiles: async () => { hears.picked?.({}); const list = picked.split('|').map(name => ({ file: `import/${++made}-${name}`, name })); list.forEach(f => files.add(f.file)); await wait(took.copy); return { files: list } },
  share: async () => {},
  decode: async ({ file }) => {
    if (!files.has(file)) throw Object.assign(new Error('The file is not here'), { code: 'not_found' })
    const raw = file.replace(/\w+$/, 'f32')
    files.add(raw); now = 'decode'; for (let i = 0; i < 4; i++) { hears.decoding?.({ file, part: i / 4 }); await wait(took.decode / 4) } now = ''; files.delete(file)
    return { file: raw, rate: 44100, channels: 2 }
  },
}
Object.assign(globalThis, events, { window: globalThis, CapacitorCustomPlatform: { name: 'android', plugins: {} }, Capacitor: {
  PluginHeaders: [{ name: 'Studio', methods: [...Object.keys(calls).map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] }],
  nativePromise: (_: string, name: string, o: unknown) => calls[name](o), nativeCallback: (_: string, _name: string, o: { eventName: string }, cb: (d: unknown) => void) => { hears[o.eventName] = cb; return '1' } }, document: { ...events, hidden: false }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: () => null, setItem: none, removeItem: none }, sessionStorage: { getItem: () => null, setItem: none } })
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const [{ importFile, add, choose, cancel, finish, fromBandLab, dropRow, move, working }, { say, faults }, { project, ui, track }, { levels }, { exportProject, library, load, saveProject }, { importPage }, { speak }] = await Promise.all(['/packs/move/bring.ts', '/device.ts', '/store.ts', '/engine.ts', '/keep.ts', '/packs/edit/project.tsx', '/lang/index.ts'].map(f => vite.ssrLoadModule(f)))
const until = async (what: string, f: () => unknown) => { for (let i = 0; i < 400; i++) { if (f()) return; await wait(5) } throw new Error(`never: ${what}`) }
const live = setInterval(() => { levels.done = done }, 5) // 30 times a second on a phone
const rows = () => move.get().songs.flatMap((s: { rows: { state: string; error?: string }[] }) => s.rows.map(r => r.error ?? r.state))
const calm = async (what: string) => { await wait(150); is.deepEqual([...files], [], `${what}: files stay on the phone`); is.equal(move.get().busy, false, what) }
const missed: string[] = []
const check = async (what: string, f: () => Promise<void>) => { try { await f() } catch (e) { missed.push(`${what}: ${(e as Error).message.split('\n')[0]}`) } }
/** The bar "Importing...", closed with its X while the phone decodes. */
const stopped = async () => { let open = true; const p = importFile(none, () => open).catch(none); await until('the decoder', () => now === 'decode'); open = false; return p }

await check('the same file again after the X', async () => {
  void stopped(); await until('the decoder', () => now === 'decode'); await wait(15)
  const c = await importFile(none, () => true).catch((e: unknown) => { throw new Error(`${say(e)} [${faults.at(-1)}]`) })
  await calm('again'); is.deepEqual([...clips], [c[0].clip], 'only the sound of the second import stays')
})
clips.clear()
await check('the import page while the stopped file ends', async () => {
  void stopped(); await until('the decoder', () => now === 'decode'); await wait(15)
  await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok'], `${rows()} [${faults.at(-1)}]`)
  cancel(); await calm('the page'); is.equal(clips.size, 0, 'a sound that nobody has')
})
cancel(); await wait(50); clips.clear()
await check('an MP3 file with the name of WhatsApp', async () => {
  picked = 'WhatsApp Audio.mpeg'; await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok'], `${rows()} "${ui.get().toast}"`)
})
cancel(); await wait(50); clips.clear()
await check('Stop Import while the core works, then the same file', async () => {
  await choose(); await until('the core', () => now === 'bring.sound raw')
  cancel(); await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok'], `rows "${rows()}" [${faults.at(-1)}]`)
  await calm('stop'); is.equal(clips.size, 1, 'the sound of the stopped import')
  // Each import forgets its own sketches: the numbers of the other one stay good.
  const was = ends.flat().length; cancel(); await wait(50); is.equal(ends.flat().length, was + 1)
})
cancel(); await wait(50); clips.clear()
await check('Stop Import while the phone still copies', async () => {
  took.copy = 60
  const p = choose(); await wait(20); cancel()
  is.equal(await p, false, 'a stopped import goes on'); await calm('copy'); is.deepEqual(rows(), [], 'the stopped import comes back')
})
took.copy = 5
cancel(); await wait(50); clips.clear()
await check('the songs keep their sounds', async () => {
  picked = 'a.wav'; await choose(); picked = 'b.wav'; await choose(); await until('the end', () => !move.get().busy)
  is.deepEqual(rows(), ['ok', 'ok'], `the first file ends the work of both: ${rows()}`)
  const [a, b] = move.get().songs[0].rows
  dropRow(move.get().songs[0].id, a)
  await finish(); await calm('finish')
  is.deepEqual([...clips], b.parts.map((p: { clip: string }) => p.clip)); is.equal(project.get().tracks[0].regions[0].clip, [...clips][0])
})
await check('the bar goes on and shows no end before the end', async () => {
  picked = 'song.mp3'; took.decode = 400; took.sound = 300
  const seen: [string, number][] = [], c = await importFile((p: number) => seen.push([now, p]), () => true)
  const of = (what: string) => seen.filter(s => s[0] === what).map(s => s[1]), text = JSON.stringify(seen.map(([a, b]) => `${a} ${b.toFixed(2)}`))
  is.ok(c && seen.every(([, p], i) => !i || p >= seen[i - 1][1]), text)
  is.ok(of('decode').length > 3 && of('decode')[1] > 0 && Math.max(...of('decode')) < .7 && Math.max(...of('bring.sound raw')) > .7, text)
})
cancel(); await wait(50); clips.clear()
// Several sounds chosen on the Create page are one new song: a track for each sound, all from the start, with the names of the files.
await check('three sounds at one time', async () => {
  took.decode = took.sound = 20; picked = 'My Song - Kick.wav|Final mix.mp3|Voice 01.wav'
  const seen: number[] = [], list = await importFile((p: number) => seen.push(p), () => true)
  await calm('three sounds'); is.deepEqual(list.map((c: { name: string }) => c.name), ['My Song - Kick.wav', 'Final mix.mp3', 'Voice 01.wav'])
  is.deepEqual([...clips], list.map((c: { clip: string }) => c.clip)); is.deepEqual(move.get().songs, [], 'no import page')
  is.ok(seen.every((p, i) => !i || p >= seen[i - 1]) && seen.at(-1)! <= 1, `${seen}`)
})
clips.clear()
await check('one of them does not open', async () => {
  broken = 'b.wav'; picked = 'a.wav|b.wav|c.wav'; const list = await importFile(none, () => true)
  broken = ''; await calm('a bad one'); is.deepEqual(list.map((c: { name: string }) => c.name), ['a.wav', 'c.wav']); is.match(String(ui.get().toast), /^b\.wav: /)
})
clips.clear()
await check('the X in the middle of three sounds', async () => {
  let open = true; const p = importFile(none, () => open); await until('the second file', () => clips.size === 1); open = false
  is.equal(await p, null); await calm('X of three'); is.equal(clips.size, 0, 'a sound that nobody has')
})
await check('the tracks of the BandLab app go to the import page', async () => { picked = '1-Voice 2026-12-25 05_55.m4a|2-Bass 2026-12-25 05_55.m4a'; is.equal(await importFile(none, () => true), 'many'); await until('the end', () => !move.get().busy); is.equal(move.get().songs[0].rows.length, 2) })
picked = 'song.mp3'
// Report 46a9297e: "it would not have transferred everything into one project".
const songs = async (what: string, zip: Record<string, string[]>, want: string[]) => check(what, async () => {
  cancel(); await wait(50); took.sound = took.decode = 4
  for (const [name, names] of Object.entries(zip)) { files.add(`import/${name}`); zips[`import/${name}`] = names }
  await add(Object.keys(zip).map(name => ({ file: `import/${name}`, name })))
  is.deepEqual(move.get().songs.map((s: { name: string; rows: unknown[] }) => `${s.name} ${s.rows.length}`), want)
})
await songs('three ZIP files are three songs', { 'Rain.zip': ['Rain - Vocals.wav', 'Rain - Bass.wav'], 'Bus.zip': ['Vocals.wav'], 'Teeth.zip': ['Teeth.wav', 'Beat.wav'] }, ['Rain 2', 'Bus 1', 'Teeth 2'])
await songs('a folder for each song', { 'BandLab.zip': ['Rain/Vocals.wav', 'Rain/Bass.wav', 'Bus/Vocals.wav', 'Bus/Beat.wav'] }, ['Rain 2', 'Bus 2'])
await songs('one of these songs has one track', { 'BandLab.zip': ['My/Rain/Vocals.wav', 'My/Rain/Bass.wav', 'My/Night Bus/Night Bus - Vocals.wav', 'My/My first beat/My first beat.wav'] }, ['Rain 2', 'Night Bus 1', 'My first beat 1'])
await songs('one song with a folder for each kind of track', { 'Rain.zip': ['Rain/Lead Vocals/a.wav', 'Rain/Lead Vocals/b.wav', 'Rain/Drums 2/Drums.wav', 'Rain/Final Mix/Rain.wav'] }, ['Rain 4'])
await songs('each song has its finished sound beside the folder of its tracks', { 'BandLab.zip': ['Rain/Rain.wav', 'Rain/Stems/Vocals.wav', 'Rain/Stems/Bass.wav', 'Bus/Bus.wav', 'Bus/Bus stems/Vocals.wav'] }, ['Rain 3', 'Bus 2'])
await songs('one song with its finished sound beside the folder of its tracks', { 'Rain.zip': ['Rain/Rain.wav', 'Rain/Stems/Vocals.wav', 'Rain/Stems/Bass.wav'] }, ['Rain 3'])
cancel(); await wait(50); clips.clear()
// Report b579976e: "be able to share the project file with other users".
await check('a project file is the same song on another phone', async () => {
  const cut = { id: 'r', start: .1, dur: 2, wave: 'silent', clip: 'take-ab-1', offset: .5, len: 4, edge: { of: 'take-ab-1' } }, lost = { ...cut, id: 's', clip: 'take-cd-9' }
  load({ tempo: 95.5, beats: 3, note: 4, key: 'F#m', lyrics: 'take-ab-1 "x"', cycle: true, cycleFrom: 1, cycleTo: 3, tracks: [track('a', 'Voz', 1, [cut, lost], { chain: [{ uid: 1, name: 'Room', on: true, vals: { Mix: .3 } }] }), track('b', 'Pads', 2, [], { kind: 'sampler', data: { kit: null, pads: [{ name: 'Mine', clip: 'file-ab-2' }] } })] })
  const id = await saveProject('Año'), was = project.get(), send = async (text: string, name = 'Año.labband') => { packed = { clips: ['take-ab-1', 'file-ab-2'], text }; files.add(`import/${name}`); await add([{ file: `import/${name}`, name }]); await calm(name) }
  await exportProject()
  is.deepEqual([packed.clips.sort(), JSON.parse(packed.text).name], [['file-ab-2', 'take-ab-1', 'take-cd-9'], 'Año'])
  const { text } = packed, plain = () => JSON.stringify([project.get().tracks, project.get().lyrics, project.get().tempo, project.get().beats, project.get().key, project.get().cycleTo, project.get().name])
  const [a, b] = [`file-${made + 1}-1`, `file-${made + 2}-1`], want = JSON.stringify([was.tracks, was.lyrics, 95.5, 3, 'F#m', 3, 'Año']).replaceAll('"take-ab-1"', `"${a}"`).replaceAll('"file-ab-2"', `"${b}"`).replaceAll('"take-cd-9"', '"file-0-0"')
  await send(text)
  is.equal(plain(), want); is.deepEqual([...clips], [a, b]); is.equal(ui.get().screen, 'studio'); is.notEqual(project.get().file, id, 'the song that was there is gone'); is.deepEqual(library.get().map((s: { name: string }) => s.name).slice(0, 2), ['Año', 'Año'])
  // A chat app gave it another name.
  zips['import/Año.zip'] = ['labband.json', 'sounds/take-ab-1.wav']; const many = library.get().length; await send(text, 'Año.zip'); is.equal(library.get().length, many + 1)
  const before = [plain(), clips.size, library.get().length, ui.get().slot]
  const bad = async (what: string, say: RegExp, text: string) => { ui.set({ toast: null }); await send(text); is.match(String(ui.get().toast), say, what); is.deepEqual([plain(), clips.size, library.get().length, ui.get().slot], before, what) }
  await bad('a newer song', /newer LabBand/, text.replace(/"verbs":(\d+)/, (_, n) => `"verbs":${+n + 1}`)); await bad('a color that is not there', /damaged/, text.replace('"color":2', '"color":22')); await bad('no tracks', /damaged/, text.replace('"tracks"', '"trucks"')); await bad('a place that is no number', /damaged/, text.replace('"start":0.1', '"start":"x"'))
  broken = 'import/Año.labband'; await bad('half a file', /damaged/, text); broken = ''
  // With these the timeline has no end, and the app stands still.
  for (const [what, from, to] of [['a bar without a length', '"beats":3', '"beats":0.0001'], ['a note value of 100000', '"note":4', '"note":100000'], ['a loop of nothing', '"dur":2', '"dur":1e-7,"loop":9'], ['a part that the core cannot play', '"dur":2', '"dur":2,"tunes":[null]']]) await check(what, () => bad(what, /damaged/, text.replace(from, to)))
  await check('a bad file in Spanish', async () => { Object.assign(globalThis.document, { documentElement: {} }); speak('es'); broken = 'import/Año.labband'; try { await bad('in Spanish', /^\u2060?Año\.labband\u2060?: Este archivo de proyecto está dañado/, text) } finally { broken = ''; speak('en') } })
  // Two files right behind each other, as from a chat app: the second one waits, and nothing of it gets lost.
  const two = async (...names: string[]) => { const n = library.get().length; for (const name of names) files.add(`import/${name}`); await Promise.all(names.map(name => add([{ file: `import/${name}`, name }]))); await wait(150); return library.get().length - n }, again = async () => { broken = ''; cancel(); await wait(50) }
  // Up to 0.1.31 a real instrument became Electric Keys there, without a word. Now such a file is newer than that LabBand (sign 7), and here it is the same song. Other songs still open there.
  is.equal(JSON.parse(text).song.verbs, 7)
  for (const [kind, data] of [['instrument', { inst: 'Real Harp' }], ['drums', { kit: 'Real Drum Kit' }]] as const) await check(`a project file with ${Object.values(data)[0]}`, async () => {
    load({ tracks: [track('a', 'Mine', 1, [], { kind, data })] }); await saveProject('Oro'); await exportProject(); const file = packed.text
    is.ok(JSON.parse(file).song.verbs > 7); await send(file, 'Oro.labband'); is.equal(project.get().name, 'Oro'); is.deepEqual(project.get().tracks[0].data, data); await exportProject(project.get().file!); is.equal(packed.text, file, 'and it goes on from there')
  })
  // A piece of 5 ms (report 0f462014) can be a loop too.
  await check('a loop of 5 ms', async () => {
    load({ tracks: [track('a', 'Pop', 1, [{ ...cut, id: 'r', dur: .005, loop: -1 }])] }); await saveProject('Pop'); await exportProject()
    const open = project.get().file; await send(packed.text, 'Pop.labband'); is.notEqual(project.get().file, open, String(ui.get().toast)); is.deepEqual([project.get().name, project.get().tracks[0].regions[0].dur, project.get().tracks[0].regions[0].loop], ['Pop', .005, -1])
  })
  await check('two project files', async () => { is.equal(await two('a.labband', 'b.labband'), 2); is.equal(ui.get().slot, 'library'); await calm('two project files') }); await again()
  await check('a sound behind a project file', async () => { is.equal(await two('a.labband', 'song.wav'), 1); is.deepEqual(rows(), ['ok']) }); await again()
  await check('a sound behind a bad file', async () => { broken = 'import/a.labband'; ui.set({ slot: 'move' }); is.equal(await two('a.labband', 'song.wav'), 0); is.deepEqual([rows(), ui.get().slot], [['ok'], 'move']) }); await again()
  // Another song waits for the end of the first export. Before, the person got the first song two times and the second one never.
  await check('two exports', async () => {
    const other = await saveProject('Otra'), mine = library.get()[0].id === other ? other : '', got: string[] = [], pack = core['project.pack']
    core['project.pack'] = async v => { got.push(v.name); await wait(20); return pack(v) }
    try { await Promise.all([exportProject(id), exportProject(id), exportProject(mine)]) } finally { core['project.pack'] = pack }
    is.deepEqual(got, ['Año', 'Otra'])
  })
  // Words without a track are a song too. A ZIP or a project file from the Studio puts them into the Library.
  await check('words without a track', async () => {
    load({ lyrics: 'my only words' }); ui.set({ screen: 'studio', slot: 'import' }); importPage(); is.equal(ui.get().slot, 'move'); await send(text)
    is.ok(Object.values(disk).some(t => t?.includes('my only words')) && library.get().some((s: { name: string }) => s.name === 'Untitled'), 'the words are lost')
    load({}); ui.set({ screen: 'studio', slot: 'import' }); importPage(); is.deepEqual([ui.get().screen, ui.get().slot], ['create', 'move'], 'an empty project stays away')
  })
})
cancel(); await wait(50); clips.clear()
// A ZIP that is chosen in an open song: its tracks come into this song.
Object.assign(core, { 'bring.notes': ({ file }: { file: string }) => { there(file); return { tempo: 60, beats: 4, note: 4, tracks: [{ name: '', channel: 0, program: 0, notes: [[0, 1, 60, 100], [6, 2, 64, 100]] }] } } } satisfies typeof core)
const into = async (name: string, names: string[], button = true) => { zips[`import/${name}`] = names; files.add(`import/${name}`); ui.set({ screen: 'studio', slot: 'move', panel: 'into' }); await add([{ file: `import/${name}`, name }]); if (button) { await finish(); await calm(name) } }
await check('a ZIP in an open song', async () => {
  load({ tempo: 90, beats: 3, tracks: [track('a', 'Voz', 1, [{ id: 'r', start: 0, dur: 2, wave: 'silent', clip: 'take-ab-1' }])], file: 'mine', name: 'Mía' })
  const many = library.get().length, was = project.get().tracks[0]
  await into('Rain.zip', ['Rain - Vocals.wav', 'Rain - Bass.mid'])
  const p = project.get(), notes = p.tracks[2].regions[0]
  is.deepEqual([p.tempo, p.beats, p.file, p.name, library.get().length, ui.get().slot, ui.get().panel], [90, 3, 'mine', 'Mía', many, null, null])
  is.deepEqual(p.tracks.map((t: { name: string }) => t.name), ['Voz', 'Vocals', 'Bass']); is.equal(p.tracks[0], was); is.equal(p.tracks[1].regions[0].start, 0)
  // 60 BPM in the file: the second note comes after 6 seconds, that is beat 9 of a song with 90 BPM.
  is.deepEqual(notes.notes.map((n: { t: number; d: number }) => [n.t + notes.start * 1.5, n.d]), [[0, 1.5], [9, 3]])
  is.equal(p.selectedTrack, p.tracks[1].id); is.equal(p.past.length, 1, 'one Undo takes them out')
})
// Notes come in muted only when a sound of the ZIP plays them already. Before, each MIDI file beside any sound was silent.
for (const [zip, names, silent] of [['Kit', ['Drums.wav', 'Piano.mid'], ''], ['Kit', ['Drums.wav', 'Drums.mid'], 'Drums'], ['Kit', ['Loop.wav', 'Loop MIDI.mid'], 'Loop MIDI'], ['Kit', ['Loop.wav', 'midi.mid'], 'midi'], ['Kit', ['Drums.wav', 'Bass.wav', 'Bass.mid', 'Keys.mid'], 'Bass'],
  ['Rain', ['Rain.wav', 'Piano.mid'], 'Piano'], ['Rain', ['Final Mix.wav', 'Piano.mid'], 'Piano'], ['Rain', ['Rain.wav', 'Drums.wav', 'Piano.mid'], '']] as const) await check(`muted in ${names}`, async () => {
  cancel(); await wait(50); load({ tracks: [track('a', 'Voz', 1, [])] }); await into(`${zip}.zip`, [...names], false)
  is.equal(move.get().songs[0].rows.filter((r: { kind: string; muted: boolean }) => r.kind === 'notes' && r.muted).map((r: { title: string }) => r.title).join(), silent)
})
cancel(); await wait(50); clips.clear()
await check('a ZIP in a song without a sound brings its tempo', async () => {
  load({ tracks: [track('a', 'Voz', 1, [])] }); speed = 95; await into('Rain.zip', ['Vocals.wav', 'Bass.wav']); speed = 120
  const p = project.get(); is.deepEqual([p.tempo, p.tracks.length, p.tracks[1].regions[0].start, p.tracks[1].regions[0].dur], [95, 3, 0, 180]); is.equal(p.past.length, 1)
})
await check('a ZIP with two songs makes two projects', async () => {
  load({ tracks: [track('a', 'Voz', 1, [{ id: 'r', start: 0, dur: 2, wave: 'silent', clip: 'take-ab-1' }])], name: 'Mía' })
  const many = library.get().length; await into('BandLab.zip', ['Rain/Vocals.wav', 'Rain/Bass.wav', 'Bus/Vocals.wav', 'Bus/Beat.wav']); is.equal(library.get().length, many + 3, 'both songs, and the open one'); is.equal(ui.get().slot, 'library')
})
// Report 0f850e4a: "when I tried to upload midi files it just converted them into audio". The start of the file says that it has notes: file apps give it no ending, or a wrong one.
for (const name of ['Night.mid', 'NIGHT.MID', 'Night.kar', 'Night', 'Night.bin', 'Night.mp3']) await check(`a MIDI file in an open song: ${name}`, async () => {
  midis.add(name); cancel(); load({ tempo: 90, beats: 3, tracks: [track('a', 'Voz', 1, [{ id: 'r', start: 0, dur: 2, wave: 'silent', clip: 'take-ab-1' }])] }); files.add(`import/${name}`)
  ui.set({ screen: 'studio', slot: 'move', panel: 'into', toast: null }); await add([{ file: `import/${name}`, name }]); await finish(); await calm(name)
  const p = project.get(), notes = p.tracks[1]?.regions[0]
  is.deepEqual([p.tempo, p.beats, p.tracks.length, p.past.length, p.selectedTrack === p.tracks[1]?.id, ui.get().toast], [90, 3, 2, 1, true, null])
  // No sound came with the notes: they keep their beats, not their seconds (60 BPM in the file).
  is.deepEqual(notes.notes.map((n: { t: number; d: number }) => [n.t + notes.start * 1.5, n.d]), [[0, 1], [6, 2]])
})
await check('a MIDI file without notes, or with another content', async () => {
  const old = core['bring.notes'], p = (load({ tracks: [track('a', 'Voz', 1, [])] }), project.get())
  for (const [fault, text] of [['', 'This MIDI file has no notes'], ['not_midi', 'This is not a MIDI file']]) {
    core['bring.notes'] = () => { if (fault) throw fault; return { tempo: 0, beats: 4, note: 4, tracks: [] } }
    cancel(); await wait(20); files.add('import/Bad.mid'); ui.set({ slot: 'move', panel: 'into' }); await add([{ file: 'import/Bad.mid', name: 'Bad.mid' }]); is.deepEqual(rows(), [text]); is.equal(project.get(), p)
  }
  core['bring.notes'] = old; cancel(); await calm('a bad MIDI file')
})
await check('a MIDI file with the name of a sound in a new project', async () => { cancel(); midis.add('Notes.mp3'); picked = 'Notes.mp3'; is.equal(await importFile(none, () => true), 'many'); await until('the end', () => !move.get().busy); is.deepEqual(move.get().songs[0].rows.map((r: { kind: string; state: string }) => [r.kind, r.state]), [['notes', 'ok']]); cancel(); await calm('Notes.mp3') })
// Before, the page said "This is a MIDI file. Use Import in a song": the person was there.
await check('a MIDI file with the name of a sound in a ZIP', async () => {
  cancel(); midis.add('Rain - Piano.mp3'); load({ tempo: 90, beats: 3, tracks: [track('a', 'Voz', 1, [])] })
  await into('Rain.zip', ['Rain - Vocals.wav', 'Rain - Piano.mp3'], false)
  is.deepEqual(move.get().songs[0].rows.map((r: { kind: string; title: string; state: string; error?: string }) => [r.kind, r.title, r.error ?? r.state]), [['sound', 'Vocals', 'ok'], ['notes', 'Piano', 'ok']])
  await finish(); await calm('Rain.zip'); is.equal(project.get().tracks.at(-1).regions[0].notes.length, 2)
})
await check('advice about BandLab only for files that can come from there', async () => {
  const of = (zip: boolean, ...names: string[]) => fromBandLab({ zip, rows: names.map(name => ({ name })) })
  is.deepEqual([of(false, 'Night.mid'), of(false, 'a.mid', 'b.mid'), of(true, 'Bass.mid'), of(false, '1-Voz 2026-12-25 05_55.m4a', '2-Bass 2026-12-25 05_56.mid')], [false, false, true, true])
})
await check('a ZIP that does not open leaves the open song', async () => {
  load({ tracks: [track('a', 'Voz', 1, [])], name: 'Mía' }); const p = project.get(); delete core['bring.list']; core['bring.list'] = () => { throw 'zip_damaged' }
  await into('x.zip', [], false); is.match(String(ui.get().toast), /damaged/); cancel(); await calm('x.zip'); is.equal(project.get(), p)
})
cancel(); await wait(50)
clearInterval(live)
await vite.close()
is.deepEqual(missed, [])
console.log('two imports ok')
process.exit(0)
