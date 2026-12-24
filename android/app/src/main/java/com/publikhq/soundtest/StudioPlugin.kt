package com.publikhq.soundtest

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.Intent
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import kotlin.concurrent.thread

/** The plugin of contracts/CONNECTOR.md. The work is in [Studio]. */
@CapacitorPlugin(name = "Studio", permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "mic")])
internal class StudioPlugin : Plugin(), Studio.Listener {
    private val studio by lazy { Studio.get(context) }

    override fun load() {
        studio.listener = this
        studio.setFront(true)
    }

    override fun live(json: String) = notifyListeners("live", JSObject().put("json", json))
    // Kept for a listener that comes late: a reply can hold a notice, and the core gives each notice only once.
    override fun state(reply: String) = notifyListeners("state", JSObject().put("reply", reply), true)
    override fun stream(running: Boolean, reason: String) =
        notifyListeners("stream", JSObject().put("running", running).put("reason", reason))

    @PluginMethod
    fun start(call: PluginCall) {
        if (getPermissionState("mic") == PermissionState.GRANTED) startNow(call)
        else requestPermissionForAlias("mic", call, "micAnswer")
    }

    @PermissionCallback
    private fun micAnswer(call: PluginCall) {
        if (getPermissionState("mic") == PermissionState.GRANTED) startNow(call)
        else call.reject("The app may not use the microphone", "mic_denied")
    }

    private fun startNow(call: PluginCall) = studio.post {
        try {
            call.resolve(reply(studio.start()))
        } catch (e: Exception) {
            call.reject(e.message ?: "The audio does not start", "audio_failed", e)
        }
    }

    @PluginMethod
    fun command(call: PluginCall) {
        val json = call.getString("json") ?: return call.reject("json is missing")
        studio.post { call.resolve(reply(studio.command(json))) }
    }

    @PluginMethod
    fun pickBeat(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("audio/*", "application/ogg"))
        startActivityForResult(call, intent, "beatPicked")
    }

    @ActivityCallback
    private fun beatPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject().put("cancelled", true))
        thread(name = "studio-import") {
            studio.importBeat(uri) { answer ->
                answer.fold(
                    { call.resolve(reply(it)) },
                    { call.reject("The file does not decode: ${it.message}", "decode_failed") },
                )
            }
        }
    }

    @PluginMethod
    fun share(call: PluginCall) {
        val file = File(call.getString("path") ?: return call.reject("path is missing")).canonicalFile
        if (!file.path.startsWith(studio.projectDir.canonicalPath + File.separator) || !file.isFile) {
            return call.reject("The file is not in the project")
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).setType(if (file.extension == "wav") "audio/wav" else "application/octet-stream")
            .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(file.name, uri)
        activity.runOnUiThread {
            try {
                activity.startActivity(Intent.createChooser(send, null))
                call.resolve()
            } catch (e: Exception) {
                call.reject(e.message ?: "The share sheet does not open")
            }
        }
    }

    override fun handleOnStart() = studio.setFront(true)
    override fun handleOnStop() = studio.setFront(false)
    override fun handleOnDestroy() {
        if (studio.listener === this) studio.listener = null
    }

    private fun reply(text: String) = JSObject().put("reply", text)
}
