package com.publikhq.soundtest

import android.Manifest
import android.os.Build
import android.util.Log
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Phones whose sound does not work the fast way (reports 8ee77c81 and 5983e3eb). */
@RunWith(AndroidJUnit4::class)
class BadPhoneTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)
    private val studio get() = Studio.get(InstrumentationRegistry.getInstrumentation().targetContext)
    private fun log(text: String) { Log.i("StudioTest", "Android ${Build.VERSION.SDK_INT}: $text") }

    /** Runs on the queue of the app, like the plugin. */
    private fun <T> on(name: String, work: () -> T): T {
        val done = CountDownLatch(1)
        var answer: Result<T>? = null
        val from = System.nanoTime()
        studio.post { answer = runCatching(work); done.countDown() }
        assertTrue("$name: no answer", done.await(40, TimeUnit.SECONDS))
        log("$name: ${(System.nanoTime() - from) / 1_000_000} ms, ${answer.toString().take(220)}")
        return answer!!.getOrThrow()
    }
    private fun command(json: String): JSONObject = JSONObject(on(json.take(60)) { studio.command(json) })
    private fun live() = JSONObject(studio.poll())
    private fun way() = JSONObject(studio.describe()).getInt("way")

    /** The app is open and only plays, like before the first visit to the Studio. */
    private fun phone(test: () -> Unit) = ActivityScenario.launch(MainActivity::class.java).use {
        Thread.sleep(2_000) // the page starts the sound by itself, when its web view can run it
        // Close the stream, so the next start opens it with the fault.
        studio.setFront(false)
        on("closed") {}
        studio.setFront(true)
        test()
    }
    @After fun good() { Faults.none(); studio.setFront(false); on("closed") {}; studio.setFront(true) }

    private fun records() {
        assertTrue(command("""{"cmd":"record.start","track":"a","at":0,"lead":0}""").getBoolean("ok"))
        Thread.sleep(2_500)
        val now = live()
        log("after 2.5 s: position ${now.get("position")}, recording ${now.get("recording")}, xruns ${now.get("xruns")}")
        assertTrue("the clock stands still", now.getDouble("position") > 1.5)
        val take = command("""{"cmd":"record.stop"}""").getJSONObject("result")
        assertTrue("take $take", take.getDouble("seconds") in 1.5..4.0)
    }

    @Test fun aMicrophoneThatIsDeafOnTheFastWayRecords() {
        for (deaf in 1..2) {
            Faults.set(deaf, 0, 2)
            phone {
                on("$deaf deaf, start") { studio.start(true) }
                log("${studio.facts()}")
                assertNull(studio.micFault)
                assertEquals(deaf, way())
                records()
            }
            good()
        }
    }

    /** No way works: the app says so, and the song still plays. */
    @Test fun aDeafMicrophoneLeavesTheSong() {
        Faults.set(3, 0, 2)
        phone {
            on("start") { studio.start(true) }
            log("${studio.facts()}")
            assertNotNull(studio.micFault)
            assertTrue(command("""{"cmd":"transport.play","at":0}""").getBoolean("ok"))
            Thread.sleep(1_000)
            assertTrue("the song stands still", live().getDouble("position") > .5)
            command("""{"cmd":"transport.stop"}""")
        }
    }

    /** A phone that comes late now and then gets a larger buffer, and then the sound stays whole. */
    @Test fun aSlowPhoneGetsALargerBuffer() {
        phone {
            Faults.set(0, 0, 2) // a slow computer can have made it larger already
            on("start") { studio.start(false) }
            val before = JSONObject(studio.describe())
            val burst = before.getJSONObject("output").getInt("burst")
            // Longer than the whole buffer: it runs empty.
            Faults.set(0, (before.getJSONObject("output").getInt("buffer") + burst / 2) / 48, 2)
            assertTrue(command("""{"cmd":"transport.play","at":0}""").getBoolean("ok"))
            val gaps = (1..6).map { Thread.sleep(3_000); JSONObject(studio.describe()).getInt("xruns") }
            val after = JSONObject(studio.describe()).getJSONObject("output")
            log("gaps after each 3 s: $gaps, buffer ${before.getJSONObject("output").getInt("buffer")} -> ${after.getInt("buffer")}, burst $burst")
            command("""{"cmd":"transport.stop"}""")
            assertTrue("no gaps at the start: $gaps", gaps[0] > 0)
            assertEquals("the gaps go on: $gaps", gaps[3], gaps[5])
        }
    }

    /** Report 0ca9f173: the microphone comes late again and again. The app then waits a little longer for it, and the holes end. */
    @Test fun aLateMicrophoneGetsMoreTime() {
        phone {
            on("start") { studio.start(true) }
            val before = JSONObject(studio.describe())
            Faults.late(before.getInt("inputLevel") + 700, false) // later than the cushion lasts
            val holes = (1..4).map { Thread.sleep(3_000); JSONObject(studio.describe()).getInt("holes") }
            val after = JSONObject(studio.describe())
            log("holes after each 3 s: $holes, cushion ${before.getInt("inputLevel")} -> ${after.getInt("inputLevel")}, ${studio.facts()}")
            assertTrue("no holes at the start: $holes", holes[0] > 0)
            assertTrue("the input gets no more time", after.getInt("inputLevel") > before.getInt("inputLevel"))
            assertTrue("the holes go on: $holes", holes[3] - holes[1] <= 2)
            records()
        }
    }

    /** Report 0ca9f173: 6299 gaps on the fast way, also with the largest buffer. The app leaves this way and does not come back to it. */
    @Test fun aWayThatBreaksTheSoundIsLeft() {
        Faults.late(0, true)
        phone {
            on("start") { studio.start(true) }
            log(studio.facts())
            // While the new way opens, there is no way.
            for (i in 1..50) if (JSONObject(studio.describe()).optInt("way") == 0) Thread.sleep(500)
            on("${studio.facts()}") {}
            assertEquals(1, way())
            records()
            val saved = InstrumentationRegistry.getInstrumentation().targetContext.getSharedPreferences("sound", 0)
            assertEquals("the phone forgets the way", 1, saved.getInt("way", 0))
            // The switch in the settings gives the fast way another chance.
            Faults.none()
            on("safe") { studio.start(true, true) }
            on("normal") { studio.start(true, false) }
            assertEquals(0, way())
        }
    }

    /** Report 9726ed78: the phone left the fast way with an older core, and its delay stays high. A better core tries it one time again. A phone that is still too slow goes back and stays there. */
    @Test fun aBetterCoreTriesTheFastWayAgain() {
        val saved = InstrumentationRegistry.getInstrumentation().targetContext.getSharedPreferences("sound", 0)
        fun opens(name: String): Int { on(name) { studio.setInput("") }; log("$name: ${studio.facts()}"); return way() }
        phone {
            on("start") { studio.start(true) }
            saved.edit().putInt("way", 1).putString("android", Build.FINGERPRINT).putInt("core", Studio.CORE).commit()
            assertEquals("the same core", 1, opens("the same core"))
            saved.edit().remove("core").commit() // up to version 0.1.18
            assertEquals("a better core", 0, opens("a better core"))
            Faults.late(0, true)
            for (i in 1..50) if (JSONObject(studio.describe()).optInt("way") == 0) Thread.sleep(500)
            on(studio.facts()) {}
            assertEquals("the phone is still too slow", 1, way())
            Faults.none()
            assertEquals("the phone tries it only one time", 1, opens("the next start"))
            assertEquals(Studio.CORE, saved.getInt("core", 0))
            fast()
        }
    }

    /** The stream opens without an error, but Android never asks for sound. */
    @Test fun aWayWithoutCallbacksIsLeft() {
        for (withMic in listOf(false, true)) {
            phone {
                Faults.end(1, 0)
                on("start, microphone $withMic") { studio.start(withMic) }
                log(studio.facts())
                assertEquals(1, way())
                plays()
                fast()
            }
            good()
        }
    }

    /** The sound runs for 3 s and stops without an error, each time. The app leaves this way and does not come back to it. */
    @Test fun aWayThatStopsAgainAndAgainIsLeft() {
        val saved = InstrumentationRegistry.getInstrumentation().targetContext.getSharedPreferences("sound", 0)
        phone {
            Faults.end(1, 150)
            on("start") { studio.start(false) }
            val from = System.nanoTime()
            while (System.nanoTime() - from < 45_000_000_000 && JSONObject(studio.describe()).optInt("way") == 0) Thread.sleep(200)
            on("after ${(System.nanoTime() - from) / 1_000_000} ms: ${studio.facts()}") {}
            assertEquals("the app stays on a way that stops", 1, way())
            assertEquals("the phone forgets the way", 1, saved.getInt("way", 0))
            plays()
            fast()
        }
    }

    /** The user moves the sound to other headphones and back. Android ends the stream each time, but the way is good. */
    @Test fun aSoundThatMovesKeepsItsWay() {
        phone {
            fast() // a test before this one can have left another way
            Faults.end(1, 150)
            val from = System.nanoTime()
            for (stream in 1..4) {
                Faults.output(1 + stream % 2)
                var last = 0L
                while (System.nanoTime() - from < 60_000_000_000) {
                    val now = Native.health()
                    if (now in 0 until last) break // the next stream
                    last = maxOf(last, now)
                    Thread.sleep(20)
                }
                log("stream $stream ended after $last blocks, ${(System.nanoTime() - from) / 1_000_000} ms: ${studio.facts()}")
                assertEquals("a good phone lost the fast way", 0, way())
            }
            assertTrue("the streams did not end", System.nanoTime() - from < 60_000_000_000)
            fast()
        }
    }

    /** The next test starts with the fast way. */
    private fun fast() {
        Faults.none()
        on("safe") { studio.start(false, true) }
        on("normal") { studio.start(false, false) }
        assertEquals(0, way())
    }
    private fun plays() {
        assertTrue(command("""{"cmd":"transport.play","at":0}""").getBoolean("ok"))
        Thread.sleep(5_000)
        val at = live().getDouble("position")
        command("""{"cmd":"transport.stop"}""")
        assertTrue("the song stands at $at s", at > 4)
    }

    @Test fun safeModeOpensThePlainWay() {
        phone {
            on("start") { studio.start(true) }
            on("safe") { studio.start(true, true) }
            log("${studio.facts()}")
            assertEquals(1, way())
            assertNull(studio.micFault)
            records()
            on("normal") { studio.start(true, false) }
            assertEquals(0, way())
        }
    }
}
