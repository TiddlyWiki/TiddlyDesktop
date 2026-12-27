package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.system.Os
import java.io.File

/**
 * TiddlyDesktop works with real files: wikis refer to pictures beside them, Node serves folders, and plugins
 * expect File.path. Android's pickers hand out content:// addresses, so find the file behind one.
 */
object Paths {
    private const val STORAGE = "com.android.externalstorage.documents"

    /** The path, or null if there is none, as for a file in the cloud. */
    fun of(context: Context, uri: Uri): String? {
        if (uri.scheme == "file") return uri.path
        if (uri.authority == STORAGE) {
            val id = if (DocumentsContract.isDocumentUri(context, uri)) DocumentsContract.getDocumentId(uri) else DocumentsContract.getTreeDocumentId(uri)
            val volume = id.substringBefore(":")
            val root = when (volume) {
                "primary" -> Environment.getExternalStorageDirectory()
                "home" -> Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
                else -> File("/storage/$volume")
            }
            return File(root, id.substringAfter(":")).path.trimEnd('/')
        }
        val name = if (DocumentsContract.isTreeUri(uri)) DocumentsContract.getTreeDocumentId(uri) else uri.lastPathSegment
        if (name != null && name.startsWith("raw:")) return name.substring(4)
        // Whoever offers the file, once it is open the system can say which one it is
        return try {
            context.contentResolver.openFileDescriptor(uri, "r")?.use { fd ->
                val real = Os.readlink("/proc/self/fd/" + fd.fd).replace(Regex("^/(?:data/media|mnt/user/\\d+/emulated|mnt/pass_through/\\d+/emulated)/"), "/storage/emulated/")
                val file = File(real)
                real.takeIf { real.startsWith("/storage/") && !real.contains("/.transforms/") && file.isFile && file.length() == fd.statSize }
            }
        } catch (e: Exception) { null } ?: listed(context, uri)
    }

    /**
     * What Android's own list of all files says. It opens another file than the real one when it leaves out something, such as
     * the place where a photo was taken.
     */
    private fun listed(context: Context, uri: Uri): String? = try {
        val name = if (DocumentsContract.isDocumentUri(context, uri)) DocumentsContract.getDocumentId(uri) else uri.lastPathSegment ?: ""
        val known = uri.authority == MediaStore.AUTHORITY || uri.authority == "com.android.providers.media.documents" || (uri.authority == "com.android.providers.downloads.documents" && name.startsWith("msf:"))
        name.substringAfter(":").toLongOrNull()?.takeIf { known }?.let { id ->
            @Suppress("DEPRECATION")
            context.contentResolver.query(MediaStore.Files.getContentUri("external"), arrayOf(MediaStore.MediaColumns.DATA), "_id=?", arrayOf(id.toString()), null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        }?.takeIf { File(it).canRead() }
    } catch (e: Exception) { null }

    /** The name that whoever offers the file gives it, and its size, or -1. */
    fun described(context: Context, uri: Uri): Pair<String, Long> {
        var name = uri.lastPathSegment?.substringAfterLast("/") ?: "file"
        var size = -1L
        try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
                // Some answer with other columns than those they are asked for
                val names = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizes = it.getColumnIndex(OpenableColumns.SIZE)
                if (it.moveToFirst()) { if (names >= 0) it.getString(names)?.let { given -> name = given }; if (sizes >= 0 && !it.isNull(sizes)) size = it.getLong(sizes) }
            }
        } catch (e: Exception) { /* it does not say */ }
        return name to size
    }

    /** The address under which Android's own file manager shows a folder. */
    fun documentUri(folder: File): Uri? {
        val main = Environment.getExternalStorageDirectory().path
        val id = if (folder.path == main || folder.path.startsWith("$main/")) "primary:" + folder.path.removePrefix(main).trimStart('/')
            else Regex("^/storage/([^/]+)/?(.*)$").find(folder.path)?.let { it.groupValues[1] + ":" + it.groupValues[2] } ?: return null
        return DocumentsContract.buildDocumentUri(STORAGE, id)
    }

    fun allowed(context: Context) = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
        else context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    /** Asks for access to files when it is first needed, and goes on once it is there. */
    fun whenAllowed(screen: Screen, denied: () -> Unit = {}, then: () -> Unit) {
        if (allowed(screen)) return then()
        val again = { if (allowed(screen)) then() else denied() }
        if (Build.VERSION.SDK_INT < 30) return screen.askPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) { again() }
        screen.dialog(say("Phone/AccessTitle"), say("Phone/AccessText"), "Phone/AccessYes", "Unsaved/NotNow") { yes ->
            if (!yes) return@dialog denied()
            val app = Uri.parse("package:" + screen.packageName)
            try {
                screen.ask(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, app)) { _, _ -> again() }
            } catch (e: Exception) {
                screen.ask(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) { _, _ -> again() }
            }
        }
    }

    /** Up to Android 10 the list of places leaves out the phone's own storage unless it is asked for. */
    fun everywhere(intent: Intent): Intent = intent.putExtra("android.provider.extra.SHOW_ADVANCED", true).putExtra("android.content.extra.SHOW_ADVANCED", true)

    fun chosen(result: Int, data: Intent?): List<Uri> {
        if (result != Activity.RESULT_OK || data == null) return emptyList()
        val clip = data.clipData ?: return listOfNotNull(data.data)
        return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    }
}
