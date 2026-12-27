import UIKit
import Capacitor

/// Capacitor finds npm plugins by itself. A plugin inside the app must be registered here.
class StudioViewController: CAPBridgeViewController {
    /// Main thread only. The app delegate asks before this controller is in the window: then the phone is upright.
    static var isHere = false

    /// The open page has a layout for a phone on its side (`StudioPlugin.turn`). The app starts upright.
    var turns = false {
        didSet {
            guard turns != oldValue else { return }
            // UIKit asks this controller and the app delegate, and the app delegate asks this controller too (ApplicationDelegateProxy).
            // Do not ask for upright with requestGeometryUpdate: iOS keeps that wish, and the next page does not turn until the phone moves.
            setNeedsUpdateOfSupportedInterfaceOrientations()
        }
    }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { turns ? .allButUpsideDown : .portrait }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StudioPlugin())
        bridge?.registerPluginInstance(PublikPlugin())
    }
}
