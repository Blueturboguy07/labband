package com.publikhq.soundtest

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.webkit.JavascriptInterface
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSArray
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
import java.util.UUID
import kotlin.concurrent.thread

/** Commands with a thread of their own (`Studio.bring`). The core does not hold its lock in their long part. */
private val APART = listOf("bring.sound\"", "clip.hits\"", "project.").map { """{"cmd":"$it""" }

/** The plugin of contracts/CONNECTOR.md. The work is in [Studio]. */
@CapacitorPlugin(name = "Studio", permissions = [
    Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "mic"),
    Permission(strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = "files"),
])
internal class StudioPlugin : Plugin(), Studio.Listener {
    private val studio by lazy { Studio.get(context) }

    override fun load() {
        studio.listener = this
        studio.setFront(true)
        bridge.webView.addJavascriptInterface(Fingers(), "studioFingers")
        // After the answer of the file window: a song with a `late` sound has the files that once started the app.
        bridge.executeOnMainThread { if (late == null) shared(activity.intent) }
        IconMenu.open = report
    }

    /** "Report a Bug" in the menu of the app's icon. */
    private val report = { notifyListeners("report", JSObject(), true) }

    /** The short way for pads and keys: from the page to the core without the main thread, the plugin thread and the queue. */
    private inner class Fingers {
        @JavascriptInterface
        fun touch(track: String, note: Int, vel: Double): Boolean = studio.touch(track, note, vel.toFloat())
    }

    override fun handleOnNewIntent(intent: Intent) = shared(intent)

    /** Files that another app sends to LabBand. The web side can listen late, so the event waits for it. */
    private fun shared(intent: Intent?) {
        if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val uris = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            Intent.ACTION_VIEW -> listOfNotNull(intent.data) // "Open with"
            else -> return
        }
        activity.intent = Intent(Intent.ACTION_MAIN) // a restart of the page must not bring the files again
        incoming(uris)
    }

    /** The import page shows these files. */
    private fun incoming(uris: List<Uri>) {
        thread(name = "studio-shared") {
            val files = JSArray()
            for (uri in uris) runCatching { files.put(takeIn(uri)) }
            if (files.length() > 0) notifyListeners("incoming", JSObject().put("files", files), true)
        }
    }

    /** Brings a file into the folder `import`. Returns what the web side needs to know about it. */
    private fun takeIn(uri: Uri): JSObject {
        val name = studio.fileName(uri)
        val target = File(File(studio.projectDir, "import").apply { mkdirs() }, "${UUID.randomUUID()}.${studio.ending(name)}")
        studio.takeIn(uri, target)
        return JSObject().put("file", "import/${target.name}").put("name", name)
    }

    override fun live(json: String) = notifyListeners("live", JSObject().put("json", json))
    // Kept for a listener that comes late: a reply can hold a notice, and the core gives each notice only once.
    override fun state(reply: String) = notifyListeners("state", JSObject().put("reply", reply), true)
    override fun stream(running: Boolean, reason: String, mic: Boolean) = notifyListeners("stream", JSObject().put("running", running).put("reason", reason).put("mic", mic))

    override fun card(playing: Boolean, at: Double) = notifyListeners("card", JSObject().put("playing", playing).put("at", at))

    /** The song that the next Play may take behind other apps, and the words of its card. Without `title` it is the sound of a tool. */
    @PluginMethod
    fun card(call: PluginCall) {
        val word = { name: String -> call.getString(name) ?: "" }
        studio.song = call.getString("title")?.let { CardText(it, word("play"), word("pause"), word("close"), word("song")) }
        call.resolve()
    }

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
            val allowed = canRecord
            val answer = reply(studio.start(allowed, call.getBoolean("safe") == true))
            val fault = studio.micFault
            call.resolve(answer.put("mic", allowed && fault == null).put("fault", fault ?: ""))
        } catch (e: Exception) {
            call.reject(e.message ?: "The audio does not start", "audio_failed", e)
        }
    }

    @PluginMethod
    fun command(call: PluginCall) {
        val json = call.getString("json") ?: return call.reject("json is missing")
        // The other commands do not wait for a song that comes in or goes out, or for the search of its tempo.
        if (APART.any(json::startsWith)) thread(name = "studio-bring") { call.resolve(reply(studio.bring(json))) }
        else studio.post { call.resolve(reply(studio.command(json))) }
    }

    /** One line about the sound, for a bug report. */
    @PluginMethod
    fun facts(call: PluginCall) = call.resolve(JSObject().put("text", studio.facts()))

    /** The media volume of the phone. */
    @PluginMethod
    fun volume(call: PluginCall) = call.resolve(JSObject().put("volume", studio.volume()))

    /** The microphones, and the key of the chosen one ("" = the phone decides). */
    @PluginMethod
    fun inputs(call: PluginCall) = studio.post { call.resolve(microphones()) }

    @PluginMethod
    fun setInput(call: PluginCall) = studio.post {
        try {
            studio.setInput(call.getString("key") ?: "")
            call.resolve(microphones())
        } catch (e: Exception) { call.reject(e.message ?: "mic_failed", e.message ?: "mic_failed", e) }
    }

    /** The channel of the microphone in use: 1, 2 …, 0 = 1 + 2, -1 = 1 and 2 as left and right. */
    @PluginMethod
    fun setChannel(call: PluginCall) = studio.post {
        try {
            studio.setChannel(call.getInt("channel") ?: 1)
            call.resolve(microphones())
        } catch (e: Exception) { call.reject(e.message ?: "mic_failed", e.message ?: "mic_failed", e) }
    }

    private fun microphones(): JSObject {
        val (all, chosen) = studio.inputs()
        val (channels, channel) = studio.channels()
        val list = JSArray()
        for (x in all) list.put(JSObject().put("key", x.key).put("name", x.name).put("kind", x.kind))
        return JSObject().put("list", list).put("chosen", chosen).put("channels", channels).put("channel", channel).put("phone", studio.own())
    }

    /** Android opens the sound of all these. WhatsApp calls an MP3 file .mpeg, and a file without an ending is an octet-stream. */
    private val SOUNDS = arrayOf("audio/*", "application/ogg", "video/mp4", "video/quicktime", "video/3gpp", "video/webm", "video/x-matroska", "video/mpeg", "application/octet-stream")

    /** For a song: also ZIP and MIDI. Some file apps know no type for them and call them octet-stream. */
    private val SONGS = SOUNDS + arrayOf("application/zip", "application/x-zip-compressed", "application/x-midi")
    /** A ZIP or a project file for the open song goes to the import page, not to the decoder. */
    private val archive = Regex("\\.(zip|labband)$", RegexOption.IGNORE_CASE)

    /** The file for a track, when Android closed the app behind the file window. The page opens the song again and then asks for it. */
    @Volatile private var late: Uri? = null

    @PluginMethod
    fun pickAudio(call: PluginCall) {
        if (call.getBoolean("late") == true) return late.let { late = null; if (it == null) call.resolve(JSObject().put("cancelled", true)) else soundIn(call, it) }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, if (call.getBoolean("track") == true) SONGS else SOUNDS)
        window(call, intent, "audioPicked")
    }

    /** The file window is open. */
    @Volatile private var asking = false
    private fun window(call: PluginCall, intent: Intent, back: String) {
        if (asking) return call.resolve(JSObject().put("cancelled", true)) // a second fast tap: one window is enough
        asking = true
        try { startActivityForResult(call, intent, back) } catch (e: ActivityNotFoundException) {
            // The person switched off the app with the file window of Android. The error closed LabBand. Another app can have files too.
            try { startActivityForResult(call, Intent(intent).setAction(Intent.ACTION_GET_CONTENT), back) } catch (e: ActivityNotFoundException) { asking = false; call.reject("no window", "no_files") }
        }
    }

    @ActivityCallback
    private fun audioPicked(call: PluginCall?, result: ActivityResult) {
        asking = false
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject().put("cancelled", true))
        if (call.callbackId != PluginCall.CALLBACK_ID_DANGLING) return soundIn(call, uri)
        if (call.getBoolean("track") != true) return
        late = uri
        notifyListeners("late", JSObject(), true)
    }

    private fun soundIn(call: PluginCall, uri: Uri) {
        val track = call.getBoolean("track") == true || call.getBoolean("late") == true
        if (track && archive.containsMatchIn(studio.fileName(uri))) return filesIn(call, listOf(uri))
        notifyListeners("picked", JSObject())
        thread(name = "studio-import") {
            // The notes of a MIDI file go to the import page too.
            if (track && BeatDecoder.midi(context, uri)) return@thread takeAll(call, listOf(uri))
            studio.importAudio(uri, { notifyListeners("decoding", JSObject().put("file", "").put("part", it)) }) { answer ->
                answer.fold(
                    { call.resolve(reply(it)) },
                    { call.reject(it.message, (it as? ImportFault)?.code ?: "decode_failed") },
                )
            }
        }
    }

    /** Many files at once: sound, MIDI and ZIP. They come into the folder `import` of the project. */
    @PluginMethod
    fun pickFiles(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            .putExtra(Intent.EXTRA_MIME_TYPES, SONGS)
        window(call, intent, "filesPicked")
    }

    @ActivityCallback
    private fun filesPicked(call: PluginCall?, result: ActivityResult) {
        asking = false
        if (call == null) return
        val list = result.data?.clipData
        val uris = if (list != null) (0 until list.itemCount).mapNotNull { list.getItemAt(it).uri } else listOfNotNull(result.data?.data)
        if (result.resultCode != Activity.RESULT_OK || uris.isEmpty()) return call.resolve(JSObject().put("cancelled", true))
        // Android closed the app behind the file window and started it again for the answer. The page that asked is gone.
        if (call.callbackId == PluginCall.CALLBACK_ID_DANGLING) return incoming(uris)
        filesIn(call, uris)
    }

    private fun filesIn(call: PluginCall, uris: List<Uri>) {
        notifyListeners("picked", JSObject())
        thread(name = "studio-files") { takeAll(call, uris) }
    }

    private fun takeAll(call: PluginCall, uris: List<Uri>) {
        val files = JSArray()
        try {
            for (uri in uris) files.put(takeIn(uri))
            call.resolve(JSObject().put("files", files))
        } catch (e: Exception) {
            // The page never hears of the files before this one.
            for (i in 0 until files.length()) File(studio.projectDir, files.getJSONObject(i).getString("file")).delete()
            ImportFault.unread(e, "file").let { call.reject(it.message, it.code) }
        }
    }

    /** Turns a file of the folder `import` into raw floats next to it, and deletes the file. */
    @PluginMethod
    fun decode(call: PluginCall) {
        val source = File(studio.projectDir, call.getString("file") ?: return call.reject("file is missing")).canonicalFile
        if (source.parentFile != File(studio.projectDir, "import").canonicalFile || !source.isFile) return call.reject("The file is not here", "not_found")
        thread(name = "studio-decode") {
            val target = File(source.parentFile, "${source.nameWithoutExtension}.f32")
            try {
                val name = "import/${source.name}"
                val raw = BeatDecoder.decode(context, Uri.fromFile(source), target, small = true) { notifyListeners("decoding", JSObject().put("file", name).put("part", it)) }
                call.resolve(JSObject().put("file", "import/${target.name}").put("rate", raw.rate).put("channels", raw.channels).put("bits", raw.bits))
            } catch (e: Exception) {
                target.delete()
                ImportFault.unheard(e, source.extension, source).let { call.reject(it.message, it.code) }
            } finally {
                source.delete()
            }
        }
    }

    /** The copy of the last export in "Download": "" = it is there, else the reason why not. Behind the share sheet nobody reads a message, so the page hears of it when the person is back. */
    private var copied: String? = null
    override fun handleOnResume() { copied?.let { copied = null; notifyListeners("saved", JSObject().put("fault", it)) } }

    /** Android 8 and 9 ask before an app writes into "Download". One question for each start of the app is enough: the share sheet opens in any case. */
    private var asked = false
    private fun mayWrite() = Build.VERSION.SDK_INT >= 29 || getPermissionState("files") == PermissionState.GRANTED

    @PluginMethod
    fun share(call: PluginCall) {
        if (mayWrite() || asked) return shareNow(call)
        asked = true
        requestPermissionForAlias("files", call, "filesAnswer")
    }
    @PermissionCallback
    private fun filesAnswer(call: PluginCall) = shareNow(call)

    private fun shareNow(call: PluginCall) {
        val file = File(call.getString("path") ?: return call.reject("path is missing")).canonicalFile
        if (!file.path.startsWith(studio.projectDir.canonicalPath + File.separator) || !file.isFile) {
            return call.reject("The file is not in the project")
        }
        thread(name = "studio-share") {
            try {
                val item = if (call.getBoolean("m4a") == true) M4a.from(file) else file
                val copy = if (!mayWrite()) "files_denied" else try { Outside.download(context, item); "" } catch (e: CameraFault) { e.code }
                val type = when (item.extension) { "wav" -> "audio/wav"; "m4a" -> "audio/mp4"; "mp3" -> "audio/mpeg"; "flac" -> "audio/flac"; "ogg" -> "audio/ogg"; "mid" -> "audio/midi"; "jpg" -> "image/jpeg"; else -> "application/octet-stream" }
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", item)
                val send = Intent(Intent.ACTION_SEND).setType(type)
                    .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                send.clipData = ClipData.newRawUri(item.name, uri)
                activity.runOnUiThread {
                    try {
                        copied = copy
                        activity.startActivity(Intent.createChooser(send, null))
                        call.resolve()
                    } catch (e: Exception) {
                        // Without a sheet, the copy is still there.
                        if (copy.isEmpty()) { handleOnResume(); call.resolve() } else { copied = null; call.reject(e.message ?: "The share sheet does not open") }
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

    /** The back gesture takes no touch in this strip of the page: a slider has its handle at the edge of the screen. `high` 0 = no strip. Android takes at most 200 dp for each edge. */
    @PluginMethod
    fun strip(call: PluginCall) {
        val top = call.getDouble("top") ?: 0.0
        val high = call.getDouble("high") ?: 0.0
        activity.runOnUiThread {
            val web = bridge.webView
            if (Build.VERSION.SDK_INT >= 29) {
                web.systemGestureExclusionRects = if (high <= 0) emptyList() else listOf(Rect(0, (top * web.height).toInt(), web.width, ((top + high) * web.height).toInt()))
            }
            call.resolve()
        }
    }

    /** `free`: the open page has a layout for a phone on its side, so the auto rotate setting of the phone decides. Else the phone stays upright, like at the start (manifest).
     *  The manifest lists `orientation` and `screenSize` in configChanges: a turn restarts neither the activity nor the page. */
    @PluginMethod
    fun turn(call: PluginCall) {
        val free = call.getBoolean("free") == true
        val awake = call.getBoolean("awake") == true
        activity.runOnUiThread {
            // A swipe from the edge shows the hidden bars for a moment, over the page. They do not stay and make the page lower.
            WindowCompat.getInsetsController(activity.window, activity.window.decorView).systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            activity.requestedOrientation = if (free) ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            // The screen stays on in the whole Studio, like BandLab. A screen that goes off ends a take.
            if (awake) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            call.resolve()
        }
    }

    override fun handleOnStart() = studio.setFront(true)
    override fun handleOnStop() = studio.setFront(false)
    override fun handleOnDestroy() {
        if (studio.listener === this) { studio.listener = null; studio.pageGone() }
        if (IconMenu.open === report) IconMenu.open = null
    }

    private fun reply(text: String) = JSObject().put("reply", text)
}
