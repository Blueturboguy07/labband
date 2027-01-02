// The own picture of the person, on My Profile and in the Library (report 87ffe074). It stays on this phone: nothing sends it.
// It has one small file, which names the sign-in that it belongs to. Each sign-in has a new name, so the next person on this phone does not see it. Sign out also deletes the file.
import { PICTURE, readText, writeText } from './keep'
import { signInName } from './publik'
import { makeStore } from './store'

const FILE = 'me.json'
export const me = makeStore<{ picture: string | null }>({ picture: null })

/** Reads the picture at the start. A damaged file costs the picture and nothing else. */
export async function openMe() {
  const mine = await readText(FILE).then(s => JSON.parse(s ?? 'null') as { of: unknown; picture: string } | null).catch(() => null)
  me.set({ picture: mine && PICTURE.test(mine.picture) && mine.of === await signInName() ? mine.picture : null })
}
/** null takes it away. After a fault the old one stays. */
export async function keepMe(picture: string | null) {
  await writeText(FILE, picture && JSON.stringify({ of: await signInName(), picture }))
  me.set({ picture })
}
