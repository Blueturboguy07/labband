// "Report a Bug", and the page after the sign-in that shows where the button is.
import { useEffect, useRef, useState } from 'react'
import { BugButton, Icon } from '../ui'
import { useBack } from '../feel'
import { ui } from '../store'
import { seen } from '../packs/move/bring'
import { LEAST, MOST, PICTURES, closeReport, details, markWarned, report, send, shrink } from '../report'
import './report.css'

export function Report() {
  const { text, email, pictures, state, error, answer } = report.use(), file = useRef<HTMLInputElement>(null), sent = state === 'sent'
  useBack(closeReport)
  const add = async (files: FileList | null) => {
    for (const f of [...files ?? []].slice(0, PICTURES - report.get().pictures.length)) try { const p = await shrink(f); report.set({ pictures: [...report.get().pictures, p].slice(0, PICTURES) }) } catch { ui.set({ toast: 'This picture does not open' }) }
  }
  return <div className="page rp" role="dialog" aria-label="Report a Bug">
    <header><button aria-label="Close" onClick={closeReport}><Icon name="close" /></button><b>Report a Bug</b></header>
    {sent ? <main className="rp-sent">
      <span><Icon name="check" size={32} /></span>
      <h1>Report sent</h1>
      <p>Thank you. It is now with the people who build LabBand.</p>
      {answer && <p>We will respond to you within 24 hours.</p>}
    </main> : <main>
      <label htmlFor="rp-text">What went wrong, or what is your idea?</label>
      <textarea id="rp-text" maxLength={MOST} value={text} onChange={e => report.set({ text: e.target.value, error: '' })} placeholder="What did you do? What happened? What do you want to see?" />
      <label>Screenshots (optional)</label>
      <div className="rp-pics">
        {pictures.map((p, i) => <span key={i}><img src={`data:image/jpeg;base64,${p}`} alt={`Screenshot ${i + 1}`} /><button aria-label={`Remove Screenshot ${i + 1}`} onClick={() => report.set({ pictures: pictures.filter((_, n) => n !== i) })}><Icon name="close" size={14} stroke={2.4} /></button></span>)}
        {pictures.length < PICTURES && <button className="add" aria-label="Add Screenshot" onClick={() => file.current?.click()}><Icon name="plus" /></button>}
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={e => { void add(e.target.files).then(() => { if (file.current) file.current.value = '' }) }} />
      </div>
      <label htmlFor="rp-mail">Email (optional)</label>
      <input id="rp-mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" maxLength={320} value={email} onChange={e => report.set({ email: e.target.value })} placeholder="We will respond to you within 24 hours" />
      <small>Also sent:<br />{details()}</small>
      <small>We can answer to your publik account. Your songs and recordings are not sent.</small>
    </main>}
    <footer>
      {error && <p role="alert">{error}</p>}
      {sent ? <button onClick={closeReport}>Done</button>
        : <button disabled={text.trim().length < LEAST || state === 'sending'} onClick={() => { void send() }}>{state === 'sending' ? 'Sending...' : 'Send Report'}</button>}
    </footer>
  </div>
}

export function Hello() {
  const leave = () => { markWarned(); ui.set(seen() ? { slot: null, panel: null } : { slot: 'move', panel: 'first' }) }
  useBack(leave)
  const [tried, setTried] = useState(false)
  useEffect(() => report.on(() => { if (report.get().open) setTried(true) }), [])
  return <div className="page bar24 hello">
    {!tried && <i className="ring" />}
    <BugButton />
    <svg className="arrow" width="120" height="96" viewBox="0 0 120 96" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 90C52 90 98 66 102 8M90 21 102.500 6 113 22" /></svg>
    <main>
      <h1>LabBand is new, so it can have bugs</h1>
      <p>Does something not work? Tap the round button at the top right. Write what happened, and add a screenshot if you have one.</p>
      <ul>
        <li><Icon name="bug" /><span>The button is on every main page. In the Studio it is next to the cloud.</span></li>
        <li><Icon name="pen" /><span>Your report goes to the people who build LabBand. Your songs do not go with it.</span></li>
        <li><Icon name="wave" /><span>Export the songs that are important to you. Then you always have a copy.</span></li>
      </ul>
    </main>
    <footer><button onClick={leave}>Got it</button></footer>
  </div>
}
