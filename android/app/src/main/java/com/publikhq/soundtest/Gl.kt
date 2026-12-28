package com.publikhq.soundtest

import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.Matrix
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Draws the pictures of a camera or of a decoder on surfaces: the page and the encoder of a film. One thread uses it. */
internal class Gl {
    private companion object {
        const val RECORDABLE = 0x3142 // EGL_RECORDABLE_ANDROID
        const val VERTEX = "attribute vec2 p; uniform mat4 m; varying vec2 t; void main() { gl_Position = vec4(p * 2. - 1., 0., 1.); t = (m * vec4(p, 0., 1.)).xy; }"
        const val FRAGMENT = "#extension GL_OES_EGL_image_external : require\nprecision mediump float; varying highp vec2 t; uniform samplerExternalOES s; void main() { gl_FragColor = vec4(texture2D(s, t).rgb, 1.); }"
    }

    private val display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
    private val config = run {
        val version = IntArray(2)
        check(EGL14.eglInitialize(display, version, 0, version, 1)) { "no EGL" }
        // Some emulators have no surface with this mark, and their encoder works without it.
        choose(true) ?: choose(false) ?: error("no EGL config")
    }
    private val context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
    /** Holds the context when nothing is there to draw on. */
    private val nothing = EGL14.eglCreatePbufferSurface(display, config, intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0)
    private val program: Int
    private val square = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(floatArrayOf(0f, 0f, 1f, 0f, 0f, 1f, 1f, 1f)); rewind() }

    init {
        use()
        program = GLES20.glCreateProgram()
        for ((kind, text) in listOf(GLES20.GL_VERTEX_SHADER to VERTEX, GLES20.GL_FRAGMENT_SHADER to FRAGMENT)) {
            val shader = GLES20.glCreateShader(kind)
            GLES20.glShaderSource(shader, text)
            GLES20.glCompileShader(shader)
            GLES20.glAttachShader(program, shader)
        }
        GLES20.glLinkProgram(program)
        val linked = IntArray(1)
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, linked, 0)
        check(linked[0] != 0) { "the shader does not link: ${GLES20.glGetProgramInfoLog(program)}" }
    }

    private fun choose(recordable: Boolean): EGLConfig? {
        val wish = intArrayOf(EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT or EGL14.EGL_PBUFFER_BIT,
            if (recordable) RECORDABLE else EGL14.EGL_NONE, 1, EGL14.EGL_NONE)
        val found = arrayOfNulls<EGLConfig>(1)
        val count = IntArray(1)
        return if (EGL14.eglChooseConfig(display, wish, 0, found, 0, 1, count, 0) && count[0] > 0) found[0] else null
    }

    fun use(target: EGLSurface = nothing) = EGL14.eglMakeCurrent(display, target, target, context)

    /** `waits`: a full queue stops the caller, so no picture is lost. The page does not wait. */
    fun target(surface: Surface, waits: Boolean): EGLSurface {
        val target = EGL14.eglCreateWindowSurface(display, config, surface, intArrayOf(EGL14.EGL_NONE), 0)
        check(target != null && target != EGL14.EGL_NO_SURFACE) { "no EGL surface" }
        use(target)
        EGL14.eglSwapInterval(display, if (waits) 1 else 0)
        return target
    }

    fun drop(target: EGLSurface) {
        use()
        EGL14.eglDestroySurface(display, target)
    }

    /** A texture for a SurfaceTexture. */
    fun texture(): Int {
        use()
        val id = IntArray(1)
        GLES20.glGenTextures(1, id, 0)
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, id[0])
        for ((name, value) in listOf(GLES20.GL_TEXTURE_MIN_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_MAG_FILTER to GLES20.GL_LINEAR,
            GLES20.GL_TEXTURE_WRAP_S to GLES20.GL_CLAMP_TO_EDGE, GLES20.GL_TEXTURE_WRAP_T to GLES20.GL_CLAMP_TO_EDGE)) GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, name, value)
        return id[0]
    }
    fun drop(texture: Int) { use(); GLES20.glDeleteTextures(1, intArrayOf(texture), 0) }

    /** Draws the picture of `texture` over all of `target`. `matrix`: from the place on the target to the place in the texture. */
    fun draw(target: EGLSurface, width: Int, height: Int, texture: Int, matrix: FloatArray, timeNs: Long? = null): Boolean {
        if (!use(target)) return false
        GLES20.glViewport(0, 0, width, height)
        GLES20.glUseProgram(program)
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture)
        GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(program, "m"), 1, false, matrix, 0)
        val p = GLES20.glGetAttribLocation(program, "p")
        GLES20.glEnableVertexAttribArray(p)
        GLES20.glVertexAttribPointer(p, 2, GLES20.GL_FLOAT, false, 0, square)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
        if (timeNs != null) EGLExt.eglPresentationTimeANDROID(display, target, timeNs)
        return EGL14.eglSwapBuffers(display, target)
    }

    fun release() {
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        EGL14.eglDestroySurface(display, nothing)
        EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
    }
}

/**
 * The picture fills the target, and what is too much on two sides is cut off.
 * `picture`: the matrix of the SurfaceTexture. It gives a picture that is upright on a phone in its natural position, `width` x `height`.
 * `turns`: the screen is turned by so many quarters (Display.getRotation).
 */
internal fun fill(picture: FloatArray, width: Int, height: Int, turns: Int, toWidth: Int, toHeight: Int): FloatArray {
    val seen = if (turns % 2 == 0) width.toFloat() / height else height.toFloat() / width
    val shape = toWidth.toFloat() / toHeight
    val place = FloatArray(16)
    Matrix.setIdentityM(place, 0)
    Matrix.translateM(place, 0, .5f, .5f, 0f)
    Matrix.rotateM(place, 0, -90f * turns, 0f, 0f, 1f)
    Matrix.scaleM(place, 0, minOf(1f, shape / seen), minOf(1f, seen / shape), 1f)
    Matrix.translateM(place, 0, -.5f, -.5f, 0f)
    return FloatArray(16).also { Matrix.multiplyMM(it, 0, picture, 0, place, 0) }
}
