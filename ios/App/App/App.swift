import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    @ViewBuilder private var root: some View {
        #if DEBUG
        if CommandLine.arguments.contains("-selftest") { SelfTestView() } else { CapacitorView() }
        #else
        CapacitorView()
        #endif
    }

    var body: some Scene {
        WindowGroup {
            root
                .ignoresSafeArea()
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
