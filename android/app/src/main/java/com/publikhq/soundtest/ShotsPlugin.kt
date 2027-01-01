package com.publikhq.soundtest

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKit
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The plugin `Shots` of contracts/CONNECTOR.md: the person chooses screenshots, and the phone reads their text.
 * The picker is an app of Android: it needs no permission, and LabBand sees only the chosen pictures. Nothing leaves the phone, and no picture stays.
 */
@CapacitorPlugin(name = "Shots")
internal class ShotsPlugin : Plugin() {
    private val queue = Executors.newSingleThreadExecutor { Thread(it, "shots") }
    /** The picker is open. */
    @Volatile private var picking = false
    /** Only on [queue]. */
    private var chosen = arrayOfNulls<Uri>(0)

    /** Android 8 to 10 have no picker: there the files of the phone open. */
    @PluginMethod
    fun pick(call: PluginCall) {
        if (picking) return call.reject("busy", "busy")
        picking = true
        val most = call.getInt("most") ?: 2
        // In the order of the effects, where the picker of the phone can do that.
        val ask = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly, most, true)
        try { startActivityForResult(call, ActivityResultContracts.PickMultipleVisualMedia(most).createIntent(context, ask), "picked") } catch (e: Exception) {
            picking = false
            call.reject("no app gives pictures: ${e.message}", "unread", e)
        }
    }
    /** An empty list: the person closed the picker. */
    @ActivityCallback
    private fun picked(call: PluginCall?, result: ActivityResult) {
        picking = false
        if (call == null) return
        val list = ActivityResultContracts.PickMultipleVisualMedia().parseResult(result.resultCode, result.data).take(call.getInt("most") ?: 2)
        queue.execute {
            chosen = list.toTypedArray()
            call.resolve(JSObject().put("count", list.size))
        }
    }

    /** One chosen picture. Then it is forgotten. */
    @PluginMethod
    fun read(call: PluginCall) = queue.execute {
        val index = call.getInt("index") ?: -1
        val uri = chosen.getOrNull(index) ?: return@execute call.reject("not_found", "not_found")
        chosen[index] = null
        try { call.resolve(ShotReader.read(context, uri)) } catch (e: Exception) { call.reject("unread", "unread", e) } catch (e: OutOfMemoryError) { call.reject("unread", "unread") }
        if (chosen.all { it == null }) ShotReader.close()
    }
}

/** The text of a picture with its places, and a small copy of the picture. The places are parts of its width and height, from the left top corner. */
internal object ShotReader {
    private const val MOST = 3000
    private var reader: TextRecognizer? = null
    private var ready = false

    /** The APK has the reader for ARM processors only (build.gradle). */
    fun isHere(context: Context) = File(context.applicationInfo.nativeLibraryDir, "libmlkit_google_ocr_pipeline.so").exists()

    @Synchronized
    fun read(context: Context, uri: Uri): JSObject {
        if (!ready) { MlKit.initialize(context); ready = true }
        val image = open(context, uri)
        val with = reader ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also { reader = it }
        val (width, height) = image.width.toDouble() to image.height.toDouble()
        val lines = Tasks.await(with.process(InputImage.fromBitmap(image, 0)), 60, TimeUnit.SECONDS).textBlocks.flatMap { it.lines }
            .flatMap { line -> apart(line.elements.mapNotNull { e -> e.boundingBox?.let { e.text to it } }) }.sortedBy { it.second.top }
            .map { (text, box) -> JSObject().put("t", text).put("x", box.left / width).put("y", box.top / height).put("w", box.width() / width).put("h", box.height() / height) }
        return JSObject().put("width", image.width).put("height", image.height).put("lines", JSArray(lines)).put("picture", "data:image/jpeg;base64," + Base64.encodeToString(small(image), Base64.NO_WRAP))
    }
    /** The reader needs much memory, so it goes after the last picture. */
    @Synchronized
    fun close() { reader?.close(); reader = null }

    /** The words of one line. A name and its value stand far from each other, so they are two lines. */
    private fun apart(words: List<Pair<String, Rect>>): List<Pair<String, Rect>> {
        val out = ArrayList<Pair<String, Rect>>()
        for ((text, box) in words.sortedBy { it.second.left }) {
            val last = out.lastOrNull()
            if (last != null && box.left - last.second.right < 1.5 * maxOf(box.height(), last.second.height())) out[out.size - 1] = "${last.first} $text" to Rect(last.second).apply { union(box) }
            else out += text to box
        }
        return out
    }

    /** A photo of the camera is upright here, and smaller. A screenshot keeps its size. */
    private fun open(context: Context, uri: Uri): Bitmap {
        fun <T> data(use: (java.io.InputStream) -> T) = (context.contentResolver.openInputStream(uri) ?: throw IOException("no data")).use(use)
        val look = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        data { BitmapFactory.decodeStream(it, null, look) }
        val raw = data { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = maxOf(1, Integer.highestOneBit(maxOf(look.outWidth, look.outHeight) / MOST)) }) } ?: throw IOException("no picture")
        val turn = when (runCatching { data { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0) } }.getOrDefault(0)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f; ExifInterface.ORIENTATION_ROTATE_180 -> 180f; ExifInterface.ORIENTATION_ROTATE_270 -> 270f; else -> 0f
        }
        val part = minOf(1f, MOST.toFloat() / maxOf(raw.width, raw.height))
        return if (part == 1f && turn == 0f) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postScale(part, part); postRotate(turn) }, true)
    }

    /** The page looks at the switches and the sliders in it. */
    private fun small(image: Bitmap): ByteArray {
        val width = minOf(image.width, 720)
        return ByteArrayOutputStream().also { Bitmap.createScaledBitmap(image, width, maxOf(1, image.height * width / image.width), true).compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
    }
}
