import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { ListRow, Toggle } from '../ui'
import { countsUse, setCountsUse, signOut } from '../publik'
import { shelf, ui } from '../store'
import { real } from '../device'
import { still } from '../feel'
import { languageName } from './Sheets'
import { openReport } from '../report'
import { keepMe } from '../me'
import { UpdateRows } from './Update'

/** The last card of Settings has only rows of LabBand. BandLab does not have it: the language, the theme, and on a phone old songs and the publik account. */
export function Account() {
  const [counts, setCounts] = useState(true), phone = Capacitor.isNativePlatform()
  const named = real.use(s => s.list.some(x => x.credit))
  shelf.use(s => s.extra.language)
  useEffect(() => { if (phone) countsUse().then(setCounts) }, [])
  // The reference pages have the cards of BandLab only.
  if (!phone && still()) return null
  const failed = () => ui.set({ toast: 'This phone could not save the change' })
  const count = (on: boolean) => { setCounts(on); setCountsUse(on).catch(() => { setCounts(!on); failed() }) }
  return <div className="card" style={{ marginTop: 16 }}>
    <ListRow title="Language" value={languageName()} height={48} chevron onClick={() => ui.set({ sheet: 'language' })} />
    <ListRow title="Appearance" height={48} chevron onClick={() => ui.set({ sheet: 'appearance' })} />
    {named && <ListRow title="Sounds" height={48} chevron onClick={() => ui.set({ sheet: 'sounds' })} />}
    {phone && <><ListRow title="Bring songs from BandLab" height={48} chevron onClick={() => ui.set({ slot: 'move', panel: null })} />
    <ListRow title="Report a bug" height={48} chevron onClick={openReport} />
    <UpdateRows />
    <ListRow title="Count app use" sub="publik counts how many people open the app. Your songs stay on this phone." height={77} right={<Toggle label="Count app use" checked={counts} onChange={count} />} />
    <ListRow title="Sign out of publik" height={48} onClick={() => { signOut().then(() => keepMe(null).catch(() => {}).then(() => location.reload()), failed) }} /></>}
  </div>
}
