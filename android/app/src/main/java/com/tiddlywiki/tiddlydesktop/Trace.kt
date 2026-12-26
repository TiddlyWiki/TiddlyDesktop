package com.tiddlywiki.tiddlydesktop

import android.os.Process
import android.os.SystemClock
import android.util.Log

/** A timeline of the start, in milliseconds since Android created the process. See `adb logcat -s TDTRACE`. */
object Trace {
    fun mark(name: String) { Log.i("TDTRACE", (if (android.os.Build.VERSION.SDK_INT >= 24) SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime() else 0).toString() + " " + name) }
}
