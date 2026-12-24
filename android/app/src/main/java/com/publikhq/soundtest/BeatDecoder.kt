package com.publikhq.soundtest

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.Buffer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel

/** Decodes an audio file to raw interleaved float32 little-endian, piece by piece. */
internal object BeatDecoder {
    data class Result(val rate: Int, val channels: Int, val frames: Long)

    /** The core keeps the whole beat in memory, about 23 MB per minute, and twice that during the import. */
    private const val MAX_SECONDS = 15 * 60
    private const val STALL_MS = 10_000L

    fun decode(context: Context, uri: Uri, target: File): Result {
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(context, uri, null)
            val track = (0 until extractor.trackCount).firstOrNull {
                extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
            } ?: throw IOException("no audio track")
            extractor.selectTrack(track)
            val format = extractor.getTrackFormat(track)
            val mime = format.getString(MediaFormat.KEY_MIME)!!
            // FLAC can hold 24 bits. Other formats lose nothing that matters in 16 bits.
            if (mime == MediaFormat.MIMETYPE_AUDIO_FLAC) {
                format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_FLOAT)
            }
            val codec = MediaCodec.createDecoderByType(mime)
            try {
                codec.configure(format, null, null, 0)
                codec.start()
                return RandomAccessFile(target, "rw").use { file ->
                    file.setLength(0)
                    pump(extractor, codec, file.channel)
                }
            } finally {
                codec.release()
            }
        } finally {
            extractor.release()
        }
    }

    private fun pump(extractor: MediaExtractor, codec: MediaCodec, out: FileChannel): Result {
        val info = MediaCodec.BufferInfo()
        val writer = Writer(out)
        var inputDone = false
        var lastProgress = System.nanoTime()
        while (true) {
            if (!inputDone) {
                val index = codec.dequeueInputBuffer(0)
                if (index >= 0) {
                    val size = extractor.readSampleData(codec.getInputBuffer(index)!!, 0)
                    if (size < 0) {
                        codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        inputDone = true
                    } else {
                        codec.queueInputBuffer(index, 0, size, extractor.sampleTime, 0)
                        extractor.advance()
                    }
                    lastProgress = System.nanoTime()
                }
            }
            val index = codec.dequeueOutputBuffer(info, 10_000)
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                writer.format(codec.outputFormat)
            } else if (index >= 0) {
                if (info.size > 0) {
                    // Some decoders send no change event before the first data.
                    if (!writer.ready) writer.format(codec.getOutputFormat(index))
                    val data = codec.getOutputBuffer(index)!!
                    data.window(info.offset, info.offset + info.size)
                    writer.write(data)
                }
                codec.releaseOutputBuffer(index, false)
                lastProgress = System.nanoTime()
                if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
            }
            if (System.nanoTime() - lastProgress > STALL_MS * 1_000_000) throw IOException("the decoder does not answer")
        }
        return writer.finish()
    }

    // Through the base class: Android 8 has no ByteBuffer.position that returns a ByteBuffer.
    private fun ByteBuffer.window(from: Int, to: Int) {
        val base: Buffer = this
        base.clear()
        base.limit(to)
        base.position(from)
    }

    /** Turns PCM of the current format into float. The file keeps the rate and the channels of the first data. */
    internal class Writer(private val out: FileChannel) {
        private var rate = 0
        private var channels = 0
        private var inChannels = 0
        private var encoding = AudioFormat.ENCODING_PCM_16BIT
        private var frames = 0L
        private var buffer: ByteBuffer = ByteBuffer.allocateDirect(1 shl 16).order(ByteOrder.LITTLE_ENDIAN)
        val ready get() = inChannels > 0

        fun format(format: MediaFormat) {
            val newRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            inChannels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING)
                else AudioFormat.ENCODING_PCM_16BIT
            if (inChannels < 1 || newRate < 1) throw IOException("bad format $format")
            if (frames == 0L) {
                rate = newRate
                channels = inChannels
            } else if (newRate != rate) {
                throw IOException("the rate changes inside the file")
            }
        }

        fun write(source: ByteBuffer) {
            source.order(ByteOrder.nativeOrder())
            val width = when (encoding) {
                AudioFormat.ENCODING_PCM_16BIT -> 2
                AudioFormat.ENCODING_PCM_FLOAT, AudioFormat.ENCODING_PCM_32BIT -> 4
                AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
                AudioFormat.ENCODING_PCM_8BIT -> 1
                else -> throw IOException("unknown PCM encoding $encoding")
            }
            val count = source.remaining() / (width * inChannels)
            val need = count * channels * 4
            if (buffer.capacity() < need) buffer = ByteBuffer.allocateDirect(need).order(ByteOrder.LITTLE_ENDIAN)
            buffer.window(0, need)
            val start = source.position()
            for (frame in 0 until count) {
                val base = start + frame * inChannels * width
                // After a change of the channels: mono goes to all, and extra channels fall away.
                for (c in 0 until channels) buffer.putFloat(sample(source, base + (if (inChannels == 1) 0 else c % inChannels) * width))
            }
            buffer.window(0, need)
            while (buffer.hasRemaining()) out.write(buffer)
            frames += count
            if (frames > MAX_SECONDS.toLong() * rate) throw IOException("longer than ${MAX_SECONDS / 60} minutes")
        }

        private fun sample(b: ByteBuffer, at: Int): Float = when (encoding) {
            AudioFormat.ENCODING_PCM_16BIT -> b.getShort(at) / 32768f
            AudioFormat.ENCODING_PCM_FLOAT -> b.getFloat(at)
            AudioFormat.ENCODING_PCM_32BIT -> b.getInt(at) / 2147483648f
            AudioFormat.ENCODING_PCM_8BIT -> ((b.get(at).toInt() and 0xff) - 128) / 128f
            else -> ((b.get(at).toInt() and 0xff) or ((b.get(at + 1).toInt() and 0xff) shl 8) or (b.get(at + 2).toInt() shl 16)) / 8388608f
        }

        fun finish(): Result {
            if (frames == 0L) throw IOException("no sound in the file")
            return Result(rate, channels, frames)
        }
    }
}
