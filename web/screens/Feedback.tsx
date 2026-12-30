// The page of the step "Found a bug? Have an idea?" (step.ts).
import { useEffect, useRef, type KeyboardEvent } from 'react'
import { BugButton, Icon } from '../ui'
import { useBack } from '../feel'
import { project, shelf, ui } from '../store'
import { report } from '../report'
import { news } from '../update'
import { job } from '../packs/voice/job'
import { late } from '../late'
import { closeStep, sendFeedback, step, stepDue } from '../step'
import './report.css'

export function FeedbackStep() {
  // Each of these can make the page quiet, or busy.
  step.use(); shelf.use(); ui.use(); report.use(); project.use(p => p.transport); job.use(); late.use(); news.use()
  return stepDue() ? <Page /> : null
}

function Page() {
  const box = useRef<HTMLDivElement>(null)
  useBack(closeStep)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    // The page takes the focus, not a button: after a cold start a button with the focus has an orange line around it.
    box.current?.focus()
    return () => before?.focus?.()
  }, [])
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); closeStep() }
    if (e.key !== 'Tab') return
    e.preventDefault()
    const all = [...box.current!.querySelectorAll('button')], at = all.indexOf(document.activeElement as HTMLButtonElement)
    all[(at + (e.shiftKey ? all.length - 1 : 1)) % all.length]!.focus()
  }
  return <div ref={box} className="page light bar24 fstep" role="dialog" aria-modal="true" aria-labelledby="fstep-title" tabIndex={-1} onKeyDown={keys}>
    {/* The page lies over the button that it talks about, so it has the same one at the same place. */}
    <BugButton run={sendFeedback} />
    <main><div>
      <span className="pic" aria-hidden><Icon name="bug" size={30} /></span>
      <h1 id="fstep-title">Found a bug? Have an idea?</h1>
      <p>Press this button at the top right at any time. Tell us what is broken, what you miss, or what you think of LabBand.</p>
      <p className="strong">Leave your email, and we will respond to you within 24 hours.</p>
    </div></main>
    <footer>
      <button onClick={sendFeedback}>Send Feedback</button>
      <button className="yes" onClick={closeStep}>Got It</button>
    </footer>
  </div>
}
