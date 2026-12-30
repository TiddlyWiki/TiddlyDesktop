package com.tiddlywiki.tiddlydesktop

import com.tiddlywiki.tiddlydesktop.Speech.say
import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.util.Log

/** Android's own screen for printing, which makes PDF files as well. A page can not open it by itself: its print() does nothing. */
object Printing {
    fun start(page: Page) {
        if (page.printed != null) return // its screen is open already
        page.printed = {}
        whenSeen(page, 50)
    }
    /** Now, or when the page has been printed. Some print a window that they have just filled, and close it at once. */
    fun afterwards(page: Page, then: () -> Unit) { if (page.printed != null) page.printed = then else then() }

    /**
     * Many printers and "Save as PDF" say that they need no margin. Then a page without one of its own would begin at the edge of the
     * paper. Android's own setting for it can not be used: some WebViews make the margin four times as wide. First in the page, so
     * that a wiki which says something else about it has the last word.
     */
    private const val MARGIN = "(d=>{const s=d.createElement('style');s.className='td-print';s.textContent='@page{margin:1cm}';(d.head||d.documentElement).prepend(s);return 1})(document)"
    private const val NO_MARGIN = "document.querySelectorAll('style.td-print').forEach(s=>s.remove())"

    private fun done(page: Page) { val then = page.printed; page.printed = null; page.run(NO_MARGIN); then?.invoke() }

    /** A window that has just been opened is on the screen a moment later. */
    private fun whenSeen(page: Page, tries: Int) {
        val screen = page.place
        if (screen == null && tries > 0) { page.view.postDelayed({ whenSeen(page, tries - 1) }, 100); return }
        if (screen == null || screen.isFinishing) return done(page)
        page.run(MARGIN) { print(page, screen) }
    }

    private fun print(page: Page, screen: Screen) {
        if (screen.isFinishing) return done(page)
        // Also the name of the PDF file that Android suggests
        val name = ((if (page.role == "wiki") page.wiki?.title else page.view.title) ?: "").replace(Regex("[/\\\\:*?\"<>|\\p{Cntrl}]+"), "_").trim().take(100).ifEmpty { "TiddlyDesktop X" }
        try {
            val made = page.view.createPrintDocumentAdapter(name)
            (screen.getSystemService(Context.PRINT_SERVICE) as PrintManager).print(name, object : PrintDocumentAdapter() {
                override fun onStart() = made.onStart()
                override fun onLayout(old: PrintAttributes?, new: PrintAttributes, stop: CancellationSignal, answer: LayoutResultCallback, extras: Bundle?) = made.onLayout(old, new, stop, answer, extras)
                override fun onWrite(pages: Array<PageRange>, to: ParcelFileDescriptor, stop: CancellationSignal, answer: WriteResultCallback) = made.onWrite(pages, to, stop, answer)
                override fun onFinish() { made.onFinish(); done(page) }
            }, null)
        } catch (e: Exception) {
            Log.w("TiddlyDesktop", "print", e)
            done(page)
            Shell.tellUser(null, say("Phone/NoApp"))
        }
    }
}
