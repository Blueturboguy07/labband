// The theme of the pages outside of the Studio. The choice is in Settings > Appearance, like in BandLab. The colors are in theme.css.
import type { shelf } from './store'

/** What is saved, the text of the row, and its line in the language table ("Light" and "Dark" also stand for sounds there). */
export const LOOKS = [['', 'System Theme', 'System Theme'], ['dark', 'Dark', 'Dark theme'], ['light', 'Light', 'Light theme']] as const
/** Nothing saved = the theme of the phone. */
export const isDark = (choice: unknown, phone: boolean) => choice === 'dark' || choice !== 'light' && phone

export function followTheme(saved: typeof shelf) {
  const phone = matchMedia('(prefers-color-scheme:dark)'), put = () => { document.documentElement.classList.toggle('dark', isDark(saved.get().extra.look, phone.matches)) }
  saved.on(put); phone.addEventListener('change', put); put()
}
