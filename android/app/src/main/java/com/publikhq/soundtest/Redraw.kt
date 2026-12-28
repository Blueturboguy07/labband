package com.publikhq.soundtest

import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.opengl.Matrix
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import java.io.File
import java.io.IOException
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

internal fun MediaFormat.number(key: String) = if (containsKey(key)) getInteger(key) else 0

/** Selects the picture track of an open file. */
internal fun MediaExtractor.pictures(): MediaFormat {
    val track = (0 until trackCount).firstOrNull { getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true } ?: throw IOException("no picture track")
    selectTrack(track)
    return getTrackFormat(track)
}

/** The picture of a film as a person sees it: after the turn flag, and with the shape of its pixels. */
internal class Look(format: MediaFormat) {
    val turn = (format.number(MediaFormat.KEY_ROTATION) % 360 + 360) % 360
    /** Pixels that are not square: the picture is so much wider. */
    val stretch = format.number("sar-width").let { w -> val h = format.number("sar-height"); if (w > 0 && h > 0) w.toDouble() / h else 1.0 }
    val width: Int
    val height: Int
    /** COLOR_TRANSFER_ST2084 or COLOR_TRANSFER_HLG. */
    val hdr = format.number(MediaFormat.KEY_COLOR_TRANSFER) in HDR

    init {
        val w = (format.getInteger(MediaFormat.KEY_WIDTH) * stretch).roundToInt()
        val h = format.getInteger(MediaFormat.KEY_HEIGHT)
        width = if (turn % 180 == 0) w else h
        height = if (turn % 180 == 0) h else w
    }
}
private val HDR = setOf(MediaFormat.COLOR_TRANSFER_ST2084, MediaFormat.COLOR_TRANSFER_HLG)

/**
 * Makes new pictures of a film: `width` x `height`, upright without a turn flag, H.264.
 * It begins at the place `cut` (µs) of the film and ends `length` µs later. The picture that stands at `cut` is the first one, and it has the time 0.
 * `from`: an open file with its picture track selected. `overlay` lies over the whole picture. `calm`: at most 30 pictures in a second.
 * `check` can stop the work with an error. A fault leaves no file.
 */
internal fun redraw(from: MediaExtractor, format: MediaFormat, cut: Long, length: Long, target: File, width: Int, height: Int,
                    overlay: Bitmap? = null, calm: Boolean = false, check: () -> Unit, progress: (Double) -> Unit): Film {
    val look = Look(format)
    // A decoder can take a film and then fail at its first picture. Then the next decoder of the phone does the work.
    val failed = HashSet<String>()
    var first: Exception? = null
    while (true) try {
        return attempt(from, format, look, failed, cut, length, target, width, height, overlay, calm, check, progress)
    } catch (e: NoPicture) {
        Log.w("Studio", "film: ${e.decoder} gives no picture: ${e.cause}")
        failed += e.decoder
        if (first == null) first = e.cause as Exception
    } catch (e: NoDecoder) {
        throw first ?: e
    }
}

private class NoPicture(val decoder: String, cause: Exception) : Exception(cause)
private class NoDecoder(message: String, cause: Exception?) : IOException(message, cause)

private fun attempt(from: MediaExtractor, format: MediaFormat, look: Look, failed: Set<String>, cut: Long, length: Long, target: File, width: Int, height: Int,
                    overlay: Bitmap?, calm: Boolean, check: () -> Unit, progress: (Double) -> Unit): Film {
    // A few encoders want sizes in steps of 16.
    val (w, h) = if (FilmWriter.takes(width, height)) width to height else maxOf(1, (width / 16.0).roundToInt()) * 16 to maxOf(1, (height / 16.0).roundToInt()) * 16
    val thread = HandlerThread("redraw").apply { start() }
    // What to close at the end, the last one first.
    val close = ArrayDeque<() -> Unit>()
    close.addFirst { thread.quitSafely() }
    var good = false
    var film: Film? = null
    try {
        val gl = Gl().also { close.addFirst(it::release) }
        val texture = gl.texture()
        val sheet = overlay?.let { gl.texture(it) }
        val pictures = SurfaceTexture(texture).also { close.addFirst(it::release) }
        val surface = Surface(pictures).also { close.addFirst(it::release) }
        val writer = FilmWriter(target, w, h, named = true).also { close.addFirst { film = it.end() } }
        val reel = gl.target(writer.input, true).also { close.addFirst { gl.drop(it) } }
        val there = Semaphore(0)
        pictures.setOnFrameAvailableListener({ there.release() }, Handler(thread.looper))
        // The matrix turns the pictures. So the decoder must not do it.
        format.setInteger(MediaFormat.KEY_ROTATION, 0)
        val (decoder, normal) = startDecoder(format, surface, look.hdr, failed)
        close.addFirst(decoder::release)
        val name = decoder.name
        var light = if (normal) 0 else format.number(MediaFormat.KEY_COLOR_TRANSFER)
        from.seekTo(maxOf(cut, 0), MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        val matrix = FloatArray(16)
        val turn = FloatArray(16).also {
            Matrix.setIdentityM(it, 0)
            Matrix.translateM(it, 0, .5f, .5f, 0f)
            Matrix.rotateM(it, 0, look.turn.toFloat(), 0f, 0f, 1f)
            Matrix.translateM(it, 0, -.5f, -.5f, 0f)
        }
        val place = FloatArray(16)
        var due = 0L
        fun show(slot: Int, at: Long) {
            // The first picture stands from 0 on, also when the film begins later.
            val time = if (writer.drawnNs == 0L) 0 else at
            if (calm && time < due - 16_000) return decoder.releaseOutputBuffer(slot, false)
            due = maxOf(due, time - 16_000) + 33_333
            decoder.releaseOutputBuffer(slot, true)
            if (!there.tryAcquire(4, TimeUnit.SECONDS)) throw IOException("the picture does not come")
            gl.use()
            pictures.updateTexImage()
            pictures.getTransformMatrix(matrix)
            Matrix.multiplyMM(place, 0, matrix, 0, turn, 0)
            if (writer.drawnNs == 0L) writer.drawnNs = 1000
            if (!gl.draw(reel, w, h, texture, place, time * 1000, light, sheet)) throw IOException("the encoder takes no picture")
            progress((time.toDouble() / length).coerceIn(0.0, 1.0))
        }
        try {
            val info = MediaCodec.BufferInfo()
            var kept = -1 // the newest picture before `cut`
            var ended = false
            var until = System.nanoTime() + 5_000_000_000 // for the first picture
            while (true) {
                check()
                val input = if (ended) -1 else decoder.dequeueInputBuffer(0)
                if (input >= 0) {
                    val size = from.readSampleData(decoder.getInputBuffer(input)!!, 0)
                    ended = size < 0
                    decoder.queueInputBuffer(input, 0, maxOf(size, 0), if (ended) 0 else from.sampleTime, if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                    from.advance()
                }
                val output = decoder.dequeueOutputBuffer(info, 10_000)
                if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED && !normal) {
                    // The pictures themselves can say more than the file.
                    val said = decoder.outputFormat.number(MediaFormat.KEY_COLOR_TRANSFER)
                    if (said != 0) light = said
                }
                if (output < 0) {
                    if (System.nanoTime() > until) throw IOException("the decoder does not answer")
                    continue
                }
                until = System.nanoTime() + 10_000_000_000
                val last = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
                val time = info.presentationTimeUs - cut
                if (info.size > 0 && (time < 0 || time == 0L && last)) {
                    if (kept >= 0) decoder.releaseOutputBuffer(kept, false)
                    kept = output
                    if (!last) continue
                }
                // A picture just at `cut` is the first one. The one before it goes away.
                if (kept >= 0 && kept != output && info.size > 0 && time == 0L) { decoder.releaseOutputBuffer(kept, false); kept = -1 }
                if (kept >= 0) { show(kept, 0); if (kept == output) break; kept = -1 }
                if (info.size > 0 && time < length) show(output, time) else decoder.releaseOutputBuffer(output, false)
                if (last || time >= length) break
            }
        } catch (e: Exception) {
            if (writer.drawnNs != 0L || e is CameraFault) throw e
            throw NoPicture(name, e)
        }
        good = true
    } finally {
        for (end in close) runCatching { end() }
        if (!good || film == null) target.delete()
    }
    return film ?: throw IOException("the encoder made no film")
}

/** Starts the first decoder that takes the film. The second value: it gives HDR pictures in normal colors by itself. */
private fun startDecoder(format: MediaFormat, surface: Surface, hdr: Boolean, failed: Set<String>): Pair<MediaCodec, Boolean> {
    val mime = format.getString(MediaFormat.KEY_MIME)!!
    var fault: Exception? = null
    // Most films in Dolby Vision are also HEVC.
    for (kind in listOfNotNull(mime, MediaFormat.MIMETYPE_VIDEO_HEVC.takeIf { mime == "video/dolby-vision" })) {
        format.setString(MediaFormat.KEY_MIME, kind)
        for (info in MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos) {
            if (info.isEncoder || info.name in failed || info.supportedTypes.none { it.equals(kind, true) }) continue
            for (ask in if (hdr && Build.VERSION.SDK_INT >= 31) listOf(true, false) else listOf(false)) {
                var codec: MediaCodec? = null
                try {
                    codec = MediaCodec.createByCodecName(info.name)
                    if (ask) format.setInteger(MediaFormat.KEY_COLOR_TRANSFER_REQUEST, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
                    else if (Build.VERSION.SDK_INT >= 29) format.removeKey("color-transfer-request")
                    codec.configure(format, surface, null, 0)
                    // The decoder takes the wish out when it does not know it.
                    val normal = ask && codec.inputFormat.number("color-transfer-request") == MediaFormat.COLOR_TRANSFER_SDR_VIDEO
                    codec.start()
                    Log.i("Studio", "film: ${info.name}, HDR $hdr${if (normal) ", the decoder makes normal colors" else ""}")
                    return codec to normal
                } catch (e: Exception) {
                    fault = e
                    codec?.release()
                }
            }
        }
    }
    throw NoDecoder("no decoder for $mime", fault)
}
