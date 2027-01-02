package com.publikhq.soundtest

/** The JNI layer in studio_jni.cpp. Text goes over as UTF-8 bytes. */
internal object Native {
    init { System.loadLibrary("studio") }

    @JvmStatic external fun create(dir: ByteArray): Long
    @JvmStatic external fun command(core: Long, json: ByteArray): ByteArray
    /** A finger on a pad: from any thread, without waiting. False = not taken. */
    @JvmStatic external fun touch(core: Long, track: ByteArray, note: Int, vel: Float): Boolean
    @JvmStatic external fun poll(core: Long): ByteArray
    /**
     * Opens and starts the output, and the input with `mic`. Waits until they are steady. Returns null, or the reason of a failure.
     * `way`: 0 = low latency, 1 = the plain mixer with large buffers, 2 = the same without AAudio, 3 = low latency, but shared.
     * `input`: the number of the microphone, or 0 when the phone decides.
     * `channels`: 1, or more for a box when the core hears another `channel` than the first one: 2, 3 …, or 0 = 1 + 2 (input_channel.h).
     */
    @JvmStatic external fun open(core: Long, mic: Boolean, way: Int, input: Int, channels: Int, channel: Int): String?
    /** The Bluetooth devices that are connected, for the next [open]: there the microphone gets a larger cushion. */
    @JvmStatic external fun radio(devices: IntArray)
    @JvmStatic external fun close()
    /** Like [close], and the song goes on in the next stream: it goes down to silence and waits at that place, and comes up in the next one. `rest`: that one plays behind another app. */
    @JvmStatic external fun soft(rest: Boolean)
    /** The callback count of the stream, or -1 when the stream is dead or closed. */
    @JvmStatic external fun health(): Long
    @JvmStatic external fun latency(): Double
    /** The part of the last [latency] that the app makes itself, or -1. It does not trust what the output reports. */
    @JvmStatic external fun ownLatency(): Double
    /** The part of [latency] from the core to the loudspeaker. */
    @JvmStatic external fun playLatency(): Double
    /** 1: the delay is not the same as at the last [latency]. 2: the sound breaks again and again on this way. 3: both. */
    @JvmStatic external fun news(): Int
    @JvmStatic external fun outputDevice(): Int
    /** A take runs: the output buffer keeps its size, and late input makes no hole. */
    @JvmStatic external fun taking(on: Boolean)
    @JvmStatic external fun describe(): ByteArray
}
