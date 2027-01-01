package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.app.AlertDialog
import android.content.res.Configuration
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the address of another wiki may become, while somebody writes it in a wiki: a list beside the line. The keyboard stays where it is.
 * The same as suggest() in app/src/view.js. The page says where somebody is writing, see page-tasks.js. All of this is for the main thread.
 */
class Suggestions(private val screen: WikiActivity, private val page: Page) {
    private val context = AlertDialog.Builder(screen).context
    private val dp = screen.resources.displayMetrics.density
    private fun px(n: Int) = (n * dp).toInt()
    private val rows = Rows(context, 14, 46)
    private val list = ListView(context)
    private val why = TextView(context)
    /** As high as the place beside the line allows */
    private var room = 0
    private val card = object : LinearLayout(context) {
        override fun onMeasure(width: Int, height: Int) = super.onMeasure(width, MeasureSpec.makeMeasureSpec(room, MeasureSpec.AT_MOST))
    }
    private var hits = JSONArray()
    /** What is written now, and what the list is for */
    private var at: JSONObject? = null
    private var listed: JSONObject? = null
    /** How many there were, where nobody wants a list, what has been chosen, and whether that is just being written */
    private var n = 0
    private var left: String? = null
    private var done: String? = null
    @Volatile private var busy = false
    val shown get() = card.parent != null

    init {
        list.adapter = rows
        list.divider = null
        // Whoever taps it goes on writing in the page
        list.isFocusable = false
        list.setOnItemClickListener { _, _, i, _ -> choose(i) }
        why.textSize = 13f
        why.setTextColor(rows.colour(android.R.attr.textColorSecondary))
        why.setPadding(px(14), px(9), px(14), px(11))
        card.orientation = LinearLayout.VERTICAL
        card.elevation = 6 * dp
        card.clipToOutline = true
        card.background = GradientDrawable().also {
            it.color = rows.colour(android.R.attr.colorBackgroundFloating)
            it.cornerRadius = 11 * dp
            it.setStroke(px(1), 0x50808080)
        }
        card.addView(list, LinearLayout.LayoutParams(-1, -2, 1f))
        card.addView(why, LinearLayout.LayoutParams(-1, -2))
    }

    private fun place(where: JSONObject) = where.getInt("row").toString() + ":" + where.getInt("start")

    fun write(next: JSONObject?) {
        val mine = ++n
        val same = next != null && at?.let { it.getString("address") == next.getString("address") && place(it) == place(next) } == true
        at = next
        if (busy) return
        if (next == null || left != place(next)) left = null
        if (next == null || done != next.getString("address")) done = null
        if (next == null || left != null || done != null) return hide()
        if (same && shown) { listed = next; return beside(next) }
        ask(next, mine, false)
    }
    private fun ask(next: JSONObject, mine: Int, all: Boolean) {
        Shell.suggest(next, page.wiki!!.url, all) { found ->
            if (mine != n || busy || screen.isFinishing) return@suggest
            val some = found.getJSONArray("hits")
            if (some.length() > 0) show(next, some, found.optBoolean("encrypted"), all)
            // Not for each letter of somebody who writes on
            if (found.optBoolean("more")) screen.root.postDelayed({ if (mine == n && !busy) ask(next, mine, true) }, 120) else if (some.length() == 0) hide()
        }
    }

    private fun show(next: JSONObject, some: JSONArray, encrypted: Boolean, more: Boolean) {
        val marked = rows.marked
        hits = some
        listed = next
        rows.all = (0 until some.length()).map { some.getJSONObject(it) }.map {
            val title = it.getString("title")
            val text = if (it.optString("match").isEmpty()) "" else (it.getString("before") + it.getString("match") + it.getString("after")).trim()
            if (title.isEmpty()) Picker.Row(it.getString("wiki"), it.getString("file"), "", "") else Picker.Row(title, it.getString("wiki"), text, "")
        }
        why.text = if (encrypted) say("Make/Encrypted") else ""
        why.visibility = if (encrypted) View.VISIBLE else View.GONE
        // Enter takes the first one, for somebody with a keyboard of keys. On the screen, it is for the text.
        val keys = screen.resources.configuration.let { it.keyboard != Configuration.KEYBOARD_NOKEYS && it.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_NO }
        rows.marked = if (more && shown && marked >= 0) marked else if (keys) 0 else -1
        if (!more) list.setSelection(0)
        beside(next)
        if (!shown) { screen.root.addView(card); Shell.later { page.task("quiet", true) } }
    }
    /** Below the line, or above it where there is more space */
    private fun beside(where: JSONObject) {
        val high = page.view.height
        val wide = page.view.width
        val scale = wide / where.getDouble("wide")
        val top = (where.getDouble("top") * scale).toInt()
        val bottom = (where.getDouble("bottom") * scale).toInt()
        val below = high - bottom >= px(190) || high - bottom >= top
        val width = minOf(wide - px(16), px(440))
        room = minOf(px(300), (if (below) high - bottom else top) - px(12)).coerceAtLeast(px(60))
        card.layoutParams = FrameLayout.LayoutParams(width, -2, Gravity.LEFT or if (below) Gravity.TOP else Gravity.BOTTOM).also {
            it.leftMargin = ((where.getDouble("x") * scale).toInt() - px(8)).coerceIn(px(8), wide - width - px(8))
            // In half a screen with a keyboard, there may be less than that
            val most = (high - px(60)).coerceAtLeast(0)
            if (below) it.topMargin = (bottom + px(4)).coerceIn(0, most) else it.bottomMargin = (high - top + px(4)).coerceIn(0, most)
        }
    }
    private fun hide() {
        if (!shown) return
        screen.root.removeView(card)
        Shell.later { page.task("quiet", false) }
    }
    /** Not here, and not for the next letters either */
    fun refuse() {
        left = at?.let { place(it) }
        hide()
    }

    private fun choose(i: Int) {
        val where = listed ?: return
        if (busy || i !in 0 until hits.length()) return
        val hit = hits.getJSONObject(i)
        val link = hit.getString("link")
        busy = true
        // The keyboard may still hold the word that is just being written. It would write it once more, into the link.
        (screen.getSystemService(android.app.Activity.INPUT_METHOD_SERVICE) as InputMethodManager).restartInput(page.view)
        Shell.later {
            Thread.sleep(40)
            var answer = page.task("complete", link, where, hit.getBoolean("whole"))
            // An editor that the page can not write in. It gets the keys that somebody would press, and then the text.
            if (answer is JSONObject) {
                val (ahead, back) = listOf("ahead", "back").map { (answer as JSONObject).getInt(it) }
                Shell.main { press(KeyEvent.KEYCODE_FORWARD_DEL, ahead); press(KeyEvent.KEYCODE_DEL, back) }
                for (tries in 0 until 100) if (page.task("address") !is JSONObject) break else Thread.sleep(20)
                val sent = java.util.concurrent.CompletableFuture<Boolean>()
                Shell.main { sent.complete(page.view.write(link)) }
                answer = sent.get() || page.task("insert", link) == true
                Thread.sleep(60)
                page.task("wrote", link)
            }
            Shell.main {
                busy = false
                if (answer == true) { done = link; hide() } else { val now = at; at = null; write(now) }
            }
        }
    }
    private fun press(code: Int, times: Int) { repeat(times) { for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) page.view.dispatchKeyEvent(KeyEvent(action, code)) } }

    private fun step(code: Int) = when (code) { KeyEvent.KEYCODE_DPAD_DOWN -> 1; KeyEvent.KEYCODE_DPAD_UP -> -1; else -> 0 }
    /** Whether Enter takes an entry, instead of writing a new line. This and key() may come from the thread of the keyboard. */
    val takes get() = shown && !busy && rows.marked >= 0
    /** Of a keyboard with keys. Whether it is for the list */
    fun key(event: KeyEvent): Boolean {
        val code = event.keyCode
        if (!shown || busy || !event.hasNoModifiers()) return false
        if (step(code) == 0 && code != KeyEvent.KEYCODE_ESCAPE && !(takes && code in listOf(KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_TAB))) return false
        if (event.action == KeyEvent.ACTION_DOWN) Shell.main {
            if (step(code) != 0) {
                rows.marked = if (rows.marked < 0 && step(code) < 0) rows.count - 1 else (rows.marked + step(code) + rows.count) % rows.count
                list.smoothScrollToPosition(rows.marked)
            } else if (code == KeyEvent.KEYCODE_ESCAPE) refuse() else take()
        }
        return true
    }
    fun take() = choose(rows.marked)
}
