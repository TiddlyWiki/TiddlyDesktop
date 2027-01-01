package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.app.AlertDialog
import android.content.Context
import android.graphics.Rect
import android.graphics.Typeface
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.view.ActionMode
import android.view.Gravity
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView

/** The rows of a list, `side` dp away from its edges. marked: the one that Enter would take, or -1 */
class Rows(private val context: Context, private val side: Int, private val least: Int = 52) : BaseAdapter() {
    var all = emptyList<Picker.Row>()
        set(value) { field = value; marked = -1 }
    var marked = -1
        set(value) { field = value; notifyDataSetChanged() }
    private val dp = context.resources.displayMetrics.density
    private fun px(n: Int) = (n * dp).toInt()
    fun colour(attribute: Int) = context.obtainStyledAttributes(intArrayOf(attribute)).let { a -> a.getColorStateList(0).also { a.recycle() } }

    override fun getCount() = all.size
    override fun getItem(i: Int) = all[i]
    override fun getItemId(i: Int) = i.toLong()
    override fun getView(i: Int, old: View?, parent: ViewGroup): View {
        val view = old ?: row()
        val (title, beside, text) = view.tag as Array<*>
        val row = all[i]
        (title as TextView).text = row.title
        (beside as TextView).text = row.beside
        beside.visibility = if (row.beside.isEmpty()) View.GONE else View.VISIBLE
        (text as TextView).text = row.text
        text.visibility = if (row.text.isEmpty()) View.GONE else View.VISIBLE
        view.setBackgroundColor(if (i == marked) 0x28808080 else 0)
        return view
    }
    private fun line(size: Float, muted: Boolean) = TextView(context).also {
        it.textSize = size
        it.maxLines = 1
        it.ellipsize = TextUtils.TruncateAt.END
        it.setTextColor(colour(if (muted) android.R.attr.textColorSecondary else android.R.attr.textColorPrimary))
    }
    private fun row(): View {
        val title = line(16f, false)
        val beside = line(13f, true)
        val text = line(13f, true)
        title.maxLines = 2
        beside.maxWidth = px(130)
        beside.setPadding(px(10), 0, 0, 0)
        val first = LinearLayout(context)
        first.gravity = Gravity.CENTER_VERTICAL
        first.addView(title, LinearLayout.LayoutParams(0, -2, 1f))
        first.addView(beside, LinearLayout.LayoutParams(-2, -2))
        return LinearLayout(context).also {
            it.orientation = LinearLayout.VERTICAL
            it.gravity = Gravity.CENTER_VERTICAL
            it.minimumHeight = px(least)
            it.setPadding(px(side), px(7), px(side), px(7))
            it.addView(first)
            it.addView(text)
            it.tag = arrayOf(title, beside, text)
        }
    }
}

/** One of many: a field to search in, and what has been found. `find` gets what is in the field, and answers on the main thread. */
class Picker(private val screen: Screen, title: String, hint: String, private val nothing: String, private val find: (String, (List<Row>) -> Unit) -> Unit, private val chosen: (Row) -> Unit) {
    /** beside: in small letters at its right, text: in small letters under it */
    class Row(val title: String, val beside: String, val text: String, val value: String)

    private val dp = screen.resources.displayMetrics.density
    private val builder = AlertDialog.Builder(screen).setTitle(say(title)).setNegativeButton(say("Cancel"), null)
    private val context: Context = builder.context
    private val field = EditText(context)
    private val list = ListView(context)
    private val empty = TextView(context)
    private val rows get() = adapter.all
    private var asked = 0
    /** Whether the rows are for what is in the field now, and whether the first of them has been asked for before they were there */
    private var current = false
    private var wanted = false
    private var dialog: AlertDialog? = null
    private val look = Runnable { look() }

    private fun px(n: Int) = (n * dp).toInt()
    private fun colour(attribute: Int) = context.obtainStyledAttributes(intArrayOf(attribute)).let { a -> a.getColorStateList(0).also { a.recycle() } }

    private val adapter = Rows(context, 24)

    init {
        field.hint = say(hint)
        field.textSize = 16f
        field.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        field.imeOptions = EditorInfo.IME_ACTION_GO or EditorInfo.IME_FLAG_NO_EXTRACT_UI
        field.setOnEditorActionListener { _, _, event ->
            if (event == null || event.action == android.view.KeyEvent.ACTION_DOWN) { if (current) rows.firstOrNull()?.let { choose(it) } else wanted = true }
            true
        }
        field.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(text: CharSequence, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(text: CharSequence, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(text: Editable) { current = false; wanted = false; field.removeCallbacks(look); field.postDelayed(look, 120) }
        })
        list.adapter = adapter
        list.divider = null
        list.setOnItemClickListener { _, _, i, _ -> choose(rows[i]) }
        empty.setPadding(px(24), px(14), px(24), px(14))
        empty.setTextColor(colour(android.R.attr.textColorSecondary))
        empty.typeface = Typeface.DEFAULT
        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.addView(field, LinearLayout.LayoutParams(-1, -2).also { it.setMargins(px(20), px(8), px(20), px(4)) })
        column.addView(empty, LinearLayout.LayoutParams(-1, -2))
        // As high as it may get, so that nothing jumps while somebody writes. Less when the keyboard needs the space.
        column.addView(list, LinearLayout.LayoutParams(-1, screen.resources.displayMetrics.heightPixels / 2, 1f))
        empty.visibility = View.GONE
        builder.setView(column)
    }

    /** Only once, also when it was tapped twice */
    private fun choose(row: Row) {
        if (dialog?.isShowing != true) return
        dialog?.dismiss()
        chosen(row)
    }
    private fun look() {
        val n = ++asked
        val text = field.text.toString().trim()
        find(text) { found ->
            if (n != asked || dialog?.isShowing != true) return@find
            adapter.all = found
            current = !field.text.toString().trim().let { it != text }
            list.setSelection(0)
            empty.text = if (rows.isEmpty() && text.isNotEmpty()) say(nothing) else ""
            empty.visibility = if (empty.text.isEmpty()) View.GONE else View.VISIBLE
            if (wanted && current) { wanted = false; rows.firstOrNull()?.let { choose(it) } }
        }
    }

    /** write: with the keyboard */
    fun open(text: String, write: Boolean) {
        if (screen.isFinishing) return
        field.setText(text)
        field.selectAll()
        field.removeCallbacks(look)
        @Suppress("DEPRECATION") // what is said instead does nothing for a dialog before Android 11
        val room = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        dialog = builder.create().also {
            it.window?.setSoftInputMode(room or if (write) WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE else WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN)
            it.show()
            it.directed()
        }
        if (write) field.requestFocus() else { list.requestFocus() }
        look()
    }
}

/** What Android shows for a text that is held down, with one more thing to do if it can be changed. */
class LinkMenu(private val inner: ActionMode.Callback, private val context: Context, private val link: (ActionMode) -> Unit) : ActionMode.Callback2() {
    private val changes = listOf(android.R.string.cut, android.R.string.paste).map { context.getString(it) }
    private fun add(menu: Menu) {
        if (menu.findItem(R.id.link_to_wiki) != null || (0 until menu.size()).none { menu.getItem(it).title?.toString() in changes }) return
        menu.add(Menu.NONE, R.id.link_to_wiki, 90, say("Phone/LinkToWiki")).setShowAsAction(MenuItem.SHOW_AS_ACTION_IF_ROOM)
    }
    override fun onCreateActionMode(mode: ActionMode, menu: Menu) = inner.onCreateActionMode(mode, menu).also { add(menu) }
    override fun onPrepareActionMode(mode: ActionMode, menu: Menu) = inner.onPrepareActionMode(mode, menu).also { add(menu) }
    override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
        if (item.itemId != R.id.link_to_wiki) return inner.onActionItemClicked(mode, item)
        link(mode)
        return true
    }
    override fun onDestroyActionMode(mode: ActionMode) = inner.onDestroyActionMode(mode)
    override fun onGetContentRect(mode: ActionMode, view: View, rect: Rect) { if (inner is ActionMode.Callback2) inner.onGetContentRect(mode, view, rect) else super.onGetContentRect(mode, view, rect) }
}
