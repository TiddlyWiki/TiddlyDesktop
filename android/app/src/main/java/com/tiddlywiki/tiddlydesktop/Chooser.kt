package com.tiddlywiki.tiddlydesktop

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import android.view.inputmethod.EditorInfo
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.widget.EditText
import android.widget.FrameLayout
import java.io.File

/** Everything that asks the user to choose something. */
object Chooser {
    private class Picked(val name: String, val size: Long, val path: String)
    private val recent = ArrayList<Picked>()

    /** File.path: which of the files that were picked last is this? Any thread. */
    fun pathOf(name: String, size: Long): String? = synchronized(recent) { recent.lastOrNull { it.name == name && it.size == size }?.path }
    fun picked(path: String) = synchronized(recent) { recent.any { it.path == path } }
    private fun remember(path: String) = synchronized(recent) {
        val file = File(path)
        recent.add(Picked(file.name, file.length(), path))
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
                screen.ask(intent) { result, data ->
                    val chosen = Paths.chosen(result, data)
                    val paths = chosen.map { Paths.of(screen, it) }
                    paths.filterNotNull().forEach { remember(it) }
                    if (own && null in paths) Shell.tellUser(null, screen.getString(R.string.no_path))
                    answer(chosen.filterIndexed { i, _ -> !own || paths[i] != null }.toTypedArray().takeIf { it.isNotEmpty() })
                }
            } catch (e: Exception) { answer(null); Shell.tellUser(null, screen.getString(R.string.no_app)) }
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
            screen.ask(intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, start)) { result, data ->
                val uri = Paths.chosen(result, data).firstOrNull() ?: return@ask answer(null)
                val path = Paths.of(screen, uri)
                if (path == null) { Shell.tellUser(null, screen.getString(R.string.no_path)); return@ask answer(null) }
                if (saveAs == null || html) return@ask answer(path)
                // A new folder: Android can only choose the one around it
                askText(screen, null, screen.getString(R.string.folder_name), "My Wiki") { name -> answer(name?.trim()?.takeIf { it.isNotEmpty() && !it.contains("/") && it != ".." }?.let { File(path, it).path }) }
            }
        }
    }

    fun askText(screen: Screen, title: String?, message: String, value: String, answer: (String?) -> Unit) {
        if (screen.isFinishing) return answer(null)
        val field = EditText(screen).apply { setText(value); setSelection(value.length); isSingleLine = true; imeOptions = EditorInfo.IME_ACTION_DONE; selectAll() }
        val space = (20 * screen.resources.displayMetrics.density).toInt()
        var said: String? = null
        AlertDialog.Builder(screen).setTitle(title).setMessage(message).setView(FrameLayout(screen).apply { setPadding(space, 0, space, 0); addView(field) })
            .setPositiveButton(R.string.ok) { _, _ -> said = field.text.toString() }.setNegativeButton(R.string.cancel, null).setOnDismissListener { answer(said) }.show()
    }

    /** A page wants the camera or the microphone. */
    fun permission(page: Page, request: PermissionRequest) {
        val names = mapOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE to Manifest.permission.CAMERA, PermissionRequest.RESOURCE_AUDIO_CAPTURE to Manifest.permission.RECORD_AUDIO)
        val wanted = request.resources.filter { it in names }
        val screen = page.screen
        if (screen == null || page.wiki == null || wanted.isEmpty()) return request.deny()
        val what = wanted.joinToString { it.substringAfterLast(".").lowercase().replace("_capture", "") }
        screen.dialog(screen.getString(R.string.use, page.wiki.title, what), null, R.string.allow, R.string.deny) { yes ->
            if (!yes) return@dialog request.deny()
            fun next(i: Int) {
                if (i == wanted.size) return if (wanted.all { screen.checkSelfPermission(names[it]!!) == 0 }) request.grant(wanted.toTypedArray()) else request.deny()
                screen.askPermission(names[wanted[i]]!!) { next(i + 1) }
            }
            next(0)
        }
    }
}
