import Capacitor
import Security
import UIKit
import WebKit

/// The `Publik` plugin of web/publik.ts: small values in the Keychain, and the sign-in page inside the app.
@objc(PublikPlugin)
final class PublikPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    let identifier = "PublikPlugin"
    let jsName = "Publik"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(#selector(read(_:))),
        CAPPluginMethod(#selector(write(_:))),
        CAPPluginMethod(#selector(signIn(_:))),
        CAPPluginMethod(#selector(about(_:))),
    ]

    private func item(_ name: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.publikhq.soundtest.publik", kSecAttrAccount: name]
    }

    @objc func read(_ call: CAPPluginCall) {
        guard let name = call.getString("name") else { return call.reject("missing_name") }
        var query = item(name)
        query[kSecReturnData] = true
        var found: CFTypeRef?
        SecItemCopyMatching(query as CFDictionary, &found)
        // Always an answer with `value`: `resolve()` without data gives `undefined` to the page.
        let value = (found as? Data).flatMap { String(data: $0, encoding: .utf8) }
        call.resolve(["value": value as Any? ?? NSNull()])
    }

    @objc func write(_ call: CAPPluginCall) {
        guard let name = call.getString("name") else { return call.reject("missing_name") }
        SecItemDelete(item(name) as CFDictionary)
        guard let value = call.getString("value") else { return call.resolve() }
        var new = item(name)
        new[kSecValueData] = Data(value.utf8)
        new[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(new as CFDictionary, nil)
        if status == errSecSuccess { call.resolve() } else { call.reject("This phone could not keep its publik key (\(status)).", "not_saved") }
    }

    /// The phone and its system, for a bug report: "iPhone18,3, iOS 26.1".
    @objc func about(_ call: CAPPluginCall) {
        var info = utsname()
        uname(&info)
        let model = withUnsafeBytes(of: info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        DispatchQueue.main.async { call.resolve(["name": "\(model), iOS \(UIDevice.current.systemVersion)"]) }
    }

    @objc func signIn(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), text.hasPrefix("https://publikhq.com/embed/claim/"), let url = URL(string: text) else { return call.reject("bad_url") }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else { return call.reject("busy") }
            let page = SignInPage(url: url, close: call.getString("close") ?? "Close") { call.resolve(["done": $0]) }
            let sheet = UINavigationController(rootViewController: page)
            sheet.modalPresentationStyle = .fullScreen
            host.present(sheet, animated: true)
        }
    }
}

/// publik's sign-in page. It keeps no cookies. It closes itself at /embed/done.
private final class SignInPage: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let url: URL
    private let close: String
    private var onEnd: ((Bool) -> Void)?
    private var watch: NSKeyValueObservation?

    init(url: URL, close: String, onEnd: @escaping (Bool) -> Void) {
        self.url = url
        self.close = close
        self.onEnd = onEnd
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { nil }

    override func loadView() {
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: .zero, configuration: setup)
        web.navigationDelegate = self
        web.uiDelegate = self
        view = web
        overrideUserInterfaceStyle = .light
        view.backgroundColor = .white
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: close, primaryAction: UIAction { [weak self] _ in self?.end(false) })
        // The page can change its address without a new load.
        watch = web.observe(\.url) { [weak self] web, _ in
            if web.url?.host == "publikhq.com", web.url?.path.hasPrefix("/embed/done") == true { self?.end(true) }
        }
        web.load(URLRequest(url: url))
        IconMenu.clear = { [weak self] in self?.end(false) }
    }

    private func end(_ done: Bool) {
        guard let onEnd else { return }
        self.onEnd = nil
        dismiss(animated: true) { onEnd(done) }
    }

    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let scheme = action.request.url?.scheme else { return .cancel }
        return scheme == "https" || scheme == "about" ? .allow : .cancel
    }

    /// A link that asks for a new window opens in this page.
    func webView(_ web: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.request.url?.scheme == "https" { web.load(action.request) }
        return nil
    }
}
