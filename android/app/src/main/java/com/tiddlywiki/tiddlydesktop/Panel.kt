package com.tiddlywiki.tiddlydesktop

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Context
import android.graphics.Color
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray

/** Notices when a page that is at its top, or almost, is pulled down further. */
@SuppressLint("ViewConstructor")
class PageView(context: Context) : WebView(context) {
    var onPulled: () -> Unit = {}
    private val dp = resources.displayMetrics.density
    /** Where the finger has to get to, or -1 */
    private var goal = -1f
    private var over = false

    override fun onOverScrolled(x: Int, y: Int, clampedX: Boolean, clampedY: Boolean) {
        super.onOverScrolled(x, y, clampedX, clampedY)
        // The page could not scroll any further, and nothing in it wanted the movement for itself
        if (clampedY && y == 0) over = true
    }
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> { goal = if (scrollY < 48 * dp) event.y + scrollY + 90 * dp else -1f; over = false }
            MotionEvent.ACTION_POINTER_DOWN -> goal = -1f
            MotionEvent.ACTION_MOVE -> if (goal >= 0 && over && event.y > goal) {
                goal = -1f
                performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                onPulled()
            }
        }
        return super.onTouchEvent(event)
    }
}

/** How large the text of each wiki is, in percent of what Android is set to. */
object Sizes {
    val STEPS = listOf(50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300)
    private val file get() = Shell.app.getSharedPreferences("sizes", 0)
    fun of(wiki: Wiki) = file.getInt(wiki.url, 100)
    fun apply(page: Page) {
        val wiki = page.wiki ?: return
        page.view.settings.textZoom = Math.round(of(wiki) * Shell.app.resources.configuration.fontScale)
    }
    /** step: 1 larger, -1 smaller, 0 as it was made. Returns the new size. */
    fun change(page: Page, step: Int): Int {
        val wiki = page.wiki ?: return 100
        val now = of(wiki)
        val next = when { step > 0 -> STEPS.find { it > now } ?: now; step < 0 -> STEPS.findLast { it < now } ?: now; else -> 100 }
        file.edit().apply { if (next == 100) remove(wiki.url) else putInt(wiki.url, next) }.apply()
        Shell.pagesOf(wiki).forEach { apply(it) }
        return next
    }
}

/** What a pull at the top of a wiki brings: finding text in it, its size, and links to it. */
class Panel(private val screen: WikiActivity, private val page: Page) {
    private val dp = screen.resources.displayMetrics.density
    private val ink = if (screen.night) 0xffe6edf3.toInt() else 0xff1f2328.toInt()
    private val muted = if (screen.night) 0xff9aa4af.toInt() else 0xff656d76.toInt()
    private val paper = if (screen.night) 0xff22272e.toInt() else Color.WHITE
    private val line = if (screen.night) 0xff444c56.toInt() else 0xffd0d7de.toInt()
    private val count = label("", muted)
    private val size = label("", ink)
    private val field = EditText(screen)
    private val steps = ArrayList<View>()
    private val view = LinearLayout(screen)
    /** Was somebody writing in the wiki when the panel came? */
    private var writing = false
    val shown get() = view.parent != null

    private fun px(n: Int) = (n * dp).toInt()
    private fun label(text: String, colour: Int) = TextView(screen).also { it.text = text; it.setTextColor(colour); it.textSize = 14f; it.gravity = Gravity.CENTER; it.setPadding(px(8), 0, px(8), 0) }
    private fun touchable(view: View, borderless: Boolean, what: () -> Unit) {
        val out = android.util.TypedValue()
        screen.theme.resolveAttribute(if (borderless) android.R.attr.selectableItemBackgroundBorderless else android.R.attr.selectableItemBackground, out, true)
        view.setBackgroundResource(out.resourceId)
        view.setOnClickListener { what() }
    }
    private fun icon(drawable: Int, name: Int, what: () -> Unit) = ImageButton(screen).also {
        it.setImageResource(drawable)
        it.setColorFilter(ink)
        it.contentDescription = screen.getString(name)
        touchable(it, true, what)
    }
    private fun button(text: Int, name: Int = text, what: () -> Unit) = label(screen.getString(text), ink).also {
        it.contentDescription = screen.getString(name)
        it.minimumWidth = px(48)
        touchable(it, false, what)
    }
    private fun row(vararg parts: Pair<View, Int>) = LinearLayout(screen).also { row ->
        row.gravity = Gravity.CENTER_VERTICAL
        row.setPadding(px(6), 0, px(6), 0)
        // width in dp, 0 takes what is left, -1 what it needs
        for ((part, width) in parts) row.addView(part, LinearLayout.LayoutParams(if (width > 0) px(width) else if (width == 0) 0 else -2, px(48), if (width == 0) 1f else 0f))
    }

    init {
        field.hint = screen.getString(R.string.find)
        field.setTextColor(ink)
        field.setHintTextColor(muted)
        field.textSize = 16f
        field.background = null
        field.setPadding(px(10), 0, px(6), 0)
        field.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        field.imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_EXTRACT_UI
        field.setOnEditorActionListener { _, _, event -> if (event == null || event.action == android.view.KeyEvent.ACTION_DOWN) next(event?.isShiftPressed != true); true }
        field.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(text: CharSequence, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(text: CharSequence, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(text: Editable) = search()
        })
        view.orientation = LinearLayout.VERTICAL
        view.setBackgroundColor(paper)
        view.elevation = 6 * dp
        view.isClickable = true // what is under it gets none of its taps
        steps += icon(R.drawable.up, R.string.previous) { next(false) }
        steps += icon(R.drawable.down, R.string.next) { next(true) }
        view.addView(row(field to 0, count to -1, steps[0] to 44, steps[1] to 44, icon(R.drawable.close, R.string.close) { close() } to 44))
        view.addView(View(screen).also { it.setBackgroundColor(line) }, LinearLayout.LayoutParams(-1, maxOf(1, px(1) / 2)))
        size.contentDescription = screen.getString(R.string.size)
        touchable(size, false) { resize(0) }
        view.addView(row(button(R.string.smaller, R.string.smaller_name) { resize(-1) } to -1, size to -1, button(R.string.larger, R.string.larger_name) { resize(1) } to -1, View(screen) to 0,
            button(R.string.copy_link) { copyLink() } to -1, button(R.string.links) { links() } to -1))
        view.addView(View(screen).also { it.setBackgroundColor(line) }, LinearLayout.LayoutParams(-1, maxOf(1, px(1) / 2)))
        page.view.setFindListener { at, of, done -> if (done) found(at, of) }
    }

    /** write: with the cursor in the field, and the keyboard */
    fun open(write: Boolean) {
        if (!shown) {
            size.text = screen.getString(R.string.percent, Sizes.of(page.wiki!!))
            found(0, 0)
            writing = page.view.hasFocus()
            screen.root.addView(view, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
            view.translationY = -100 * dp
            view.animate().translationY(0f).setDuration(140).start()
            if (field.text.isNotEmpty()) search()
        }
        if (!write) return
        field.requestFocus()
        field.selectAll()
        field.post { keyboard().showSoftInput(field, 0) }
    }
    fun close() {
        if (!shown) return
        keyboard().hideSoftInputFromWindow(field.windowToken, 0)
        page.view.clearMatches()
        // Not to a page that did not have it: its search field would call the keyboard
        if (writing) page.view.requestFocus() else { screen.root.isFocusableInTouchMode = true; screen.root.requestFocus() }
        screen.root.removeView(view)
    }
    private fun keyboard() = screen.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager

    private fun search() { if (field.text.isEmpty()) { page.view.clearMatches(); found(0, 0) } else page.view.findAllAsync(field.text.toString()) }
    private fun next(forward: Boolean) { if (field.text.isNotEmpty()) page.view.findNext(forward) }
    private fun found(at: Int, of: Int) {
        count.text = if (field.text.isEmpty()) "" else if (of == 0) screen.getString(R.string.nothing_found) else screen.getString(R.string.found, at + 1, of)
        for (step in steps) { step.isEnabled = of > 0; step.alpha = if (of > 0) 1f else .35f }
    }

    fun resize(step: Int) {
        size.text = screen.getString(R.string.percent, Sizes.change(page, step))
    }

    /** To one of the tiddlers that are open, or to the wiki itself. */
    private fun copyLink() = Shell.later {
        val open = page.task("titles") as? JSONArray ?: JSONArray()
        val titles = (0 until open.length()).map { open.getString(it) } + ""
        Shell.main {
            if (screen.isFinishing) return@main
            AlertDialog.Builder(screen).setTitle(R.string.copy_link_to).setItems(titles.map { it.ifEmpty { screen.getString(R.string.whole_wiki, page.wiki!!.title) } }.toTypedArray()) { _, i ->
                Shell.copyLink(page.wiki!!.url, titles[i])
                close()
            }.setNegativeButton(R.string.cancel, null).show()
        }
    }
    private fun links() {
        close()
        Shell.startBackstage()
        Shell.tell("links", mapOf("url" to page.wiki!!.url))
    }
}
