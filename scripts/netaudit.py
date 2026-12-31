# Never merged. Each place in the Google classes of the APK that could use the network, another app or a downloaded program. Input: dexdump -d
import re, sys
GOOGLE = ('com.google.mlkit.', 'com.google.android.', 'com.google.firebase.', 'com.google.common.', 'com.google.')
WAY = re.compile(r'Ljava/net/|Ljavax/net/|Landroid/net/(?!Uri)|DownloadManager|Landroid/webkit/|Ldalvik/system/|\.(bindService|bindServiceAsUser|startService|startForegroundService|sendBroadcast|startActivity|schedule|enqueue)\b|Landroid/app/job/|Lcom/google/android/datatransport/')
where, seen, classes = '', {}, set()
for line in sys.stdin:
    m = re.search(r"\|\[[0-9a-f]+\] ([\w.$-]+)\.([\w$<>-]+):", line)
    if m:
        where = m[1] + '.' + m[2]
        if where.startswith(GOOGLE): classes.add(m[1])
        continue
    if not where.startswith(GOOGLE) or '|' not in line: continue
    code = line.split('|', 1)[1]
    if WAY.search(code) or re.search(r'const-string.*https?:', code):
        what = re.sub(r' // .*', '', re.sub(r'^[0-9a-f]+: ', '', code.strip()))
        what = re.sub(r'\{[^}]*\},? ?|\bv\d+,? ?', '', what)
        seen.setdefault(where, []).append(what)
print(len(classes), 'classes of Google')
for w, l in sorted(seen.items()):
    for c in dict.fromkeys(l): print(w, '|', c)
