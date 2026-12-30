package com.publikhq.soundtest

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.companion.AssociationRequest
import android.companion.BluetoothLeDeviceFilter
import android.companion.CompanionDeviceManager
import android.content.Context
import android.content.IntentSender
import android.content.pm.PackageManager
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.util.Log
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.IntentCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/** All MIDI keyboards of the phone (USB, Bluetooth, other apps). It gives their bytes as they come: web/midi-in.ts reads them. Main thread only, but `onSend`. */
internal class Keyboards(private val context: Context, private val listener: Listener) {
    /** `id`: the keyboard and its plug, "12/0". `at`: the clock of the phone in ms when the bytes came. */
    class Part(val id: String, val at: Long, val bytes: ByteArray)
    /** Main thread. */
    interface Listener { fun bytes(parts: List<Part>); fun changed() }

    // null: this phone knows no MIDI.
    private val midi = if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_MIDI)) context.getSystemService(MidiManager::class.java) else null
    private val main = Handler(Looper.getMainLooper())
    private val open = LinkedHashMap<Int, MidiDevice?>()
    private val names = HashMap<Int, String>()
    /** The plugs send on after their keyboard is closed, so each one needs its own `close`. */
    private val plugs = HashMap<Int, List<MidiOutputPort>>()
    /** The connection of a Bluetooth keyboard ends when nobody holds it. */
    private val radio = HashMap<String, MidiDevice>()
    val list get() = open.filterValues { it != null }.keys.map { it.toString() to (names[it] ?: "MIDI") }

    private val watcher = object : MidiManager.DeviceCallback() {
        override fun onDeviceAdded(info: MidiDeviceInfo) = connect(info)
        override fun onDeviceRemoved(info: MidiDeviceInfo) = leave(info.id)
    }

    @Suppress("DEPRECATION") // The new list of Android 13 has the same keyboards.
    fun start() {
        midi?.registerDeviceCallback(watcher, main)
        midi?.devices?.forEach(::connect)
    }
    fun stop() {
        midi?.unregisterDeviceCallback(watcher)
        (plugs.values.flatten() + open.values + radio.values).forEach { runCatching { it?.close() } }
        plugs.clear(); open.clear(); radio.clear()
    }

    private fun connect(info: MidiDeviceInfo) {
        // The "output" of a keyboard is what it sends.
        if (info.outputPortCount == 0 || info.id in open) return
        open[info.id] = null
        names[info.id] = name(info)
        midi?.openDevice(info, { device ->
            if (device == null) { open.remove(info.id); return@openDevice }
            // It went away in the meantime.
            if (info.id !in open) { runCatching { device.close() }; return@openDevice }
            open[info.id] = device
            plugs[info.id] = (0 until info.outputPortCount).mapNotNull { port -> device.openOutputPort(port)?.apply { connect(Ear("${info.id}/$port")) } }
            listener.changed()
        }, main)
    }
    private fun leave(id: Int) {
        if (id !in open) return
        val device = open.remove(id)
        for (x in plugs.remove(id).orEmpty() + device) runCatching { x?.close() }
        names.remove(id)
        listener.changed()
    }
    private fun name(info: MidiDeviceInfo): String {
        val p = info.properties
        return p.getString(MidiDeviceInfo.PROPERTY_NAME)?.takeIf { it.isNotBlank() } ?: p.getString(MidiDeviceInfo.PROPERTY_PRODUCT)?.takeIf { it.isNotBlank() } ?: "MIDI"
    }

    /** The parts that wait for the main thread. While it is busy, they go together. */
    private val waiting = ArrayList<Part>()
    private inner class Ear(private val id: String) : MidiReceiver() {
        override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
            val ago = if (timestamp > 0) ((System.nanoTime() - timestamp) / 1_000_000).coerceIn(0, 500) else 0
            val part = Part(id, System.currentTimeMillis() - ago, msg.copyOfRange(offset, offset + count))
            val first = synchronized(waiting) { waiting.add(part); waiting.size == 1 }
            if (first) main.post { val parts = synchronized(waiting) { waiting.toList().also { waiting.clear() } }; listener.bytes(parts) }
        }
    }

    /** A Bluetooth keyboard gets into the list of Android only when an app connects it. */
    fun connect(keyboard: BluetoothDevice, done: (Boolean) -> Unit = {}) {
        val midi = midi ?: return done(false)
        if (keyboard.address in radio) return done(true)
        runCatching { midi.openBluetoothDevice(keyboard, { device -> if (device != null) { radio.put(keyboard.address, device)?.close() }; done(device != null) }, main) }
            .onFailure { Log.w("Keyboards", "bluetooth", it); done(false) }
    }
}

/** The plugin `Midi` of contracts/CONNECTOR.md. */
@CapacitorPlugin(name = "Midi", permissions = [Permission(strings = [Manifest.permission.BLUETOOTH_CONNECT], alias = "nearby")])
internal class MidiPlugin : Plugin(), Keyboards.Listener {
    private val keyboards by lazy { Keyboards(context, this) }
    private var started = false
    private lateinit var chooser: ActivityResultLauncher<IntentSenderRequest>
    private var asked: PluginCall? = null
    /** The Bluetooth keyboards that the person chose. */
    private val saved by lazy { context.getSharedPreferences("midi", Context.MODE_PRIVATE) }

    override fun load() { chooser = activity.registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { answer ->
        val call = asked; asked = null
        val found = if (answer.resultCode == Activity.RESULT_OK) answer.data?.let(::chosen) else null
        if (found == null) { call?.resolve(JSObject().put("found", false)); return@registerForActivityResult }
        saved.edit().putStringSet("radio", saved.getStringSet("radio", emptySet()).orEmpty() + found.address).apply()
        keyboards.connect(found) { ok -> call?.resolve(JSObject().put("found", ok)) }
    } }
    override fun handleOnDestroy() { if (started) keyboards.stop() }

    override fun bytes(parts: List<Keyboards.Part>) {
        val list = JSArray()
        for (p in parts) { val b = JSArray(); for (x in p.bytes) b.put(x.toInt() and 255); list.put(JSObject().put("id", p.id).put("at", p.at).put("bytes", b)) }
        notifyListeners("bytes", JSObject().put("list", list))
    }
    override fun changed() = notifyListeners("keyboards", names(), true)
    private fun names(): JSObject { val list = JSArray(); for ((id, name) in keyboards.list) list.put(JSObject().put("id", id).put("name", name)); return JSObject().put("list", list) }

    @PluginMethod
    fun open(call: PluginCall) = bridge.executeOnMainThread {
        if (!started) { started = true; keyboards.start(); again() }
        call.resolve(names())
    }

    private val adapter get() = context.getSystemService(BluetoothManager::class.java)?.adapter
    private val nearby get() = Build.VERSION.SDK_INT < 31 || getPermissionState("nearby") == PermissionState.GRANTED
    /** The keyboards from the last time. One that is off comes when it is on at the next start. */
    @SuppressLint("MissingPermission")
    private fun again() {
        val adapter = adapter ?: return
        if (nearby) runCatching { if (adapter.isEnabled) saved.getStringSet("radio", emptySet()).orEmpty().forEach { keyboards.connect(adapter.getRemoteDevice(it)) } }
    }

    /** Android shows its own list of the Bluetooth keyboards that are near. So LabBand needs no permission for the place of the phone. */
    @PluginMethod
    fun bluetooth(call: PluginCall) { if (nearby) look(call) else requestPermissionForAlias("nearby", call, "nearbyAnswer") }
    @PermissionCallback
    private fun nearbyAnswer(call: PluginCall) { if (nearby) look(call) else call.reject("bluetooth_denied", "bluetooth_denied") }

    @Suppress("DEPRECATION") // `onAssociationPending` is only for Android 13 and later; it calls this one too.
    private fun look(call: PluginCall) = bridge.executeOnMainThread {
        val manager = if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_COMPANION_DEVICE_SETUP)) context.getSystemService(CompanionDeviceManager::class.java) else null
        val on = runCatching { adapter?.isEnabled == true }.getOrDefault(false)
        if (manager == null || !on || asked != null) return@executeOnMainThread call.reject("bluetooth_off", "bluetooth_off")
        asked = call
        val filter = BluetoothLeDeviceFilter.Builder().setScanFilter(ScanFilter.Builder().setServiceUuid(SERVICE).build()).build()
        val no = { asked = null; call.resolve(JSObject().put("found", false)) }
        runCatching {
            manager.associate(AssociationRequest.Builder().addDeviceFilter(filter).build(), object : CompanionDeviceManager.Callback() {
                @Deprecated("Deprecated in Java") override fun onDeviceFound(sender: IntentSender) = chooser.launch(IntentSenderRequest.Builder(sender).build())
                override fun onFailure(error: CharSequence?) = no()
            }, null)
        }.onFailure { Log.w("Keyboards", "list", it); no() }
    }
    private fun chosen(data: android.content.Intent): BluetoothDevice? =
        runCatching { IntentCompat.getParcelableExtra(data, CompanionDeviceManager.EXTRA_DEVICE, ScanResult::class.java)?.device }.getOrNull()
            ?: runCatching { IntentCompat.getParcelableExtra(data, CompanionDeviceManager.EXTRA_DEVICE, BluetoothDevice::class.java) }.getOrNull()

    /** All Bluetooth keyboards have this service. */
    private companion object { val SERVICE: ParcelUuid = ParcelUuid.fromString("03B80E5A-EDE8-4B33-A751-6CE34EC4C700") }
}
