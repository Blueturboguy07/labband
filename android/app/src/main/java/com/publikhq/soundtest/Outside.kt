package com.publikhq.soundtest

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Copies that a person finds outside of the app. Android 8 and 9 need a permission for them. An error is a [CameraFault]. */
internal object Outside {
    /** The videos of the phone, folder "Movies/LabBand". */
    fun video(context: Context, file: File) = save(context, file, file.name, "video/mp4", "${Environment.DIRECTORY_MOVIES}/LabBand") { MediaStore.Video.Media.getContentUri(it) }

    /** The folder "Download", with the date in the name, as in the reference app. */
    fun download(context: Context, file: File) {
        val date = SimpleDateFormat("yyyy-MM-dd HH_mm", Locale.US).format(Date())
        // The cards of old phones take none of these signs, and a name has at most 255 bytes.
        var name = file.nameWithoutExtension.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), "-")
        while (name.toByteArray().size > 200) name = name.dropLast(1).dropLastWhile { it.isHighSurrogate() }
        // The type of Android for this ending. With another one, the second file with the same name became "Song.wav (1)", which no player opens.
        val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension) ?: "application/octet-stream"
        save(context, file, "$name $date.${file.extension}", type, Environment.DIRECTORY_DOWNLOADS) { MediaStore.Downloads.getContentUri(it) }
    }

    /** A file with the same name stays: the new one gets a number. */
    private fun save(context: Context, file: File, name: String, type: String, folder: String, shelf: (String) -> Uri) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                val store = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, type)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = store.insert(shelf(MediaStore.VOLUME_EXTERNAL_PRIMARY), values) ?: throw CameraFault("disk_error", "no entry")
                try {
                    store.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out, 1 shl 18) } }
                    store.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                } catch (e: Exception) { store.delete(uri, null, null); throw e }
            } else {
                @Suppress("DEPRECATION")
                val place = File(Environment.getExternalStorageDirectory(), folder).apply { mkdirs() }
                val end = name.substringAfterLast('.')
                val target = generateSequence(1) { it + 1 }.map { File(place, if (it == 1) name else "${name.substringBeforeLast('.')} ($it).$end") }.first { !it.exists() }
                try { file.copyTo(target) } catch (e: Exception) { target.delete(); throw e }
                MediaScannerConnection.scanFile(context, arrayOf(target.path), arrayOf(type), null)
            }
        } catch (e: CameraFault) { throw e } catch (e: Exception) {
            val full = Environment.getExternalStorageDirectory().usableSpace < file.length() + 1_000_000
            throw CameraFault(if (full) "disk_full" else "disk_error", e.message ?: "the file is not saved", e)
        }
    }
}
