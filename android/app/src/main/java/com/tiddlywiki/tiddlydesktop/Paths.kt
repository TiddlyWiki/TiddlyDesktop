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
                real.takeIf { real.startsWith("/storage/") && file.isFile && file.length() == fd.statSize }
            }
        } catch (e: Exception) { null }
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

    fun chosen(result: Int, data: Intent?): List<Uri> {
        if (result != Activity.RESULT_OK || data == null) return emptyList()
        val clip = data.clipData ?: return listOfNotNull(data.data)
        return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    }
}
