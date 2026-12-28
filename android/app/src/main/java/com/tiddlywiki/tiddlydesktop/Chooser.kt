package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.Settings
import android.view.inputmethod.EditorInfo
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import java.io.File

/** Everything that asks the user to choose something. */
object Chooser {
    /** source: where the content of a file without a path comes from */
    private class Picked(val name: String, val size: Long, @Volatile var path: String?, val source: Uri? = null)
    private val recent = ArrayList<Picked>()

    /**
     * File.path: which of the files that were picked last is this? Any thread but the main one. beside: the wiki wants to refer to
     * the file instead of taking it in. If it has no path, because it is in the cloud or in another app, a copy goes next to the wiki, or into the wiki folder.
     */
    fun pathOf(name: String, size: Long, beside: Wiki?): String? {
        val file = synchronized(recent) { recent.lastOrNull { it.name == name && (it.size == size || it.size < 0) } } ?: return null
        if (file.path == null && file.source != null && beside != null) synchronized(file) { if (file.path == null) file.path = copy(file.source, name, File(if (beside.kind == "folder") File(beside.path) else File(beside.path).parentFile, "files")) }
        return file.path
    }
    private fun copy(from: Uri, name: String, folder: File): String? {
        val part = File(folder, ".td-" + System.nanoTime())
        return try {
            folder.mkdirs()
            Shell.app.contentResolver.openInputStream(from)!!.use { input -> part.outputStream().use { input.copyTo(it) } }
            val clean = name.replace(Regex("[/\\\\:*?\"<>|\\p{Cntrl}]"), "_")
            val dot = clean.lastIndexOf('.').let { if (it > 0) it else clean.length }
            // The same picture a second time is no second file
            val to = generateSequence(1) { it + 1 }.map { File(folder, if (it == 1) clean else clean.substring(0, dot) + " " + it + clean.substring(dot)) }.first { !it.exists() || same(it, part) }
            if (to.exists()) part.delete() else if (!part.renameTo(to)) throw java.io.IOException("rename")
            to.path
        } catch (e: Exception) { android.util.Log.w("TiddlyDesktop", "copy", e); part.delete(); null }
    }
    private fun same(a: File, b: File): Boolean {
        if (a.length() != b.length()) return false
        a.inputStream().buffered().use { x -> b.inputStream().buffered().use { y -> while (true) { val n = x.read(); if (n != y.read()) return false; if (n < 0) return true } } }
    }
    fun picked(path: String) = synchronized(recent) { recent.any { it.path == path } }
    private fun remember(uri: Uri, path: String?) = synchronized(recent) {
        // The page gets to know the file by the name that its app gives it, which need not be the one it has
        val (name, size) = Paths.described(Shell.app, uri)
        recent.add(Picked(name, if (path != null) File(path).length() else size, path, uri))
        if (path != null && File(path).name != name) recent.add(Picked(File(path).name, File(path).length(), path))
        while (recent.size > 500) recent.removeAt(0)
    }

    /** An ordinary file input, in a wiki or in the wiki list. */
    fun files(page: Page, params: WebChromeClient.FileChooserParams, answer: (Array<Uri>?) -> Unit) {
        val screen = page.screen ?: return answer(null)
        val own = page.wiki == null
        val pick = {
            val types = params.acceptTypes.flatMap { it.split(",") }.map { it.trim() }.filter { it.isNotEmpty() }
                .map { if (it.startsWith(".")) MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.substring(1).lowercase()) ?: "*/*" else it }
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.singleOrNull() ?: "*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
            if (types.size > 1 && "*/*" !in types) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
            try {
                screen.ask(Paths.everywhere(intent)) { result, data ->
                    val chosen = Paths.chosen(result, data)
                    val paths = chosen.map { Paths.of(screen, it) }
                    chosen.forEachIndexed { i, uri -> remember(uri, paths[i]) }
                    if (own && null in paths) Shell.tellUser(null, say("Phone/NoPath"))
                    answer(chosen.filterIndexed { i, _ -> !own || paths[i] != null }.toTypedArray().takeIf { it.isNotEmpty() })
                }
            } catch (e: Exception) { answer(null); Shell.tellUser(null, say("Phone/NoApp")) }
        }
        // To import a picture into a wiki, that picture is enough. To open a wiki, we need the file itself.
        if (own) Paths.whenAllowed(screen, denied = { answer(null) }, then = pick) else pick()
    }

    /** What NW.js knew as nwsaveas and nwdirectory. saveAs is the suggested name, or null to choose a folder that exists. */
    fun saveAsOrFolder(page: Page, saveAs: String?, html: Boolean, answer: (String?) -> Unit) {
        val screen = page.screen ?: return answer(null)
        Paths.whenAllowed(screen, denied = { answer(null) }) {
            val start = Paths.documentUri(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS))
            val intent = if (saveAs != null && html) Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/html").putExtra(Intent.EXTRA_TITLE, "$saveAs.html") else Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            screen.ask(Paths.everywhere(intent).putExtra(DocumentsContract.EXTRA_INITIAL_URI, start)) { result, data ->
                val uri = Paths.chosen(result, data).firstOrNull() ?: return@ask answer(null)
                val path = Paths.of(screen, uri)
                if (path == null) { Shell.tellUser(null, say("Phone/NoPath")); return@ask answer(null) }
                if (saveAs == null || html) return@ask answer(path)
                // A new folder: Android can only choose the one around it
                askText(screen, null, say("Phone/FolderName"), say("Choose/MyWiki")) { name -> answer(name?.trim()?.takeIf { it.isNotEmpty() && !it.contains("/") && it != ".." }?.let { File(path, it).path }) }
            }
        }
    }

    fun askText(screen: Screen, title: String?, message: String, value: String, answer: (String?) -> Unit) {
        if (screen.isFinishing) return answer(null)
        val field = EditText(screen).apply { setText(value); setSelection(value.length); isSingleLine = true; imeOptions = EditorInfo.IME_ACTION_DONE; selectAll() }
        val space = (20 * screen.resources.displayMetrics.density).toInt()
        var said: String? = null
        AlertDialog.Builder(screen).setTitle(title).setMessage(message).setView(FrameLayout(screen).apply { setPadding(space, 0, space, 0); addView(field) })
            .setPositiveButton(say("OK")) { _, _ -> said = field.text.toString() }.setNegativeButton(say("Cancel"), null).setOnDismissListener { answer(said) }.show().directed()
    }

    /** A page wants the camera or the microphone. */
    fun permission(page: Page, request: PermissionRequest) {
        val names = mapOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE to Manifest.permission.CAMERA, PermissionRequest.RESOURCE_AUDIO_CAPTURE to Manifest.permission.RECORD_AUDIO)
        val wanted = request.resources.filter { it in names }
        val screen = page.screen
        if (screen == null || page.wiki == null || wanted.isEmpty()) return request.deny()
        val what = wanted.joinToString { it.substringAfterLast(".").lowercase().replace("_capture", "") }
        screen.dialog(say("Wiki/Permission", page.wiki.title, what), null, "Allow", "DontAllow") { yes ->
            if (!yes) return@dialog request.deny()
            fun next(i: Int) {
                if (i == wanted.size) return if (wanted.all { screen.checkSelfPermission(names[it]!!) == 0 }) request.grant(wanted.toTypedArray()) else request.deny()
                screen.askPermission(names[wanted[i]]!!) { next(i + 1) }
            }
            next(0)
        }
    }

    /**
     * A wiki wants to know where the device is. The browser would remember the answer for an address, and to it all wikis that are files
     * have the same one. So the wiki keeps a yes itself, for as long as it is open. What it embeds gets nothing.
     */
    fun location(page: Page, origin: String, answer: (Boolean) -> Unit) {
        val wiki = page.wiki
        val screen = page.screen
        if (wiki == null || screen == null || (if (wiki.kind == "folder") origin.trimEnd('/') != wiki.address.trimEnd('/') else !origin.startsWith("file:"))) return answer(false)
        wiki.locating.add(answer)
        if (wiki.locating.size > 1) return // is being asked already
        fun done(yes: Boolean) { val all = wiki.locating.toList(); wiki.locating.clear(); all.forEach { it(yes) } }
        fun allowed() = LOCATION.any { screen.checkSelfPermission(it) == 0 }
        // Without this the wiki would wait for ever, as the browser only says no when the user does
        fun known() = allowed() && if (Build.VERSION.SDK_INT < 28) Settings.Secure.getInt(screen.contentResolver, Settings.Secure.LOCATION_MODE, 0) != 0 else screen.getSystemService(LocationManager::class.java).isLocationEnabled
        fun last() { val yes = known(); if (!yes) Toast.makeText(screen, say("Phone/NoLocation"), Toast.LENGTH_LONG).show(); done(yes) }
        fun ask() { if (allowed()) last() else screen.askPermission(*LOCATION) { last() } }
        if (wiki.located) return ask()
        screen.dialog(say("Phone/Location", wiki.title), null, "Allow", "DontAllow") { yes -> if (yes) { wiki.located = true; ask() } else done(false) }
    }
    // Both at once, or Android does not let people choose between them
    private val LOCATION = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
}
