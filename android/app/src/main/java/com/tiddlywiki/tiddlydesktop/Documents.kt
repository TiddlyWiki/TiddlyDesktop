package com.tiddlywiki.tiddlydesktop

import android.content.ActivityNotFoundException
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException

/**
 * Lends a document that a wiki links to, such as a PDF, to the app that shows it. No other app can ask for anything here:
 * Android lets one read the single file it has been given, and nothing can be written.
 */
class Documents : ContentProvider() {
    companion object {
        /** Returns false if there is no app for this kind of file. */
        fun show(screen: Screen, file: File): Boolean {
            val uri = Uri.Builder().scheme("content").authority(screen.packageName + ".documents").path(file.path).build()
            // Few apps know every kind of text by its name, but one for plain text shows them all
            val type = typeOf(file); val types = if (type.startsWith("text/")) listOf(type, "text/plain") else listOf(type)
            return types.any {
                try { screen.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, it).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); true } catch (e: ActivityNotFoundException) { false }
            }
        }
        private fun typeOf(file: File) = file.extension.lowercase().let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) ?: if (it in setOf("md", "markdown", "log", "tex", "bib")) "text/plain" else "application/octet-stream" }
    }

    private fun fileAt(uri: Uri) = File(uri.path ?: throw FileNotFoundException())

    override fun onCreate() = true
    override fun getType(uri: Uri) = typeOf(fileAt(uri))
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw FileNotFoundException("read only")
        return ParcelFileDescriptor.open(fileAt(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }
    override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor {
        val file = fileAt(uri); val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(columns, 1).apply { addRow(columns.map { when (it) { OpenableColumns.DISPLAY_NAME -> file.name; OpenableColumns.SIZE -> file.length(); else -> null } }) }
    }
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?) = 0
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?) = 0
}
