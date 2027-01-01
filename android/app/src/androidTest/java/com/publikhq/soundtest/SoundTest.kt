package com.publikhq.soundtest

import android.Manifest
import android.app.NotificationManager
import android.media.AudioManager
import android.media.audiofx.Visualizer
import android.os.Build
import android.os.Debug
import android.os.Process
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Report af7f4c58 (Android 9): a key, the drum machine and the song must come out of the phone, also after a recording and on each way to open the sound. */
@RunWith(AndroidJUnit4::class)
class SoundTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val studio get() = Studio.get(context)
    private fun log(text: String) { Log.i("StudioTest", "Android ${Build.VERSION.SDK_INT}: $text") }
    private fun <T> on(work: () -> T): T {
        val done = CountDownLatch(1)
        var answer: Result<T>? = null
        studio.post { answer = runCatching(work); done.countDown() }
        assertTrue("no answer", done.await(40, TimeUnit.SECONDS))
        return answer!!.getOrThrow()
    }
    private fun command(json: String): JSONObject = JSONObject(on { studio.command(json) }).also { assertTrue("$json: $it", it.getBoolean("ok")) }

    /** The loudness of all sound that Android plays now, in dB, and the peak that the core made. */
    private fun heard(ear: Visualizer): Pair<Double, Double> {
        val now = Visualizer.MeasurementPeakRms()
        var (loud, core) = -96.0 to 0.0
        for (i in 0 until 40) {
            Thread.sleep(25)
            if (ear.getMeasurementPeakRms(now) == Visualizer.SUCCESS) loud = maxOf(loud, now.mRms / 100.0)
            core = maxOf(core, JSONObject(studio.poll()).optDouble("left", 0.0))
        }
        return loud to core
    }

    /** The real instruments come out of the APK: each one loads and sounds. */
    @Test fun realInstrumentsPlay() {
        val packs = context.assets.list("").orEmpty().filter { it.endsWith(".pack") }
        val list = command("""{"cmd":"sounds.list"}""").getJSONArray("result")
        assertTrue("${list.length()} of ${packs.size}", list.length() == packs.size)
        for (i in 0 until list.length()) {
            val name = list.getJSONObject(i).getString("name")
            val track = if (name == "Real Drum Kit") """"sound":{"k":"drums","kit":"$name"},"hits":[[0,1.5,0,0.9]]""" else """"sound":{"k":"keys","inst":"$name"},"hits":[[0,1.5,48,0.9]]"""
            command("""{"cmd":"session.set","song":{"beat":0.5,"beats":4,"master":0.75,"end":2,"tracks":[{"id":"a","vol":0.75,"pan":0.5,$track}]}}""")
            val began = System.nanoTime()
            val peak = command("""{"cmd":"export.render","name":"real"}""").getJSONObject("result").getDouble("peak")
            log("$name: peak $peak in ${(System.nanoTime() - began) / 1_000_000} ms")
            assertTrue("$name: $peak", peak > 0.01)
        }
    }

    /** 10 s of a song: a held voice, drums and bass. 32-bit floats, 48 kHz, stereo. */
    private fun song(seconds: Int): File {
        val noise = Random(7)
        val x = FloatArray(seconds * 96_000)
        for (i in 0 until x.size / 2) {
            val t = i / 48_000.0
            val beat = t % 0.5
            val tone = 2 * Math.PI * 196 * (t + 0.0008 * sin(2 * Math.PI * 5.5 * t))
            val voice = (1..12).sumOf { k -> sin(tone * k) * (exp(-((196 * k - 700) / 250.0).pow(2)) + 0.6 * exp(-((196 * k - 1150) / 300.0).pow(2)) + 0.1) } * (if (t % 4 < 3) 0.1 else 0.0)
            val kick = sin(2 * Math.PI * (50 * beat + 4 * (1 - exp(-beat * 30)))) * exp(-beat * 12) * 0.4
            val hat = (noise.nextDouble() - 0.5) * exp(-((t + 0.25) % 0.5) * 40) * 0.3
            val bass = sin(2 * Math.PI * (if (t % 2 < 1) 55.0 else 65.4) * t) * 0.2
            x[2 * i] = (voice + kick + bass + hat * 1.3).toFloat()
            x[2 * i + 1] = (voice + kick + bass + hat * 0.7).toFloat()
        }
        return File(context.cacheDir, "split.raw").apply { writeBytes(ByteBuffer.allocate(x.size * 4).order(ByteOrder.LITTLE_ENDIAN).also { it.asFloatBuffer().put(x) }.array()) }
    }

    /** Report ea4c1b6f: the Splitter finds its nets in the APK. The stems together are the song again, and Cancel ends the work. */
    @Test fun splitterTakesASongApart() {
        val raw = song(10)
        val clip = command("""{"cmd":"clip.import","path":"${raw.path}","rate":48000,"channels":2,"name":"song"}""").getJSONObject("result").getString("clip")
        fun sound(name: String) = File(studio.projectDir, "clips/$name.wav").readBytes().let { ByteBuffer.wrap(it, 44, it.size - 44).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer() }.let { b -> ShortArray(b.remaining()).also { all -> b.get(all) } }
        fun start(stems: String) = command("""{"cmd":"split.start","clip":"$clip","stems":$stems}""").getJSONObject("result").getLong("id")
        for (stems in listOf("""["Vocals","Others"]""", """["Vocals","Drums","Bass","Others"]""")) {
            val (before, began) = Debug.getNativeHeapAllocatedSize() to System.nanoTime()
            val id = start(stems)
            var (peak, guess) = 0L to ""
            var end = JSONObject()
            while (!end.has("clips")) {
                end = command("""{"cmd":"split.step","id":$id}""").getJSONObject("result")
                if (guess.isEmpty() && !end.isNull("left")) guess = "${end.getDouble("left").roundToInt()} s left at ${(System.nanoTime() - began) / 1_000_000} ms"
                peak = maxOf(peak, Debug.getNativeHeapAllocatedSize() - before)
                assertTrue("too slow: $end", System.nanoTime() - began < 240e9)
                Thread.sleep(20)
            }
            log("Splitter, 10 s, $stems: ${end.getString("engine")} in ${(System.nanoTime() - began) / 1_000_000} ms, $guess, ${peak / 1_000_000} MB, ${Runtime.getRuntime().availableProcessors()} processors")
            // A slow phone with 32 bits may take the engine without a model.
            assertTrue("$end", end.getString("engine") in listOf("nets", "voice") || !Process.is64Bit())
            val parts = end.getJSONArray("clips").let { c -> List(c.length()) { sound(c.getString(it)) } }
            val x = raw.readBytes().let { ByteBuffer.wrap(it).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer() }
            assertTrue("${parts.map { it.size }}", parts.all { it.size == 960_000 })
            val far = (0 until 960_000).maxOf { i -> abs(parts.sumOf { it[i].toInt() } / 32768f - x[i]) }
            assertTrue("the stems together are not the song: $far", far < 0.001)
        }
        raw.delete()
        val id = start("""["Vocals","Others"]""")
        Thread.sleep(300)
        val began = System.nanoTime()
        command("""{"cmd":"split.stop","id":$id}""")
        val after = JSONObject(on { studio.command("""{"cmd":"split.step","id":$id}""") })
        log("Splitter, Cancel: ${(System.nanoTime() - began) / 1_000_000} ms")
        assertTrue("$after", !after.getBoolean("ok") && after.getString("error") == "no_split")
    }

    @Test fun everySoundLeavesThePhone() = ActivityScenario.launch(MainActivity::class.java).use {
        Thread.sleep(2_000)
        val audio = context.getSystemService(AudioManager::class.java)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
        val song = """{"cmd":"session.set","song":{"beat":0.5,"beats":4,"master":0.7,"end":8,"armed":"k","tracks":[
            {"id":"k","vol":0.75,"pan":0.5,"sound":{"k":"keys","inst":"Grand Piano"},"hits":[[0,8,60,0.9]]},
            {"id":"d","vol":0.75,"pan":0.5,"sound":{"k":"drums","kit":""},"hits":[]},{"id":"v","vol":0.75,"pan":0.5}]}}"""
        val quiet = ArrayList<String>()
        for ((name, withMic, safe) in listOf(Triple("listen", false, false), Triple("microphone", true, false), Triple("safe mode", true, true))) {
            // The meter comes first: it does not hear a stream that has the fast mixer of Android, and with a meter Android gives the normal one.
            val ear = Visualizer(0).apply { scalingMode = Visualizer.SCALING_MODE_AS_PLAYED; measurementMode = Visualizer.MEASUREMENT_MODE_PEAK_RMS; enabled = true }
            studio.setFront(false)
            on {}
            studio.setFront(true)
            on { studio.start(withMic, safe) }
            command(song)
            log("$name: ${studio.facts()}, route ${command("""{"cmd":"state.get"}""").getJSONObject("state").getJSONObject("route")}")
            fun check(what: String, start: List<String>, stop: List<String>) {
                Thread.sleep(700)
                val before = heard(ear).first
                start.forEach { command(it) }
                val (loud, core) = heard(ear)
                stop.forEach { command(it) }
                log("$name, $what: core peak $core, phone $before -> $loud dB")
                if (core < .02 || loud < -50) quiet += "$name, $what: core $core, phone $loud dB"
            }
            val key = """{"cmd":"live.touch","track":"k","note":60,"vel":"""
            fun all(when_: String) {
                check("a key$when_", listOf("${key}0.9}"), listOf("${key}0}"))
                check("the drum machine$when_", listOf("""{"cmd":"live.loop","track":"d","seconds":0.5,"hits":[[0,0.2,0,0.9],[0.25,0.2,1,0.9]]}"""), listOf("""{"cmd":"live.loop","track":"d"}"""))
                check("the song$when_", listOf("""{"cmd":"transport.play","at":0}"""), listOf("""{"cmd":"transport.stop"}"""))
            }
            all("")
            if (withMic) {
                command("""{"cmd":"record.start","track":"v","at":0,"lead":0}""")
                Thread.sleep(1_500)
                log("$name, take: ${command("""{"cmd":"record.stop"}""").get("result")}")
                all(" after a recording")
            }
            ear.release()
        }
        on { studio.start(true, false) }
        assertTrue("no sound: $quiet", quiet.isEmpty())
    }

    /** Report b60a4c58: a song plays on behind a dark screen, without the microphone. When nothing plays, the phone keeps nothing of it. */
    @Test fun theSongPlaysOnBehindADarkScreen() = ActivityScenario.launch(MainActivity::class.java).use {
        Thread.sleep(2_000)
        val audio = context.getSystemService(AudioManager::class.java)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
        val ear = Visualizer(0).apply { scalingMode = Visualizer.SCALING_MODE_AS_PLAYED; measurementMode = Visualizer.MEASUREMENT_MODE_PEAK_RMS; enabled = true }
        fun cards() = context.getSystemService(NotificationManager::class.java).activeNotifications.size
        fun place() = JSONObject(studio.poll()).getDouble("position")
        fun stream() = JSONObject(studio.describe()).run { "way ${opt("way")}, microphone ${optJSONObject("input") != null}" }
        fun front(now: Boolean) { studio.setFront(now); on {} }
        fun song(end: Int) = command("""{"cmd":"session.set","song":{"beat":0.5,"beats":4,"master":0.7,"end":$end,"tracks":[
            {"id":"k","vol":0.75,"pan":0.5,"sound":{"k":"keys","inst":"Grand Piano"},"hits":[${(0 until end * 2).joinToString(",") { "[${it / 2.0},0.5,60,0.9]" }}]}]}}""")
        fun play(name: String?) {
            studio.song = name?.let { CardText(it, "Play", "Pause", "Close", "Song") }
            command("""{"cmd":"transport.play","at":0}""")
            Thread.sleep(1_500)
        }
        on { studio.start(true, false) }
        val before = stream()
        song(60)
        play(null)
        front(false)
        assertTrue("the sound of a tool ends with the page", Native.health() < 0 && cards() == 0)
        front(true)
        play("My song")
        assertTrue("no card", cards() == 1)
        val (left, began) = place() to System.nanoTime()
        front(false)
        val (loud, core) = heard(ear)
        Thread.sleep(2_000)
        val (far, time) = place() - left to (System.nanoTime() - began) / 1e9
        log("behind a dark screen: ${stream()}, core $core, phone $loud dB, the song moved $far s in $time s")
        assertTrue("the microphone is open: ${stream()}", stream().endsWith("microphone false"))
        assertTrue("the song does not go on: $far s, $loud dB", far in time * .7..time + .2 && loud > -50)
        front(true)
        val back = place()
        log("back in front: ${stream()}, before $before, place $left + $far -> $back")
        assertTrue("another stream: ${stream()}", stream() == before)
        assertTrue("the song jumped: $back", back >= left + far && back < left + far + 2)
        command("""{"cmd":"record.start","track":"k","at":0,"lead":0,"notes":true}""")
        Thread.sleep(500)
        studio.outside(Card.PLAY)
        on {}
        Thread.sleep(500)
        assertTrue("Play on a headset ends a take of notes", JSONObject(studio.poll()).getBoolean("recording"))
        command("""{"cmd":"record.stop"}""")
        play("My song")
        front(false)
        studio.outside(Card.PAUSE)
        on {}
        val at = place()
        Thread.sleep(500)
        assertTrue("Pause: the stream is open", Native.health() < 0 && cards() == 1 && place() == at)
        studio.outside(Card.PLAY)
        on {}
        Thread.sleep(1_500)
        assertTrue("Play on the card: $at -> ${place()}", place() > at + .5 && stream().endsWith("microphone false"))
        song(3)
        for (i in 0 until 100) if (Native.health() >= 0 || cards() > 0) Thread.sleep(100)
        log("the song is over at ${place()}: ${cards()} cards, health ${Native.health()}")
        assertTrue("after the end something stays", Native.health() < 0 && cards() == 0 && !Studio.plays)
        ear.release()
        front(true)
    }
}
