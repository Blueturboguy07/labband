// The app is written in English. A text is translated only when it goes to the screen (jsx-runtime.ts): the English text is the key.
// So ids, comparisons and saved projects are the same in every language. A text without an entry in table.ts shows in English.
import { TABLE } from './table.ts'

export const LANGS = [['', 'System'], ['en', 'English'], ['es', 'Español'], ['pt', 'Português']] as const
export type Lang = 'en' | 'es' | 'pt'
const LOCALE = { en: 'en-US', es: 'es-419', pt: 'pt-BR' }

/** Around a name of the user. A song with the name "Stop" is never translated. */
const MARK = '\u2060'
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const read = (column: 1 | 2) => {
  const exact = new Map<string, string>(), forms: [RegExp, string, number][] = []
  for (const line of TABLE.split('\n')) {
    const row = line.split(' | ')
    if (row.length !== 3) continue
    const [key, to] = [row[0], row[column] === '=' ? row[0] : row[column].replaceAll(' // ', '\n')]
    if (/[*#]/.test(key)) forms.push([new RegExp(`^${key.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '(.+?)').replaceAll('#', '([\\d.,:/]+)')}$`), to, key.length - (key.includes('*') ? .5 : 0)])
    else exact.set(key, to)
  }
  return { exact, forms: forms.sort((a, b) => b[2] - a[2]) }
}
type Table = ReturnType<typeof read>
const tables: Partial<Record<Lang, Table>> = {}
let now: Lang = 'en', table: Table | null = null
const known = new Map<string, string>()

/** The language of the phone when the app has it, else English. */
const phone = (): Lang => (navigator.languages ?? [navigator.language]).map(l => l.slice(0, 2).toLowerCase()).find((l): l is Lang => l in LOCALE) ?? 'en'
/** `choice` is the setting of the user. Nothing = the language of the phone. */
export function speak(choice?: unknown) {
  const next = typeof choice === 'string' && choice in LOCALE ? choice as Lang : phone()
  if (next === now) return
  now = next
  table = now === 'en' ? null : tables[now] ??= read(now === 'es' ? 1 : 2)
  known.clear()
  document.documentElement.lang = now === 'en' ? now : LOCALE[now]
}
export const lang = () => now
/** For dates. */
export const locale = () => LOCALE[now]

/** The names that the app itself gives. They are saved in English and show in the language of the user. */
const GIVEN = new Set(['Voice/Audio', 'Guitar', 'Bass', 'Drum Machine', 'Untitled', 'My preset', 'New Project', 'Imported Song', 'Song', 'Instrument', 'Custom', 'System Preference', 'Phone Microphone',
  'Vocals', 'Lead Vocals', 'Backing Vocals', 'Drums', 'Others', 'Strings', 'Kick', 'Snare', 'Cymbals', 'Toms', 'Other Drums'])
/** A name that the user can write: of a project, a track, a preset, a file. */
export const own = (name: string) => table && name && !GIVEN.has(name.replace(/ \(\d+\)$/, '')) ? MARK + name + MARK : name

/** undefined = there is no entry. * in the table stands for any text, # for a number. */
export function look(text: string, from: Table): string | undefined {
  if (text.length > 1 && text.startsWith(MARK) && text.indexOf(MARK, 1) === text.length - 1) return text
  const hit = from.exact.get(text)
  if (hit !== undefined) return hit
  for (const [form, to] of from.forms) {
    const m = form.exec(text)
    if (!m) continue
    let n = 0
    return to.replace(/[*#]([1-9]?)/g, (_, which) => { const part = m[+which || ++n]; return look(part, from) ?? part })
  }
  // Two sentences: all of them, or none.
  const sentences = text.replace(/([.?!]) (?=[\p{Lu}\u2060])/gu, '$1\n').split('\n').map(p => p === text ? undefined : look(p, from))
  if (sentences.length > 1 && !sentences.includes(undefined)) return sentences.join(' ')
  // A list of words. A name in it stays.
  for (const cut of [' · ', ' • ', ', ']) {
    const parts = text.split(cut), put = parts.length > 1 ? parts.map(p => look(p, from)) : []
    if (put.some(p => p !== undefined)) return put.map((p, i) => p ?? parts[i]).join(cut)
  }
}
export const tableOf = (l: 'es' | 'pt') => tables[l] ??= read(l === 'es' ? 1 : 2)

/** The text in the language of the user. */
export function t(text: string): string {
  if (!table) return text
  const old = known.get(text)
  if (old !== undefined) return old
  let to = text
  if (/\p{L}/u.test(text)) {
    const word = look(flat(text), table)
    to = (word === undefined ? text : (/^[.,]/.test(word) ? '' : /^\s*/.exec(text)![0]) + word + /\s*$/.exec(text)![0]).replaceAll(MARK, '')
  }
  if (known.size > 3000) known.clear()
  known.set(text, to)
  return to
}

const SAID = ['aria-label', 'aria-valuetext', 'placeholder', 'title', 'alt'] as const
type Props = Record<string, unknown> & { children?: unknown }
/** The props of an element of the page, with its texts in the language of the user. */
export function say<P>(props: P, type?: unknown): P {
  if (!table) return props
  const p = { ...props } as Props
  for (const k of SAID) if (typeof p[k] === 'string') p[k] = t(p[k])
  const c = p.children
  // The value of a choice is its text when nothing else is given. The app must get the English one.
  if (type === 'option' && p.value === undefined) p.value = c
  if (typeof c === 'string') p.children = t(c)
  else if (Array.isArray(c)) {
    // `{n} tracks` comes in two parts, and the table has it as one text. The length of the list stays, so React finds each part again.
    const list = [...c]
    for (let i = 0; i < list.length; i++) {
      let end = i
      while (end < list.length && (typeof list[end] === 'string' || typeof list[end] === 'number')) end++
      if (end === i) continue
      const whole = list.slice(i, end).join(''), word = end > i + 1 ? look(flat(whole), table) : undefined
      if (word === undefined) for (let k = i; k < end; k++) { if (typeof list[k] === 'string') list[k] = t(list[k]) }
      else { list[i] = t(whole); list.fill(null, i + 1, end) }
      i = end
    }
    p.children = list
  }
  return p as P
}
