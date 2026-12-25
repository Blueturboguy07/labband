import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { ListRow, Toggle } from '../ui'
import { countsUse, setCountsUse, signOut } from '../publik'
import { ui } from '../store'
import { openReport } from '../report'

/** The last card of Settings, only on a phone: old songs and the publik account. */
export function Account() {
  const [counts, setCounts] = useState(true)
  useEffect(() => { if (Capacitor.isNativePlatform()) countsUse().then(setCounts) }, [])
  if (!Capacitor.isNativePlatform()) return null
  const failed = () => ui.set({ toast: 'This phone could not save the change' })
  const count = (on: boolean) => { setCounts(on); setCountsUse(on).catch(() => { setCounts(!on); failed() }) }
  return <div className="card" style={{ marginTop: 16 }}>
    <ListRow title="Bring songs from BandLab" height={48} chevron onClick={() => ui.set({ slot: 'move', panel: null })} />
    <ListRow title="Report a bug" height={48} chevron onClick={openReport} />
    <ListRow title="Count app use" sub="publik counts how many people open the app. Your songs stay on this phone." height={77} right={<Toggle label="Count app use" checked={counts} onChange={count} />} />
    <ListRow title="Sign out of publik" height={48} onClick={() => { signOut().then(() => location.reload(), failed) }} />
  </div>
}
