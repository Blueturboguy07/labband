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
}
