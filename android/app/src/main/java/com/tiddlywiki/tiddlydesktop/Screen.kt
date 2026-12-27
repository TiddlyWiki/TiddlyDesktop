package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.SparseArray
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.FrameLayout

/** What all our screens share: a page that fills them, the space around it, and asking other apps for something. */
abstract class Screen : Activity() {
    lateinit var root: FrameLayout
    private val results = SparseArray<(Int, Intent?) -> Unit>()
    private var counter = 1

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        root = FrameLayout(this)
        root.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(i.left, i.top, i.right, i.bottom)
                WindowInsets.CONSUMED
            } else insets
        }
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { back() }
    }

    val night get() = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK == android.content.res.Configuration.UI_MODE_NIGHT_YES

    fun light(colour: Int) = Color.red(colour) * 299 + Color.green(colour) * 587 + Color.blue(colour) * 114 > 150000
    /** The colour of the page behind the clock and the navigation bar. */
    fun colour(colour: Int) {
        root.setBackgroundColor(colour)
        val light = light(colour)
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT < 35) { window.statusBarColor = if (light && Build.VERSION.SDK_INT < 26) Color.DKGRAY else colour; if (Build.VERSION.SDK_INT >= 26) window.navigationBarColor = colour }
        if (Build.VERSION.SDK_INT >= 30) {
            val both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (light) both else 0, both)
        } else if (Build.VERSION.SDK_INT >= 26) {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (light) View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR else 0
        }
    }

    fun show(page: Page, behind: Boolean = false) {
        page.context.baseContext = this
        (page.view.parent as? ViewGroup)?.removeView(page.view)
        page.view.alpha = if (behind) 0f else 1f
        root.addView(page.view, if (behind) 0 else root.childCount, FrameLayout.LayoutParams(-1, -1))
    }

    fun ask(intent: Intent, then: (Int, Intent?) -> Unit) {
        results.put(++counter, then)
        try { startActivityForResult(intent, counter) } catch (e: Exception) { results.remove(counter); throw e }
    }

    fun askPermission(name: String, then: () -> Unit) {
        results.put(++counter) { _, _ -> then() }
        requestPermissions(arrayOf(name), counter)
    }

    override fun onActivityResult(request: Int, result: Int, data: Intent?) { answered(request, result, data) }
    override fun onRequestPermissionsResult(request: Int, names: Array<String>, granted: IntArray) { answered(request, 0, null) }
    private fun answered(request: Int, result: Int, data: Intent?) {
        val then = results.get(request) ?: return
        results.remove(request)
        then(result, data)
    }

    /** Yes or no, by the keys of their texts, see Speech. Leaving it any other way is a no. */
    fun dialog(title: String?, text: String?, yes: String, no: String?, answer: (Boolean) -> Unit) {
        if (isFinishing) return answer(false)
        var said = false
        val builder = AlertDialog.Builder(this).setTitle(title).setMessage(text).setPositiveButton(say(yes)) { _, _ -> said = true }.setOnDismissListener { answer(said) }
        if (no != null) builder.setNegativeButton(say(no), null)
        builder.show().directed()
    }

    /** One of several answers, by the key of its text. Leaving it any other way is `otherwise`. */
    fun choice(title: String, text: String, first: String?, otherwise: String, last: String, answer: (String) -> Unit) {
        if (isFinishing) return answer(otherwise)
        var said = otherwise
        val builder = AlertDialog.Builder(this).setTitle(title).setMessage(text).setNegativeButton(say(otherwise), null).setNeutralButton(say(last)) { _, _ -> said = last }.setOnDismissListener { answer(said) }
        if (first != null) builder.setPositiveButton(say(first)) { _, _ -> said = first }
        builder.show().directed()
    }

    abstract fun back()
    @Deprecated("Before Android 13") override fun onBackPressed() { back() }

    override fun onStart() {
        super.onStart()
        window.directed()
        Shell.started(this)
    }
    override fun onResume() {
        super.onResume()
        Shell.front = this
    }
    override fun finish() {
        if (Shell.front === this) Shell.front = null
        super.finish()
    }
    override fun onStop() {
        super.onStop()
        Shell.stopped(this)
    }
}
