package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.Manifest
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import java.io.ByteArrayInputStream

/**
 * Reads the code that a computer shows when it takes on another device, see wire.js. The camera's picture stays in this window: its page
 * is in the app and can load nothing else. Answers with "code", or with nothing.
 */
class ScanActivity : Screen() {
    companion object { private const val HOME = "https://scan${Page.DOMAIN}/" }
    private var view: WebView? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        colour(Color.BLACK)
        title = ""
        val allowed = { checkSelfPermission(Manifest.permission.CAMERA) == 0 }
        if (allowed()) begin() else askPermission(Manifest.permission.CAMERA) { if (allowed()) begin() else failed() }
    }

    private fun failed() = dialog(null, say("Sync/NoCamera"), "OK", null) { finish() }

    private fun begin() {
        if (isFinishing) return
        val fresh = WebView(this)
        view = fresh
        fresh.setBackgroundColor(Color.BLACK)
        @Suppress("SetJavaScriptEnabled")
        fresh.settings.javaScriptEnabled = true
        fresh.settings.allowContentAccess = false
        fresh.settings.allowFileAccess = false
        fresh.settings.mediaPlaybackRequiresUserGesture = false
        fresh.addJavascriptInterface(Found(), "Found")
        fresh.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val name = request.url.toString().removePrefix(HOME)
                val type = mapOf("scan.html" to "text/html", "html5-qrcode.min.js" to "text/javascript")[name] ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                return WebResourceResponse(type, "utf-8", assets.open(name))
            }
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
        }
        fresh.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) =
                if (request.origin == Uri.parse(HOME) && request.resources.contentEquals(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))) request.grant(request.resources) else request.deny()
        }
        root.addView(fresh, FrameLayout.LayoutParams(-1, -1))
        val space = (24 * resources.displayMetrics.density).toInt()
        root.addView(TextView(this).apply { text = say("Sync/ScanHint"); setTextColor(Color.WHITE); textSize = 16f; gravity = Gravity.CENTER; setPadding(space, space, space, space); setBackgroundColor(0x99000000.toInt()) },
            FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        fresh.loadUrl(HOME + "scan.html")
    }

    /** What the page can call. */
    inner class Found {
        @JavascriptInterface fun code(text: String) = runOnUiThread {
            if (isFinishing || !text.startsWith("tiddlydesktop-sync:")) return@runOnUiThread
            setResult(RESULT_OK, Intent().putExtra("code", text))
            finish()
        }
        @JavascriptInterface fun failed() = runOnUiThread { this@ScanActivity.failed() }
    }

    override fun back() { finish() }
    override fun onDestroy() {
        view?.destroy()
        super.onDestroy()
    }
}
