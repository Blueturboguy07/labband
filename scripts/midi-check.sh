#!/bin/bash
# The keyboards of MidiPlugin.swift with the real CoreMIDI of a Mac: a keyboard that is offline at the start plays when it comes online.
# Two times: with the list of the Mac, which leaves out a source that is offline, and with a list that keeps it.
#   scripts/midi-check.sh
cd "$(dirname "$0")/.." || exit 1
dir=$(mktemp -d); trap 'rm -r "$dir"' EXIT
{ echo 'import CoreMIDI'; echo 'import Foundation'
  sed -n '/^final class Keyboards {/,/^}/p' ios/App/App/Studio/MidiPlugin.swift
  cat <<'SWIFT'
func wait(_ until: () -> Bool) { let end = Date() + 2; while !until() && Date() < end { RunLoop.main.run(until: Date() + 0.02) } }
var bad = 0
func check(_ what: String, _ ok: Bool) { print(ok ? "ok  " : "BAD ", what); if !ok { bad += 1 } }
var client = MIDIClientRef(), source = MIDIEndpointRef()
MIDIClientCreateWithBlock("Test" as CFString, &client, nil)
let name = "Test Keyboard \(getpid())"
guard MIDISourceCreate(client, name as CFString, &source) == noErr else { print("no keyboard of our own here"); exit(1) }
/// The class above asks these two, not the ones of CoreMIDI.
let keeps = CommandLine.arguments.contains("keeps")
func MIDIGetNumberOfSources() -> Int { CoreMIDI.MIDIGetNumberOfSources() + (keeps && hidden ? 1 : 0) }
func MIDIGetSource(_ i: Int) -> MIDIEndpointRef { i < CoreMIDI.MIDIGetNumberOfSources() ? CoreMIDI.MIDIGetSource(i) : source }
var hidden: Bool { !(0..<CoreMIDI.MIDIGetNumberOfSources()).contains { CoreMIDI.MIDIGetSource($0) == source } }
func plug(_ on: Bool) { MIDIObjectSetIntegerProperty(source, kMIDIPropertyOffline, on ? 0 : 1) }
plug(false)
let keyboards = Keyboards()
var bytes: [Int] = []
keyboards.heard = { bytes += $0.flatMap(\.bytes) }
var listed: Bool { keyboards.list.contains { $0.name.contains(name) } }
func press() -> Int { bytes = []; var list = MIDIPacketList(), next = MIDIPacketListInit(&list); next = MIDIPacketListAdd(&list, MemoryLayout<MIDIPacketList>.size, next, mach_absolute_time(), 3, [0x90, 60, 100]); MIDIReceived(source, &list); wait { !bytes.isEmpty }; RunLoop.main.run(until: Date() + 0.1); return bytes.count }
keyboards.start()
check("offline at the start: not in the list", !listed)
for turn in 1...2 {
    plug(true); wait { listed }
    check("online \(turn): in the list", listed)
    let got = press()
    check("online \(turn): a key arrives one time (\(got) bytes)", got == 3)
    plug(false); wait { !listed }
    check("offline \(turn): it leaves the list", !listed)
}
keyboards.stop(); MIDIEndpointDispose(source)
exit(bad == 0 ? 0 : 1)
SWIFT
} > "$dir/main.swift"
swiftc -O -o "$dir/check" "$dir/main.swift" && "$dir/check" && echo "- a list that keeps offline sources" && "$dir/check" keeps
