package com.publikhq.soundtest

import android.Manifest
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.audiofx.Visualizer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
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
import kotlin.concurrent.thread
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Report 9e5777cf: both streams run without a fault, and the person hears nothing. Each test makes one possible cause. */
@RunWith(AndroidJUnit4::class)
class SilentTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val audio = context.getSystemService(AudioManager::class.java)
    private val studio get() = Studio.get(context)
    private fun log(text: String) { Log.i("StudioTest", "silent, Android ${Build.VERSION.SDK_INT}: $text") }
    private fun <T> on(work: () -> T): T {
        val done = CountDownLatch(1)
        var answer: Result<T>? = null
        studio.post { answer = runCatching(work); done.countDown() }
        assertTrue("no answer", done.await(40, TimeUnit.SECONDS))
        return answer!!.getOrThrow()
    }
    private fun command(json: String): JSONObject = JSONObject(on { studio.command(json) })
    private fun shell(text: String): String = ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(text))
        .use { String(it.readBytes()).trim().take(300) }

    /** The app is open with a new stream, and a key can sound. The meter comes first, see [SoundTest]. */
    private fun phone(withMic: Boolean = false, test: (Visualizer) -> Unit) = ActivityScenario.launch(MainActivity::class.java).use {
        Thread.sleep(2_000)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
        val ear = Visualizer(0).apply { scalingMode = Visualizer.SCALING_MODE_AS_PLAYED; measurementMode = Visualizer.MEASUREMENT_MODE_PEAK_RMS; enabled = true }
        studio.setFront(false)
        on {}
        studio.setFront(true)
        on { studio.start(withMic, false) }
        assertTrue(command("""{"cmd":"session.set","song":{"beat":0.5,"beats":4,"master":0.7,"end":8,"armed":"k","tracks":[
            {"id":"k","vol":0.75,"pan":0.5,"sound":{"k":"keys","inst":"Grand Piano"},"hits":[[0,8,60,0.9],[1,8,64,0.9],[2,8,67,0.9]]},{"id":"v","vol":0.75,"pan":0.5}]}}""").getBoolean("ok"))
        try { test(ear) } finally { ear.release() }
    }
    @After fun good() {
        Faults.none()
        shell("cmd notification set_dnd off")
        if (Build.VERSION.SDK_INT >= 31) shell("cmd sensor_privacy disable 0 microphone")
        audio.isMicrophoneMute = false
        audio.mode = AudioManager.MODE_NORMAL
    }

    /** Plays the song. Returns the loudness of the phone in dB and the place of the song after 1.2 s. */
    private fun plays(name: String, ear: Visualizer): Pair<Double, Double> {
        val reply = command("""{"cmd":"transport.play","at":0}""")
        val now = Visualizer.MeasurementPeakRms()
        var (loud, core) = -96.0 to 0.0
        for (i in 0 until 48) {
            Thread.sleep(25)
            if (ear.getMeasurementPeakRms(now) == Visualizer.SUCCESS) loud = maxOf(loud, now.mRms / 100.0)
            core = maxOf(core, JSONObject(studio.poll()).optDouble("left", 0.0))
        }
        val at = JSONObject(studio.poll()).optDouble("position", 0.0)
        command("""{"cmd":"transport.stop"}""")
        log("$name: phone $loud dB, core $core, place $at s, answer ${reply.opt("error") ?: "ok"}, volume ${audio.getStreamVolume(AudioManager.STREAM_MUSIC)}, ${studio.facts()}")
        return loud to at
    }

    @Test fun anotherAppTookTheSound() = phone { ear ->
        val before = plays("focus, before", ear)
        val other = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()).setOnAudioFocusChangeListener {}.build()
        audio.requestAudioFocus(other)
        Thread.sleep(1_000)
        val after = plays("focus, another app took it", ear)
        audio.abandonAudioFocusRequest(other)
        assertTrue("silent before: $before", before.first > -50)
        assertTrue("silent after another app took the sound: $after", after.first > -50 && after.second > .3)
    }

    /** What the phone does to our sound in the quiet modes. */
    @Test fun quietModes() = phone { ear ->
        plays("normal", ear)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0)
        plays("media volume 0", ear)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
        shell("cmd notification allow_dnd ${context.packageName}")
        for (mode in listOf("priority", "alarms", "none")) {
            val said = shell("cmd notification set_dnd $mode")
            Thread.sleep(500)
            plays("do not disturb, $mode ($said)", ear)
        }
        shell("cmd notification set_dnd off")
        Thread.sleep(500)
        runCatching { audio.ringerMode = AudioManager.RINGER_MODE_SILENT }.onFailure { log("silent mode: $it") }
        Thread.sleep(300)
        plays("silent mode ${audio.ringerMode}", ear)
        runCatching { audio.ringerMode = AudioManager.RINGER_MODE_NORMAL }
        audio.mode = AudioManager.MODE_IN_COMMUNICATION
        Thread.sleep(500)
        plays("mode of a call ${audio.mode}", ear)
        audio.mode = AudioManager.MODE_NORMAL
    }

    /** A take while the phone gives us no microphone. */
    @Test fun microphoneIsOff() = phone(true) { ear ->
        fun take(name: String): Double {
            Thread.sleep(700)
            studio.poll()
            val said = command("""{"cmd":"record.start","track":"v","at":0,"lead":0}""").opt("error")
            var loud = 0.0
            for (i in 0 until 40) { Thread.sleep(40); loud = maxOf(loud, JSONObject(studio.poll()).optDouble("input", 0.0)) }
            val off = if (Build.VERSION.SDK_INT >= 29) audio.activeRecordingConfigurations.joinToString { "source ${it.clientAudioSource} silenced ${it.isClientSilenced}" } else "?"
            val take = command("""{"cmd":"record.stop"}""")
            log("microphone $name: peak $loud, start ${said ?: "ok"}, take ${take.opt("result")}, notice ${take.optJSONObject("state")?.opt("notice")}, $off, mute ${audio.isMicrophoneMute}, ${studio.facts()}")
            return loud
        }
        val normal = take("normal")
        if (Build.VERSION.SDK_INT >= 31) {
            log("privacy: ${shell("cmd sensor_privacy enable 0 microphone")}")
            val off = take("switched off for all apps")
            assertTrue("no word about it: ${studio.facts()}", off > 0 || "microphone blocked" in studio.facts())
            shell("cmd sensor_privacy disable 0 microphone")
        }
        audio.isMicrophoneMute = true
        val muted = take("muted by another app")
        audio.isMicrophoneMute = true
        on { studio.setFront(false) }
        on { studio.setFront(true) }
        val again = take("muted by another app, new stream")
        plays("after the takes", ear)
        assertTrue("normal $normal, muted $muted, new stream $again", normal > 0 && muted > 0 && again > 0)
    }

    /** Both streams run, but the microphone gives only zeros on the fast way. The take after that takes another way. */
    @Test fun aWayOfZerosIsLeft() {
        Faults.mute(1)
        phone(true) {
            fun take(): Double {
                Thread.sleep(700)
                studio.poll()
                assertTrue(command("""{"cmd":"record.start","track":"v","at":0,"lead":0}""").getBoolean("ok"))
                var loud = 0.0
                for (i in 0 until 40) { Thread.sleep(40); loud = maxOf(loud, JSONObject(studio.poll()).optDouble("input", 0.0)) }
                command("""{"cmd":"record.stop"}""")
                on {}
                return loud
            }
            val first = take()
            log("zeros, first take: peak $first, ${studio.facts()}")
            val second = take()
            log("zeros, second take: peak $second, ${studio.facts()}")
            val saved = context.getSharedPreferences("sound", 0)
            val kept = saved.getInt("way", 0)
            saved.edit().remove("way").remove("android").apply()
            assertTrue("first $first, second $second, kept way $kept", first == 0.0 && second > 0 && kept == 1)
        }
    }

    /** Reports f94321ec and 91a5b6bd: the phone has little space and empties the caches, also of an app that is open. */
    @Test fun anImportWhileThePhoneCleansUp() = phone {
        val wav = File(context.filesDir, "tone.wav")
        val b = ByteBuffer.allocate(44 + 48_000 * 2).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + 96_000).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(48_000).putInt(96_000).putShort(2).putShort(16)
        b.put("data".toByteArray()).putInt(96_000)
        for (i in 0 until 48_000) b.putShort((i % 200 * 80 - 8_000).toShort())
        wav.writeBytes(b.array())
        val done = CountDownLatch(1)
        var made: Result<String>? = null
        // The queue is busy when the file is ready, like during a start of the sound on a slow phone.
        studio.post { Thread.sleep(4_000) }
        thread { studio.importAudio(Uri.fromFile(wav)) { made = it; done.countDown() } }
        Thread.sleep(1_500)
        log("clean up: ${context.cacheDir.list()?.toList()} -> ${shell("pm trim-caches 999999999999")} -> ${context.cacheDir.list()?.toList()}")
        assertTrue(done.await(30, TimeUnit.SECONDS))
        log("import: $made")
        wav.delete()
        assertTrue("$made", JSONObject(made!!.getOrThrow()).getBoolean("ok"))
    }
}
