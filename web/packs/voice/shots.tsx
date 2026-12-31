// "From Screenshots": the person chooses pictures of effects, LabBand reads their settings, and the person looks at them before they become an own preset.
import { useState } from 'react'
import { shelf, ui, type OwnPreset } from '../../store'
import { Ask, Fade, Icon, NumberDialog, Toggle } from '../../ui'
import { freeName } from '../../rules'
import { t } from '../../lang'
import { takeShots, type Taken } from '../../shots'
import { B, Bar, Choices, Full, I } from './parts'
import { Face } from './faces'
import { BANDS, BEATS, FX, MS, valueText, type Param } from './data'
import { chainOf, keysOf, page, type Note, type Read, type Why } from './fromshots'
import { vx } from './state'

const MOST = 12
const WHY: Record<Why | 'unread', string> = {
  none: 'There is no effect in this picture.', dark: 'This picture is too dark to read.', small: 'This picture is too small to read.', unread: 'This picture does not open.',
  language: 'This effect is in another language. Set the other app to English and take the picture again.', side: 'One side of this picture is cut off. Take the whole screen.',
  cut: 'The name of the effect is missing. Choose the picture with the name first, and this one after it.', unknown: 'LabBand does not have this effect.',
}
const NOTE: Record<Note, string> = {
  locked: 'The other app locks this effect. Check all its values.', switch: 'LabBand cannot see if this effect was on or off.', twice: 'Two pictures show the same values. LabBand takes them as one effect.',
  more: 'The pictures show a setting that LabBand does not have.',
}
type Effect = Read & { id: number }
type Found = { effects: Effect[]; lost: { at: number; why: Why | 'unread' }[]; blend?: number; pictures: string[] }

/** One setting as the page shows it. `key`: its place in the values. */
type Row = { key: string; label: string; text: string; unit?: string; param?: Param; options?: string[][]; value: number | string; scale?: number }
const rowsOf = ({ name, vals }: Read): Row[] => [...keysOf(name), ...Object.keys(vals).filter(k => /: On$/.test(k))].map(k => {
  if (k === 'amount') return { key: k, label: 'Amount', text: `${Math.round(Number(vals[k]) * 100)}`, unit: '%', value: Math.round(Number(vals[k]) * 100), scale: 100, param: { n: 'Amount', u: '%', min: 0, max: 100, dec: 0 } as Param }
  const own = FX[name].params.find(p => p.n === k || name in BANDS && p.n === k.replace(/^\d/, '1')), drop = FX[name].drops.find(d => d.n === k)
  if (!own) return { key: k, label: k, text: String(vals[k]), value: vals[k], options: drop?.o ?? (k.endsWith('Type') ? ['Lowshelf', 'Peak', 'Highshelf', 'Lowpass', 'Highpass', 'Notch'] : ['On', 'Off']).map(o => [o, '']) }
  const other = own.u === 'beat' && vals[`${k} unit`] === MS(own).u, param = { ...other ? MS(own) : own, n: k }, key = other ? `${k} ${param.u}` : k, value = Number(vals[key])
  return { key, label: k, text: valueText(param, value), unit: param.u, param, value, ...param.u === 'beat' && { options: BEATS.map(b => [b, '']) } }
})

export function Shots() {
  const [found, setFound] = useState<Found | null>(null), [busy, setBusy] = useState<[number, number] | null>(null), [name, setName] = useState(''), [open, setOpen] = useState<{ id: number; row: Row } | null>(null), [all, setAll] = useState<number[]>([]), [big, setBig] = useState<string | null>(null), [ask, setAsk] = useState<'leave' | 'save' | null>(null)
  const away = () => vx.set({ page: 'browser' }), back = () => found?.effects.length ? setAsk('leave') : away()
  const choose = async () => {
    try {
      const list = await takeShots(MOST, (now, count) => setBusy([now, count]))
      if (!list.length) return
      const read = list.filter((t): t is Taken => !!t), { chain, lost, blend } = chainOf(read.map(t => page(t.shot))), at = (i: number) => list.indexOf(read[i])
      setName(freeName(t('My preset'), shelf.get().presets.map(p => p.name)))
      setAll([])
      setFound({ effects: chain.map((e, id) => ({ ...e, id, from: e.from.map(at) })), lost: [...lost.map(l => ({ ...l, at: at(l.at) })), ...list.flatMap((t, i) => t ? [] : [{ at: i, why: 'unread' as const }])].sort((a, b) => a.at - b.at), blend, pictures: list.map(t => t?.picture ?? '') })
    } catch { ui.set({ toast: 'The pictures did not open. Try again' }) } finally { setBusy(null) }
  }
  const change = (effects: Effect[]) => setFound(f => f && { ...f, effects })
  const patch = (id: number, p: Partial<Effect>) => change(found!.effects.map(e => e.id === id ? { ...e, ...p } : e))
  /** The person says what is right, so the mark goes. */
  const put = (id: number, key: string, value?: number | string) => { const e = found!.effects.find(e => e.id === id)!, { [key]: _, ...doubts } = e.doubts; patch(id, { doubts, vals: value === undefined ? e.vals : { ...e.vals, [key]: value } }) }
  const move = (i: number, to: number) => { const list = [...found!.effects]; list.splice(to, 0, ...list.splice(i, 1)); change(list) }
  const left = found?.effects.reduce((n, e) => n + Object.keys(e.doubts).length, 0) ?? 0
  const save = () => {
    const mine = shelf.get().presets, own: OwnPreset = { name: freeName(name.trim(), mine.map(p => p.name)), tab: 'My Presets', text: '', chain: found!.effects.map(e => e.on ? [e.name, e.vals] : [e.name, e.vals, false]), mine: true, tile: 1 + mine.length % 10 }
    shelf.set({ presets: [own, ...mine] })
    vx.set({ page: 'browser', presetTab: 'My Presets' })
    ui.set({ toast: 'Preset saved' })
  }
  const ok = !!found?.effects.length && !!name.trim(), now = open && found?.effects.find(e => e.id === open.id)
  return <Full back={back}>
    <Bar title="From Screenshots" back={back}>{found && <B r={4} y={4} w={48} h={48} label="Save" off={!ok} style={{ opacity: ok ? 1 : .35 }} onClick={() => left ? setAsk('save') : save()}><Icon name="check" /></B>}</Bar>
    <div className="vx-scroll-y sh">
      {busy ? <div className="sh-first"><i className="vx-spin" /><p>{`Reading picture ${busy[0]} of ${busy[1]}`}</p></div>
        : !found ? <div className="sh-first">
          <i className="vx-blob"><I n="camera" size={36} /></i>
          <p>Do you have a preset in another music app with the same effects? Open it there and take one screenshot of each effect.</p>
          <p>Does an effect have more settings below? Move its page up and take one more.</p>
          <p>{`Choose up to ${MOST} pictures here, in the order of the effects. They stay on your phone, and LabBand does not keep them.`}</p>
          <button className="vx-light" onClick={choose}><span className="vx-t">Choose Screenshots</span></button>
        </div> : <>
          {found.effects.length > 0 && <>
            <input className="vx-field" aria-label="Name" maxLength={50} value={name} onChange={e => setName(e.target.value)} />
            <p className={left ? 'sh-sum warn' : 'sh-sum'} role="status">{left === 0 ? 'All values are set' : left === 1 ? '1 value needs a look' : `${left} values need a look`}</p>
            {found.blend !== undefined && found.blend < 100 && <p className="sh-sum">{`Blend was ${found.blend}% there. A preset does not keep it.`}</p>}
          </>}
          {found.lost.map(l => <section key={l.at} className="sh-lost">{found.pictures[l.at] && <button className="sh-pic" aria-label="Show picture" style={{ backgroundImage: `url(${found.pictures[l.at]})` }} onClick={() => setBig(found.pictures[l.at])} />}<p>{WHY[l.why]}</p></section>)}
          {found.effects.map((e, i) => {
            const rows = rowsOf(e), hidden = rows.filter(r => e.doubts[r.key] === 'missing'), shown = all.includes(e.id)
            return <section key={e.id} className="sh-fx" aria-label={e.name}>
              <header>
                <i><Face name={e.name} size={Math.min(40, FX[e.name].w * 40 / 56)} /></i>
                <div><b>{e.name}</b><span className="vx-help">{FX[e.name].cat}</span></div>
                <Toggle label={`${e.name} enabled`} checked={e.on} onChange={on => patch(e.id, { on, notes: e.notes.filter(n => n !== 'switch') })} />
              </header>
              <nav>
                {e.from.map(n => <button key={n} className="sh-pic" aria-label="Show picture" style={{ backgroundImage: `url(${found.pictures[n]})` }} onClick={() => setBig(found.pictures[n])} />)}
                <span />
                <button aria-label="Move Up" disabled={!i} onClick={() => move(i, i - 1)}><I n="up" /></button>
                <button aria-label="Move Down" disabled={i === found.effects.length - 1} onClick={() => move(i, i + 1)}><I n="down" /></button>
                <button aria-label="Delete effect" onClick={() => change(found.effects.filter(x => x !== e))}><I n="trash" size={20} /></button>
              </nav>
              {e.notes.map(n => <p key={n} className="warn">{NOTE[n]}</p>)}
              {rows.filter(r => e.doubts[r.key] !== 'missing' || shown).map(r => { const doubt = e.doubts[r.key]; return <div key={r.key} className="sh-row">
                <span>{r.label}{doubt && <small className="warn">{doubt === 'check' ? 'Check this value' : 'Not in the pictures'}</small>}</span>
                {doubt && <button className="sh-ok" aria-label={`${r.label} is right`} onClick={() => put(e.id, r.key)}><Icon name="check" size={18} /></button>}
                <button className={doubt ? 'vx-val warn' : 'vx-val'} aria-label={`${r.label} value`} onClick={() => setOpen({ id: e.id, row: r })}>{r.text}{r.unit && <em> {r.unit}</em>}</button>
              </div> })}
              {hidden.length > 0 && !shown && <button className="sh-more warn" onClick={() => setAll([...all, e.id])}>{hidden.length === 1 ? '1 setting is not in the pictures' : `${hidden.length} settings are not in the pictures`}<I n="down" size={18} /></button>}
            </section>
          })}
          <button className="vx-chip2 sh-again" onClick={choose}><span className="vx-t">Choose Other Screenshots</span></button>
        </>}
    </div>
    {open && now && (open.row.options ? <Choices title={open.row.label} options={open.row.options} value={open.row.text} close={() => setOpen(null)} pick={o => put(open.id, open.row.key, open.row.param ? BEATS.indexOf(o) : o)} />
      : <NumberDialog title={open.row.label} value={open.row.text} unit={open.row.unit} min={open.row.param!.min} max={open.row.param!.max} onClose={() => setOpen(null)} onSave={n => put(open.id, open.row.key, Number(n.toFixed(open.row.param!.dec)) / (open.row.scale ?? 1))} />)}
    {big && <Fade onClose={() => setBig(null)}><button className="sh-big" aria-label="Close" onClick={() => setBig(null)}><img src={big} alt="" /></button></Fade>}
    {ask === 'leave' && <Ask text="Discard all changes?" onClose={() => setAsk(null)} buttons={[['Cancel', () => setAsk(null)], ['Discard', away, true]]} />}
    {ask === 'save' && <Ask title={left === 1 ? '1 value needs a look' : `${left} values need a look`} text={left === 1 ? 'LabBand is not sure about it. You can also change it later.' : 'LabBand is not sure about them. You can also change them later.'} onClose={() => setAsk(null)} buttons={[['Cancel', () => setAsk(null)], ['Save', save]]} />}
  </Full>
}
