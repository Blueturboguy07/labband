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
