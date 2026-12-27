// The screen before the studio: Sign in with publik. The words and the order are in publik.ts.
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import { ensureSignedIn, type Screen } from './publik'
import { report } from './report'
import { Report } from './screens/Report'
import './gate.css'

function Gate({ onPass }: { onPass: () => void }) {
  const [shown, setShown] = useState<{ screen: Screen; tap: () => void } | null>(null), reporting = report.use(r => r.open)
  useEffect(() => { ensureSignedIn(screen => new Promise(tap => setShown({ screen, tap: () => { setShown(null); tap() } }))).then(onPass) }, [onPass])
  return <><div className="gate">
    <div className="gate-name"><i /><i /><i /><i /><i /></div>
    {shown ? <>
      <h1>LabBand</h1>
      <p>{shown.screen.text}</p>
      {shown.screen.note && <p className="note">{shown.screen.note}</p>}
      <button onClick={shown.tap}>{shown.screen.button}</button>
    </> : <div className="gate-wait" role="status" aria-label="Loading" />}
  </div>
  {reporting && <div className="app"><Report /></div>}</>
}

export const gate = () => new Promise<void>(done => {
  const root = createRoot(document.getElementById('root')!)
  SystemBars.setStyle({ style: SystemBarsStyle.Dark }).catch(() => {})
  root.render(<Gate onPass={() => { root.unmount(); done() }} />)
})
