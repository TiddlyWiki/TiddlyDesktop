package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import org.json.JSONObject
import java.io.File

/** The wiki list. */
class MainActivity : Screen() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        colour(Options.ground)
        // What Android shows before this window is there, from the next start on
        if (android.os.Build.VERSION.SDK_INT >= 31) splashScreen.setSplashScreenTheme(if (light(Options.ground)) R.style.App_Light else R.style.App_Dark)
        Trace.mark("window")
    }
    // Here and not in onCreate: while this screen was out of sight, Android may have ended the pages
    override fun onStart() {
        super.onStart()
        val list = Shell.openList()
        if (list.place !== this) show(list)
        wanted(intent)
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        wanted(intent)
    }
    /** From the menu that a long press on the app's icon opens. */
    private fun wanted(intent: Intent) {
        val action = intent.action
        if (action != "search" && action != "link") return
        intent.action = Intent.ACTION_MAIN
        if (action == "search") return Shell.tell("search", null)
        // Back from the list of recent apps, Android brings the old intent again
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        // From another app. Which wikis there are, the backstage wiki knows, see links.js.
        Shell.tell("link", mapOf("link" to intent.getStringExtra("link"), "from" to null))
    }
    // Leaves the app without ending it, as Android does by itself from version 12
    override fun back() { moveTaskToBack(true) }
    override fun onDestroy() {
        Shell.release(this)
        super.onDestroy()
    }
}

/** Settings, help, the backstage wiki itself, and windows that wikis open. */
class PartActivity : Screen() {
    val name get() = intent.getStringExtra("name") ?: ""
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val page = Shell.part(name) ?: return finish()
        ground()
        show(page)
        page.run("document.title") { title = decoded(it) as? String ?: "" }
    }
    override fun onStart() {
        super.onStart()
        if (Shell.part(name) == null) finish()
    }
    /** Our own pages have the colour of the wiki list. What a wiki opens is white, like any page that says nothing about it. */
    fun ground() = colour(if (name.startsWith("backstage://")) Options.ground else Color.WHITE)
    override fun back() { finish() }
    override fun finish() {
        super.finish()
        Shell.release(this)
        Shell.closed(name)
    }
}

/** One wiki. */
class WikiActivity : Screen() {
    private var page: Page? = null
    private var path = ""
    private var again = false
    private var picture: android.widget.ImageView? = null
    private var touched = false
    var suggestions: Suggestions? = null
        private set
    /** Made anew once the app speaks another language */
    var panel: Panel? = null
        get() { if (field?.outdated == true) field = Panel(this, page!!); return field }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        Trace.mark("wiki window")
        path = intent.data?.path ?: return finish()
        picture = Pictures.of(path)?.let { bitmap ->
            Trace.mark("picture shown")
            android.widget.ImageView(this).also {
                it.setImageBitmap(bitmap)
                root.addView(it, android.widget.FrameLayout.LayoutParams(-1, -1))
                // Of another size, for example from before the phone was turned, it would be a distorted picture
                it.addOnLayoutChangeListener { _, left, top, right, bottom, _, _, _, _ -> if (right - left != bitmap.width || bottom - top != bitmap.height) root.post { uncover() } }
            }
        }
        colour(if (night) Color.BLACK else Color.WHITE)
        named(File(path).name)
        Paths.whenAllowed(this, denied = { refuse(path + "\n\n" + say("Phone/NoAccess")) }) { start() }
    }

    private fun start() = Shell.later {
        val answer = try { Brain.call("inspect", mapOf("path" to path)) as JSONObject } catch (e: Exception) { return@later Shell.main { refuse(e.message ?: e.toString()) } }
        Shell.main {
            val found = answer.optJSONObject("found") ?: return@main refuse(path + "\n\n" + say(if (answer.getBoolean("exists")) "Wiki/NotAWiki" else "Phone/Missing"))
            if (isFinishing) return@main
            val kind = found.getString("kind")
            val wiki = Wiki(path, intent.getStringExtra("listed") ?: ((if (kind == "folder") "wikifolder://" else "wikifile://") + path), kind, found.getBoolean("twice"))
            val fresh = Page("wiki", wiki)
            page = fresh
            Shell.windows[path] = fresh
            // Android may take its time to end this screen. The wiki is closed from here on.
            fresh.onLeft = { if (Shell.windows[path] === fresh) Shell.windows.remove(path); Shell.stopServer(wiki, fresh.lost); fresh.lost = false; finishAndRemoveTask(); if (again) reopen() }
            fresh.view.loadUrl(wiki.address)
            show(fresh)
            panel = Panel(this, fresh)
            suggestions = Suggestions(this, fresh).also { fresh.view.suggestions = it }
            fresh.view.onPulled = { panel?.open(false) }
            fresh.view.onLink = { mode -> link { mode.finish() } }
            if (found.optBoolean("encrypted")) { Pictures.forget(wiki); uncover() } else picture?.bringToFront()
            Shell.tell("wiki-opened", mapOf("url" to wiki.url, "kind" to kind))
            // Let the wiki the user is waiting for go first
            root.postDelayed({ Shell.startBackstage() }, 1500)
        }
    }

    // Opening a wiki that is open brings this screen to the front. If it is just about to close, the wiki needs a new one.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (isFinishing) reopen() else if (page?.leaving == true) again = true
    }
    private fun reopen() { again = false; Shell.open(null, path, intent.getStringExtra("listed")) }

    /** When somebody has touched it the last time, or has pressed a key. */
    var used = 0L
        private set
    override fun onUserInteraction() { super.onUserInteraction(); used = android.os.SystemClock.uptimeMillis() }

    /** A picture of the page in front of it, while it is loaded again. */
    fun cover(page: Page, then: () -> Unit) = Pictures.now(this, page) { bitmap ->
        if (bitmap != null && !isFinishing) {
            uncover()
            picture = android.widget.ImageView(this).also { it.setImageBitmap(bitmap); root.addView(it, android.widget.FrameLayout.LayoutParams(-1, -1)) }
            // Should the page never come back, it is better to see that
            picture.let { mine -> root.postDelayed({ if (picture === mine) uncover() }, 15000) }
        }
        then()
    }

    fun uncover() { picture?.let { root.removeView(it) }; picture = null }
    /** The wiki is there. A moment later is the time for the picture that the next start shows. */
    fun live() {
        Trace.mark("wiki live")
        uncover()
        val page = page ?: return
        Options.once("pull") { android.widget.Toast.makeText(this, say("Phone/PullHint"), android.widget.Toast.LENGTH_LONG).show() }
        if (!touched) root.postDelayed({ if (!touched && Shell.front === this && !page.leaving) Pictures.take(this, page) }, 1500)
    }
    override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean { touched = true; return super.dispatchTouchEvent(event) }
    override fun onResume() {
        super.onResume()
        page?.let { Shell.look(it) }
    }

    private fun refuse(why: String) = dialog(say("Wiki/NotOpened"), why, "OK", null) { finishAndRemoveTask() }

    @Suppress("DEPRECATION")
    fun named(name: String) {
        title = name
        setTaskDescription(ActivityManager.TaskDescription(name))
    }

    /** Looks for a tiddler in the other wikis, and writes a link to it at the cursor. ready: the page has said where that is. */
    fun link(ready: () -> Unit = {}) {
        val page = page ?: return
        Shell.later {
            val writing = page.task("writing") as? JSONObject
            Shell.main {
                ready()
                if (writing == null || isFinishing) return@main
                Picker(this, "Bar/Link", "Phone/SearchWikis", "Bar/NoTiddler", { query, then ->
                    if (query.isEmpty()) then(emptyList()) else Shell.lookUp(query, page.wiki!!.url, writing) { hits ->
                        then((0 until hits.length()).map { hits.getJSONObject(it) }.map {
                            val title = it.getString("title")
                            if (title.isEmpty()) Picker.Row(it.getString("wiki"), "", say("Bar/WikiItself", it.getString("file")), it.getString("link"))
                            else Picker.Row(title, it.getString("wiki"), (it.getString("before") + it.getString("match") + it.getString("after")).trim(), it.getString("link"))
                        })
                    }
                }) { row -> write(page, row, writing) }.open(writing.getString("selected"), true)
            }
        }
    }
    private fun write(page: Page, row: Picker.Row, writing: JSONObject) = Shell.later {
        // Some editors take no text while the page does not have the focus
        Shell.main { page.view.requestFocus() }
        for (i in 0 until 50) if (page.task("focused") == true) break else Thread.sleep(20)
        val written = writing.getBoolean("field") && page.task("type", row.value, writing) == true
        Shell.main {
            if (!written) return@main Shell.copy(row.title, row.value)
            page.view.requestFocus()
            page.view.postDelayed({ (getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager).showSoftInput(page.view, 0) }, 150)
        }
    }

    /** On a keyboard. A wiki that has a use of its own for these keys comes first. */
    fun shortcut(event: android.view.KeyEvent): Boolean {
        val panel = panel ?: return false
        if (!event.isCtrlPressed || event.isAltPressed) return false
        when (event.keyCode) {
            android.view.KeyEvent.KEYCODE_F -> if (event.isShiftPressed) return false else panel.open(true)
            android.view.KeyEvent.KEYCODE_K -> if (event.isShiftPressed) return false else link()
            android.view.KeyEvent.KEYCODE_PLUS, android.view.KeyEvent.KEYCODE_EQUALS, android.view.KeyEvent.KEYCODE_NUMPAD_ADD -> panel.resize(1)
            android.view.KeyEvent.KEYCODE_MINUS, android.view.KeyEvent.KEYCODE_NUMPAD_SUBTRACT -> panel.resize(-1)
            android.view.KeyEvent.KEYCODE_0, android.view.KeyEvent.KEYCODE_NUMPAD_0 -> panel.resize(0)
            else -> return false
        }
        return true
    }
    override fun onKeyDown(code: Int, event: android.view.KeyEvent) = shortcut(event) || super.onKeyDown(code, event)
    // Before the page gets them, which would write a new line
    override fun dispatchKeyEvent(event: android.view.KeyEvent) = suggestions?.key(event) == true || super.dispatchKeyEvent(event)

    override fun back() {
        val page = page ?: return finishAndRemoveTask()
        if (panel?.shown == true) return panel!!.close()
        if (suggestions?.shown == true) return suggestions!!.refuse()
        if (wide) return page.wholeScreen(false)
        if (page.view.canGoBack()) page.view.goBack() else leave()
    }

    /** Leaves the page the way a browser does, so that a wiki with unsaved changes can speak up. */
    fun leave() {
        val page = page ?: return finishAndRemoveTask()
        page.leaving = true
        again = false
        // A folder wiki saves by itself a moment after each change. Let it do so instead of asking about it.
        if (page.wiki!!.kind == "folder") page.run("window.__td?(__td.leave(\"${page.token}\"),1):0") { if (it != "1") page.view.loadUrl("about:blank") } else page.view.loadUrl("about:blank")
    }

    override fun onDestroy() {
        Shell.release(this)
        val page = page
        if (page != null) {
            if (Shell.windows[path] === page) Shell.windows.remove(path)
            page.view.destroy()
            val wiki = page.wiki!!
            Shell.stopServer(wiki, page.lost)
            if (wiki.remove) { Pictures.forget(wiki); Fingers.forget(wiki.path); Shell.tell("wiki-removed", wiki.url) }
        }
        super.onDestroy()
    }
}

/** Another app hands over a wiki. */
class OpenActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (intent.data?.scheme.equals("tiddlydesktop", true)) { follow(intent.dataString!!); return finish() }
        val path = intent.data?.let { Paths.of(this, it) }
        if (path != null) Shell.open(null, path) else android.widget.Toast.makeText(this, say("Phone/NoPath"), android.widget.Toast.LENGTH_LONG).show()
        finish()
    }

    /**
     * A link from any other app, or from a web page, see outside-links.js in the brain: a new note, which the user sees and keeps or not, or a tiddler in a wiki of the list.
     */
    private fun follow(link: String) {
        if (link.length > 200_000) return
        if (!NOTE.containsMatchIn(link)) return startActivity(Intent(this, MainActivity::class.java).setAction("link").putExtra("link", link).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val asked = Uri.parse(link.replace(NOTE, "tiddlydesktop://note?"))
        fun of(name: String) = asked.getQueryParameter(name).orEmpty().trim()
        val url = of("url").takeIf { ADDRESS.matches(it) }.orEmpty()
        startActivity(Intent(this, NoteActivity::class.java).setAction(Intent.ACTION_SEND).setType("text/plain").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(Intent.EXTRA_SUBJECT, of("title").replace(Regex("\\s+"), " ").take(300)).putExtra(Intent.EXTRA_TEXT, listOf(of("text"), url).filter { it.isNotEmpty() }.joinToString("\n\n"))
            .putExtra("clipboard", of("text").isEmpty() && of("clipboard") == "1"))
    }
    private companion object {
        val NOTE = Regex("^tiddlydesktop:(?://)?note/?\\?", RegexOption.IGNORE_CASE)
        val ADDRESS = Regex("https?://\\S+", RegexOption.IGNORE_CASE)
    }
}
