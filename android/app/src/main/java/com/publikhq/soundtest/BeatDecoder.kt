package com.publikhq.soundtest

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.util.Log
import java.io.DataInputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.Buffer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel

/** `code` has a text in web/device.ts. The message is for a bug report: never the name of the file. */
internal class ImportFault(val code: String, facts: String) : IOException(facts) {
    companion object {
        private val NOTES = setOf("mid", "midi", "kar")
        /** Endings of files that Android itself cannot read. */
        private val STRANGE = setOf("wma", "aif", "aiff", "aifc", "caf", "avi", "ac3", "ape", "wv", "dsf", "dff", "wmv", "flv", "au")

        private fun full(e: Throwable) = generateSequence(e) { it.cause }.take(4).any { Regex("ENOSPC|No space").containsMatchIn(it.message ?: "") }

        /** The other app did not give the file. */
        fun unread(e: Throwable, end: String) = when {
            e is ImportFault -> e
            full(e) -> ImportFault("phone_full", "$end, No space")
            e is FileNotFoundException -> ImportFault("not_found", "$end, ${e.javaClass.simpleName}")
            else -> ImportFault("file_unread", "$end, ${e.javaClass.simpleName}")
        }

        /** The file is here, but it did not become sound. */
        fun unheard(e: Throwable, end: String, file: File?) = when {
            full(e) -> ImportFault("phone_full", "$end, No space")
            e !is ImportFault && end in NOTES -> ImportFault("not_midi", "$end, ${start(file)}")
            file?.length() == 0L -> ImportFault("empty_file", "$end, 0 bytes")
            // no_decoder: the web side shows the first word.
            e is ImportFault && e.code == "no_decoder" -> ImportFault(e.code, "${e.message}, $end")
            e is BeatDecoder.Unknown && end in STRANGE -> ImportFault("no_decoder", "${end.uppercase()}, ${start(file)}")
            e is ImportFault -> if (e.message!!.startsWith("$end, ")) e else ImportFault(e.code, "$end, ${e.message}")
            else -> ImportFault("decode_failed", "$end, ${start(file)}, ${e.javaClass.simpleName} ${e.message?.take(80) ?: ""}".trim())
        }

        /** The first bytes tell the true type of a file. */
        private fun start(file: File?) = runCatching { file!!.inputStream().use { s -> ByteArray(12).let { b -> (0 until s.read(b)).joinToString("") { "%02x".format(b[it]) } } } }.getOrDefault("no copy")
    }
}

/** Decodes an audio file to raw interleaved numbers, little-endian, piece by piece: float32, or 16 bits when the caller takes them (`small`) and the decoder gives them. */
internal object BeatDecoder {
    /** `startUs`: the time of the first data. `delayUs`: the decoder left out so much silence at the start. `bits`: of each number in the file, 32 = float. */
    data class Result(val rate: Int, val channels: Int, val frames: Long, val startUs: Long = 0, val delayUs: Long = 0, val bits: Int = 32)

    /** The floats need about 23 MB of the disk per minute, 16 bits half of it. */
    private const val MAX_SECONDS = 60 * 60
    private const val STALL_MS = 10_000L

    /** Android does not know the file, or it cannot jump in it: another app can give a stream and not a file. */
    class Unknown(cause: Exception) : IOException("Android does not read it", cause)

    /** A decoder of this phone that does not take [Pack], until the app starts again. */
    @Volatile var alone = emptySet<String>()
        private set
    /** Files (their lengths) that came in only one packet at a time, since the last file that came in with [Pack]. One can be damaged: that says nothing about the decoder, and before, all next files were slow. */
    private val odd = HashMap<String, Set<Long>>()
    private const val ODD = 3

    /** True when the file begins like a MIDI file (also in a RIFF file, .rmi). Many file apps give no ending and no type for it. */
    fun midi(context: Context, uri: Uri) = try {
        val head = ByteArray(12)
        context.contentResolver.openInputStream(uri)!!.use { DataInputStream(it).readFully(head) }
        String(head, Charsets.ISO_8859_1).let { it.startsWith("MThd") || it.startsWith("RIFF") && it.endsWith("RMID") }
    } catch (e: Exception) { false }

    /** Ends at the time `until` (µs). `check` can stop the work with an error. `small`: the caller also takes 16 bits. `tell` hears 0..1 of the file, at most 50 times. */
    fun decode(context: Context, uri: Uri, target: File, until: Long = Long.MAX_VALUE, check: () -> Unit = {}, small: Boolean = false, tell: (Double) -> Unit = {}): Result {
        // Android plays the notes of a MIDI file, so its decoder made a sound of them.
        if (midi(context, uri)) throw ImportFault("midi_file", "notes")
        return decode(context, uri, target, until, check, small, tell, until == Long.MAX_VALUE) ?: decode(context, uri, target, until, check, small, tell, false)!!
    }

    /** With `many`, a buffer holds many packets of a song. null = that did not work. */
    private fun decode(context: Context, uri: Uri, target: File, until: Long, check: () -> Unit, small: Boolean, tell: (Double) -> Unit, many: Boolean): Result? {
        val extractor = MediaExtractor()
        try {
            try { extractor.setDataSource(context, uri, null) } catch (e: Exception) { throw Unknown(e) }
            val types = (0 until extractor.trackCount).map { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME) ?: "" }
            val sounds = types.indices.filter { types[it].startsWith("audio/") }
            if (sounds.isEmpty()) throw if (types.isEmpty()) IOException("no tracks") else ImportFault("empty_file", "only ${types.joinToString("+")}")
            // A film can have its first sound in a format without a decoder, and the next one in AAC.
            val (track, codec) = sounds.firstNotNullOfOrNull { i ->
                try { i to MediaCodec.createDecoderByType(types[i]) } catch (e: IllegalArgumentException) { null } catch (e: IOException) { null }
            } ?: throw ImportFault("no_decoder", "${types[sounds[0]].substringAfter('/').uppercase()}, no decoder")
            extractor.selectTrack(track)
            val format = extractor.getTrackFormat(track)
            val mime = types[track]
            // FLAC can hold 24 bits. Other formats lose nothing that matters in 16 bits.
            if (mime == MediaFormat.MIMETYPE_AUDIO_FLAC) {
                format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_FLOAT)
            }
            if (Build.VERSION.SDK_INT < 29) trueDelay(format)
            val pack = if (many && mime !in alone) Pack.of(format) else null
            val start = extractor.sampleTime
            val long = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0
            val delay = if (format.containsKey("encoder-delay")) format.getInteger("encoder-delay") * 1_000_000L / format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 0L
            try {
                codec.configure(format, null, null, 0)
                codec.start()
                val made = RandomAccessFile(target, "rw").use { file ->
                    file.setLength(0)
                    pump(extractor, codec, Writer(file.channel, small), mime.startsWith("audio/g711"), pack, until, check, long, tell).copy(startUs = start, delayUs = delay)
                }
                if (pack != null) { pack.proof(made); synchronized(odd) { odd.remove(mime) } }
                return made
            } catch (e: Exception) {
                if (pack == null) throw e
                Log.w("Studio", "$mime, one packet at a time: $e")
                synchronized(odd) { odd[mime] = odd[mime].orEmpty() + long; if (odd[mime]!!.size >= ODD) alone = alone + mime }
                return null
            } finally {
                codec.release()
            }
        } finally {
            extractor.release()
        }
    }

    /**
     * Android 8 and 9 read the silent start of an M4A or MP4 in milliseconds and not in frames: 1024 becomes 49152.
     * Then the first second of the sound is lost. No encoder needs 8000 frames.
     */
    private fun trueDelay(format: MediaFormat) {
        if (!format.containsKey("encoder-delay")) return
        val delay = format.getInteger("encoder-delay")
        if (delay > 8000) format.setInteger("encoder-delay", Math.round(delay * 1000.0 / format.getInteger(MediaFormat.KEY_SAMPLE_RATE)).toInt())
    }

    /**
     * Many packets of MP3 or AAC in one buffer. Each buffer goes through two processes and back, so a song with one packet (about 25 ms) in each buffer needed 5 to 10 s.
     * MP3 packets stand one after the other. AAC packets get the head of an ADTS file, and the decoder takes it away again. The sound is the same to the last bit.
     */
    private class Pack private constructor(private val format: MediaFormat, /** AAC: the head of each packet without its size, 7 bytes. */ private val head: Long?) {
        companion object {
            const val MANY = 16
            private const val ROOM = 1 shl 15

            /** null = not this format. HE-AAC says its true rate only later, and has another number of frames. */
            fun of(format: MediaFormat): Pack? {
                val head = when (format.getString(MediaFormat.KEY_MIME)) {
                    MediaFormat.MIMETYPE_AUDIO_MPEG -> null
                    MediaFormat.MIMETYPE_AUDIO_AAC -> {
                        val csd = format.getByteBuffer("csd-0")?.duplicate() ?: return null
                        if (csd.remaining() < 2) return null
                        val bits = (csd.get().toInt() and 0xff shl 8) or (csd.get().toInt() and 0xff)
                        val (type, rate, channels) = Triple(bits shr 11, bits shr 7 and 15, bits shr 3 and 15)
                        if (type != 2 || rate > 5 || channels !in 1..2) return null
                        format.setInteger(MediaFormat.KEY_IS_ADTS, 1)
                        (0xfff1L shl 40) or (1L shl 38) or (rate.toLong() shl 34) or (channels.toLong() shl 30) or 0x1ffcL
                    }
                    else -> return null
                }
                format.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, ROOM)
                return Pack(format, head)
            }
        }
        private val one = ByteBuffer.allocateDirect(1 shl 16).apply { window(0, 0) }
        private var packets = 0
        private var first = 0L
        private var last = 0L
        /** The time of the first packet in the newest buffer. */
        var at = 0L

        /** Fills `room` and gives its new size, or -1 at the end of the file. */
        fun fill(extractor: MediaExtractor, room: ByteBuffer): Int {
            for (k in 0 until MANY) {
                if (!one.hasRemaining()) {
                    one.window(0, one.capacity())
                    val size = extractor.readSampleData(one, 0)
                    one.window(0, maxOf(size, 0))
                    if (size < 0) break
                    last = extractor.sampleTime
                    if (packets++ == 0) first = last
                    extractor.advance()
                }
                if (k == 0) at = last
                val size = one.remaining() + if (head == null) 0 else 7
                if (size > room.remaining()) { if (k == 0) throw IOException("a packet of $size bytes") else break }
                if (head != null) for (i in 6 downTo 0) room.put((head or (size.toLong() shl 13) shr i * 8).toByte())
                room.put(one)
            }
            return if (room.position() > 0) room.position() else -1
        }

        /** Each packet has the same number of frames. When the decoder left one out, one packet at a time is the safe way. */
        fun proof(made: Result) {
            fun number(key: String) = if (format.containsKey(key)) format.getInteger(key) else 0
            val each = if (packets < 2) 0L else Math.round((last - first) * made.rate / 1e6 / (packets - 1))
            val want = packets * each - number("encoder-delay") - number("encoder-padding")
            if (made.rate != number(MediaFormat.KEY_SAMPLE_RATE) || made.frames != want) throw IOException("$made and not $want frames of $packets packets")
        }
    }

    private fun pump(extractor: MediaExtractor, codec: MediaCodec, writer: Writer, pieces: Boolean, pack: Pack?, until: Long, check: () -> Unit, long: Long, tell: (Double) -> Unit): Result {
        val info = MediaCodec.BufferInfo()
        // Android reads up to 64 KB of A-law or µ-law at once, but its decoder takes only 8 KB.
        val big = if (pieces) ByteBuffer.allocateDirect(1 shl 17).apply { window(0, 0) } else null
        var inputDone = false
        var told = 0L
        var lastProgress = System.nanoTime()
        while (true) {
            check()
            if (!inputDone) {
                val index = codec.dequeueInputBuffer(0)
                if (index >= 0) {
                    val size = if (extractor.sampleTime >= until) -1 else codec.getInputBuffer(index)!!.let { if (pack != null) pack.fill(extractor, it) else if (big == null) extractor.readSampleData(it, 0) else piece(extractor, big, it) }
                    if (size < 0) {
                        codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        inputDone = true
                    } else {
                        val at = pack?.at ?: extractor.sampleTime
                        codec.queueInputBuffer(index, 0, size, at, 0)
                        if (pack == null && big?.hasRemaining() != true) extractor.advance()
                        if (long > 0 && at * 50 / long > told) { told = at * 50 / long; tell(minOf(1.0, at.toDouble() / long)) }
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

    /** The next part of `big` that `room` can hold. An empty `big` takes the next data of the file first. */
    private fun piece(extractor: MediaExtractor, big: ByteBuffer, room: ByteBuffer): Int {
        if (!big.hasRemaining()) {
            big.window(0, big.capacity())
            val size = extractor.readSampleData(big, 0)
            big.window(0, maxOf(size, 0))
            if (size < 0) return size
        }
        val from = big.position()
        val end = big.limit()
        val size = minOf(end - from, room.remaining())
        big.window(from, from + size)
        room.put(big)
        big.window(from + size, end)
        return size
    }

    // Through the base class: Android 8 has no ByteBuffer.position that returns a ByteBuffer.
    private fun ByteBuffer.window(from: Int, to: Int) {
        val base: Buffer = this
        base.clear()
        base.limit(to)
        base.position(from)
    }

    /** Turns PCM of the current format into float, or keeps 16 bits (`small`). The file keeps the rate and the channels of the first half second. */
    internal class Writer(private val out: FileChannel, private val small: Boolean = false) {
        private var bits = 32
        private var rate = 0
        private var inRate = 0
        /** Frames of the file at the last change of the rate, and frames that came in since then. */
        private var base = 0L
        private var fed = 0L
        private var channels = 0
        private var inChannels = 0
        private var encoding = AudioFormat.ENCODING_PCM_16BIT
        private var frames = 0L
        private var buffer: ByteBuffer = ByteBuffer.allocateDirect(1 shl 16).order(ByteOrder.LITTLE_ENDIAN)
        private var shorts = ShortArray(0)
        private var floats = FloatArray(0)
        val ready get() = inChannels > 0

        fun format(format: MediaFormat) {
            val newRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            inChannels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING)
                else AudioFormat.ENCODING_PCM_16BIT
            if (inChannels < 1 || newRate < 1) throw IOException("bad format $format")
            inRate = newRate
            // HE-AAC can say the half rate and mono first.
            if (frames == 0L) {
                bits = if (small && encoding == AudioFormat.ENCODING_PCM_16BIT) 16 else 32
                rate = newRate
                channels = inChannels
            } else if (frames < rate / 2 && (newRate != rate || inChannels > channels)) again()
            base = frames
            fed = 0
        }

        /** Writes the short start once more, in the new format. */
        private fun again() {
            val old = ByteBuffer.allocate((frames * channels * bits / 8).toInt())
            out.position(0)
            while (old.hasRemaining() && out.read(old) > 0) { /* more */ }
            out.truncate(0)
            old.window(0, old.capacity())
            val next = Triple(inRate, inChannels, encoding)
            inRate = rate; inChannels = channels; encoding = if (bits == 16) AudioFormat.ENCODING_PCM_16BIT else AudioFormat.ENCODING_PCM_FLOAT
            rate = next.first; channels = next.second
            frames = 0; base = 0; fed = 0
            write(old.order(ByteOrder.LITTLE_ENDIAN))
            inRate = next.first; inChannels = next.second; encoding = next.third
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
            fed += count
            val made = if (inRate == rate) count else (base + fed * rate / inRate - frames).toInt()
            val need = made * channels * bits / 8
            if (buffer.capacity() < need) buffer = ByteBuffer.allocateDirect(need).order(ByteOrder.LITTLE_ENDIAN)
            buffer.window(0, need)
            val start = source.position()
            fun put(v: Float) { if (bits == 16) buffer.putShort(Math.round(v * 32768).coerceIn(-32768, 32767).toShort()) else buffer.putFloat(v) }
            // After a change of the channels: mono goes to all, and extra channels fall away.
            fun at(frame: Int, c: Int) = sample(source, start + (frame * inChannels + (if (inChannels == 1) 0 else c % inChannels)) * width)
            if (bits == 16 && made == count && channels == inChannels && encoding == AudioFormat.ENCODING_PCM_16BIT) {
                source.window(start, start + need)
                buffer.put(source)
            } else if (made == count && channels == inChannels && encoding == AudioFormat.ENCODING_PCM_16BIT) {
                // Almost every file. A song of 3 minutes: 0.2 s, and 0.5 s with a call for each sample (emulator).
                if (shorts.size < count * channels) { shorts = ShortArray(count * channels); floats = FloatArray(count * channels) }
                source.asShortBuffer().get(shorts, 0, count * channels)
                for (i in 0 until count * channels) floats[i] = shorts[i] / 32768f
                buffer.asFloatBuffer().put(floats, 0, count * channels)
            } else if (made == count) {
                for (frame in 0 until count) for (c in 0 until channels) put(at(frame, c))
            } else {
                // Another rate than the file: on a line between two samples.
                for (frame in 0 until made) {
                    val x = frame.toDouble() * count / made
                    val i = x.toInt()
                    for (c in 0 until channels) put(at(i, c).let { it + (at(minOf(i + 1, count - 1), c) - it) * (x - i).toFloat() })
                }
            }
            buffer.window(0, need)
            while (buffer.hasRemaining()) out.write(buffer)
            frames += made
            if (frames > MAX_SECONDS.toLong() * rate) throw ImportFault("file_long", "longer than ${MAX_SECONDS / 60} minutes")
        }

        private fun sample(b: ByteBuffer, at: Int): Float = when (encoding) {
            AudioFormat.ENCODING_PCM_16BIT -> b.getShort(at) / 32768f
            AudioFormat.ENCODING_PCM_FLOAT -> b.getFloat(at)
            AudioFormat.ENCODING_PCM_32BIT -> b.getInt(at) / 2147483648f
            AudioFormat.ENCODING_PCM_8BIT -> ((b.get(at).toInt() and 0xff) - 128) / 128f
            else -> ((b.get(at).toInt() and 0xff) or ((b.get(at + 1).toInt() and 0xff) shl 8) or (b.get(at + 2).toInt() shl 16)) / 8388608f
        }

        fun finish(): Result {
            if (frames == 0L) throw ImportFault("empty_file", "no sound")
            return Result(rate, channels, frames, bits = bits)
        }
    }
}
