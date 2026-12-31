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

    /// The page test of the simulator has its own (PageTestController).
    func makeStudio() -> StudioPlugin { StudioPlugin() }

    override func capacitorDidLoad() {
        let studio = makeStudio()
        bridge?.registerPluginInstance(studio)
        bridge?.registerPluginInstance(CameraPlugin(project: studio.audio.projectURL))
        bridge?.registerPluginInstance(PublikPlugin())
        bridge?.registerPluginInstance(MidiPlugin())
        bridge?.registerPluginInstance(ShotsPlugin())
        watchKeyboard()
    }

    private var covered: CGFloat = 0, stays: NSKeyValueObservation?

    /// The keyboard lies over the web view. WebKit then moves the whole page up to show the text line, and the buttons at the top go behind the clock.
    /// Here the page never moves. It hears how much of it the keyboard covers, and its free part gets smaller, as on Android (`keyboard` in web/wide.ts).
    /// The web view keeps its size: around the glass bar over the keyboard (iOS 26), a smaller one shows a strip in another color.
    private func watchKeyboard() {
        stays = webView?.scrollView.observe(\.contentOffset) { scroll, _ in
            if scroll.contentOffset != .zero { scroll.contentOffset = .zero }
        }
        for name in [UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardDidChangeFrameNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(keyboardMoves), name: name, object: nil)
        }
    }

    @objc private func keyboardMoves(_ note: Notification) {
        guard let window = view.window, let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue else { return }
        let top = view.convert(window.convert(end, from: window.screen.coordinateSpace), from: window).minY
        // A keyboard of a page on top (sign-in, share) is not for this page.
        let height = end.isEmpty || presentedViewController != nil ? 0 : max(0, view.bounds.maxY - max(0, top))
        guard height != covered else { return }
        covered = height
        bridge?.triggerWindowJSEvent(eventName: "keyboard", data: "{ height: \(height) }")
    }
}
