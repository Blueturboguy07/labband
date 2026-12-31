import { useBack } from '../feel'
import { real } from '../device'
import { own } from '../lang'
import { Head } from '../packs/tools/parts'

/** Settings, "Sounds": who made the recordings of the real instruments. The line of each pack is the text that its license asks for, so it stays as it is. */
export function Credits({ close }: { close: () => void }) {
  const list = real.use(s => s.list), lines = [...new Set(list.map(x => x.credit).filter(Boolean))]
  useBack(close)
  return <div className="page light bar24 credits" role="dialog" aria-label="Sounds">
    <Head title="Sounds" back light onBack={close} />
    <div className="list"><p>These people recorded the real instruments.</p>
      {lines.map(line => <section key={line}><h3>{list.filter(x => x.credit === line).map((x, i) => <span key={x.name}>{i > 0 && ', '}<span>{x.name}</span></span>)}</h3><p>{own(line)}</p></section>)}</div>
  </div>
}
