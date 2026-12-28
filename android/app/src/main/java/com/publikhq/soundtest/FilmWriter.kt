package com.publikhq.soundtest

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** A film without sound. `firstMs`: CLOCK_MONOTONIC when the camera saw the first picture. */
internal class Film(val file: File, val seconds: Double, val firstMs: Double, val width: Int, val height: Int)

/** An error with a code of contracts/CONNECTOR.md. */
internal class CameraFault(val code: String, message: String = code, cause: Throwable? = null) : Exception(message, cause)

/** Writes what is drawn on [input] into an MP4 file (H.264). Each picture keeps its time. [watch] gets the time (µs) of each picture in the file, on the thread of the encoder. */
internal class FilmWriter(private val file: File, val width: Int, val height: Int, turn: Int = 0, private val watch: (Long) -> Unit = {}, private val broken: () -> Unit = {}, private val named: Boolean = false) {
    companion object {
        /** True when an encoder of this phone takes this size. */
        fun takes(width: Int, height: Int) = MediaCodecList(MediaCodecList.REGULAR_CODECS).findEncoderForFormat(MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height)) != null
        /** The encoder waits for this thread, and the thread that draws waits for the encoder. So they are two. */
        private val handler by lazy { Handler(HandlerThread("film").apply { start() }.looper) }
    }
    private val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
    private val muxer: MediaMuxer
    val input: Surface
    /** The time (ns) that the first drawn picture got. */
    @Volatile var drawnNs = 0L
    private var track = -1
    private var firstUs = -1L
    private var lastUs = -1L
    private var count = 0
    private val started = CountDownLatch(1)
    private val done = CountDownLatch(1)
    private var over = false
    private var film: Film? = null

    init {
        try {
            codec.setCallback(object : MediaCodec.Callback() {
                override fun onInputBufferAvailable(codec: MediaCodec, index: Int) {}
                override fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat) = guarded {
                    if (track < 0) { track = muxer.addTrack(format); muxer.start() }
                }
                override fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) = guarded {
                    if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0 && track >= 0) write(codec.getOutputBuffer(index)!!, info)
                    codec.releaseOutputBuffer(index, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) done.countDown()
                }
                override fun onError(codec: MediaCodec, e: MediaCodec.CodecException) { done.countDown(); broken() }
            }, handler)
            // Baseline: a picture never needs a later one. A few encoders do not know the wish.
            try { codec.configure(format(true), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) }
            catch (e: IllegalStateException) { codec.configure(format(false), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) }
            catch (e: IllegalArgumentException) { codec.configure(format(false), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) }
            input = codec.createInputSurface()
            muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer.setOrientationHint(turn)
            codec.start()
        } catch (e: Exception) {
            codec.release()
            file.delete()
            throw e
        }
    }

    private fun format(baseline: Boolean) = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
        setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
        setInteger(MediaFormat.KEY_BIT_RATE, 4_000_000)
        setInteger(MediaFormat.KEY_FRAME_RATE, 30)
        setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
        // Android 10 turns the drawn pictures into BT.601 and does not say it. A player then takes BT.709 for a large film: red gets some green.
        if (named) {
            setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT601_NTSC)
            setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED)
            setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
        }
        if (baseline) {
            setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline)
            setInteger(MediaFormat.KEY_LEVEL, MediaCodecInfo.CodecProfileLevel.AVCLevel31)
        }
    }

    /** The end of the film can come at the same moment, and then the encoder is closed. */
    private fun guarded(work: () -> Unit) = synchronized(this) {
        if (over) return@synchronized
        try { work() } catch (e: Exception) { done.countDown(); broken() }
    }

    private fun write(data: ByteBuffer, info: MediaCodec.BufferInfo) {
        val time = info.presentationTimeUs
        if (firstUs < 0) firstUs = time
        if (time < firstUs || time <= lastUs) return
        info.presentationTimeUs = time - firstUs
        muxer.writeSampleData(track, data, info)
        lastUs = time
        count++
        started.countDown()
        watch(time - firstUs)
    }

    /** The clock (ms) of the first picture in the file. null = none came. */
    fun first(waitSeconds: Long): Double? = if (started.await(waitSeconds, TimeUnit.SECONDS)) synchronized(this) { firstMs() } else null
    // An encoder can have its own idea of the time. Then the time counts that the first picture got.
    private fun firstMs() = if (abs(firstUs - drawnNs / 1000) < 2_000_000) firstUs / 1e3 else drawnNs / 1e6

    /** The next picture becomes a key frame. */
    fun key() = guarded { codec.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }) }

    /** Ends the film. Nobody may draw any more. A second call gives the same film. null = no picture came. */
    @Synchronized fun end(): Film? = film ?: if (over) null else finish()

    @Suppress("PLATFORM_CLASS_MAPPED_TO_KOTLIN")
    private fun finish(): Film? {
        try { codec.signalEndOfInputStream() } catch (e: Exception) { done.countDown() }
        // The callbacks need the lock of this object.
        val until = System.nanoTime() + 4_000_000_000
        while (done.count > 0 && System.nanoTime() < until) (this as java.lang.Object).wait(5)
        over = true
        val good = try { if (track >= 0) muxer.stop(); count > 0 } catch (e: Exception) { false }
        runCatching { muxer.release() }
        runCatching { codec.release() }
        input.release()
        if (good) film = Film(file, (lastUs - firstUs) / 1e6 + 1 / 30.0, firstMs(), width, height) else file.delete()
        return film
    }
}
