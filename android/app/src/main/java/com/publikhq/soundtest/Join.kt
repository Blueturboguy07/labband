package com.publikhq.soundtest

import android.content.Context
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** Puts a film and a sound of the core (WAV, 48 kHz, stereo, 24 bit) into one MP4 file. The rules are in contracts/CONNECTOR.md, "Join". */
internal class Join(private val context: Context, private val progress: (Double) -> Unit = {}) {
    companion object {
        private const val RATE = 48_000
        private const val HEADER = 44
        private const val FRAME = 6 // two channels of three bytes
        private const val PIECE = 1024 // frames in one packet of AAC
        /** The picture can begin so much before the sound: the video must begin with a key frame. */
        private const val EARLY = 300_000L
        /** Frames of silence that the AAC encoder of this phone puts in front. -1 = not measured yet. */
        @Volatile private var delay = -1
    }

    /** Another thread can end the work. */
    @Volatile var stopped = false

    private class Aac(val format: MediaFormat, val packets: List<ByteArray>)
    private class Picture(val time: Long, val key: Boolean)

    /** Returns the length of the video in seconds. A fault leaves no file. */
    fun make(film: File, cutMs: Double, wav: File, target: File): Double {
        if (target.parentFile!!.usableSpace < film.length() + 50_000_000) throw CameraFault("disk_full")
        val copy = File(target.parentFile, "${target.name}.film")
        try {
            val cut = Math.round(cutMs * 1000)
            val pictures = pictures(film)
            val end = pictures.maxOf { it.time } + 33_333
            if (cutMs.isNaN() || cut < -1_000_000 || cut >= end) throw CameraFault("bad_time", "cut $cutMs ms, film ${end / 1000} ms")
            val frames = (wav.length() - HEADER) / FRAME
            if (frames <= 0) throw CameraFault("encode_failed", "no sound")
            val length = frames * 1_000_000 / RATE
            val key = pictures.last { it.key && it.time <= maxOf(cut, pictures[0].time) }.time
            if (cut - key <= EARLY) return write(film, key, cut, wav, frames, target, 0.0)
            // No key frame near the start: new pictures from there on.
            if (target.parentFile!!.usableSpace < 2 * film.length() + 50_000_000) throw CameraFault("disk_full")
            again(film, cut, length, copy) { progress(it * .6) }
            return write(copy, 0, 0, wav, frames, target, .6)
        } catch (e: Exception) {
            target.delete()
            throw when {
                e is CameraFault -> e
                target.parentFile!!.usableSpace < 5_000_000 -> CameraFault("disk_full", e.message ?: "disk", e)
                else -> CameraFault("encode_failed", e.message ?: "the video does not encode", e)
            }
        } finally {
            copy.delete()
        }
    }

    private fun check() { if (stopped) throw CameraFault("cancelled") }

    /** Opens the picture track of a film. */
    private fun <T> read(film: File, work: (MediaExtractor, MediaFormat) -> T): T {
        val from = MediaExtractor()
        try {
            val format = try {
                from.setDataSource(film.path)
                val track = (0 until from.trackCount).first { from.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("video/") }
                from.selectTrack(track)
                from.getTrackFormat(track)
            } catch (e: Exception) { throw CameraFault("decode_failed", e.message ?: "the film does not open", e) }
            return work(from, format)
        } finally { from.release() }
    }

    private fun pictures(film: File): List<Picture> = read(film) { from, _ ->
        val list = ArrayList<Picture>()
        while (from.sampleTime >= 0) { list += Picture(from.sampleTime, from.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0); if (!from.advance()) break }
        if (list.none { it.key }) throw CameraFault("decode_failed", "no picture in the film")
        list
    }

    private fun MediaFormat.number(key: String) = if (containsKey(key)) getInteger(key) else 0

    /** Copies the pictures from the key frame at `key` on. The sound begins at the place `cut` of the film. */
    private fun write(film: File, key: Long, cut: Long, wav: File, frames: Long, target: File, done: Double): Double {
        val silent = if (cut > key) (cut - key) * RATE / 1_000_000 else 0L
        val total = silent + frames
        val totalUs = total * 1_000_000 / RATE
        val aac = DataInputStream(wav.inputStream().buffered(1 shl 16)).use { input ->
            val head = ByteArray(HEADER)
            input.readFully(head)
            val h = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN)
            if (h.getShort(22).toInt() != 2 || h.getInt(24) != RATE || h.getShort(34).toInt() != 24) throw IOException("not a file of the core")
            // The first frames of the file are the silence of the encoder. So the sound begins later in its source, and each sample is at its right time.
            val first = delay().toLong()
            var bytes = ByteArray(0)
            var at = first
            if (at > silent) input.skipBytes(((at - silent) * FRAME).toInt())
            // Some encoders do not give out their last frames. So silence follows the sound, and the muxer takes only the packets of the video.
            encode(total + PIECE) { buffer, n ->
                check()
                val zeros = (silent - at).coerceIn(0, n.toLong()).toInt()
                repeat(zeros * 2) { buffer.putShort(0) }
                val real = ((total - at).coerceIn(zeros.toLong(), n.toLong()).toInt() - zeros) * FRAME
                if (bytes.size < real) bytes = ByteArray(real)
                input.readFully(bytes, 0, real)
                // The encoder takes 16 bits: the two high bytes of each sample.
                for (i in 0 until real / 3) buffer.putShort(((bytes[i * 3 + 1].toInt() and 0xff) or (bytes[i * 3 + 2].toInt() shl 8)).toShort())
                repeat((n - zeros) * 2 - real / 3) { buffer.putShort(0) }
                at += n
                progress(done + (1 - done) * .8 * minOf(at, total) / total)
            }
        }
        read(film) { from, format ->
            val muxer = MediaMuxer(target.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                muxer.setOrientationHint(format.number(MediaFormat.KEY_ROTATION))
                val video = muxer.addTrack(format)
                val audio = muxer.addTrack(aac.format)
                muxer.start()
                val info = MediaCodec.BufferInfo()
                var packet = 0
                fun sound(until: Long) {
                    while (packet < aac.packets.size) {
                        val time = packet * PIECE * 1_000_000L / RATE
                        if (time > until || time >= totalUs) return
                        val data = aac.packets[packet++]
                        info.set(0, data.size, time, MediaCodec.BUFFER_FLAG_KEY_FRAME)
                        muxer.writeSampleData(audio, ByteBuffer.wrap(data), info)
                    }
                }
                val buffer = ByteBuffer.allocateDirect(maxOf(format.number(MediaFormat.KEY_MAX_INPUT_SIZE), 1 shl 20))
                from.seekTo(key, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
                var last = 0L
                while (from.sampleTime >= 0) {
                    check()
                    // The first picture stands from 0 on, also when the film begins after the sound.
                    val time = if (cut >= key) from.sampleTime - key else if (from.sampleTime <= key) 0 else from.sampleTime - cut
                    if (time >= totalUs) break
                    if (time >= 0) {
                        sound(time)
                        val size = from.readSampleData(buffer, 0)
                        info.set(0, size, time, if (from.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                        muxer.writeSampleData(video, buffer, info)
                        last = time
                    }
                    if (!from.advance()) break
                }
                sound(Long.MAX_VALUE)
                // The film ends before the sound: its last picture stays.
                if (Build.VERSION.SDK_INT >= 28 && last < totalUs - 40_000) {
                    info.set(0, 0, totalUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                    muxer.writeSampleData(video, buffer, info)
                }
                muxer.stop()
            } finally { muxer.release() }
        }
        progress(1.0)
        return total / RATE.toDouble()
    }

    /** Turns `frames` frames of stereo into AAC. `fill` writes the next n frames into the buffer. */
    private fun encode(frames: Long, fill: (ByteBuffer, Int) -> Unit): Aac {
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 2)
        format.setInteger(MediaFormat.KEY_BIT_RATE, 192_000)
        format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        try {
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            codec.start()
            val info = MediaCodec.BufferInfo()
            val packets = ArrayList<ByteArray>()
            var made: MediaFormat? = null
            var at = 0L
            var ended = false
            while (true) {
                val slot = if (ended) -1 else codec.dequeueInputBuffer(10_000)
                if (slot >= 0) {
                    val buffer = codec.getInputBuffer(slot)!!.order(ByteOrder.nativeOrder())
                    val n = minOf((buffer.remaining() / 4).toLong(), maxOf(frames - at, 0)).toInt()
                    if (n > 0) fill(buffer, n)
                    val time = at * 1_000_000 / RATE
                    at += n
                    ended = at >= frames
                    codec.queueInputBuffer(slot, 0, n * 4, time, if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                }
                val output = codec.dequeueOutputBuffer(info, 10_000)
                if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    // Only this: some encoders say here how long their silence is, and then the file or the player cuts it a second time.
                    made = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 2).apply {
                        setByteBuffer("csd-0", codec.outputFormat.getByteBuffer("csd-0"))
                        setInteger(MediaFormat.KEY_BIT_RATE, 192_000)
                    }
                } else if (output >= 0) {
                    if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                        val data = codec.getOutputBuffer(output)!!
                        packets += ByteArray(info.size).also { data.position(info.offset); data.get(it) }
                    }
                    codec.releaseOutputBuffer(output, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return Aac(made ?: throw IOException("the encoder gives no format"), packets)
                }
            }
        } finally { codec.release() }
    }

    /** Measures the silence in front once: one click goes through the encoder, a file and the decoder. */
    private fun delay(): Int {
        if (delay >= 0) return delay
        val click = 6000
        val file = File.createTempFile("click", ".m4a", context.cacheDir)
        val raw = File(file.path + ".f32")
        val found = try {
            var at = 0
            val aac = encode(12_000) { buffer, n -> repeat(n) { val v = if (at++ == click) 30_000 else 0; repeat(2) { buffer.putShort(v.toShort()) } } }
            val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                val track = muxer.addTrack(aac.format)
                muxer.start()
                val info = MediaCodec.BufferInfo()
                aac.packets.forEachIndexed { i, data -> info.set(0, data.size, i * PIECE * 1_000_000L / RATE, MediaCodec.BUFFER_FLAG_KEY_FRAME); muxer.writeSampleData(track, ByteBuffer.wrap(data), info) }
                muxer.stop()
            } finally { muxer.release() }
            val sound = BeatDecoder.decode(context, Uri.fromFile(file), raw)
            val samples = ByteBuffer.wrap(raw.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            (0 until sound.frames.toInt()).maxByOrNull { abs(samples.get(it * sound.channels)) }!! - click
        } catch (e: Exception) { -1 } finally { file.delete(); raw.delete() }
        // 2048 = the encoder of Android itself.
        return (if (found in 0..4096) found else 2048).also { delay = it; android.util.Log.i("Studio", "AAC: $found frames of silence in front") }
    }

    /** Encodes the pictures again, from the place `cut` of the film on and for `length` µs. The picture that stands at `cut` is the first one. */
    private fun again(film: File, cut: Long, length: Long, target: File, progress: (Double) -> Unit) = read(film) { from, format ->
        val width = format.getInteger(MediaFormat.KEY_WIDTH)
        val height = format.getInteger(MediaFormat.KEY_HEIGHT)
        val thread = HandlerThread("join").apply { start() }
        val gl = Gl()
        val writer = try { FilmWriter(target, width, height, format.number(MediaFormat.KEY_ROTATION)) } catch (e: Exception) { gl.release(); thread.quitSafely(); throw e }
        val texture = gl.texture()
        val pictures = SurfaceTexture(texture)
        val surface = Surface(pictures)
        val codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
        val reel = gl.target(writer.input, true)
        try {
            val there = Semaphore(0)
            pictures.setOnFrameAvailableListener({ there.release() }, Handler(thread.looper))
            // The file gets the turn. So the decoder must not turn the pictures.
            format.setInteger(MediaFormat.KEY_ROTATION, 0)
            codec.configure(format, surface, null, 0)
            codec.start()
            from.seekTo(cut, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
            val matrix = FloatArray(16)
            fun show(slot: Int, time: Long) {
                codec.releaseOutputBuffer(slot, true)
                if (!there.tryAcquire(4, TimeUnit.SECONDS)) throw IOException("the picture does not come")
                gl.use()
                pictures.updateTexImage()
                pictures.getTransformMatrix(matrix)
                if (writer.drawnNs == 0L) writer.drawnNs = maxOf(time, 1) * 1000
                if (!gl.draw(reel, width, height, texture, matrix, time * 1000)) throw IOException("the encoder takes no picture")
                progress((time.toDouble() / length).coerceAtMost(1.0))
            }
            val info = MediaCodec.BufferInfo()
            var kept = -1 // the newest picture before `cut`
            var ended = false
            var until = System.nanoTime() + 10_000_000_000
            while (true) {
                check()
                val input = if (ended) -1 else codec.dequeueInputBuffer(0)
                if (input >= 0) {
                    val size = from.readSampleData(codec.getInputBuffer(input)!!, 0)
                    ended = size < 0
                    codec.queueInputBuffer(input, 0, maxOf(size, 0), maxOf(from.sampleTime, 0), if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                    from.advance()
                }
                val output = codec.dequeueOutputBuffer(info, 10_000)
                if (output < 0) {
                    if (System.nanoTime() > until) throw IOException("the decoder does not answer")
                    continue
                }
                until = System.nanoTime() + 10_000_000_000
                val last = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
                val time = info.presentationTimeUs - cut
                if (info.size > 0 && time <= 0) {
                    if (kept >= 0) codec.releaseOutputBuffer(kept, false)
                    kept = output
                    if (!last) continue
                }
                if (kept >= 0) { show(kept, 0); if (kept == output) break; kept = -1 }
                if (info.size > 0 && time < length) show(output, time) else codec.releaseOutputBuffer(output, false)
                if (last || time >= length) break
            }
        } finally {
            runCatching { gl.drop(reel) }
            val done = writer.end()
            codec.release()
            surface.release()
            pictures.release()
            gl.release()
            thread.quitSafely()
            if (done == null) target.delete()
        }
        if (!target.isFile) throw IOException("the encoder made no film")
    }
}
