package com.publikhq.soundtest

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Log
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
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
    }

    companion object {
        private const val TAG = "Studio"
        @Volatile private var instance: Studio? = null
        fun get(context: Context): Studio =
            instance ?: synchronized(this) { instance ?: Studio(context.applicationContext).also { instance = it } }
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
    private var front = true
    private var interrupted = false // another app or a call has the sound
    private var hasFocus = false
    private var recording = false
        set(value) { if (field != value) Native.taking(value); field = value }
    private var headsets = emptySet<Int>()
    private var input: Input? = null // the microphone of the open stream, when the user chose it
    private var safe = false        // "Audio Safe Mode" of the settings
    private val saved = context.getSharedPreferences("sound", Context.MODE_PRIVATE)
    /** The way of [Native.open] to begin with. A phone keeps the way that [care] found, until Android gets an update. */
    private val first get() = if (safe) 1 else if (saved.getString("android", "") == Build.FINGERPRINT) saved.getInt("way", 0) else 0
    private var way = first         // the way that worked last
    @Volatile private var left = "" // the ways that broke the sound, for bug reports
    private var reopen: ScheduledFuture<*>? = null
    private var ticking = false

    /** Why the microphone did not start, or null. The song plays without it. */
    @Volatile var micFault: String? = null
        private set
    @Volatile private var fault = "" // the newest failure, for bug reports

    // Only `timer` uses these.
    private var lastCallbacks = -1L
    private var lastGrowth = 0L
    private var ticks = 0

    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
        )
        .setOnAudioFocusChangeListener({ change -> post { focusChanged(change) } }, Handler(Looper.getMainLooper()))
        .build()

    init {
        audio.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(devices: Array<AudioDeviceInfo>) = devicesChanged()
            override fun onAudioDevicesRemoved(devices: Array<AudioDeviceInfo>) = devicesChanged()
        }, Handler(Looper.getMainLooper()))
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
        // The delay test needs the same as a take: a fresh report of the delay, and buffers that keep their size.
        val starts = !recording && ("\"record.start\"" in json || "\"latency.calibrate\"" in json)
        if (starts) { care(); Native.taking(true) }
        val reply = String(Native.command(core, json.toByteArray()))
        val state = runCatching { JSONObject(reply).optJSONObject("state") }.getOrNull()
        if (state != null) recording = state.optBoolean("recording")
        if (starts) Native.taking(recording)
        return reply
    }

    /** Runs `clip.import` for a decoded file. */
    private fun load(raw: File, format: BeatDecoder.Result, name: String): String = command(
        JSONObject().put("cmd", "clip.import").put("path", raw.path).put("rate", format.rate)
            .put("channels", format.channels).put("name", name).toString()
    )

    /** The details of the open streams, for tests. */
    fun describe(): String = String(Native.describe())

    /** One line about the sound, for a bug report. */
    fun facts(): String {
        val now = JSONObject(describe())
        val part = { name: String -> now.optJSONObject(name)?.run { "$name ${optString("api")} ${optString("sharing")} ${optString("performance")} ${optInt("burst")}/${optInt("buffer")}" } ?: "no $name" }
        return listOf("way ${now.opt("way") ?: "none"}${if (safe) " (safe mode)" else ""}", part("output"), part("input"),
            "load ${now.optInt("load")}%", "gaps ${now.optInt("xruns")}", "input holes ${now.optInt("holes")}$left", if (fault.isEmpty()) "no faults" else "fault $fault").joinToString(", ")
    }

    // ---- called from any thread ----

    /** A finger on a pad does not wait for `queue`: a new song or the measuring of the delay can hold it for a second. */
    fun touch(track: String, note: Int, vel: Float): Boolean = running && Native.touch(core, track.toByteArray(), note, vel)

    fun poll(): String = if (core == 0L) "{}" else String(Native.poll(core))

    fun setFront(value: Boolean) = post {
        if (front == value) return@post
        front = value
        if (!wanted) return@post
        if (value) {
            interrupted = false
            if (!running) startStream("foreground")
        } else {
            // Android takes the mic away from an app in the background, so a take cannot go on.
            stopStream("background")
            if (hasFocus) { audio.abandonAudioFocusRequest(focus); hasFocus = false }
        }
    }

    /** Decodes on the thread of the caller. Returns the reply of `clip.import`. */
    fun importAudio(uri: Uri, done: (Result<String>) -> Unit) {
        val raw = File.createTempFile("beat", ".f32", context.cacheDir)
        val format = try {
            BeatDecoder.decode(context, uri, raw)
        } catch (e: Exception) {
            raw.delete()
            return done(Result.failure(e))
        }
        post {
            val result = runCatching { load(raw, format, displayName(uri)) }
            raw.delete()
            done(result)
        }
    }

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
        var error = openStream()
        micFault = if (mic) error else null
        if (error != null && mic) {
            // The song must play, also when the microphone does not start. The next `start` with the microphone tries again.
            mic = false
            way = first
            error = openStream()
        }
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
        if (recording || core != 0L && JSONObject(poll()).optBoolean("recording")) throw IOException("recording")
        saved.edit().putString("input", key).apply()
        if (!running || !mic) return
        way = first
        stopStream("microphone")
        startStream("microphone")
    }

    /** Tries the ways to open the stream, first the one that worked last. Returns null, or what each way said. */
    private fun openStream(): String? {
        input = if (mic) chosen() else null
        // A chosen microphone that does not start must not stop the recording: then the phone decides.
        return openWith()?.let { error -> if (input == null) error else { input = null; openWith() } }
    }
    private fun openWith(): String? {
        val said = ArrayList<String>()
        for (next in listOf(way, 0, 1, 2).distinct().filter { it > 0 || first == 0 }) {
            val error = Native.open(core, mic, next, input?.id ?: 0)
            if (error == null) {
                way = next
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
        if (!running || recording || JSONObject(poll()).optBoolean("recording")) return
        val news = Native.news()
        if (news and 2 != 0 && (way == 0 || way == 3)) {
            val now = JSONObject(describe())
            left += ", left way $way after ${now.optInt("xruns")} gaps"
            Log.w(TAG, "the sound breaks: ${facts()}")
            // Without an exclusive way, shared is the way that we have now.
            way = if (way == 0 && now.optJSONObject("output")?.optString("sharing") == "Exclusive") 3 else 1
            saved.edit().putInt("way", way).putString("android", Build.FINGERPRINT).apply()
            stopStream("microphone") // the page knows this reason: the same song plays on
            startStream("gaps")
        } else if (news and 1 != 0) sendRoute()
    }

    private fun sendRoute() {
        val route = Route.now(audio, Native.outputDevice())
        send(
            // Another microphone has another delay, so a measured delay belongs to both.
            JSONObject().put("cmd", "route.set").put("name", route.name + (input?.let { ", ${it.key}" } ?: "")).put("headphones", route.headphones)
                .put("bluetooth", route.bluetooth).put("latencyMs", Native.latency()).put("outMs", Native.playLatency()).put("input", mic).toString()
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
                // After a full loss Android sends no gain. The next start or return to the app asks again.
                if (change == AudioManager.AUDIOFOCUS_LOSS) hasFocus = false
                stopStream("interruption")
            }
        }
    }

    private fun devicesChanged() = post {
        if (wanted && front && !interrupted && Route.headsets(audio) != headsets) reopenSoon("route_change")
    }

    /** A headset change gives a few events and a dead stream. One new stream answers all of them. */
    private fun reopenSoon(reason: String) {
        if (reopen?.isDone == false) return
        reopen = queue.schedule({ guarded { reopenNow(reason) } }, 250, TimeUnit.MILLISECONDS)
    }

    private fun reopenNow(reason: String) {
        if (!wanted || !front || interrupted) return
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
        if (!running) { lastCallbacks = -1; return }
        listener?.live(poll())
        if (++ticks % 15 == 0) post { care() }
        val callbacks = Native.health()
        val now = System.nanoTime()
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
