package com.publikhq.soundtest

import android.graphics.Bitmap
import android.media.MediaFormat
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLUtils
import android.opengl.Matrix
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Draws the pictures of a camera or of a decoder on surfaces: the page and the encoder of a film. One thread uses it. */
internal class Gl {
    private companion object {
        const val RECORDABLE = 0x3142 // EGL_RECORDABLE_ANDROID
        const val VERTEX = "attribute vec2 p; uniform mat4 m; varying vec2 t; void main() { gl_Position = vec4(p * 2. - 1., 0., 1.); t = (m * vec4(p, 0., 1.)).xy; }"
        /** HLG and PQ (HDR) to BT.709: 203 nits is a white wall, and what is brighter gets a soft end. */
        const val NORMAL = """#extension GL_OES_EGL_image_external : require
            precision highp float; varying highp vec2 t; uniform samplerExternalOES s; uniform float pq;
            void main() {
                vec3 e = clamp(texture2D(s, t).rgb, 0., 1.); vec3 n;
                if (pq > .5) { vec3 p = pow(e, vec3(1. / 78.84375)); n = 10000. * pow(max(p - .8359375, 0.) / (18.8515625 - 18.6875 * p), vec3(1. / .1593017578)); }
                else { vec3 l = mix(e * e / 3., (exp((e - .55991073) / .17883277) + .28466892) / 12., step(.5, e)); n = 1000. * l * pow(max(dot(l, vec3(.2627, .6780, .0593)), .000001), .2); }
                vec3 c = max(mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187) * (n / 203.), 0.);
                float m = max(c.r, max(c.g, c.b));
                if (m > .6) c *= (.6 + .4 * (1. - exp((.6 - m) / .4))) / m;
                gl_FragColor = vec4(pow(c, vec3(1. / 2.2)), 1.);
            }"""
        const val SHEET = "precision mediump float; varying highp vec2 t; uniform sampler2D s; void main() { gl_FragColor = texture2D(s, t); }"
        /** The first line of a Bitmap is the top. */
        val DOWN = floatArrayOf(1f, 0f, 0f, 0f, 0f, -1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 1f)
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
    private val normal by lazy { program(NORMAL) }
    private val sheet by lazy { program(SHEET) }
    private val square = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(floatArrayOf(0f, 0f, 1f, 0f, 0f, 1f, 1f, 1f)); rewind() }

    init {
        use()
        program = program(FRAGMENT)
    }

    private fun program(fragment: String): Int {
        val program = GLES20.glCreateProgram()
        for ((kind, text) in listOf(GLES20.GL_VERTEX_SHADER to VERTEX, GLES20.GL_FRAGMENT_SHADER to fragment)) {
            val shader = GLES20.glCreateShader(kind)
            GLES20.glShaderSource(shader, text)
            GLES20.glCompileShader(shader)
            GLES20.glAttachShader(program, shader)
        }
        GLES20.glLinkProgram(program)
        val linked = IntArray(1)
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, linked, 0)
        check(linked[0] != 0) { "the shader does not link: ${GLES20.glGetProgramInfoLog(program)}" }
        return program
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
    fun texture(): Int = texture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES)
    fun texture(picture: Bitmap): Int = texture(GLES20.GL_TEXTURE_2D).also { GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, picture, 0) }
    private fun texture(kind: Int): Int {
        use()
        val id = IntArray(1)
        GLES20.glGenTextures(1, id, 0)
        GLES20.glBindTexture(kind, id[0])
        for ((name, value) in listOf(GLES20.GL_TEXTURE_MIN_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_MAG_FILTER to GLES20.GL_LINEAR,
            GLES20.GL_TEXTURE_WRAP_S to GLES20.GL_CLAMP_TO_EDGE, GLES20.GL_TEXTURE_WRAP_T to GLES20.GL_CLAMP_TO_EDGE)) GLES20.glTexParameteri(kind, name, value)
        return id[0]
    }
    fun drop(texture: Int) { use(); GLES20.glDeleteTextures(1, intArrayOf(texture), 0) }

    /** Draws the picture of `texture` over all of `target`. `matrix`: from the place on the target to the place in the texture.
     *  `light`: the color transfer of an HDR picture (MediaFormat), else 0. `sheet`: the texture of a Bitmap that lies over all of it. */
    fun draw(target: EGLSurface, width: Int, height: Int, texture: Int, matrix: FloatArray, timeNs: Long? = null, light: Int = 0, sheet: Int? = null): Boolean {
        if (!use(target)) return false
        GLES20.glViewport(0, 0, width, height)
        val pq = light == MediaFormat.COLOR_TRANSFER_ST2084
        if (pq || light == MediaFormat.COLOR_TRANSFER_HLG) {
            GLES20.glUseProgram(normal)
            GLES20.glUniform1f(GLES20.glGetUniformLocation(normal, "pq"), if (pq) 1f else 0f)
            paint(normal, GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture, matrix)
        } else paint(program, GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture, matrix)
        if (sheet != null) {
            // A Bitmap has its colors already multiplied by alpha.
            GLES20.glEnable(GLES20.GL_BLEND)
            GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA)
            paint(this.sheet, GLES20.GL_TEXTURE_2D, sheet, DOWN)
            GLES20.glDisable(GLES20.GL_BLEND)
        }
        if (timeNs != null) EGLExt.eglPresentationTimeANDROID(display, target, timeNs)
        return EGL14.eglSwapBuffers(display, target)
    }

    private fun paint(program: Int, kind: Int, texture: Int, matrix: FloatArray) {
        GLES20.glUseProgram(program)
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(kind, texture)
        GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(program, "m"), 1, false, matrix, 0)
        val p = GLES20.glGetAttribLocation(program, "p")
        GLES20.glEnableVertexAttribArray(p)
        GLES20.glVertexAttribPointer(p, 2, GLES20.GL_FLOAT, false, 0, square)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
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
