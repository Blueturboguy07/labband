import Capacitor
import CoreAudioKit
import CoreMIDI
import UIKit

/// All MIDI keyboards of the phone (USB, Bluetooth, other apps). It gives their bytes as they come: web/midi-in.ts reads them. Main thread only, but `read`.
final class Keyboards {
    /// `at`: the clock of the phone in ms when the bytes came.
    struct Part { let id: String, at: Double, bytes: [Int] }
    var heard: ([Part]) -> Void = { _ in }
    var changed: () -> Void = {}
    private(set) var list: [(id: String, name: String)] = []

    private var client = MIDIClientRef(), port = MIDIPortRef()
    private var sources: [MIDIEndpointRef] = []
    /// The parts that wait for the main thread. While it is busy, they go together.
    private var waiting: [Part] = []
    private let gate = NSLock()

    func start() {
        guard client == 0 else { return }
        MIDIClientCreateWithBlock("LabBand" as CFString, &client) { [weak self] note in
            if note.pointee.messageID == .msgSetupChanged { DispatchQueue.main.async { self?.look() } }
        }
        // The old way of the bytes, as a cable has them: Android gives the same, so one reader is enough.
        MIDIInputPortCreateWithBlock(client, "Keyboards" as CFString, &port) { [weak self] packets, source in
            self?.read(packets, Self.name(of: source))
        }
        look()
    }
    func stop() {
        if client != 0 { MIDIClientDispose(client) }
        (client, port, sources, list) = (0, 0, [], [])
    }

    private static func name(of source: UnsafeMutableRawPointer?) -> String { String(Int32(truncatingIfNeeded: Int(bitPattern: source))) }

    private func look() {
        // A keyboard whose plug is out can stay in the list of the phone. It is a new one when it comes back.
        let now = (0..<MIDIGetNumberOfSources()).map { MIDIGetSource($0) }.filter { source in
            var off: Int32 = 0
            MIDIObjectGetIntegerProperty(source, kMIDIPropertyOffline, &off)
            return source != 0 && off == 0
        }
        for old in sources where !now.contains(old) { MIDIPortDisconnectSource(port, old) }
        list = []
        for source in now {
            var id: Int32 = 0, name: Unmanaged<CFString>?
            MIDIObjectGetIntegerProperty(source, kMIDIPropertyUniqueID, &id)
            MIDIObjectGetStringProperty(source, kMIDIPropertyDisplayName, &name)
            if !sources.contains(source) { MIDIPortConnectSource(port, source, UnsafeMutableRawPointer(bitPattern: Int(id))) }
            list.append((String(id), name?.takeRetainedValue() as String? ?? "MIDI"))
        }
        sources = now
        changed()
    }

    /// The thread of CoreMIDI calls this.
    func read(_ packets: UnsafePointer<MIDIPacketList>, _ id: String) {
        let clock = Date().timeIntervalSince1970 * 1000, now = mach_absolute_time()
        var parts: [Part] = [], at = UnsafeRawPointer(packets) + MemoryLayout<MIDIPacketList>.offset(of: \.packet)!
        for _ in 0..<packets.pointee.numPackets {
            let packet = at.assumingMemoryBound(to: MIDIPacket.self), stamp = packet.pointee.timeStamp
            let bytes = UnsafeRawBufferPointer(start: at + MemoryLayout<MIDIPacket>.offset(of: \.data)!, count: Int(packet.pointee.length))
            let ago = stamp > 0 && stamp < now ? min(500, Double(now - stamp) * Self.tick) : 0
            parts.append(Part(id: id, at: clock - ago, bytes: bytes.map { Int($0) }))
            at = UnsafeRawPointer(MIDIPacketNext(packet))
        }
        gate.lock()
        let first = waiting.isEmpty
        waiting += parts
        gate.unlock()
        guard first, !parts.isEmpty else { return }
        DispatchQueue.main.async {
            self.gate.lock()
            let all = self.waiting
            self.waiting = []
            self.gate.unlock()
            self.heard(all)
        }
    }
    /// ms in one step of the clock of the processor.
    private static let tick: Double = { var t = mach_timebase_info_data_t(); mach_timebase_info(&t); return Double(t.numer) / Double(t.denom) / 1_000_000 }()
}

/// The plugin `Midi` of contracts/CONNECTOR.md.
@objc(MidiPlugin)
final class MidiPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    let identifier = "MidiPlugin"
    let jsName = "Midi"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(#selector(open(_:))), CAPPluginMethod(#selector(bluetooth(_:)))]
    let keyboards = Keyboards()

    private var names: [String: Any] { ["list": keyboards.list.map { ["id": $0.id, "name": $0.name] }] }

    @objc func open(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.keyboards.heard = { [weak self] parts in
                self?.notifyListeners("bytes", data: ["list": parts.map { ["id": $0.id, "at": $0.at, "bytes": $0.bytes] as [String: Any] }])
            }
            self.keyboards.changed = { [weak self] in if let self { self.notifyListeners("keyboards", data: self.names, retainUntilConsumed: true) } }
            self.keyboards.start()
            call.resolve(self.names)
        }
    }

    /// The iPhone shows its own list of the Bluetooth keyboards that are near.
    @objc func bluetooth(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else { return call.reject("busy", "busy") }
            let page = CABTMIDICentralViewController(), sheet = UINavigationController(rootViewController: page)
            page.navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { _ in sheet.dismiss(animated: true) })
            host.present(sheet, animated: true)
            call.resolve(["found": true])
        }
    }
}
