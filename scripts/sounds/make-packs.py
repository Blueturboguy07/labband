#!/usr/bin/env python3
"""Makes native/sounds/<id>.pack, the real instruments, from free recordings.

  python3 scripts/sounds/make-packs.py <folder of the recordings> <folder for the packs> [id ...]

Needs numpy, ffmpeg, sox with Ogg Vorbis, 7zz and tar. A recording that is not in the folder comes from its address in SOURCES.
A pack is: "LBPACK01", u32 length of the header, the header (text), then one Ogg Vorbis file for each zone. The header:
  id <id>
  credit <one line, empty for CC0>
  zone lokey hikey root lovel hivel channels rate frames loopstart loopend release_ms gain_db offset length
After `gain_db` all zones have the same loudness, soft layers too: the player makes the level of a soft note.
"""
import hashlib, math, os, re, struct, subprocess, sys
from multiprocessing import Pool
import numpy as np

FS = 44100
FREEPATS, GIT, RAW = 'https://freepats.zenvoid.org/', 'https://github.com/freepats/', 'https://raw.githubusercontent.com/'
# name: (address, SHA-256, license)
SOURCES = {
    'SalamanderGrandPianoV3+20161209_44khz16bit.tar.xz': (FREEPATS + 'Piano/SalamanderGrandPiano/', '58750eb1366761e187f71ddb9b932355ea894d28ec4331e74ab8acb44c819936', 'CC BY 3.0'),
    'UprightPianoKW-SFZ+FLAC-20220221.7z': (FREEPATS + 'Piano/UprightPianoKW/', '3a66da3b25a2fd9499d90bcf09f1aee4431825796e249361b48af59b1201e703', 'CC0 1.0'),
    'SpanishClassicalGuitar-SFZ+FLAC-20190618.7z': (FREEPATS + 'Guitar/SpanishClassicalGuitar/', '903916921a21662d2237ade7f0e98e55de93cb7b86da219e4e10f4ad385b8f5e', 'CC0 1.0'),
    'DrawbarOrganEmulation-SFZ-20190712.tar.xz': (FREEPATS + 'Organ/DrawbarOrganEmulation/', 'e2da18b0a4d13be7020037e18e4a719387433357e7603d0773990e794dcf5d0f', 'CC0 1.0'),
    'FingerBassYR-SFZ+FLAC-20190930.7z': (GIT + 'electric-bass-YR/releases/download/2019-09-30/', '36f87ec9eb086ef25050312522aacf71213c582f46989e0c5a12681304596587', 'CC0 1.0'),
    'EGuitarFSBS-clean-SFZ+FLAC-20260807.7z': (GIT + 'electric-guitar-FSBS-clean/releases/download/2026-08-07/', 'a929a3cbfc8289e325be56dab49f5fd560bbc3995c40b69f8f05caee380e8be3', 'CC0 1.0'),
    'MuldjordKit-SFZ+FLAC-20201018.7z': (GIT + 'muldjordkit/releases/download/2020-10-18/', '89261006296a9a4d93dfda2c1c5a3925215e24329f408c2c8bc1bcf6ea123c8f', 'CC BY 4.0'),
    'MuseScore_General.sf3': ('https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/', '5b85b6c2c61d10b2b91cddd41efcce7b25cd31c8271d511c73afafbef20b6fa3', 'MIT'),
}
# Single files: folder here -> repository at one commit
SETS = {
    'VSCO-2-CE': (RAW + 'sgossner/VSCO-2-CE/52ceb8232052f43e60090dbdccc6eff7d0252ac2/', 'CC0 1.0'),
    'VCSL': (RAW + 'sgossner/VCSL/7f9e4b50cf48d03092cbcb8091c77bc67cd81409/', 'CC0 1.0'),
    'jRhodes3c': (RAW + 'sfzinstruments/jlearman.jRhodes3c/a61459a0cbf9c8f20d269b68693c656ff352de78/', 'CC BY 4.0'),
}
TAIL = 4096  # frames after a loop that repeat its start
NOTES = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}
def key(name, octave=1):
    """MIDI number of `F#3`. Some sets count the octaves one lower: octave=2."""
    m = re.fullmatch(r'([A-G]#?)(\d)', name); return NOTES[m[1]] + 12 * (int(m[2]) + octave)
def hz(k): return 440.0 * 2 ** ((k - 69) / 12)
def db(x): return 10 * math.log10(max(float(x), 1e-20))

# ---- the recordings ----
class Store:
    def __init__(self, root): self.root = root; self.font = None
    def load(self, url, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        subprocess.run(['curl', '-sSfL', '--retry', '4', '-o', path + '.part', url.replace('#', '%23').replace(' ', '%20').replace('+', '%2B')], check=True); os.rename(path + '.part', path)
    def package(self, name):
        """Folder with the content of a package, or the file itself (sf3)."""
        path = os.path.join(self.root, 'single', name); address, sha, _ = SOURCES[name]
        out = os.path.join(self.root, 'open', name)
        if os.path.exists(out + '/done'): return out
        if not os.path.exists(path): self.load(address + name, path)
        with open(path, 'rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != sha: sys.exit(name + ' is not the file that we know')
        if name.endswith('.sf3'): return path
        os.makedirs(out, exist_ok=True)
        subprocess.run(['tar', '-xJf', path, '-C', out] if '.tar' in name else ['7zz', 'x', '-y', '-bso0', '-bsp0', '-o' + out, path], check=True)
        open(out + '/done', 'w').close(); return out
    def inside(self, name, folder):
        """All sounds in a folder of a package: name without the end -> path."""
        r = {}
        for d, _, files in os.walk(self.package(name)):
            if d.endswith(folder): r.update({os.path.splitext(f)[0]: os.path.join(d, f) for f in files if f.endswith(('.wav', '.flac'))})
        return r
    def file(self, group, path):
        p = os.path.join(self.root, 'files', group, path)
        if not os.path.exists(p): self.load(SETS[group][0] + path, p)
        return p

def decode(source):
    """Frames x channels and the rate. `source` is a path or the bytes of a file."""
    given = isinstance(source, bytes)
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', '-' if given else source, '-f', 'wav', '-c:a', 'pcm_f32le', '-'], input=source if given else None, stdin=None if given else subprocess.DEVNULL, stdout=subprocess.PIPE, check=True).stdout
    o = 12
    while b[o:o + 4] != b'data':
        n = struct.unpack_from('<I', b, o + 4)[0]
        if b[o:o + 4] == b'fmt ': channels, rate = struct.unpack_from('<HI', b, o + 10)
        o += 8 + n + (n & 1)
    x = np.frombuffer(b, '<f4', (len(b) - o - 8) // 4, o + 8)
    return x[:len(x) // channels * channels].reshape(-1, channels).astype(np.float64), rate

def flac_loop(path):
    """The loop in the `smpl` part that a FLAC file keeps from its WAV."""
    b = open(path, 'rb').read(200000); o = 4
    while True:
        n = int.from_bytes(b[o + 1:o + 4], 'big'); d = b[o + 4:o + 4 + n]
        if b[o] & 127 == 2 and d[:8] == b'riffsmpl': s, e = struct.unpack_from('<2I', d, 12 + 36 + 8); return s, e + 1
        if b[o] & 128: return None
        o += 4 + n

class Font:
    """The parts of a SoundFont (sf3) that we need."""
    def __init__(self, path):
        self.b = b = open(path, 'rb').read(); self.at = {}
        def chunks(o, e):
            while o + 8 <= e: n = struct.unpack_from('<I', b, o + 4)[0]; yield b[o:o + 4], o + 8, n; o += 8 + n + (n & 1)
        for t, o, n in chunks(12, len(b)):
            if t == b'LIST': self.at.update({u: (p, m) for u, p, m in chunks(o + 4, o + n)})
        self.samples = {r[0].split(b'\0')[0].decode('latin1'): r for r in self.rows(b'shdr', '<20sIIIIIBbHH')}
    def rows(self, t, f): p, m = self.at[t]; z = struct.calcsize(f); return [struct.unpack_from(f, self.b, p + i * z) for i in range(m // z)]
    def sample(self, name):
        """Sound, rate, loop."""
        _, a, e, s, l, *_ = self.samples[name]; o = self.at[b'smpl'][0]
        x, rate = decode(self.b[o + a:o + e]); return x, rate, (s, l)

# ---- measure ----
def power(x, rate, weighted=True):
    """Power in blocks of 10 ms, mean of the channels, weighted like the ear (ITU-R BS.1770)."""
    n = len(x); size = 1 << (n + rate // 5).bit_length()
    f = np.fft.rfftfreq(size, 1 / rate); s = np.fft.rfft(x, size, axis=0)
    if weighted: s *= weight(f)[:, None]
    y = np.fft.irfft(s, size, axis=0)[:n]; h = rate // 100; k = -(-n // h)
    return np.pad((y * y).mean(1), (0, k * h - n)).reshape(k, h).mean(1)
def weight(f):
    def biquad(b, a, f): z = np.exp(-2j * np.pi * f / 48000); return np.abs((b[0] + b[1] * z + b[2] * z * z) / (1 + a[0] * z + a[1] * z * z))
    f = np.minimum(f, 23900)
    return biquad((1.53512485958697, -2.69169618940638, 1.19839281085285), (-1.69065929318241, 0.73248077421585), f) * biquad((1, -2, 1), (-1.99004745483398, 0.99007225036621), f) / 1.0
def loudness(x, rate):
    """dB of the loudest 400 ms."""
    p = power(x, rate); w = 40
    if len(p) <= w: return db(p.sum() / w)
    c = np.concatenate([[0], np.cumsum(p)]); return db((c[w:] - c[:-w]).max() / w)
def cents(x, rate, k, wide=70, near=20):
    """How far the note is from `k` in cents: the mean of its strong partials. `near`: how far a partial moves (vibrato: more)."""
    x = x[:int(rate * 4)]; p = power(x, rate, False); x = x[:(np.nonzero(p > p.max() * 3e-4)[0][-1] + 1) * (rate // 100)]; n = len(x); size = 1 << (n * 4).bit_length()
    p = (np.abs(np.fft.rfft(x[:n] * np.hanning(n)[:, None], size, axis=0)) ** 2).sum(1); f = np.fft.rfftfreq(size, 1 / rate)
    parts = [i for i in range(1, 9) if i * hz(k) < min(6000, rate * 0.45)]
    def band(i, d, w):
        a, b = (np.array([-w, w]) + d) / 1200; lo, hi = (i * hz(k) * 2 ** np.array([a, b]) / f[1]).astype(int); hi = max(hi, lo + 3); return slice(lo, hi)
    d = max(np.arange(-wide, wide + 1, 2), key=lambda d: sum(math.sqrt(p[band(i, d, 12)].sum()) for i in parts))
    for w in (40, max(25, near), near, near):
        at, by = [], []
        for i in parts:
            s = band(i, d, max(w, 1200 * 3 * rate / n / (i * hz(k)))); q = p[s]; q = np.maximum(q - np.median(q), 0); q = np.where(q > q.max() * 0.02, q, 0)
            if q.sum() > 0: at.append(float((1200 * np.log2(f[s] / (i * hz(k))) * q).sum() / q.sum())); by.append(float(q.sum()) ** 0.8)
        d = float(np.average(at, weights=by))
    return d
def period(x, rate, k, long=0.15):
    """The same for low strings, whose partials are not in line: the shift (of 1, 2, 3... periods, up to `long` seconds) at which the wave is the most like itself."""
    m = x[:int(rate * 3)]; size = 1 << (len(m) * 8).bit_length(); s = (np.abs(np.fft.rfft(m, size // 4, axis=0)) ** 2).sum(1); s[:int(0.7 * hz(k) / rate * (size // 4))] = 0
    a = np.fft.irfft(np.concatenate([s, np.zeros(size // 2 + 1 - len(s))]), size); t = 4 * rate / hz(k); most = max(1, int(4 * rate * long / t)); many = np.unique(np.linspace(1, most, min(most, 96)).astype(int)); d = np.arange(-80, 80.01, 0.5)
    lag = many[None, :] * t * 2 ** (-d / 1200)[:, None]; i = lag.astype(int); f = lag - i; return float(d[int(np.argmax((a[i] * (1 - f) + a[i + 1] * f).sum(1)))])

# ---- change ----
def resample(x, step):
    """One new frame for each `step` old ones. Sinc with 32 zeros on each side."""
    cut = min(1.0, 1 / step) * 0.97; half = int(32 / cut) + 1; fine = 512
    t = np.arange(half * fine + 2) / fine; table = cut * np.sinc(t * cut) * np.i0(9 * np.sqrt(np.maximum(0, 1 - (t / half) ** 2))) / np.i0(9)
    y = np.pad(x, ((half, half), (0, 0))); n = int((len(x) - 1) / step) + 1; out = np.zeros((n, x.shape[1])); near = np.arange(-half + 1, half + 1)
    for a in range(0, n, 32768):
        at = np.arange(a, min(n, a + 32768)) * step; i = np.floor(at).astype(np.int64)
        d = np.abs((at - i)[:, None] - near[None, :]) * fine; j = d.astype(np.int64); r = d - j; w = table[j] * (1 - r) + table[j + 1] * r
        grid = i[:, None] + near[None, :] + half
        for c in range(x.shape[1]): out[a:a + len(at), c] = np.einsum('ij,ij->i', y[grid, c], w)
    return out
def rumble(x, rate, lo, hi):
    """Takes away all under `lo` Hz, nothing over `hi` Hz. No DC is left."""
    size = 1 << (len(x) + rate).bit_length(); f = np.fft.rfftfreq(size, 1 / rate); g = 0.5 - 0.5 * np.cos(np.pi * np.clip((f - lo) / (hi - lo), 0, 1))
    return np.fft.irfft(np.fft.rfft(x, size, axis=0) * g[:, None], size, axis=0)[:len(x)]
def begin(x, rate, under, rise=0.002):
    """Cuts the time before the sound: the first ms that is louder than `under` dB below the loudest 10 ms, and 3 ms before it. Returns the sound and what is cut."""
    h = rate // 1000; k = len(x) // h; p = np.convolve((x[:k * h] ** 2).sum(1).reshape(k, h).mean(1), np.ones(10) / 10, 'same')
    cut = max(0, int(np.argmax(p > p.max() * 10 ** (-under / 10))) - 3) * h; x = x[cut:].copy(); n = int(rise * rate); x[:n] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n))[:, None]; return x, cut
def fade(x, n): n = min(n, len(x)); x = x.copy(); x[-n:] *= (0.5 + 0.5 * np.cos(np.pi * (np.arange(n) + 1) / n))[:, None]; return x
def level(x, rate, long=0.4):
    """Slow level of the sound, a value for each frame."""
    h = rate // 100; p = power(x, rate, False); w = min(int(long * 100) | 1, (len(p) - 1) | 1); win = np.hanning(w + 2)[1:-1]
    q = np.convolve(np.pad(p, w // 2, 'edge'), win / win.sum(), 'valid'); return np.sqrt(np.maximum(np.interp(np.arange(len(x)), (np.arange(len(q)) + 0.5) * h, q), 1e-14))
def even(x, rate):
    """A held sound keeps one level. Vibrato and the first moment stay. Also returns the second at which the note ends."""
    e = level(x, rate); top = np.median(e[e > e.max() * 0.25]); end = len(e) - 1 - int(np.argmax(e[::-1] > top * 0.6)); return x * np.clip(top / e, 0.25, 4)[:, None], end / rate - 0.25
def unroll(x, rate, loop, hold, fall, long):
    """A short sample with a loop as one long sound: `fall` dB for each second after `hold` seconds."""
    s, e = loop; n = int(long * rate); at = np.arange(n); at = np.where(at < e, at, s + (at - s) % (e - s)); t = np.arange(n) / rate
    return x[at] * 10 ** (-fall * np.maximum(0, t - hold) / 20)[:, None]

def bows(x, rate, k):
    """Places (second, dB) where the noise between the partials jumps up, or where the sound has a hole: a new bow or a breath. In a loop it would come again and again."""
    f0 = hz(k); n = 1 << (int(max(0.023, 6 / f0) * rate) - 1).bit_length(); h = rate // 100; f = np.fft.rfftfreq(n, 1 / rate); use = (np.abs(f / f0 - np.round(f / f0)) > 0.27) & (f > f0 * 1.2) & (f < 9000); w = np.hanning(n)[:, None]
    v = np.array([db((np.abs(np.fft.rfft(x[i:i + n] * w, axis=0))[use] ** 2).sum()) for i in range(0, len(x) - n, h)]); up = v - np.array([np.median(v[max(0, j - 60):j + 60]) for j in range(len(v))]); out = []
    g = np.convolve(power(x, rate), np.ones(5) / 5, 'same')[n // (2 * h):][:len(v)]; g = 10 * np.log10(np.maximum(g, 1e-12)); g = np.array([np.median(g[max(0, j - 60):j + 60]) for j in range(len(g))]) - g; up[:len(g)] = np.maximum(up[:len(g)], np.where(g > 4, 1.5 * g, 0))  # or a hole in the sound
    for j in np.argsort(-up):
        if up[j] < 3: break
        if j > 20 and all(abs(j - o) > 20 for o, _ in out): out.append((int(j), float(up[j])))
    return [((j * h + n / 2) / rate, u) for j, u in out]
def find_loop(x, rate, k, last, short, cross, first=0.35):
    """Start, end: the two places (between `first` and `last` seconds) where the sound is the most alike in the time `cross` before them, with no new bow between them, and as far apart as 3 s when that costs little."""
    m = x.mean(1) if x.shape[1] == 1 or abs(np.corrcoef(x.T)[0, 1]) > 0.3 else x[:, 0]; f = int(cross * rate); a = int(first * rate); b = min(len(x), int(last * rate)); least = int(short * rate); best = (-9, 0, 0)
    bad = [(int(t * rate) - a, 0.08 * (u - 2)) for t, u in bows(x[:b], rate, k)]
    size = 1 << (b - a + f).bit_length(); body = np.fft.rfft(m[a:b], size); sums = np.concatenate([[0], np.cumsum(m[a:b] ** 2)])
    for e in range(b, a + 2 * f + least, -int(0.03 * rate)):
        piece = m[e - f:e]; c = np.fft.irfft(body * np.conj(np.fft.rfft(piece, size)), size); most = e - f - least - a
        if most < 1: break
        at = np.arange(most); c = c[:most] / np.sqrt(np.maximum((sums[f:f + most] - sums[:most]) * (piece ** 2).sum(), 1e-20)) + 0.04 * np.minimum((e - f - a - at) / rate, 3)
        for t, u in bad:
            if t < e - a + rate // 10: c[:max(0, t + rate // 10)] -= u
        i = int(np.argmax(c))
        if c[i] > best[0]: best = (float(c[i]), a + i + f, e)
    return best
def seam(x, s, e, cross, rate):
    """Fades the end of the loop into the time before its start, with the same power all the way."""
    f = min(int(cross * rate), s); x = x[:e].copy(); old, new = x[e - f:e].copy(), x[s - f:s]; t = (np.arange(f) + 0.5) / f * np.pi / 2; u, v = np.cos(t), np.sin(t)
    r = np.clip((old * new).sum() / math.sqrt((old ** 2).sum() * (new ** 2).sum() + 1e-20), 0, 1); g = 1 / np.sqrt(1 + 2 * r * u * v)
    x[e - f:e] = old * (u * g)[:, None] + new * (v * g)[:, None]; tail = x[s + np.arange(TAIL) % (e - s)]
    return np.concatenate([x, fade(tail, 512)])

# ---- the 20 instruments ----
MUSE = 'MuseScore_General.sf3'
def near(roots, step=3, must=()):
    """About one note for each `step` keys."""
    r = sorted(roots); out = [r[0]]
    while out[-1] < r[-1]:
        ahead = [k for k in r if k > out[-1]]; good = [k for k in ahead if k <= out[-1] + step]; out.append(max(good) if good else ahead[0])
    return sorted({*out, *must})
def spans(roots, low, high):
    """The keys of each root: half of the way to its neighbors."""
    r = sorted(roots); return {k: (low if i == 0 else (r[i - 1] + k) // 2 + 1, high if i == len(r) - 1 else (k + r[i + 1]) // 2) for i, k in enumerate(r)}
class Zone:
    def __init__(self, source, root, lo, hi, lovel=1, hivel=127, **how): self.source, self.root, self.lo, self.hi, self.lovel, self.hivel, self.how = source, root, lo, hi, lovel, hivel, how
def layers(sets, low, high, split=(80,), step=3, **how):
    """`sets`: for each velocity layer root -> source."""
    edge = [0, *split, 127]; out = []
    for i, s in enumerate(sets):
        pick = near(s, step); out += [Zone(s[k], k, *spans(pick, low, high)[k], edge[i] + 1, edge[i + 1], **how) for k in pick]
    return out
def names(files, pattern, octave=1): return {key(m[1], octave): p for n, p in files.items() if (m := re.fullmatch(pattern, n))}

def vsco(st, folder, prefix, tones, end='.wav', octave=2):
    return {key(t, octave): st.file('VSCO-2-CE', f'{folder}/{prefix}{t}{end}') for t in tones.split()}
def grand(st):
    f = st.inside('SalamanderGrandPianoV3+20161209_44khz16bit.tar.xz', '44.1khz16bit')
    out = layers([names(f, r'([A-G]#?\d)v7'), names(f, r'([A-G]#?\d)v12')], 21, 108, (72,), kind='ring', long=8, tilt=2, release=700)
    for z in out: z.how['wide'] = 130 if z.root == 108 else 70  # its highest note is 100 cents high
    return out
def upright(st):
    f = st.inside('UprightPianoKW-SFZ+FLAC-20220221.7z', 'samples')
    return layers([names(f, r'([A-G]#?\d)vL'), names(f, r'([A-G]#?\d)vH')], 21, 108, (80,), kind='ring', long=8, release=600)
def epiano(st):
    fall = [(29, 1), (35, 1), (40, 1.25), (45, 1.8), (50, 2.5), (55, 4), (59, 5), (62, 6.25), (65, 8.3), (71, 10), (127, 10)]
    a = [('029', 'F1', 431, 279), ('035', 'B1', 433, 281), ('040', 'E2', 435, 283), ('045', 'A2', 437, 285), ('050', 'D3', 439, 287), ('055', 'G3', 441, 289), ('059', 'B3', 443, 291), ('062', 'D4', 445, 293), ('065', 'F4', 447, 295), ('071', 'B4', 449, 297), ('076', 'E5', 451, 299), ('081', 'A5', 453, 2101), ('086', 'D6', 455, 2103), ('091', 'G6', 457, 2105), ('096', 'C7', 459, 2107)]
    sets = [{int(k): st.file('jRhodes3c', f'jRhodes3c-looped-flac-sfz/As_{k}__{n}_{r[i]}-stereo.flac') for k, n, *r in a} for i in (0, 1)]
    out = layers(sets, 28, 100, (76,), kind='ring', long=8, release=350)
    for z in out: z.how.update(loop=flac_loop(z.source), hold=1.5, fall=next(d for k, d in fall if z.root <= k))
    return out
def organ(st):
    f = names(st.inside('DrawbarOrganEmulation-SFZ-20190712.tar.xz', 'samples'), r'([A-G]#?\d)'); d = st.package('DrawbarOrganEmulation-SFZ-20190712.tar.xz')
    text = open(next(os.path.join(p, n) for p, _, ns in os.walk(d) for n in ns if n.endswith('.sfz'))).read()
    loops = {key(n): (int(s), int(e) + 1) for s, e, n in re.findall(r'loop_start=(\d+)\s+loop_end=(\d+)\s+sample=samples/([A-G]#?\d)', text)}
    out = layers([f], 24, 108, (), 4, kind='held', release=90)
    for z in out: z.how.update(loop=loops[z.root])
    return out
def bass(st):
    f = st.inside('FingerBassYR-SFZ+FLAC-20190930.7z', 'finger'); low = {28 + i: f[n] for i, n in enumerate('E F F# G G# A A# B C C# D D#'.split())}
    # The set ends at D#2. The notes over it come from another bass.
    high = {41: ('D3', 5769), 43: ('GO', 5641), 48: ('G5', 5502)}; out = layers([{**{k: low[k] for k in (28, 31, 34, 37, 39)}, **{k: (MUSE, 'Finger Bass ' + n) for k, (n, _) in high.items()}}], 23, 60, (), kind='ring', long=5, release=250)
    for z in out:
        if z.root in high: z.how.update(hold=0, fall=100 / 2 ** (high[z.root][1] / 1200))
    return out
def nylon(st): return layers([names(st.inside('SpanishClassicalGuitar-SFZ+FLAC-20190618.7z', 'samples'), r'([A-G]#?\d)')], 28, 88, (), kind='ring', long=5, release=500)
def steel(st):
    a = [(40, 'E3', 6590), (45, 'A3', 6471), (50, 'D4', 6342), (55, 'G4', 6251), (59, 'B4', 6155), (64, 'E5', 6000), (69, 'A5', 5428), (71, 'B6', 5004), (76, 'E6', 3600), (84, 'Ext', 3102)]
    out = layers([{k: (MUSE, 'Steel Gtr ' + n) for k, n, _ in a}], 36, 90, (), kind='ring', long=6, release=500)
    for z in out: z.how.update(hold=0, fall=100 / 2 ** (next(t for k, _, t in a if k == z.root) / 1200))
    return out
def electric(st):
    f = st.inside('EGuitarFSBS-clean-SFZ+FLAC-20260807.7z', 'bridge')
    return layers([names(f, r'([A-G]#?\d)_s\d_soft_01'), names(f, r'([A-G]#?\d)_s\d_01')], 36, 90, (80,), kind='ring', long=6, mix=True, release=400)
def violins(st): return layers([vsco(st, 'Strings/Violin Section/susVib', 'VlnEns_susVib_', 'G2 B2 D3 F#3 A3 C4 E4 G4 B4 D5', e) for e in ('_v1.wav', '_v2.wav')], 55, 90, kind='held', cross=0.6, short=1.6, most=9, under=12, rise=0.03, release=500)
def cellos(st): return layers([vsco(st, 'Strings/Cello Section/susvib', 'susvib_', 'C1 E1 G1 B1 D2 F2 A2 C3 E3 G3 B3 D4 F4', e) for e in ('_v1_1.wav', '_v3_1.wav')], 36, 80, kind='held', cross=0.6, short=1.6, most=9, under=12, rise=0.03, release=600)
def violin(st): return layers([vsco(st, 'Strings/Solo Violin/Arco Vib', 'LLVln_ArcoVib_', 'G3 A3 C4 E4 G4 A4 C5 E5 G5 A5 C6 E6 G6 A6 C7', e, 1) for e in ('_p.wav', '_f.wav')], 55, 100, kind='held', cross=0.3, short=1.4, most=9, under=14, rise=0.015, mono=True, release=300)
def pizzicato(st):
    # Two takes of each note. This is the one whose players are more together.
    n = 'G2 A2 B2 D3 F#3 A3 C4 E4 G4 B4 D5'.split(); take = '12112121112', '22222112112'
    return layers([{key(k, 2): st.file('VSCO-2-CE', f'Strings/Violin Section/Pizz/VlnEns_Pizz_{k}_v{v + 1}_rr{r}.wav') for k, r in zip(n, take[v])} for v in (0, 1)], 55, 90, kind='ring', long=3, many=True, release=1500)
def harp(st):
    s = vsco(st, 'Strings/Harp', 'KSHarp_', 'D2 F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5 G5 B5 D6 F6 A6 B6 B1', '_mf.wav', 1); s.update(vsco(st, 'Strings/Harp', 'KSHarp_', 'E1 D7 F7', '_f.wav', 1)); s.update(vsco(st, 'Strings/Harp', 'KSHarp_', 'G1', '_mp.wav', 1))
    return layers([s], 24, 103, (), 4, kind='ring', long=5, release=2500)
def trumpet(st): return layers([vsco(st, 'Brass/Trumpet/sus', 'Sum_SHTrumpet_sus_', 'F2 A2 C3 D#3 G3 A#3 D4 F4 A4 C5', e) for e in ('_v1_rr1.wav', '_v3_rr1.wav')], 52, 86, kind='held', cross=0.25, short=1.2, mono=True, release=200)
def horn(st):
    soft = 'C1 D#1 G1 A#1 D2 F2 A2 C3'; s = vsco(st, 'Brass/F Horn/sus', 'MOHorn_sus_', 'A0 ' + soft + ' D4 F4', '_v1_1.wav'); return layers([s, {**vsco(st, 'Brass/F Horn/sus', 'MOHorn_sus_', 'A0 D4 F4', '_v1_1.wav'), **vsco(st, 'Brass/F Horn/sus', 'MOHorn_sus_', soft, '_v3_1.wav')}], 33, 79, kind='held', cross=0.25, short=1.2, mono=True, release=300)
def trombone(st):
    t = 'D#1 F1 A#1 D2 F2 C3 C#3 D#3 F3'; low = 'A#0 C#1'
    return layers([vsco(st, 'Brass/Tenor Trombone/sus', 'tenortbn_sus_', low + ' ' + t, '_v2_1.wav'), {**vsco(st, 'Brass/Tenor Trombone/sus', 'tenortbn_sus_', low, '_v2_1.wav'), **vsco(st, 'Brass/Tenor Trombone/sus', 'tenortbn_sus_', t, '_v3_1.wav')}], 33, 74, kind='held', cross=0.25, short=1.2, mono=True, release=220)
def flute(st): return layers([vsco(st, 'Woodwinds/Flute/susvib', 'LDFlute_susvib_', 'C3 E3 A3 C4 E4 A4 C5 E5 A5 C6', '_v1_1.wav')], 59, 98, (), kind='held', cross=0.3, short=1.4, mono=True, release=200)
def sax(st):
    f = 'Aerophones/Reed Aerophones/Tenor Saxophone/Non-Vibrato/BrettTenor_NV_Main_'; t = 'G#1 A#1 C2 D2 E2 F#2 G#2 A#2 C3 D3 E3 F#3 G#3 A#3 C4 D4 E4 F#4 G#4 A#4 C5 D5 E5'.split()
    return layers([{key(n, 2): st.file('VCSL', f'{f}{n}_{v}_rr1.wav') for n in t} for v in ('vl2', 'vl3')], 41, 91, kind='held', cross=0.25, short=1.2, mono=True, release=180)
def choir(st):
    a = [(39, 'D#3'), (42, 'F#3'), (45, 'G#3'), (48, 'C4'), (51, 'D#4'), (54, 'F#4'), (57, 'A4'), (60, 'C5'), (63, 'D#5'), (66, 'F#5'), (69, 'A5'), (72, 'C6'), (75, 'D#6'), (78, 'F#6'), (81, 'A6')]
    return layers([{k: (MUSE, f'Ahh Choir {n}-L', f'Ahh Choir {n}-R') for k, n in a}], 36, 84, (), kind='held', release=700)
def drums(st):
    kit = 'MuldjordKit-SFZ+FLAC-20201018.7z'; out = []
    def add(k, sounds, long, **how):
        edge = {3: [0, 60, 100, 127], 2: [0, 84, 127], 1: [0, 127]}[len(sounds)]
        out.extend(Zone(s, k, k, k, edge[i] + 1, edge[i + 1], kind='hit', long=long, release=0, **how) for i, s in enumerate(sounds))
    def own(folder, *numbers): by = {int(n.split('-')[0]): p for n, p in st.inside(kit, 'samples/' + folder).items()}; return [by[n] for n in numbers]
    def other(name): return [(MUSE, name)]
    add(35, own('KdrumL', 6, 15, 24), 1); add(36, own('KdrumR', 7, 16, 25), 1); add(38, own('Snare1', 15, 35, 53), 1.4); add(40, own('Snare2', 13, 37, 55), 1.4)
    add(42, own('HihatClosed', 10, 20, 28), 0.6); add(46, own('HihatOpen', 8, 18, 29), 1.7)
    add(50, own('Tom1', 3, 7, 11), 1.6); add(48, own('Tom1', 4, 8, 10), 1.7, shift=-2); add(47, own('Tom2', 4, 8, 13), 1.8); add(45, own('Tom2', 3, 7, 12), 1.8, shift=-2); add(43, own('Tom3', 5, 9, 15), 2); add(41, own('Tom4', 5, 9, 18), 2.2)
    add(49, own('CrashL', 4, 8), 4.5); add(57, own('CrashR', 4, 11), 4.5); add(52, own('China', 4, 11), 3.5); add(51, own('RideR', 4, 9), 4); add(59, own('RideL', 4, 9), 4); add(53, own('RideRBell', 4, 7), 3.5)
    # The kit has no rim, clap, pedal, tambourine, splash and cowbell. `under`: dB under the loud snare.
    for k, n, under, long in ((37, 'Rim Tap', 5, 0.5), (39, 'Clap', 4, 0.5), (44, 'Hi-Hat Foot', 14, 0.5), (54, 'Tambourine', 10, 0.6), (55, 'Splash', 7, 2.5), (56, 'Cow Bell', 7, 0.5)): add(k, other(n), long, under=under)
    return out
MIT = 'MuseScore_General by S. Christian Collins, from FluidR3 by Frank Wen and FluidR3Mono by Michael Cowgill, MIT, cut and converted'
INSTRUMENTS = {
    'real-grand': (grand, 'Salamander Grand Piano by Alexander Holm, CC BY 3.0, cut and converted'),
    'real-upright': (upright, ''), 'real-epiano': (epiano, 'Based on jRhodes3d by Jeffrey Learman, CC BY 4.0, cut and converted'), 'real-organ': (organ, ''), 'real-bass': (bass, 'The notes over D#2: ' + MIT), 'real-nylon': (nylon, ''),
    'real-steel': (steel, MIT), 'real-electric': (electric, ''), 'real-violins': (violins, ''), 'real-cellos': (cellos, ''), 'real-violin': (violin, ''), 'real-pizzicato': (pizzicato, ''), 'real-harp': (harp, ''),
    'real-trumpet': (trumpet, ''), 'real-horn': (horn, ''), 'real-trombone': (trombone, ''), 'real-flute': (flute, ''), 'real-sax': (sax, ''), 'real-choir': (choir, MIT),
    'real-drums': (drums, 'MuldjordKit by Lars Muldjord, FreePats version, CC BY 4.0, cut and converted. Six small parts: ' + MIT),
}

# ---- one sound ----
def read(st, z):
    """Sound, rate, loop."""
    if isinstance(z.source, str): x, rate = decode(z.source); return x, rate, z.how.get('loop')
    if not st.font: st.font = Font(st.package(z.source[0]))
    parts = [st.font.sample(n) for n in z.source[1:]]; n = min(len(p[0]) for p in parts); loop = parts[0][2]
    return np.concatenate([p[0][:n] for p in parts], 1), parts[0][1], loop if z.how['kind'] != 'hit' else None
def places(x, z):
    """Mono: the louder microphone, so that a solo sound stays in one place. Stereo: no side is much louder, and nothing goes away when a phone plays both sides as one."""
    if x.shape[1] == 1: return x
    l, r = (x ** 2).sum(0); c = float((x[:, 0] * x[:, 1]).sum() / math.sqrt(l * r + 1e-30))
    if z.how.get('mono'): return x[:, [int(r > l)]]
    side = db(((x[:, 0] - x[:, 1]) ** 2).sum()) - db(((x[:, 0] + x[:, 1]) ** 2).sum())
    if z.how.get('mix') or side < -18: return x.mean(1, keepdims=True)
    if z.how['kind'] == 'hit': return x
    want = z.how.get('tilt', 0) * (64.5 - z.root) / 43.5; g = np.clip(want - db(l / r), -8, 8) / 2; return x * np.array([10 ** (g / 20), 10 ** (-g / 20) * (-1 if c < -0.15 else 1)])
def sound(job):
    """All steps for one zone: the frames, the loop, and what was measured."""
    root, id, i = job; st = Store(root); z = INSTRUMENTS[id][0](st)[i]; how = z.how; kind = how['kind']; x, rate, loop = read(st, z); x = places(x, z); far = 0.0; how.setdefault('hold', None)
    if kind == 'hit':
        x, _ = begin(x, rate, 34); x = resample(x, rate / FS * 2 ** (how.get('shift', 0) / 12)); x = rumble(x, FS, 12, 24)
    elif kind == 'ring':
        if loop and how['hold'] is not None: x = unroll(x, rate, loop, how['hold'], how['fall'], how['long'] + 1)
        x, _ = begin(x, rate, 20); far = cents(x[rate // 20:], rate, z.root, how.get('wide', 70)); far = (far + period(x, rate, z.root, 0.08)) / 2 if how.get('many') else far; x = resample(x[:int((how['long'] + 1) * rate)], rate / FS * 2 ** (-far / 1200)); low = max(min(18, 0.4 * hz(z.root)), 0.03 * hz(z.root)); x = rumble(x, FS, low, 2 * low)
    elif loop:
        x, cut = begin(x, rate, 30, 0.004); s, e = loop[0] - cut, loop[1] - cut; far = cents(x[s:e], rate, z.root, near=30); step = rate / FS * 2 ** (-far / 1200); n = round((e - s) / step); step = (e - s) / n
        x = np.concatenate([x[:e], x[s:e], x[s:e], x[s:e]]); s = math.ceil(s / step) + FS // 5; x = rumble(resample(x, step), FS, 0.4 * hz(z.root), 0.7 * hz(z.root)); g = level(x, FS, 0.15); x *= (np.median(g) / g).clip(0.25, 4)[:, None] ** 0.7; loop = s, s + n; x = np.concatenate([x[:s + n], fade(x[s + np.arange(TAIL) % n], 512)])
    else:
        raw, _ = begin(x, rate, how.get('under', 20), how.get('rise', 0.004)); y, end = even(raw, rate); far = cents(y[rate // 3:max(rate, int(end * rate))], rate, z.root, near=45)
        for _ in range(4):
            x = rumble(resample(raw, rate / FS * 2 ** (-far / 1200)), FS, 0.45 * hz(z.root), 0.75 * hz(z.root)); x, _ = begin(x, FS, 50, how.get('rise', 0.004)); x, end = even(x, FS)
            like, s, e = find_loop(x, FS, z.root, min(end, how.get('most', 4.5)), how['short'], how['cross']); off = cents(x[s:e], FS, z.root, near=45)
            if abs(off) < 1: break
            far += off
        x = seam(x, s, e, how['cross'], FS); loop = s, e; how['like'] = like
    if kind in ('ring', 'hit'):
        x = x[:int(how['long'] * FS)]; p = power(x, FS, False); quiet = np.nonzero(p > p.max() * 10 ** -(6.0 if kind == 'hit' else 5.5))[0][-1] + 1; x = x[:quiet * (FS // 100)]; x = fade(x, int(min(1.6, len(x) / FS * 0.35) * FS)); loop = None
    top = float(np.abs(x).max()); return x.astype(np.float32) / top * 0.8, loop, dict(far=far, loud=loudness(x, FS) - db(top * top) + db(0.64), like=how.get('like'))
def vorbis(x, loop, quality):
    """The file, and the loop at the place where its two ends fit best after the coding: a loss is never the same at both ends."""
    n = str(x.shape[1]); f = subprocess.run(['sox', '-t', 'f32', '-r', str(FS), '-c', n, '-', '-t', 'ogg', '-C', str(quality), '-'], input=x.astype('<f4').tobytes(), stdout=subprocess.PIPE, check=True).stdout
    y = np.frombuffer(subprocess.run(['sox', '-t', 'ogg', '-', '-t', 'f32', '-'], input=f, stdout=subprocess.PIPE, check=True).stdout, '<f4').reshape(-1, x.shape[1]); assert len(y) == len(x)
    if loop:
        s, e = loop; w = 8; d = ((y[e:e + TAIL - 1024] - y[s:s + TAIL - 1024]).astype(np.float64) ** 2).sum(1); k = int(np.argmin(np.convolve(d, np.hanning(2 * w + 1), 'valid'))) + w; loop = s + k, e + k
    return f, loop

# ---- all sounds of an instrument ----
LOUD = -18.0  # dB: loudest 400 ms of each zone after `gain_db`
def gains(id, zones, loud):
    """`gain_db` of each zone. No peak goes over 0 dB, and neighbors differ by at most 0.35 dB for each key."""
    if id == 'real-drums':
        # The loud sounds keep the levels of the kit, the soft ones are as loud as they are. The highest peak is -3 dB.
        rough = [z.how['raw'] for z in zones]; snare = max(r for z, r in zip(zones, rough) if z.lo == 38); want = {}
        for z, r in zip(zones, rough): want[z.lo] = snare - z.how['under'] if 'under' in z.how else max(r, want.get(z.lo, -99))
        g = [want[z.lo] - l for z, l in zip(zones, loud)]; high = max(g); return [v - high + db(0.5) - db(0.64) for v in g]
    most = [min(LOUD, l + db(1 / 0.64)) for l in loud]
    return [min(m + 0.35 * abs(z.root - y.root) for m, y in zip(most, zones)) - l for z, l in zip(zones, loud)]
def pack(root, out, id, pool, quality):
    zones = INSTRUMENTS[id][0](Store(root)); made = pool.map(sound, [(root, id, i) for i in range(len(zones))], 1)
    if id == 'real-drums':
        for z, r in zip(zones, pool.map(raw, [(root, id, i) for i in range(len(zones))], 1)): z.how['raw'] = r
    g = gains(id, zones, [m[2]['loud'] for m in made]); files = pool.starmap(vorbis, [(m[0], m[1], quality) for m in made]); lines, at = [f'id {id}', f'credit {INSTRUMENTS[id][1]}'.rstrip()], 0
    for z, (x, _, _), v, (f, loop) in zip(zones, made, g, files):
        s, e = loop or (-1, -1); lines.append(f"zone {z.lo} {z.hi} {z.root} {z.lovel} {z.hivel} {x.shape[1]} {FS} {len(x)} {s} {e} {z.how['release']} {v:.2f} {at} {len(f)}"); at += len(f)
    head = ('\n'.join(lines) + '\n').encode(); os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, id + '.pack'), 'wb') as f: f.write(b'LBPACK01' + struct.pack('<I', len(head)) + head + b''.join(f for f, _ in files))
    print(id, len(zones), 'zones', round((at + len(head) + 12) / 1e6, 2), 'MB', flush=True); return zones, made
def raw(job): root, id, i = job; st = Store(root); x, rate, _ = read(st, INSTRUMENTS[id][0](st)[i]); return loudness(x, rate)

if __name__ == '__main__':
    if len(sys.argv) < 3: sys.exit(__doc__)
    with Pool(int(os.environ.get('JOBS', 3))) as pool:
        for id in sys.argv[3:] or INSTRUMENTS: pack(sys.argv[1], sys.argv[2], id, pool, float(os.environ.get('QUALITY', 5.5)))
