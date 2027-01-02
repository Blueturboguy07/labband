package com.publikhq.soundtest

import android.app.Application
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.function.BooleanSupplier

/** Starts the updates from publikhq.com ([PublikUpdate]) before the first page. */
class LabBand : Application() {
    override fun onCreate() {
        super.onCreate()
        PublikUpdate.late = true
        PublikUpdate.busy = BooleanSupplier { !UpdatePlugin.free || Studio.copies || Studio.plays }
        // The Studio holds its sound open from the start, also in silence, and Android still hears it while it closes or opens again:
        // directly after the settings of Android, the update asked the person to stop a sound that nobody played. What must not stop is in `busy`.
        PublikUpdate.ownSound = BooleanSupplier { true }
        PublikUpdate.start(this, "labband")
    }
}

/** The plugin of web/update.ts. The page draws the card and the settings. Every method answers with the newest state. */
@CapacitorPlugin(name = "Update")
internal class UpdatePlugin : Plugin() {
    companion object {
        /** The page said that nothing runs and that the song is on the disk. A page that starts, starts again or is gone did not say it. */
        @Volatile var free = false
            private set
    }

    private val tell = Runnable { notifyListeners("change", state()) }
    private fun state() = JSObject.fromJSONObject(PublikUpdate.state())

    override fun load() {
        free = false
        PublikUpdate.listen(tell)
    }

    private var hears = false

    /** Not in load(): Capacitor calls that while it makes the Bridge, and replaces the list of listeners after it. */
    override fun handleOnStart() {
        if (hears) return
        hears = true
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageStarted(webView: WebView) { free = false }
            override fun onRenderProcessGone(webView: WebView, detail: RenderProcessGoneDetail): Boolean { free = false; return false }
        })
    }

    override fun handleOnDestroy() {
        free = false
        PublikUpdate.unlisten(tell)
    }

    /** All of the module belongs to the main thread. */
    private fun main(call: PluginCall, work: () -> Unit) = activity.runOnUiThread { work(); call.resolve(state()) }

    @PluginMethod fun state(call: PluginCall) = main(call) {}
    @PluginMethod fun update(call: PluginCall) = main(call) { PublikUpdate.update() }
    @PluginMethod fun later(call: PluginCall) = main(call) { PublikUpdate.later() }
    @PluginMethod fun ok(call: PluginCall) = main(call) { PublikUpdate.ok() }
    @PluginMethod fun check(call: PluginCall) = main(call) { PublikUpdate.check() }
    @PluginMethod fun automatic(call: PluginCall) = main(call) { PublikUpdate.setAutomatic(call.getBoolean("on") == true) }

    /** The page tells each change. "Not free" counts at once, before the main thread has time. */
    @PluginMethod
    fun free(call: PluginCall) {
        free = call.getBoolean("free") == true
        main(call) { if (free) PublikUpdate.free() }
    }
}
