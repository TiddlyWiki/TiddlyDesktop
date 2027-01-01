package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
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
    /** The same, but one after the other: what is not saved yet must not be overtaken by something older. */
    private val line = Executors.newSingleThreadExecutor()
    fun inLine(what: () -> Unit) { line.execute { quietly(what) } }

    fun start(app: Application) {
        this.app = app
        ghost = File(app.filesDir, "wiki-list.ghost.html")
        if (app.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        Speech.prepare(app)
        Brain.prepare(app)
        Brain.onEvent = { event, value ->
            if (event == "arrived") (value as JSONObject).let { how -> main { windows[how.getString("path")]?.let { page ->
                // A folder wiki gets most things from its server without being loaded again
                if (how.getBoolean("pull")) later { if (page.live) page.task("pull") } else { if (how.getBoolean("restart")) page.restart = true; arrived(page) }
            } } }
            else if (event == "pictures") (value as JSONObject).let { what -> main { windows[what.getString("path")]?.let { page -> later { if (page.live) page.task("pictures", what.getJSONArray("places")) } } } }
            else if (event == "network-problem") main { (value as JSONObject).let { tellUser(say("Phone/NotReachable", it.getString("title")), it.getString("message")) } }
            else if (event == "save-outside") main { saveOutside(value as JSONObject) }
            else tell(event, value)
        }
        // One that Android has ended meanwhile, and that is there again, knows nothing of this any more
        Brain.onReady = { inLine { wikis?.let { Brain.call("wikis", mapOf("list" to it)) }; Brain.call("seen", mapOf("yes" to seen)) } }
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
    fun stopServer(wiki: Wiki, lost: Boolean = false) = if (wiki.kind == "folder") later { quietly { Brain.call("stop-folder", mapOf("window" to wiki.window)) } }
        else inLine { Brain.call("closed", mapOf("window" to wiki.window, "id" to wiki.id, "lost" to lost)) }
    /** The page of a wiki is being loaded. Whatever a sync has brought, this page will have it, unless its server has to start again for that. */
    fun upToDate(page: Page) { if (!page.restart) behind.remove(page) }
    /** The page of a file wiki is being loaded: from now on, the save guard looks after the file. */
    fun loaded(page: Page, wiki: Wiki) {
        upToDate(page)
        val lost = page.lost || page.discard
        page.lost = false
        page.brought = false
        inLine { Brain.call("loaded", wiki.names + mapOf("lost" to lost)) }
    }
    fun pagesOf(wiki: Wiki) = (windows.values + family.values).filter { it.wiki?.url == wiki.url }

    // ---- What is not saved yet ----

    /** The address of a wiki's favicon, or "" when it has none. Node tells the list. */
    fun icon(wiki: Wiki, address: String) = inLine { Brain.call("icon", mapOf("path" to wiki.path, "kind" to wiki.kind, "url" to wiki.url), address) }

    fun draft(page: Page, text: String?) {
        val wiki = page.wiki!!
        val whole = text != null && page.brought // it has what was brought back
        if (whole) page.brought = false
        inLine {
            Brain.call("draft", mapOf("id" to wiki.id, "some" to (text != null)), text)
            if (whole) Brain.call("drafts-decided", mapOf("id" to wiki.id))
        }
    }
    /** What earlier pages have left behind is safe elsewhere, or not wanted. */
    fun settled(wiki: Wiki) = inLine { Brain.call("drafts-decided", mapOf("id" to wiki.id)) }
    /** An earlier page of this wiki has not been able to save everything. This one has started, and can say what of that it does not have. */
    fun offer(page: Page) = inLine {
        val wiki = page.wiki!!
        val earlier = Brain.call("drafts", mapOf("id" to wiki.id)) as JSONArray
        if (earlier.length() == 0) return@inLine
        val left = page.task("unsaved", "left", earlier) as? JSONObject ?: return@inLine
        val titles = left.getJSONArray("titles")
        if (titles.length() == 0 && left.getInt("unreadable") == 0) { Brain.call("drafts-decided", mapOf("id" to wiki.id)); return@inLine }
        val names = (0 until minOf(8, titles.length())).joinToString("\n") { titles.getString(it) } + if (titles.length() > 8) "\n…" else ""
        val time = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT, Speech.locale).format(java.util.Date(left.getLong("time")))
        main {
            val some = titles.length() > 0
            page.screen?.choice(say("Phone/LeftBehind"), say("Unsaved/Closed", wiki.title) + " " + if (some) say("Unsaved/KeptFrom", time) + "\n\n" + names else say("Unsaved/Locked"),
                if (some) "Unsaved/Bring" else null, "Unsaved/NotNow", "Unsaved/Throw") {
                if (it == "Unsaved/Throw") settled(wiki)
                if (it == "Unsaved/Bring") later { page.task("unsaved", "bring", earlier); page.brought = true }
            }
        }
    }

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
        if (child.place == null) return dropped(child)
        child.run("document.body?document.body.childNodes.length:0") { count ->
            if (count == null || count == "null" || count == "0") (child.place as? PartActivity)?.finish() ?: closed(key)
        }
    }
    /** The page has closed its window itself. */
    fun closing(child: Page) { (child.place as? PartActivity)?.finish() ?: dropped(child) }
    /** Not on the screen yet, see `adopt`. It is still busy with what has ended it, so it goes a moment later. */
    private fun dropped(child: Page) {
        val key = family.entries.find { it.value === child }?.key ?: return
        if (key.startsWith("part-") && child.place == null) { family.remove(key); handler.post { child.view.destroy() } }
    }
    fun part(name: String) = family[name]
    fun windowOf(opener: Page, number: Int) = family.values.find { it.opener === opener && it.number == number }
    fun closed(name: String) { if (name.startsWith("part-")) family.remove(name)?.view?.destroy() }

    fun started(screen: Screen) {
        screens.remove(screen)
        screens.add(screen)
        shelter()
        seen(true)
    }
    fun stopped(screen: Screen) {
        screens.remove(screen)
        if (front === screen) front = null
        shelter()
        // What has just been saved shall still get to the computer, and many are back in a moment
        if (screens.isEmpty()) handler.postDelayed({ if (screens.isEmpty()) seen(false) }, 20000)
    }

    // ---- Sync with a computer, see devices.js ----

    /** The wikis in the list, as the backstage wiki has said it the last time. */
    @Volatile private var wikis: JSONArray? = null
    @Volatile private var seen = true
    /** Can the app be seen? Only then does it keep a connection. */
    private fun seen(yes: Boolean) {
        if (seen == yes) return
        seen = yes
        inLine { if (yes || Brain.awake) Brain.call("seen", mapOf("yes" to yes)) }
    }

    /**
     * Pages whose file a sync or another program has written to. They get the tiddlers that are different. If TiddlyWiki can not take them in while it runs, they are loaded again
     * at the same place as soon as nobody is in the middle of something. If there is something unsaved, both are brought together when it is saved, and the page
     * gets the rest after that. As on the desktop, see care.js.
     */
    private val behind = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<Page, Boolean>())
    private var watching = false
    private fun arrived(page: Page) {
        behind.add(page)
        refresh(page)
        if (!watching) { watching = true; handler.postDelayed(::again, 2000) }
    }
    private fun again() {
        behind.toList().forEach { if (windows[it.wiki!!.path] === it) refresh(it) else behind.remove(it) }
        watching = behind.isNotEmpty()
        if (watching) handler.postDelayed(::again, 2000)
    }
    private fun calm(page: Page): Boolean {
        val screen = page.place as? WikiActivity ?: return false
        return page.live && !page.leaving && page.back == null && page.printed == null && !screen.wide && screen.panel?.shown != true && (screen !== front || android.os.SystemClock.uptimeMillis() - screen.used > 2500) && family.values.none { it.opener === page }
    }
    /** Not for the main thread. */
    private fun bring(page: Page): Boolean {
        val wiki = page.wiki ?: return false
        if (wiki.kind == "folder" || page.task("dirty") != false) return false
        val window = mapOf("window" to wiki.window)
        try {
            val news = Brain.call("news", window) as? JSONObject ?: return false
            if (!page.live || page.task("bring", news) != true) return false
            if (Brain.call("took", window) == true) behind.remove(page)
            return true
        } catch (e: Exception) { return false } // the window has been closed meanwhile
    }
    private fun refresh(page: Page) {
        if (page.refreshing || !page.live || page.leaving || page.back != null) return
        val calm = calm(page)
        page.refreshing = true
        later {
            var goes = false
            try {
                if (bring(page) || !calm) return@later
                val sound = (app.getSystemService(android.content.Context.AUDIO_SERVICE) as android.media.AudioManager).isMusicActive
                if (page.task("dirty") != false || page.task("busy", sound, true) != false) return@later
                // It would ask for its password again, so it is for the user to say when. See `look`.
                if (page.task("secret") != false) { behind.remove(page); main { if (page.place === front) look(page) }; return@later }
                val place = page.task("place") as? JSONObject ?: return@later
                val done = CountDownLatch(1)
                main { (page.place as? WikiActivity)?.let { if (it === front) it.cover(page) { done.countDown() } else done.countDown() } ?: done.countDown() }
                done.await(2, java.util.concurrent.TimeUnit.SECONDS)
                goes = page.task("dirty") == false
                if (goes && page.restart) { page.restart = false; quietly { Brain.call("restart-folder", mapOf("window" to page.wiki!!.window)) } }
                main {
                    page.refreshing = false
                    if (!goes || !calm(page)) return@main (page.place as? WikiActivity)?.uncover() ?: Unit
                    page.back = place
                    // With only another part after the # the page would not be loaded again
                    val story = if (place.has("story")) "#:" + Uri.encode(place.getString("story"), "!'()*~") else "#"
                    page.run("try{history.replaceState(null,''," + JSONObject.quote(story) + ")}catch(e){}") { page.reload() }
                }
            } finally { if (!goes) main { page.refreshing = false } }
        }
    }
    /** The page is there again. Back to the place where it was, and then the picture in front of it can go. */
    fun returned(page: Page, place: JSONObject) = later {
        page.task("back", place)
        for (i in 0 until 20) { if ((page.task("place") as? JSONObject)?.optDouble("y").let { it == null || Math.abs(it - place.optDouble("y")) < 2 }) break; Thread.sleep(50) }
        main { page.back = null; (page.place as? WikiActivity)?.uncover() }
    }

    /** The code that a computer shows, or null. Not for the main thread. */
    private fun scan(from: Page): String? {
        val done = CountDownLatch(1)
        var code: String? = null
        main {
            val screen = from.screen ?: return@main done.countDown()
            screen.ask(Intent(screen, ScanActivity::class.java)) { _, data -> code = data?.getStringExtra("code"); done.countDown() }
        }
        done.await()
        return code
    }
    /** Without access to files there is nothing to sync. Asks for it if need be. Not for the main thread. */
    private fun reachable(from: Page) {
        val done = CountDownLatch(1)
        var yes = Paths.allowed(app)
        if (yes) return
        main { from.screen?.let { Paths.whenAllowed(it, denied = { done.countDown() }) { yes = true; done.countDown() } } ?: done.countDown() }
        done.await()
        if (!yes) throw Brain.Problem(say("Phone/NoAccess"))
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
            // A field that a page puts the cursor into gets the keyboard only if the page has it
            "searching" -> list?.view?.let { view ->
                view.requestFocus()
                view.post { (app.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager).showSoftInput(view, 0) }
            }
            "tiddlydesktop-x-ready" -> Notes.deliver()
            "restart" -> restart()
            "open" -> open(from.screen, first!!, if (args.isNull(2)) null else args.getString(2))
            "drop" -> args.getJSONArray(1).let { for (i in 0 until it.length()) open(from.screen, it.getString(i)) }
            "show" -> show(first!!)
            "hide" -> screens.filterIsInstance<PartActivity>().filter { it.name == first }.forEach { it.finish() }
            "remove" -> {
                val page = windows.values.find { it.wiki!!.url == first }
                if (page == null) { first!!.substringAfter("://").let { Pictures.forget(it); Fingers.forget(it) }; tell("wiki-removed", first) } else { page.wiki!!.remove = true; (page.screen as? WikiActivity)?.leave() }
            }
            "reveal" -> reveal(from, File(first!!).let { if (it.isDirectory) it else it.parentFile!! })
            "backups" -> work(from, null) { Brain.call("backups", mapOf("path" to first)) as String }.then { reveal(from, File(it)) }
            "open-item" -> reveal(from, Brain.data)
            "external" -> if (Page.elsewhere(first!!)) external(from, first)
            "internal-page" -> tellUser(null, say("NoPage", first ?: ""))
            "wikis" -> { wikis = args.getJSONArray(1); inLine { Brain.call("wikis", mapOf("list" to wikis)) } }
            // A link to a wiki that is not in the list
            "no-wiki" -> tellUser(say("Wiki/NotInList", args.getJSONObject(1).getString("name")), say("Phone/NotInListHint"))
            "link-found" -> args.getJSONObject(1).let { looking.remove(it.getInt("n"))?.invoke(it) }
            "clone" -> clone(from, first!!, args.getString(2))
            "create" -> create(from, first!!, args.getString(2))
            "settings" -> { Options.remember(args.getJSONObject(1).optJSONObject("own")); inLine { Brain.call("state", mapOf("section" to "settings", "value" to args.getJSONObject(1))) } }
            // The backstage wiki has started, or speaks another language now
            "language" -> args.getJSONObject(1).let { speech -> later { Speech.use(speech); NoteWidget.refresh(app); quietly { Brain.call("language", text = speech.toString()) } } }
            // The colour of our pages, for the space around them and before they are there
            "background" -> { Options.ground(first!!); screens.filterIsInstance<PartActivity>().forEach { it.ground() } }
        }
    }
    private fun quietly(what: () -> Unit) { try { what() } catch (e: Exception) { android.util.Log.w("TiddlyDesktop", e) } }

    private class Work<T>(val run: ((T) -> Unit) -> Unit) { fun then(next: (T) -> Unit) = run(next) }
    /** Something that takes a moment. Goes on afterwards on the main thread, or tells the user why not. */
    private fun <T> work(page: Page, title: String?, what: () -> T) = Work<T> { next ->
        later {
            try { val result = what(); main { next(result) } } catch (e: Exception) { main { tellUser(title?.let { say(it) }, e.message ?: e.toString()) } }
        }
    }

    fun tellUser(title: String?, text: String) {
        val screen = front ?: screens.lastOrNull()
        if (screen == null) Toast.makeText(app, listOfNotNull(title, text).joinToString("\n"), Toast.LENGTH_LONG).show() else screen.dialog(title, text, "OK", null) {}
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

    // ---- Wikis: what the backstage asks and waits for, the same as on the desktop ----

    fun ask(from: Page, id: Int, name: String, args: JSONArray) = later {
        val reply = JSONObject()
        try { reply.put("result", answerTo(from, name, args) ?: JSONObject.NULL) } catch (e: Exception) { reply.put("error", e.message ?: e.toString()) }
        main { from.answered(id, reply) }
    }

    private fun answerTo(from: Page, name: String, args: JSONArray): Any? {
        when (name) {
            "open-at" -> unlocked(from, args.getString(0))?.task("open", args.getString(1))
            "put" -> return (unlocked(from, args.getString(0)) ?: throw Brain.Problem(say("Wiki/OpenFailed"))).task("put", args.getJSONArray(1), args.optBoolean(2)) ?: throw Brain.Problem(say("Wiki/NoTiddlers"))
            "decide" -> return decide(opened(from, args.getString(0)), args.getJSONObject(1))
            "update" -> return update(args.getString(0))
            "convert" -> return convert(from, args.getString(0), args.getString(1))
            "change-plugins" -> changePlugins(args.getString(0), args.getJSONArray(1), args.getJSONArray(2))
            "website" -> return website(from, args.getString(0), args.getString(1), args.getString(2))
            "edition" -> return fromEdition(from, args.getString(0), args.getString(1) == "folder", args.getString(2))
            "copy-link" -> copyLink(args.getString(0), args.getString(1))
            "copy-address" -> copyLink(args.getString(0), args.getString(1), "address-text")
            "history-back" -> {
                val page = opened(from, args.getString(0))
                Brain.call("go-back", mapOf("window" to page.wiki!!.window, "n" to args.getInt(1)))
                again(page)
            }
            "history-save" -> {
                val done = CountDownLatch(1)
                var target: String? = null
                main { Chooser.saveAsOrFolder(from, args.getString(2), true) { target = it; done.countDown() } }
                done.await()
                if (target != null) Brain.call("version", mapOf("url" to args.getString(0), "n" to args.getInt(1), "target" to target))
                return target
            }
            "notes-taken" -> Notes.taken(args.getJSONArray(0))
            "scan-code" -> return scan(from)
            "sync-join", "sync-link" -> { reachable(from); return Brain.call("answer", mapOf("name" to name, "args" to args)) }
            else -> return Brain.call("answer", mapOf("name" to name, "args" to args))
        }
        return null
    }

    /** What is on the disk has to be what is in the window before something is made from it. Not for the main thread. */
    private fun saved(page: Page?) {
        val wiki = page?.wiki ?: return
        // It is just closing
        for (i in 1..80) if (page.leaving && windows[wiki.path] === page) Thread.sleep(100)
        if (windows[wiki.path] !== page) return
        if (wiki.kind != "folder") { if (page.task("dirty") != false) throw Brain.Problem(say("Wiki/SaveFirst", wiki.title)); return }
        val done = CountDownLatch(1)
        main { page.onSynced = { done.countDown() }; page.run("window.__td?(__td.leave(\"${page.token}\"),1):0") }
        done.await(8, java.util.concurrent.TimeUnit.SECONDS)
    }

    /** Puts the TiddlyWiki that comes with the app into a wiki. */
    private fun update(url: String): Any? {
        val path = url.substringAfter("://")
        saved(windows[path])
        val page = windows[path]
        val made = Brain.call("update", (page?.wiki ?: Wiki(path, url, "tw5", false)).names)
        if (page != null) main { page.reload() }
        return made
    }

    /** Puts plugins, themes and languages into a wiki, and takes others out, by their titles. */
    private fun changePlugins(url: String, add: JSONArray, remove: JSONArray) {
        val path = url.substringAfter("://")
        saved(windows[path])
        val page = windows[path]
        Brain.call("change-plugins", (page?.wiki ?: Wiki(path, url, if (url.startsWith("wikifolder:")) "folder" else "tw5", false)).names + mapOf("add" to add, "remove" to remove))
        page?.wiki?.socket = null
        if (page != null) main { page.reload() }
    }

    /** A file becomes a folder, or the other way round. The wiki stays as it is, this makes another one. */
    private fun convert(from: Page, url: String, dest: String): String {
        val path = url.substringAfter("://")
        saved(windows[path])
        clear(dest)
        return made(from, Brain.call("convert", mapOf("path" to path, "dest" to dest, "folder" to url.startsWith("wikifolder:"))) as JSONObject)
    }

    private val publish by lazy { "(function(module){" + app.assets.open("publish.js").use { it.readBytes().toString(Charsets.UTF_8) } + "\nreturn module.exports})({})" }
    /** A wiki as a website: its own page makes the pages, and Node writes them. The same as on the desktop, see brain/website.js. */
    private fun website(from: Page, url: String, chosen: String, tag: String): Any? {
        val there = windows[url.substringAfter("://")]
        val page = there?.takeIf { it.live && !it.locked } ?: unlocked(from, url) ?: throw Brain.Problem(say("Website/Interrupted"))
        if (page.wiki!!.kind == "classic") throw Brain.Problem(say("Make/OnlyTiddlyWiki5"))
        fun answer(name: String, vararg args: Any?) = Brain.call("answer", mapOf("name" to name, "args" to JSONArray(args)))
        val options = answer("website-start", url, chosen, tag)
        val all = (page.result("$publish(\"start\",$options)") as JSONObject).getInt("pages")
        if (all == 0) throw Brain.Problem(say("Website/Nothing"))
        while (true) {
            // Too much for a header, so it goes the way that wikis go
            val part = page.result("$publish(\"next\")") ?: break
            tell("website", JSONObject().put("url", url).put("n", Brain.call("website-take", mapOf("url" to url), part.toString())).put("all", all))
        }
        val made = answer("website-end", url, all)
        // Opened only for this: back to where the user has come from
        if (there == null) main { if (windows[page.wiki.path] === page) (page.screen as? WikiActivity)?.leave() }
        return made
    }

    private fun fromEdition(from: Page, edition: String, folder: Boolean, dest: String): String {
        clear(dest)
        return made(from, Brain.call("edition", mapOf("edition" to edition, "folder" to folder, "dest" to dest)) as JSONObject)
    }
    private fun made(from: Page, made: JSONObject): String {
        main {
            open(from.screen, made.getString("path"))
            if (made.optString("note").isNotEmpty()) handler.postDelayed({ tellUser(say("Wiki/NewReady"), made.getString("note")) }, 1200)
        }
        return made.getString("path")
    }

    /** Any thread. */
    fun copyLink(url: String, title: String, how: String = "link-text") = later {
        quietly {
            val text = Brain.call("answer", mapOf("name" to how, "args" to JSONArray(listOf(url, title)))) as String
            main { copy(title, text) }
        }
    }
    fun copy(title: String, link: String) {
        (app.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager).setPrimaryClip(android.content.ClipData.newPlainText(title, link))
        // Later versions say so themselves
        if (android.os.Build.VERSION.SDK_INT < 33) Toast.makeText(app, say("Phone/LinkCopied"), Toast.LENGTH_SHORT).show()
    }

    /** Tiddlers in the other wikis, for a link that is being written. The backstage wiki knows which wikis there are, and what they are called. */
    private val looking = HashMap<Int, (JSONObject) -> Unit>()
    private var looked = 0
    fun lookUp(query: String, from: String, writing: JSONObject, then: (JSONArray) -> Unit) {
        val n = ++looked
        looking[n] = { then(it.getJSONArray("hits")) }
        startBackstage()
        tell("link-search", mapOf("n" to n, "query" to query, "from" to from, "writing" to writing))
    }
    /** What the address may become that somebody is writing, see app/src/brain/suggest.js. all: also the tiddlers of all wikis */
    fun suggest(at: JSONObject, from: String, all: Boolean, then: (JSONObject) -> Unit) {
        val n = ++looked
        looking[n] = then
        startBackstage()
        tell("link-suggest", mapOf("n" to n, "at" to at, "from" to from, "all" to all))
    }

    /** The page of a wiki in the list, opened if need be, once it can be worked with. Not for the main thread. */
    private fun opened(from: Page, url: String): Page {
        val path = url.substringAfter("://")
        main { open(from.screen, path, url) }
        for (i in 0 until 500) {
            windows[path]?.let { if (it.live) return it }
            Thread.sleep(50)
        }
        throw Brain.Problem(say("Wiki/NotOpened"))
    }
    /** The same, and an encrypted wiki has been opened with its password. That takes as long as the user needs for it. null: the user has closed it instead. */
    private fun unlocked(from: Page, url: String): Page? {
        val page = opened(from, url)
        while (page.locked || !page.live) {
            if (page.leaving || windows[url.substringAfter("://")] !== page) return null
            Thread.sleep(100)
        }
        return page
    }

    /** Loads a wiki again whose file is the one that counts. */
    private fun again(page: Page) = main { page.discard = true; page.reload() }

    private fun decide(page: Page, choices: JSONObject): Any? {
        val window = mapOf("window" to page.wiki!!.window)
        if (choices.optString("whole") == "both") return Brain.call("beside", window).also { again(page) }
        Brain.call("decide", window + mapOf("choices" to choices))
        val saves = page.saves
        page.decided = true
        page.task("save")
        for (i in 0 until 100) if (page.saves == saves) Thread.sleep(50)
        if (page.saves == saves) { page.decided = false; throw Brain.Problem(say("Wiki/StillNotSaved")) }
        // Nothing has come from the other side, so there is nothing to load
        main { handler.postDelayed({ page.decided = false }, 1000) }
        return null
    }

    /** Both sides are in the file now, but the page shows only its own. That is nothing to ask about, unless it would have to ask for its password again. */
    fun bringIn(page: Page, titles: JSONArray) = later { val secret = page.task("secret") != false; main { bringIn(page, titles, secret) } }
    private fun bringIn(page: Page, titles: JSONArray, secret: Boolean) {
        if (!page.decided && !secret) return arrived(page)
        if (page.decided) { page.decided = false; again(page); return }
        val names = (0 until minOf(8, titles.length())).joinToString("\n") { titles.getString(it) } + if (titles.length() > 8) "\n…" else ""
        page.screen?.dialog(say("Changed/Outside", page.wiki!!.title), say("Changed/BroughtIn") + "\n\n" + names + "\n\n" + say("Changed/WhenLoaded"), "Changed/LoadAgain", "Later") { if (it) page.reload() }
    }

    /** The user comes back to a wiki, or is in it: has something else changed its file meanwhile? Only a wiki with a password is not simply loaded again, see `refresh`. */
    fun look(page: Page) {
        val wiki = page.wiki ?: return
        if (wiki.kind == "folder" || !page.live || page in behind) return
        later {
            quietly {
                // With unsaved changes, both sides are brought together when the wiki is saved. Ask for these first: a save
                // between the two questions would look like a change from outside.
                if (page.task("dirty") != false || page.task("secret") != true || Brain.call("changed", mapOf("window" to wiki.window)) != true) return@quietly
                main { page.screen?.dialog(say("Changed/Outside", wiki.title), say("Changed/OutsideHint"), "Changed/LoadAgain", "Changed/GoOn") { if (it) page.reload() } }
            }
        }
    }


    /** `listed` is the address the wiki has in the list, if it is there already. */
    fun open(from: Screen?, path: String, listed: String? = null) {
        val file = File(path).let { if (it.name == "tiddlywiki.info") it.parentFile!! else it }
        val intent = Intent(app, WikiActivity::class.java).setData(Uri.Builder().scheme("tiddlydesktop").authority("wiki").path(file.path).build()).putExtra("listed", listed)
        // Every wiki is a card of its own among the recent apps. One that is open already comes to the front.
        (from ?: app).startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NEW_DOCUMENT))
    }

    /** Android's dialog has already made an empty file with the new name. That is no wiki to keep a backup of. */
    private fun clear(dest: String) { File(dest).let { if (it.isFile && it.length() == 0L) it.delete() } }

    /** kind: "file" or "folder" */
    private fun create(from: Page, kind: String, dest: String) = work(from, "Wiki/NotCreated") {
        clear(dest)
        Brain.call("create", mapOf("path" to dest, "kind" to kind)) as String
    }.then { open(from.screen, it) }

    private fun clone(from: Page, source: String, dest: String) {
        val open = windows.keys.toList()
        work(from, "Wiki/NotCreated") {
            clear(dest)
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

    /** A wiki folder has tiddlers from other folders, and its server waits to hear whether it may write there. */
    private fun saveOutside(asked: JSONObject) {
        val page = windows[asked.getString("path")]
        val screen = page?.screen
        fun answer(yes: Boolean) = later { quietly { Brain.call("save-outside", mapOf("window" to asked.getString("window"), "yes" to yes)) } }
        if (screen == null) { answer(false); return }
        screen.dialog(say("Wiki/SaveOutside", page.wiki!!.title), asked.getString("text"), "Allow", "DontAllow") { answer(it) }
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
            screen.dialog(say("Wiki/ShowFiles", wiki.title), folder, "Allow", "DontAllow") { yes ->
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
        try { (page.screen ?: app).startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { tellUser(null, say("Phone/NoApp")) }
    }

    fun openLink(from: Page, url: String) {
        val page = if (from.place == null) from.opener ?: from else from // a window that is not shown can not ask anything
        if (Page.elsewhere(url) && Uri.parse(url).host?.endsWith(Page.DOMAIN) != true) return external(page, url)
        // To a tiddler in another wiki. The backstage wiki knows which wikis there are, see links.js.
        fun follow() { startBackstage(); tell("link", mapOf("link" to url, "from" to from.wiki?.url)) }
        if (from.wiki != null && url.startsWith("tiddlydesktop:", true)) return follow()
        val file = Page.fileAt(url, from.wiki)
        if (file != null && file.exists()) {
            work(page, null) { Brain.call("inspect", mapOf("path" to file.path)) as JSONObject }.then { found ->
                if (!found.isNull("found")) return@then if (from.wiki != null && url.contains("#")) follow() else open(page.screen, file.path)
                val screen = page.screen
                if (found.getBoolean("document") && screen != null && Documents.show(screen, file)) return@then
                reveal(page, if (file.isDirectory) file else file.parentFile!!)
            }
            return
        }
        if (Regex("^(?:javascript|data|file|content|intent|https?):", RegexOption.IGNORE_CASE).containsMatchIn(url)) return
        page.screen?.dialog(say("Phone/OpenLink"), url.take(500), "Open", "Cancel") { if (it) external(page, url) }
    }
}
