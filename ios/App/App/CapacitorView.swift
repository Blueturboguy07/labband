import SwiftUI
import Capacitor

/// Capacitor finds npm plugins by itself. A plugin inside the app must be registered here.
class StudioViewController: CAPBridgeViewController {
    /// Main thread only. The app delegate asks before SwiftUI has put this controller into the window: then the phone is upright.
    static var isHere = false

    /// The open page has a layout for a phone on its side (`StudioPlugin.turn`). The app starts upright.
    var turns = false {
        didSet {
            guard turns != oldValue else { return }
            // UIKit asks the root controller and the app delegate, and the app delegate asks this controller (ApplicationDelegateProxy).
            // Do not ask for upright with requestGeometryUpdate: iOS keeps that wish, and the next page does not turn until the phone moves.
            setNeedsUpdateOfSupportedInterfaceOrientations()
            view.window?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
        }
    }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { turns ? .allButUpsideDown : .portrait }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StudioPlugin())
        bridge?.registerPluginInstance(PublikPlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        StudioViewController.isHere = true
        return StudioViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
