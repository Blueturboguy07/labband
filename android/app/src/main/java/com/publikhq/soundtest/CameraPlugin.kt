package com.publikhq.soundtest

import android.Manifest
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import java.util.concurrent.Executors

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

    /** The import of a film comes with a later version. */
    @PluginMethod
    fun pickFilm(call: PluginCall) = call.reject("not yet", "decode_failed")

    @PluginMethod
    fun join(call: PluginCall) {
        var told = 0L
        val join = Join(context) { part ->
            val now = System.nanoTime()
            if (now - told > 100_000_000) { told = now; notifyListeners("progress", JSObject().put("part", part)) }
        }
        joining = join
        work(call) {
            try {
                if ((call.getArray("overlays")?.length() ?: 0) > 0) throw CameraFault("encode_failed", "overlays come with a later version")
                if (join.stopped) throw CameraFault("cancelled")
                val film = mine(call.getString("film"), dir)
                val sound = mine(call.getString("sound"), project)
                val name = (call.getString("name") ?: "").replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), " ").trim().trimStart('.').take(80).ifEmpty { "Video Mix" }
                val target = File(dir, "$name.mp4")
                if (target == film) throw CameraFault("encode_failed", "the film has this name")
                val seconds = join.make(film, call.data.optDouble("cutMs"), sound, target)
                JSObject().put("path", target.path).put("seconds", seconds)
            } finally { if (joining === join) joining = null }
        }
    }
    @PluginMethod
    fun cancel(call: PluginCall) { joining?.stopped = true; call.resolve() }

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
        if (paths == null) dir.listFiles()?.forEach { it.delete() }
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
