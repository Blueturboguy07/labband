package com.publikhq.soundtest

import android.media.AudioFormat
import android.media.MediaFormat
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Files of assets/import come from another app (TestFiles) into a song. */
@RunWith(AndroidJUnit4::class)
class ImportTest {
    private companion object {
        /** A file that an import left when Android stopped the app. This is there before the app makes its [Studio]. */
        val left = File(InstrumentationRegistry.getInstrumentation().targetContext.filesDir, "project/import/left.f32").apply { parentFile!!.mkdirs(); writeText("left") }
        val there = left.isFile
    }
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val studio = Studio.get(context)

    private fun bring(way: String, name: String): Result<JSONObject> {
        val done = CountDownLatch(1)
        var made: Result<String>? = null
        studio.importAudio(Uri.parse("content://com.publikhq.soundtest.testfiles/$way/$name")) { made = it; done.countDown() }
        assertTrue("$way $name: no answer", done.await(60, TimeUnit.SECONDS))
        val left = File(studio.projectDir, "import").list { _, f -> f.startsWith("beat") }.orEmpty()
        assertEquals("$way $name: files stay on the phone", 0, left.size)
        return made!!.map { JSONObject(it) }
    }
    private fun opens(way: String, name: String, seconds: Double) {
        val r = bring(way, name).getOrElse { throw AssertionError("$way $name: ${it.message}", it) }
        assertTrue("$way $name: $r", r.optBoolean("ok"))
        val clip = r.getJSONObject("result")
        assertEquals("$way $name", seconds, clip.getDouble("seconds"), .15)
        assertEquals(name.substringBeforeLast('.'), clip.getString("name"))
        assertTrue(clip.getString("clip").isNotEmpty())
    }
    private fun fails(way: String, name: String, code: String, fact: String) {
        val e = bring(way, name).exceptionOrNull()
        assertEquals("$way $name: ${e?.message}", code, (e as? ImportFault)?.code)
        assertTrue("$name: ${e!!.message}", fact in e.message!!)
        assertFalse("the name of the file: ${e.message}", name.substringBeforeLast('.') in e.message!!.lowercase())
    }

    /** Some apps give a stream and not a file. */
    @Test fun aStreamOpens() {
        for (name in listOf("ok.mp3", "ok.m4a", "he2.m4a", "whatsapp.opus")) opens("pipe", name, 1.5)
        opens("file", "ok.mp3", 1.5)
        opens("offset", "ok.m4a", 1.5)
    }

    @Test fun aStoppedAppLeavesNoFiles() = assertTrue(there && !left.exists())

    /** Report c74cc14d: another import ends between the decoder and the core. It took the file that waited there. */
    @Test fun theEndOfAnotherImportLeavesTheFile() {
        val waits = CountDownLatch(1)
        studio.post { waits.await(3, TimeUnit.SECONDS); studio.command("""{"cmd":"bring.end","files":["import/other.mp3"],"of":[7]}""") }
        opens("file", "ok.mp3", 1.5) // the decoder needs much less than 3 s
    }

    @Test fun theSecondSoundTrackOpens() = opens("file", "ac3-first.mp4", .5)
    @Test fun aLawOpens() = opens("file", "alaw.wav", 1.5)
    /** Android does not know them, the core does. */
    @Test fun strangeWavOpens() = listOf("wav64f.wav", "stream-header.wav").forEach { opens("file", it, .5) }

    @Test fun theReasonIsClear() {
        fails("file", "ok.wma", "no_decoder", "WMA, 3026b275")
        fails("pipe", "ok.aiff", "no_decoder", "AIFF, 464f524d")
        fails("file", "empty.mp3", "empty_file", "mp3, 0 bytes")
        fails("file", "no-sound.mp4", "empty_file", "mp4, only video/avc")
        fails("file", "text.mp3", "decode_failed", "mp3, ")
        fails("gone", "ok.mp3", "not_found", "mp3, ")
        fails("locked", "ok.mp3", "file_unread", "mp3, SecurityException")
        fails("broken", "ok.mp3", "file_unread", "mp3, ")
    }

    /** HE-AAC: some decoders say the half rate and mono, and correct it after the first data. */
    @Test fun aChangeOfTheRateGoesOn() {
        fun tone(rate: Int, channels: Int, from: Double, seconds: Double) = ByteBuffer.allocateDirect((rate * seconds).toInt() * channels * 2).order(ByteOrder.nativeOrder()).apply {
            for (i in 0 until (rate * seconds).toInt()) repeat(channels) { putShort((sin(2 * PI * 440 * (from + i.toDouble() / rate)) * 16_000).toInt().toShort()) }
            rewind()
        }
        fun format(rate: Int, channels: Int) = MediaFormat.createAudioFormat("audio/raw", rate, channels).apply { setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT) }
        val raw = File(context.cacheDir, "rate.f32")
        // seconds before the change, and the format that the file must have
        for ((first, rate, channels) in listOf(Triple(.05, 48_000, 2), Triple(1.0, 24_000, 1))) try {
            RandomAccessFile(raw, "rw").use { file ->
                val writer = BeatDecoder.Writer(file.channel)
                writer.format(format(24_000, 1)); writer.write(tone(24_000, 1, 0.0, first))
                writer.format(format(48_000, 2)); repeat(10) { writer.write(tone(48_000, 2, first + it * .1, .1)) }
                assertEquals(BeatDecoder.Result(rate, channels, Math.round(rate * (first + 1))), writer.finish())
            }
            val b = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            for (i in 0 until b.limit()) {
                val want = sin(2 * PI * 440 * (i / channels) / rate) * 16_000 / 32_768
                assertTrue("sample $i: ${b.get(i)} $want", abs(b.get(i) - want) < .06)
            }
        } finally { raw.delete() }
    }
}
