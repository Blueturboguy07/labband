import UIKit
import Capacitor

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // iOS keeps the scene of the last start, with its delegate, also over an update. It does not ask configurationForConnecting for it.
        // Up to 0.1.10 this delegate was SwiftUI's own. It opens no window in this app: the page stayed black. So ours takes over the scene.
        for session in application.openSessions { SceneDelegate.listen(to: session.configuration.delegateClass) }
        NotificationCenter.default.addObserver(forName: UIScene.willConnectNotification, object: nil, queue: nil) { note in
            // The keyboard has a scene too. It is not a window of the app.
            guard let scene = note.object as? UIWindowScene, scene.session.role == .windowApplication else { return }
            DispatchQueue.main.async { SceneDelegate.take(scene) }
        }
        return true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        guard StudioViewController.isHere else { return .portrait }
        return ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
