package com.publikhq.soundtest

import android.annotation.SuppressLint
import android.app.Dialog
import android.graphics.Color
import android.os.Build
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/** The plugin of web/publik.ts: small values in private files without backup, and the sign-in page inside the app. */
@CapacitorPlugin(name = "Publik")
internal class PublikPlugin : Plugin() {
    private fun file(call: PluginCall): File? {
        val name = call.getString("name")?.takeIf { Regex("[a-z-]{1,20}").matches(it) } ?: return null
        return File(File(context.noBackupFilesDir, "publik").apply { mkdirs() }, name)
    }

    @PluginMethod
    fun read(call: PluginCall) {
        val file = file(call) ?: return call.reject("bad_name")
        call.resolve(JSObject().put("value", runCatching { file.readText() }.getOrNull() ?: JSObject.NULL))
    }

    @PluginMethod
    fun write(call: PluginCall) {
        val file = file(call) ?: return call.reject("bad_name")
        val value = call.getString("value")
        try {
            if (value == null) file.delete() else file.writeText(value)
            call.resolve()
        } catch (e: Exception) {
            call.reject("This phone could not keep its publik key.", "not_saved", e)
        }
    }

    /** The phone and its system, for a bug report: "Google Pixel 9, Android 16". */
    @PluginMethod
    fun about(call: PluginCall) {
        call.resolve(JSObject().put("name", "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}"))
    }

    /** publik's sign-in page. It closes itself at /embed/done and keeps no cookies. */
    @SuppressLint("SetJavaScriptEnabled")
    @PluginMethod
    fun signIn(call: PluginCall) {
        val url = call.getString("url")?.takeIf { it.startsWith("https://publikhq.com/embed/claim/") } ?: return call.reject("bad_url")
        activity.runOnUiThread {
            val dialog = Dialog(activity, android.R.style.Theme_Material_Light_NoActionBar)
            val web = WebView(activity)
            var done = false
            fun look(address: String?) {
                if (done || address?.startsWith("https://publikhq.com/embed/done") != true) return
                done = true
                dialog.dismiss()
            }
            web.settings.javaScriptEnabled = true
            web.settings.domStorageEnabled = true
            web.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.scheme != "https"
                override fun onPageFinished(view: WebView, address: String?) = look(address)
                override fun doUpdateVisitedHistory(view: WebView, address: String?, isReload: Boolean) = look(address)
            }
            val close = Button(activity, null, android.R.attr.borderlessButtonStyle).apply {
                text = call.getString("close") ?: "Close"
                isAllCaps = false
                setTextColor(Color.BLACK)
                setOnClickListener { dialog.dismiss() }
            }
            val page = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(Color.WHITE)
                addView(close, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { gravity = Gravity.END })
                addView(web, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            }
            // The page stays clear of the clock, the navigation bar and the keyboard.
            ViewCompat.setOnApplyWindowInsetsListener(page) { view, insets ->
                val edge = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
                view.setPadding(edge.left, edge.top, edge.right, edge.bottom)
                WindowInsetsCompat.CONSUMED
            }
            dialog.setContentView(page)
            IconMenu.clear = { dialog.dismiss() }
            dialog.setOnDismissListener {
                IconMenu.clear = null
                web.destroy()
                CookieManager.getInstance().removeAllCookies(null)
                call.resolve(JSObject().put("done", done))
            }
            dialog.show()
            dialog.window?.setLayout(MATCH_PARENT, MATCH_PARENT)
            web.loadUrl(url)
        }
    }
}
