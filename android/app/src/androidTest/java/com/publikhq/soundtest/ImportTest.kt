package com.publikhq.soundtest

import android.Manifest
import android.content.ContentUris
import android.content.Intent
import android.media.AudioFormat
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Files of assets/import come from another app (TestFiles) into a song. */
@RunWith(AndroidJUnit4::class)
class ImportTest {
    @get:Rule val files: GrantPermissionRule = GrantPermissionRule.grant(*listOfNotNull(Manifest.permission.WRITE_EXTERNAL_STORAGE.takeIf { Build.VERSION.SDK_INT < 29 }).toTypedArray())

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

    private fun uri(way: String, name: String) = Uri.parse("content://com.publikhq.soundtest.testfiles/$way/$name")
    /** Report 7f5d5c42: the core reads a WAV file straight from the other app. A stream, a part of a file and all that the core does not take go the old way, without a message. */
    @Test fun aWavGoesStraightOrTheOldWay() {
        for (name in listOf("pcm16.wav", "stream-header.wav", "no-size.wav")) assertTrue(name, JSONObject(studio.straight(uri("file", name), "x")!!).getBoolean("ok"))
        for ((way, name) in listOf("pipe" to "pcm16.wav", "offset" to "pcm16.wav", "gone" to "pcm16.wav", "locked" to "pcm16.wav", "file" to "ok.mp3", "file" to "alaw.wav", "file" to "wav64f.wav", "lost" to "pcm16.wav"))
            assertEquals("$way $name", null, studio.straight(uri(way, name), "x"))
        for (way in listOf("file", "pipe", "offset")) opens(way, "pcm16.wav", 1.5)
    }

    /** "Import File" and a file that another app sends: a WAV file stays in the other app until the core reads it, and only an empty file stands for it in the folder `import`. */
    @Test fun aWavNeedsItsRoomOneTime() {
        val folder = File(studio.projectDir, "import").apply { mkdirs() }
        fun take(way: String, name: String) = File(folder, "test-${UUID.randomUUID()}.wav").also { studio.takeIn(uri(way, name), it) }
        fun sound(place: File) = JSONObject(studio.bring("""{"cmd":"bring.sound","file":"import/${place.name}","whole":true}"""))
        // The core does not take float 64 like this, so there the copy comes after all.
        for ((way, name, size) in listOf(Triple("file", "pcm16.wav", 0L), Triple("file", "no-size.wav", 0L), Triple("file", "wav64f.wav", 0L), Triple("pipe", "pcm16.wav", 24_044L), Triple("offset", "pcm16.wav", 24_044L))) {
            val place = take(way, name)
            assertEquals("$way $name", size, place.length())
            val r = sound(place)
            assertTrue("$way $name $r", r.getBoolean("ok"))
            assertEquals("$way $name", if (name == "pcm16.wav") 1.5 else .5, r.getJSONObject("result").getDouble("seconds"), .01)
            assertFalse("$way $name stays on the phone", place.exists())
        }
        // The file goes away in the middle: one answer, and the page has a sentence for it.
        val lost = take("lost", "pcm16.wav")
        assertEquals(0L, lost.length())
        assertEquals("file_unread", sound(lost).getString("error"))
        assertFalse(lost.exists())
        // The person stops the import.
        val stopped = take("file", "pcm16.wav")
        studio.command("""{"cmd":"bring.end","files":["import/${stopped.name}"]}""")
        assertFalse(sound(stopped).getBoolean("ok"))
        assertFalse(stopped.exists())
    }

    /** Android makes the app's window again, for example for another text size, and gives it the first intent one more time. */
    @Test fun aFileFromAnotherAppComesInOneTime() {
        val folder = File(studio.projectDir, "import").apply { mkdirs() }
        fun files() = folder.list().orEmpty().filter { it.endsWith(".mp3") }.size
        val send = Intent(Intent.ACTION_SEND).setClass(context, MainActivity::class.java).setType("audio/mpeg").putExtra(Intent.EXTRA_STREAM, uri("file", "ok.mp3"))
        // Not with ActivityScenario: it loses the window, because LabBand gives the window another intent after it took the files.
        val test = InstrumentationRegistry.getInstrumentation()
        try {
            val first = test.startActivitySync(send.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            for (i in 0 until 100) { if (files() > 0) break; Thread.sleep(100) }
            assertEquals("the file comes in", 1, files())
            test.runOnMainSync { first.recreate() }
            Thread.sleep(3_000)
            assertTrue("a new window", first.isDestroyed)
            assertEquals("the file comes in again", 1, files())
            test.runOnMainSync { ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).toList().forEach { it.finishAndRemoveTask() } }
            Thread.sleep(1_000)
        } finally { folder.listFiles()?.forEach { it.delete() } }
    }

    /** The same sound as through the decoder of the phone, which gives 16 bits: no difference for a file of 16 bits, and less than its last steps for the others. */
    @Test fun aStraightWavSoundsTheSame() {
        val folder = File(context.cacheDir, "wavs").apply { deleteRecursively(); mkdirs() }
        fun chunk(id: String, body: ByteArray) = ByteBuffer.allocate(8 + body.size + body.size % 2).order(ByteOrder.LITTLE_ENDIAN).put(id.toByteArray()).putInt(body.size).put(body).array()
        fun wav(rate: Int, channels: Int, bits: Int, float: Boolean = false, picture: Int = 0, odd: Int = 0): ByteArray {
            val data = ByteBuffer.allocate(rate * 2 * channels * bits / 8 + odd).order(ByteOrder.LITTLE_ENDIAN)
            val noise = Random(5)
            for (i in 0 until rate * 2) for (c in 0 until channels) {
                val v = sin(2 * PI * (220 + 110 * c) * i / rate) * .5 + noise.nextGaussian() * .05
                when {
                    float -> data.putFloat(v.toFloat())
                    bits == 16 -> data.putShort((v * 32767).toInt().toShort())
                    bits == 24 -> (v * 8_388_607).toInt().let { data.put(it.toByte()).put((it shr 8).toByte()).put((it shr 16).toByte()) }
                    else -> data.putInt((v * 2147483647).toInt())
                }
            }
            val head = ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN).putShort(if (float) 3 else 1).putShort(channels.toShort()).putInt(rate).putInt(rate * channels * bits / 8).putShort((channels * bits / 8).toShort()).putShort(bits.toShort()).array()
            val art = if (picture > 0) chunk("PIC ", ByteArray(picture) { 90 }) else ByteArray(0)
            val body = "WAVE".toByteArray() + chunk("fmt ", head) + art + chunk("data", data.array()) + art
            return chunk("RIFF", body)
        }
        fun floats(reply: JSONObject) = File(studio.projectDir, "clips/${reply.getJSONObject("result").getString("clip")}.wav").readBytes().let { ByteBuffer.wrap(it, 44, it.size - 44).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer() }
        val wrong = mutableListOf<String>()
        try {
            val all = listOf(48_000, 44_100, 96_000, 22_050, 11_025).flatMap { rate -> listOf(1, 2).flatMap { channels -> listOf(16, 24, 32, -32).map { bits -> wav(rate, channels, abs(bits), float = bits < 0).let { Triple("$rate-$channels-$bits", it, it) } } } } +
                // The decoder gets these three plain: Android (9 to 14) does not read a file with a picture this large before its sound.
                listOf(Triple("picture-16", wav(44_100, 2, 16, picture = 60_001), wav(44_100, 2, 16)), Triple("odd-16", wav(44_100, 1, 16, odd = 1), wav(44_100, 1, 16)), Triple("odd-24", wav(48_000, 1, 24, odd = 1), wav(48_000, 1, 24)))
            for ((name, bytes, plain) in all) {
                val file = File(folder, "$name.wav").apply { writeBytes(plain) }
                val raw = File(folder, "old.raw")
                val made = BeatDecoder.decode(context, Uri.fromFile(file), raw, small = true)
                val old = JSONObject(studio.bring(JSONObject().put("cmd", "clip.import").put("path", raw.path).put("rate", made.rate).put("channels", made.channels).put("bits", made.bits).put("name", "x").toString()))
                file.writeBytes(bytes)
                val new = JSONObject(studio.straight(Uri.fromFile(file), "x") ?: throw AssertionError("$name: not straight"))
                assertTrue("$name $old $new", old.getBoolean("ok") && new.getBoolean("ok"))
                file.delete()
                val a = floats(old)
                val b = floats(new)
                var off = 0f
                for (i in 0 until minOf(a.limit(), b.limit())) off = maxOf(off, abs(a[i] - b[i]))
                val line = "WAVSAME $name decoder ${made.bits} bits, numbers ${a.limit()} ${b.limit()}, largest difference ${off * 32768} steps of 16 bits"
                android.util.Log.i("StudioTest", line)
                if (a.limit() != b.limit() || off > (if (name.contains("16")) 0f else 3f / 32768)) wrong += line
            }
            assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
        } finally { folder.deleteRecursively() }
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
    /** Android does not know them, the core does. `no-size`: a recorder left the size at 0. */
    @Test fun strangeWavOpens() = listOf("wav64f.wav", "stream-header.wav", "no-size.wav").forEach { opens("file", it, .5); opens("pipe", it, .5) }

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

    /** Report 0f850e4a: Android plays the notes of a MIDI file by itself, so its decoder made a sound of them. */
    @Test fun aMidiFileIsNoSound() {
        for (way in listOf("file", "pipe", "offset")) for (name in listOf("three.mid", "melody", "box.rmi")) {
            assertTrue("$way $name", BeatDecoder.midi(context, uri(way, name)))
            fails(way, name, "midi_file", "notes")
        }
        for (name in listOf("text.mid", "empty.mp3", "ok.mp3", "pcm16.wav")) assertFalse(name, BeatDecoder.midi(context, uri("file", name)))
        fails("file", "text.mid", "not_midi", "mid, 74686973")
    }

    /** The names of the files in the folder "Download" with this text. */
    private fun downloads(part: String): List<Pair<String, Long>> =
        if (Build.VERSION.SDK_INT < 29) File(Environment.getExternalStorageDirectory(), "Download").listFiles().orEmpty().filter { part in it.name }.map { it.name to it.length() }
        else context.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Downloads.DISPLAY_NAME, MediaStore.Downloads._ID), "${MediaStore.Downloads.DISPLAY_NAME} LIKE ?", arrayOf("%$part%"), null)!!
            // Not the column SIZE: Android 10 leaves it at 0 for bytes that are no sound.
            .use { c -> generateSequence { if (c.moveToNext()) c.getString(0) to context.contentResolver.openFileDescriptor(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(1)), "r")!!.use { it.statSize } else null }.toList() }

    /** Reports da96ce86 and f1cfb398: "I can't figure out the export destination". */
    @Test fun anExportIsInTheFolderDownload() {
        val folder = File(context.cacheDir, "out").apply { deleteRecursively(); mkdirs() }
        try {
            for (end in listOf("wav", "m4a", "mp3", "flac", "ogg", "mid", "jpg")) {
                val mine = "Mix ${UUID.randomUUID()}"
                val file = File(folder, "$mine.$end").apply { writeBytes(ByteArray(300_000) { it.toByte() }) }
                repeat(3) { Outside.download(context, file) }
                val there = downloads(mine)
                assertEquals("$there", 3, there.map { it.first }.toSet().size)
                // Each file keeps its ending: "Song.wav (1)" opens nowhere. The three names can have two different minutes.
                assertTrue("$there", there.all { (name, size) -> Regex(Regex.escape(mine) + " \\d{4}-\\d\\d-\\d\\d \\d\\d_\\d\\d( ?\\(\\d\\))?\\." + end).matches(name) && size == 300_000L })
            }
            // A name that the file system of the project takes and the one of the folder "Download" does not.
            val mine = UUID.randomUUID().toString().take(8)
            val file = File(folder, "$mine what? \"a:b\" <c>|* " + "\uD83C\uDFB8".repeat(40) + ".wav").apply { writeText("sound") }
            Outside.download(context, file)
            assertTrue("${downloads(mine)}", downloads(mine).single().first.let { it.endsWith(".wav") && '?' !in it })
        } finally {
            folder.deleteRecursively()
            if (Build.VERSION.SDK_INT < 29) File(Environment.getExternalStorageDirectory(), "Download").listFiles().orEmpty().filter { it.name.startsWith("Mix ") }.forEach { it.delete() }
            else context.contentResolver.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, "${MediaStore.Downloads.DISPLAY_NAME} LIKE 'Mix %'", null)
        }
    }

    /** Report 9162d3a8: a song needed 5 to 10 s. Now many packets are in one buffer, and the sound is the same to the last bit. */
    @Test fun manyPacketsInOneBufferGiveTheSameSound() {
        val folder = File(context.cacheDir, "packets").apply { deleteRecursively(); mkdirs() }
        try {
            val core = Native.create(folder.path.toByteArray())
            fun say(command: JSONObject) = JSONObject(String(Native.command(core, command.toString().toByteArray()))).also { assertTrue("$it", it.getBoolean("ok")) }.optJSONObject("result")
            // 48 s of notes and noise. A part is silent.
            val noise = Random(7)
            val sound = ByteBuffer.allocate(48 * 48_000 * 8).order(ByteOrder.LITTLE_ENDIAN)
            for (i in 0 until 48 * 48_000) {
                val t = i / 48_000.0
                val note = sin(2 * PI * (220 + 55 * (t.toInt() % 7)) * t) * .4
                val hit = noise.nextGaussian() * .3 * Math.exp(-(t % .5) * 12)
                for (side in 0..1) sound.putFloat(if (t in 22.0..26.0) 0f else (note + hit * (.5 + side)).toFloat())
            }
            val raw = File(folder, "in.f32").apply { writeBytes(sound.array()) }
            val clip = say(JSONObject().put("cmd", "clip.import").put("path", raw.path).put("rate", 48_000).put("channels", 2).put("name", "x"))!!.getString("clip")
            say(JSONObject("""{"cmd":"session.set","song":{"tracks":[{"id":"a","vol":0.75,"pan":0.5,"sound":null,"audio":[{"clip":"$clip","at":0,"dur":48}]}],"end":48,"beat":0.5,"beats":4,"master":0.75}}"""))
            fun export(format: String) = File(say(JSONObject().put("cmd", "export.render").put("name", "Song").put("format", format))!!.getString("path"))
            for (file in listOf(export("mp3"), M4a.from(export("wav")))) {
                val (one, many) = listOf("one.f32", "many.f32").map { File(folder, it) }
                var told = 0.0
                // With an end that no song reaches, each buffer has one packet.
                val slow = BeatDecoder.decode(context, Uri.fromFile(file), one, until = Long.MAX_VALUE - 1)
                assertEquals(file.name, slow, BeatDecoder.decode(context, Uri.fromFile(file), many) { told = it })
                assertEquals("${file.name}: one packet at a time", emptySet<String>(), BeatDecoder.alone)
                assertTrue("${file.name}: another sound", one.readBytes().contentEquals(many.readBytes()))
                assertEquals(1.0, told, .03)
                // The import takes 16 bits: half the room, the same numbers.
                val small = File(folder, "small.raw")
                assertEquals(slow.copy(bits = 16), BeatDecoder.decode(context, Uri.fromFile(file), small, small = true))
                val (whole, floats) = listOf(small, one).map { ByteBuffer.wrap(it.readBytes()).order(ByteOrder.LITTLE_ENDIAN) }.let { it[0].asShortBuffer() to it[1].asFloatBuffer() }
                assertEquals(floats.limit(), whole.limit())
                for (i in 0 until whole.limit()) if (whole[i] / 32768f != floats[i]) fail("${file.name}: sample $i is ${whole[i]} and not ${floats[i]}")
                // A file with a damaged middle, chosen two times. The next good file is as quick as before.
                val bad = File(folder, "bad.${file.extension}").apply { writeBytes(file.readBytes().also { b -> for (i in b.size / 2 until b.size / 2 + 3000) b[i] = (i * 31).toByte() }) }
                repeat(2) { runCatching { BeatDecoder.decode(context, Uri.fromFile(bad), small) } }
                assertEquals("${file.name}: slow after a damaged file", emptySet<String>(), BeatDecoder.alone)
            }
        } finally { folder.deleteRecursively() }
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
