import UIKit
import Capacitor

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // iOS keeps the scene of the last start, with the name of its delegate, also over an update. It does not ask configurationForConnecting for it.
        // Up to 0.1.10 this delegate was SwiftUI's own, which opens no window in this app: the page stayed black. So the delegate is put right here.
        for session in application.openSessions where session.configuration.delegateClass != SceneDelegate.self {
            session.configuration.delegateClass = SceneDelegate.self
        }
        // The safety net: a scene that connected with another delegate gets ours, and the window.
        NotificationCenter.default.addObserver(forName: UIScene.willConnectNotification, object: nil, queue: nil) { note in
            guard let scene = note.object as? UIWindowScene else { return }
            DispatchQueue.main.async {
                if scene.delegate is SceneDelegate { return }
                let delegate = SceneDelegate()
                scene.delegate = delegate
                delegate.open(scene)
            }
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
