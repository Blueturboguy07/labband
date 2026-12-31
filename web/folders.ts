// The folders of the Library: an album or an EP (report e9460ddb). A folder holds the ids of its songs, in the order of the person.
// They have a file of their own. An older LabBand does not read it and shows every song. A damaged file costs the folders, never a song.
import { useSyncExternalStore } from 'react'
import { library, readText, writeText, type Saved } from './keep'
import { makeStore } from './store'

export type Folder = { id: string; name: string; made: number; /** Also a deleted song keeps its place here, for Restore. */ songs: string[] }
const FILE = 'folders.json'
export const folders = makeStore<{ list: Folder[] }>({ list: [] })
const put = (list: Folder[]) => { folders.set({ list }); return writeText(FILE, JSON.stringify(list)) }

/** What the file says, as far as it makes sense. A song stands in one folder only: the first one. */
export function foldersFrom(text: string | null): Folder[] {
  let all: unknown
  try { all = JSON.parse(text ?? '') } catch { return [] }
  const had = new Set<unknown>(), first = (v: unknown): v is string => typeof v === 'string' && !!v && !had.has(v) && !!had.add(v)
  return (Array.isArray(all) ? all : []).flatMap(f => f && typeof f.name === 'string' && first(f.id)
    ? [{ id: f.id, name: f.name, made: Number(f.made) || 0, songs: (Array.isArray(f.songs) ? f.songs : []).filter(first) }] : [])
}
/** Reads the folders at the start. */
export const openFolders = async () => folders.set({ list: foldersFrom(await readText(FILE).catch(() => null)) })

/** The songs of a folder that are not deleted. */
export const songsOf = (f: Folder, all = library.get()) => f.songs.flatMap(id => all.find(p => p.id === id) ?? [])
export const folderOf = (song: string | undefined, list = folders.get().list) => list.find(f => f.songs.includes(song!))
const without = (list: Folder[], songs: string[]) => list.map(f => f.songs.some(s => songs.includes(s)) ? { ...f, songs: f.songs.filter(s => !songs.includes(s)) } : f)

export const makeFolder = (id: string, name: string, songs: string[] = []) => put([...without(folders.get().list, songs), { id, name, made: Date.now(), songs }])
export const nameFolder = (id: string, name: string) => put(folders.get().list.map(f => f.id === id ? { ...f, name } : f))
/** Only the folder goes. Its songs stay in the Library. */
export const deleteFolder = (id: string) => put(folders.get().list.filter(f => f.id !== id))
/** The songs come to the end of the folder and leave the folder that they were in. */
export const addSongs = (id: string, songs: string[]) => put(without(folders.get().list.map(f => f.id === id ? { ...f, songs: f.songs.filter(s => !songs.includes(s)) } : f), songs).map(f => f.id === id ? { ...f, songs: [...f.songs, ...songs] } : f))
export const takeOut = (songs: string[]) => folders.get().list.some(f => f.songs.some(s => songs.includes(s))) ? put(without(folders.get().list, songs)) : Promise.resolve()
/** `by` counts the songs that a person sees. A deleted song between them keeps its place. */
export function moveSong(song: string, by: number) {
  const f = folderOf(song)
  if (!f) return
  const seen = songsOf(f).map(p => p.id), i = seen.indexOf(song), to = Math.max(0, Math.min(seen.length - 1, i + by)), shown = new Set(seen)
  if (i < 0 || to === i) return
  seen.splice(to, 0, ...seen.splice(i, 1))
  return put(folders.get().list.map(x => x === f ? { ...f, songs: f.songs.map(s => shown.has(s) ? seen.shift()! : s) } : x))
}
/** A copy stands behind its song, in the same folder. */
export const besideSong = (song: string, copy: string) => folderOf(song) ? put(folders.get().list.map(f => ({ ...f, songs: f.songs.flatMap(s => s === song ? [s, copy] : [s]) }))) : Promise.resolve()

const two = (n: number) => String(n).padStart(2, '0')
/** 3:24, or 1:02:05. */
export const timeOf = (songs: Pick<Saved, 'seconds'>[]) => { const s = Math.round(songs.reduce((a, p) => a + (p.seconds || 0), 0)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}` }
export const useFolders = () => useSyncExternalStore(folders.on, () => folders.get().list)
