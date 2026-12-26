// The notice on the Create page that a new version is there. publik is asked at most once a day, and without a connection nothing shows.
import { useEffect } from 'react'
import { newer } from '../newer'
import { APP_VERSION, newestVersion } from '../publik'
import { shelf } from '../store'
import { isIphone } from '../studio'

type Seen = { asked: number; version: string; later: string }
const seen = () => (shelf.get().extra.version ?? { asked: 0, version: '', later: '' }) as Seen
const keep = (s: Partial<Seen>) => shelf.set({ extra: { ...shelf.get().extra, version: { ...seen(), ...s } } })

export function NewVersion() {
  const s = shelf.use(x => x.extra.version as Seen | undefined)
  useEffect(() => {
    const { asked } = seen()
    if (Math.abs(Date.now() - asked) < 864e5) return
    keep({ asked: Date.now() })
    newestVersion().then(v => { if (v) keep({ version: v }) }, () => { /* offline */ })
  }, [])
  if (!s?.version || s.later === s.version || !newer(s.version, APP_VERSION)) return null
  return <div className="toast dark update" role="status">
    <span className="t">{isIphone ? `LabBand ${s.version} is here. Iris installs the update.` : `LabBand ${s.version} is here`}</span>
    <button onClick={() => keep({ later: s.version })}>Later</button>
    {/* An address outside of the app opens in the browser of the phone. */}
    {!isIphone && <button onClick={() => window.open('https://publikhq.com/labband', '_blank')}>Update</button>}
  </div>
}
