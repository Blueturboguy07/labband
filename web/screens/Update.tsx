// Android: the card of a new version on Create and Library, and its rows in the settings.
import { useEffect } from 'react'
import { ListRow, Toggle } from '../ui'
import { APP_VERSION } from '../publik'
import { automatic, check, later, news, ok, seen, shows, update } from '../update'

/** It stands at the lower edge of the list and takes its place at the end of it, so nothing moves when it comes. */
export function UpdateCard() {
  const n = news.use(), { step } = n, fresh = step === 'updated', done = fresh || n.done !== null, shown = shows(n)
  useEffect(() => { if (shown && fresh) void seen() }, [shown, fresh])
  if (!shown) return null
  const title = done ? `Updated to ${APP_VERSION}` : step === 'failed' ? 'The update did not work. Nothing changed.' : step === 'loading' ? `Downloading version ${n.version}` : step === 'installing' ? `Installing version ${n.version}` : `Version ${n.version} is ready`
  const text = done ? n.done ?? n.detail : step === 'allow' ? 'To update, Android must allow LabBand to install apps. Turn it on, then come back.' : step === 'installing' ? 'LabBand closes for the update. Open it again after a few seconds.' : n.detail
  return <div className="upd" role="status">
    <b>{title}</b>
    {text.split('\n').map((l, i) => l && <p key={i}>{l}</p>)}
    {!done && step === 'loading' && <i className="upd-bar"><i style={{ width: `${n.progress}%` }} /></i>}
    {done || step === 'failed' ? <div><button onClick={ok}>OK</button></div>
      : (step === 'ready' || step === 'allow') && <div><button onClick={later}>Later</button><button className="yes" onClick={update}>{step === 'allow' ? 'Open settings' : 'Update'}</button></div>}
  </div>
}

/** The Studio is open here, so an update cannot start. */
export function UpdateRows() {
  const n = news.use(), waits = n.settings && (n.step === 'ready' || n.step === 'allow')
  useEffect(() => { if (waits) news.set({ told: true }) }, [waits])
  if (!n.offered) return null
  return <>
    <button className="row upd-row" onClick={check}><span><span className="t title">Check for updates</span><span className="sub" role="status">{waits ? `Version ${n.version} is ready. Update is on the Create page.` : n.line}</span></span></button>
    <ListRow title="Update automatically" sub={n.automaticDetail} height={77} right={<Toggle label="Update automatically" checked={n.automatic} onChange={automatic} />} />
  </>
}
