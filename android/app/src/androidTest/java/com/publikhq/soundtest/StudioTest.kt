package com.publikhq.soundtest

import android.Manifest
import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.content.pm.ShortcutManager
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.provider.MediaStore
import android.util.Log
import android.view.WindowManager
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class StudioTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)

    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private lateinit var web: WebView

    private fun log(text: String) { Log.i("StudioTest", text) }

    @Before fun sine() { writeWav(wav, 44_100, 4) }
    private val wav get() = File(context.cacheDir, "tone.wav")

    @Test fun decodesWavExactly() {
        val raw = File(context.cacheDir, "tone.f32")
        val result = BeatDecoder.decode(context, Uri.fromFile(wav), raw)
        log("wav: $result, ${raw.length()} bytes")
        assertEquals(44_100, result.rate)
        assertEquals(2, result.channels)
        assertEquals(4L * 44_100, result.frames)
        assertEquals(result.frames * 2 * 4, raw.length())
        val samples = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        for (i in 0 until 44_100) assertEquals(tone(i, 44_100), samples.get(i * 2), 0.0001f)
    }

    @Test fun decodesAac() {
        val file = File(context.cacheDir, "tone.m4a")
        writeAac(file, 44_100, 3)
        val raw = File(context.cacheDir, "aac.f32")
        val result = BeatDecoder.decode(context, Uri.fromFile(file), raw)
        log("aac: $result, ${raw.length()} bytes")
        assertEquals(44_100, result.rate)
        assertEquals(1, result.channels)
        assertTrue(abs(result.frames - 3 * 44_100) < 5_000)
        val samples = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        val peak = (0 until samples.limit()).maxOf { abs(samples.get(it)) }
        assertTrue("peak $peak", peak in 0.3f..0.7f)
    }

    @Test fun rejectsAFileThatIsNotAudio() {
        val file = File(context.cacheDir, "text.mp3").apply { writeText("no sound here") }
        val raw = File(context.cacheDir, "text.f32")
        assertTrue(runCatching { BeatDecoder.decode(context, Uri.fromFile(file), raw) }.isFailure)
    }

    /** The five files of the export: another program (MediaExtractor and the decoders of the phone) opens each one and hears the same song. */
    @Test fun exportsAllFiveFormats() {
        val folder = File(context.cacheDir, "formats").apply { deleteRecursively(); mkdirs() }
        val core = Native.create(folder.path.toByteArray())
        try {
            fun say(json: String) = ok(String(Native.command(core, json.toByteArray())))
            val raw = File(folder, "in.f32")
            val n = 4 * 48_000
            val sound = ByteBuffer.allocate(n * 8).order(ByteOrder.LITTLE_ENDIAN)
            for (i in 0 until n) { sound.putFloat(tone(i, 48_000)); sound.putFloat(tone(i, 48_000) / 2) }
            raw.writeBytes(sound.array())
            val clip = say(JSONObject().put("cmd", "clip.import").put("path", raw.path).put("rate", 48_000).put("channels", 2).put("name", "x").toString()).getJSONObject("result").getString("clip")
            say("""{"cmd":"session.set","song":${song(clip, 4.0)}}""")
            fun export(format: String): File {
                val start = System.currentTimeMillis()
                val file = File(say("""{"cmd":"export.render","name":"My song","title":"My song","format":"$format"}""").getJSONObject("result").getString("path"))
                log("$format: ${file.length()} bytes, ${System.currentTimeMillis() - start} ms")
                assertEquals("My song.$format", file.name)
                return file
            }
            val wav = export("wav")
            val frames = (wav.length() - 44) / 6
            for ((format, type, near) in listOf(Triple("wav", "audio/raw", 0L), Triple("m4a", "audio/mp4a-latm", 5_000L), Triple("mp3", "audio/mpeg", 3_000L), Triple("flac", "audio/", 0L), Triple("ogg", "audio/vorbis", 48L))) {
                val file = when (format) { "wav" -> wav; "m4a" -> M4a.from(wav); else -> export(format) }
                val extractor = MediaExtractor()
                extractor.setDataSource(file.path)
                val track = extractor.getTrackFormat(0)
                log("$format: $track")
                assertEquals(1, extractor.trackCount)
                assertTrue("$format is ${track.getString(MediaFormat.KEY_MIME)}", track.getString(MediaFormat.KEY_MIME)!!.startsWith(type))
                assertEquals(48_000, track.getInteger(MediaFormat.KEY_SAMPLE_RATE))
                assertEquals(2, track.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
                extractor.release()
                val back = File(folder, "back.f32")
                val result = BeatDecoder.decode(context, Uri.fromFile(file), back)
                log("$format: $result, WAV $frames frames")
                assertTrue("$format has ${result.frames} frames, the WAV has $frames", abs(result.frames - frames) <= near)
                val x = ByteBuffer.wrap(back.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
                assertTrue("$format is silent", (0 until x.limit()).maxOf { abs(x.get(it)) } > 0.05f)
            }
            assertEquals("no half file stays", 5, File(folder, "files/export").listFiles()!!.size)
        } finally {
            folder.deleteRecursively()
        }
    }

    /** Import, record, play and export. The commands go from the web page through the Capacitor bridge. */
    @Test fun recordsPlaysAndExports() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { web = it.bridge.webView }
            waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
            js(
                """window.seen = {live: 0, state: 0, stream: []};
                for (const name of ['live', 'state', 'stream']) Capacitor.nativeCallback('Studio', 'addListener', {eventName: name},
                    (data) => { if (name === 'stream') seen.stream.push(data); else seen[name]++ }); 1"""
            )
            val studio = Studio.get(context)

            val started = ok(call("start", JSONObject().put("mic", true)))
            val latency = started.getJSONObject("state").getJSONObject("latency").getDouble("reportedMs")
            log("start: $started")
            log("streams: ${studio.describe()}")
            assertTrue("latency $latency", latency > 0 && latency < 1000)

            val done = CountDownLatch(1)
            var loaded: Result<String>? = null
            Thread { studio.importAudio(Uri.fromFile(wav)) { loaded = it; done.countDown() } }.start()
            assertTrue(done.await(30, TimeUnit.SECONDS))
            val clip = ok(loaded!!.getOrThrow()).getJSONObject("result")
            log("import: $clip")
            assertEquals("tone", clip.getString("name"))
            assertEquals(4.0, clip.getDouble("seconds"), 0.01)
            assertEquals("no temp file stays", 0, context.cacheDir.listFiles()!!.count { it.name.endsWith(".f32") && it.name.startsWith("beat") })
            ok(command("""{"cmd":"session.set","song":${song(clip.getString("clip"), 4.0)}}"""))

            // The user chooses a microphone: the take below comes from it. Then the phone decides again.
            val mics = studio.inputs()
            log("microphones: $mics")
            assertEquals("", mics.second)
            val main = mics.first.first()
            assertEquals("Built–in", main.kind)
            // The microphone of a phone has no sockets: nobody can take its channel 2, and its stream stays as it always was.
            fun channel(n: Int): String {
                js("window.answer = null; Capacitor.nativePromise('Studio', 'setChannel', {channel: $n}).then((r) => window.answer = r); 1")
                waitFor("the channel") { js("window.answer") != "null" }
                return js("window.answer.channels + ' ' + window.answer.channel").trim('"')
            }
            fun open() = JSONObject(studio.describe()).getJSONObject("input").getInt("channels")
            val sides = channel(2)
            assertTrue(sides, sides == "1 1" || sides == "2 1")
            assertEquals(1, open())
            // Where Android gives it a left and a right side, a person can choose stereo, and go back to mono.
            if (sides == "2 1") {
                val stereo = channel(-1)
                log("stereo: $stereo, ${studio.describe()}")
                assertEquals(if (open() > 1) "2 -1" else "2 1", stereo)
                ok(command("""{"cmd":"record.start","track":"a","at":0,"lead":0}"""))
                Thread.sleep(1_000)
                val two = ok(command("""{"cmd":"record.stop"}""")).getJSONObject("result")
                log("stereo take: $two")
                assertEquals("channels of the take", if (stereo == "2 -1") 2 else 1, java.io.RandomAccessFile(File(context.filesDir, "project/clips/${two.getString("clip")}.wav"), "r").use { it.seek(22); it.read() })
                assertEquals("2 1", channel(1))
                assertEquals(1, open())
            }
            js("window.answer = null; Capacitor.nativePromise('Studio', 'setInput', ${JSONObject().put("key", main.key)}).then((r) => window.answer = r); 1")
            waitFor("the other microphone") { js("window.answer?.chosen") == JSONObject.quote(main.key) }
            assertEquals(main.id, JSONObject(studio.describe()).getJSONObject("input").getInt("device"))
            assertTrue(ok(command("""{"cmd":"state.get"}""")).getJSONObject("state").getJSONObject("route").getString("name").endsWith(main.key))

            val before = JSONObject(studio.poll())
            val asked = System.nanoTime() / 1e6
            assertTrue(ok(command("""{"cmd":"record.start","track":"a","at":0,"lead":0}""")).getJSONObject("state").getBoolean("recording"))
            val answered = System.nanoTime() / 1e6
            Thread.sleep(2_500)
            val during = JSONObject(studio.poll())
            log("while recording: $during")
            assertTrue(during.getBoolean("recording"))
            assertTrue(during.getDouble("position") > 1.0)
            assertTrue(during.getLong("callbacks") > before.getLong("callbacks") + 20)
            val take = ok(command("""{"cmd":"record.stop"}""")).getJSONObject("result")
            log("take: $take")
            assertTrue(take.getDouble("seconds") in 1.5..4.0)
            // Video Mix puts the picture under the sound with this time (CLOCK_MONOTONIC).
            val first = take.getDouble("firstMs")
            log("first sample: ${first - asked} ms after the command, the phone says ${JSONObject(studio.describe()).getInt("stampMs")} ms to the app")
            assertTrue("the time of the first sample is not in the take: ${first - asked}", first > asked - 100 && first < answered + 1_000)

            ok(command("""{"cmd":"transport.play","at":0}"""))
            Thread.sleep(1_000)
            val playing = JSONObject(studio.poll())
            log("while playing: $playing")
            assertTrue(playing.getBoolean("playing"))
            // A read clears the meter, and the app's own live timer reads it too. So read many times and keep the highest.
            val heard = (0 until 50).maxOf { Thread.sleep(20); JSONObject(studio.poll()).getDouble("left") }
            assertTrue("playback is silent: $heard", heard > 0.05)
            assertTrue(playing.getLong("callbacks") > during.getLong("callbacks"))
            assertTrue(!playing.getBoolean("fault"))
            ok(command("""{"cmd":"transport.stop"}"""))
            js("window.answer = null; Capacitor.nativePromise('Studio', 'setInput', {key: ''}).then((r) => window.answer = r); 1")
            waitFor("the choice of the phone") { js("window.answer?.chosen") == "\"\"" }

            val export = ok(command("""{"cmd":"export.render","name":"song"}""")).getJSONObject("result")
            log("export: $export")
            val mix = File(export.getString("path"))
            assertTrue(export.getDouble("peak") > 0.05)
            assertEquals("RIFF", String(mix.readBytes().copyOf(4)))
            assertTrue(mix.length() >= (3.9 * 48_000 * 2 * 3).toLong())

            // The file for the share sheet: AAC with the same length and the same tone.
            val m4a = M4a.from(mix)
            val raw = File(context.cacheDir, "share.f32")
            val shared = BeatDecoder.decode(context, Uri.fromFile(m4a), raw)
            log("m4a: $shared, ${m4a.length()} bytes")
            assertEquals(48_000, shared.rate)
            assertEquals(2, shared.channels)
            assertTrue(abs(shared.frames - (mix.length() - 44) / 6) < 5_000)
            val samples = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            assertTrue("the m4a file is silent", (0 until samples.limit()).maxOf { abs(samples.get(it)) } > 0.05f)

            // A take ends cleanly when the app goes to the back, and the stream comes again at the return.
            ok(command("""{"cmd":"record.start","track":"a","at":0,"lead":0}"""))
            Thread.sleep(1_000)
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
            waitFor("the stop in the background") { Native.health() < 0 }
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
            waitFor("the restart in front") { Native.health() > 0 }
            val back = ok(command("""{"cmd":"state.get"}""")).getJSONObject("state")
            log("back in front: $back")
            assertTrue(!back.getBoolean("recording"))

            val seen = JSONObject(js("window.seen"))
            log("events: $seen")
            assertTrue(seen.getInt("live") > 30)
            assertTrue(seen.getInt("state") > 0)
            assertTrue(seen.getJSONArray("stream").length() >= 3)
            assertTrue(seen.getJSONArray("stream").getJSONObject(0).getBoolean("running"))
        }
    }

    /** Reports da96ce86 and f1cfb398: nobody found an exported file. The share sheet opens, a copy is in the folder "Download", and the page hears of it when the person is back. */
    @Test fun anExportIsAlsoInTheFolderDownload() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { web = it.bridge.webView }
            waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
            js("window.saved = null; window.shared = null; Capacitor.nativeCallback('Studio', 'addListener', {eventName: 'saved'}, (d) => { window.saved = d.fault }); 1")
            val name = "Export ${System.currentTimeMillis()}"
            val file = File(context.filesDir, "project/files/export/$name.wav").apply { parentFile!!.mkdirs() }
            wav.copyTo(file)
            fun copies(): List<Long> = context.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Downloads.SIZE), "${MediaStore.Downloads.DISPLAY_NAME} LIKE '$name%.wav'", null, null)!!.use { c -> generateSequence { if (c.moveToNext()) c.getLong(0) else null }.toList() }
            try {
                js("Capacitor.nativePromise('Studio', 'share', {path: '${file.path}'}).then(() => { window.shared = 'open' }, (e) => { window.shared = e.message }); 1")
                waitFor("the share sheet") { js("window.shared") != "null" }
                assertEquals("\"open\"", js("window.shared"))
                assertEquals(listOf(file.length()), copies())
                waitFor("the sheet is in front") { scenario.state != androidx.lifecycle.Lifecycle.State.RESUMED }
                assertEquals("behind the sheet nobody reads it", "null", js("window.saved"))
                // The sheet needs a second to come, and a "back" before that goes nowhere.
                waitFor("the sheet goes") {
                    Thread.sleep(1500)
                    (scenario.state == androidx.lifecycle.Lifecycle.State.RESUMED).also {
                        if (!it) InstrumentationRegistry.getInstrumentation().uiAutomation.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
                    }
                }
                // Here the page is at the sign-in. The words are in web/export.test.ts.
                waitFor("the message") { js("window.saved") == "\"\"" }
            } finally {
                file.delete()
                context.contentResolver.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, "${MediaStore.Downloads.DISPLAY_NAME} LIKE '$name%'", null)
            }
        }
    }

    /** Report 0f850e4a: "it just converted them into audio". The file window of a song gives the notes of a MIDI file to the import page. A place that takes only a sound gets a reason. */
    @Test fun aMidiFileComesInAsNotes() {
        val test = InstrumentationRegistry.getInstrumentation()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { web = it.bridge.webView }
            waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
            fun pick(name: String, options: String): JSONObject {
                // The answer of the file window, without the window.
                val window = object : Instrumentation.ActivityMonitor() {
                    override fun onStartActivity(intent: Intent) = if (intent.action != Intent.ACTION_OPEN_DOCUMENT) null
                        else Instrumentation.ActivityResult(Activity.RESULT_OK, Intent().setData(Uri.parse("content://com.publikhq.soundtest.testfiles/file/$name")))
                }
                test.addMonitor(window)
                try {
                    js("window.answer = null; Capacitor.nativePromise('Studio', 'pickAudio', $options).then((r) => window.answer = {r}, (e) => window.answer = {e: e.code}); 1")
                    waitFor("$name $options") { js("window.answer") != "null" }
                    assertEquals(1, window.hits)
                    return JSONObject(js("window.answer"))
                } finally { test.removeMonitor(window) }
            }
            fun core(cmd: String, file: String) = ok(command(JSONObject().put("cmd", cmd).put("file", file).toString())).getJSONObject("result")
            fun left() = File(context.filesDir, "project/import").list().orEmpty().toSet()
            val before = left()
            for ((name, tracks) in listOf("three.mid" to 3, "melody" to 3, "box.rmi" to 1)) {
                val file = pick(name, "{track: true}").getJSONObject("r").getJSONArray("files").getJSONObject(0)
                assertEquals(name, file.getString("name"))
                assertTrue(name, core("bring.list", file.getString("file")).getBoolean("midi"))
                assertEquals(name, tracks, core("bring.notes", file.getString("file")).getJSONArray("tracks").length())
                assertEquals(name, "midi_file", pick(name, "{}").getString("e"))
            }
            assertEquals("not_midi", pick("text.mid", "{track: true}").getString("e"))
            for (options in listOf("{track: true}", "{}")) assertEquals("ok", JSONObject(pick("ok.mp3", options).getJSONObject("r").getString("reply")).getJSONObject("result").getString("name"))
            assertEquals("no file stays", before, left())
        }
    }

    /** A screen that goes off ends a take. The page tells the phone that the Studio is open (`turn`), and the window keeps the screen on, like BandLab. */
    @Test fun theScreenStaysOnInTheStudio() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { web = it.bridge.webView }
            waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
            ok(call("start", JSONObject().put("mic", true)))
            fun on(): Boolean {
                var flags = 0
                scenario.onActivity { flags = it.window.attributes.flags }
                return flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0
            }
            fun page(awake: Boolean) = js("Capacitor.nativePromise('Studio', 'turn', { free: false, awake: $awake }); 1")
            page(false)
            waitFor("the screen may go off on the Create page") { !on() }
            page(true)
            waitFor("the screen stays on in the Studio, with no sound") { on() }
            ok(command("""{"cmd":"transport.play","at":0}"""))
            ok(command("""{"cmd":"transport.stop"}"""))
            Thread.sleep(500)
            assertTrue("a stop of the song does not change it", on())
            page(false)
            waitFor("the screen may go off after the Studio") { !on() }
        }
    }

    /** "Report a Bug" in the menu of the app's icon, with the flags of Android for a static shortcut: the page opens, and the activity with the open song stays. */
    @Test fun theIconMenuOpensTheReport() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            var before: MainActivity? = null
            scenario.onActivity { before = it; web = it.bridge.webView }
            waitFor("the page") { js("typeof window.studioBack") == "\"function\"" }
            assertEquals("false", js("!!document.querySelector('.rp')"))
            val item = context.getSystemService(ShortcutManager::class.java).manifestShortcuts.single()
            context.startActivity(item.intent!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_TASK_ON_HOME))
            waitFor("the report") { js("!!document.querySelector('.rp')") == "true" }
            scenario.onActivity { assertSame(before, it) }
        }
    }

    /** From the finger to the block with its sound: the plugin and its queue, and the short way. A new song for the core holds the queue. */
    @Test fun aFingerDoesNotWaitForTheQueue() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { web = it.bridge.webView }
            waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
            val studio = Studio.get(context)
            ok(call("start", JSONObject().put("mic", false)))
            log("fingers: ${studio.facts()}, to the loudspeaker ${Native.playLatency()} ms")
            js(
                """window.pads = (...packs) => Capacitor.nativePromise('Studio', 'command', {json: JSON.stringify({cmd: 'session.set', song: {beat: .5, beats: 4, master: .75, end: 4, tracks: [
                    {id: 'pads', vol: .75, pan: .5, sound: {k: 'drums', kit: '808'}}, ...packs.map(p => ({id: p, vol: .75, pan: .5, sound: {k: 'loops', pack: p, tempo: 90, key: 'A Minor', genre: 'Trap'}}))]}})});
                window.hits = []; window.told = '';
                const now = () => performance.timeOrigin + performance.now(), wait = ms => new Promise(r => setTimeout(r, ms));
                const long = () => Capacitor.nativePromise('Studio', 'command', {json: '{"cmd":"live.touch","track":"pads","note":6,"vel":0.9}'}), short = () => { if (!studioFingers.touch('pads', 6, .9)) window.told = 'not taken' };
                window.play = async () => {
                    await pads(); await wait(500);
                    for (let i = 0; i < 40; i++) { hits.push([i % 2 ? 'short' : 'long', now()]); (i % 2 ? short : long)(); await wait(400 + i % 7) }
                    for (let i = 0; i < 8; i++) { pads('One ' + i, 'Two ' + i, 'Three ' + i); await wait(20); hits.push([i % 2 ? 'short, busy' : 'long, busy', now()]); (i % 2 ? short : long)(); await wait(3000) }
                    window.told ||= 'done'
                }; 1"""
            )
            // A read clears the meter, and the timer of the app reads it too: then the next block shows the same sound.
            val starts = ArrayList<Double>()
            js("play(); 1")
            val end = System.nanoTime() + 60_000_000_000
            var quiet = 0L
            var look = 0
            while (System.nanoTime() < end && (++look % 2000 != 0 || js("told") == "\"\"")) {
                val loud = JSONObject(studio.poll()).getDouble("left") > 0.01
                val at = System.nanoTime()
                if (loud) { if (at - quiet > 120_000_000) starts += System.currentTimeMillis().toDouble(); quiet = at }
                Thread.sleep(1)
            }
            assertEquals("\"done\"", js("told"))
            val hits = org.json.JSONArray(js("hits"))
            val late = HashMap<String, ArrayList<Double>>()
            for (i in 0 until hits.length()) {
                val (way, at) = hits.getJSONArray(i).let { it.getString(0) to it.getDouble(1) }
                late.getOrPut(way) { ArrayList() } += (starts.firstOrNull { it > at - 1 } ?: (at + 9999)) - at
            }
            val middle = late.mapValues { (way, all) ->
                log("finger to block, $way: middle ${all.sorted()[all.size / 2].toInt()} ms, worst ${all.max().toInt()} ms, ${all.map { it.toInt() }}")
                all.sorted()[all.size / 2]
            }
            assertTrue("the short way waits: $late", middle["short, busy"]!! * 2 < middle["long, busy"]!! && middle["short"]!! < middle["long"]!! + 5)
        }
    }

    // ---- helpers ----

    private fun ok(reply: String): JSONObject = JSONObject(reply).also { assertTrue(reply, it.getBoolean("ok")) }
    /** One voice track "a" with one clip from the start. */
    private fun song(clip: String, seconds: Double) =
        """{"tracks":[{"id":"a","vol":0.75,"pan":0.5,"sound":null,"audio":[{"clip":"$clip","at":0,"dur":$seconds}]}],"end":$seconds,"beat":0.5,"beats":4,"master":0.75}"""

    private fun command(json: String) = call("command", JSONObject().put("json", json))

    private fun call(method: String, options: JSONObject = JSONObject()): String {
        js("window.answer = null; Capacitor.nativePromise('Studio', '$method', $options)" +
            ".then((r) => window.answer = {r}, (e) => window.answer = {e: e.code + ' ' + e.message}); 1")
        waitFor("$method $options") { js("window.answer") != "null" }
        val answer = JSONObject(js("window.answer"))
        assertTrue("$method: $answer", answer.has("r"))
        return answer.getJSONObject("r").getString("reply")
    }

    private fun js(code: String): String {
        val done = CountDownLatch(1)
        var value = "null"
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            web.evaluateJavascript(code) { value = it ?: "null"; done.countDown() }
        }
        assertTrue("no answer from the page", done.await(20, TimeUnit.SECONDS))
        return value
    }

    private fun waitFor(what: String, test: () -> Boolean) {
        val end = System.nanoTime() + 30_000_000_000
        while (!test()) {
            assertTrue("timeout: $what", System.nanoTime() < end)
            Thread.sleep(50)
        }
    }

    private fun tone(i: Int, rate: Int) = (sin(2 * PI * 220 * i / rate) * 16_000).toInt() / 32768f

    private fun writeWav(file: File, rate: Int, seconds: Int) {
        val frames = rate * seconds
        val b = ByteBuffer.allocate(44 + frames * 4).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + frames * 4).put("WAVEfmt ".toByteArray()).putInt(16)
        b.putShort(1).putShort(2).putInt(rate).putInt(rate * 4).putShort(4).putShort(16)
        b.put("data".toByteArray()).putInt(frames * 4)
        for (i in 0 until frames) { val s = (tone(i, rate) * 32768f).toInt().toShort(); b.putShort(s); b.putShort(s) }
        file.writeBytes(b.array())
    }

    private fun writeAac(file: File, rate: Int, seconds: Int) {
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1)
        format.setInteger(MediaFormat.KEY_BIT_RATE, 96_000)
        format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        val name = MediaCodecList(MediaCodecList.REGULAR_CODECS).findEncoderForFormat(format)
        assertNotNull(name)
        val codec = MediaCodec.createByCodecName(name)
        codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        codec.start()
        val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        val info = MediaCodec.BufferInfo()
        var track = -1
        var at = 0
        var ended = false
        while (true) {
            val input = if (ended) -1 else codec.dequeueInputBuffer(10_000)
            if (input >= 0) {
                val buffer = codec.getInputBuffer(input)!!.order(ByteOrder.nativeOrder())
                val n = minOf(buffer.remaining() / 2, 1024, rate * seconds - at)
                for (i in 0 until n) buffer.putShort((tone(at + i, rate) * 32768f).toInt().toShort())
                ended = n == 0
                codec.queueInputBuffer(input, 0, n * 2, at * 1_000_000L / rate, if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                at += n
            }
            val output = codec.dequeueOutputBuffer(info, 10_000)
            if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                track = muxer.addTrack(codec.outputFormat)
                muxer.start()
            } else if (output >= 0) {
                if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                    muxer.writeSampleData(track, codec.getOutputBuffer(output)!!, info)
                }
                codec.releaseOutputBuffer(output, false)
                if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
            }
        }
        codec.release()
        muxer.stop()
        muxer.release()
    }
}
