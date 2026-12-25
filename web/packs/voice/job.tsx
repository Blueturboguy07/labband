// Slow work of a tool: a dark bar over the top of the Studio tells what happens. The X stops it.
import { useEffect, useRef } from 'react'
import { useBack, useMotion, OUT } from '../../feel'
import { Icon } from '../../ui'
import { say } from '../../device'
import { makeStore, ui, type UI } from '../../store'

export const job = makeStore<{ text: string | null }>({ text: null })
let turn = 0
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
export const stopJob = () => { turn++; job.set({ text: null }) }
/** Runs the work under the bar. `keep` puts the result into the song. It does not run when the X was pressed. */
export async function runJob<T>(name: string, work: (tell: (part: number) => void) => Promise<T>, keep: (result: T) => void | UI['toast'], text = `${name} is in action...`) {
  const mine = ++turn
  job.set({ text })
  try {
    // A short sound is ready at once. The bar stays long enough to be read.
    const [result] = await Promise.all([work(() => {}), wait(900)])
    if (turn !== mine) return
    const done = keep(result)
    job.set({ text: null })
    if (done) ui.set({ toast: done })
  } catch (e) { if (turn === mine) { job.set({ text: null }); ui.set({ toast: say(e) }) } }
}
function Bar({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useMotion(ref, () => [[{ transform: 'translateY(-100%)' }, { transform: 'none' }], 220, OUT], () => [[{ transform: 'none' }, { transform: 'translateY(-100%)' }], 180, 'ease-in'])
  useBack(stopJob)
  return <div ref={ref} className="job" role="status" data-layer="40">
    <span className="t">{text}</span>
    <button aria-label="Cancel" onClick={stopJob}><Icon name="close" size={24} /></button>
    <i><b /><b /></i>
  </div>
}
export function JobBar() {
  const { text } = job.use()
  useEffect(() => () => { turn++ }, [])
  return text ? <><div className="jobdim" /><Bar text={text} /></> : null
}
