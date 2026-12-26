package com.tiddlywiki.tiddlydesktop

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import org.json.JSONObject
import java.io.File

/** The wiki list. */
class MainActivity : Screen() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        colour(Options.ground)
        // What Android shows before this window is there, from the next start on
        if (android.os.Build.VERSION.SDK_INT >= 31) splashScreen.setSplashScreenTheme(if (light(Options.ground)) R.style.App_Light else R.style.App_Dark)
        Trace.mark("window")
    }
    // Here and not in onCreate: while this screen was out of sight, Android may have ended the pages
    override fun onStart() {
        super.onStart()
        val list = Shell.openList()
        if (list.place !== this) show(list)
        wanted(intent)
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        wanted(intent)
    }
    /** From the menu that a long press on the app's icon opens. */
    private fun wanted(intent: Intent) {
        if (intent.action != "search") return
        intent.action = Intent.ACTION_MAIN
        Shell.tell("search", null)
    }
    // Leaves the app without ending it, as Android does by itself from version 12
    override fun back() { moveTaskToBack(true) }
    override fun onDestroy() {
        Shell.release(this)
        super.onDestroy()
    }
}

/** Settings, help, the backstage wiki itself, and windows that wikis open. */
class PartActivity : Screen() {
    val name get() = intent.getStringExtra("name") ?: ""
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val page = Shell.part(name) ?: return finish()
        ground()
        show(page)
        page.run("document.title") { title = decoded(it) as? String ?: "" }
    }
    override fun onStart() {
        super.onStart()
        if (Shell.part(name) == null) finish()
    }
    /** Our own pages have the colour of the wiki list. What a wiki opens is white, like any page that says nothing about it. */
    fun ground() = colour(if (name.startsWith("backstage://")) Options.ground else Color.WHITE)
    override fun back() { finish() }
    override fun finish() {
        super.finish()
        Shell.release(this)
        Shell.closed(name)
    }
}

/** One wiki. */
class WikiActivity : Screen() {
    private var page: Page? = null
    private var path = ""
    private var again = false
    private var picture: android.widget.ImageView? = null
    private var touched = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        Trace.mark("wiki window")
        path = intent.data?.path ?: return finish()
        picture = Pictures.of(path)?.let { bitmap ->
            Trace.mark("picture shown")
            android.widget.ImageView(this).also {
                it.setImageBitmap(bitmap)
                root.addView(it, android.widget.FrameLayout.LayoutParams(-1, -1))
                // Of another size, for example from before the phone was turned, it would be a distorted picture
                it.addOnLayoutChangeListener { _, left, top, right, bottom, _, _, _, _ -> if (right - left != bitmap.width || bottom - top != bitmap.height) root.post { uncover() } }
            }
        }
        colour(if (night) Color.BLACK else Color.WHITE)
        named(File(path).name)
        Paths.whenAllowed(this, denied = { refuse(getString(R.string.no_access, path)) }) { start() }
    }

    private fun start() = Shell.later {
        val answer = try { Brain.call("inspect", mapOf("path" to path)) as JSONObject } catch (e: Exception) { return@later Shell.main { refuse(e.message ?: e.toString()) } }
        Shell.main {
            val found = answer.optJSONObject("found") ?: return@main refuse(getString(if (answer.getBoolean("exists")) R.string.not_a_wiki else R.string.missing, path))
            if (isFinishing) return@main
            val kind = found.getString("kind")
            val wiki = Wiki(path, intent.getStringExtra("listed") ?: ((if (kind == "folder") "wikifolder://" else "wikifile://") + path), kind, found.getBoolean("twice"))
            val fresh = Page("wiki", wiki)
            page = fresh
            Shell.windows[path] = fresh
            fresh.onLeft = { Shell.stopServer(wiki); finishAndRemoveTask(); if (again) reopen() }
            fresh.view.loadUrl(wiki.address)
            show(fresh)
            if (found.optBoolean("encrypted")) { Pictures.forget(wiki); uncover() } else picture?.bringToFront()
            Shell.tell("wiki-opened", mapOf("url" to wiki.url, "kind" to kind))
            // Let the wiki the user is waiting for go first
            root.postDelayed({ Shell.startBackstage() }, 1500)
        }
    }

    // Opening a wiki that is open brings this screen to the front. If it is just about to close, the wiki needs a new one.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (isFinishing) reopen() else if (page?.leaving == true) again = true
    }
    private fun reopen() { again = false; Shell.open(null, path, intent.getStringExtra("listed")) }

    private fun uncover() { picture?.let { root.removeView(it) }; picture = null }
    /** The wiki is there. A moment later is the time for the picture that the next start shows. */
    fun live() {
        Trace.mark("wiki live")
        uncover()
        val page = page ?: return
        if (!touched) root.postDelayed({ if (!touched && Shell.front === this && !page.leaving) Pictures.take(this, page) }, 1500)
    }
    override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean { touched = true; return super.dispatchTouchEvent(event) }
    override fun onResume() {
        super.onResume()
        page?.let { Shell.look(it) }
    }

    private fun refuse(why: String) = dialog(R.string.not_opened, why, R.string.ok, 0) { finishAndRemoveTask() }

    @Suppress("DEPRECATION")
    fun named(name: String) {
        title = name
        setTaskDescription(ActivityManager.TaskDescription(name))
    }

    override fun back() {
        val page = page ?: return finishAndRemoveTask()
        if (page.view.canGoBack()) page.view.goBack() else leave()
    }

    /** Leaves the page the way a browser does, so that a wiki with unsaved changes can speak up. */
    fun leave() {
        val page = page ?: return finishAndRemoveTask()
        page.leaving = true
        again = false
        // A folder wiki saves by itself a moment after each change. Let it do so instead of asking about it.
        if (page.wiki!!.kind == "folder") page.run("window.__td?(__td.leave(\"${page.token}\"),1):0") { if (it != "1") page.view.loadUrl("about:blank") } else page.view.loadUrl("about:blank")
    }

    override fun onDestroy() {
        Shell.release(this)
        val page = page
        if (page != null) {
            if (Shell.windows[path] === page) Shell.windows.remove(path)
            page.view.destroy()
            val wiki = page.wiki!!
            Shell.stopServer(wiki)
            if (wiki.remove) { Pictures.forget(wiki); Shell.tell("wiki-removed", wiki.url) }
        }
        super.onDestroy()
    }
}

/** Another app hands over a wiki. */
class OpenActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val path = intent.data?.let { Paths.of(this, it) }
        if (path != null) Shell.open(null, path) else android.widget.Toast.makeText(this, R.string.no_path, android.widget.Toast.LENGTH_LONG).show()
        finish()
    }
}
