// Folders of the Library (report e9460ddb). They only list songs: whatever happens to their file, every song stays, and library.json is the same as in an older LabBand.
import { strict as is } from 'node:assert'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const none = () => {}, events = { addEventListener: none, removeEventListener: none }, box = new Map<string, string>()
Object.assign(globalThis, events, { window: globalThis, innerWidth: 360, location: { hash: '' }, document: { ...events, hidden: false, documentElement: {}, querySelector: () => null }, matchMedia: () => ({ matches: false, ...events }), localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) } })
console.warn = none
createRequire(import.meta.url)('react').useSyncExternalStore = (_: unknown, get: () => unknown) => get()
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server')
const [f, keep, { Library }, { tx }, { speak }] = await Promise.all(['/folders.ts', '/keep.ts', '/packs/tools/library.tsx', '/packs/tools/parts.tsx', '/lang/index.ts'].map(m => vite.ssrLoadModule(m)))
speak('en')
const last = Date.now() - 1000, song = (id: string, seconds: number, more = {}) => ({ id, name: `Song ${id}`, date: last, made: 1, revs: [{ id: `r${id}`, date: 1 }], tracks: 0, seconds, tempo: 120, key: '-', ...more })
const songs = [song('a', 100), song('b', 104.4), song('c', 60), song('d', 3600), song('e', 5)], FILE = 'studio/folders.json'
const begin = async (file?: string) => { box.clear(); box.set('studio/library.json', JSON.stringify(songs)); for (const s of songs) box.set(`studio/song-r${s.id}.json`, '{"tracks":[],"tempo":120}'); if (file !== undefined) box.set(FILE, file); await keep.start() }
const now = () => f.folders.get().list.map((x: { id: string; songs: string[] }) => `${x.id}:${x.songs.join('')}`).join(' '), file = () => JSON.parse(box.get(FILE)!).map((x: { id: string; songs: string[] }) => `${x.id}:${x.songs.join('')}`).join(' ')
/** The names of the rows on a page of the Library, and all of its text. */
const page = (view: object) => { tx.reset({ page: '', ...view }); return renderToStaticMarkup(createElement(Library, { close: none } as never)) }
const rows = (view: object) => [...page(view).matchAll(/<button aria-label="((?:Song|EP|Side)[^"]*)"|<button class="open" aria-label="([^"]*)"/g)].map(m => (m[1] ?? m[2]).replace('Song ', '')).join(), words = (view: object) => page(view).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

// No file, a cut file, a file of something else: every song shows, and a new folder works.
for (const bad of [undefined, '', '[{"id":"x","name":"EP","so', 'null', '7', '"x"', '{}', '{"list":[]}', '[]', '[1,null,"x",[],{},{"id":"x"},{"id":7,"name":"EP"},{"id":"","name":"EP"}]']) {
  await begin(bad)
  is.equal(now(), '', `folders.json: ${bad}`); is.equal(rows({}).split(',').sort().join(''), 'abcde', `every song shows: ${bad}`)
  await f.makeFolder('x', 'EP', ['a']); is.equal(file(), 'x:a')
}
await begin('[{"id":"x","name":"EP","songs":"abc"},{"id":"y","name":"Side B","songs":["a",3,null,"b","a","gone"]},{"id":"z","name":"EP 2","made":"soon","songs":["b","c"]},{"id":"y","name":"twice","songs":["d"]}]')
is.deepEqual(f.folders.get().list, [{ id: 'x', name: 'EP', made: 0, songs: [] }, { id: 'y', name: 'Side B', made: 0, songs: ['a', 'b', 'gone'] }, { id: 'z', name: 'EP 2', made: 0, songs: ['c'] }], 'a damaged file gives what makes sense, and a song is in one folder')
is.equal(rows({}).split(',').length, 5, '3 folders and the two songs without one'); is.match(words({}), /Side B 2 songs • 3:24 .*EP 2 1 song • 1:00/)

// A person makes an EP.
await begin(); const was = box.get('studio/library.json')
await f.makeFolder('x', 'EP', ['c']); await f.addSongs('x', ['a', 'b']); is.equal(now(), 'x:cab', 'the order of the taps')
await f.moveSong('b', -2); is.equal(now(), 'x:bca'); await f.moveSong('b', 1); is.equal(now(), 'x:cba'); await f.moveSong('c', 9); is.equal(now(), 'x:bac', 'not over the end'); is.equal(file(), now())
is.equal(rows({}), 'EP,d,e', 'the folder comes first, and its songs are in it'); is.match(words({}), /EP 3 songs • 4:24/); is.equal(rows({ page: 'set', folder: 'x' }), 'b,a,c')
is.equal(rows({ find: 'song a' }), 'a', 'a search finds a song in a folder'); is.match(words({ find: 'song a' }), /Song a EP • /); is.equal(rows({ find: 'ep' }), 'EP'); is.match(words({ find: 'zz' }), /No results found/)
is.equal(rows({ page: 'folder', folder: 'My Projects' }).length, 9, 'My Projects has all songs')
// "Delete" in the menu of a song in My Projects: the page keeps its title, and the question has the name of the song. Before, the title was the id of the song.
is.match(words({ page: 'folder', folder: 'My Projects', sheet: 'delete', id: 'a' }), / My Projects .*Delete “Song a”\?/)
await f.makeFolder('y', 'Side B'); is.match(words({ page: 'set', folder: 'y' }), /no songs yet/); is.equal(rows({ page: 'add', folder: 'y' }).split(',').sort().join(''), 'abcde'); is.equal(rows({ page: 'add', folder: 'x' }), 'd,e')
await f.addSongs('y', ['a', 'd']); is.equal(now(), 'x:bc y:ad', 'a song is in one folder'); is.match(words({}), /Side B 2 songs • 1:01:40/)
await f.takeOut(['b']); is.equal(now(), 'x:c y:ad'); await f.nameFolder('x', 'EP 1'); is.equal(rows({}), 'Side B,EP 1,b,e')
await f.deleteFolder('y'); is.equal(now(), 'x:c'); is.equal(rows({}), 'EP 1,a,b,d,e', 'the songs of a deleted folder stay')
is.equal(box.get('studio/library.json'), was, 'an older LabBand reads the same list of songs')
await keep.start(); is.equal(now(), 'x:c', 'after a new start'); is.equal(rows({ page: 'set', folder: 'gone' }), 'EP 1,a,b,d,e', 'a folder that is gone shows the Library')

// Delete, Restore and Duplicate in a folder.
await f.addSongs('x', ['b', 'a', 'd']); is.equal(now(), 'x:cbad'); await keep.deleteProject('b'); is.equal(rows({ page: 'set', folder: 'x' }), 'c,a,d'); is.match(words({}), /EP 1 3 songs/)
await f.moveSong('d', -1); is.equal(now(), 'x:cbda', 'a person moves over the songs that show'); await keep.restoreProject('b'); is.equal(rows({ page: 'set', folder: 'x' }), 'c,b,d,a', 'back at its place')
await keep.duplicateProject('b'); is.equal(rows({ page: 'set', folder: 'x' }), 'c,b,b (copy),d,a', 'the copy stands behind its song'); await keep.duplicateProject('e'); is.equal(f.folders.get().list[0].songs.length, 5)
await keep.deleteForever('b'); is.equal(rows({ page: 'set', folder: 'x' }), 'c,b (copy),d,a'); is.ok(!f.folders.get().list[0].songs.includes('b')); is.equal(keep.library.get().length, 6)
await vite.close()
console.log('folders ok')
process.exit(0)
