import { useBack } from '../feel'
import { real } from '../device'
import { own } from '../lang'
import { Head } from '../packs/tools/parts'

const MIT = [
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:',
  'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.',
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
]
/** The nets of the Splitter (native/sounds/split-*.net). */
const NETS = 'Spleeter 4 stems model (weights changed to 8 bit). Copyright (c) 2019-present, Deezer SA. MIT License.'
/** Where the recordings and their licenses are, and the text that the MIT license wants in each copy. The same words are in NOTICE.md. */
export const LICENSES: [string, string[]][] = [
  ['Salamander Grand Piano', ['https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html', 'CC BY 3.0: https://creativecommons.org/licenses/by/3.0/']],
  ['jRhodes3d', ['https://github.com/sfzinstruments/jlearman.jRhodes3d', 'CC BY 4.0: https://creativecommons.org/licenses/by/4.0/']],
  ['MuldjordKit', ['https://github.com/freepats/muldjordkit', 'CC BY 4.0: https://creativecommons.org/licenses/by/4.0/']],
  ['MuseScore_General', ['https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/',
    'FluidR3 (original version) by Frank Wen, Copyright (c) 2000-2002, 2008.',
    'Mono conversion (FluidR3Mono) by Michael Cowgill, Copyright (c) 2014-17.',
    'Adaptation for MuseScore_General by S. Christian Collins, Copyright (c) 2018-19.',
    'Temple Blocks instrument provided by Ethan Winer, Copyright (c) 2002.',
    'Drumline Cymbals provided by Michael Schorsch, Copyright (c) 2016.', ...MIT]],
  ['Spleeter', ['https://github.com/deezer/spleeter', NETS, ...MIT]],
]

/** Settings, "Sounds": who made the recordings of the real instruments and the nets of the Splitter. The line of each pack is the text that its license asks for, so it stays as it is. */
export function Credits({ close }: { close: () => void }) {
  const list = real.use(s => s.list), lines = [...new Set(list.map(x => x.credit).filter(Boolean))]
  useBack(close)
  return <div className="page light bar24 credits" role="dialog" aria-label="Sounds">
    <Head title="Sounds" back light onBack={close} />
    <div className="list"><p>The licenses of these recordings ask for the names of their makers.</p>
      {lines.map(line => <section key={line}><h3>{list.filter(x => x.credit === line).map((x, i) => <span key={x.name}>{i > 0 && ', '}<span>{x.name}</span></span>)}</h3><p>{own(line)}</p></section>)}
      <p>All other recordings are from Versilian Studios and the FreePats project (CC0).</p>
      <section><h3>Splitter</h3><p>{own(NETS)}</p></section>
      <h2>Licenses</h2>
      {LICENSES.map(([name, text]) => <section key={name}><h3>{own(name)}</h3>{text.map(x => <p key={x}>{own(x)}</p>)}</section>)}</div>
  </div>
}
