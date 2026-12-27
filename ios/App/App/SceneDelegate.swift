import UIKit

/// Opens the window. No SwiftUI on purpose: a SwiftUI page that holds a UIKit controller makes the app need the library SwiftUICore
/// (Apple's list of symbols misses one entry), and iOS 16 and 17 do not have it. The app closed at its start there. scripts/ios-ipa.sh checks this.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let place = scene as? UIWindowScene else { return }
        open(place)
        self.scene(scene, openURLContexts: options.urlContexts)
    }

    func open(_ place: UIWindowScene) {
        let window = UIWindow(windowScene: place)
        self.window = window
        #if DEBUG
        window.rootViewController = CommandLine.arguments.contains("-selftest") ? SelfTestController() : StudioViewController()
        #else
        window.rootViewController = StudioViewController()
        #endif
        StudioViewController.isHere = true
        window.makeKeyAndVisible()
    }

    /// Tracks or ZIPs from another app.
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        for context in contexts where context.url.isFileURL { Incoming.take(context.url) }
    }
}
