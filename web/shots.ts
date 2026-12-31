// Screenshots from the photos of the phone. The phone itself reads their text, and nothing leaves it. No picture is kept (contracts/CONNECTOR.md, "Screenshots").
import { Capacitor, registerPlugin } from '@capacitor/core'
import { isIphone } from './studio'
import type { Line, Shot } from './packs/voice/fromshots'

export interface ShotsPlugin {
  /** The photo picker of the phone. It needs no permission. 0 = the person closed it. The numbers of the pictures are in the order in which the person chose them. */
  pick(options: { most: number }): Promise<{ count: number }>
  /** The text of one chosen picture, and a small copy of it. The phone then forgets the picture, so this works one time for each. */
  read(options: { index: number }): Promise<{ width: number; height: number; lines: Line[]; picture: string }>
}
const plugin = registerPlugin<ShotsPlugin>('Shots', { web: () => import('./host').then(m => m.shots) })

declare global { interface Window { /** Tests only: the answers of `read`. */ __shots?: unknown[] } }
/** This phone can read a picture. An Android phone without the reader does not have the plugin. */
export const canRead = () => isIphone || Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('Shots') || !!window.__shots

let round = 0, picking = false
export type Taken = { shot: Shot; picture: string }
/** Null: this picture did not open. `tell` comes before each picture. An empty list: the person chose nothing. */
export async function takeShots(most: number, tell: (now: number, all: number) => void): Promise<(Taken | null)[]> {
  // A second quick tap, before the picker covers the page. The first one goes on.
  if (picking && !(window as { __old?: 1 }).__old) return [] // __old: only in the test, the way before
  picking = true
  const me = ++round, { count } = await plugin.pick({ most }).finally(() => picking = false), list: (Taken | null)[] = []
  // A new choice ends the one before: the phone has only the new pictures, and gives each one time.
  for (let index = 0; index < count && me === round; index++) {
    tell(index + 1, count)
    list.push(await plugin.read({ index }).then(async ({ lines, picture }) => ({ picture, shot: { lines, gray: await gray(picture) } })).catch(() => null))
  }
  return list
}
async function gray(address: string) {
  const image = new Image()
  image.src = address
  await image.decode()
  const paper = document.createElement('canvas'), width = paper.width = image.naturalWidth, height = paper.height = image.naturalHeight, pen = paper.getContext('2d', { willReadFrequently: true })!
  pen.drawImage(image, 0, 0)
  const { data } = pen.getImageData(0, 0, width, height), out = new Uint8Array(width * height)
  for (let i = 0; i < out.length; i++) out[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000
  return { width, height, data: out }
}
