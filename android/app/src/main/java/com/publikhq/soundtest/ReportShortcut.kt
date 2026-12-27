package com.publikhq.soundtest

import android.app.Activity
import android.os.Bundle

/** "Report a Bug" in the menu of the app's icon. It can come before the web page is there. Main thread only. */
internal object IconMenu {
    private var waiting = false
    var open: (() -> Unit)? = null
        set(value) {
            field = value
            if (value != null && waiting) { waiting = false; value() }
        }
    /** Closes the sign-in page: it lies over the web page. */
    var clear: (() -> Unit)? = null

    fun report() {
        clear?.invoke()
        open?.invoke() ?: run { waiting = true }
    }
}

/**
 * The menu of the icon goes to this activity without a window. It tells the web page and shows the app as it is.
 * It cannot go to MainActivity: Android first closes every activity in the task of a static shortcut, and with it the open song.
 */
class ReportShortcut : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        IconMenu.report()
        startActivity(packageManager.getLaunchIntentForPackage(packageName))
        finish()
    }
}
