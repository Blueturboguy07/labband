package com.publikhq.soundtest

import android.media.AudioDeviceInfo
import android.media.AudioManager

/** A microphone of the phone. The number of a device changes each time it comes back, so `key` names it. `channels`: more than 1 = a box with more sockets. */
internal data class Input(val key: String, val name: String, val kind: String, val id: Int, val channels: Int) {
    /** The phone itself: nobody chooses between its microphones, only between mono and stereo. */
    val phone get() = kind == "Built–in"
    companion object {
        /** A Bluetooth microphone is not here: it works only in the mode for calls, and there the music sounds like a telephone. */
        private val kinds = mapOf(
            AudioDeviceInfo.TYPE_BUILTIN_MIC to "Built–in", AudioDeviceInfo.TYPE_WIRED_HEADSET to "Wired Headset",
            AudioDeviceInfo.TYPE_USB_HEADSET to "USB Headset", AudioDeviceInfo.TYPE_USB_DEVICE to "USB", AudioDeviceInfo.TYPE_USB_ACCESSORY to "USB",
            AudioDeviceInfo.TYPE_LINE_ANALOG to "Line In", AudioDeviceInfo.TYPE_DOCK to "Dock",
        )

        /** The microphone of a headset is one voice, also when Android gives it two channels. The phone can have a left and a right side. */
        private fun channels(d: AudioDeviceInfo) = if (d.type == AudioDeviceInfo.TYPE_WIRED_HEADSET) 1 else if (d.type == AudioDeviceInfo.TYPE_BUILTIN_MIC) (if (2 in d.channelCounts) 2 else 1) else (d.channelCounts.maxOrNull() ?: 1).coerceIn(1, 8)

        /** Many phones have two or three microphones with one name. The first is the main one. */
        fun all(audio: AudioManager): List<Input> = audio.getDevices(AudioManager.GET_DEVICES_INPUTS)
            .mapNotNull { d -> kinds[d.type]?.let { Input("${d.type} ${d.productName}", d.productName.toString(), it, d.id, channels(d)) } }
            .distinctBy { it.key }.sortedBy { it.kind != "Built–in" }
    }
}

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

        /** Name and kind of a device, for a bug report. The name of a Bluetooth headset can hold the name of its owner, so it stays out. */
        fun label(d: AudioDeviceInfo): String = when (d.type) {
            in bluetoothTypes -> "bluetooth (${d.type})"
            else -> "${d.productName} (${if (d.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) "speaker" else if (d.type in wiredTypes) "wired" else if (d.type in usbTypes) "usb" else if (d.type == AudioDeviceInfo.TYPE_BUILTIN_MIC) "built-in" else "type ${d.type}"})"
        }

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
