package com.tiddlywiki.tiddlydesktop

import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.widget.Toast
import org.json.JSONObject
import java.io.File

/** Files that wikis offer for download, such as exported tiddlers, go to the Downloads folder. */
object Downloads {
    fun start(page: Page, url: String, disposition: String?, type: String?) {
        if (!url.startsWith("blob:") && !url.startsWith("data:")) return Shell.external(page, url)
        // Only the page itself can read these. It also knows the name it has given the file.
        val code = """(async()=>{const u=${JSONObject.quote(url)},a=[...document.querySelectorAll("a[download]")].find(a=>a.href===u),n=(a&&a.download)||(window.__td?__td.download():""),b=await(await fetch(u)).blob();
            const d=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});window.__tdFile={n,t:b.type,d:d.slice(d.indexOf(",")+1)}})()"""
        page.run(code) { poll(page, disposition, type, 0) }
    }

    private fun poll(page: Page, disposition: String?, type: String?, times: Int) {
        page.run("(f=>{delete window.__tdFile;return f||null})(window.__tdFile)") { value ->
            val file = decoded(value) as? JSONObject
            if (file == null) { if (times < 100) android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ poll(page, disposition, type, times + 1) }, 50); return@run }
            val mime = file.getString("t").substringBefore(";").ifEmpty { type ?: "application/octet-stream" }
            val name = file.getString("n").ifEmpty { URLUtil.guessFileName("", disposition, mime) }.replace(Regex("[/\\\\:*?\"<>|\u0000-\u001f]"), "_")
            Shell.later {
                val text = try { Shell.app.getString(R.string.saved_to, save(name, mime, Base64.decode(file.getString("d"), Base64.DEFAULT))) } catch (e: Exception) { e.message ?: e.toString() }
                Shell.main { Toast.makeText(Shell.app, text, Toast.LENGTH_LONG).show() }
            }
        }
    }

    /** Returns the name the file has in the end: one that exists is never replaced. */
    private fun save(name: String, mime: String, bytes: ByteArray): String {
        val stem = name.substringBeforeLast("."); val extension = name.substringAfterLast(".", "").let { if (it.isEmpty() || it == name) "" else ".$it" }
        val names = generateSequence(0) { it + 1 }.map { if (it == 0) name else "$stem ($it)$extension" }.take(100)
        if (Build.VERSION.SDK_INT >= 29) {
            val resolver = Shell.app.contentResolver
            val known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast(".", "").lowercase())
            // Android 10 still refuses the name of a file that has been deleted without its knowledge. Then the next one will do.
            val uri = names.firstNotNullOfOrNull { free ->
                val values = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, free); put(MediaStore.MediaColumns.MIME_TYPE, known ?: if (name.contains(".")) "application/octet-stream" else mime) }
                try { resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) } catch (e: IllegalStateException) { null } catch (e: android.database.SQLException) { null }
            } ?: throw java.io.IOException(Shell.app.getString(R.string.not_saved, name))
            try { resolver.openOutputStream(uri)!!.use { it.write(bytes) } } catch (e: Exception) { resolver.delete(uri, null, null); throw e }
            return resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: name
        }
        val folder = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val file = names.map { File(folder, it) }.firstOrNull { !it.exists() } ?: throw java.io.IOException(Shell.app.getString(R.string.not_saved, name))
        folder.mkdirs()
        file.writeBytes(bytes)
        return file.name
    }
}
