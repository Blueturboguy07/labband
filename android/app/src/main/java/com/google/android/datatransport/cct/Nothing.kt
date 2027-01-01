// See ../runtime/Nothing.kt
package com.google.android.datatransport.cct

import com.google.android.datatransport.Encoding
import com.google.android.datatransport.runtime.Destination

class CCTDestination private constructor() : Destination {
    fun getSupportedEncodings(): Set<Encoding> = emptySet()
    companion object { @JvmField val INSTANCE = CCTDestination() }
}
