package com.publikhq.soundtest

import android.Manifest
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.audiofx.Visualizer
import android.os.Build
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.sin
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

    /** The loudness of a tone that Android itself plays on its fast way, without our core and without Oboe. */
    private fun fastTone(ear: Visualizer): Double {
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(48_000).setEncoding(AudioFormat.ENCODING_PCM_FLOAT).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build())
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY).build()
        track.play()
        val writer = thread { val x = FloatArray(48_000 * 3) { .3f * sin(it / 2 * 2 * PI * 440 / 48_000).toFloat() }; track.write(x, 0, x.size, AudioTrack.WRITE_BLOCKING) }
        val loud = heard(ear).first
        log("a tone of Android on mode ${track.performanceMode} (1 = fast): $loud dB, ${track.playbackHeadPosition} frames played")
        writer.join(5_000)
        track.release()
        return loud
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
            on { studio.start(withMic, safe) }
            command(song)
            log("$name: ${studio.facts()}, route ${command("""{"cmd":"state.get"}""").getJSONObject("state").getJSONObject("route")}")
            val ear = Visualizer(0).apply { scalingMode = Visualizer.SCALING_MODE_AS_PLAYED; measurementMode = Visualizer.MEASUREMENT_MODE_PEAK_RMS; enabled = true }
            val tone = fastTone(ear)
            fun check(what: String, start: List<String>, stop: List<String>) {
                Thread.sleep(700)
                val before = heard(ear).first
                start.forEach { command(it) }
                val (loud, core) = heard(ear)
                stop.forEach { command(it) }
                log("$name, $what: core peak $core, phone $before -> $loud dB")
                // Where the meter does not hear a fast tone of Android itself, it says nothing about our fast sound.
                val deaf = tone < -50 && studio.facts().contains("LowLatency")
                if (core < .02 || !deaf && loud < -50) quiet += "$name, $what: core $core, phone $loud dB"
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
