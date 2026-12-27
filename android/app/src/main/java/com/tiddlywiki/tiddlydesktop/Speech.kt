package com.tiddlywiki.tiddlydesktop

import android.content.Context
import android.util.Log
import android.view.View
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Locale

/**
 * What the app itself says, in the language of the backstage wiki. That wiki sends its texts here each time it has other ones, and
 * they are kept, because the app speaks before it has started. At the very first start it is Android that knows what the user
 * prefers: it chooses among the languages that scripts/prepare.js has made resources for.
 */
object Speech {
    private lateinit var app: Context
    @Volatile private var now: JSONObject? = null
    private val file get() = File(app.filesDir, "speech.json")
    private val english by lazy { prepared("en-GB").getJSONObject("texts") }
    private val value = Regex("\\$(\\d)")

    fun prepare(app: Context) { this.app = app }
    private fun prepared(name: String) = JSONObject(app.assets.open("texts/$name.json").use { it.readBytes().toString(Charsets.UTF_8) })
    private fun current() = now ?: synchronized(this) {
        now ?: (try { JSONObject(file.readText()).also { it.getJSONObject("texts") } } catch (e: Exception) { prepared(app.getString(R.string.language)) }).also { now = it }
    }

    /** The language for the very first picture of the wiki list, nothing if there has been a start before. */
    val first: String get() = if (file.exists()) "" else app.getString(R.string.language)
    /** What Android says the user prefers, such as "de-AT,en-US". */
    val wished: String get() = app.resources.configuration.locales.toLanguageTags()
    val locale: Locale get() = Locale.forLanguageTag(current().optString("tag", "en-GB"))
    /** Arabic, Hebrew and Persian begin at the right. */
    val direction get() = if (current().optString("direction") == "rtl") View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR

    /** The backstage wiki has another language, or somebody has corrected one of its texts. */
    fun use(speech: JSONObject) {
        if (speech.optJSONObject("texts") == null || speech.toString() == now?.toString()) return
        now = speech
        val fresh = File(file.path + ".new")
        try { fresh.writeText(speech.toString()); if (!fresh.renameTo(file)) throw IOException("could not be renamed") } catch (e: IOException) { Log.w("TiddlyDesktop", "speech", e) }
    }

    /**
     * A text by its key in TiddlyDesktop.multids, without the "App/" they all begin with. $1, $2 and so on stand for the values.
     * Where it goes from right to left, two signs that nobody sees keep a name together that goes the other way, see speak.js.
     */
    fun say(key: String, vararg values: Any): String {
        val text = current().getJSONObject("texts").optString("App/$key").ifEmpty { english.optString("App/$key").ifEmpty { key } }
        return value.replace(text) { match -> values.getOrNull(match.groupValues[1].toInt() - 1)?.let { if (it is String && direction == View.LAYOUT_DIRECTION_RTL) "\u2068$it\u2069" else it.toString() } ?: match.value }
    }
}

/** For windows and dialogs that Android has made in its own direction. */
fun android.view.Window.directed() { decorView.layoutDirection = Speech.direction }
fun <T : android.app.Dialog> T.directed(): T {
    window?.directed()
    // Android cuts a title off after two lines. Ours begin with the name of a wiki, which can be long, and what is asked comes last.
    findViewById<android.widget.TextView>(context.resources.getIdentifier("alertTitle", "id", "android"))?.let {
        it.isSingleLine = false
        it.maxLines = 6
        // It has been laid out already, at the side where the phone's own language begins, and would stay there
        it.textDirection = if (Speech.direction == View.LAYOUT_DIRECTION_RTL) View.TEXT_DIRECTION_RTL else View.TEXT_DIRECTION_LTR
        it.textAlignment = View.TEXT_ALIGNMENT_TEXT_START
        val title = it.text
        it.text = ""
        it.text = title
    }
    return this
}
