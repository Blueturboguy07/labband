package com.publikhq.soundtest

import android.Manifest
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.opengl.Matrix
import android.os.Build
import android.provider.MediaStore
import android.util.Log
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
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
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Video Mix: the camera of the emulator, the join of picture and sound, and the photos of the phone. */
@RunWith(AndroidJUnit4::class)
class CameraTest : FilmTools() {
    @get:Rule val allowed: GrantPermissionRule = GrantPermissionRule.grant(*listOfNotNull(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO,
        Manifest.permission.WRITE_EXTERNAL_STORAGE.takeIf { Build.VERSION.SDK_INT < 29 }).toTypedArray())

    /** The script of the emulator takes these files out. */
    private val shots by lazy { File(context.getExternalFilesDir(null), "shots").apply { mkdirs() } }
    private val ends = LinkedBlockingQueue<Pair<String, Film?>>()
    private fun log(text: String) { Log.i("StudioTest", "Android ${Build.VERSION.SDK_INT}, camera: $text") }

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

    /** Without its own picture, Android shows a gray play sign on the edit page until the film is ready. */
    @Test fun aFilmHasNoGrayPlaySign() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity {
                val sign = it.bridge.webView.webChromeClient?.defaultVideoPoster
                assertNotNull("Android would take its own sign", sign)
                assertEquals("nothing to see", 0, Color.alpha(sign!!.getPixel(0, 0)))
            }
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

        Outside.video(context, video)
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
                assertEquals(film.getDouble("seconds"), played.getDouble("s"), .3) // the last picture lasts as long as the one before it: 0.1 s and more on a slow phone
            }
            assertTrue(call("join", "{film: '/data/x.mp4', cutMs: 0, sound: '/data/x.wav', name: 'x'}").getString("e").startsWith("not_found"))
            good("drop")
            assertTrue("drop deletes all", dir.listFiles()!!.isEmpty())
        }
    }
}
