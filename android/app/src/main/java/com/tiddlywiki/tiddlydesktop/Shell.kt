package com.tiddlywiki.tiddlydesktop

import android.annotation.SuppressLint
import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        Shell.start(this)
    }
}

/**
 * The windows and what they ask for: the counterpart of the desktop's shell.js, with the same names for the same things.
 * Everything here runs on the main thread, except where it says otherwise.
 */
@SuppressLint("StaticFieldLeak")
object Shell {
    lateinit var app: Application
    lateinit var ghost: File
    val windows = HashMap<String, Page>() // path of a wiki -> its page
    private val family = HashMap<String, Page>() // "backstage" and "backstage://<tiddler>" -> page
    private val queue = ArrayList<Pair<String, Any?>>() // messages for a backstage that has not booted yet
    private val background = Executors.newCachedThreadPool()
    private val handler = Handler(Looper.getMainLooper())
    private val screens = ArrayList<Screen>() // those that can be seen, the newest last
    var front: Screen? = null
    var list: Page? = null
    private var ready = false

    fun main(what: () -> Unit) { handler.post(what) }
    fun later(what: () -> Unit) { background.execute(what) }

    fun start(app: Application) {
        this.app = app
        ghost = File(app.filesDir, "wiki-list.ghost.html")
        if (app.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        Brain.prepare(app)
        Brain.onEvent = { event, value -> if (event == "network-problem") main { (value as JSONObject).let { tellUser(app.getString(R.string.not_reachable, it.getString("title")), it.getString("message")) } } }
        // The wiki list needs both sooner or later, so start with it before anybody asks
        later { try { backstageSocket() } catch (e: Exception) { android.util.Log.e("TiddlyDesktop", "Node", e) } }
    }

    // ---- The backstage wiki and its windows ----

    /** Any thread but the main one. */
    fun backstageSocket() = Brain.call("backstage") as String
    fun folderSocket(wiki: Wiki): String = wiki.socket ?: synchronized(wiki) {
        wiki.socket ?: (Brain.call("folder", mapOf("window" to wiki.window, "path" to wiki.path, "url" to wiki.url, "title" to wiki.title)) as String).also { wiki.socket = it }
    }
    /** The window has gone, and its server may go once it has written everything. */
    fun stopServer(wiki: Wiki) { if (wiki.kind == "folder") later { quietly { Brain.call("stop-folder", mapOf("window" to wiki.window)) } } }

    fun tell(event: String, value: Any?) = main { if (ready) family["backstage"]?.tell("desktop", event, value) else queue.add(event to value) }

    fun startBackstage() {
        if (list != null || family.containsKey("backstage")) return
        val page = Page("backstage", null, "backstage")
        family["backstage"] = page
        page.view.loadUrl(Page.BACKSTAGE)
        screens.lastOrNull()?.show(page, behind = true)
    }

    fun openList(): Page = list ?: Page("list", null).also {
        list = it
        it.view.loadUrl(Page.BACKSTAGE + "wiki-list.html")
    }

    /** A page has opened a window. The backstage's own wait until they are asked for, those of a wiki show at once. */
    fun adopt(opener: Page, child: Page) {
        if (child.role == "backstage" || child.name.startsWith("backstage://")) {
            // A wiki that was opened first has started a backstage of its own. The list brings the one that stays.
            if (child.role == "backstage" && family.containsKey("backstage")) {
                ready = false
                dismiss(family.values.toList())
                family.clear()
                for (wiki in windows.values.mapNotNull { it.wiki }) {
                    tell("wiki-opened", mapOf("url" to wiki.url, "kind" to wiki.kind))
                    tell("wiki-title", mapOf("url" to wiki.url, "kind" to wiki.kind, "title" to wiki.title))
                }
            }
            family[child.name] = child
            // A page nobody can see runs its scripts only once a second, so it goes behind one that is seen
            if (child.role == "backstage") screens.lastOrNull()?.show(child, behind = true)
            return
        }
        val key = "part-" + System.identityHashCode(child)
        family[key] = child
        // A link that opens in the browser asks for a window too, and leaves it empty. Wait a moment to see which one this is.
        handler.postDelayed({ if (family[key] === child) opener.screen?.let { it.startActivity(Intent(it, PartActivity::class.java).putExtra("name", key)) } }, 120)
    }
    /** What a new window was opened for has gone to another app. If nothing else is in it, it goes too. */
    fun unneeded(child: Page) {
        val key = family.entries.find { it.value === child }?.key ?: return
        if (!key.startsWith("part-")) return
        child.run("document.body?document.body.childNodes.length:0") { count ->
            if (count == null || count == "null" || count == "0") (child.place as? PartActivity)?.finish() ?: closed(key)
        }
    }
    fun part(name: String) = family[name]
    fun closed(name: String) { if (name.startsWith("part-")) family.remove(name)?.view?.destroy() }

    fun started(screen: Screen) {
        screens.remove(screen)
        screens.add(screen)
        shelter()
    }
    fun stopped(screen: Screen) {
        screens.remove(screen)
        if (front === screen) front = null
        shelter()
    }
    /** Keeps the backstage behind a screen that can be seen, unless it is being shown itself. */
    private fun shelter() {
        val page = family["backstage"] ?: return
        val now = page.place
        if (page.view.parent != null && (page.view.alpha == 1f || now in screens)) return
        screens.lastOrNull()?.show(page, behind = true)
    }
    /** A screen goes away. Its pages stay. */
    fun release(screen: Screen) {
        for (page in family.values + listOfNotNull(list)) if (page.place === screen) {
            (page.view.parent as? ViewGroup)?.removeView(page.view)
            page.context.baseContext = app
        }
        shelter()
    }

    private fun dismiss(pages: List<Page>) { for (page in pages) { (page.view.parent as? ViewGroup)?.removeView(page.view); page.view.destroy() } }

    private fun restart() {
        val open = screens.filterIsInstance<MainActivity>().firstOrNull()
        // What their windows were showing is gone
        screens.filterIsInstance<PartActivity>().forEach { it.finish() }
        dismiss(family.values + listOfNotNull(list))
        family.clear()
        list = null
        ready = false
        if (open != null) open.show(openList()) else startBackstage()
    }

    /** The process behind the pages has crashed, or Android has ended it. All pages share one, and all go with it. */
    fun pageGone(page: Page) {
        if (page.role != "wiki") { if (page === list || page === family["backstage"]) restart(); return }
        (page.screen as? WikiActivity)?.recreate()
    }

    // ---- What the wiki list asks for: the same as on the desktop ----

    fun action(from: Page, name: String, args: JSONArray) {
        val first = if (args.isNull(1)) null else args.optString(1)
        when (name) {
            "ready" -> {
                ready = true
                Trace.mark("backstage ready")
                for ((event, value) in queue.toList()) tell(event, value)
                queue.clear()
            }
            "restart" -> restart()
            "open" -> open(from.screen, first!!, if (args.isNull(2)) null else args.getString(2))
            "drop" -> args.getJSONArray(1).let { for (i in 0 until it.length()) open(from.screen, it.getString(i)) }
            "show" -> show(first!!)
            "remove" -> {
                val page = windows.values.find { it.wiki!!.url == first }
                if (page == null) tell("wiki-removed", first) else { page.wiki!!.remove = true; (page.screen as? WikiActivity)?.leave() }
            }
            "reveal" -> reveal(from, File(first!!).let { if (it.isDirectory) it else it.parentFile!! })
            "backups" -> work(from, 0) { Brain.call("backups", mapOf("path" to first)) as String }.then { reveal(from, File(it)) }
            "open-item" -> reveal(from, Brain.data)
            "external" -> if (Page.elsewhere(first!!)) external(from, first)
            "internal-page" -> tellUser(null, app.getString(R.string.no_page, first))
            "clone" -> clone(from, first!!, args.getString(2))
            "settings" -> later { quietly { Brain.call("state", mapOf("section" to "settings", "value" to args.getJSONObject(1))) } }
            "background" -> later { quietly { Brain.call("state", mapOf("section" to "background", "value" to first)) } }
        }
    }
    private fun quietly(what: () -> Unit) { try { what() } catch (e: Exception) { android.util.Log.w("TiddlyDesktop", e) } }

    private class Work<T>(val run: ((T) -> Unit) -> Unit) { fun then(next: (T) -> Unit) = run(next) }
    /** Something that takes a moment. Goes on afterwards on the main thread, or tells the user why not. */
    private fun <T> work(page: Page, title: Int, what: () -> T) = Work<T> { next ->
        later {
            try { val result = what(); main { next(result) } } catch (e: Exception) { main { tellUser(if (title == 0) null else app.getString(title), e.message ?: e.toString()) } }
        }
    }

    fun tellUser(title: String?, text: String) {
        val screen = front ?: screens.lastOrNull()
        if (screen == null) Toast.makeText(app, listOfNotNull(title, text).joinToString("\n"), Toast.LENGTH_LONG).show() else screen.dialog(title, text, R.string.ok, 0) {}
    }

    private fun show(name: String) {
        if (name == "backstage://WikiListWindow") return app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val screen = front ?: screens.lastOrNull() ?: return
        screen.startActivity(Intent(screen, PartActivity::class.java).putExtra("name", name))
    }

    private fun reveal(from: Page, folder: File) {
        val uri = Paths.documentUri(folder)
        val screen = from.screen ?: screens.lastOrNull() ?: return
        try {
            screen.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri ?: throw IllegalArgumentException(), DocumentsContract.Document.MIME_TYPE_DIR).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        } catch (e: Exception) { tellUser(null, folder.path) }
    }

    // ---- Wikis ----

    /** `listed` is the address the wiki has in the list, if it is there already. */
    fun open(from: Screen?, path: String, listed: String? = null) {
        val file = File(path).let { if (it.name == "tiddlywiki.info") it.parentFile!! else it }
        val intent = Intent(app, WikiActivity::class.java).setData(Uri.Builder().scheme("tiddlydesktop").authority("wiki").path(file.path).build()).putExtra("listed", listed)
        // Every wiki is a card of its own among the recent apps. One that is open already comes to the front.
        (from ?: app).startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NEW_DOCUMENT))
    }

    private fun clone(from: Page, source: String, dest: String) {
        val open = windows.keys.toList()
        work(from, R.string.not_created) {
            // Android's dialog has already made an empty file with the new name. That is no wiki to keep a backup of.
            File(dest).let { if (it.isFile && it.length() == 0L) it.delete() }
            Brain.call("copy", mapOf("source" to source, "dest" to dest, "open" to JSONArray(open)), if (Page.elsewhere(source)) download(source) else null) as JSONObject
        }.then { made ->
            if (!made.isNull("note")) tellUser(null, made.getString("note"))
            open(from.screen, made.getString("path"))
        }
    }

    /** Android knows this device's certificates and proxies, Node does not. An empty answer means: not reachable. */
    private fun download(url: String): String {
        try {
            val connection = URL(url).openConnection() as HttpURLConnection
            connection.connectTimeout = 10000
            connection.readTimeout = 20000
            return connection.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
        } catch (e: java.io.IOException) { return "" }
    }

    /** Any thread but the main one: a page waits for a picture here. */
    fun mayShow(page: Page, wiki: Wiki, file: File): Boolean {
        fun answer() = Brain.call("may-show", mapOf("wiki" to wiki.path, "file" to file.path))
        val now = answer()
        if (now != "ask" || wiki.refused) return now == "yes"
        val folder = file.parent!! + "/"
        var first = false
        val wait = synchronized(wiki.asking) { wiki.asking.getOrPut(folder) { first = true; CountDownLatch(1) } }
        if (first) main {
            val screen = page.screen
            if (screen == null) { wait.countDown(); return@main }
            screen.dialog(app.getString(R.string.show_from, wiki.title), folder, R.string.allow, R.string.deny) { yes ->
                later {
                    if (yes) quietly { Brain.call("grant", mapOf("wiki" to wiki.path, "target" to folder)) } else wiki.refused = true
                    wait.countDown()
                }
            }
        }
        wait.await()
        return answer() == "yes"
    }

    fun external(page: Page, url: String) {
        try { (page.screen ?: app).startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { tellUser(null, app.getString(R.string.no_app)) }
    }

    fun openLink(from: Page, url: String) {
        val page = if (from.place == null) from.opener ?: from else from // a window that is not shown can not ask anything
        if (Page.elsewhere(url) && Uri.parse(url).host?.endsWith(Page.DOMAIN) != true) return external(page, url)
        val file = if (url.startsWith("file:")) Uri.parse(url).path?.let { File(it) } else null
        if (file != null && file.exists()) {
            work(page, 0) { (Brain.call("inspect", mapOf("path" to file.path)) as JSONObject).isNull("found") }.then { other -> if (other) reveal(page, file.parentFile!!) else open(page.screen, file.path) }
            return
        }
        if (Regex("^(?:javascript|data|file|content|intent|https?):", RegexOption.IGNORE_CASE).containsMatchIn(url)) return
        page.screen?.dialog(R.string.open_link, url.take(500), R.string.open, R.string.cancel) { if (it) external(page, url) }
    }
}
