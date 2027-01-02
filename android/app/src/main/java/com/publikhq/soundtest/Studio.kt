package com.publikhq.soundtest

import android.Manifest
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.AssetFileDescriptor
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.Process
import android.provider.OpenableColumns
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.log10
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

/**
 * Owns the core and the audio stream for the whole life of the process.
 *
 * The core is never destroyed: a new activity uses the same one, so no callback can meet a dead core.
 * All commands and all changes of the stream run on `queue`, one after the other.
 */
internal class Studio private constructor(private val context: Context) {
    interface Listener {
        fun live(json: String)
        fun state(reply: String)
        /** `mic`: the microphone is open too. */
        fun stream(running: Boolean, reason: String, mic: Boolean)
        /** The song began or ended without the page: on the card of the phone, with a headset, or behind another app. `at`: its place in seconds. */
        fun card(playing: Boolean, at: Double)
    }

    companion object {
        private const val TAG = "Studio"
        /**
         * Raise this by 1 when the sound core needs clearly less time than before. Then each phone that left the fast way tries it one time again:
         * the slow way has about 0.15 s more delay. 1: after version 0.1.18.
         */
        const val CORE = 1
        @Volatile private var instance: Studio? = null
        fun get(context: Context): Studio =
            instance ?: synchronized(this) { instance ?: Studio(context.applicationContext).also { instance = it } }
        /** The stream of LabBand is open, perhaps in silence. */
        val sounds get() = instance?.running == true
        /** A song plays, perhaps behind another app. */
        val plays get() = instance?.shown == true
        /** Files of another app come in now. The page does not know them yet. */
        val copies get() = instance?.let { File(it.projectDir, "import").list()?.isNotEmpty() } == true
    }

    val projectDir = File(context.filesDir, "project")
    @Volatile var listener: Listener? = null

    private val audio = context.getSystemService(AudioManager::class.java)
    private val queue = Executors.newSingleThreadScheduledExecutor { Thread(it, "studio-commands") }
    private val timer = Executors.newSingleThreadScheduledExecutor { Thread(it, "studio-live") }

    @Volatile private var core = 0L
    @Volatile private var running = false

    // Only `queue` uses these.
    private var wanted = false      // `start` ran
    private var mic = false         // the user allowed the microphone, and the Studio needs it
    @Volatile private var front = true
    @Volatile private var behind = false // the song plays on behind another app or a dark screen
    private var plain = false       // it has another stream there, without the microphone
    /** The song that may play on there, from the page before each Play. null = the sound of a tool: it ends with the page. */
    @Volatile var song: CardText? = null
    @Volatile private var shown = false // the card of the phone is there
    private var interrupted = false // another app or a call has the sound
    private var hasFocus = false
    private var recording = false
        set(value) { if (field != value) Native.taking(value); field = value }
    private var headsets = emptySet<Int>()
    private var far = false         // the last report of the route was Bluetooth
    private var told = emptySet<Int>() // the devices of that time, see [Route.hush]
    private var input: Input? = null // the microphone of the open stream, when the user chose it
    private var safe = false        // "Audio Safe Mode" of the settings
    private val saved = context.getSharedPreferences("sound", Context.MODE_PRIVATE)
    /** The way of [Native.open] to begin with. A phone keeps the way that [care] found, until Android gets an update or the core gets better. */
    private val first get() = if (safe) 1 else if (saved.getString("android", "") == Build.FINGERPRINT && saved.getInt("core", 0) == CORE) saved.getInt("way", 0) else 0
    private var way = first         // the way that worked last
    @Volatile private var left = "" // the ways that broke the sound, for bug reports
    private val zeros = HashSet<Int>() // the ways that gave only zeros from the microphone
    private val ends = ArrayList<Long>() // when the stream ended by itself in the last minute
    private var endedOn = 0         // the output of these streams
    private var failed = 0L         // when the sound last did not start
    private var reopen: ScheduledFuture<*>? = null
    private var ticking = false

    /** Why the microphone did not start, or null. The song plays without it. */
    @Volatile var micFault: String? = null
        private set
    @Volatile private var fault = "" // the newest failure, for bug reports
    @Volatile private var delay: JSONObject? = null // what the core used last for the delay, for bug reports

    // Only `timer` uses these.
    private var lastCallbacks = -1L
    private var lastGrowth = 0L
    private var ticks = 0
    private var still = 0           // reports since the song stood still
    private var over = 0            // and since its last sound

    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
        )
        .setOnAudioFocusChangeListener({ change -> post { focusChanged(change) } }, Handler(Looper.getMainLooper()))
        .build()

    init {
        // Imports that the end of the app stopped. No new file is there yet: each one comes in through this object.
        File(projectDir, "import").listFiles()?.forEach { it.delete() }
        audio.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(devices: Array<AudioDeviceInfo>) = devicesChanged()
            override fun onAudioDevicesRemoved(devices: Array<AudioDeviceInfo>) = devicesChanged()
        }, Handler(Looper.getMainLooper()))
        // The card of the last run stays when Android ended the app, and nothing hears its buttons.
        Card.hide(context)
        // It comes before the sound goes to the loudspeaker.
        context.registerReceiver(object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = post { if (behind) quit("route_change") }
        }, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    }

    /** Runs `work` on the queue. An error in it must not end the app or the queue. */
    fun post(work: () -> Unit) {
        queue.execute { guarded(work) }
    }
    private fun guarded(work: () -> Unit) {
        try { work() } catch (e: Exception) { Log.e(TAG, "queue", e) }
    }

    // ---- called on the queue ----

    /** Opens the core once. Saved projects are there before any sound. */
    private fun open() {
        if (core != 0L) return
        projectDir.mkdirs()
        core = Native.create(projectDir.path.toByteArray())
        if (core == 0L) throw IOException("the project does not open")
        instruments()
    }

    /** Tells the core where the real instruments and the nets of the Splitter are: native/sounds, in the APK as they are (noCompress), so the core reads them there. */
    private fun instruments() {
        val packs = JSONArray()
        for (name in context.assets.list("").orEmpty()) if (name.endsWith(".pack") || name.endsWith(".net")) try {
            context.assets.openFd(name).use { packs.put(JSONObject().put("id", name.substringBeforeLast('.')).put("path", context.applicationInfo.sourceDir).put("at", it.startOffset).put("size", it.length)) }
        } catch (e: IOException) { Log.e(TAG, name, e) }
        Native.command(core, JSONObject().put("cmd", "sounds.set").put("cache", File(context.cacheDir, "sounds").path).put("packs", packs).toString().toByteArray())
    }

    /**
     * Opens the stream, with the microphone or only for listening. Returns the reply of `state.get`.
     * When the microphone does not start, the stream only plays and [micFault] says why.
     */
    fun start(withMic: Boolean, safe: Boolean = this.safe): String {
        open()
        wanted = true
        interrupted = false
        if (running && Native.health() < 0) stopStream("disconnected")
        if (safe != this.safe) {
            this.safe = safe
            if (!safe) saved.edit().remove("way").remove("android").apply() // the user wants the fast way again
            way = first
            stopStream("safe_mode")
        }
        if (withMic && !mic) {
            mic = true
            stopStream("microphone")
        }
        if (!running) startStream("start")?.let { throw IOException(it) }
        return command("""{"cmd":"state.get"}""")
    }

    fun command(json: String): String {
        try { open() } catch (e: IOException) { return """{"ok":false,"error":"no_engine"}""" }
        // Another app took the sound for good, or the stream did not come back: a sound that the user asks for opens it again.
        if (!running && wanted && front && sounds(json)) {
            if (interrupted) hasFocus = false // ask again: the other app can still be there
            interrupted = false
            val error = if (System.nanoTime() - failed < 3_000_000_000) "again" else startStream("play")
            if (error != null) return """{"ok":false,"error":"audio_failed"}"""
        }
        // The delay test needs the same as a take: a fresh report of the delay, and buffers that keep their size.
        val starts = !recording && ("\"record.start\"" in json || "\"latency.calibrate\"" in json)
        if (starts) { care(); unmute(); Native.taking(true) }
        val reply = String(Native.command(core, json.toByteArray()))
        val answer = runCatching { JSONObject(reply) }.getOrNull()
        val state = answer?.optJSONObject("state")
        val took = recording && (answer?.optJSONObject("result")?.optDouble("seconds", 0.0) ?: 0.0) >= 1
        if (state != null) recording = state.optBoolean("recording")
        state?.optJSONObject("latency")?.let { delay = it }
        if (starts) Native.taking(recording)
        // Read it now: when the headphones came out, a new stream opens before the next work of the queue, and it heard nothing yet.
        if (took && !recording && running && mic) { if (JSONObject(describe()).optBoolean("heard")) heard() else post { silent() } }
        // The person stopped an import.
        if (json.startsWith("""{"cmd":"bring.end"""")) for (name in away.keys) if (!File(projectDir, "import/$name").exists()) away.remove(name)?.close()
        return reply
    }
    /** A command that must be heard. The end of a sound is not one. */
    private fun sounds(json: String) = json.startsWith("""{"cmd":"transport.play""") || json.startsWith("""{"cmd":"record.start""") ||
        json.startsWith("""{"cmd":"live.touch""") && !json.endsWith(":0}") || json.startsWith("""{"cmd":"live.loop""") && "\"hits\"" in json ||
        json.startsWith("""{"cmd":"live.preview""") && !json.endsWith(":null}")

    /** Another app can leave the microphone of the phone muted, and then a take has only zeros. In a call the mute belongs to the call. */
    private fun unmute() { if (mic && audio.isMicrophoneMute && audio.mode == AudioManager.MODE_NORMAL) audio.isMicrophoneMute = false }

    /** After a take with sound: this way is good. */
    private fun heard() {
        if (zeros.isNotEmpty()) keep()
        zeros.clear()
    }
    /** After a take without sound: on some phones the microphone gives only zeros on one way. Then the next take gets the next way. */
    private fun silent() {
        if (!running || !mic || recording) return
        if (blocked()) return // no way helps
        zeros += way
        left += ", way $way gave only zeros"
        way = listOf(0, 1, 2).firstOrNull { it !in zeros && (it > 0 || first == 0) } ?: first.also { zeros.clear() }
        stopStream("microphone")
        startStream("microphone")
    }
    /** The phone gives us silence and not the microphone: another app uses it, or the user switched it off for all apps. */
    private fun blocked() = audio.isMicrophoneMute || Build.VERSION.SDK_INT >= 29 && mic && audio.activeRecordingConfigurations
        // The list also holds the recordings of other apps, without names. One of them can be silent because we record: then ours is not.
        .filter { it.clientAudioSource == MediaRecorder.AudioSource.VOICE_RECOGNITION }.let { all -> all.isNotEmpty() && all.all { it.isClientSilenced } }

    /** Runs `clip.import` for a decoded file. */
    private fun load(raw: File, format: BeatDecoder.Result, name: String): String = bring(
        JSONObject().put("cmd", "clip.import").put("path", raw.path).put("rate", format.rate)
            .put("channels", format.channels).put("bits", format.bits).put("name", name).toString()
    )

    /**
     * `clip.import`, `bring.sound`, `clip.hits` and `project.*`: a song needs seconds on a slow phone. They run on the thread of the caller, so Play, the save of the song and all other work of `queue` do not wait.
     * The core uses many threads for it, and they get the priority of the caller: the page comes first.
     */
    fun bring(json: String): String {
        if (json.startsWith("""{"cmd":"bring.sound"""")) stays(json)?.let { return it }
        if (core == 0L) try { queue.submit { open() }.get() } catch (e: Exception) { return """{"ok":false,"error":"no_engine"}""" }
        Process.setThreadPriority(5)
        return String(Native.command(core, json.toByteArray()))
    }

    /** The details of the open streams, for tests. */
    fun describe(): String = String(Native.describe())

    /** One line about the sound, for a bug report. */
    fun facts(): String {
        val now = JSONObject(describe())
        val part = { name: String -> now.optJSONObject(name)?.run { "$name ${optString("api")} ${optString("sharing")} ${optString("performance")} ${optInt("burst")}/${optInt("buffer")}" } ?: "no $name" }
        val device = { name: String, flag: Int -> now.optJSONObject(name)?.optInt("device")?.let { id -> audio.getDevices(flag).firstOrNull { it.id == id } }?.let { Route.label(it) } ?: "unknown" }
        val peak = { name: String -> now.optJSONArray(name)?.run { listOf(0, 1).joinToString("/") { i -> optDouble(i).let { if (it > 0) (20 * log10(it)).roundToInt().toString() else "none" } } + " dB" } ?: "-" }
        val box = channels().let { (all, one) -> if (all > 1) ", channel ${if (one == 0) "1 + 2" else if (one < 0) "stereo" else one} of $all (open ${now.optJSONObject("input")?.optInt("channels") ?: 0})" else "" }
        val quiet = context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
        val allowed = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        // A phone keeps its way over a new start, and then only `saved` knows the reason.
        val why = if (safe) "safe mode" else if (left.isEmpty() && saved.getInt("way", 0) == now.optInt("way", -1) && first > 0) saved.getString("why", null) ?: "kept" else null
        return listOf("way ${now.opt("way") ?: "none"}${why?.let { " ($it)" } ?: ""}", part("output"), part("input"),
            "volume ${volume()}/${audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)}${if (quiet > 1) " (do not disturb $quiet)" else ""}${if (audio.mode != 0) " (call mode ${audio.mode})" else ""}",
            // The loudest sample of the last seconds, and since the app started.
            "to ${device("output", AudioManager.GET_DEVICES_OUTPUTS)} ${peak("loudOut")}", "from ${device("input", AudioManager.GET_DEVICES_INPUTS)} ${peak("loudIn")}$box",
            "microphone ${if (!allowed) "not allowed" else if (blocked()) "blocked" else "allowed"}${JSONObject(poll()).optInt("revived").let { if (it > 0) ", core started again $it" else "" }}",
            "load ${now.optInt("load")}%", "gaps ${now.optInt("xruns")}", "input holes ${now.optInt("holes")}$left", "left out ${now.optInt("leftOut")} ms", "stamp ${now.optInt("stampMs")} ms",
            // The next take moves by the first number. The second one is what the phone says.
            delay?.run { "delay ${optInt("usedMs")} ms (phone ${optInt("reportedMs")}, ${if (isNull("measuredMs")) "no test" else "test ${optInt("measuredMs")}"})" } ?: "no delay", if (fault.isEmpty()) "no faults" else "fault $fault").joinToString(", ")
    }

    // ---- called from any thread ----

    /** The media volume of the phone: 0 = the user hears nothing. */
    fun volume(): Int = audio.getStreamVolume(AudioManager.STREAM_MUSIC)

    /** A finger on a pad does not wait for `queue`: a new song or the measuring of the delay can hold it for a second. */
    fun touch(track: String, note: Int, vel: Float): Boolean = running && Native.touch(core, track.toByteArray(), note, vel)

    fun poll(): String = if (core == 0L) "{}" else String(Native.poll(core))

    fun setFront(value: Boolean) = post {
        if (front == value) return@post
        front = value
        if (!wanted) return@post
        if (value) {
            interrupted = false
            if (!shown) Card.hide(context) // the song stands still, and the page has the button Play
            if (behind) {
                behind = false
                if (plain) { Native.soft(false); running = false; startStream("microphone") } // the page knows this reason: the same song plays on
                plain = false
            } else if (!running) startStream("foreground")
        } else {
            // Android takes the mic away from an app in the background, so a take cannot go on. A song plays on.
            if (running && shown && Card.holds && plays(poll())) {
                behind = true
                if (!mic || openPlain()) return@post
            }
            quit("background")
        }
    }

    // ---- the song behind another app ----

    /** A song sounds, and not a take or a tool. */
    private fun plays(live: String) = song != null && "\"playing\":true" in live && "\"recording\":false" in live && "\"counting\":false" in live
    private fun place() = JSONObject(poll()).optDouble("position", 0.0)

    /** The song goes on from its place in a stream without the microphone. Large blocks: the phone can sleep between them, and nobody plays keys there. [way] stays: it belongs to the front. */
    private fun openPlain(): Boolean {
        Native.soft(true)
        plain = true
        running = Native.open(core, false, 1, 0, 1, 1) == null || Native.open(core, false, 2, 0, 1, 1) == null
        return running
    }

    /** The sound ends, and the phone keeps nothing of it: no stream, no card. The page hears it, with the place of the song. */
    private fun quit(reason: String) {
        if (behind) listener?.card(false, place())
        if (behind && !running) { send("""{"cmd":"transport.stop"}"""); listener?.stream(false, reason, false) } else stopStream(reason)
        behind = false
        plain = false
        turned(false)
        if (hasFocus) { audio.abandonAudioFocusRequest(focus); hasFocus = false }
    }

    /** A song began or ended, in the page or by itself. */
    private fun turned(plays: Boolean) {
        if (shown == plays) return
        shown = plays
        val text = song
        if (plays && text != null) Card.show(context, text) else Card.hide(context)
    }

    /** A button of the card or of a headset. */
    fun outside(action: String) = post {
        val plays = running && plays(poll())
        when (action) {
            Card.PLAY -> if (!plays) {
                if (wake()) {
                    val at = place()
                    send(JSONObject().put("cmd", "transport.play").put("at", at).toString())
                    shown = true
                    song?.let { Card.show(context, it) }
                    listener?.card(true, at)
                } else Card.hide(context)
            }
            Card.PAUSE -> if (plays) {
                shown = false
                Card.pause(context)
                if (front) halt() else quit("background")
            }
            Card.CLOSE -> {
                if (behind) quit("background") else if (plays) halt()
                turned(false)
                Card.hide(context)
            }
        }
    }
    /** Pause on the card while LabBand is in the front: the stream stays open. */
    private fun halt() {
        listener?.card(false, place())
        send("""{"cmd":"transport.stop"}""")
        Thread.sleep(100) // the audio thread takes the message, also with the large blocks of Bluetooth
    }
    /** The stream for Play on the card. False: LabBand started new and has no song, a take runs (Play would end a take of notes), or another app keeps the sound. */
    private fun wake(): Boolean {
        if (core == 0L || !wanted || song == null || recording || "\"recording\":true" in poll()) return false
        if (running) return true
        if (front) return startStream("play") == null
        hasFocus = hasFocus || audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        behind = hasFocus && openPlain()
        if (behind) { listener?.stream(true, "play", mic); tick() }
        return behind
    }

    /** The page is gone, and with it the song. */
    fun pageGone() = outside(Card.CLOSE)

    /** Decodes on the thread of the caller. Returns the reply of `clip.import`. */
    fun importAudio(uri: Uri, tell: (Double) -> Unit = {}, done: (Result<String>) -> Unit) {
        straight(uri, displayName(uri))?.let { return done(Result.success(it)) }
        // Not in the cache: a phone with little space empties it, also while the app is open.
        val folder = File(projectDir, "import").apply { mkdirs() }
        val raw = File(folder, "beat-${UUID.randomUUID()}.f32")
        val end = ending(fileName(uri))
        val copy = File(folder, "beat-${UUID.randomUUID()}.$end")
        val format = try {
            try {
                if (stream(uri)) throw BeatDecoder.Unknown(IOException("a stream"))
                BeatDecoder.decode(context, uri, raw, small = true, tell = tell)
            } catch (e: BeatDecoder.Unknown) {
                copyIn(uri, copy)
                // A stream with a WAV file is a file now.
                straight(Uri.fromFile(copy), displayName(uri))?.let { copy.delete(); return done(Result.success(it)) }
                BeatDecoder.decode(context, Uri.fromFile(copy), raw, small = true, tell = tell)
            }
        } catch (e: Exception) {
            raw.delete()
            val fault = ImportFault.unheard(e, end, copy.takeIf { it.isFile })
            if (e !is BeatDecoder.Unknown) { copy.delete(); return done(Result.failure(fault)) }
            // The core reads some WAV files that Android does not know.
            val answer = runCatching { wav(copy, displayName(uri)) }.getOrNull()
            copy.delete()
            return done(if (answer != null) Result.success(answer) else Result.failure(fault))
        }
        copy.delete()
        val result = runCatching { load(raw, format, displayName(uri)) }
        raw.delete()
        done(result)
    }

    /** The core reads a WAV file straight from the other app: no copy and no decoder. null = the old way, without a message: no WAV file, a stream, a part of a bigger file, or the core does not take it or cannot read all of it. */
    internal fun straight(uri: Uri, name: String): String? = try {
        context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { if (readable(it)) inPlace(it.parcelFileDescriptor, JSONObject().put("cmd", "clip.import").put("name", name)) else null }
    } catch (e: Exception) { null }

    private fun readable(f: AssetFileDescriptor): Boolean {
        val head = ByteArray(12)
        // A stream says no to `pread`.
        return f.startOffset == 0L && (f.declaredLength < 0 || f.declaredLength == f.parcelFileDescriptor.statSize) &&
            try { Os.pread(f.fileDescriptor, head, 0, 12, 0) == 12 && String(head, 8, 4, Charsets.ISO_8859_1) == "WAVE" } catch (e: ErrnoException) { false }
    }
    private fun inPlace(file: ParcelFileDescriptor, command: JSONObject): String? {
        val answer = bring(command.put("fd", file.fd).toString())
        // A full phone stays a full phone: the old way needs even more room.
        return answer.takeIf { JSONObject(it).optBoolean("ok") || "os error 28" in it }
    }

    /** WAV files that the core will read at their place in the other app. They are open. The key is the name of the empty file that stands for each one in the folder `import`. */
    private val away: MutableMap<String, ParcelFileDescriptor> = ConcurrentHashMap()

    /** Brings a file of another app into the folder `import`. A WAV file stays where it is until [bring] reads it: a long one needed its room on the phone two times. */
    fun takeIn(uri: Uri, target: File) = into(target) {
        val f = context.contentResolver.openAssetFileDescriptor(uri, "r") ?: throw IOException("no file")
        // Old phones let an app have 1,024 open files.
        if (away.size < 64 && readable(f)) { target.createNewFile(); away.put(target.name, f.parcelFileDescriptor) } else copy(f.createInputStream(), target)
    }

    /** `bring.sound` for one of these files, or null when it is none. */
    private fun stays(json: String): String? {
        val command = JSONObject(json)
        val place = File(projectDir, command.optString("file"))
        val file = away.remove(place.name) ?: return null
        return file.use {
            inPlace(file, command) ?: try {
                // The person stopped the import: nothing may stay in the folder.
                if (!place.exists()) throw ImportFault("not_found", "")
                into(place) { Os.lseek(file.fileDescriptor, 0, OsConstants.SEEK_SET); copy(FileInputStream(file.fileDescriptor), place) }
                bring(json)
            } catch (e: ImportFault) { JSONObject().put("ok", false).put("error", e.code).toString() }
        }
    }

    /** True when nobody can jump in the data. Android 9 opens such a file and then loses its end without an error. */
    private fun stream(uri: Uri) = try {
        context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { Os.lseek(it.fileDescriptor, 0, OsConstants.SEEK_CUR) }
        false
    } catch (e: ErrnoException) { true } catch (e: Exception) { false }

    /** Copies a file of another app. */
    private fun copyIn(uri: Uri, target: File) = into(target) { copy(context.contentResolver.openInputStream(uri) ?: throw IOException("no file"), target) }
    private fun copy(source: InputStream, target: File) { source.use { from -> target.outputStream().use { from.copyTo(it, 1 shl 17) } } }
    private fun into(target: File, work: () -> Unit) = try { work() } catch (e: Exception) {
        target.delete()
        throw ImportFault.unread(e, target.extension)
    }

    /** The reply of `clip.import` for a WAV file, or null when it is none. */
    private fun wav(file: File, name: String): String? {
        val answer = JSONObject(bring(JSONObject().put("cmd", "bring.sound").put("file", "import/${file.name}").put("whole", true).toString()))
        if (!answer.optBoolean("ok")) return if ("os error 28" in answer.optString("error")) answer.toString() else null
        val part = answer.getJSONObject("result").getJSONArray("parts").getJSONObject(0)
        return answer.put("result", JSONObject().put("clip", part["clip"]).put("name", name).put("seconds", part["seconds"])).toString()
    }

    fun ending(name: String): String = name.substringAfterLast('.', "").lowercase().takeIf { Regex("[a-z0-9]{1,5}").matches(it) } ?: "bin"

    private fun displayName(uri: Uri): String = fileName(uri).substringBeforeLast('.').ifBlank { "Audio" }

    /** The name of a chosen file, with its ending. */
    fun fileName(uri: Uri): String = runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
        }.getOrNull() ?: uri.lastPathSegment ?: "Audio"

    // ---- the stream, on the queue ----

    /** Returns null, or the reason of a failure. */
    private fun startStream(reason: String): String? {
        if (!hasFocus) {
            hasFocus = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            if (!hasFocus) {
                interrupted = true
                return "another app has the sound"
            }
        }
        // Another headset can need another way.
        Route.headsets(audio).let { if (it != headsets) { headsets = it; way = first } }
        unmute()
        hush()
        var error = openStream()
        micFault = if (mic) error else null
        if (error != null && mic) {
            // The song must play, also when the microphone does not start. The next `start` with the microphone tries again.
            mic = false
            way = first
            error = openStream()
        }
        failed = if (error != null) System.nanoTime() else 0
        if (error != null) {
            listener?.stream(false, "audio_failed", false)
            return error
        }
        running = true
        sendRoute()
        listener?.stream(true, reason, mic)
        tick()
        return null
    }

    /** The microphone that the user chose and that is connected now, or null: the phone decides. */
    private fun chosen(): Input? = saved.getString("input", "").let { key -> if (key.isNullOrEmpty()) null else Input.all(audio).firstOrNull { it.key == key } }

    /** The microphones, and the key of the chosen one ("" = the phone decides). */
    fun inputs(): Pair<List<Input>, String> = Pair(Input.all(audio), chosen()?.key ?: "")

    /** Takes another microphone. A song plays on. Runs on the queue. */
    fun setInput(key: String) {
        between()
        saved.edit().putString("input", key).apply()
        if (running && mic) again()
    }
    private fun between() { if (recording || core != 0L && JSONObject(poll()).optBoolean("recording")) throw IOException("recording") }
    private fun again() {
        way = first
        stopStream("microphone")
        startStream("microphone")
    }

    /** The microphone in use: the chosen one, or the one that the phone took. */
    private fun used(): Input? = if (!running || !mic) null else input
        ?: JSONObject(describe()).optJSONObject("input")?.optInt("device")?.let { id -> Input.all(audio).firstOrNull { it.id == id } }
    /** The choice for this microphone, see input_channel.h: 1, 2 …, 0 = 1 + 2, -1 = stereo. A box that came back with fewer channels gives the first one. The phone has no sockets, only mono and stereo. */
    private fun channel(of: Input): Int = if (unchosen(of)) 0 else saved.getInt("channel ${of.key}", 1).let { if (of.channels > 1 && it in -1..(if (of.phone) -1 else of.channels)) it else 1 }

    /** A box with two or more channels, and nobody chose one: the core hears the first two together, so nobody who sings into the second one gets a silent take. */
    private fun unchosen(of: Input) = !of.phone && of.channels > 1 && !saved.contains("channel ${of.key}")

    /** The microphone in use belongs to the phone. */
    fun own() = used()?.phone == true

    /** So many channels does the microphone in use have, and the one that the core really hears: a stream with fewer channels than the choice needs gives the first one. */
    fun channels(): Pair<Int, Int> = used()?.let { box ->
        val open = JSONObject(describe()).optJSONObject("input")?.optInt("channels") ?: 0
        Pair(box.channels, channel(box).takeIf { (if (it < 1) 2 else it) <= open } ?: 1)
    } ?: Pair(1, 1)

    /** Takes another channel of the microphone in use. The choice stays with this microphone. A song plays on. Runs on the queue. */
    fun setChannel(channel: Int) {
        between()
        val box = used() ?: return
        if (box.channels < 2 || channels().second == channel) return
        saved.edit().putInt("channel ${box.key}", channel).apply()
        again()
    }

    /** Tries the ways to open the stream, first the one that worked last. Returns null, or what each way said. */
    private fun openStream(): String? {
        input = if (mic) chosen() else null
        Native.radio(Route.radio(audio))
        // A person who chose another channel of a box, or stereo: the stream takes this microphone, with more channels.
        // The phone itself counts only when nothing else is connected.
        val all = if (mic) input?.let { listOf(it) } ?: Input.all(audio) else emptyList()
        val boxes = all.filter { !it.phone }
        val box = boxes.ifEmpty { all }.firstOrNull { channel(it) != 1 && !unchosen(it) }
        if (box != null) for (channels in listOf(box.channels, maxOf(2, channel(box))).distinct()) if (openWith(box, channels, channel(box)) == null) return null
        // A USB microphone or a box, and nobody chose, or the first channel: two channels, and the core makes the mix or takes the left one. Of a stream with one
        // channel the phone makes the mix, and a phone that adds the two gives 6 dB more (report b579976e). The microphone of the phone itself stays as it was.
        if (box == null && boxes.any { it.channels > 1 }) {
            if (Native.open(core, true, way, input?.id ?: 0, 2, if (boxes.any { unchosen(it) }) 0 else 1) == null) return null
            Thread.sleep(200)
        }
        // A chosen microphone that does not start must not stop the recording: then the phone decides.
        return openWith()?.let { error -> if (input == null) error else { input = null; openWith() } }
    }
    private fun openWith(from: Input? = input, channels: Int = 1, channel: Int = 1): String? {
        val said = ArrayList<String>()
        for (next in listOf(way, 0, 1, 2).distinct().filter { it > 0 || first == 0 }) {
            val error = Native.open(core, mic, next, from?.id ?: 0, channels, channel)
            if (error == null) {
                way = next
                if (said.isNotEmpty()) ", way ${said.joinToString()}".let { if (it !in left) left += it }
                return null
            }
            said += "$next $error"
            Log.w(TAG, "way $next failed: $error, microphone $mic")
            Thread.sleep(200)
        }
        fault = said.joinToString(", ", if (mic) "microphone " else "")
        return fault
    }

    /** Stops a take or the playback cleanly, then the stream. Playback does not go on by itself after a restart. */
    private fun stopStream(reason: String) {
        if (!running) return
        if (reason == "microphone" || reason == "safe_mode" && !recording) Unit // the same song plays on in the new stream
        else if (recording) send("""{"cmd":"record.stop"}""")
        else {
            send("""{"cmd":"transport.stop"}""")
            Thread.sleep(40) // the audio thread takes the message
        }
        running = false
        Native.close()
        listener?.stream(false, reason, false)
    }

    /**
     * Between takes: when the output has gaps again and again and a larger buffer does not help, the next way gets its turn:
     * low latency through the mixer of Android, then the plain mixer. And the core hears of a new delay before the next take.
     */
    private fun care() {
        // A take of notes makes no file, so only the core knows that it runs.
        if (!running || behind || recording || JSONObject(poll()).optBoolean("recording")) return
        val news = Native.news()
        if (news and 2 != 0 && (way == 0 || way == 3)) {
            val now = JSONObject(describe())
            Log.w(TAG, "the sound breaks: ${facts()}")
            leave("after ${now.optInt("xruns")} gaps")
            stopStream("microphone") // the page knows this reason: the same song plays on
            startStream("gaps")
        } else if (news and 1 != 0) sendRoute()
    }

    /** This way is not good on this phone. The next stream takes the next one. */
    private fun leave(why: String) {
        left += ", left way $way $why"
        saved.edit().putString("why", "left way $way $why").apply()
        // Without an exclusive way, shared is the way that we have now.
        way = if (way == 0 && JSONObject(describe()).optJSONObject("output")?.optString("sharing") == "Exclusive") 3 else if (way == 1) 2 else 1
        keep()
    }
    private fun keep() = saved.edit().putInt("way", way).putString("android", Build.FINGERPRINT).putInt("core", CORE).apply()

    /**
     * How the sound goes through Android: the way, and on the plain mixer how much it takes at once. A measured delay belongs to it.
     * The microphone of the phone and the one on the cable are the same part of the phone, another one adds its name.
     */
    private fun path(output: JSONObject, plain: Boolean) = "$way" + (if (plain) " ${output.optInt("burst")}" else "") +
        (used()?.takeIf { !it.phone && it.kind != "Wired Headset" }?.let { " ${it.key}" } ?: "")

    /** The person hears the microphone, and the next stream can play on a loudspeaker: the core must know it before that stream, not after it. */
    private fun hush() {
        if ("\"monitor\":true" in poll() && Route.hush(far, told, Route.radio(audio).toSet(), Route.headsets(audio))) send("""{"cmd":"monitor.set","on":false}""")
    }

    private fun sendRoute() {
        val route = Route.now(context, audio, Native.outputDevice())
        far = route.bluetooth
        told = if (far) Route.radio(audio).toSet() else Route.headsets(audio)
        val output = JSONObject(describe()).optJSONObject("output") ?: JSONObject()
        val plain = output.optString("performance") != "LowLatency"
        send(
            // Another microphone has another delay, so a measured delay belongs to both.
            JSONObject().put("cmd", "route.set").put("name", route.name + (input?.let { ", ${it.key}" } ?: "")).put("headphones", route.headphones)
                .put("bluetooth", route.bluetooth).put("speaker", route.speaker).put("port", route.port).put("latencyMs", Native.latency()).put("outMs", Native.playLatency()).put("input", mic)
                .apply { if (route.bluetooth || plain) put("ownMs", Native.ownLatency()); if (mic) put("path", path(output, plain)) }.toString()
        )
    }

    /** A command that the connector starts itself. */
    private fun send(json: String) {
        val reply = command(json)
        listener?.state(reply)
    }

    private fun focusChanged(change: Int) {
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                interrupted = false
                hasFocus = true
                if (wanted && front && !running) startStream("interruption_ended")
            }
            AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                interrupted = true
                // After a full loss Android sends no gain. The next sound, start or return to the app asks again.
                if (change == AudioManager.AUDIOFOCUS_LOSS) hasFocus = false
                if (behind) quit("interruption") else stopStream("interruption")
            }
        }
    }

    private fun devicesChanged() = post {
        if (behind) {
            val now = Route.headsets(audio)
            // Without headphones the song must not go on over the loudspeaker. With new ones it goes on in them.
            if ((headsets - now).isNotEmpty()) quit("route_change") else if (now != headsets) { headsets = now; if (!openPlain()) quit("background") }
            return@post
        }
        if (wanted && front && !interrupted && Route.headsets(audio) != headsets) { hush(); reopenSoon("route_change") }
    }

    /** A headset change gives a few events and a dead stream. One new stream answers all of them. */
    private fun reopenSoon(reason: String) {
        if (reopen?.isDone == false) return
        reopen = queue.schedule({ guarded { reopenNow(reason) } }, 250, TimeUnit.MILLISECONDS)
    }

    private fun reopenNow(reason: String) {
        if (behind) {
            val now = System.nanoTime()
            ends.removeAll { now - it > 60_000_000_000 }
            ends += now
            if ((headsets - Route.headsets(audio)).isNotEmpty() || ends.size > 3 || !openPlain()) quit("background")
            return
        }
        if (!wanted || !front || interrupted) return
        // The same headsets, and the stream ended by itself. After the third time in a minute the next way gets its turn.
        // A user who moves the sound to other headphones and back also ends a stream each time. Then the streams had different outputs.
        if (reason == "disconnected" && Route.headsets(audio) == headsets) {
            val now = System.nanoTime()
            Native.outputDevice().let { if (it != endedOn) { endedOn = it; ends.clear() } }
            ends.removeAll { now - it > 60_000_000_000 }
            ends += now
            if (ends.size >= 3 && way != 2) { ends.clear(); leave("after 3 stops") }
        }
        // The core ends a take with its own notice when the headphones are gone, so it hears that first.
        if (recording) {
            if ((headsets - Route.headsets(audio)).isNotEmpty()) sendRoute()
        }
        stopStream(reason)
        startStream(reason)
    }

    // ---- live values and the watchdog ----

    private fun tick() {
        if (ticking) return
        ticking = true
        timer.scheduleAtFixedRate({
            try { live() } catch (e: Exception) { Log.e(TAG, "live", e) }
        }, 0, 33_333, TimeUnit.MICROSECONDS)
    }

    private fun live() {
        if (!running) { lastCallbacks = -1; if (shown) post { if (!running) turned(false) }; return }
        val now = poll()
        // Nobody looks at the page behind another app, and each report wakes it.
        if (!behind) listener?.live(now)
        // 3 s after the last sound the echoes are over too.
        over = if ("\"over\":true" in now) over + 1 else 0
        still = if (plays(now)) 0 else still + 1
        if (!shown) { if (still == 0 && over == 0) post { if (!shown && running && !behind && plays(poll())) turned(true) } }
        // Play needs a moment until the core says it, and a quick Pause and Play keeps the card.
        else if (still > 10 || over > 90) post { if (shown && (over > 90 || !plays(poll()))) { if (behind) quit("background") else turned(false) } }
        if (++ticks % 15 == 0) post { care() }
        val callbacks = Native.health()
        watch(callbacks, System.nanoTime())
    }
    private fun watch(callbacks: Long, now: Long) {
        if (callbacks >= 0 && callbacks != lastCallbacks) {
            lastCallbacks = callbacks
            lastGrowth = now
        } else if (callbacks < 0 || now - lastGrowth > 2_000_000_000) {
            // Dead, or alive without callbacks for 2 s. Some phones do that and send no error.
            lastCallbacks = -1
            lastGrowth = now
            // The queue can come to this after a new stream opened. That one is good.
            post { if (running && Native.health() == callbacks) reopenSoon("disconnected") }
        }
    }
}
