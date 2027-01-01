package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.content.Intent
import android.content.MutableContextWrapper
import android.graphics.Bitmap
import android.net.Uri
import android.os.Message
import android.util.Base64
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.SequenceInputStream
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** A wiki that is open. */
class Wiki(val path: String, val url: String, val kind: String, twice: Boolean) {
    val id = java.security.MessageDigest.getInstance("SHA-256").digest(path.toByteArray()).joinToString("") { "%02x".format(it) }.take(16)
    val window = java.util.UUID.randomUUID().toString() // the same wiki opened again is another one
    var title = File(path).name
    /*
     * A single-file wiki lives at its real file:// address, as it always has: Classic only saves there, and TiddlyWiki 5 only
     * offers external attachments there. TW5 before 5.1.23 trips over a % in its address, so it sees one without.
     * Written with the characters that TiddlyWiki leaves as they are: it compares this address with those of other files.
     */
    val seen = if (twice) path.replace("%", "_") else path
    val address = if (kind == "folder") "https://$id${Page.DOMAIN}/" else "file://" + Uri.encode(seen, "/;,:@&=+\$")
    @Volatile var socket: String? = null
    @Volatile var refused = false
    var remove = false
    /** What the helper process needs to know about a wiki. */
    val names get() = mapOf("window" to window, "id" to id, "path" to path, "url" to url, "kind" to kind)
    val asking = HashMap<String, java.util.concurrent.CountDownLatch>()
    /** The user has said that it may see where the device is. */
    var located = false
    /** Who waits for that answer. */
    val locating = ArrayList<(Boolean) -> Unit>()
}

/**
 * A web page and what it may do. role: "list" shows the wiki list, "backstage" boots the backstage wiki, "wiki" is one of
 * the user's wikis, "part" a window that one of these has opened and fills by itself.
 */
class Page(val role: String, val wiki: Wiki?, val name: String = "") {
    companion object {
        const val DOMAIN = ".tiddlydesktop.internal"
        const val BACKSTAGE = "https://backstage$DOMAIN/"
        const val IDENTITY = "https://com.tiddlywiki.tiddlydesktop"
        private val random = SecureRandom()
        private val script by lazy { Shell.app.assets.open("page.js").use { it.readBytes().toString(Charsets.UTF_8) }.split("__CONFIG__") }
        private val ELSEWHERE = Regex("^(?:https?|mailto|tel):", RegexOption.IGNORE_CASE)
        fun elsewhere(url: String) = ELSEWHERE.containsMatchIn(url)
        private val SHOWN = Regex("^(?:image/(?:png|jpeg|gif|webp|bmp|svg\\+xml|x-icon|avif)|text/(?:plain|html|css|xml|javascript)|audio/.+|video/.+|application/(?:json|xml|xhtml\\+xml|javascript))$")
        /** The file that an address leads to: a real one, or one in a wiki folder, which has it at an address of its own. */
        fun fileAt(url: String, wiki: Wiki?): File? {
            val path = Uri.parse(url).path ?: return null
            if (url.startsWith("file:")) return File(path)
            if (wiki?.kind != "folder" || !url.startsWith(wiki.address) || !path.startsWith("/files/")) return null
            return File(wiki.path, path).takeIf { it.canonicalFile.startsWith(File(wiki.path).canonicalFile) }
        }
        /** A file that a page can not show, such as a PDF. In a new window there would be nothing at all. */
        private fun foreign(url: String, wiki: Wiki): Boolean {
            val file = fileAt(url, wiki) ?: return false
            return file.exists() && (file.isDirectory || !SHOWN.matches(android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: ""))
        }
        /** Does this look like the address of a wiki? A link in a new window shows other files there, if it can. Quick enough for the main thread. */
        private fun toWiki(url: String): Boolean {
            if (url.startsWith("tiddlydesktop:", true)) return true
            val file = File(if (url.startsWith("file:")) Uri.parse(url).path ?: return false else return false)
            if (file.isDirectory) return File(file, "tiddlywiki.info").exists()
            if (!Regex("html?|hta|twd?", RegexOption.IGNORE_CASE).matches(file.extension)) return false
            return try { file.inputStream().use { input -> val bytes = ByteArray(65536); val n = input.read(bytes); n > 0 && String(bytes, 0, n, Charsets.ISO_8859_1).contains("tiddlywiki", true) } } catch (e: java.io.IOException) { false }
        }
    }

    val context = MutableContextWrapper(Shell.app)
    val view = PageView(context)
    val token = ByteArray(16).also { random.nextBytes(it) }.joinToString("") { "%02x".format(it) }
    /** The screen this page is in. */
    val place get() = context.baseContext as? Screen
    /** The screen that speaks for this page. The backstage is never seen itself, so for it that is the one in front. */
    val screen get() = if (role == "backstage") Shell.front ?: place else place
    var opener: Page? = null
    /** Which of its opener's windows this is */
    var number = 0
    /** While Android's screen for printing is open: what comes after it, see Printing */
    var printed: (() -> Unit)? = null
    var leaving = false
    /** Whether there is something to see and to work with. */
    @Volatile var live = false
    /** What there is to see is only the form for the password of an encrypted wiki. */
    @Volatile var locked = false
    /** It has been given the password of the wiki, see Fingers */
    @Volatile var unlocked = false
    @Volatile var saves = 0
    /** Where the page was before a sync had it loaded again, until it is there again. */
    @Volatile var back: JSONObject? = null
    var refreshing = false
    /** A sync has changed which plugins the wiki folder takes, and its server reads them when it starts. */
    @Volatile var restart = false
    /** The user has just chosen between two versions, so the page is loaded again without another question. */
    @Volatile var decided = false
    /** The user has already said that what is in this page may go. */
    @Volatile var discard = false
    /** The user has said that what this page has not saved may be lost. */
    @Volatile var lost = false
    /** What an earlier page had not saved is in this one now, but not on the disk yet. */
    @Volatile var brought = false
    var onLeft: () -> Unit = {}
    var onSynced: () -> Unit = {}
    private val atFile = wiki != null && wiki.kind != "folder"
    private val bodies = ConcurrentHashMap<String, ByteArray>()
    private val counter = AtomicInteger()
    @Volatile private var nextName = ""
    @Volatile private var nextNumber = 0
    /** Open once the window that the page has just asked for is one of ours */
    @Volatile private var handing = CountDownLatch(1)
    /** Why the wiki has not been saved, when a page of ours is already asking the user about it. */
    @Volatile private var asked: String? = null

    init {
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = atFile
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            useWideViewPort = role != "part" // windows that TiddlyWiki fills do not say that they fit a phone
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
        }
        if (role != "part") view.addJavascriptInterface(Bridge(), "TDBridge")
        view.webViewClient = Client()
        view.webChromeClient = Chrome()
        view.setDownloadListener { url, _, disposition, type, _ -> Downloads.start(this, url, disposition, type) }
        view.setBackgroundColor(0)
        Sizes.apply(this)
    }

    fun run(code: String, then: (String?) -> Unit = {}) = view.evaluateJavascript(code) { then(it) }
    /** Hands a message to the page's scripts, the way Electron would. */
    fun tell(channel: String, vararg args: Any?) = run("window.__td&&__td.receive(" + (listOf(token, channel) + args).joinToString(",") { literal(it) } + ")")
    /** Runs one of the desktop's page-tasks.js in a wiki. For any thread but the main one, which has to do it. */
    fun task(name: String, vararg args: Any?): Any? {
        val done = java.util.concurrent.CountDownLatch(1)
        var result: Any? = null
        Shell.main { run("window.__td?__td.task(" + literal(token) + "," + literal(name) + "," + JSONArray(args.map { it ?: JSONObject.NULL }) + "):null") { result = decoded(it); done.countDown() } }
        done.await(10, java.util.concurrent.TimeUnit.SECONDS)
        return result
    }
    /** The same for a script that may take longer. It answers with an array of what it has to say, so that nothing at all means that the page has gone. */
    fun result(code: String): Any? {
        val done = java.util.concurrent.CountDownLatch(1)
        var result: JSONArray? = null
        Shell.main { run("[$code]") { result = decoded(it) as? JSONArray; done.countDown() } }
        for (i in 1..180) if (done.await(1, java.util.concurrent.TimeUnit.SECONDS) || Shell.windows[wiki?.path] !== this) break
        return (result ?: throw Brain.Problem(say("Website/Interrupted"))).get(0).takeIf { it != JSONObject.NULL }
    }
    fun answered(id: Int, reply: Any?) = run("__td.answer(" + literal(token) + "," + id + "," + literal(reply) + ")")
    fun reload() { live = false; view.reload() }
    /** With or without the clock and the navigation bar. The page itself stays as it is, and is told. */
    fun wholeScreen(yes: Boolean) {
        val screen = place ?: return tell("whole-screen", false)
        screen.wide = yes
        tell("whole-screen", yes)
    }
    private fun literal(value: Any?) = when (value) {
        null -> "null"
        is Map<*, *> -> JSONObject(value).toString()
        is String -> JSONObject.quote(value)
        else -> value.toString()
    }.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")

    // ---- What the page's scripts can call. These run on a thread of their own, and the page waits for the answer. ----

    inner class Bridge {
        @JavascriptInterface fun call(token: String, channel: String, args: String): String {
            if (token != this@Page.token) return "null"
            return literal(answer(channel, JSONArray(args)))
        }
        /** null when the wiki is on the disk, otherwise the reason why it is not. */
        @JavascriptInterface fun save(token: String, claimed: String?, text: String): String? {
            if (token != this@Page.token || wiki == null || wiki.kind == "folder") return say("Wiki/NoFile")
            return try {
                val reply = Brain.call("save", wiki.names + mapOf("claimed" to claimed), text) as JSONObject
                Pictures.saved(wiki, reply.getBoolean("encrypted"))
                if (reply.get("saved") != true) return reply.getString("saved").also { if (reply.getBoolean("asking")) asked = it }
                saves++
                if (brought) { brought = false; Shell.settled(wiki) }
                reply.optJSONArray("taken")?.let { if (it.length() > 0) Shell.bringIn(this@Page, it) }
                null
            } catch (e: Exception) { e.message ?: e.toString() }
        }
        @JavascriptInterface fun load(token: String, file: String): String? {
            if (token != this@Page.token || wiki == null || File(file).path != wiki.path) return null
            return try { File(wiki.path).readText() } catch (e: IOException) { null }
        }
        @JavascriptInterface fun ghost(token: String, name: String): String? {
            if (token != this@Page.token || role != "list") return null
            return try {
                if (name == Shell.ghost.name) Shell.ghost.readText() else Shell.app.assets.open(name).use { it.readBytes().toString(Charsets.UTF_8) }
            } catch (e: IOException) { null }
        }
        @JavascriptInterface fun saveGhost(token: String, text: String) {
            if (token != this@Page.token || role != "backstage") return
            val fresh = File(Shell.ghost.path + ".new")
            try { fresh.writeText(text); fresh.renameTo(Shell.ghost) } catch (e: IOException) { Log.w("TiddlyDesktop", "ghost", e) }
        }
        @JavascriptInterface fun stash(token: String, body: String, binary: Boolean): String? {
            if (token != this@Page.token) return null
            val id = counter.incrementAndGet().toString()
            bodies[id] = if (binary) Base64.decode(body, Base64.DEFAULT) else body.toByteArray()
            return id
        }
    }

    private fun answer(channel: String, args: JSONArray): Any? {
        val own = role == "list" || role == "backstage"
        fun text(i: Int) = if (args.isNull(i)) null else args.optString(i)
        when (channel) {
            "desktop" -> if (own) Shell.main { Shell.action(this, args.getString(0), args) }
            "desktop-choose" -> if (own) Shell.main {
                val options = args.getJSONObject(1)
                Chooser.saveAsOrFolder(this, if (options.isNull("saveAs")) null else options.getString("saveAs"), options.optString("accept") == ".html") {
                    answered(args.getInt(0), it)
                }
            }
            "desktop-ask" -> if (own) Shell.ask(this, args.getInt(0), args.getString(1), JSONArray((2 until args.length()).map { args.get(it) }))
            "wiki-unlocked" -> { locked = false }
            "wiki-live" -> if (role == "wiki" && !leaving) { locked = args.optBoolean(0); live = true; back?.let { Shell.returned(this, it) } ?: Shell.main { (place as? WikiActivity)?.live() } }
            // What is not saved, or nothing. The page does not wait for it to be written.
            "wiki-draft" -> if (atFile && !lost) { val draft = text(0); Shell.draft(this, draft) }
            "wiki-watched" -> if (atFile) Shell.offer(this)
            "synced" -> Shell.main { if (leaving) view.loadUrl("about:blank") else onSynced() }
            "a-language" -> return if (own) Brain.call("a-language", mapOf("name" to text(0), "whole" to args.optBoolean(1))) else null
            "wiki-not-saved" -> return say("Wiki/NotSaved")
            "is-folder" -> return own && File(args.getString(0)).isDirectory
            "trace" -> Trace.mark(args.getString(0))
            // The page asks for the whole screen, or has had enough of it
            "whole-screen" -> if (role == "wiki") Shell.main { wholeScreen(args.getBoolean(0)) }
            "window-name" -> { nextName = args.getString(0); nextNumber = args.getInt(1); handing = CountDownLatch(1) }
            "window-taken" -> handing.await(2, TimeUnit.SECONDS)
            // 0 is the page itself, everything else one of the windows it has opened
            "close-window" -> args.getInt(0).let { n -> Shell.main { Shell.windowOf(this, n)?.let { child -> Printing.afterwards(child) { Shell.closing(child) } } } }
            "print" -> args.getInt(0).let { n -> Shell.main { (if (n == 0) this else Shell.windowOf(this, n))?.let { Printing.start(it) } } }
            "path-of" -> return Chooser.pathOf(args.getString(0), args.getLong(1), if (args.optBoolean(2)) wiki else null)
            "colour" -> args.getInt(0).let { Shell.main { if (view.alpha == 1f) screen?.colour(it) } }
            "wiki-path" -> return wiki?.path
            "wiki-given" -> if (wiki != null && wiki.kind != "folder") text(0)?.let { file ->
                // Only what the user has really picked
                if (Chooser.picked(file)) try { Brain.call("grant", mapOf("wiki" to wiki.path, "target" to file)) } catch (e: Exception) { Log.w("TiddlyDesktop", "grant", e) }
            }
            // In a wiki folder, it goes where the wiki can show it
            "wiki-attach" -> args.getInt(0).let { id -> Shell.later {
                val file = text(1)
                val place = try {
                    if (wiki == null || wiki.kind != "folder" || file == null || !Chooser.picked(file)) null else Brain.call("attach", mapOf("wiki" to wiki.path, "file" to file)) as? String
                } catch (e: Exception) { Shell.main { Shell.tellUser(say("Wiki/NotAttached", File(file!!).name), e.message ?: e.toString()) }; null }
                Shell.main { answered(id, place) }
            } }
            "wiki-password-offer" -> args.getInt(0).let { id -> if (atFile) Fingers.offer(wiki!!) { Shell.main { answered(id, it) } } else Shell.main { answered(id, emptyMap<String, Any?>()) } }
            "wiki-password-give" -> args.getInt(0).let { id -> if (atFile) Fingers.give(this, wiki!!) { Shell.main { answered(id, it) } } else Shell.main { answered(id, "") } }
            "wiki-password-keep" -> { val typed = text(1); if (atFile) Fingers.keep(this, wiki!!, typed); args.getInt(0).let { id -> Shell.main { answered(id, null) } } }
            // The address of another wiki that somebody is writing, or null when it is over
            "wiki-writing" -> { val at = args.optJSONObject(0); Shell.main { (place as? WikiActivity)?.suggestions?.write(at) } }
            "wiki-icon" -> if (wiki != null) { val address = text(0) ?: ""; Shell.icon(wiki, address) }
        }
        return null
    }

    // ---- What the page gets to see ----

    /** Our script becomes the first thing in the page. The file itself never contains it. */
    private fun withScript(page: InputStream): InputStream {
        val config = JSONObject(mapOf("token" to token, "role" to role, "kind" to (wiki?.kind ?: ""), "data" to Brain.data.path, "first" to if (role == "list") Speech.first else ""))
        val start = ByteArray(65536)
        var length = 0
        while (length < start.size) { val n = page.read(start, length, start.size - length); if (n < 0) break; length += n }
        val text = String(start, 0, length, Charsets.ISO_8859_1)
        val at = (Regex("<head(?:\\s[^>]*)?>", RegexOption.IGNORE_CASE).find(text) ?: Regex("<html(?:\\s[^>]*)?>", RegexOption.IGNORE_CASE).find(text) ?: Regex("<!doctype[^>]*>", RegexOption.IGNORE_CASE).find(text))?.range?.last?.plus(1) ?: 0
        val ours = ("<script>" + script[0] + config.toString().replace("<", "\\u003c") + script[1] + "</script>").toByteArray()
        return SequenceInputStream(java.util.Collections.enumeration(listOf(ByteArrayInputStream(start, 0, at), ByteArrayInputStream(ours), ByteArrayInputStream(start, at, length - at), page)))
    }

    private fun html(status: Int, reason: String, body: InputStream) = WebResourceResponse("text/html", "utf-8", status, reason, mapOf("Cache-Control" to "no-store"), body)
    private fun refuse(why: String) = WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(why.toByteArray()))

    private fun answerFor(request: WebResourceRequest): WebResourceResponse? {
        val url = request.url
        if (url.scheme == "file") return file(request)
        val host = url.host ?: return null
        if (!host.endsWith(DOMAIN)) return if ((atFile || role == "part") && !request.isForMainFrame) introduced(request) else null
        if (role == "list" && url.path == "/wiki-list.html") return html(200, "OK", withScript(Shell.app.assets.open("wiki-list.html")))
        val socket: () -> String = when {
            role == "backstage" && url.toString().startsWith(BACKSTAGE) -> Shell::backstageSocket
            role == "wiki" && wiki?.kind == "folder" && host == wiki.id + DOMAIN -> { { Shell.folderSocket(wiki) } }
            else -> return refuse("Not yours")
        }
        val first = request.isForMainFrame && request.method == "GET" && (url.path == "/" || url.path == "/backstage.html")
        val path = if (first) "/" else url.encodedPath + (url.encodedQuery?.let { "?$it" } ?: "")
        if (first && role == "wiki") Shell.upToDate(this)
        // When a page is loaded again, it asks whether a picture is still the same. Android does not let us pass a "yes" on, so it gets the picture each time.
        val headers = request.requestHeaders.filterKeys { it.lowercase() !in setOf("x-td-body", "host", "origin", "referer", "connection", "content-length", "accept-encoding", "if-none-match", "if-modified-since") }
        val body = request.requestHeaders.entries.find { it.key.equals("x-td-body", true) }?.let { bodies.remove(it.value) }
        val reply = try { Http.send(socket(), request.method, path, headers, body) } catch (e: IOException) {
            // Android may have ended Node while the app was in the background. Then it is started again.
            if (request.method == "POST") throw e // it may have arrived, and twice may be once too often
            wiki?.socket = null
            Http.send(socket(), request.method, path, headers, body)
        }
        val type = reply.headers["content-type"] ?: "text/plain"
        val content = if (first && type.startsWith("text/html")) withScript(reply.body) else reply.body
        // Android does not let us pass a redirection on, so let the page do it
        if (reply.status in 300..399) return html(200, "OK", ByteArrayInputStream(("<meta http-equiv=refresh content=\"0;url=" + (reply.headers["location"] ?: "/").replace("\"", "%22") + "\">").toByteArray()))
        return WebResourceResponse(type.substringBefore(";").trim(), if (type.contains("charset=")) type.substringAfter("charset=").trim() else null, reply.status, reply.reason.ifEmpty { "OK" },
            reply.headers.filterKeys { it !in setOf("content-type", "connection", "content-length", "transfer-encoding") }, content)
    }

    /**
     * YouTube and others play only for a page that says who it is. Pages at a web address of ours do. Those at file:// can not, nor
     * can a window like the help, which has no address at all. So for what these embed, the app asks for the player's page itself and says that it is TiddlyDesktop, in the form
     * YouTube wants: https://developers.google.com/youtube/terms/required-minimum-functionality
     */
    private fun introduced(request: WebResourceRequest): WebResourceResponse? {
        fun header(name: String) = request.requestHeaders.entries.find { it.key.equals(name, true) }?.value
        if (request.method != "GET" || header("Referer") != null || header("Accept")?.startsWith("text/html") != true) return null
        val connection = java.net.URL(request.url.toString()).openConnection() as java.net.HttpURLConnection
        connection.connectTimeout = 15000
        connection.readTimeout = 30000
        connection.instanceFollowRedirects = false
        for ((name, value) in request.requestHeaders) if (!name.equals("Accept-Encoding", true)) connection.setRequestProperty(name, value)
        connection.setRequestProperty("Referer", IDENTITY)
        val status = try { connection.responseCode } catch (e: IOException) { return null } // the browser says it better
        if (status in 300..399) return html(200, "OK", ByteArrayInputStream(("<script>location.replace(" + JSONObject.quote(java.net.URL(connection.url, connection.getHeaderField("Location") ?: "/").toString()).replace("<", "\\u003c") + ")</script>").toByteArray()))
        val type = connection.contentType ?: "text/html"
        val headers = connection.headerFields.filterKeys { it != null && it.lowercase() !in setOf("content-type", "content-length", "content-encoding", "transfer-encoding", "connection", "set-cookie") }.mapValues { it.value.joinToString(", ") }
        return WebResourceResponse(type.substringBefore(";").trim(), if (type.contains("charset=")) type.substringAfter("charset=").trim(' ', '"') else null, status, connection.responseMessage?.ifEmpty { null } ?: "OK",
            headers, connection.errorStream ?: connection.inputStream)
    }

    /** A wiki may read its own folder, what the user has given it, and pictures and the like from elsewhere once the user has agreed. */
    private fun file(request: WebResourceRequest): WebResourceResponse? {
        val wiki = wiki ?: return refuse("Not a wiki")
        val asked = File(request.url.path ?: return refuse("No path")).canonicalOrSame()
        val root = File(wiki.path).parentFile!!
        val seenRoot = File(wiki.seen).parentFile!!
        val file = if (seenRoot == root || !asked.startsWith(seenRoot)) asked else File(root, asked.relativeTo(seenRoot).path)
        if (request.isForMainFrame && request.url.path == wiki.seen) {
            Shell.loaded(this, wiki)
            return html(200, "OK", withScript(File(wiki.path).inputStream()))
        }
        if (File(Shell.app.applicationInfo.dataDir).let { file.startsWith(it) || file.startsWith(it.canonicalFile) }) return refuse("Private")
        if (!file.startsWith(root.canonicalOrSame()) && !file.startsWith(root) && !Shell.mayShow(this, wiki, file)) return refuse("Outside this wiki's folder")
        if (!file.exists()) return WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        if (file == asked) return null
        val type = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"
        return WebResourceResponse(type, null, file.inputStream())
    }
    private fun File.canonicalOrSame() = try { canonicalFile } catch (e: IOException) { this }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = try {
            answerFor(request)
        } catch (e: Exception) {
            Log.w("TiddlyDesktop", "${request.method} ${request.url}", e)
            val text = (e.message ?: e.toString()).replace("&", "&amp;").replace("<", "&lt;")
            html(500, "Failed", ByteArrayInputStream(("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Could not start</title><style>:root{color-scheme:light dark}body{font:15px sans-serif;margin:2em}pre{white-space:pre-wrap}</style>" +
                "<h1>This wiki could not start</h1><pre>$text</pre>").toByteArray()))
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (!request.isForMainFrame) return !(elsewhere(url) || url.startsWith("about:") || url.startsWith("file:"))
            val own = wiki?.address ?: BACKSTAGE
            val away = wiki != null && (toWiki(url) || foreign(url, wiki))
            if (url.substringBefore("#") == own.substringBefore("#") || (!away && (wiki?.kind == "folder" && url.startsWith(own) || role == "part" && !elsewhere(url)))) return false
            Shell.openLink(this@Page, url)
            Shell.unneeded(this@Page)
            return true
        }

        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) { discard = false; unlocked = false; if (role == "wiki") place?.wide = false; if (leaving && url == "about:blank") { leaving = false; onLeft() } }

        override fun onPageFinished(view: WebView, url: String) {
            if (role == "wiki" && url != "about:blank") Trace.mark("wiki loaded")
        }

        /** Keys that the page has no use for itself. */
        override fun onUnhandledKeyEvent(view: WebView, event: android.view.KeyEvent) {
            if (event.action != android.view.KeyEvent.ACTION_DOWN || (screen as? WikiActivity)?.shortcut(event) != true) super.onUnhandledKeyEvent(view, event)
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Shell.main { Shell.pageGone(this@Page) }
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onReceivedTitle(view: WebView, title: String) {
            if (wiki == null || role != "wiki" || view.url == "about:blank" || title.isEmpty()) return
            wiki.title = title
            Shell.tell("wiki-title", mapOf("url" to wiki.url, "kind" to wiki.kind, "title" to title))
            (screen as? WikiActivity)?.named(title)
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, message: Message): Boolean {
            val name = nextName
            nextName = ""
            val child = Page(if (role == "list" && name == "backstage") "backstage" else "part", wiki, name)
            child.opener = this@Page
            child.number = nextNumber
            nextNumber = 0
            Shell.adopt(this@Page, child)
            (message.obj as WebView.WebViewTransport).webView = child.view
            message.sendToTarget()
            val taken = handing
            Shell.main { taken.countDown() } // after the message
            if (child.role == "backstage") Shell.main { child.view.loadUrl(BACKSTAGE + "backstage.html") }
            return true
        }
        /** In its turn: this can overtake what the page has asked for just before, such as to print the window. */
        override fun onCloseWindow(window: WebView) = Shell.main { Printing.afterwards(this@Page) { Shell.closing(this@Page) } }

        override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            Chooser.files(this@Page, params) { answer.onReceiveValue(it) }
            return true
        }

        private fun title() = wiki?.title ?: "TiddlyDesktop X"
        override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean {
            // While a wiki shows a message, all pages stand still, and with them the one that asks
            if (asked?.let { message.contains(it) } == true) { asked = null; result.confirm(); return true }
            val screen = screen ?: return false
            screen.dialog(title(), message, "OK", null) { result.confirm() }
            return true
        }
        override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
            val screen = screen ?: return false
            screen.dialog(title(), message, "OK", "Cancel") { if (it) result.confirm() else result.cancel() }
            return true
        }
        override fun onJsPrompt(view: WebView, url: String, message: String, value: String?, result: JsPromptResult): Boolean {
            val screen = screen ?: return false
            Chooser.askText(screen, title(), message, value ?: "") { if (it == null) result.cancel() else result.confirm(it) }
            return true
        }
        override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
            // A reload of the backstage would orphan the windows it has filled. It has asked for a fresh start instead.
            if (role == "backstage") { result.cancel(); return true }
            if (discard) { discard = false; lost = true; result.confirm(); return true }
            val screen = screen ?: return false
            screen.dialog(say("Close/Question", title()), say("Close/Hint"), "Close/Anyway", "Close/Keep") {
                if (it) { lost = true; result.confirm() } else { leaving = false; wiki?.remove = false; result.cancel() }
            }
            return true
        }

        override fun onPermissionRequest(request: PermissionRequest) = Shell.main { Chooser.permission(this@Page, request) }
        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) = Chooser.location(this@Page, origin) { callback.invoke(origin, it, false) }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) { place?.showAlone(view) { callback.onCustomViewHidden() } ?: callback.onCustomViewHidden() }
        override fun onHideCustomView() { place?.hideAlone() }

        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.w("TiddlyDesktop", "$role: ${message.message()} (${message.sourceId().take(80)}:${message.lineNumber()})")
            return true
        }
    }
}

/** The value of a JavaScript expression as evaluateJavascript reports it. */
fun decoded(value: String?): Any? = value?.let { JSONTokener(it).nextValue() }.takeIf { it != JSONObject.NULL }
