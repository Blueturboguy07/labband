import UIKit

/// Opens the window. No SwiftUI on purpose: a SwiftUI page that holds a UIKit controller makes the app need the library SwiftUICore
/// (Apple's list of symbols misses one entry), and iOS 16 and 17 do not have it. The app closed at its start there. scripts/ios-ipa.sh checks this.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let place = scene as? UIWindowScene else { return }
        open(place)
        arrive(scene, with: options)
    }

    /// What the app starts with: files from another app, or the menu of its icon.
    private func arrive(_ scene: UIScene, with options: UIScene.ConnectionOptions) {
        self.scene(scene, openURLContexts: options.urlContexts)
        if let item = options.shortcutItem { _ = IconMenu.take(item) }
    }

    func open(_ place: UIWindowScene) {
        let window = UIWindow(windowScene: place)
        self.window = window
        #if DEBUG
        window.rootViewController = CommandLine.arguments.contains("-selftest") ? SelfTestController() : CommandLine.arguments.contains("-page-test") ? PageTestController() : StudioViewController()
        #else
        window.rootViewController = StudioViewController()
        #endif
        StudioViewController.isHere = true
        window.makeKeyAndVisible()
    }

    /// What the scene of an older version came with (a file from another app, or the menu of the icon).
    private static var missed: UIScene.ConnectionOptions?

    /// Only the delegate of the scene gets the options, so the one of the older version has to pass them on.
    static func listen(to old: AnyClass?) {
        let start = #selector(UISceneDelegate.scene(_:willConnectTo:options:))
        guard let old, old != SceneDelegate.self, let method = class_getInstanceMethod(old, start) else { return }
        typealias Start = @convention(c) (AnyObject, Selector, UIScene, UISceneSession, UIScene.ConnectionOptions) -> Void
        let first = unsafeBitCast(method_getImplementation(method), to: Start.self)
        let block: @convention(block) (AnyObject, UIScene, UISceneSession, UIScene.ConnectionOptions) -> Void = { delegate, scene, session, options in
            missed = options
            first(delegate, start, scene, session, options)
        }
        method_setImplementation(method, imp_implementationWithBlock(block))
    }

    /// Takes a scene that has the delegate of an older version. Only one LabBand runs: a second one in the scene of the keyboard took the menu of the icon,
    /// and the files of other apps, away from the first one.
    static func take(_ scene: UIWindowScene) {
        if UIApplication.shared.connectedScenes.contains(where: { $0.delegate is SceneDelegate }) { return }
        let delegate = SceneDelegate()
        scene.delegate = delegate
        delegate.open(scene)
        if let missed { delegate.arrive(scene, with: missed) }
    }

    /// Tracks or ZIPs from another app.
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        for context in contexts where context.url.isFileURL { Incoming.take(context.url) }
    }

    /// The menu of the icon, while the app is open.
    func windowScene(_ scene: UIWindowScene, performActionFor item: UIApplicationShortcutItem, completionHandler done: @escaping (Bool) -> Void) {
        done(IconMenu.take(item))
    }
}
