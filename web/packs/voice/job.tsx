// Slow work of a tool: a dark bar over the top of the Studio tells what happens. The X stops it.
import { useEffect, useRef } from 'react'
import { useBack, useMotion, OUT } from '../../feel'
import { Icon } from '../../ui'
import { say } from '../../device'
import { makeStore, ui } from '../../store'

export const job = makeStore<{ name: string | null; part: number; done: boolean }>({ name: null, part: 0, done: false })
let turn = 0
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
export const stopJob = () => { turn++; job.set({ name: null }) }
/** Runs the work under the bar. `keep` puts the result into the song. It does not run when the X was pressed. */
export async function runJob<T>(name: string, work: (tell: (part: number) => void) => Promise<T>, keep: (result: T) => void | string) {
  const mine = ++turn
  job.set({ name, part: 0, done: false })
  try {
    // A short sound is ready at once. The bar stays long enough to be read.
    const [result] = await Promise.all([work(part => { if (turn === mine) job.set({ part: Math.max(job.get().part, part) }) }), wait(900)])
    if (turn !== mine) return
    const text = keep(result)
    job.set({ part: 1, done: true })
    if (text) ui.set({ toast: text })
    await wait(1700)
    if (turn === mine) job.set({ name: null })
  } catch (e) { if (turn === mine) { job.set({ name: null }); ui.set({ toast: say(e) }) } }
}
function Bar({ name }: { name: string }) {
  const { part, done } = job.use(), ref = useRef<HTMLDivElement>(null)
  useMotion(ref, () => [[{ transform: 'translateY(-100%)' }, { transform: 'none' }], 220, OUT], () => [[{ transform: 'none' }, { transform: 'translateY(-100%)' }], 180, 'ease-in'])
  useBack(stopJob)
  return <div ref={ref} className={done ? 'job done' : 'job'} role="status" data-layer="40">
    <span className="t">{done ? 'Success' : `${name} is in action...`}</span>
    <button aria-label={done ? 'Done' : 'Cancel'} onClick={stopJob}><Icon name={done ? 'check' : 'close'} size={24} /></button>
    <i style={{ width: `${Math.max(6, part * 100)}%` }}>{!done && <b />}</i>
  </div>
}
export function JobBar() {
  const { name, done } = job.use(s => ({ name: s.name, done: s.done }))
  useEffect(() => () => { turn++ }, [])
  return name ? <>{!done && <div className="jobdim" />}<Bar name={name} /></> : null
}
