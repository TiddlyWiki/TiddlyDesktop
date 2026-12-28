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
import android.view.WindowManager.LayoutParams
import android.widget.FrameLayout

/** What all our screens share: a page that fills them, the space around it, and asking other apps for something. */
abstract class Screen : Activity() {
    lateinit var root: FrameLayout
    private val results = SparseArray<(Int, Intent?) -> Unit>()
    private var counter = 1

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        root = FrameLayout(this)
        root.setOnApplyWindowInsetsListener { view, insets -> space(view, insets) }
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { goBack() }
    }

    /**
     * The space around the page. When it has the whole screen, it goes up to the edge, beside the camera, where the clock was. Not in
     * landscape: there the camera would cover the beginning of some lines, and no scrolling would bring them out.
     */
    @Suppress("DEPRECATION")
    private fun space(view: View, insets: WindowInsets): WindowInsets {
        if (Build.VERSION.SDK_INT >= 30) {
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
            val camera = insets.getInsets(WindowInsets.Type.displayCutout())
            view.setPadding(maxOf(bars.left, camera.left), if (hidden) bars.top else maxOf(bars.top, camera.top), maxOf(bars.right, camera.right), if (hidden) bars.bottom else maxOf(bars.bottom, camera.bottom))
            return WindowInsets.CONSUMED
        }
        // Before Android 11, the system leaves the space for the bars itself, and with it that for the camera and the keyboard
        if (Build.VERSION.SDK_INT >= 28 && hidden) view.setPadding(insets.displayCutout?.safeInsetLeft ?: 0, 0, insets.displayCutout?.safeInsetRight ?: 0, insets.systemWindowInsetBottom) else view.setPadding(0, 0, 0, 0)
        return insets
    }
    private val hidden get() = wide || alone != null

    /** The whole screen for the page, without the clock and the navigation bar. These come back for a moment when somebody swipes in from the edge. */
    var wide = false
        set(value) { if (field != value) { field = value; bars() } }
    /** What a page shows without the rest of it, such as a video, and what tells the page that this is over. */
    private var alone: Pair<View, () -> Unit>? = null
    private var look = 0
    private var ground = 0

    fun showAlone(view: View, end: () -> Unit) {
        hideAlone()
        alone = view to end
        root.setBackgroundColor(Color.BLACK)
        root.addView(view, FrameLayout.LayoutParams(-1, -1))
        view.requestFocus()
        bars()
    }
    fun hideAlone() {
        root.removeView((alone ?: return).first)
        alone = null
        root.setBackgroundColor(ground)
        bars()
    }

    /** Before Android 15, the system draws a colour behind the bars. When they are away, it would still cover the page beside the camera. */
    @Suppress("DEPRECATION")
    private fun behind() {
        if (Build.VERSION.SDK_INT >= 35) return
        window.statusBarColor = if (hidden) Color.TRANSPARENT else if (light(ground) && Build.VERSION.SDK_INT < 26) Color.DKGRAY else ground
        if (Build.VERSION.SDK_INT >= 26) window.navigationBarColor = if (hidden) Color.TRANSPARENT else ground
    }

    @Suppress("DEPRECATION")
    private fun bars() {
        behind()
        if (Build.VERSION.SDK_INT >= 28) {
            // Without this, Android leaves a strip beside the camera empty
            val mode = if (!hidden) LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT else if (Build.VERSION.SDK_INT >= 30) LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            if (window.attributes.layoutInDisplayCutoutMode != mode) {
                window.attributes = window.attributes.also { it.layoutInDisplayCutoutMode = mode }
                if (Build.VERSION.SDK_INT in 30..34) window.setDecorFitsSystemWindows(!hidden)
                root.requestApplyInsets()
            }
        }
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.let {
            it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (hidden) it.hide(WindowInsets.Type.systemBars()) else it.show(WindowInsets.Type.systemBars())
        } else window.decorView.systemUiVisibility = look or if (hidden) View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or (if (Build.VERSION.SDK_INT >= 28) View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN else 0) else 0
    }
    // A keyboard or a dialog may have brought the bars back
    override fun onWindowFocusChanged(has: Boolean) {
        super.onWindowFocusChanged(has)
        if (has && hidden) bars()
    }

    val night get() = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK == android.content.res.Configuration.UI_MODE_NIGHT_YES

    fun light(colour: Int) = Color.red(colour) * 299 + Color.green(colour) * 587 + Color.blue(colour) * 114 > 150000
    /** The colour of the page behind the clock and the navigation bar. */
    fun colour(colour: Int) {
        ground = colour
        if (alone == null) root.setBackgroundColor(colour)
        val light = light(colour)
        behind()
        if (Build.VERSION.SDK_INT >= 30) {
            val both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (light) both else 0, both)
        } else if (Build.VERSION.SDK_INT >= 26) {
            @Suppress("DEPRECATION")
            look = if (light) View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR else 0
            bars()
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

    fun askPermission(vararg names: String, then: () -> Unit) {
        results.put(++counter) { _, _ -> then() }
        requestPermissions(arrayOf(*names), counter)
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
    private fun goBack() { alone?.second?.invoke() ?: back() }
    @Deprecated("Before Android 13") override fun onBackPressed() { goBack() }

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
