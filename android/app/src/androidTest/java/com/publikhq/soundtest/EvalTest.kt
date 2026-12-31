package com.publikhq.soundtest

import android.net.TrafficStats
import android.net.Uri
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

/** Never merged: reads all own pictures and keeps the answers. */
@RunWith(AndroidJUnit4::class)
class EvalTest {
    private val phone = InstrumentationRegistry.getInstrumentation()
    private val context = phone.targetContext
    private fun say(text: String) { Log.i("StudioTest", "eval: $text") }
    private fun stored() = File(context.dataDir, "shared_prefs").list().orEmpty().sorted() + context.databaseList().sorted() + File(context.dataDir, "no_backup").list().orEmpty() + context.filesDir.list().orEmpty() + context.cacheDir.list().orEmpty()

    @Test fun readsAll() {
        val out = File(context.getExternalFilesDir(null), "shots").apply { mkdirs() }
        say("sent before ${TrafficStats.getUidTxBytes(Process.myUid())} bytes, stored ${stored()}")
        File(out, "lines.jsonl").bufferedWriter().use { file ->
            for (name in phone.context.assets.list("own")!!.sorted()) {
                val picture = File(context.cacheDir, "one.png")
                phone.context.assets.open("own/$name").use { from -> picture.outputStream().use { from.copyTo(it) } }
                val start = SystemClock.elapsedRealtime()
                val shot = runCatching { ShotReader.read(context, Uri.fromFile(picture)) }.getOrElse { com.getcapacitor.JSObject().put("error", it.toString()) }
                file.write(shot.put("n", name.removeSuffix(".png")).put("ms", SystemClock.elapsedRealtime() - start).toString() + "\n")
                picture.delete()
            }
        }
        val runtime = android.os.Debug.MemoryInfo().also { android.os.Debug.getMemoryInfo(it) }
        say("memory with the reader ${runtime.totalPss} KB")
        ShotReader.close()
        Thread.sleep(35_000) // the reports of ML Kit go out at most every 30 s
        say("memory without it ${android.os.Debug.MemoryInfo().also { android.os.Debug.getMemoryInfo(it) }.totalPss} KB")
        val sent = TrafficStats.getUidTxBytes(Process.myUid())
        say("sent after $sent bytes, stored ${stored()}")
        assertEquals(0L, sent)
    }

    /** The library is deleted, as in the release for x86_64. */
    @Test fun withoutTheReader() {
        assertFalse(ShotReader.isHere(context))
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            lateinit var web: WebView
            scenario.onActivity { web = it.bridge.webView }
            fun js(code: String): String {
                val done = CountDownLatch(1); var value = ""
                phone.runOnMainSync { web.evaluateJavascript(code) { value = it ?: ""; done.countDown() } }
                done.await(20, TimeUnit.SECONDS); return value
            }
            val end = SystemClock.elapsedRealtime() + 60_000
            while (js("!!document.querySelector('.app') && typeof window.Capacitor?.nativePromise == 'function'") != "true" && SystemClock.elapsedRealtime() < end) Thread.sleep(200)
            assertEquals("true", js("!!document.querySelector('.app')"))
            assertEquals("false", js("Capacitor.isPluginAvailable('Shots')"))
            assertEquals("true", js("Capacitor.isPluginAvailable('Studio')"))
        }
    }
}
