import SwiftUI
import Capacitor

/// Capacitor finds npm plugins by itself. A plugin inside the app must be registered here.
class StudioViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StudioPlugin())
        bridge?.registerPluginInstance(PublikPlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        StudioViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
