#!/usr/bin/env python3
"""Makes native/sounds/split-<part>.net, the four trained nets of the Splitter, from the "4 stems" model of Spleeter by Deezer (MIT).

  curl -LO https://github.com/deezer/spleeter/releases/download/v1.4.0/4stems.tar.gz
  python3 -I scripts/sounds/make-nets.py 4stems.tar.gz <folder for the nets>          makes the files
  python3 -I scripts/sounds/make-nets.py 4stems.tar.gz native/core/tests/nets.txt     the answers for the test of the core

Needs numpy. The model file is only data: nothing of it runs. A net is "LBNET001" and a zlib stream with small numbers first (little endian):
  13 layers (7 down, 6 up): u32 outputs, u32 inputs, u32 side, f32 scale for each output, i8 weights [output][input][y][x], f32 bias for each output
  11 norms (5 down, 6 up): f32 factor and f32 sum for each channel
The weights have 8 bits. TensorFlow pads a layer of 5 x 5 with steps of 2 by 1 before and 2 after.
"""
import hashlib, io, os, struct, sys, tarfile, zlib
import numpy as np

SOURCE = '3adb4a50ad4eb18c7c4d65fcf4cf2367a07d48408a5eb7d03cd20067429dfaa8'
PARTS = ('voice', 'drums', 'bass', 'other')     # the order in the model


def varint(b, i):
    v = s = 0
    while True:
        c = b[i]; i += 1; v |= (c & 127) << s; s += 7
        if c < 128: return v, i


def proto(b):
    """The fields of one protobuf message: {number: value}."""
    i, out = 0, {}
    while i < len(b):
        k, i = varint(b, i); kind = k & 7
        if kind == 0: v, i = varint(b, i)
        elif kind == 2: n, i = varint(b, i); v = b[i:i + n]; i += n
        else: n = 8 if kind == 1 else 4; v = b[i:i + n]; i += n
        out.setdefault(k >> 3, []).append(v)
    return out


def block(f, off, n):
    """One table of the index: names and values."""
    raw = f[off:off + n]; assert f[off + n] == 0, 'compressed'
    end = len(raw) - 4 - 4 * struct.unpack('<I', raw[-4:])[0]; i, key, out = 0, b'', []
    while i < end:
        a, i = varint(raw, i); b, i = varint(raw, i); c, i = varint(raw, i)
        key = key[:a] + raw[i:i + b]; i += b; out.append((key, raw[i:i + c])); i += c
    return out


def tables(path):
    """All tables of the checkpoint."""
    assert hashlib.sha256(open(path, 'rb').read()).hexdigest() == SOURCE, 'another file'
    with tarfile.open(path) as t: index, data = (t.extractfile(n).read() for n in ('model.index', 'model.data-00000-of-00001'))
    foot = index[-48:]; i = 0; at = []
    for _ in range(4): v, i = varint(foot, i); at.append(v)
    out = {}
    for _, h in block(index, *at[2:]):
        a, j = varint(h, 0); b, _ = varint(h, j)
        for name, v in block(index, a, b):
            g = proto(v)
            if not name or g[1][0] != 1: continue       # only floats
            shape = [proto(d).get(1, [0])[0] for d in proto(g.get(2, [b''])[0]).get(2, [])]; start = g.get(4, [0])[0]
            out[name.decode()] = np.frombuffer(data, '<f4', g[5][0] // 4, start).reshape(shape)
    return out


def net(t, k):
    """Net number k: [(weights [out][in][y][x], bias)] for 13 layers, [(factor, sum)] for 11 norms."""
    name = lambda base, i: f'{base}_{i}' if i else base
    layers = []
    for i in range(7): c = name('conv2d', k * 7 + i); layers.append((t[c + '/kernel'].transpose(3, 2, 0, 1), t[c + '/bias']))
    for i in range(6): c = name('conv2d_transpose', k * 6 + i); layers.append((t[c + '/kernel'].transpose(2, 3, 0, 1), t[c + '/bias']))
    norms = []
    for i in range(12):
        if i == 5: continue                             # this one has no use
        c = name('batch_normalization', k * 12 + i); g, b, m, v = (t[f'{c}/{x}'] for x in ('gamma', 'beta', 'moving_mean', 'moving_variance'))
        s = g / np.sqrt(v + 1e-3); norms.append((s, b - m * s))
    return layers, norms


def small(layers):
    """8 bits: (scale, whole numbers, bias)."""
    out = []
    for w, b in layers: s = (np.abs(w).max(axis=(1, 2, 3)) / 127).astype('<f4'); out.append((s, np.round(w / s[:, None, None, None]).astype(np.int8), b))
    return out


def raw(layers, norms):
    o = io.BytesIO()
    for s, w, b in small(layers): o.write(struct.pack('<III', *w.shape[:3]) + s.tobytes() + w.tobytes() + b.astype('<f4').tobytes())
    for s, b in norms: o.write(s.astype('<f4').tobytes() + b.astype('<f4').tobytes())
    return o.getvalue()


# ---- the same net in numpy, for the test ----
def down(x, w, b):
    x = np.pad(x, ((0, 0), (1, 2), (1, 2))); v = np.lib.stride_tricks.sliding_window_view(x, (5, 5), (1, 2))[:, ::2, ::2]
    return np.einsum('ihwyx,oiyx->ohw', v, w, optimize=True) + b[:, None, None]


def up(x, w, b):
    """Each input puts its 5 x 5 weights into the output, two steps apart. 1 row and column before and 2 after go away."""
    _, h, k = x.shape; o = np.zeros((w.shape[0], h * 2 + 3, k * 2 + 3))
    for y in range(5):
        for z in range(5): o[:, y:y + 2 * h:2, z:z + 2 * k:2] += np.tensordot(w[:, :, y, z], x, (1, 0))
    return o[:, 1:1 + 2 * h, 1:1 + 2 * k] + b[:, None, None]


def elu(x): return np.where(x > 0, x, np.expm1(np.minimum(x, 0)))


def run(layers, norms, x):
    q = [((s[:, None, None, None] * w).astype(np.float64), b.astype(np.float64)) for s, w, b in small(layers)]; n = [(s[:, None, None], b[:, None, None]) for s, b in norms]; keep = []
    for i in range(6):
        d = down(x, *q[i])
        if i < 5: keep.append(d); x = elu(d * n[i][0] + n[i][1])
    x = d
    for i in range(6):
        x = elu(up(x, *q[7 + i])) * n[5 + i][0] + n[5 + i][1]
        if i < 5: x = np.concatenate([keep[4 - i], x])
    w, b = q[6]; p = np.pad(x[0], 3); h, k = x[0].shape; o = np.zeros((2, h, k))
    for y in range(4):
        for z in range(4): o += w[:, 0, y, z, None, None] * p[y * 2:y * 2 + h, z * 2:z * 2 + k]
    return 1 / (1 + np.exp(-(o + b[:, None, None])))


def example():
    """The same numbers as in native/core/tests/nets.rs: a tone with harmonics that moves, hits, a low tone and a little of everything."""
    t, f = np.arange(64)[:, None], np.arange(1024)[None]; out = []
    for c in range(2):
        base = 21 + 3 * np.sin(t * 0.2); near = f / base - np.round(f / base)
        out.append(30 * np.exp(-(near * 9) ** 2) * np.exp(-f / 260) * (1 + 0.5 * np.cos(t * 0.31 + c)) + np.where(t % 16 < 2, 12 * np.exp(-f / 700), 0) + np.where(t % 32 < 24, 40 * np.exp(-((f - 5) / 1.5) ** 2), 0) + 0.05)
    return np.stack(out).astype(np.float64)


if __name__ == '__main__':
    t, to = tables(sys.argv[1]), sys.argv[2]
    if to.endswith('.txt'):
        x = example(); lines = ['# The mask of each net for the example, as the mean of 16 windows x 64 tones. scripts/sounds/make-nets.py made them with numpy.']
        for k, part in enumerate(PARTS): y = run(*net(t, k), x); m = y.reshape(2, 4, 16, 16, 64).mean((2, 4)); lines.append(part + ' ' + ' '.join(f'{v:.5f}' for v in m.ravel())); print(part, m.min(), m.max())
        open(to, 'w').write('\n'.join(lines) + '\n')
    else:
        for k, part in enumerate(PARTS):
            b = raw(*net(t, k)); z = b'LBNET001' + zlib.compress(b, 9); open(os.path.join(to, f'split-{part}.net'), 'wb').write(z); print(part, len(b), len(z), hashlib.sha256(z).hexdigest())
