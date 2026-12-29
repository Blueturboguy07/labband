// The notice on the Create page of an iPhone that a new version is there. Android has the card of Update.tsx. publik is asked at most once a day, and without a connection nothing shows.
import { useEffect } from 'react'
import { newer } from '../newer'
import { APP_VERSION, newestVersion } from '../publik'
import { shelf } from '../store'
import { isIphone } from '../studio'

type Seen = { asked: number; version: string; later: string }
const seen = () => (shelf.get().extra.version ?? { asked: 0, version: '', later: '' }) as Seen
const keep = (s: Partial<Seen>) => shelf.set({ extra: { ...shelf.get().extra, version: { ...seen(), ...s } } })

/** Does the notice show? */
export const newerShown = () => { const s = shelf.get().extra.version as Seen | undefined; return isIphone && !!s?.version && s.later !== s.version && newer(s.version, APP_VERSION) }

export function NewVersion() {
  const s = shelf.use(x => x.extra.version as Seen | undefined)
  useEffect(() => {
    if (!isIphone) return
    const { asked } = seen()
    if (Math.abs(Date.now() - asked) < 864e5) return
    keep({ asked: Date.now() })
    newestVersion().then(v => { if (v) keep({ version: v }) }, () => { /* offline */ })
  }, [])
  if (!s?.version || !newerShown()) return null
  return <div className="toast dark update" role="status">
    <span className="t">{`LabBand ${s.version} is here. Iris installs the update.`}</span>
    <button onClick={() => keep({ later: s.version })}>Later</button>
  </div>
}
