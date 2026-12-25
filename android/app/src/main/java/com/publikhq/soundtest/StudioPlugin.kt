package com.publikhq.soundtest

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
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

    private val canRecord get() = getPermissionState("mic") == PermissionState.GRANTED

    /** Without `mic` the stream only plays, and Android asks nothing. When the user says no, the stream plays on. */
    @PluginMethod
    fun start(call: PluginCall) {
        if (canRecord || call.getBoolean("mic") != true) startNow(call)
        else requestPermissionForAlias("mic", call, "micAnswer")
    }

    @PermissionCallback
    private fun micAnswer(call: PluginCall) = startNow(call)

    private fun startNow(call: PluginCall) = studio.post {
        try {
            val mic = canRecord
            call.resolve(reply(studio.start(mic)).put("mic", mic))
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
    fun pickAudio(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("audio/*", "application/ogg", "video/mp4", "video/quicktime"))
        startActivityForResult(call, intent, "audioPicked")
    }

    @ActivityCallback
    private fun audioPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject().put("cancelled", true))
        notifyListeners("picked", JSObject())
        thread(name = "studio-import") {
            studio.importAudio(uri) { answer ->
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
        thread(name = "studio-share") {
            try {
                val item = if (call.getBoolean("m4a") == true) M4a.from(file) else file
                val type = when (item.extension) { "wav" -> "audio/wav"; "m4a" -> "audio/mp4"; "mid" -> "audio/midi"; else -> "application/octet-stream" }
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", item)
                val send = Intent(Intent.ACTION_SEND).setType(type)
                    .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                send.clipData = ClipData.newRawUri(item.name, uri)
                activity.runOnUiThread {
                    try {
                        activity.startActivity(Intent.createChooser(send, null))
                        call.resolve()
                    } catch (e: Exception) {
                        call.reject(e.message ?: "The share sheet does not open")
                    }
                }
            } catch (e: Exception) {
                call.reject(e.message ?: "The file does not encode", "encode_failed", e)
            }
        }
    }

    // `hold`: the strong click when a hold opens a menu. `switch`: a light tick, which only the iPhone has.
    private val vibrator by lazy { context.getSystemService(Vibrator::class.java) }

    @PluginMethod
    fun haptic(call: PluginCall) {
        if (call.getString("kind") == "hold" && vibrator?.hasVibrator() == true) {
            vibrator.vibrate(
                if (Build.VERSION.SDK_INT >= 29) VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK)
                else VibrationEffect.createOneShot(20, VibrationEffect.DEFAULT_AMPLITUDE)
            )
        }
        call.resolve()
    }

    override fun handleOnStart() = studio.setFront(true)
    override fun handleOnStop() = studio.setFront(false)
    override fun handleOnDestroy() {
        if (studio.listener === this) studio.listener = null
    }

    private fun reply(text: String) = JSObject().put("reply", text)
}
