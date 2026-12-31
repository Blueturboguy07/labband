package com.publikhq.soundtest

import android.Manifest
import android.media.AudioManager
import android.os.Build
import android.os.ParcelFileDescriptor
import android.util.Log
import android.view.WindowManager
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
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * For real phones (Test Lab), not for a release. The metronome plays through the loudspeaker, the microphone records it,
 * and the take says how fast the microphone ran, whether it has gaps, and how far it is from the beat.
 * All numbers go to the log with the tag PhoneTime. The takes go to /data/local/tmp/takes.
 */
@RunWith(AndroidJUnit4::class)
class PhoneTimeTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val studio get() = Studio.get(context)
    private val virtual = Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish"
    private fun log(text: String) { Log.i("PhoneTime", "${Build.MODEL}, Android ${Build.VERSION.RELEASE}: $text") }
    private fun <T> on(work: () -> T): T {
        val done = CountDownLatch(1)
        var answer: Result<T>? = null
        studio.post { answer = runCatching(work); done.countDown() }
        assertTrue("no answer", done.await(40, TimeUnit.SECONDS))
        return answer!!.getOrThrow()
    }
    private fun command(json: String): JSONObject = JSONObject(on { studio.command(json) }).also { log("$json -> ${it.toString().take(600)}") }
    private fun shell(text: String) = ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(text)).use { String(it.readBytes()) }

    private class Take(val seconds: Double, val wall: Double, val sound: FloatArray, val holes: Int, val gaps: Int, val notice: String)

    private fun phone(test: () -> Unit) = ActivityScenario.launch(MainActivity::class.java).use { scenario ->
        scenario.onActivity { it.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        Thread.sleep(3_000)
        val audio = context.getSystemService(AudioManager::class.java)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0)
        studio.setFront(false)
        on {}
        studio.setFront(true)
        on { studio.start(true, false) }
        log("start: ${studio.facts()}")
        // 60 beats a minute: a take that is up to half a second off still belongs to one beat only.
        assertTrue(command("""{"cmd":"session.set","song":{"beat":1.0,"beats":4,"master":0.75,"end":90,"armed":"a","click":true,"clickGain":1,
            "tracks":[{"id":"a","vol":0.75,"pan":0.5}]}}""").getBoolean("ok"))
        test()
    }

    private fun take(name: String, seconds: Int): Take {
        Thread.sleep(700)
        assertTrue(command("""{"cmd":"record.start","track":"a","at":0,"lead":0}""").getBoolean("ok"))
        val from = System.nanoTime()
        // Read it after the start: a new stream counts from zero.
        val before = JSONObject(studio.describe())
        Thread.sleep(seconds * 1_000L)
        val after = JSONObject(studio.describe())
        val wall = (System.nanoTime() - from) / 1e9
        val reply = command("""{"cmd":"record.stop"}""")
        val result = reply.getJSONObject("result")
        val state = reply.optJSONObject("state")
        val file = File(context.filesDir, "project/clips/${result.getString("clip")}.wav")
        val out = File(context.getExternalFilesDir("takes"), "$name.wav")
        file.copyTo(out, overwrite = true)
        shell("mkdir -p /data/local/tmp/takes")
        shell("cp ${out.absolutePath} /data/local/tmp/takes/$name.wav")
        val take = Take(result.getDouble("seconds"), wall, left(file.readBytes()), after.optInt("holes") - before.optInt("holes"),
            after.optInt("xruns") - before.optInt("xruns"), state?.optString("notice") ?: "")
        log("$name: take ${take.seconds} s in ${"%.3f".format(take.wall)} s of the clock (speed ${"%.4f".format(take.seconds / take.wall)}), input holes ${take.holes}, gaps ${take.gaps}, " +
            "peak ${take.sound.maxOfOrNull { abs(it) }}, longest run of zeros ${"%.1f".format(zeros(take.sound))} ms, notice ${take.notice}, latency ${state?.opt("latency")}, ${studio.facts()}")
        return take
    }

    /** The first channel of a float WAV. */
    private fun left(wav: ByteArray): FloatArray {
        val b = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
        val channels = b.getShort(22).toInt()
        var at = 12
        while (String(wav, at, 4) != "data") at += 8 + b.getInt(at + 4)
        return FloatArray((wav.size - at - 8) / 4 / channels) { b.getFloat(at + 8 + it * 4 * channels) }
    }

    /** The longest stretch of exact zeros in ms, after the first tenth of a second. A real microphone is never that still. */
    private fun zeros(x: FloatArray): Double {
        var (most, run) = 0 to 0
        for (i in 4_800 until x.size) { run = if (x[i] == 0f) run + 1 else 0; most = max(most, run) }
        return most / 48.0
    }

    /** The click of the metronome as the core makes it (song.rs, `clicks`). */
    private fun click(beat: Int): FloatArray {
        val f = if (beat % 4 == 0) 1760.0 else 1320.0
        return FloatArray(960) { val t = (it + 1) / 48_000.0; ((sin(2 * PI * f * t) + 0.4 * sin(2 * PI * f * 2.5 * t)) * 0.9975.pow(it + 1)).toFloat() }
    }

    /** For each beat that is clear enough: how many ms after its place it is in the take. */
    private fun offsets(x: FloatArray): List<Pair<Int, Double>> {
        val found = ArrayList<Pair<Int, Double>>()
        var beat = 1
        while (beat * 48_000 + 24_000 + 960 <= x.size) {
            val probe = click(beat)
            val own = sqrt(probe.sumOf { (it * it).toDouble() })
            val from = beat * 48_000 - 24_000
            var energy = 0.0
            for (i in probe.indices) energy += (x[from + i] * x[from + i]).toDouble()
            val score = FloatArray(48_000)
            for (lag in score.indices) {
                var sum = 0f
                for (i in probe.indices) sum += x[from + lag + i] * probe[i]
                score[lag] = (abs(sum) / (sqrt(max(energy, 0.0) + 1e-7) * own)).toFloat()
                val new = x[from + lag + probe.size]; val old = x[from + lag]
                energy += (new * new - old * old).toDouble()
            }
            // Much as in calibrate.rs: an echo can be louder than the direct sound, so the first top near the highest one counts.
            var high = 0
            for (i in score.indices) if (score[i] > score[high]) high = i
            val usual = sqrt(score.sumOf { (it * it).toDouble() } / score.size)
            var at = max(0, high - 480)
            while (score[at] < score[high] * 0.7f) at++
            // A click has side tops of 0.7 and more up to 2.3 ms before its true top (a sweep has none): look 3.3 ms far.
            var best = at
            for (i in at until minOf(at + 160, score.size)) if (score[i] > score[best]) best = i
            // The top itself must look like a click too: the faint hum of an emulator microphone (0.26) stood out by the ratio alone.
            if (usual > 0 && score[high] / usual >= 6 && score[high] >= 0.35f) found.add(beat to (from + best - beat * 48_000) / 48.0)
            beat++
        }
        return found
    }

    private fun median(all: List<Double>) = all.sorted()[all.size / 2]

    private fun say(name: String, found: List<Pair<Int, Double>>, of: Int) {
        if (found.isEmpty()) return log("$name: NOT MEASURED, no click of $of is clear in the take")
        val ms = found.map { it.second }
        val jumps = found.zipWithNext().filter { (a, b) -> abs(b.second - a.second) > 2 }.map { (a, b) -> "beat ${a.first}->${b.first}: ${"%.1f".format(b.second - a.second)} ms" }
        log("$name: ${found.size} of $of clicks heard, after the beat: middle ${"%.1f".format(median(ms))} ms, from ${"%.1f".format(ms.min())} to ${"%.1f".format(ms.max())} ms, " +
            "jumps over 2 ms $jumps, each ${ms.map { "%.1f".format(it) }}")
    }

    /** The meter itself: known places, noise, and a hole of 5 ms. It needs no microphone. */
    @Test fun theMeterFindsAKnownShift() {
        var seed = 7u
        val x = FloatArray(12 * 48_000) { seed = seed * 1_664_525u + 1_013_904_223u; ((seed shr 8).toInt() / 16_777_216f - 0.5f) * 0.004f }
        for (beat in 0 until 12) {
            val at = beat * 48_000 + 137 * 48 - if (beat > 6) 240 else 0
            click(beat).forEachIndexed { i, s -> if (at + i < x.size) x[at + i] += s * 0.05f }
        }
        val found = offsets(x)
        say("meter", found, 11)
        assertEquals("$found", 11, found.size)
        for ((beat, ms) in found) assertEquals("beat $beat", if (beat > 6) 132.0 else 137.0, ms, 0.5)
        assertTrue("noise is no click", offsets(FloatArray(5 * 48_000) { x[it % 900 + 30_000] }).isEmpty())
    }

    @Test fun aLongTakeKeepsTheSpeedAndHasNoGaps() = phone {
        val take = take("long", 30)
        val found = offsets(take.sound)
        say("long", found, 29)
        // An emulator has no air between its loudspeaker and its microphone.
        assumeFalse("an emulator: only the numbers in the log", virtual)
        assertTrue("the microphone gives only zeros", take.sound.any { it != 0f })
        assertEquals("speed of the take against the clock", 1.0, take.seconds / take.wall, 0.005)
        assertEquals("input holes", 0, take.holes)
        assertTrue("zeros in the take: ${zeros(take.sound)} ms", zeros(take.sound) < 5)
        assertTrue("notice ${take.notice}", take.notice != "take_has_gaps")
        if (found.size > 1) assertTrue("the clicks move against the beat: $found", found.zipWithNext().all { (a, b) -> abs(b.second - a.second) <= 2 })
    }

    @Test fun aTakeIsInTimeAfterLatencyFix() = phone {
        say("before Latency Fix", offsets(take("before", 12).sound), 11)
        Thread.sleep(700)
        var fix = command("""{"cmd":"latency.calibrate"}""")
        // A person presses the button again after a failure.
        if (!fix.getBoolean("ok")) { Thread.sleep(2_000); fix = command("""{"cmd":"latency.calibrate"}""") }
        log("Latency Fix: ${fix.opt("result") ?: fix.opt("error")}")
        val found = offsets(take("after", 20).sound)
        say("after Latency Fix", found, 19)
        assumeFalse("an emulator: only the numbers in the log", virtual)
        assertTrue("Latency Fix failed: ${fix.opt("error")}", fix.getBoolean("ok"))
        assertTrue("NOT MEASURED: ${found.size} of 19 clicks heard", found.size >= 10)
        assertTrue("off the beat: ${median(found.map { it.second })} ms", abs(median(found.map { it.second })) <= 20)
    }
}
