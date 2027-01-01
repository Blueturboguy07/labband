"""Test only, never merged. Runs LabBand and the small control app on a simulator, sends each behind Settings, and writes what the Mac and the system see.
usage: host.py <App.app> <iOS version, "" = newest> <short|full>"""
import glob, json, os, plistlib, queue, re, subprocess, sys, threading, time
app, want, size = sys.argv[1:4]
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AWAY = 15

def sh(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k).stdout.strip()
devices = json.loads(sh("xcrun", "simctl", "list", "devices", "available", "-j"))["devices"]
found = sorted(((tuple(map(int, re.findall(r"\d+", r.split("iOS-")[1]))), d["udid"], d["name"]) for r, ds in devices.items() if "iOS-" in r for d in ds if d["name"].startswith("iPhone")), key=lambda f: f[0], reverse=True)
version, phone, name = next(f for f in found if want in ("", str(f[0][0])))
label = ".".join(map(str, version))
out = f"{root}/build/probe/ios{label}"
os.makedirs(out, exist_ok=True)
host = open(f"{out}/host.txt", "w", buffering=1)
def note(text): host.write(f"{time.time():.3f} {text}\n")
def say(text): print(f"[iOS {label}] {text}", flush=True); note(text)
say(f"{name}, macOS {sh('sw_vers', '-productVersion')}, {os.cpu_count()} cores")

subprocess.run(["xcrun", "simctl", "boot", phone], capture_output=True)
subprocess.run(["xcrun", "simctl", "bootstatus", phone, "-b"], stdout=subprocess.DEVNULL)
control = f"{root}/build/Control.app"
if not os.path.exists(control + "/Control"):
    os.makedirs(control, exist_ok=True)
    subprocess.run(["cp", f"{root}/scripts/probe/Control.plist", control + "/Info.plist"], check=True)
    subprocess.run(["xcrun", "-sdk", "iphonesimulator", "swiftc", "-O", "-parse-as-library", "-swift-version", "5", "-target", "arm64-apple-ios16.0-simulator", "-o", control + "/Control", f"{root}/scripts/probe/Control.swift"], check=True)
    subprocess.run(["codesign", "-f", "-s", "-", control], check=True)
bundle = plistlib.load(open(app + "/Info.plist", "rb"))["CFBundleIdentifier"]
for a in (app, control): subprocess.run(["xcrun", "simctl", "install", phone, a], check=True)
subprocess.run(["xcrun", "simctl", "privacy", phone, "grant", "microphone", bundle])
predicate = 'process == "runningboardd" OR (process IN {"mediaserverd", "audiomxd", "SpringBoard"} AND (composedMessage CONTAINS[c] "labband" OR composedMessage CONTAINS[c] "control.back" OR composedMessage CONTAINS[c] "suspend")) OR (process IN {"App", "Control"} AND (subsystem BEGINSWITH "com.apple.coreaudio" OR subsystem BEGINSWITH "com.apple.runningboard" OR subsystem BEGINSWITH "com.apple.UIKit" OR subsystem CONTAINS "avfaudio"))'
system = subprocess.Popen(["xcrun", "simctl", "spawn", phone, "log", "stream", "--style", "compact", "--level", "info", "--predicate", predicate], stdout=open(f"{out}/system.txt", "w"), stderr=subprocess.STDOUT)

def run(title, target, args, trips_sampled=()):
    subprocess.run(["xcrun", "simctl", "terminate", phone, "com.apple.Preferences"], capture_output=True) # its first start in this run is a new one
    note(f"=== {title}")
    child = subprocess.Popen(["xcrun", "simctl", "launch", "--console", phone, target, *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", env={**os.environ, "SIMCTL_CHILD_PICTURES": out})
    lines, state = queue.Queue(), {"pid": None}
    def read():
        with open(f"{out}/out-{title}.txt", "w", buffering=1) as f:
            for line in child.stdout:
                f.write(f"{time.time():.3f} {line}")
                lines.put(line.rstrip())
        lines.put(None)
    def watch():
        while child.poll() is None:
            if not state["pid"] and (m := re.search(r"^(\d+)\s.*" + re.escape(target), sh("xcrun", "simctl", "spawn", phone, "launchctl", "list"), re.M)): state["pid"] = m[1]
            if pid := state["pid"]:
                ps = sh("ps", "-o", "state=,time=,%cpu=", "-p", pid)
                info = re.findall(r"suspend count[^\n]*|[^\n]*role[^\n]*", sh("sudo", "-n", "taskinfo", pid), re.I)
                note(f"ps {ps} load {os.getloadavg()[0]:.1f} {' | '.join(' '.join(i.split()) for i in info[:4])}")
            time.sleep(0.7)
    for f in (read, watch): threading.Thread(target=f, daemon=True).start()
    trip, end = 0, time.time() + 300
    while time.time() < end:
        try: line = lines.get(timeout=1)
        except queue.Empty: continue
        if line is None: break
        if re.match("TRIP|PROBE|FAIL", line): say(f"{title}: {line}")
        if line.startswith("AWAY"):
            trip += 1
            t = time.time()
            r = subprocess.run(["xcrun", "simctl", "launch", phone, "com.apple.Preferences"], capture_output=True, text=True)
            note(f"Settings start took {time.time() - t:.1f} s {r.stdout.strip()} {r.stderr.strip()}")
            t = time.time()
            if trip in trips_sampled and state["pid"]: subprocess.run(["sudo", "-n", "sample", state["pid"], "2", "10", "-file", f"{out}/sample-{title}-{trip}.txt"], capture_output=True)
            time.sleep(max(0, AWAY - (time.time() - t)))
            t = time.time()
            subprocess.run(["xcrun", "simctl", "launch", phone, target], capture_output=True)
            note(f"back took {time.time() - t:.1f} s")
    else: say(f"{title}: TIME IS OVER")
    subprocess.run(["xcrun", "simctl", "terminate", phone, target], capture_output=True)
    child.kill()

run("labband-mix", bundle, ["-selftest", "-probe", "mix"])
run("control-player", "test.control.back", ["-mode", "player", "-twice"])
run("control-none", "test.control.back", ["-mode", "none"])
run("control-engine-mix-silent", "test.control.back", ["-mode", "engine-mix-silent"])
if size == "full":
    for mode in ("player-mix", "engine", "engine-mix", "engine-silent"): run(f"control-{mode}", "test.control.back", ["-mode", mode])
run("labband-play", bundle, ["-selftest", "-probe", "play"], (2,))
if size == "full": run("labband-mic", bundle, ["-selftest", "-probe", "mic"])
system.terminate()
subprocess.run(["xcrun", "simctl", "shutdown", phone], capture_output=True)
