package com.publikhq.soundtest

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Bundle
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Before

/** Makes and reads films for CameraTest and FilmTest. */
abstract class FilmTools {
    protected val tools = InstrumentationRegistry.getInstrumentation()!!
    protected val context = tools.targetContext!!
    internal val studio get() = Studio.get(context)
    protected val dir by lazy { File(studio.projectDir, "video") }

    @Before fun empty() { dir.mkdirs(); dir.listFiles()!!.forEach { it.delete() } }

    /** What a file holds. */
    protected class Tracks(file: File) {
        val kinds = ArrayList<String>()
        /** Times (µs) of the pictures, and of the key frames. */
        val pictures = ArrayList<Long>()
        val keys = ArrayList<Long>()
        var width = 0; var height = 0; var turn = 0; var soundUs = 0L
        init {
            val from = MediaExtractor()
            from.setDataSource(file.path)
            for (i in 0 until from.trackCount) {
                val format = from.getTrackFormat(i)
                kinds += format.getString(MediaFormat.KEY_MIME)!!
                from.selectTrack(i)
                if (kinds[i].startsWith("video/")) {
                    width = format.getInteger(MediaFormat.KEY_WIDTH); height = format.getInteger(MediaFormat.KEY_HEIGHT)
                    turn = if (format.containsKey(MediaFormat.KEY_ROTATION)) format.getInteger(MediaFormat.KEY_ROTATION) else 0
                    while (from.sampleTime >= 0) { pictures += from.sampleTime; if (from.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) keys += from.sampleTime; if (!from.advance()) break }
                } else soundUs = format.getLong(MediaFormat.KEY_DURATION)
                from.unselectTrack(i)
            }
            from.release()
        }
    }

    /** Black pictures, like a camera about each 33 ms, and a white one. Returns the clock of the white and of the first picture. */
    protected fun clapFilm(file: File, length: Int, clap: Int, mark: Double?): Pair<Double, Double> {
        val times = generateSequence(0) { it + 1 }.map { it * 100 / 3.0 + (it * 7 % 5 - 2) * 1.3 + 2.6 }.takeWhile { it < length }.toList()
        val white = times.indices.minByOrNull { abs(times[it] - clap) }!!
        val key = mark?.let { m -> times.indexOfFirst { it >= m } - 1 } ?: -1
        film(file, 360, 640, times, white, key)
        return times[white] to times[0]
    }

    /**
     * Pictures with these times (ms). Number `white` is all white, and number `key` is asked to be a key frame.
     * `corner`: a quarter of the width and of the height, at the start of the first line, is white. `gray`: the light of all others.
     */
    protected fun film(file: File, width: Int, height: Int, times: List<Double>, white: Int, key: Int = -1, turn: Int = 0, corner: Boolean = false, gray: Int = 16) {
        val codec = MediaCodec.createEncoderByType("video/avc")
        codec.configure(MediaFormat.createVideoFormat("video/avc", width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
            setInteger(MediaFormat.KEY_BIT_RATE, 1_000_000); setInteger(MediaFormat.KEY_FRAME_RATE, 30); setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
        }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        codec.start()
        val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        muxer.setOrientationHint(turn)
        val info = MediaCodec.BufferInfo()
        var at = 0
        var track = -1
        while (true) {
            val slot = if (at > times.size) -1 else codec.dequeueInputBuffer(10_000)
            if (slot >= 0) {
                if (at < times.size) {
                    if (at == key) codec.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) })
                    codec.getInputImage(slot)!!.planes.forEachIndexed { i, plane -> val b = plane.buffer; val v = (if (i > 0) 128 else if (at == white) 235 else gray).toByte(); while (b.hasRemaining()) b.put(v)
                        if (corner && i == 0) for (y in 0 until height / 4) for (x in 0 until width / 4) b.put(y * plane.rowStride + x * plane.pixelStride, 235.toByte()) }
                    codec.queueInputBuffer(slot, 0, width * height * 3 / 2, Math.round((times[at] - times[0]) * 1000), 0)
                } else codec.queueInputBuffer(slot, 0, 0, Math.round((times.last() - times[0]) * 1000) + 33_000, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                at++
            }
            val out = codec.dequeueOutputBuffer(info, 10_000)
            if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { track = muxer.addTrack(codec.outputFormat); muxer.start() }
            if (out < 0) continue
            if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) muxer.writeSampleData(track, codec.getOutputBuffer(out)!!, info)
            codec.releaseOutputBuffer(out, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
        codec.release(); muxer.stop(); muxer.release()
    }

    /** A file like the ones of the core, with one click. */
    protected fun clickSound(file: File, length: Double, click: Double) {
        val frames = (length * 48_000).toInt()
        val b = ByteBuffer.allocate(44 + frames * 6).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + frames * 6).put("WAVEfmt ".toByteArray()).putInt(16)
        b.putShort(1).putShort(2).putInt(48_000).putInt(48_000 * 6).putShort(6).putShort(24)
        b.put("data".toByteArray()).putInt(frames * 6)
        val at = 44 + Math.round(click * 48_000).toInt() * 6
        for (c in 0..1) { b.put(at + c * 3 + 2, 0x73.toByte()) }
        file.writeBytes(b.array())
    }

    /** The time (ms) of the white picture. */
    protected fun whitePicture(file: File): Double {
        val from = MediaExtractor()
        from.setDataSource(file.path)
        val track = (0 until from.trackCount).first { from.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("video/") }
        from.selectTrack(track)
        val format = from.getTrackFormat(track)
        format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
        val codec = MediaCodec.createDecoderByType("video/avc")
        codec.configure(format, null, null, 0)
        codec.start()
        val info = MediaCodec.BufferInfo()
        val seen = ArrayList<Double>()
        var ended = false
        while (true) {
            val slot = if (ended) -1 else codec.dequeueInputBuffer(10_000)
            if (slot >= 0) {
                val size = from.readSampleData(codec.getInputBuffer(slot)!!, 0)
                ended = size < 0
                codec.queueInputBuffer(slot, 0, maxOf(size, 0), maxOf(from.sampleTime, 0), if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                from.advance()
            }
            val out = codec.dequeueOutputBuffer(info, 10_000)
            if (out < 0) continue
            if (info.size > 0) codec.getOutputImage(out)!!.let { image ->
                val light = image.planes[0].buffer
                val middle = light.get(image.planes[0].rowStride * (image.height / 2) + image.width / 2).toInt() and 0xff
                if (middle > 150) seen += info.presentationTimeUs / 1000.0
                image.close()
            }
            codec.releaseOutputBuffer(out, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
        codec.release(); from.release()
        assertEquals("one white picture: $seen", 1, seen.size)
        return seen[0]
    }
}
