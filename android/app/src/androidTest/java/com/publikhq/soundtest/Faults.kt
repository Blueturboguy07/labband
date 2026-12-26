package com.publikhq.soundtest

/** Makes the sound of the phone bad. The other half is in studio_jni.cpp and exists only in a debug build. */
internal object Faults {
    /** The microphone gives nothing on the first `deaf` ways, and each 25th block comes `stall` ms late. The next stream starts with `bursts` in its buffer. */
    @JvmStatic external fun set(deaf: Int, stall: Int, bursts: Int)
    fun none() = set(0, 0, 2)
}
