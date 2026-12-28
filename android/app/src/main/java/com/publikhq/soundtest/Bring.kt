package com.publikhq.soundtest

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Brings a film of the phone into Video Mix. The rules are in contracts/CONNECTOR.md, "An imported film".
 * Three clocks: the time that Android gives a sample, the time of the edit list (what a player shows), and the time in the new film.
 */
internal class Bring(private val context: Context, private val progress: (Double) -> Unit = {}) {
    class Sound(val file: File, val rate: Int, val channels: Int)
    /** `film.firstMs` means nothing here. */
    class Result(val film: Film, val sound: Sound?, val cut: Boolean, val copied: Boolean)

    /** Another thread can end the work. */
    @Volatile var stopped = false
    private fun check() { if (stopped) throw CameraFault("cancelled") }

    /** A fault leaves no file. */
    fun make(uri: Uri, maxSeconds: Double, dir: File): Result {
        dir.mkdirs()
        if (dir.usableSpace < 250_000_000) throw CameraFault("disk_full")
        val id = UUID.randomUUID()
        val copy = File(dir, "$id.in")
        val target = File(dir, "$id.mp4")
        val raw = File(dir, "$id.f32")
        var good = false
        try {
            check()
            val source = if (jumps(uri)) uri else { take(uri, copy); Uri.fromFile(copy) }
            return work(source, (maxSeconds * 1e6).toLong(), target, raw).also { good = true }
        } catch (e: Exception) {
            throw when {
                e is CameraFault -> e
                full(e) || dir.usableSpace < 5_000_000 -> CameraFault("disk_full", "no space", e)
                else -> CameraFault("film_unread", "${e.javaClass.simpleName} ${e.message?.take(120) ?: ""}".trim(), e)
            }
        } finally {
            copy.delete()
            if (!good) { target.delete(); raw.delete() }
        }
    }

    private fun full(e: Throwable) = generateSequence(e) { it.cause }.take(4).any { "ENOSPC" in (it.message ?: "") || "No space" in (it.message ?: "") }

    /** False when the other app gives a stream: MediaExtractor cannot read it. */
    private fun jumps(uri: Uri) = try {
        context.contentResolver.openAssetFileDescriptor(uri, "r")!!.use { Os.lseek(it.fileDescriptor, 0, OsConstants.SEEK_CUR) }
        true
    } catch (e: Exception) { false }

    private fun take(uri: Uri, copy: File) = (context.contentResolver.openInputStream(uri) ?: throw IOException("no file")).use { from ->
        copy.outputStream().use { to ->
            val piece = ByteArray(1 shl 17)
            while (true) {
                check()
                val n = from.read(piece)
                if (n < 0) break
                to.write(piece, 0, n)
            }
        }
    }

    private fun work(source: Uri, max: Long, target: File, raw: File): Result {
        val edits = Edits.read(context, source)
        val from = MediaExtractor()
        val film: Film
        var copied = false
        val begin: Long
        val zero: Long
        val cut: Boolean
        try {
            from.setDataSource(context, source, null)
            val format = from.pictures()
            // The first samples in the order of the file, and which of them are key frames.
            val first = ArrayList<Pair<Long, Boolean>>()
            var shown = Long.MIN_VALUE
            val edit = edits["vide"]
            while (from.sampleTrackIndex >= 0 && first.size < 3000) {
                val time = from.sampleTime
                // The time of Android at which a player begins.
                if (first.isEmpty()) shown = if (edit == null) 0L else time - edit.first + edit.skip - edit.wait
                first += time to (from.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0)
                if (first.size > 20 && time > shown + 200_000 || !from.advance()) break
            }
            if (first.none { it.second }) throw IOException("no pictures")
            zero = shown
            val next = first.map { it.first }.filter { it >= zero - 1000 }.minOrNull() ?: throw IOException("no picture is shown")
            // A picture that stands at the start began before it.
            begin = if (next > zero + 1000 && first.any { it.first < zero }) zero else next
            val end = edit?.length?.let { zero + it + edit.wait }
            val length = minOf(max, end?.minus(begin) ?: max)
            val duration = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
            val whole = minOf(first[0].first + duration, end ?: Long.MAX_VALUE) - begin
            cut = whole > max + 100_000
            val bar = minOf(whole.takeIf { it > 0 } ?: max, length)

            val look = Look(format)
            val short = minOf(look.width, look.height)
            val long = maxOf(look.width, look.height)
            Log.i("Studio", "film: ${format.getString(MediaFormat.KEY_MIME)}, ${look.width} x ${look.height}, turn ${look.turn}, $duration µs, begins at $begin, edit ${edit?.wait} ${edit?.skip} ${edit?.first}")
            val simple = format.getString(MediaFormat.KEY_MIME) == MediaFormat.MIMETYPE_VIDEO_AVC && profile(format) in setOf(66, 77, 88, 100) && !look.hdr && look.stretch == 1.0
            val key = first.any { it.second && it.first == begin }
            // A copy can fail at its end. It takes little time, so it gets a small part of the bar and the bar never goes back.
            var done = 0.0
            val same = if (simple && key && short <= 720 && long <= 1280) copy(from, format, look, begin, length, target) { done = .2 * (it / bar).coerceAtMost(1.0); progress(done) } else null
            copied = same != null
            film = same ?: run {
                val scale = minOf(1.0, 720.0 / short, 1280.0 / long)
                fun even(n: Int) = maxOf(2, (n * scale / 2).roundToInt() * 2)
                redraw(from, format, begin, length, target, even(look.width), even(look.height), calm = true, check = ::check) { progress(done + (.85 - done) * (it * length / bar).coerceAtMost(1.0)) }
            }
        } finally { from.release() }
        progress(.85)
        val sound = sound(source, raw, begin, zero, film.seconds, edits["soun"])
        progress(1.0)
        return Result(film, sound, cut, copied)
    }

    /** `profile_idc` of H.264. 110 and more have 10 bits or more colors. */
    private fun profile(format: MediaFormat): Int {
        val data = format.getByteBuffer("csd-0") ?: return 0
        val start = (0 until data.limit() - 4).firstOrNull { data.get(it).toInt() == 0 && data.get(it + 1).toInt() == 0 && data.get(it + 2).toInt() == 1 } ?: return 0
        return data.get(start + 4).toInt() and 0xff
    }

    /** Copies the pictures. null = the new file does not tell the same times: some versions of Android write pictures wrong that wait for a later one. */
    private fun copy(from: MediaExtractor, format: MediaFormat, look: Look, begin: Long, length: Long, target: File, progress: (Double) -> Unit): Film? {
        val times = ArrayList<Long>()
        try {
            val muxer = MediaMuxer(target.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            try {
                muxer.setOrientationHint(look.turn)
                val track = muxer.addTrack(format)
                muxer.start()
                val info = MediaCodec.BufferInfo()
                val buffer = ByteBuffer.allocateDirect(maxOf(format.number(MediaFormat.KEY_MAX_INPUT_SIZE), 1 shl 21))
                from.seekTo(maxOf(begin, 0), MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
                while (from.sampleTrackIndex >= 0) {
                    check()
                    val time = from.sampleTime - begin
                    if (time >= length) break
                    if (time >= 0) {
                        info.set(0, from.readSampleData(buffer, 0), time, if (from.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                        muxer.writeSampleData(track, buffer, info)
                        times += time
                        if (times.size % 8 == 0) progress(time.toDouble())
                    }
                    if (!from.advance()) break
                }
                muxer.stop()
            } finally { muxer.release() }
            val made = MediaExtractor()
            try {
                made.setDataSource(target.path)
                made.pictures()
                for (time in times) {
                    if (made.sampleTrackIndex < 0 || abs(made.sampleTime - time) > 1500) throw IOException("${made.sampleTime} and not $time")
                    made.advance()
                }
            } finally { made.release() }
        } catch (e: Exception) {
            if (e is CameraFault || full(e)) throw e
            Log.w("Studio", "film: no copy, ${e.message}")
            target.delete()
            return null
        }
        val last = times.max()
        val step = if (times.size > 1) last / (times.size - 1) else 33_333L
        return Film(target, (last + step) / 1e6, 0.0, look.width, look.height)
    }

    /** The sound of the film, beside its pictures and as long as they are. null = none that this phone can read. */
    private fun sound(source: Uri, raw: File, begin: Long, zero: Long, seconds: Double, edit: Edits?): Sound? {
        val sound = try { BeatDecoder.decode(context, source, raw, begin + (seconds * 1e6).toLong() + 1_000_000, ::check) } catch (e: Exception) {
            raw.delete()
            if (e is CameraFault || full(e)) throw e
            Log.i("Studio", "film: no sound, ${e.message}")
            return null
        }
        // Where a player hears the first sample of `raw`. The decoder has already left out `delayUs`.
        val at = when {
            edit == null -> sound.startUs
            edit.skip > 0 -> edit.wait - edit.skip + sound.delayUs
            else -> edit.wait
        }
        val lead = Math.round((at - (begin - zero)) * sound.rate / 1e6)
        Log.i("Studio", "film: sound ${sound.rate} x ${sound.channels}, ${sound.frames} frames, first $at µs (Android ${sound.startUs}, delay ${sound.delayUs}, edit ${edit?.wait} ${edit?.skip}), film from ${begin - zero}")
        fit(raw, lead, Math.round(seconds * sound.rate), sound.channels * 4)
        return Sound(raw, sound.rate, sound.channels)
    }

    /** `lead` frames of silence come in front, or so many go away. Then the file gets `frames` frames. */
    private fun fit(file: File, lead: Long, frames: Long, frame: Int) = RandomAccessFile(file, "rw").use { f ->
        val size = frames * frame
        val by = lead * frame
        val piece = ByteArray(1 shl 16)
        fun move(from: Long, n: Int) {
            f.seek(from); f.readFully(piece, 0, n)
            f.seek(from + by); f.write(piece, 0, n)
        }
        var have = f.length()
        if (by < 0) {
            var at = -by
            while (at < have) { check(); val n = minOf(piece.size.toLong(), have - at).toInt(); move(at, n); at += n }
            have = maxOf(0, have + by)
        } else if (by > 0) {
            have = minOf(have, maxOf(0, size - by))
            var end = have
            while (end > 0) { check(); val n = minOf(piece.size.toLong(), end).toInt(); end -= n; move(end, n) }
            piece.fill(0)
            f.seek(0)
            var left = minOf(by, size)
            while (left > 0) { val n = minOf(piece.size.toLong(), left).toInt(); f.write(piece, 0, n); left -= n }
            have += minOf(by, size)
        }
        f.setLength(minOf(have, size))
        f.setLength(size) // zeros
    }
}

/**
 * The start of a track in an MP4 or MOV file (µs). Each version of Android reads the edit list in another way, and most phones and programs write one.
 * wait: nothing plays so long. skip: this start of the track is hidden. first: the time of the first sample in the file. length: so much plays, null = all.
 */
internal class Edits(val wait: Long, val skip: Long, val first: Long, val length: Long?) {
    companion object {
        /** The first track of the kinds "vide" and "soun". Nothing for other files, and for a film in fragments. */
        fun read(context: Context, uri: Uri): Map<String, Edits> = try {
            context.contentResolver.openAssetFileDescriptor(uri, "r")!!.use { file ->
                val channel = FileInputStream(file.fileDescriptor).channel
                val size = if (file.declaredLength >= 0) file.declaredLength else channel.size() - file.startOffset
                moov(channel, file.startOffset, size)?.let(::tracks) ?: emptyMap()
            }
        } catch (e: Exception) { emptyMap() }

        private fun moov(from: FileChannel, base: Long, size: Long): ByteBuffer? {
            var at = 0L
            while (at + 16 <= size) {
                val head = ByteBuffer.allocate(16).also { load(from, base + at, it) }
                val short = head.getInt(0).toLong() and 0xffffffffL
                val long = when (short) { 0L -> size - at; 1L -> head.getLong(8); else -> short }
                if (long < 8) return null
                if (head.getInt(4) == name("moov")) return if (long > 64_000_000 || at + long > size) null else ByteBuffer.allocate(long.toInt()).also { load(from, base + at, it) }
                at += long
            }
            return null
        }

        private fun load(from: FileChannel, at: Long, to: ByteBuffer) {
            while (to.hasRemaining()) if (from.read(to, at + to.position()) <= 0) throw IOException("the file ends")
        }

        private fun name(text: String) = text.fold(0) { n, c -> n shl 8 or c.code }

        /** The boxes with this name in the box from `box.first` to `box.last`: the places of their content. */
        private fun ByteBuffer.boxes(box: IntRange, name: String): List<IntRange> {
            val list = ArrayList<IntRange>()
            var at = box.first
            while (at + 8 <= box.last + 1) {
                val size = getInt(at).let { if (it == 0) box.last + 1 - at else it }
                if (size < 8 || at + size > box.last + 1) break
                if (getInt(at + 4) == name(name)) list += at + 8 until at + size
                at += size
            }
            return list
        }

        private fun tracks(b: ByteBuffer): Map<String, Edits> {
            val all = 8 until b.limit()
            if (b.boxes(all, "mvex").isNotEmpty()) return emptyMap()
            /** Ticks in a second, of `mvhd` and `mdhd`. */
            fun ticks(box: IntRange) = b.getInt(box.first + if (b.get(box.first).toInt() == 1) 20 else 12).toDouble()
            val film = ticks(b.boxes(all, "mvhd").first())
            val found = HashMap<String, Edits>()
            for (track in b.boxes(all, "trak")) {
                val media = b.boxes(track, "mdia").firstOrNull() ?: continue
                val kind = b.boxes(media, "hdlr").firstOrNull()?.let { h -> String(CharArray(4) { b.get(h.first + 8 + it).toInt().toChar() }) } ?: continue
                if (kind != "vide" && kind != "soun" || kind in found) continue
                val own = ticks(b.boxes(media, "mdhd").first())
                val late = b.boxes(media, "minf").flatMap { b.boxes(it, "stbl") }.flatMap { b.boxes(it, "ctts") }.firstOrNull()
                val first = if (late == null || b.getInt(late.first + 4) == 0) 0.0 else b.getInt(late.first + 12) / own
                var wait = 0.0
                var skip = 0.0
                val parts = ArrayList<Double>()
                b.boxes(track, "edts").flatMap { b.boxes(it, "elst") }.firstOrNull()?.let { list ->
                    val wide = b.get(list.first).toInt() == 1
                    var at = list.first + 8
                    repeat(b.getInt(list.first + 4)) {
                        val length = (if (wide) b.getLong(at) else b.getInt(at).toLong() and 0xffffffffL) / film
                        val start = if (wide) b.getLong(at + 8) else b.getInt(at + 4).toLong()
                        at += if (wide) 20 else 12
                        if (start < 0) { if (parts.isEmpty()) wait += length } else { if (parts.isEmpty()) skip = start / own; parts += length }
                    }
                }
                fun us(seconds: Double) = Math.round(seconds * 1e6)
                found[kind] = Edits(us(wait), us(skip), us(first), parts.singleOrNull()?.takeIf { it > 0 }?.let(::us))
            }
            return found
        }
    }
}
