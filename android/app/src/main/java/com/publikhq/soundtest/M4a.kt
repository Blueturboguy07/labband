package com.publikhq.soundtest

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Makes an AAC file from a WAV file of the core (48 kHz, stereo, 24 bit). */
internal object M4a {
    private const val RATE = 48_000
    private const val HEADER = 44
    private const val FRAME = 6 // two channels of three bytes

    /** The new file has the same name and stands next to the WAV file. */
    fun from(wav: File): File {
        val target = File(wav.parentFile, wav.nameWithoutExtension + ".m4a")
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 2)
        format.setInteger(MediaFormat.KEY_BIT_RATE, 256_000)
        format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        // Without this wish a buffer has room for only one packet (21 ms), and each buffer goes through two processes and back: that took more time than the work.
        format.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 1 shl 16)
        val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        // The file gets its name only when it is complete: another app can still read the one of the last export.
        val part = File.createTempFile("part", ".m4a", wav.parentFile)
        try {
            val muxer = MediaMuxer(part.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                codec.start()
                DataInputStream(wav.inputStream().buffered(1 shl 16)).use { input ->
                    val head = ByteArray(HEADER)
                    input.readFully(head)
                    val h = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN)
                    if (h.getShort(22).toInt() != 2 || h.getInt(24) != RATE || h.getShort(34).toInt() != 24) throw IOException("not a file of the core")
                    pump(input, (wav.length() - HEADER) / FRAME, codec, muxer)
                }
                muxer.stop()
            } finally {
                muxer.release()
            }
            if (!part.renameTo(target)) throw IOException("the file gets no name")
        } catch (e: Exception) {
            part.delete()
            throw e
        } finally {
            codec.release()
        }
        return target
    }

    private fun pump(input: DataInputStream, frames: Long, codec: MediaCodec, muxer: MediaMuxer) {
        val info = MediaCodec.BufferInfo()
        var bytes = ByteArray(0)
        var track = -1
        var at = 0L
        var ended = false
        while (true) {
            // One full buffer gives many packets. All free places get sound and all ready packets go out, and only then the loop waits.
            var moved = false
            while (!ended) {
                val slot = codec.dequeueInputBuffer(0)
                if (slot < 0) break
                val buffer = codec.getInputBuffer(slot)!!.order(ByteOrder.nativeOrder())
                val n = minOf((buffer.remaining() / 4).toLong(), frames - at).toInt()
                if (bytes.size < n * FRAME) bytes = ByteArray(n * FRAME)
                input.readFully(bytes, 0, n * FRAME)
                // The encoder takes 16 bits: the two high bytes of each sample.
                for (i in 0 until n * 2) buffer.putShort(((bytes[i * 3 + 1].toInt() and 0xff) or (bytes[i * 3 + 2].toInt() shl 8)).toShort())
                val time = at * 1_000_000 / RATE
                at += n
                ended = at >= frames
                codec.queueInputBuffer(slot, 0, n * 4, time, if (ended) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                moved = true
            }
            while (true) {
                val output = codec.dequeueOutputBuffer(info, if (moved) 0 else 10_000)
                if (output == MediaCodec.INFO_TRY_AGAIN_LATER) break
                moved = true
                if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    track = muxer.addTrack(codec.outputFormat)
                    muxer.start()
                } else if (output >= 0) {
                    if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) muxer.writeSampleData(track, codec.getOutputBuffer(output)!!, info)
                    codec.releaseOutputBuffer(output, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
                }
            }
        }
    }
}
