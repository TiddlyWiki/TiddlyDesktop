package com.tiddlywiki.tiddlydesktop

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import org.json.JSONObject
import java.io.File

/** What the settings of the wiki list say, kept here because the wiki list is not there yet when a wiki starts. */
object Options {
    private val file get() = Shell.app.getSharedPreferences("options", 0)
    fun remember(values: JSONObject?) {
        val edit = file.edit()
        values?.keys()?.forEach { edit.putString(it, values.optString(it)) }
        edit.apply()
    }
    /** The colour of the wiki list, which comes from the palette of the backstage wiki. `colour` as a page's computed style says it: rgb(1, 2, 3). */
    fun ground(colour: String) {
        val parts = Regex("\\d+").findAll(colour).map { it.value.toInt() }.toList()
        if (parts.size == 3) file.edit().putInt("ground", android.graphics.Color.rgb(parts[0], parts[1], parts[2])).apply()
    }
    @Suppress("DEPRECATION") val ground get() = file.getInt("ground", Shell.app.resources.getColor(R.color.ground))
    /** Something that is said only once, ever. */
    fun once(name: String, what: () -> Unit) {
        if (file.getBoolean("said-$name", false)) return
        file.edit().putBoolean("said-$name", true).apply()
        what()
    }
    val pictures get() = file.getString("Pictures", "yes") != "no"
}

/**
 * How each wiki looked when it had started, to show in its place while it starts the next time. Never of an encrypted
 * wiki: the picture would show what the password protects.
 */
object Pictures {
    private val folder get() = File(Shell.app.filesDir, "pictures")
    private fun file(path: String) = File(folder, java.security.MessageDigest.getInstance("SHA-256").digest(path.toByteArray()).joinToString("") { "%02x".format(it) }.take(16) + ".jpg")

    /** Only if nobody else has changed the wiki since. It could have been encrypted. */
    fun of(path: String): Bitmap? {
        val picture = file(path)
        val wiki = File(path)
        if (!Options.pictures || !picture.exists() || (wiki.isFile && wiki.lastModified() > picture.lastModified())) return null
        return BitmapFactory.decodeFile(picture.path)
    }

    /** What can be seen of the page at this moment, or null. */
    fun now(screen: WikiActivity, page: Page, then: (Bitmap?) -> Unit) {
        if (Build.VERSION.SDK_INT < 26 || page.view.width == 0) return then(null)
        val at = IntArray(2).also { page.view.getLocationInWindow(it) }
        val bitmap = Bitmap.createBitmap(page.view.width, page.view.height, Bitmap.Config.ARGB_8888)
        try {
            PixelCopy.request(screen.window, Rect(at[0], at[1], at[0] + bitmap.width, at[1] + bitmap.height), bitmap, { result -> then(bitmap.takeIf { result == PixelCopy.SUCCESS }) }, Handler(Looper.getMainLooper()))
        } catch (e: IllegalArgumentException) { then(null) /* the window has just gone */ }
    }

    fun take(screen: WikiActivity, page: Page) {
        val wiki = page.wiki ?: return
        if (Build.VERSION.SDK_INT < 26 || !Options.pictures || page.view.width == 0) return
        page.run("!!(document.querySelector('.tc-password-wrapper form')||(window.\$tw&&\$tw.crypto&&\$tw.crypto.hasPassword&&\$tw.crypto.hasPassword()))") { secret ->
            if (secret != "false") return@run forget(wiki)
            now(screen, page) { bitmap ->
                if (bitmap != null) Shell.later {
                    folder.mkdirs()
                    val fresh = File(folder, wiki.id + ".new")
                    fresh.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }
                    fresh.renameTo(file(wiki.path))
                }
            }
        }
    }

    /** We have written the file ourselves, so the picture is as good as it was, unless the wiki has got a password. */
    fun saved(wiki: Wiki, encrypted: Boolean) {
        if (encrypted) forget(wiki) else file(wiki.path).let { if (it.exists()) it.setLastModified(File(wiki.path).lastModified()) }
    }
    fun forget(wiki: Wiki) = forget(wiki.path)
    fun forget(path: String) { file(path).delete() }
}
