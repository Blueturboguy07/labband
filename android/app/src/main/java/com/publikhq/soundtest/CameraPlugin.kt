package com.publikhq.soundtest

import android.Manifest
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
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
import java.util.concurrent.Executors
import kotlin.math.abs

/** The plugin `Camera` of contracts/CONNECTOR.md. The work is in [VideoCamera] and [Join]. */
@CapacitorPlugin(name = "Camera", permissions = [
    Permission(strings = [Manifest.permission.CAMERA], alias = "camera"),
    Permission(strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = "photos"),
])
internal class CameraPlugin : Plugin() {
    private val queue = Executors.newSingleThreadExecutor { Thread(it, "camera") }
    private val project by lazy { File(context.filesDir, "project").canonicalFile }
    private val dir by lazy { File(project, "video") }
    @Volatile private var joining: Join? = null
    @Volatile private var bringing: Bring? = null
    /** The picker is open. */
    @Volatile private var picking = false
    /** The film that a closed app got back from the picker. The page that asked for it is gone, and the new one deletes old films at its start. */
    @Volatile private var kept = emptyList<File>()
    internal val camera by lazy {
        val paper = runCatching { Color.parseColor(bridge.config.backgroundColor) }.getOrDefault(Color.BLACK)
        VideoCamera(activity, bridge.webView, paper, dir) { reason, film -> notifyListeners("ended", JSObject().put("reason", reason).put("film", film?.let(::told) ?: JSObject.NULL), true) }
    }

    /** One after the other. An error becomes its code. */
    private fun work(call: PluginCall, work: () -> JSObject?) = queue.execute {
        try { work().let { if (it == null) call.resolve() else call.resolve(it) } } catch (e: Exception) {
            val code = (e as? CameraFault)?.code ?: "camera_failed"
            call.reject(e.message ?: code, code, e)
        }
    }

    private fun told(film: Film) = JSObject().put("path", film.file.path).put("seconds", film.seconds).put("firstMs", film.firstMs).put("width", film.width).put("height", film.height)
    private fun told(lens: Lens) = JSObject().put("facing", if (lens.front) "front" else "back").put("both", lens.both).put("flash", lens.flash)
    private fun at(call: PluginCall): Place {
        val at = call.getObject("place") ?: throw CameraFault("camera_failed", "place is missing")
        return Place(at.optDouble("x", 0.0), at.optDouble("y", 0.0), at.optDouble("w", 0.0), at.optDouble("h", 0.0), at.optDouble("radius", 0.0))
    }

    @PluginMethod
    fun permission(call: PluginCall) {
        if (call.getBoolean("ask") == true && getPermissionState("camera") != PermissionState.GRANTED) requestPermissionForAlias("camera", call, "cameraAnswer")
        else cameraAnswer(call)
    }
    @PermissionCallback
    private fun cameraAnswer(call: PluginCall) {
        val state = when (getPermissionState("camera")) { PermissionState.GRANTED -> "granted"; PermissionState.PROMPT -> "ask"; else -> "denied" }
        call.resolve(JSObject().put("camera", state))
    }

    @PluginMethod
    fun open(call: PluginCall) = work(call) { told(camera.open(call.getString("facing") != "back", at(call))) }
    @PluginMethod
    fun place(call: PluginCall) = work(call) { camera.place(at(call)); null }
    @PluginMethod
    fun flip(call: PluginCall) = work(call) { told(camera.flip()) }
    @PluginMethod
    fun flash(call: PluginCall) = work(call) { JSObject().put("on", camera.flash(call.getBoolean("on") == true)) }
    @PluginMethod
    fun record(call: PluginCall) = work(call) { JSObject().put("firstMs", camera.record(call.data.optDouble("maxSeconds", 190.0))) }
    @PluginMethod
    fun mark(call: PluginCall) = call.resolve(JSObject().put("nowMs", camera.mark()))
    @PluginMethod
    fun stop(call: PluginCall) = work(call) { JSObject().put("film", camera.stop(call.getBoolean("discard") == true)?.let(::told) ?: JSObject.NULL) }
    @PluginMethod
    fun close(call: PluginCall) = work(call) { camera.close(); null }

    /** `progress` for the page, at most 10 times in a second. */
    private fun bar(): (Double) -> Unit {
        var told = 0L
        return { part ->
            val now = System.nanoTime()
            if (now - told > 100_000_000) { told = now; notifyListeners("progress", JSObject().put("part", part)) }
        }
    }

    @PluginMethod
    fun pickFilm(call: PluginCall) {
        if (picking || bringing != null) return call.reject("busy", "busy")
        picking = true
        val ask = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly)
        try { startActivityForResult(call, ActivityResultContracts.PickVisualMedia().createIntent(context, ask), "filmPicked") } catch (e: Exception) {
            picking = false
            call.reject("no app gives films: ${e.message}", "film_unread", e)
        }
    }

    @ActivityCallback
    private fun filmPicked(call: PluginCall?, result: ActivityResult) {
        picking = false
        if (call == null) return
        val uri = ActivityResultContracts.PickVisualMedia().parseResult(result.resultCode, result.data) ?: return call.resolve(JSObject().put("cancelled", true))
        val bring = Bring(context, bar())
        bringing = bring
        // Android closed the app behind the picker. The page is new and waits for no answer.
        val late = call.callbackId == PluginCall.CALLBACK_ID_DANGLING
        if (!late) notifyListeners("picked", JSObject())
        work(call) {
            try {
                val got = bring.make(uri, call.data.optDouble("maxSeconds", 180.0), dir)
                val sound = got.sound?.let { JSObject().put("path", it.file.path).put("rate", it.rate).put("channels", it.channels) }
                val name = Studio.get(context).fileName(uri).substringBeforeLast('.')
                val answer = JSObject().put("film", told(got.film).put("firstMs", JSObject.NULL)).put("sound", sound ?: JSObject.NULL).put("name", name).put("cut", got.cut)
                if (late) {
                    kept = listOfNotNull(got.film.file, got.sound?.file)
                    notifyListeners("brought", answer, true)
                }
                answer
            } finally { if (bringing === bring) bringing = null }
        }
    }

    /** The one PNG with all texts and stickers, or null. */
    private fun overlay(call: PluginCall): Bitmap? {
        val list = call.getArray("overlays") ?: return null
        if (list.length() == 0) return null
        val one = list.getJSONObject(0)
        if (list.length() > 1 || listOf("x" to .5, "y" to .5, "w" to 1.0, "h" to 1.0).any { (key, value) -> abs(one.optDouble(key) - value) > 1e-6 || one.optDouble(key).isNaN() } || one.optDouble("turn", 0.0) != 0.0 || one.has("from") || one.has("to"))
            throw CameraFault("encode_failed", "only one overlay over the whole picture")
        val data = try { Base64.decode(one.getString("png"), Base64.DEFAULT) } catch (e: IllegalArgumentException) { throw CameraFault("encode_failed", "the overlay is no base64", e) }
        return BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inScaled = false }) ?: throw CameraFault("encode_failed", "the overlay is no PNG")
    }

    @PluginMethod
    fun join(call: PluginCall) {
        val join = Join(context, bar())
        joining = join
        work(call) {
            try {
                if (join.stopped) throw CameraFault("cancelled")
                val film = mine(call.getString("film"), dir)
                val sound = mine(call.getString("sound"), project)
                val name = (call.getString("name") ?: "").replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), " ").trim().trimStart('.').take(80).ifEmpty { "Video Mix" }
                val target = File(dir, "$name.mp4")
                if (target == film) throw CameraFault("encode_failed", "the film has this name")
                val seconds = join.make(film, call.data.optDouble("cutMs"), sound, target, overlay(call))
                JSObject().put("path", target.path).put("seconds", seconds)
            } finally { if (joining === join) joining = null }
        }
    }
    @PluginMethod
    fun cancel(call: PluginCall) { joining?.stopped = true; bringing?.stopped = true; call.resolve() }

    @PluginMethod
    fun save(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("photos") != PermissionState.GRANTED) requestPermissionForAlias("photos", call, "photosAnswer")
        else saveNow(call)
    }
    @PermissionCallback
    private fun photosAnswer(call: PluginCall) = if (getPermissionState("photos") == PermissionState.GRANTED) saveNow(call) else call.reject("photos_denied", "photos_denied")
    private fun saveNow(call: PluginCall) = work(call) { Photos.save(context, mine(call.getString("path"), dir)); null }

    @PluginMethod
    fun share(call: PluginCall) = work(call) {
        val file = mine(call.getString("path"), dir)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).setType("video/mp4").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(file.name, uri)
        activity.startActivity(Intent.createChooser(send, null))
        null
    }

    @PluginMethod
    fun drop(call: PluginCall) = work(call) {
        val paths = call.getArray("paths")
        if (paths == null) dir.listFiles()?.forEach { if (it !in kept) it.delete() }
        else for (i in 0 until paths.length()) runCatching { mine(paths.getString(i), dir).delete() }
        null
    }

    /** A file in this folder, or `not_found`. */
    private fun mine(path: String?, folder: File): File {
        val file = File(path ?: throw CameraFault("not_found")).canonicalFile
        if (!file.path.startsWith(folder.path + File.separator) || !file.isFile) throw CameraFault("not_found")
        return file
    }

    override fun handleOnStop() = camera.leave()
    override fun handleOnDestroy() { queue.execute { runCatching { camera.close() } }; queue.shutdown() }
}

/** The videos of the phone, folder "Movies/LabBand". */
internal object Photos {
    fun save(context: Context, file: File) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                val store = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, file.name)
                    put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                    put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/LabBand")
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
                val uri = store.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values) ?: throw CameraFault("disk_error", "no entry")
                try {
                    store.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
                    store.update(uri, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
                } catch (e: Exception) { store.delete(uri, null, null); throw e }
            } else {
                @Suppress("DEPRECATION")
                val folder = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "LabBand").apply { mkdirs() }
                val target = generateSequence(1) { it + 1 }.map { File(folder, if (it == 1) file.name else "${file.nameWithoutExtension} ($it).mp4") }.first { !it.exists() }
                try { file.copyTo(target) } catch (e: Exception) { target.delete(); throw e }
                MediaScannerConnection.scanFile(context, arrayOf(target.path), arrayOf("video/mp4"), null)
            }
        } catch (e: CameraFault) { throw e } catch (e: Exception) {
            val full = Environment.getExternalStorageDirectory().usableSpace < file.length() + 1_000_000
            throw CameraFault(if (full) "disk_full" else "disk_error", e.message ?: "the video is not saved", e)
        }
    }
}
