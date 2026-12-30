package com.publikhq.soundtest

import android.Manifest
import android.content.ComponentName
import android.content.pm.PackageManager
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiInputPort
import android.media.midi.MidiManager
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Log
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** A keyboard of another app (TestKeyboard) plays LabBand through the MIDI service of Android. */
@RunWith(AndroidJUnit4::class)
class MidiTest {
    @get:Rule val mic: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.RECORD_AUDIO)

    private val tools = InstrumentationRegistry.getInstrumentation()
    private val context = tools.targetContext
    private lateinit var midi: MidiManager
    private lateinit var web: WebView
    private var device: MidiDevice? = null
    private var port: MidiInputPort? = null

    private fun log(text: String) { Log.i("MidiTest", text) }
    private fun shell(text: String) = ParcelFileDescriptor.AutoCloseInputStream(tools.uiAutomation.executeShellCommand(text)).use { String(it.readBytes()).trim() }

    @Suppress("DEPRECATION")
    @Before fun openTheKeyboard() {
        assertTrue("this phone has no MIDI", context.packageManager.hasSystemFeature(PackageManager.FEATURE_MIDI))
        midi = context.getSystemService(MidiManager::class.java)
        val info = midi.devices.firstOrNull { it.properties.getString(MidiDeviceInfo.PROPERTY_NAME) == "Test Keyboard" }
        assertNotNull("the keyboard is not in the list: ${midi.devices.toList()}", info)
        val done = CountDownLatch(1)
        midi.openDevice(info, { device = it; done.countDown() }, Handler(Looper.getMainLooper()))
        assertTrue(done.await(20, TimeUnit.SECONDS))
        // The plug takes one player at a time, and Android frees it a moment after the test before.
        waitFor("the plug") { port = device!!.openInputPort(0); port != null }
    }
    @After fun closeTheKeyboard() { port?.close(); device?.close() }

    private fun play(vararg bytes: Int) { val b = ByteArray(bytes.size) { bytes[it].toByte() }; port!!.send(b, 0, b.size, System.nanoTime()) }

    @Test fun bytesComeInOrder() {
        val got = ArrayList<Int>()
        var changes = 0
        val keyboards = Keyboards(context, object : Keyboards.Listener {
            override fun bytes(parts: List<Keyboards.Part>) { for (p in parts) { assertTrue("${System.currentTimeMillis() - p.at} ms", System.currentTimeMillis() - p.at in 0..2_000); got.addAll(p.bytes.map { it.toInt() and 255 }) } }
            override fun changed() { changes++ }
        })
        tools.runOnMainSync { keyboards.start() }
        // `changed` comes last, when its plugs are open too.
        waitFor("the keyboard") { changes > 0 }
        assertTrue("${keyboards.list}", keyboards.list.any { it.second == "Test Keyboard" })
        // A message in two parts, and 100 notes with one status.
        play(0x90, 60); play(100)
        val many = (0 until 100).flatMap { listOf(it, 1 + it) }
        for (part in many.chunked(6)) play(*part.toIntArray())
        waitFor("all bytes") { got.size >= 3 + 200 }
        assertEquals(listOf(0x90, 60, 100) + many, got.toList())
        tools.runOnMainSync { keyboards.stop() }
        play(0x80, 60, 0)
        Thread.sleep(300)
        assertEquals("closed", 203, got.size)
    }

    /** From the keyboard to the loudspeaker, into a region, and no hanging note when its plug comes out. */
    @Test fun playsAndRecordsTheOpenInstrument() {
        // The page talks to nobody: the phone is offline, and a file says that it is signed in.
        shell("cmd connectivity airplane-mode enable")
        val install = File(context.noBackupFilesDir, "publik/install")
        val before = if (install.exists()) install.readBytes() else null
        install.parentFile!!.mkdirs()
        install.writeText("""{"key":"pk_offline_test","installId":"test","embedUrl":null,"claimed":true}""")
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                scenario.onActivity { web = it.bridge.webView }
                val studio = Studio.get(context)
                fun loud() = JSONObject(studio.poll()).optDouble("left", 0.0)
                // The app reads the meter too, so look many times.
                fun most(ms: Int) = (0 until ms / 10).maxOf { Thread.sleep(10); loud() }
                for (step in listOf("Skip", "Got It", "Start New Project", "Virtual Instruments", "Studio Grand")) tap(step)
                waitFor("the keys") { js("!!document.querySelector('.bx-inst [data-m=\"57\"]')") == "true" }
                waitFor("silence") { most(200) < 0.001 }

                // How long it takes from the keyboard to the sound that the core gives to the phone.
                val times = (0 until 8).map {
                    val from = System.nanoTime()
                    play(0x90, 57, 120)
                    while (loud() < 0.003) assertTrue("the key makes no sound", System.nanoTime() - from < 5_000_000_000)
                    val ms = (System.nanoTime() - from) / 1_000_000
                    play(57, 0)
                    waitFor("silence after the key") { most(100) < 0.001 }
                    ms
                }
                log("from the keyboard to the core: $times ms")
                play(0x90, 57, 120)
                waitFor("the key on the page") { js("document.querySelector('.bx-inst [data-m=\"57\"]').classList.contains('lit')") == "true" }
                play(0xb0, 64, 127, 0x80, 57, 0)
                Thread.sleep(300)
                assertTrue("the pedal holds the note", most(200) > 0.003)
                play(0xb0, 64, 0)
                waitFor("silence after the pedal") { most(200) < 0.001 }

                tap("Record")
                waitFor("the recording") { JSONObject(studio.poll()).let { it.getBoolean("recording") && !it.getBoolean("counting") } }
                play(0xe0, 0, 96, 0xb0, 1, 100, 0x90, 60, 90)
                Thread.sleep(500)
                play(0xe0, 0, 64, 0x80, 60, 0)
                Thread.sleep(300)
                tap("Stop")
                waitFor("the region") { js("!!document.querySelector('[aria-label^=\"MIDI region\"]')") == "true" }
                val files = File(context.filesDir, "project/files")
                waitFor("the song on the disk") { files.walk().any { it.extension == "json" && it.readText().contains("\"wheels\":[") } }
                val song = files.walk().first { it.extension == "json" && it.readText().contains("\"wheels\":[") }.readText()
                log("the region: ${song.substring(song.indexOf("\"notes\":[")).take(400)}")
                assertTrue(song.contains("\"m\":60") && song.contains("\"k\":0,\"v\":0.5") && song.contains("\"k\":1,\"v\":0.7874"))

                // The plug comes out while a key and the pedal are down.
                play(0xb0, 64, 127, 0x90, 57, 120)
                waitFor("the note") { loud() > 0.003 }
                plug(PackageManager.COMPONENT_ENABLED_STATE_DISABLED)
                waitFor("the note ends") { most(300) < 0.001 }
            }
        } finally {
            plug(PackageManager.COMPONENT_ENABLED_STATE_DEFAULT)
            if (before == null) install.delete() else install.writeBytes(before)
            shell("cmd connectivity airplane-mode disable")
        }
    }

    /** Android ends the keyboard of a component that is off. With `pm disable` it would end this test too: it has code from the same package. */
    private fun plug(state: Int) {
        tools.uiAutomation.adoptShellPermissionIdentity(Manifest.permission.CHANGE_COMPONENT_ENABLED_STATE)
        try { context.packageManager.setComponentEnabledSetting(ComponentName(tools.context, TestKeyboard::class.java), state, PackageManager.DONT_KILL_APP) } finally { tools.uiAutomation.dropShellPermissionIdentity() }
    }
    private fun tap(what: String) = waitFor("tap $what") {
        js("(() => { const e = [...document.querySelectorAll('button, [role=button]')].findLast(e => !e.disabled && (e.getAttribute('aria-label') === '$what' || e.textContent.trim().startsWith('$what'))); e?.click(); return !!e })()") == "true"
    }.also { Thread.sleep(700) }

    private fun js(code: String): String {
        val done = CountDownLatch(1)
        var value = "null"
        tools.runOnMainSync { web.evaluateJavascript(code) { value = it ?: "null"; done.countDown() } }
        assertTrue("no answer from the page", done.await(20, TimeUnit.SECONDS))
        return value
    }
    private fun waitFor(what: String, test: () -> Boolean) {
        val end = System.nanoTime() + 60_000_000_000
        while (!test()) { assertTrue("timeout: $what", System.nanoTime() < end); Thread.sleep(50) }
    }
}
