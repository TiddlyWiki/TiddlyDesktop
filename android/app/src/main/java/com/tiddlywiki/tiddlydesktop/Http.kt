package com.tiddlywiki.tiddlydesktop

import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.util.Log
import java.io.BufferedInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream

class Reply(val status: Int, val reason: String, val headers: Map<String, String>, val body: InputStream)

/** Just enough HTTP to talk to our own Node processes over a socket file. */
object Http {
    /** A connection that broke before anything had been said on it. */
    private class Unsent(cause: IOException) : IOException(cause)

    /**
     * Now and then, seen on Android 10 while much is starting at once, a fresh connection breaks although Node is well.
     * Nothing has been sent then, so it is safe to try again whatever the request was.
     */
    fun send(socketPath: String, method: String, path: String, headers: Map<String, String>, body: ByteArray?): Reply {
        for (pause in longArrayOf(10, 40, 160, 640)) {
            try { return sendOnce(socketPath, method, path, headers, body) } catch (e: Unsent) { Log.i("TiddlyDesktop", "Once more: $method $path, ${e.message}") }
            Thread.sleep(pause)
        }
        return sendOnce(socketPath, method, path, headers, body)
    }

    private fun sendOnce(socketPath: String, method: String, path: String, headers: Map<String, String>, body: ByteArray?): Reply {
        val socket = LocalSocket()
        try {
            socket.connect(LocalSocketAddress(socketPath, LocalSocketAddress.Namespace.FILESYSTEM))
            // As version 1.0, so that Node answers in one piece and closes the connection after it
            val head = StringBuilder("$method $path HTTP/1.0\r\nHost: localhost\r\n")
            for ((name, value) in headers) head.append(name).append(": ").append(value.replace(Regex("[\r\n]"), " ")).append("\r\n")
            if (body != null) head.append("Content-Length: ").append(body.size).append("\r\n")
            val out = socket.outputStream
            try { out.write(head.append("\r\n").toString().toByteArray()) } catch (e: IOException) { throw Unsent(e) }
            if (body != null) out.write(body)
            out.flush()
            val input = BufferedInputStream(socket.inputStream, 65536)
            val status = line(input).split(" ", limit = 3)
            val answer = LinkedHashMap<String, String>()
            while (true) {
                val l = line(input)
                if (l.isEmpty()) break
                answer[l.substringBefore(":").trim().lowercase()] = l.substringAfter(":").trim()
            }
            return Reply(status[1].toInt(), status.getOrElse(2) { "" }, answer, object : FilterInputStream(input) {
                override fun close() { socket.close() }
            })
        } catch (e: Exception) {
            socket.close()
            throw if (e is IOException) e else IOException(e)
        }
    }

    private fun line(input: InputStream): String {
        val text = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0 && text.isEmpty()) throw IOException("No answer")
            if (c < 0 || c == '\n'.code) return text.toString().trimEnd('\r')
            text.append(c.toChar())
        }
    }
}
