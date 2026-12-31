package com.publikhq.soundtest

import android.Manifest
import android.media.AudioManager
import android.media.audiofx.Visualizer
import android.os.Build
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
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
}
