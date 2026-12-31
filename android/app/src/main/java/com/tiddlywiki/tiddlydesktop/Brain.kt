package com.tiddlywiki.tiddlydesktop

import android.content.Context
import android.net.Uri
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

/**
 * The Node process that saves, copies and serves wikis (node/main.js), started with the app and started again
 * should it ever be gone. All calls block, so never from the main thread.
 */
object Brain {
    /** A message for the user. */
    class Problem(message: String) : Exception(message)

    private class Run(val process: Process, val socket: String) { val ready = CountDownLatch(1) }

    private lateinit var context: Context
    private var run: Run? = null
    lateinit var data: File
    var onEvent: (String, Any?) -> Unit = { _, _ -> }
    /** Node has started, the first time or once more. */
    var onReady: () -> Unit = {}
    /** Is it running? Whoever only has to tell it something need not start it for that. */
    val awake get() = synchronized(this) { run?.alive() == true }

    fun prepare(context: Context) {
        this.context = context
        data = context.filesDir
        Thread(::watch, "node-watch").apply { isDaemon = true }.start()
    }

    // How many calls wait for an answer
    private var waiting = 0
    private val change = Object()
    private fun waits(more: Int) = synchronized(change) { waiting += more; if (waiting > 0) change.notifyAll() }

    /**
     * Where Android translates Node for another processor, as on many Chromebooks and in the emulator, a process that Node starts now and then
     * hangs before it has become a program of its own, and Node waits for it for good. Until then, it is a copy of Node with the same command line, normally for a
     * few thousandths of a second. One that still is after seconds is ended here. Node goes on then, and starts the server of a wiki once more.
     */
    private fun watch() {
        var before = emptySet<Int>()
        while (true) {
            synchronized(change) { while (waiting == 0) { before = emptySet(); change.wait() } }
            Thread.sleep(2000)
            if (synchronized(change) { waiting == 0 }) continue
            val now = copies()
            for (copy in now) if (copy in before) { Log.w("TiddlyDesktop", "Node waits for a process that hangs: $copy"); android.os.Process.killProcess(copy) }
            before = now
        }
    }
    /** Copies of our Node that it has made itself. An earlier Node that is still writing the last of its wikis is none. */
    private fun copies(): Set<Int> {
        val parents = HashMap<Int, Int>()
        for (folder in File("/proc").listFiles { f -> f.name[0].isDigit() } ?: return emptySet()) try {
            if (File(folder, "cmdline").readText().trimEnd('\u0000').endsWith("/main.js")) parents[folder.name.toInt()] = File(folder, "stat").readText().substringAfterLast(") ").split(" ")[1].toInt()
        } catch (e: Exception) { /* it has gone meanwhile */ }
        return parents.keys.filterTo(HashSet()) { parents[parents[it]] == android.os.Process.myPid() }
    }

    @Synchronized
    private fun running(): Run {
        run?.let { if (it.alive()) return it }
        val app = install()
        val info = context.applicationInfo
        val socket = File(context.cacheDir, "brain-" + java.lang.Long.toHexString(System.nanoTime()))
        context.cacheDir.listFiles { f -> f.name.startsWith("brain-") }?.forEach { it.delete() }
        val builder = ProcessBuilder(File(info.nativeLibraryDir, "libnode.so").path, File(app, "main.js").path).directory(app).redirectErrorStream(true)
        builder.environment().putAll(mapOf("TD_DATA" to data.path, "TD_SOCKET" to socket.path, "HOME" to data.path, "TMPDIR" to context.cacheDir.path, "OPENSSL_CONF" to "/dev/null", "TD_LANGUAGES" to Speech.wished,
            "TD_NAME" to (android.provider.Settings.Global.getString(context.contentResolver, "device_name") ?: android.os.Build.MODEL ?: "Android"),
            "TD_DOCUMENTS" to android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOCUMENTS).path))
        val started = Run(builder.start(), socket.path)
        Thread({
            try {
                started.process.inputStream.bufferedReader().forEachLine { line ->
                    if (!line.startsWith("@")) { Log.i("TiddlyDesktop", line); return@forEachLine }
                    val event = JSONArray(line.substring(1))
                    if (event.getString(0) == "ready") { Trace.mark("node " + event.optString(1)); started.ready.countDown(); onReady() } else onEvent(event.getString(0), event.opt(1))
                }
            } catch (e: IOException) { /* it has gone */ }
            Log.i("TiddlyDesktop", "Node has ended")
            started.ready.countDown()
        }, "node-output").start()
        run = started
        return started
    }

    private fun Run.alive() = try { process.exitValue(); false } catch (e: IllegalThreadStateException) { true }

    /** TiddlyWiki and our own scripts, unpacked once for every version of the app. */
    private fun install(): File {
        val version = "app-" + context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
        val home = context.noBackupFilesDir
        val target = File(home, version)
        if (target.isDirectory) return target
        home.listFiles { f -> f.name.startsWith("app-") }?.forEach { it.deleteRecursively() }
        val fresh = File(home, "app-new")
        ZipInputStream(context.assets.open("node.zip").buffered(65536)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                val file = File(fresh, entry.name)
                if (entry.isDirectory) { file.mkdirs(); continue }
                file.parentFile!!.mkdirs()
                file.outputStream().use { zip.copyTo(it, 65536) }
            }
        }
        if (!fresh.renameTo(target)) throw IOException("Could not unpack TiddlyWiki")
        Trace.mark("unpacked")
        return target
    }

    /** What the call returns: null, true, a string, or a JSONObject. Throws [Problem] with a message for the user. */
    fun call(name: String, args: Map<String, Any?> = emptyMap(), text: String? = null): Any? {
        waits(1)
        try { return ask(name, args, text) } finally { waits(-1) }
    }
    private fun ask(name: String, args: Map<String, Any?>, text: String?): Any? {
        val headers = mapOf("x-args" to Uri.encode(JSONObject(args).toString()))
        val body = text?.toByteArray()
        for (attempt in 0..1) {
            val current = running()
            if (!current.ready.await(30, TimeUnit.SECONDS)) break
            val reply = try {
                Http.send(current.socket, "POST", "/$name", headers, body)
            } catch (e: IOException) {
                Log.w("TiddlyDesktop", "Node did not answer $name: ${e.message}")
                // Android may have ended it while the app was in the background
                synchronized(this) { if (run === current) { current.process.destroy(); current.process.waitFor(); run = null } }
                continue
            }
            val answer = JSONObject(reply.body.use { it.readBytes().toString(Charsets.UTF_8) })
            if (answer.has("error")) throw Problem(answer.getString("error"))
            return answer.get("result").takeIf { it != JSONObject.NULL }
        }
        throw Problem(Speech.say("Phone/NoHelper"))
    }
}
