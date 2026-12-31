// ML Kit reports to Google how often it runs and on which phone. LabBand sends nothing: build.gradle leaves out the three modules that send,
// and the classes in com/google/android here take their places. They drop every report.
package com.google.android.datatransport.runtime

import android.content.Context
import com.google.android.datatransport.Encoding
import com.google.android.datatransport.Event
import com.google.android.datatransport.Transformer
import com.google.android.datatransport.Transport
import com.google.android.datatransport.TransportFactory
import com.google.android.datatransport.TransportScheduleCallback

interface Destination

class TransportRuntime private constructor() : TransportFactory {
    fun newFactory(@Suppress("UNUSED_PARAMETER") to: Destination): TransportFactory = this
    @Deprecated("The interface has it")
    override fun <T> getTransport(name: String, type: Class<T>, transformer: Transformer<T, ByteArray>): Transport<T> = Drop()
    override fun <T> getTransport(name: String, type: Class<T>, encoding: Encoding, transformer: Transformer<T, ByteArray>): Transport<T> = Drop()

    private class Drop<T> : Transport<T> {
        override fun send(event: Event<T>) {}
        override fun schedule(event: Event<T>, callback: TransportScheduleCallback) = callback.onSchedule(null)
    }
    companion object {
        private val one = TransportRuntime()
        @JvmStatic fun initialize(@Suppress("UNUSED_PARAMETER") context: Context) {}
        @JvmStatic fun getInstance() = one
    }
}
