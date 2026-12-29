// The two pages of AutoMix: genre and instructions, and what changed. The work is in automix.ts.
import { useState } from 'react'
import { Icon, Sheet } from '../../ui'
import type { SlotProps } from '../../routes'
import { project, shelf, ui } from '../../store'
import { colorVar } from '../../screens/Timeline'
import { TrackIcon } from '../../screens/Mixer'
import { GENRES, IDEAS, autoMix, heard, mixed, wishOf } from './automix'
import { own, t } from '../../lang'

const MOST = 2000
/** The last choice stays for the next mix. */
const KEY = 'mixGenre'
export function AutoMix({ close }: SlotProps) {
  const [genre, setGenre] = useState(() => Math.max(0, GENRES.findIndex(g => g.name === shelf.get().extra[KEY]))), [text, setText] = useState('')
  const go = () => {
    if (text.trim() && !heard(wishOf(text, project.get().tracks))) return ui.set({ toast: 'AutoMix found no wish that it knows. Try "louder vocals", "less drums" or "wider".' })
    shelf.set({ extra: { ...shelf.get().extra, [KEY]: GENRES[genre].name } }); close(); void autoMix(GENRES[genre], text)
  }
  return <Sheet top={414} onClose={close}>
    <button className="ai-x" aria-label="Close" style={{ top: 16, left: 4 }} onClick={close}><Icon name="close" size={24} /></button><span className="sheet-title" style={{ top: 28 }}>AutoMix</span>
    <span className="t mx-label" style={{ top: 84 }}>Genre</span>
    <div className="mx-row" style={{ top: 107 }}>{GENRES.map((g, i) => <button key={g.name} aria-pressed={i === genre} onClick={() => setGenre(i)}><Icon name={g.icon} size={20} /><span className="t">{g.name}</span></button>)}</div>
    <span className="t mx-label" style={{ top: 170 }}>Instructions</span><span className="t mx-label more" style={{ top: 171 }}>Optional</span>
    <div className="mx-text"><textarea aria-label="Instructions" maxLength={MOST} placeholder="Describe the mix you want" value={text} onChange={e => setText(e.target.value)} /><small>{text.length}/{MOST}</small></div>
    <div className="mx-row idea" style={{ top: 315 }}>{IDEAS.map(s => <button key={s} onClick={() => setText(t(s))}><span className="t">{s}</span></button>)}</div>
    <button className="ai-apply" onClick={go}><Icon name="automix" size={22} /><span className="t" style={{ marginLeft: 6 }}>Mix Project</span></button>
  </Sheet>
}

export function MixChanges({ close }: SlotProps) {
  const { text, list } = mixed.use()
  return <Sheet top={0} onClose={close}>
    <span className="sheet-title" style={{ top: 28 }}>What’s changed</span>
    <div className="mx-list"><p>{text}</p>{list.map(c => <section key={c.id} style={colorVar({ color: c.color })}>
      <h3><TrackIcon t={{ kind: c.kind, frozen: false }} /><span className="t">{own(c.name)}</span></h3>
      {!!c.db && <div><span>Volume</span><b aria-label={`${c.db > 0 ? '+' : ''}${c.db.toFixed(1)} dB`}><svg width="10" height="12" viewBox="0 0 10 12" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ marginRight: 4, transform: c.db > 0 ? undefined : 'scaleY(-1)' }}><path d="M5 11V1.500 M1 5.500l4-4 4 4" /></svg>{Math.abs(c.db).toFixed(1)} dB</b></div>}
      {c.pan !== null && <div><span>Pan</span><b>{Math.abs(c.pan - .5) < .01 ? 'C' : `${c.pan < .5 ? 'L' : 'R'} ${Math.round(Math.abs(c.pan - .5) * 200)}%`}</b></div>}
    </section>)}</div>
    <button className="mx-ok" onClick={close}>Got It</button>
  </Sheet>
}
