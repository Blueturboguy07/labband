package com.publikhq.soundtest

/** Makes the sound of the phone bad. The other half is in studio_jni.cpp and exists only in a debug build. */
internal object Faults {
    init { Native.health() } // loads the library, also when the page is too old to start the sound
    /** The microphone gives nothing on the first `deaf` ways, and each 25th block comes `stall` ms late. The next stream starts with `bursts` in its buffer. */
    @JvmStatic external fun set(deaf: Int, stall: Int, bursts: Int)
    /** For 10 of 50 blocks the newest `hold` frames of the microphone are not there yet. With `gaps`, the fast way has a gap for each block. */
    @JvmStatic external fun late(hold: Int, gaps: Boolean)
    /** The microphone gives only zeros on the first `ways` ways. */
    @JvmStatic external fun mute(ways: Int)
    /** On the first `ways` ways Android asks for `blocks` blocks of sound and then for no more, without an error. */
    @JvmStatic external fun end(ways: Int, blocks: Int)
    /** The stream says that it plays on this device. 0 = the real one. */
    @JvmStatic external fun output(device: Int)
    fun none() { set(0, 0, 2); late(0, false); mute(0); end(0, 0); output(0) }
}
