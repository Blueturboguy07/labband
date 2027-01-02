package com.publikhq.soundtest

import android.annotation.SuppressLint
import android.bluetooth.BluetoothClass.Device
import android.bluetooth.BluetoothManager
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build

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

/** Where the sound goes. `speaker`: Bluetooth, and Android says that it is a loudspeaker. `port` names one device, and it stays in the memory. */
internal data class Route(val name: String, val headphones: Boolean, val bluetooth: Boolean, val speaker: Boolean, val port: String) {
    companion object {
        private val bluetoothTypes = setOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_HEARING_AID,
            AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER,
        )
        /** SCO is only for calls. */
        private val musicTypes = bluetoothTypes - AudioDeviceInfo.TYPE_BLUETOOTH_SCO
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

        /** The Bluetooth devices that play music and are connected now. */
        fun radio(audio: AudioManager): IntArray = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { it.type in musicTypes }.map { it.id }.toIntArray()

        /**
         * A new stream plays for 1 to 4 s before the core hears of its device (Studio.kt, `sendRoute`). The yes of the person is for one Bluetooth device, and the next
         * one can be a loudspeaker. True = switch the monitoring off before that stream. `told`: the devices at the last report, with `bluetooth` only those of `radio`.
         * From cable to cable it stays on.
         */
        fun hush(bluetooth: Boolean, told: Set<Int>, radio: Set<Int>, headsets: Set<Int>) =
            headsets.isEmpty() || (bluetooth || radio.isNotEmpty()) && (if (bluetooth) radio else headsets) != told

        /** The classes that stand in a room or in a car. A "hands-free" can be both, so it is not here. */
        private val loud = setOf(Device.AUDIO_VIDEO_LOUDSPEAKER, Device.AUDIO_VIDEO_PORTABLE_AUDIO, Device.AUDIO_VIDEO_CAR_AUDIO, Device.AUDIO_VIDEO_HIFI_AUDIO,
            Device.AUDIO_VIDEO_SET_TOP_BOX, Device.AUDIO_VIDEO_VIDEO_DISPLAY_AND_LOUDSPEAKER)
        /** `kind`: the class of the Bluetooth device, or null when Android does not tell it. */
        fun isSpeaker(type: Int, kind: Int?) = type == AudioDeviceInfo.TYPE_BLE_SPEAKER || type in bluetoothTypes && kind in loud

        /** Headphones and loudspeakers have the same type (A2DP), only the class tells more. Up to Android 11 each app can read it. From 12 on only an app with the
         *  right for nearby devices, and LabBand has it when the person once connected a Bluetooth keyboard (Midi.kt). Nobody is asked for it here. */
        @SuppressLint("MissingPermission")
        private fun kind(context: Context, d: AudioDeviceInfo): Int? = runCatching {
            val radio = context.getSystemService(BluetoothManager::class.java).adapter
            (if (Build.VERSION.SDK_INT >= 28) radio.getRemoteDevice(d.address) else radio.bondedDevices.first { it.name == d.productName.toString() }).bluetoothClass.deviceClass
        }.getOrNull()

        /** `deviceId` is the device of the open stream, or 0 when the phone does not say. */
        fun now(context: Context, audio: AudioManager, deviceId: Int): Route {
            val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            // Without an id: the order in which Android picks the media output.
            val device = outputs.firstOrNull { deviceId > 0 && it.id == deviceId }
                ?: listOf(musicTypes, usbTypes, wiredTypes)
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
            val name = "$port ${device?.productName ?: ""}".trim()
            // A device without a name has the name of the phone. Each Android tells the end of the address, with and without the right for nearby devices.
            return Route(name, type in headphoneTypes, type in bluetoothTypes, device != null && isSpeaker(type, if (type in bluetoothTypes) kind(context, device) else null),
                if (device != null && Build.VERSION.SDK_INT >= 28) "$name ${device.address.takeLast(5)}" else name)
        }
    }
}
