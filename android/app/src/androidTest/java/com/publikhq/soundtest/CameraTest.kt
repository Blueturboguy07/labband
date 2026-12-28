package com.publikhq.soundtest

import android.Manifest
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.net.Uri
import android.opengl.Matrix
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Log
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Video Mix: the camera of the emulator, the join of picture and sound, and the photos of the phone. */
@RunWith(AndroidJUnit4::class)
class CameraTest {
    @get:Rule val allowed: GrantPermissionRule = GrantPermissionRule.grant(*listOfNotNull(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO,
        Manifest.permission.WRITE_EXTERNAL_STORAGE.takeIf { Build.VERSION.SDK_INT < 29 }).toTypedArray())

    private val tools = InstrumentationRegistry.getInstrumentation()
    private val context = tools.targetContext
    private val studio get() = Studio.get(context)
    private val dir by lazy { File(studio.projectDir, "video") }
    /** The script of the emulator takes these files out. */
    private val shots by lazy { File(context.getExternalFilesDir(null), "shots").apply { mkdirs() } }
    private val ends = LinkedBlockingQueue<Pair<String, Film?>>()
    private fun log(text: String) { Log.i("StudioTest", "Android ${Build.VERSION.SDK_INT}, camera: $text") }

    @Before fun empty() { dir.mkdirs(); dir.listFiles()!!.forEach { it.delete() } }

    private fun <T> on(work: () -> T): T {
        val done = CountDownLatch(1)
        var answer: Result<T>? = null
        studio.post { answer = runCatching(work); done.countDown() }
        assertTrue("no answer", done.await(40, TimeUnit.SECONDS))
        return answer!!.getOrThrow()
    }
    private fun command(json: String): JSONObject = JSONObject(on { studio.command(json) }).also { assertTrue("$json: $it", it.getBoolean("ok")) }

    private fun camera(scenario: ActivityScenario<MainActivity>): VideoCamera {
        lateinit var camera: VideoCamera
        scenario.onActivity { camera = VideoCamera(it, it.bridge.webView, Color.BLACK, dir) { reason, film -> ends += reason to film } }
        return camera
    }
    private val whole = Place(0.0, 80.0, 360.0, 640.0, 24.0)

    /** What a file holds. */
    private inner class Tracks(file: File) {
        val kinds = ArrayList<String>()
        /** Times (µs) of the pictures, and of the key frames. */
        val pictures = ArrayList<Long>()
        val keys = ArrayList<Long>()
        var width = 0; var height = 0; var turn = 0; var soundUs = 0L
        init {
            val from = MediaExtractor()
            from.setDataSource(file.path)
            for (i in 0 until from.trackCount) {
                val format = from.getTrackFormat(i)
                kinds += format.getString(MediaFormat.KEY_MIME)!!
                from.selectTrack(i)
                if (kinds[i].startsWith("video/")) {
                    width = format.getInteger(MediaFormat.KEY_WIDTH); height = format.getInteger(MediaFormat.KEY_HEIGHT)
                    turn = if (format.containsKey(MediaFormat.KEY_ROTATION)) format.getInteger(MediaFormat.KEY_ROTATION) else 0
                    while (from.sampleTime >= 0) { pictures += from.sampleTime; if (from.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) keys += from.sampleTime; if (!from.advance()) break }
                } else soundUs = format.getLong(MediaFormat.KEY_DURATION)
                from.unselectTrack(i)
            }
            from.release()
        }
    }

    @Test fun filmsWithATakeAndSavesTheVideo() = ActivityScenario.launch(MainActivity::class.java).use { scenario ->
        val camera = camera(scenario)
        val front = camera.open(true, whole)
        val other = camera.flip()
        log("front ${front.front} ${front.both} ${front.flash}, other ${other.front} ${other.flash}, light ${camera.flash(true)}")
        assertTrue("two cameras", front.front && front.both && !other.front)
        assertTrue("the same camera again", !camera.open(false, whole).front)
        assertEquals("busy or not open", "not_open", (runCatching { camera.stop(false) }.exceptionOrNull() as CameraFault).code)

        val voice = """{"beat":0.5,"beats":4,"master":0.75,"end":10,"armed":"video-mix","tracks":[{"id":"video-mix","vol":0.75,"pan":0.5}]}"""
        val started = JSONObject(on { studio.start(true) })
        assertTrue("$started", started.getBoolean("ok"))
        command("""{"cmd":"session.set","song":$voice}""")
        val first = camera.record(190.0)
        val now = System.nanoTime() / 1e6
        log("first picture $first, ${now - first} ms before the answer")
        assertTrue("the clock of the first picture: ${now - first} ms ago", now - first in 0.0..5_000.0)
        assertEquals("busy", (runCatching { camera.flip() }.exceptionOrNull() as CameraFault).code)
        Thread.sleep(1_500)
        val mark = camera.mark()
        command("""{"cmd":"record.start","track":"video-mix","at":0,"lead":0}""")
        Thread.sleep(5_000)
        val take = command("""{"cmd":"record.stop"}""").getJSONObject("result")
        val film = camera.stop(false)!!
        camera.close()
        assertEquals("a second stop gives the same film", film.file, camera.stop(false)!!.file)
        val cut = take.getDouble("firstMs") - film.firstMs
        val raw = Tracks(film.file)
        log("film: ${film.seconds} s, ${raw.pictures.size} pictures, key frames ${raw.keys}, take ${take.getDouble("seconds")} s, mark at ${mark - film.firstMs}, cut $cut ms")
        assertEquals("only a picture", listOf("video/avc"), raw.kinds)
        assertEquals(listOf(720, 1280, 0), listOf(raw.width, raw.height, raw.turn))
        assertTrue("length ${film.seconds}", film.seconds in 6.0..10.0)
        assertTrue("pictures ${raw.pictures.size}", raw.pictures.size > film.seconds * 8)
        assertTrue("the sound starts in the film: $cut", cut > 1_000 && cut < film.seconds * 1000)

        val long = take.getDouble("seconds")
        command("""{"cmd":"session.set","song":${voice.replace("\"pan\":0.5", "\"pan\":0.5,\"sound\":null,\"audio\":[{\"clip\":\"${take.getString("clip")}\",\"at\":0,\"dur\":$long}]")}}""")
        val sound = command("""{"cmd":"export.render","name":"video-mix","from":0,"to":$long}""").getJSONObject("result")
        val wav = File(sound.getString("path"))
        val parts = ArrayList<Double>()
        val video = File(dir, "My Song.mp4")
        val began = System.nanoTime()
        val seconds = Join(context) { parts += it }.make(film.file, cut, wav, video)
        val tracks = Tracks(video)
        log("video: $seconds s, ${video.length()} bytes in ${(System.nanoTime() - began) / 1_000_000} ms, ${tracks.kinds}, ${tracks.pictures.size} pictures from ${tracks.pictures.first()} to ${tracks.pictures.last()} µs, sound ${tracks.soundUs} µs")
        assertEquals("one picture track and one sound track", listOf("audio/mp4a-latm", "video/avc"), tracks.kinds.sorted())
        assertEquals(listOf(720, 1280, 0), listOf(tracks.width, tracks.height, tracks.turn))
        assertEquals("the first picture is a key frame at 0", listOf(0L, 0L), listOf(tracks.pictures.first(), tracks.keys.first()))
        val length = (wav.length() - 44) / 6 / 48_000.0
        assertTrue("length $seconds, sound $length", seconds - length in -.001..0.301)
        assertTrue("the sound track is whole: ${tracks.soundUs} µs", tracks.soundUs / 1e6 - seconds in -.001..0.03)
        assertEquals("the bar", 1.0, parts.last(), 0.0)
        assertTrue(parts.zipWithNext().all { (a, b) -> b >= a })
        video.copyTo(File(shots, "video.mp4"), true)
        MediaMetadataRetriever().run {
            setDataSource(video.path)
            val picture = getFrameAtTime(0)!!
            File(shots, "first.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 90, it) }
            val light = (0 until 400).map { Color.green(picture.getPixel(picture.width * (it % 20) / 20, picture.height * (it / 20) / 20)) }
            log("the first picture: ${picture.width} x ${picture.height}, green ${light.min()} to ${light.max()}")
            assertTrue("the first picture is empty", light.max() - light.min() > 20)
            release()
        }

        Photos.save(context, video)
        var found = 0
        for (i in 0 until 50) {
            context.contentResolver.query(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Video.Media._ID, MediaStore.Video.Media.SIZE), "${MediaStore.Video.Media.DISPLAY_NAME} LIKE 'My Song%'", null, null)!!.use {
                found = it.count
                if (it.moveToFirst()) assertEquals("the saved file", video.length(), it.getLong(1))
            }
            if (found > 0) break
            Thread.sleep(200)
        }
        assertEquals("the video is in the photos", 1, found)
    }

    /** The end without a stop: the limit, and the app goes to the back. At the return the camera is open again. */
    @Test fun theFilmEndsByItself() = ActivityScenario.launch(MainActivity::class.java).use { scenario ->
        val camera = camera(scenario)
        camera.open(true, whole)
        camera.record(2.0)
        val (limit, film) = ends.poll(10, TimeUnit.SECONDS)!!
        assertEquals("limit", limit)
        assertTrue("length ${film!!.seconds}", film.seconds in 1.9..3.0)
        assertEquals("a stop after the end gives the same film", film.file, camera.stop(false)!!.file)
        camera.stop(true)
        assertTrue("Discard deletes the film", !film.file.exists())

        camera.record(190.0)
        Thread.sleep(1_500)
        scenario.onActivity { camera.leave() } // the plugin does this in handleOnStop
        scenario.moveToState(Lifecycle.State.CREATED)
        val (back, second) = ends.poll(10, TimeUnit.SECONDS)!!
        assertEquals("background", back)
        assertTrue("the film stays", Tracks(second!!.file).pictures.size > 5)
        scenario.moveToState(Lifecycle.State.RESUMED)
        Thread.sleep(3_000)
        val first = camera.record(190.0)
        assertTrue("a new picture", System.nanoTime() / 1e6 - first < 3_000)
        camera.close()
        assertEquals("a film that runs goes away", listOf(second.file), dir.listFiles()!!.toList())
    }

    // ---- the clap ----

    /** One picture is white, and the sound has one click at the same clock time. Both must be together in the video. */
    @Test fun theClapIsTogether() {
        // Times on one clock in ms. The film begins at 0.
        class Clap(val name: String, val film: Int, val sound: Double, val clap: Int, val length: Double, val mark: Double? = null)
        val worst = listOf(
            Clap("the film is early, key frame at the mark", 9_000, 3_437.3, 4_800, 4.0, 3_420.0),
            Clap("the film is early, no key frame near", 9_000, 3_737.3, 5_100, 4.0),
            Clap("the film is late", 6_000, -412.7, 1_300, 4.0),
            Clap("both start together", 5_000, 0.0, 900, 3.0),
            Clap("the film ends before the sound", 4_000, 1_020.4, 2_500, 5.0),
        ).map { c ->
            val film = File(context.cacheDir, "clap.mp4")
            val (white, first) = clapFilm(film, c.film, c.clap, c.mark)
            val wav = File(context.cacheDir, "clap.wav")
            // The camera names the time of its first picture, and the core the time of its first sample.
            clickSound(wav, c.length, (white - c.sound) / 1000)
            val video = File(dir, "clap.mp4")
            val seconds = Join(context).make(film, c.sound - first, wav, video)
            val tracks = Tracks(video)
            val seen = whitePicture(video)
            val raw = File(context.cacheDir, "clap.f32")
            val heard = BeatDecoder.decode(context, Uri.fromFile(video), raw).let { sound ->
                val samples = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
                (0 until sound.frames.toInt()).maxByOrNull { abs(samples.get(it * sound.channels)) }!! * 1000.0 / sound.rate
            }
            val error = seen - heard
            log("clap, ${c.name}: picture $seen ms, click $heard ms, error $error ms, ${seconds - c.length} s before the sound, ${tracks.pictures.size} pictures")
            assertEquals("${c.name}: the first picture", 0L, tracks.pictures.first())
            assertTrue("${c.name}: $seconds s", seconds - c.length in -.001..0.301)
            assertTrue("${c.name}: the sound track ${tracks.soundUs}", abs(tracks.soundUs / 1e6 - seconds) < .06)
            abs(error)
        }.max()
        log("clap, the largest error: $worst ms")
        assertTrue("picture and sound are $worst ms apart", worst < 10)
    }

    @Test fun joinRefusesABadTimeAndStops() {
        val film = File(dir, "f.mp4")
        clapFilm(film, 1_500, 500, null)
        val wav = File(context.cacheDir, "clap.wav").also { clickSound(it, 20.0, .5) }
        val target = File(dir, "v.mp4")
        fun code(work: () -> Unit) = (runCatching(work).exceptionOrNull() as? CameraFault)?.code
        assertEquals("bad_time", code { Join(context).make(film, -1_100.0, wav, target) })
        assertEquals("bad_time", code { Join(context).make(film, 1_700.0, wav, target) })
        lateinit var join: Join
        join = Join(context) { if (it > .3) join.stopped = true }
        assertEquals("cancelled", code { join.make(film, 0.0, wav, target) })
        assertEquals("no half file", listOf(film), dir.listFiles()!!.toList())
    }

    @Test fun theClockAndTheTurn() {
        val ms = 1_000_000L
        val now = 5_000_000 * ms
        val boot = 90_000 * ms // the phone slept so long
        assertEquals("CLOCK_MONOTONIC", 0L, VideoCamera.shift(now - 40 * ms, true, now, boot))
        assertEquals("CLOCK_BOOTTIME", -boot, VideoCamera.shift(now + boot - 40 * ms, false, now, boot))
        assertEquals("both fit: the flag", -300 * ms, VideoCamera.shift(now - 40 * ms, true, now, 300 * ms))
        assertEquals("no known clock", now - 50 * ms, VideoCamera.shift(7, true, now, boot) + 7)
        // A tablet that lies on its side: the right edge of the picture goes up.
        val same = FloatArray(16).also { Matrix.setIdentityM(it, 0) }
        val at = FloatArray(4)
        Matrix.multiplyMV(at, 0, fill(same, 100, 100, 1, 100, 100), 0, floatArrayOf(.5f, 1f, 0f, 1f), 0)
        assertEquals(1f, at[0], .001f); assertEquals(.5f, at[1], .001f)
        // 4:3 on 9:16: the picture loses its two sides.
        Matrix.multiplyMV(at, 0, fill(same, 960, 1280, 0, 720, 1280), 0, floatArrayOf(0f, 0f, 0f, 1f), 0)
        assertEquals(.125f, at[0], .001f); assertEquals(0f, at[1], .001f)
    }

    /** Black pictures, like a camera about each 33 ms, and a white one. Returns the clock of the white and of the first picture. */
    private fun clapFilm(file: File, length: Int, clap: Int, mark: Double?): Pair<Double, Double> {
        val times = generateSequence(0) { it + 1 }.map { it * 100 / 3.0 + (it * 7 % 5 - 2) * 1.3 + 2.6 }.takeWhile { it < length }.toList()
        val white = times.indices.minByOrNull { abs(times[it] - clap) }!!
        val key = mark?.let { m -> times.indexOfFirst { it >= m } - 1 } ?: -1
        val codec = MediaCodec.createEncoderByType("video/avc")
        codec.configure(MediaFormat.createVideoFormat("video/avc", 360, 640).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
            setInteger(MediaFormat.KEY_BIT_RATE, 1_000_000); setInteger(MediaFormat.KEY_FRAME_RATE, 30); setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
        }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        codec.start()
        val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        val info = MediaCodec.BufferInfo()
        var at = 0
        var track = -1
        while (true) {
            val slot = if (at > times.size) -1 else codec.dequeueInputBuffer(10_000)
            if (slot >= 0) {
                if (at < times.size) {
                    if (at == key) codec.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) })
                    codec.getInputImage(slot)!!.planes.forEachIndexed { i, plane -> val b = plane.buffer; val v = (if (i > 0) 128 else if (at == white) 235 else 16).toByte(); while (b.hasRemaining()) b.put(v) }
                    codec.queueInputBuffer(slot, 0, 360 * 640 * 3 / 2, Math.round((times[at] - times[0]) * 1000), 0)
                } else codec.queueInputBuffer(slot, 0, 0, Math.round((times.last() - times[0]) * 1000) + 33_000, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                at++
            }
            val out = codec.dequeueOutputBuffer(info, 10_000)
            if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { track = muxer.addTrack(codec.outputFormat); muxer.start() }
            if (out < 0) continue
            if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) muxer.writeSampleData(track, codec.getOutputBuffer(out)!!, info)
            codec.releaseOutputBuffer(out, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
        codec.release(); muxer.stop(); muxer.release()
        return times[white] to times[0]
    }

    /** A file like the ones of the core, with one click. */
    private fun clickSound(file: File, length: Double, click: Double) {
        val frames = (length * 48_000).toInt()
        val b = ByteBuffer.allocate(44 + frames * 6).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + frames * 6).put("WAVEfmt ".toByteArray()).putInt(16)
        b.putShort(1).putShort(2).putInt(48_000).putInt(48_000 * 6).putShort(6).putShort(24)
        b.put("data".toByteArray()).putInt(frames * 6)
        val at = 44 + Math.round(click * 48_000).toInt() * 6
        for (c in 0..1) { b.put(at + c * 3 + 2, 0x73.toByte()) }
        file.writeBytes(b.array())
    }

    /** The time (ms) of the white picture. */
    private fun whitePicture(file: File): Double {
        val from = MediaExtractor()
        from.setDataSource(file.path)
        val track = (0 until from.trackCount).first { from.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("video/") }
        from.selectTrack(track)
        val format = from.getTrackFormat(track)
        format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
        val codec = MediaCodec.createDecoderByType("video/avc")
        codec.configure(format, null, null, 0)
        codec.start()
        val info = MediaCodec.BufferInfo()
        val seen = ArrayList<Double>()
        var ended = false
        while (true) {
            val slot = if (ended) -1 else codec.dequeueInputBuffer(10_000)
            if (slot >= 0) {
                val size = from.readSampleData(codec.getInputBuffer(slot)!!, 0)
                ended = size < 0
                codec.queueInputBuffer(slot, 0, maxOf(size, 0), maxOf(from.sampleTime, 0), if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                from.advance()
            }
            val out = codec.dequeueOutputBuffer(info, 10_000)
            if (out < 0) continue
            if (info.size > 0) codec.getOutputImage(out)!!.let { image ->
                val light = image.planes[0].buffer
                val middle = light.get(image.planes[0].rowStride * (image.height / 2) + image.width / 2).toInt() and 0xff
                if (middle > 150) seen += info.presentationTimeUs / 1000.0
                image.close()
            }
            codec.releaseOutputBuffer(out, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
        codec.release(); from.release()
        assertEquals("one white picture: $seen", 1, seen.size)
        return seen[0]
    }

    // ---- the page ----

    /** All of it from the web page: the camera behind the page, a film, and the film in a <video> for the edit page. */
    @Test fun thePageFilmsAndPlays() {
        assumeTrue("the web view of this image is too old for the page", Build.VERSION.SDK_INT >= 33)
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var web: WebView
            lateinit var plugin: CameraPlugin
            scenario.onActivity { web = it.bridge.webView; plugin = it.bridge.getPlugin("Camera").instance as CameraPlugin }
            fun js(code: String): String {
                val done = CountDownLatch(1)
                var value = "null"
                tools.runOnMainSync { web.evaluateJavascript(code) { value = it ?: "null"; done.countDown() } }
                assertTrue("no answer from the page", done.await(20, TimeUnit.SECONDS))
                return value
            }
            fun waitFor(what: String, seconds: Int = 30, test: () -> Boolean) {
                val end = System.nanoTime() + seconds * 1_000_000_000L
                while (!test()) { assertTrue("timeout: $what", System.nanoTime() < end); Thread.sleep(50) }
            }
            fun call(method: String, options: String = "{}"): JSONObject {
                js("window.answer = null; Capacitor.nativePromise('Camera', '$method', $options).then((r) => window.answer = {r: r ?? {}}, (e) => window.answer = {e: e.code + ' ' + e.message}); 1")
                waitFor("$method $options") { js("window.answer") != "null" }
                return JSONObject(js("window.answer"))
            }
            fun good(method: String, options: String = "{}") = call(method, options).also { assertTrue("$method: $it", it.has("r")) }.getJSONObject("r")

            waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
            assertEquals("granted", good("permission", "{ask: false}").getString("camera"))
            assertTrue(call("flip").getString("e").startsWith("not_open"))
            js("document.head.insertAdjacentHTML('beforeend', '<style>*{background:transparent!important}</style>'); 1")
            log("open: ${good("open", "{facing: 'back', place: {x: 0, y: 80, w: 300, h: 533, radius: 24}}")}")
            Thread.sleep(1_000)
            val screen = tools.uiAutomation.takeScreenshot()
            File(shots, "camera.png").outputStream().use { screen.compress(Bitmap.CompressFormat.PNG, 90, it) }
            val spot = IntArray(2)
            var size = 0 to 0
            scenario.onActivity { plugin.camera.shown!!.run { getLocationOnScreen(spot); size = width to height } }
            val dots = (0 until 400).map { screen.getPixel(spot[0] + size.first * (it % 20 * 2 + 1) / 40, spot[1] + size.second * (it / 20 * 2 + 1) / 40) }
            val dark = dots.count { Color.red(it) < 24 && Color.green(it) < 24 && Color.blue(it) < 24 }
            log("the camera behind the page: at ${spot.toList()}, $size, $dark of 400 dots are dark, ${dots.toSet().size} colors")
            assertTrue("no picture behind the page", dark < 200 && dots.toSet().size > 5)

            assertTrue(good("record", "{maxSeconds: 190}").getDouble("firstMs") > 0)
            Thread.sleep(3_000)
            assertTrue(good("mark").getDouble("nowMs") > 0)
            val film = good("stop", "{discard: false}").getJSONObject("film")
            log("film: $film")
            assertEquals(listOf(720, 1280), listOf(film.getInt("width"), film.getInt("height")))
            good("close")
            js("""window.film = null; { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = Capacitor.convertFileSrc(${JSONObject.quote(film.getString("path"))});
                const tell = (what) => window.film = {what, w: v.videoWidth, h: v.videoHeight, s: v.duration, at: v.currentTime, can: v.canPlayType('video/mp4; codecs="avc1.42E01F"')};
                v.onerror = () => tell('error ' + v.error.code + ' ' + v.error.message); v.onloadeddata = () => { v.currentTime = 1.5 }; v.onseeked = () => tell('good'); document.body.append(v); v.load() } 1""")
            waitFor("the film in the page") { js("window.film") != "null" }
            val played = JSONObject(js("window.film"))
            log("in the page: $played")
            // A web view without H.264 says so with an empty text.
            if (played.getString("can") != "") {
                assertEquals("good", played.getString("what"))
                assertEquals(listOf(720, 1280), listOf(played.getInt("w"), played.getInt("h")))
                assertEquals(film.getDouble("seconds"), played.getDouble("s"), .1)
            }
            assertTrue(call("join", "{film: '/data/x.mp4', cutMs: 0, sound: '/data/x.wav', name: 'x'}").getString("e").startsWith("not_found"))
            good("drop")
            assertTrue("drop deletes all", dir.listFiles()!!.isEmpty())
        }
    }
}
