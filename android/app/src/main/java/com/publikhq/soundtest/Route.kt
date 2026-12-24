package com.publikhq.soundtest

import android.media.AudioDeviceInfo
import android.media.AudioManager

/** Where the sound goes. */
internal data class Route(val name: String, val headphones: Boolean, val bluetooth: Boolean) {
    companion object {
        private val bluetoothTypes = setOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_HEARING_AID,
            AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER,
        )
        private val usbTypes = setOf(AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE)
        private val wiredTypes = setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
        private val headphoneTypes = bluetoothTypes + usbTypes + wiredTypes

        /** The headsets that are connected now. A change of this set moves the sound. */
        fun headsets(audio: AudioManager): Set<Int> =
            audio.getDevices(AudioManager.GET_DEVICES_ALL).filter { it.type in headphoneTypes }.map { it.id }.toSet()

        /** `deviceId` is the device of the open stream, or 0 when the phone does not say. */
        fun now(audio: AudioManager, deviceId: Int): Route {
            val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            // Without an id: the order in which Android picks the media output.
            val device = outputs.firstOrNull { deviceId > 0 && it.id == deviceId }
                ?: listOf(bluetoothTypes - AudioDeviceInfo.TYPE_BLUETOOTH_SCO, usbTypes, wiredTypes)
                    .firstNotNullOfOrNull { types -> outputs.firstOrNull { it.type in types } }
                ?: outputs.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
            val type = device?.type ?: 0
            val port = when (type) {
                in bluetoothTypes -> "bluetooth"
                in usbTypes -> "usb"
                in wiredTypes -> "wired"
                AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
                else -> "output $type"
            }
            return Route("$port ${device?.productName ?: ""}".trim(), type in headphoneTypes, type in bluetoothTypes)
        }
    }
}
