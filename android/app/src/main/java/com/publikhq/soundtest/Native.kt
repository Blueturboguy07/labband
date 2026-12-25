package com.publikhq.soundtest

/** The JNI layer in studio_jni.cpp. Text goes over as UTF-8 bytes. */
internal object Native {
    init { System.loadLibrary("studio") }

    @JvmStatic external fun create(dir: ByteArray): Long
    @JvmStatic external fun command(core: Long, json: ByteArray): ByteArray
    @JvmStatic external fun poll(core: Long): ByteArray
    /** Opens and starts the output, and the input with `mic`. Waits until they are steady. Returns null, or the reason of a failure. */
    @JvmStatic external fun open(core: Long, mic: Boolean): String?
    @JvmStatic external fun close()
    /** The callback count of the stream, or -1 when the stream is dead or closed. */
    @JvmStatic external fun health(): Long
    @JvmStatic external fun latency(): Double
    @JvmStatic external fun outputDevice(): Int
    @JvmStatic external fun describe(): ByteArray
}
