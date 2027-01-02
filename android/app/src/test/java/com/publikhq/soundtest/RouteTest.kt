package com.publikhq.soundtest

import android.bluetooth.BluetoothClass.Device
import android.media.AudioDeviceInfo
import org.junit.Assert.assertEquals
import org.junit.Test

/** Monitoring on a loudspeaker howls. Bluetooth headphones and loudspeakers have one type, and the class is not always there. */
class RouteTest {
    @Test
    fun aBluetoothSpeakerIsNoPairOfHeadphones() {
        val a2dp = AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
        for ((type, kind, speaker) in listOf(
            Triple(a2dp, Device.AUDIO_VIDEO_LOUDSPEAKER, true), Triple(a2dp, Device.AUDIO_VIDEO_PORTABLE_AUDIO, true), Triple(a2dp, Device.AUDIO_VIDEO_CAR_AUDIO, true),
            Triple(a2dp, Device.AUDIO_VIDEO_HEADPHONES, false), Triple(a2dp, Device.AUDIO_VIDEO_WEARABLE_HEADSET, false), Triple(a2dp, Device.AUDIO_VIDEO_HANDSFREE, false),
            Triple(a2dp, null, false), // the page asks the person
            Triple(AudioDeviceInfo.TYPE_BLE_SPEAKER, null, true), Triple(AudioDeviceInfo.TYPE_BLE_HEADSET, null, false), Triple(AudioDeviceInfo.TYPE_BLE_HEADSET, Device.AUDIO_VIDEO_LOUDSPEAKER, true),
            Triple(AudioDeviceInfo.TYPE_WIRED_HEADPHONES, null, false), Triple(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, null, false),
        )) assertEquals("type $type, class $kind", speaker, Route.isSpeaker(type, kind))
    }

    /** Without it the microphone sounds for 0.8 s in the next device, and up to 2.8 s with large blocks (the model of a phone in late_input.cpp, up to the end of `latency`). */
    @Test
    fun theMicrophoneIsSilentBeforeAnotherBluetoothDevicePlays() {
        val none = emptySet<Int>(); val buds = setOf(1); val box = setOf(2); val cable = setOf(3); val microphone = setOf(9)
        for ((name, off, now) in listOf(
            Triple("the headphones, then a loudspeaker", true, Route.hush(true, buds, box, box)), Triple("the loudspeaker comes, and the headphones stay", true, Route.hush(true, buds, buds + box, buds + box)),
            Triple("the headphones are gone", true, Route.hush(true, buds, none, none)), Triple("the cable is out", true, Route.hush(false, cable, none, none)),
            Triple("the cable, then Bluetooth", true, Route.hush(false, cable, box, cable + box)), Triple("the cable is out, and Bluetooth was there", true, Route.hush(false, cable + box, box, box)),
            Triple("the same headphones", false, Route.hush(true, buds, buds, buds)), Triple("a USB microphone beside them", false, Route.hush(true, buds, buds, buds + microphone)),
            Triple("the same cable", false, Route.hush(false, cable, none, cable)), Triple("another cable", false, Route.hush(false, cable, none, setOf(4))),
        )) assertEquals(name, off, now)
    }
}
