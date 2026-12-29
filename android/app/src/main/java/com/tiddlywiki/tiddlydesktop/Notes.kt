package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.widget.EditText
import android.widget.ImageView
import android.widget.RemoteViews
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Notes on their way to the inbox of the wiki list. They are files of their own first, because the backstage wiki
 * may not be running, and are deleted once they are in it and on the disk.
 */
object Notes {
    private val folder get() = File(Shell.app.filesDir, "inbox")

    fun keep(fields: Map<String, String>) {
        // The name is the time, as TiddlyWiki writes it. The note keeps it as its title, so it can arrive twice without harm.
        val id = SimpleDateFormat("yyyyMMddHHmmssSSS", Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
        folder.mkdirs()
        val fresh = File(folder, "$id.new")
        fresh.writeText(JSONObject(fields + mapOf("id" to id, "created" to id)).toString())
        if (!fresh.renameTo(File(folder, "$id.json"))) throw java.io.IOException(say("Phone/NoteFailed"))
        deliver()
    }
    fun deliver() = Shell.later {
        val notes = folder.listFiles { f -> f.name.endsWith(".json") }.orEmpty().sorted().mapNotNull { try { JSONObject(it.readText()) } catch (e: Exception) { null } }
        if (notes.isNotEmpty()) Shell.tell("notes", JSONArray(notes))
    }
    fun taken(ids: JSONArray) { for (i in 0 until ids.length()) File(folder, File(ids.getString(i)).name + ".json").delete() }
}

/** Write something down, from the widget, the app's icon, or the share menu of any other app. */
class NoteActivity : Activity() {
    private val drafts get() = getSharedPreferences("note", 0)
    private lateinit var caption: EditText
    private lateinit var text: EditText
    private var picture: Pair<String, ByteArray>? = null
    private var shared = false
    private var done = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        setContentView(R.layout.note)
        window.setLayout(-1, -2)
        window.directed()
        title = say("Phone/NewNote")
        caption = findViewById(R.id.caption)
        text = findViewById(R.id.text)
        caption.hint = say("Phone/NoteTitle")
        text.hint = say("Phone/NoteText")
        findViewById<android.widget.Button>(R.id.keep).text = say("Phone/NoteKeep")
        shared = intent.action == Intent.ACTION_SEND
        if (state == null) {
            caption.setText(if (shared) intent.getStringExtra(Intent.EXTRA_SUBJECT) else drafts.getString("caption", ""))
            text.setText(if (shared) intent.getCharSequenceExtra(Intent.EXTRA_TEXT) else drafts.getString("text", ""))
        }
        if (shared && intent.type?.startsWith("image/") == true) load()
        text.requestFocus()
        text.setSelection(text.length())
        findViewById<View>(R.id.keep).setOnClickListener { keep() }
    }

    // A long text from the browser comes in the clipboard. Android lets only the window in front read it.
    override fun onWindowFocusChanged(focus: Boolean) {
        super.onWindowFocusChanged(focus)
        if (!focus || !intent.getBooleanExtra("clipboard", false)) return
        intent.removeExtra("clipboard")
        val copied = (getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()?.trim()?.take(200_000)
        if (!copied.isNullOrEmpty()) text.setText(listOf(copied, text.text.toString()).filter { it.isNotEmpty() }.joinToString("\n\n"))
    }

    private fun load() {
        @Suppress("DEPRECATION") val uri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return
        val bytes = try { contentResolver.openInputStream(uri)?.use { it.readBytes() } } catch (e: Exception) { null } ?: return
        if (bytes.size > 8_000_000) { Toast.makeText(this, say("Phone/NoteLarge"), Toast.LENGTH_LONG).show(); return finish() }
        picture = (contentResolver.getType(uri) ?: intent.type!!) to bytes
        findViewById<ImageView>(R.id.picture).apply { setImageURI(uri); visibility = View.VISIBLE }
        text.visibility = View.GONE
    }

    private fun keep() {
        val title = caption.text.toString().trim()
        val image = picture
        if (image == null && title.isEmpty() && text.text.isBlank()) return finish()
        val body = if (image == null) mapOf("text" to text.text.toString()) else
            mapOf("type" to image.first, "text" to if (image.first == "image/svg+xml") image.second.toString(Charsets.UTF_8) else Base64.encodeToString(image.second, Base64.NO_WRAP))
        try { Notes.keep(body + mapOf("caption" to title)) } catch (e: Exception) { Toast.makeText(this, e.message, Toast.LENGTH_LONG).show(); return }
        done = true
        Toast.makeText(this, say("Phone/NoteKept"), Toast.LENGTH_SHORT).show()
        finish()
    }

    /** What was not kept is still there the next time. */
    override fun onPause() {
        super.onPause()
        if (!shared) drafts.edit().putString("caption", if (done) "" else caption.text.toString()).putString("text", if (done) "" else text.text.toString()).apply()
    }
}

/** A button on the home screen that opens an empty note. */
class NoteWidget : AppWidgetProvider() {
    companion object {
        /** Its text is in another language now. */
        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(android.content.ComponentName(context, NoteWidget::class.java))
            if (ids.isNotEmpty()) NoteWidget().onUpdate(context, manager, ids)
        }
    }
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val open = PendingIntent.getActivity(context, 0, Intent(context, NoteActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        val views = RemoteViews(context.packageName, R.layout.note_widget)
        views.setOnClickPendingIntent(R.id.widget, open)
        views.setTextViewText(R.id.widget_text, say("Phone/NoteText"))
        for (id in ids) manager.updateAppWidget(id, views)
    }
}
