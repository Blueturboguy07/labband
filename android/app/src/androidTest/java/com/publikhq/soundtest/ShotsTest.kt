package com.publikhq.soundtest

import android.app.Activity
import android.app.Instrumentation
import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.util.Log
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** "From Screenshots": the phone reads the text of a picture. The test draws the picture: a page with the layout of our effect editor. */
@RunWith(AndroidJUnit4::class)
class ShotsTest {
    private val phone = InstrumentationRegistry.getInstrumentation()
    private val context = phone.targetContext
    private lateinit var web: WebView
    /** One effect with made-up values, and the place of each slider. The self test of the iPhone and web/shots.test.ts read the same page. */
    private val rows = listOf(Triple("Ratio", "8: 1", null), Triple("Input", "17.5 dB", .875f), Triple("Output", "-3.2 dB", .3933f), Triple("Attack", "2.4", .24f), Triple("Release", "7.1", .71f))

    @Test fun readsAPicture() {
        check(JSONObject(ShotReader.read(context, Uri.fromFile(drawing())).toString()))
        ShotReader.close()
        val broken = File(context.cacheDir, "text.png").apply { writeText("no picture here") }
        assertTrue(runCatching { ShotReader.read(context, Uri.fromFile(broken)) }.isFailure)
    }

    /** The whole way through the page. The picker is another app, so the test answers in its place. */
    @Test fun thePageGetsThePicture() {
        var asked: Intent? = null
        val picker = object : Instrumentation.ActivityMonitor() {
            override fun onStartActivity(intent: Intent): Instrumentation.ActivityResult? {
                if (intent.type != "image/*") return null
                asked = intent
                return Instrumentation.ActivityResult(Activity.RESULT_OK, Intent().apply { clipData = ClipData.newRawUri("", Uri.fromFile(drawing())) })
            }
        }
        phone.addMonitor(picker)
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                scenario.onActivity { web = it.bridge.webView }
                waitFor("the bridge") { js("typeof window.Capacitor?.nativePromise") == "\"function\"" }
                assertEquals("true", js("Capacitor.isPluginAvailable('Shots')"))
                assertEquals(1, call("pick", "{most: 12}").getJSONObject("r").getInt("count"))
                assertNotNull(asked)
                if (Build.VERSION.SDK_INT >= 33) {
                    assertEquals("android.provider.action.PICK_IMAGES", asked!!.action)
                    assertEquals(12, asked!!.getIntExtra("android.provider.extra.PICK_IMAGES_MAX", 0))
                }
                check(call("read", "{index: 0}").getJSONObject("r"))
                assertEquals("the picture is forgotten", "not_found", call("read", "{index: 0}").getString("e"))
            }
        } finally { phone.removeMonitor(picker) }
    }

    private fun check(shot: JSONObject) {
        val list = shot.getJSONArray("lines")
        val lines = List(list.length()) { list.getJSONObject(it) }
        fun JSONObject.middle(at: String, size: String) = getDouble(at) + getDouble(size) / 2
        Log.i("StudioTest", "Android ${Build.VERSION.SDK_INT}, ${Build.SUPPORTED_ABIS[0]}, screenshot: ${lines.map { it.getString("t") }}")
        val title = lines.first { it.getString("t") == "BL 1176" }
        assertTrue("$title", abs(title.middle("x", "w") - .5) < .01 && abs(title.middle("y", "h") - .342) < .01)
        for ((name, value) in rows) {
            val row = lines.first { it.getString("t") == name }
            val found = lines.filter { it.middle("x", "w") > .6 && abs(it.middle("y", "h") - row.middle("y", "h")) < .012 }.sortedBy { it.getDouble("x") }.joinToString("") { it.getString("t") }
            assertEquals(name, value.replace(" ", ""), found.replace(" ", ""))
        }
        val small = Base64.decode(shot.getString("picture").removePrefix("data:image/jpeg;base64,"), Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) }
        assertEquals("the small copy", 720 to 1565, small.width to small.height)
    }

    /** 402 x 874 points, 3 pixels for each. */
    private fun drawing(): File {
        val picture = Bitmap.createBitmap(1206, 2622, Bitmap.Config.ARGB_8888)
        val paper = Canvas(picture).apply { scale(3f, 3f); drawColor(Color.BLACK) }
        val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) }
        fun box(gray: Int, x: Float, y: Float, w: Float, h: Float, round: Float) { pen.color = Color.rgb(gray, gray, gray); paper.drawRoundRect(x, y - h / 2, x + w, y + h / 2, round, round, pen) }
        /** `part`: 0 = `x` is the left end, 0.5 = the middle, 1 = the right end. */
        fun text(text: String, size: Float, x: Float, part: Float, y: Float) { pen.color = Color.WHITE; pen.textSize = size; paper.drawText(text, x - pen.measureText(text) * part, y - (pen.ascent() + pen.descent()) / 2, pen) }
        box(23, 16f, 530f, 370f, 516f, 16f)
        box(255, 32f, 299f, 30f, 18f, 9f)
        box(23, 46f, 299f, 14f, 14f, 7f)
        text("BL 1176", 16f, 201f, .5f, 299f)
        text("Compressor", 12f, 201f, .5f, 322f)
        for ((i, row) in rows.withIndex()) {
            val y = 372f + i * 96 - if (i > 0) 32 else 0
            text(row.first, 15f, 40f, 0f, y)
            box(0, 290f, y, 72f, 30f, 6f)
            text(row.second, 14f, 352f, 1f, y)
            val place = row.third ?: continue
            box(89, 38f, y + 37, 326f, 2f, 1f)
            box(255, 38f, y + 37, 326f * place, 2f, 1f)
            box(255, 38f + 326f * place - 5.5f, y + 37, 11f, 11f, 5.5f)
        }
        return File(context.cacheDir, "effect.png").apply { outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) } }
    }

    /** `r`: the answer. `e`: the code of the error. */
    private fun call(method: String, options: String): JSONObject {
        js("window.answer = null; Capacitor.nativePromise('Shots', '$method', $options).then((r) => window.answer = {r}, (e) => window.answer = {e: e.code}); 1")
        waitFor(method) { js("window.answer") != "null" }
        return JSONObject(js("window.answer"))
    }
    private fun js(code: String): String {
        val done = CountDownLatch(1)
        var value = "null"
        phone.runOnMainSync { web.evaluateJavascript(code) { value = it ?: "null"; done.countDown() } }
        assertTrue("no answer from the page", done.await(20, TimeUnit.SECONDS))
        return value
    }
    private fun waitFor(what: String, test: () -> Boolean) {
        val end = System.nanoTime() + 60_000_000_000
        while (!test()) { assertTrue("timeout: $what", System.nanoTime() < end); Thread.sleep(50) }
    }
}
