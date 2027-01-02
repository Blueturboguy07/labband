// The studio shell: one screen at a time, with panels, sheets, menus and dialogs on top.
import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor, SystemBarType, SystemBars, SystemBarsStyle } from '@capacitor/core'
import './theme.css'
import './ui/ui.css'
import './screens/screens.css'
import { Ask, Dialog, DialogButtons, Field, Menu, TOAST_MS, Toast, TopBar, useToasts } from './ui'
import { gate } from './gate'
import { goBack, still } from './feel'
import { Safe } from './broken'
import { isPhone, plugin } from './studio'
import { lang, own, speak, t } from './lang'
import { hasTakes, showTakes, takeRows } from './screens/Takes'
import { dropAllTakes, duplicateTrack, editTrack, moveTrack, project, shelf, stop, ui, type UI } from './store'
import { changed, language, leaveStudio, mayLeave, start, tidy, wipe } from './keep'
import { useSound } from './engine'
import { open, phone, rescue } from './native'
import { openMidi } from './midi-in'
import { applyRef } from './refs'
import { SlotHost } from './routes'
import { Arrange, removeTrack, rowSize } from './screens/Arrange'
import { Ruler } from './screens/Timeline'
import { boxed } from './screens/Box'
import { TrackView } from './screens/TrackView'
import { ChipsBar, Transport } from './screens/Bottom'
import { Settings } from './screens/Settings'
import { Create } from './screens/Create'
import { Sheets } from './screens/Sheets'
import { openPanel } from './screens/Panel'
import { JobBar } from './packs/voice/job'
import { saveAndLeave } from './packs/edit/project'
import { arrive } from './packs/move'
import { seen } from './packs/move/bring'
import { Report } from './screens/Report'
import { FeedbackStep } from './screens/Feedback'
import { step } from './step'
import { closeReport, report, reportFromIcon } from './report'
import { followTheme } from './look'
import { appBox, useWide, view, watchKeys, watchTurn } from './wide'
import { LOADING, agree, device, real } from './device'
import { bx } from './packs/beats/state'
import { watch } from './update'
import { waitForFilm } from './late'

const TABS = [{ id: 'studio', label: 'Studio', icon: 'wave' }, { id: 'lyrics', label: 'Lyrics', icon: 'pen' }, { id: 'settings', label: 'Settings', icon: 'gear' }] as const

function TrackMenu({ id }: { id: string }) {
  const p = project.get(), at = ui.get().menuAt
  const i = p.tracks.findIndex(t => t.id === id), t = p.tracks[i]
  if (!t) return null
  const list = document.querySelector('.lanes')
  const top = 80 - (list?.scrollTop ?? 0) + p.tracks.slice(0, i).reduce((h, x) => h + rowSize(x), 0) + (t.collapsed ? 28 : 30)
  const items = [
    !t.frozen && { label: 'Effects', run: () => { project.set({ selectedTrack: id }); ui.set({ slot: 'fx' }) } },
    { label: 'Duplicate', run: () => duplicateTrack(id) },
    i > 0 && { label: 'Move Up', run: () => moveTrack(id, -1) },
    i < p.tracks.length - 1 && { label: 'Move Down', run: () => moveTrack(id, 1) },
    { label: t.collapsed ? 'Expand' : 'Collapse', run: () => editTrack(id, { collapsed: !t.collapsed }) },
    hasTakes(t) && { label: takeRows(t) ? 'Hide Takes' : 'Show Takes', run: () => { if (t.collapsed) editTrack(id, { collapsed: false }); showTakes(id, !takeRows(t)) } },
    hasTakes(t) && { label: 'Remove all Takes', run: () => dropAllTakes(id) },
    { label: t.frozen ? 'Unfreeze' : 'Freeze', run: () => editTrack(id, { frozen: !t.frozen }) },
    { label: 'Rename', run: () => ui.set({ rename: id }) },
    { label: 'Change Color', run: () => ui.set({ sheet: 'color', target: id }) },
    { label: 'Export', run: () => ui.set({ slot: 'exportAs', target: id }) },
    { label: 'Remove', danger: true, run: () => removeTrack(id) },
  ].filter(x => !!x)
  return <Menu left={at?.left ?? (view.get().wide ? appBox().width - 225 : Math.min(177, window.innerWidth - 168))} top={at?.top ?? top} origin={at ? 'top left' : 'top right'} items={items} onClose={() => ui.set({ menu: null, menuAt: null })} />
}

function Rename({ id }: { id: string }) {
  const [first] = useState(() => t(own(project.get().tracks.find(t => t.id === id)?.name ?? ''))), [name, setName] = useState(first)
  const close = () => ui.set({ rename: null })
  const save = () => { if (name.trim() && name !== first) editTrack(id, { name: name.trim() }); close() }
  return <Dialog title="Rename" onClose={close}><Field label="Track name" value={name} onChange={setName} onEnter={save} /><DialogButtons yes="Rename" onYes={save} onNo={close} /></Dialog>
}

/** The pages with a light theme have a dark message on them, all others a white one. */
const onLight = (u: Pick<UI, 'screen' | 'slot'>) => u.screen === 'create' && (!u.slot || u.slot === 'library' || u.slot === 'palette')

function Toasts() {
  const [list, drop] = useToasts(useCallback(push => ui.on(() => { const t = ui.get().toast; if (t && !still()) { ui.set({ toast: null }); push(t) } }), []))
  // The instruments are there and the song plays: the word "Loading" goes too. Not at once, so that a short load does not flash.
  const loading = real.use(r => r.loading)
  useEffect(() => { const old = list.filter(t => t.text === LOADING); if (loading || !old.length) return; const timer = setTimeout(() => old.forEach(t => drop(t.id)), 600); return () => clearTimeout(timer) }, [loading])
  const u = ui.use(u => ({ toast: u.toast, screen: u.screen, slot: u.slot, open: openPanel(u) })), shown = u.toast, some = project.use(p => p.tracks.length > 0)
  // 8 px above the lowest bar that shows: page bar, transport, chip bar or voice tools.
  const less = useWide() ? 16 : 0, base = u.slot === 'move' ? 80 : u.slot === 'videoMix' ? 24 : u.screen === 'create' ? 58 : u.open === 'track' ? 163 - less : u.screen === 'studio' && some ? 116 - less : 64 - less
  // Two messages stand one above the other. A long one has three lines.
  const step = list.some(t => typeof t.text === 'string' && t.text.length > 80) ? 87 : 50
  // The light pages keep 24 px free below their bar (see .bar24).
  const at = (px: number) => u.screen === 'create' ? `calc(${px}px + max(0px, 24px - var(--sb)))` : px
  return <>
    {shown && still() && <Toast dark={onLight(u)} text={shown} bottom={at(base)} onClose={() => ui.set({ toast: null })} />}
    {list.map((t, i) => <Toast key={t.id} dark={onLight(u)} text={t.text} bottom={at(base + i * step)} ms={TOAST_MS} onClose={() => drop(t.id)} />)}
  </>
}

/** As in BandLab: a recording must stop first, a song that plays pauses. */
const exit = () => {
  if (!mayLeave()) return
  if (project.get().transport === 'playing') stop()
  if (changed()) ui.set({ slot: 'exit', sheet: null, menu: null, panel: null }); else leaveStudio()
}
const openTab = (id: string) => ui.set({ screen: id as UI['screen'], trackView: null, slot: null, mini: false })

/** Back from a page that broke. The Studio stays when only a page on top of it broke. Else its song goes to the Library first. */
const shut = () => { bx.reset(); ui.set({ slot: null, panel: null }) }
const flee = async () => {
  ui.set({ rename: null })
  await stop()
  const p = project.get(), unsaved = changed() || !p.file && p.tracks.length > 0
  if (ui.get().screen !== 'create' && unsaved) await saveAndLeave(); else leaveStudio()
}

function Studio() {
  const u = ui.use(u => ({ screen: u.screen, slot: u.slot, trackView: u.trackView })), some = project.use(p => p.tracks.length > 0)
  const tab = u.slot === 'lyrics' ? 'lyrics' : u.screen
  // The pill of the tabs moves first (200 ms). Then the page changes with a short fade.
  const [page, setPage] = useState(tab)
  useEffect(() => { if (page === tab) return; const t = setTimeout(() => setPage(tab), still() ? 0 : 180); return () => clearTimeout(t) }, [tab, page])
  const shown = still() ? tab : page, open = openPanel(u)
  return <>
    <TopBar tabs={[...TABS]} tab={tab} onExit={exit} onSave={() => ui.set({ slot: 'save', panel: null })} onTab={openTab} />
    <main className="stage">
      <div key={shown} className={still() ? 'view' : 'view in'}>
        {shown === 'settings' ? <Settings /> : <>
          <Ruler touch={boxed} automation={shown === 'studio' && some && !open} />
          {shown === 'lyrics' ? <SlotHost id="lyrics" close={() => openTab('studio')} /> : <Arrange />}
        </>}
      </div>
      {shown === 'studio' && some && <ChipsBar />}
      <Transport />
    </main>
    {shown === 'studio' && open === 'track' && <TrackView key={u.trackView} id={u.trackView!} />}
  </>
}

const notNow = () => device.set({ asks: false })

function App() {
  const u = ui.use(u => ({ screen: u.screen, slot: u.slot, menu: u.menu, rename: u.rename })), reporting = report.use(r => r.open), asks = device.use(d => d.asks), wide = useWide(), side = view.use(v => v.side), low = view.use(v => v.low)
  useEffect(() => { window.dispatchEvent(new Event('studio-ready')) }, [])
  // On Android the Studio takes the whole screen. The clock of the phone shows on the Create page only. A phone on its side has no clock.
  const full = side || u.screen !== 'create' && Capacitor.getPlatform() === 'android'
  useEffect(() => { if (Capacitor.isNativePlatform()) SystemBars[full ? 'hide' : 'show']({ bar: SystemBarType.StatusBar }).catch(() => {}) }, [full])
  // On its side, an Android phone hides its lower bar too, like the reference: 24 px more for the keys.
  useEffect(() => { if (Capacitor.getPlatform() === 'android') SystemBars[side ? 'hide' : 'show']({ bar: SystemBarType.NavigationBar }).catch(() => {}) }, [side])
  return <div className={`app${wide ? ' wide' : ''}${low ? ' low' : ''}`}>
    <Safe back={flee}>
      {u.screen === 'create' ? <Create /> : <Studio />}
      <Sheets />
      {u.slot && u.slot !== 'lyrics' && <Safe key={u.slot} back={shut}><SlotHost id={u.slot} close={() => ui.set({ slot: null, panel: null })} /></Safe>}
      {u.menu && <TrackMenu key={u.menu} id={u.menu} />}
      {u.rename && <Rename id={u.rename} />}
      {asks && <Ask title="Hear yourself with Bluetooth?" text="You will hear yourself late. For no delay, use wired headphones. Do not use a Bluetooth speaker: it can howl." onClose={notNow} buttons={[['Cancel', notNow], ['Turn On', agree]]} />}
      {u.screen === 'create' && <FeedbackStep />}
    </Safe>
    {reporting && <Report />}
    <JobBar />
    <Toasts />
  </div>
}

/** Another language draws every page again. */
function Root() {
  speak(shelf.use(s => s.extra.language))
  return <App key={lang()} />
}

/** The clock and battery of the phone are white on dark pages and black on light pages. */
function watchStatusBar() {
  // An old WebView on Android leaves out the bar of the clock. That bar is always black.
  const probe = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;height:env(safe-area-inset-top)' }))
  const black = Capacitor.getPlatform() === 'android' && !probe.offsetHeight
  probe.remove()
  let light: boolean | null = null, queued = 0
  const look = () => {
    queued = 0
    let dark = true
    for (const e of document.elementsFromPoint(innerWidth / 2, (document.querySelector('.app')?.getBoundingClientRect().top ?? 0) + 2)) {
      const [r, g, b, a = 1] = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
      if (a > .5) { dark = r + g + b < 380; break }
    }
    if (light === !dark) return
    light = !dark
    document.body.style.background = light ? 'var(--light-card)' : ''
    if (isPhone) SystemBars.setStyle({ style: light && !black ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {})
  }
  new MutationObserver(() => { if (!queued) queued = window.setTimeout(look, 60) }).observe(document.getElementById('root')!, { childList: true, subtree: true })
  // Another theme changes the color, but not the page.
  new MutationObserver(look).observe(document.documentElement, { attributeFilter: ['class'] })
  look()
}

window.studioBack = () => {
  if (report.get().open) { closeReport(); return true }
  if (goBack()) return true
  const u = ui.get()
  if (u.screen === 'settings') { openTab('studio'); return true }
  if (u.screen === 'studio' || u.screen === 'lyrics') { exit(); return true }
  return false
}
window.studioWipe = wipe

const route = () => {
  const name = location.hash.match(/^#\/ref\/([\w-]+)/)?.[1]
  document.documentElement.classList.toggle('still', !!name)
  if (name) applyRef(name)
}
async function boot() {
  speak(await language())
  watchKeys()
  // Also before the sign-in: a person who cannot sign in can tell that.
  if (isPhone) plugin.addListener('report', reportFromIcon)
  if (Capacitor.isNativePlatform()) await gate()
  if (isPhone) useSound(phone)
  const again = still() ? false : await start().catch(() => false)
  ui.set({ screen: again ? 'studio' : 'create' })
  followTheme(shelf)
  route()
  watchTurn(() => ({ ...ui.get(), view: bx.get().view, midi: bx.get().mode === 'midi', report: report.get().open }), [ui, bx, report])
  window.addEventListener('hashchange', route)
  createRoot(document.getElementById('root')!).render(<Root />)
  requestAnimationFrame(watchStatusBar)
  if (!isPhone) return
  // The first start: old songs can come along. The user can skip it. Then comes the step about the bug button (step.ts).
  if (!again && !still() && !seen()) ui.set({ slot: 'move', panel: 'first' })
  void watch()
  await open()
  openMidi().catch(e => console.warn('midi', e))
  plugin.addListener('incoming', d => arrive(d.files))
  plugin.addListener('late', () => ui.set({ slot: 'import', panel: 'late' }))
  waitForFilm()
  if (again) rescue().catch(() => {})
  step.set({ ready: true })
  setTimeout(() => { if (ui.get().slot !== 'move') tidy().catch(() => {}) }, 8000)
}
boot()
