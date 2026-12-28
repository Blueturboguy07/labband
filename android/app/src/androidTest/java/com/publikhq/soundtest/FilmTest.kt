package com.publikhq.soundtest

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Video Mix: a film of the phone comes in, and an overlay goes into the video. */
@RunWith(AndroidJUnit4::class)
class FilmTest : FilmTools() {
    private fun log(text: String) { Log.i("StudioTest", "Android ${Build.VERSION.SDK_INT}, film: $text") }
    private fun code(work: () -> Unit) = (runCatching(work).exceptionOrNull() as? CameraFault)?.code
    private fun given(name: String, way: String = "file") = Uri.parse("content://com.publikhq.soundtest.testfiles/$way/$name")

    /** A film with a white corner, one white picture at 1 s, and (most times) a click at 1 s. */
    private fun made(name: String, width: Int, height: Int, turn: Int = 0, rate: Int = 30, sound: Boolean = true): Uri {
        val silent = File(context.cacheDir, "silent.mp4")
        film(silent, width, height, List(rate * 2) { it * 1000.0 / rate }, rate, turn = turn, corner = true)
        if (!sound) return Uri.fromFile(silent)
        val wav = File(context.cacheDir, "click.wav").also { clickSound(it, 2.0, 1.0) }
        return Uri.fromFile(File(context.cacheDir, "$name.mp4").also { Join(context).make(silent, 0.0, wav, it) })
    }

    private fun picture(file: File, ms: Long): Bitmap = MediaMetadataRetriever().run {
        setDataSource(file.path)
        try { getFrameAtTime(ms * 1000, MediaMetadataRetriever.OPTION_CLOSEST)!! } finally { release() }
    }

    /** The place (ms) of the click in raw floats. */
    private fun click(raw: File, rate: Int, channels: Int): Double {
        val x = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        return (0 until x.limit() / channels).maxByOrNull { abs(x.get(it * channels)) }!! * 1000.0 / rate
    }
    private fun clickOf(video: File): Double {
        val raw = File(context.cacheDir, "heard.f32")
        return BeatDecoder.decode(context, Uri.fromFile(video), raw).let { click(raw, it.rate, it.channels) }
    }

    /** The sound of an import as a file of the core. */
    private fun wav(sound: Bring.Sound): File {
        assertEquals(48_000, sound.rate)
        val x = ByteBuffer.wrap(sound.file.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        val frames = x.limit() / sound.channels
        val file = File(context.cacheDir, "mix.wav")
        clickSound(file, frames / 48_000.0 + 1e-6, 0.0)
        val b = ByteBuffer.wrap(file.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until frames) for (c in 0..1) {
            val v = (x.get(i * sound.channels + c % sound.channels).coerceIn(-1f, 1f) * 32767).toInt()
            val at = 44 + i * 6 + c * 3
            b.put(at, 0); b.put(at + 1, v.toByte()); b.put(at + 2, (v shr 8).toByte())
        }
        return file.also { it.writeBytes(b.array()) }
    }

    private fun samples(file: File): List<Int> {
        val from = MediaExtractor()
        from.setDataSource(file.path)
        from.selectTrack((0 until from.trackCount).first { from.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("video/") })
        val b = ByteBuffer.allocate(1 shl 21)
        val list = ArrayList<Int>()
        while (true) { val n = from.readSampleData(b, 0); if (n < 0) break; list += b.array().copyOf(n).contentHashCode(); from.advance() }
        from.release()
        return list
    }

    private class Case(val name: String, val uri: () -> Uri, val width: Int, val height: Int, val seconds: Double, val corner: Int, val copied: Boolean, val sound: Boolean = true, val pictures: Int = 0, val tenBits: Boolean = false, val flash: Double = 1000.0)

    /** Each kind of film: the new file, the place of its white corner, and picture and sound together, also in the video. Corners: 0 1 above, 2 3 below. */
    @Test fun bringsAllKindsOfFilms() {
        val wrong = ArrayList<String>()
        // Android 9 gives other times for pictures that wait. Then the film is encoded again.
        val waiting = Build.VERSION.SDK_INT > 28
        for (c in listOf(
            Case("landscape", { made("landscape", 1280, 720) }, 1280, 720, 2.0, 0, true),
            Case("square", { made("square", 720, 720) }, 720, 720, 2.0, 0, true),
            Case("turn 90", { made("turn", 1280, 720, 90) }, 720, 1280, 2.0, 1, true),
            Case("turn 180, larger", { made("over", 1440, 960, 180) }, 1080, 720, 2.0, 3, false),
            Case("no sound", { made("silent", 640, 360, sound = false) }, 640, 360, 2.0, 0, true, sound = false),
            Case("60 pictures", { made("fast", 1280, 720, rate = 60) }, 1280, 720, 2.0, 0, true, pictures = 120),
            Case("4K, 60 pictures", { given("film-big60.mp4") }, 1280, 720, 2.0, 0, false, pictures = 60),
            Case("pictures that wait, a pipe", { given("film-bframes.mp4", "pipe") }, 640, 360, 3.0, 0, waiting, flash = 2000.0),
            Case("a part of a file", { given("film-bframes.mp4", "offset") }, 640, 360, 3.0, 0, waiting, flash = 2000.0),
            Case("hidden start", { given("film-trimmed.mp4") }, 640, 360, 3.6, 0, false, flash = 1600.0),
            Case("VP9", { given("film-vp9.webm") }, 1280, 720, 2.0, 0, false),
            // HDR in 8 bits: every phone can decode it, so the way to normal colors runs on every emulator.
            Case("HDR, HLG", { given("film-hlg8.mp4") }, 720, 1280, 2.0, 1, false),
            Case("HDR, PQ", { given("film-pq8.mp4") }, 720, 1280, 2.0, 1, false),
            Case("HEVC, HLG, turn 90", { given("film-hlg.mov") }, 720, 1280, 2.0, 1, false, tenBits = true),
            Case("HEVC, PQ, turn 90", { given("film-pq.mov") }, 720, 1280, 2.0, 1, false, tenBits = true),
        )) try {
            val uri = c.uri()
            empty()
            val parts = ArrayList<Double>()
            val began = System.nanoTime()
            val got = Bring(context) { parts += it }.make(uri, 180.0, dir)
            val tracks = Tracks(got.film.file)
            val still = picture(got.film.file, 500)
            val light = listOf(0 to 0, 1 to 0, 0 to 1, 1 to 1).map { (x, y) -> Color.green(still.getPixel(still.width * (1 + x * 6) / 8, still.height * (1 + y * 6) / 8)) }
            val seen = whitePicture(got.film.file)
            val heard = got.sound?.let { click(it.file, it.rate, it.channels) }
            log("${c.name}: ${got.film.width} x ${got.film.height}, ${got.film.seconds} s, copied ${got.copied}, cut ${got.cut}, ${tracks.pictures.size} pictures from ${tracks.pictures.min()}, turn ${tracks.turn}, corners $light, white at $seen, click at $heard, ${(System.nanoTime() - began) / 1_000_000} ms")
            assertEquals("only a picture", listOf("video/avc"), tracks.kinds)
            assertEquals("size", listOf(c.width, c.height), listOf(got.film.width, got.film.height))
            assertEquals("size in the file", listOf(c.width, c.height), if (tracks.turn % 180 == 0) listOf(tracks.width, tracks.height) else listOf(tracks.height, tracks.width))
            assertEquals("copied", c.copied, got.copied)
            assertEquals("cut", false, got.cut)
            assertEquals("length", c.seconds, got.film.seconds, .05)
            assertEquals("first picture", 0L, tracks.pictures.min())
            if (c.pictures > 0) assertEquals("pictures", c.pictures.toDouble(), tracks.pictures.size.toDouble(), 2.0)
            assertTrue("corners $light", light.withIndex().all { (i, v) -> if (i == c.corner) v > 215 else v < 40 })
            assertEquals("the white picture", c.flash, seen, 20.0)
            assertEquals("the bar", 1.0, parts.last(), 0.0)
            assertTrue("the bar goes back", parts.zipWithNext().all { (a, b) -> b >= a })
            assertEquals("the files", if (c.sound) 2 else 1, dir.listFiles()!!.size)
            if (!c.sound) { assertNull(got.sound); continue }
            val sound = got.sound!!
            assertEquals("the sound is as long as the film", got.film.seconds, sound.file.length() / 4.0 / sound.channels / sound.rate, .001)
            assertTrue("import: picture $seen, click $heard", abs(seen - heard!!) < 30)

            val mix = wav(sound)
            val sheet = Bitmap.createBitmap(c.width, c.height, Bitmap.Config.ARGB_8888)
            for (overlay in listOf(null, sheet)) {
                val video = File(dir, "video.mp4")
                Join(context).make(got.film.file, 0.0, mix, video, overlay)
                val error = whitePicture(video) - clickOf(video)
                val same = samples(video).zip(samples(got.film.file)).count { (a, b) -> a == b }
                log("${c.name}: video ${if (overlay == null) "copied" else "with an overlay"}, picture - click = $error ms, $same same pictures of ${tracks.pictures.size}")
                assertTrue("video: $error ms", abs(error) < 30)
                if (overlay == null) assertTrue("$same same pictures", same >= tracks.pictures.size - 1)
                video.delete()
            }
        } catch (e: Throwable) {
            log("${c.name}: WRONG ${android.util.Log.getStackTraceString(e)}")
            // The emulators have no HEVC decoder for 10 bits, old phones also. Then the page gets a clear code.
            if (c.tenBits && (e as? CameraFault)?.code == "film_unread") continue
            wrong += "${c.name}: ${e.message}"
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    /** A red square and a half red one: their edges and their colors, on the picture that a person sees. */
    @Test fun theOverlayIsAtItsPlace() {
        val wrong = ArrayList<String>()
        val wav = File(context.cacheDir, "click.wav").also { clickSound(it, 1.0, .5) }
        for ((width, height, turn) in listOf(Triple(720, 1280, 0), Triple(1280, 720, 0), Triple(1280, 720, 90), Triple(1280, 720, 270))) {
            val film = File(context.cacheDir, "gray.mp4")
            film(film, width, height, List(30) { it * 100 / 3.0 }, -1, turn = turn, gray = 126)
            val (w, h) = if (turn % 180 == 0) width to height else height to width
            val sheet = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(sheet)
            canvas.drawRect(101f, 203f, 201f, 303f, Paint().apply { color = Color.RED })
            canvas.drawRect(w - 251f, h - 153f, w - 151f, h - 53f, Paint().apply { color = Color.argb(128, 255, 0, 0) })
            // The way that the page takes: through a PNG.
            val png = java.io.ByteArrayOutputStream().also { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
            val video = File(dir, "o.mp4").also { it.delete() }
            Join(context).make(film, 0.0, wav, video, android.graphics.BitmapFactory.decodeByteArray(png, 0, png.size))
            val shot = picture(video, 500)
            assertEquals("size", listOf(w, h), listOf(shot.width, shot.height))
            val tracks = Tracks(video)
            assertEquals("upright", listOf(w, h, 0), listOf(tracks.width, tracks.height, tracks.turn))
            assertEquals("pictures", 30.0, tracks.pictures.size.toDouble(), 1.0)
            fun red(x: Int, y: Int) = shot.getPixel(x, y).let { Color.red(it) - Color.green(it) }
            /** left, top, right, bottom through the middle of a square: half of the red of its middle. */
            fun edges(x: Int, y: Int): List<Int> {
                val half = red(x, y) / 2
                return listOf((x downTo 0).first { red(it, y) < half } + 1, (y downTo 0).first { red(x, it) < half } + 1, (x until w).first { red(it, y) < half }, (y until h).first { red(x, it) < half })
            }
            fun rgb(p: Int) = listOf(Color.red(p), Color.green(p), Color.blue(p))
            val gray = rgb(shot.getPixel(w / 2, h / 2))
            val got = listOf(edges(151, 253), edges(w - 201, h - 103))
            val want = listOf(listOf(101, 203, 201, 303), listOf(w - 251, h - 153, w - 151, h - 53))
            val colors = listOf(rgb(shot.getPixel(151, 253)), rgb(shot.getPixel(w - 201, h - 103)))
            log("overlay on $width x $height, turn $turn: edges $got (made $want), colors $colors, film $gray")
            if (got.flatten().zip(want.flatten()).any { (a, b) -> abs(a - b) > 2 }) wrong += "$width $turn: edges $got, not $want"
            val right = listOf(listOf(255, 0, 0), listOf(192, 64, 64))
            if (colors.flatten().zip(right.flatten()).any { (a, b) -> abs(a - b) > 12 } || gray.any { abs(it - 128) > 12 }) wrong += "$width $turn: colors $colors on $gray"
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    @Test fun refusesCutsAndStops() {
        for (name in listOf("text.mp3", "ok.m4a", "empty.mp3")) {
            assertEquals(name, "film_unread", code { Bring(context).make(given(name), 180.0, dir) })
            assertEquals("no file stays", 0, dir.listFiles()!!.size)
        }
        for (way in listOf("gone", "locked", "broken")) assertEquals(way, "film_unread", code { Bring(context).make(given("film-big60.mp4", way), 180.0, dir) })

        for (name in listOf("film-bframes.mp4", "film-big60.mp4")) {
            val got = Bring(context).make(given(name), 1.0, dir)
            val sound = got.sound!!
            log("the first second of $name: ${got.film.seconds} s, ${sound.file.length()} bytes")
            assertTrue("cut", got.cut)
            assertEquals("length", 1.0, got.film.seconds, .07)
            assertEquals("sound", got.film.seconds, sound.file.length() / 4.0 / sound.channels / sound.rate, .001)
            empty()
        }

        lateinit var bring: Bring
        bring = Bring(context) { if (it > .2) bring.stopped = true }
        assertEquals("cancelled", code { bring.make(given("film-big60.mp4"), 180.0, dir) })
        assertEquals("no file stays", 0, dir.listFiles()!!.size)

        val film = File(dir, "f.mp4")
        film(film, 1280, 720, List(90) { it * 100 / 3.0 }, -1)
        val wav = File(context.cacheDir, "click.wav").also { clickSound(it, 3.0, .5) }
        val video = File(dir, "v.mp4")
        assertEquals("a wrong size", "encode_failed", code { Join(context).make(film, 0.0, wav, video, Bitmap.createBitmap(720, 1280, Bitmap.Config.ARGB_8888)) })
        lateinit var join: Join
        var asked = 0L
        join = Join(context) { if (it > .2 && asked == 0L) { asked = System.nanoTime(); join.stopped = true } }
        assertEquals("cancelled", code { join.make(film, 0.0, wav, video, Bitmap.createBitmap(1280, 720, Bitmap.Config.ARGB_8888)) })
        val waited = (System.nanoTime() - asked) / 1_000_000
        log("cancel took $waited ms")
        assertTrue("cancel took $waited ms", waited < 1_000)
        assertEquals("no half file", listOf(film), dir.listFiles()!!.toList())
    }
}
