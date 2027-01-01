// See com/google/android/datatransport/runtime/Nothing.kt. This part gave its reports to the Google Play services of the phone.
@file:Suppress("UNUSED_PARAMETER")
package com.google.android.gms.common.internal

import android.content.Context
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks

class MethodInvocation(method: Int, status: Int, reason: Int, start: Long, end: Long, calling: String?, entry: String?, service: Int, latency: Int)
class TelemetryData(version: Int, list: List<MethodInvocation>?)
interface TelemetryLoggingClient { fun log(data: TelemetryData): Task<Void> }
class TelemetryLoggingOptions {
    class Builder {
        fun setApi(api: String?) = this
        fun build() = TelemetryLoggingOptions()
    }
    companion object { @JvmStatic fun builder() = Builder() }
}
class TelemetryLogging {
    companion object {
        private val none = object : TelemetryLoggingClient { override fun log(data: TelemetryData): Task<Void> = Tasks.forResult(null) }
        @JvmStatic fun getClient(context: Context, options: TelemetryLoggingOptions): TelemetryLoggingClient = none
    }
}
