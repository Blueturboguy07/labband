import { Icon } from '../ui'
import { Head } from '../packs/tools/parts'
import { useBack } from '../feel'
import { lang, t } from '../lang'
import { LOOKS } from '../look'
import { shelf } from '../store'

/** Settings > Appearance: three rows, a blue check mark at the one that is on. */
export function Appearance({ close }: { close: () => void }) {
  const now = shelf.use(s => LOOKS.find(l => l[0] === s.extra.look) ?? LOOKS[0])
  useBack(close)
  return <div className="page light bar24 looks" role="dialog" aria-label="Appearance">
    <Head title="Appearance" back light onBack={close} />
    <div className="list">{LOOKS.map(l => <button key={l[0]} aria-pressed={l === now} onClick={() => shelf.set({ extra: { ...shelf.get().extra, look: l[0] } })}>
      <span className="t">{lang() === 'en' ? l[1] : t(l[2])}</span>{l === now && <Icon name="check" size={24} />}</button>)}</div>
  </div>
}
