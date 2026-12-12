package io.github.atretador.agentsaway

import android.content.ContentValues
import android.content.Context
import android.provider.MediaStore
import okhttp3.Request
import java.io.IOException

/** Files saved from a PC into the phone's Downloads folder (no storage permission needed from Android 10). */
object Downloads {
    /** Saves [url] into Downloads, calling [onProgress] with the percent done (only when the size is known). */
    fun save(context: Context, p: Profile, url: String, name: String, onProgress: (pct: Int) -> Unit = {}) {
        Trust.client(p.caPem, readTimeoutSec = 120).newCall(Request.Builder().url(url).header("cookie", p.cookie).build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), "_"))
                r.header("content-type")?.substringBefore(';')?.let { put(MediaStore.Downloads.MIME_TYPE, it) }
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("no Downloads entry")
            try {
                val total = r.body.contentLength()
                (resolver.openOutputStream(uri) ?: throw IOException("can't write")).use { out ->
                    val input = r.body.byteStream()
                    val buf = ByteArray(64 * 1024)
                    var sent = 0L
                    var lastPct = -1
                    while (true) {
                        val read = input.read(buf)
                        if (read < 0) break
                        if (read == 0) continue
                        out.write(buf, 0, read)
                        sent += read
                        if (total > 0) {
                            val pct = (sent * 100 / total).toInt().coerceAtMost(100)
                            if (pct != lastPct) { lastPct = pct; onProgress(pct) }
                        }
                    }
                }
                resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null) // no half-written files left behind
                throw e
            }
        }
    }
}
