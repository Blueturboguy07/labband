package com.publikhq.soundtest

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Outline
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCharacteristics
import android.opengl.EGLSurface
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.lifecycle.LiveData
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** CSS px of the page. */
internal class Place(val x: Double, val y: Double, val w: Double, val h: Double, val radius: Double)
internal class Lens(val front: Boolean, val both: Boolean, val flash: Boolean)

/**
 * The camera of Video Mix: CameraX gives the pictures, OpenGL draws each one on the page and into the film.
 * The film is what the page shows: 720 x 1280, upright, and a mirror with the front camera.
 * Not the VideoCapture of CameraX: it does not tell the time of the first picture, and it takes no wish for a key frame.
 *
 * One thread calls the methods, except [mark] and [leave]. They wait, so it is not the main thread.
 */
internal class VideoCamera(private val activity: AppCompatActivity, private val web: WebView, private val paper: Int, private val dir: File, private val ended: (String, Film?) -> Unit) {
    companion object {
        const val WIDTH = 720
        const val HEIGHT = 1280
        private const val TAG = "Studio"
        private const val SECOND = 1_000_000_000L
        // For the life of the app: the camera gives its last surface back after it is closed.
        private val drawing by lazy { Handler(HandlerThread("camera-gl").apply { start() }.looper) }
        private val gl by lazy { Gl() } // only on `drawing`

        /** What to add to a time stamp of the camera to get CLOCK_MONOTONIC. Cameras have one of two clocks, and the flag of the phone is not always true. */
        fun shift(stamp: Long, sinceBoot: Boolean, now: Long = System.nanoTime(), boot: Long = SystemClock.elapsedRealtimeNanos() - System.nanoTime()): Long {
            val asItIs = now - stamp in 0..SECOND
            val fromBoot = now - (stamp - boot) in 0..SECOND
            return when {
                asItIs && fromBoot -> if (sinceBoot) -boot else 0
                asItIs -> 0
                fromBoot -> -boot
                else -> now - 50_000_000 - stamp
            }
        }
    }

    private var provider: ProcessCameraProvider? = null
    private var camera: Camera? = null
    private var state: LiveData<*>? = null
    private var lens: Lens? = null
    private var view: TextureView? = null
    @Volatile private var place: Place? = null
    @Volatile private var first = CountDownLatch(0)
    @Volatile private var writer: FilmWriter? = null
    @Volatile private var asked = false // the page ended this film
    @Volatile private var film: Film? = null
    @Volatile private var filmed = false

    // Only `drawing` uses these.
    private var source: SurfaceTexture? = null
    private var texture = 0
    private var size = Size(1, 1) // upright, on a phone in its natural position
    private var sinceBoot = false
    private var page: EGLSurface? = null
    private var pageSize = Size(1, 1)
    private var reel: EGLSurface? = null
    private var shift: Long? = null
    private var lastNs = 0L
    private val matrix = FloatArray(16)

    /** The picture of the page comes from here: for the tests. */
    val shown get() = view

    private fun <T> main(work: () -> T): T = on(Handler(Looper.getMainLooper()), work)
    private fun <T> on(handler: Handler, work: () -> T): T {
        if (Looper.myLooper() == handler.looper) return work()
        var answer: Result<T>? = null
        val done = CountDownLatch(1)
        handler.post { answer = runCatching(work); done.countDown() }
        if (!done.await(10, TimeUnit.SECONDS)) throw CameraFault("camera_failed", "no answer")
        return answer!!.getOrThrow()
    }

    fun open(front: Boolean, place: Place): Lens {
        if (activity.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) throw CameraFault("camera_denied")
        val now = lens
        if (now != null && (now.front == front || !now.both)) return now.also { place(place) }
        if (writer != null) throw CameraFault("busy")
        val all = provider ?: try { ProcessCameraProvider.getInstance(activity).get(20, TimeUnit.SECONDS).also { provider = it } } catch (e: Exception) { throw CameraFault("no_camera", e.message ?: "no camera", e) }
        this.place = place
        main { show() }
        return bind(all, front)
    }

    fun flip(): Lens {
        val now = lens ?: throw CameraFault("not_open")
        if (writer != null) throw CameraFault("busy")
        if (!now.both) throw CameraFault("no_camera")
        return bind(provider!!, !now.front)
    }

    private fun side(front: Boolean) = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA

    private fun bind(all: ProcessCameraProvider, front: Boolean): Lens {
        try {
            val there = listOf(true, false).filter { runCatching { all.hasCamera(side(it)) }.getOrDefault(false) }
            if (there.isEmpty()) throw CameraFault("no_camera")
            val take = if (front in there) front else there[0]
            first = CountDownLatch(1)
            val flash = main {
                release(all)
                val preview = Preview.Builder().setTargetRotation(Surface.ROTATION_0).setTargetFrameRate(Range(30, 30))
                    .setResolutionSelector(ResolutionSelector.Builder().setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(ResolutionStrategy(Size(HEIGHT, WIDTH), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build()).build()
                preview.setSurfaceProvider(Executor { drawing.post(it) }, ::connect)
                val camera = all.bindToLifecycle(activity, side(take), preview).also { this.camera = it }
                // Another app took the camera, or it broke. CameraX opens it again by itself, but the film has a hole.
                camera.cameraInfo.cameraState.also { state = it }.observe(activity) { if (it.error != null || it.type == CameraState.Type.PENDING_OPEN) { Log.w(TAG, "camera: ${it.type} ${it.error?.code}"); quit("camera") } }
                camera.cameraInfo.hasFlashUnit()
            }
            // An open camera that gives no picture is not open: another app can hold it.
            if (!first.await(8, TimeUnit.SECONDS)) throw CameraFault("camera_failed", "no picture")
            return Lens(take, there.size > 1, flash).also { lens = it }
        } catch (e: Exception) {
            close()
            throw e as? CameraFault ?: CameraFault("camera_failed", e.message ?: "the camera does not open", e)
        }
    }

    private fun release(all: ProcessCameraProvider) {
        state?.removeObservers(activity)
        state = null
        all.unbindAll()
        camera = null
    }

    /** CameraX wants a surface for its pictures. */
    @androidx.annotation.OptIn(ExperimentalCamera2Interop::class)
    private fun connect(request: SurfaceRequest) {
        val info = request.camera.cameraInfo
        val id = gl.texture()
        val mine = SurfaceTexture(id)
        val raw = request.resolution
        mine.setDefaultBufferSize(raw.width, raw.height)
        mine.setOnFrameAvailableListener({ draw(it) }, drawing)
        source = mine
        texture = id
        size = if (info.getSensorRotationDegrees(Surface.ROTATION_0) % 180 == 90) Size(raw.height, raw.width) else raw
        sinceBoot = runCatching { Camera2CameraInfo.from(info).getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE) }.getOrNull() == CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME
        Log.i(TAG, "camera: $raw, clock since boot: $sinceBoot")
        val surface = Surface(mine)
        request.provideSurface(surface, Executor { drawing.post(it) }) {
            surface.release()
            mine.release()
            gl.drop(id)
            if (source === mine) source = null
        }
    }

    private fun draw(from: SurfaceTexture) {
        if (from !== source) return
        gl.use()
        from.updateTexImage()
        from.getTransformMatrix(matrix)
        val turns = view?.display?.rotation ?: 0
        val writer = writer
        val reel = reel
        if (writer != null && reel != null) {
            val time = from.timestamp + (shift ?: shift(from.timestamp, sinceBoot).also { shift = it })
            // Two pictures with one time: the encoder does not like it.
            if (time > lastNs) {
                lastNs = time
                if (writer.drawnNs == 0L) writer.drawnNs = time
                gl.draw(reel, WIDTH, HEIGHT, texture, fill(matrix, size.width, size.height, turns, WIDTH, HEIGHT), time)
            }
        }
        page?.let { gl.draw(it, pageSize.width, pageSize.height, texture, fill(matrix, size.width, size.height, turns, pageSize.width, pageSize.height)) }
        first.countDown()
    }

    // ---- the picture behind the page ----

    private fun show() {
        web.setBackgroundColor(Color.TRANSPARENT)
        val parent = web.parent as ViewGroup
        val new = view ?: TextureView(activity).also { new ->
            view = new
            new.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
                override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
                    drawing.post {
                        val surface = Surface(texture)
                        page = runCatching { gl.target(surface, false) }.getOrNull()
                        surface.release()
                        pageSize = Size(width, height)
                    }
                }
                override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) { drawing.post { pageSize = Size(width, height) } }
                override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
                    drawing.post { page?.let(gl::drop); page = null; texture.release() }
                    return false
                }
                override fun onSurfaceTextureUpdated(texture: SurfaceTexture) {}
            }
            new.addOnLayoutChangeListener(moved)
            web.addOnLayoutChangeListener(moved)
            parent.addView(new, parent.indexOfChild(web), ViewGroup.LayoutParams(1, 1))
        }
        val at = place ?: return
        val dp = web.resources.displayMetrics.density
        new.layoutParams = new.layoutParams.apply { width = Math.round(at.w * dp).toInt().coerceAtLeast(1); height = Math.round(at.h * dp).toInt().coerceAtLeast(1) }
        val radius = (at.radius * dp).toFloat()
        new.outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) = outline.setRoundRect(0, 0, view.width, view.height, radius) }
        new.clipToOutline = radius > 0
        put()
    }
    private val moved = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> put() }
    /** The page can lie under a bar of the phone, so the place counts from the web view. */
    private fun put() {
        val at = place ?: return
        val dp = web.resources.displayMetrics.density
        view?.x = web.left + web.paddingLeft + (at.x * dp).toFloat()
        view?.y = web.top + web.paddingTop + (at.y * dp).toFloat()
    }

    fun place(place: Place) {
        if (view == null) throw CameraFault("not_open")
        this.place = place
        main { show() }
    }

    fun flash(on: Boolean): Boolean {
        val now = lens ?: throw CameraFault("not_open")
        if (!now.flash) return false
        return runCatching { camera!!.cameraControl.enableTorch(on).get(3, TimeUnit.SECONDS) }.isSuccess && on
    }

    // ---- the film ----

    /** Answers with the clock (ms) of the first picture. */
    fun record(maxSeconds: Double): Double {
        if (lens == null) throw CameraFault("not_open")
        if (writer != null) throw CameraFault("busy")
        dir.mkdirs()
        if (dir.usableSpace < 250_000_000) throw CameraFault("disk_full")
        film = null
        filmed = false
        asked = false
        var checked = 0L
        val new = try {
            FilmWriter(File(dir, "${UUID.randomUUID()}.mp4"), WIDTH, HEIGHT, 0, { time ->
                if (time >= maxSeconds * 1e6) quit("limit")
                else if (time - checked > 1_000_000) {
                    checked = time
                    if (dir.usableSpace < 50_000_000) quit("disk")
                    else if (Build.VERSION.SDK_INT >= 29 && activity.getSystemService(PowerManager::class.java).currentThermalStatus >= PowerManager.THERMAL_STATUS_CRITICAL) quit("heat")
                }
            }, { quit("camera") })
        } catch (e: Exception) { throw CameraFault("camera_failed", e.message ?: "the encoder does not start", e) }
        try {
            on(drawing) { shift = null; lastNs = 0; reel = gl.target(new.input, true); writer = new }
            return new.first(5) ?: throw CameraFault("camera_failed", "no picture in the film")
        } catch (e: Exception) {
            asked = true
            finish(new)?.file?.delete()
            filmed = false
            throw e as? CameraFault ?: CameraFault("camera_failed", e.message ?: "the film does not start", e)
        }
    }

    /** The clock now. From any thread. */
    fun mark(): Double {
        writer?.key()
        return System.nanoTime() / 1e6
    }

    /** The film ends by itself. From any thread. */
    private fun quit(reason: String) {
        val now = writer ?: return
        if (asked) return
        asked = true
        Log.w(TAG, "the film ends: $reason")
        thread(name = "film-end") { ended(reason, finish(now)) }
    }

    private fun finish(now: FilmWriter): Film? = synchronized(this) {
        // The last picture must be in the encoder before the end.
        runCatching { on(drawing) { reel?.let(gl::drop); reel = null } }
        now.end().also { if (writer === now) { film = it; filmed = true; writer = null } }
    }

    fun stop(discard: Boolean): Film? {
        val now = writer
        if (now != null) {
            // When the film ends by itself at this moment, both get the same film.
            asked = true
            finish(now)
        }
        if (!filmed) throw CameraFault("not_open")
        if (discard) { film?.file?.delete(); film = null }
        return film
    }

    /** The app goes to the back. CameraX closes the camera, and opens it again at the return. */
    fun leave() = quit("background")

    /** A ready film stays. */
    fun close() {
        if (writer != null) stop(true)
        lens = null
        place = null
        main {
            provider?.let(::release)
            web.removeOnLayoutChangeListener(moved)
            view?.let { (it.parent as? ViewGroup)?.removeView(it) }
            view = null
            web.setBackgroundColor(paper)
        }
    }
}
