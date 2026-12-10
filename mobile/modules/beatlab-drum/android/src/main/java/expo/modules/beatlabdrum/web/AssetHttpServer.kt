package expo.modules.beatlabdrum.web

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class WebAsset(val length: Long, val open: () -> InputStream)

fun interface AssetSource {
  /** `path` is relative, uses '/', and never contains '.', '..' or empty segments. */
  fun find(path: String): WebAsset?
}

/**
 * Serves the bundled pages to the WebView on 127.0.0.1 only.
 *
 * The pages need a real HTTP origin: the music has to be readable by the page's audio graph and
 * seekable (byte ranges), and saved records live in the origin's storage. Read-only: GET and HEAD.
 */
class AssetHttpServer(private val source: AssetSource) {
  private var server: ServerSocket? = null
  private var workers: ExecutorService? = null
  private val open: MutableSet<Socket> = Collections.newSetFromMap(ConcurrentHashMap())

  val port: Int get() = server?.takeIf { !it.isClosed }?.localPort ?: 0

  /** Binds the first free port of `candidates` (0 = any) and returns it. */
  @Synchronized
  fun start(candidates: IntArray): Int {
    if (port != 0) return port
    var failure: IOException? = null
    for (candidate in candidates) {
      try {
        val socket = ServerSocket(candidate, 64, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)))
        val pool = Executors.newCachedThreadPool { task -> Thread(task, "beatlab-http").apply { isDaemon = true } }
        server = socket
        workers = pool
        Thread({ acceptLoop(socket, pool) }, "beatlab-http-accept").apply { isDaemon = true }.start()
        return socket.localPort
      } catch (error: IOException) {
        failure = error
      }
    }
    throw failure ?: IOException("no port to listen on")
  }

  @Synchronized
  fun stop() {
    try { server?.close() } catch (_: IOException) { /* already closed */ }
    server = null
    for (socket in open) try { socket.close() } catch (_: IOException) { /* already closed */ }
    open.clear()
    workers?.shutdownNow()
    workers = null
  }

  private fun acceptLoop(socket: ServerSocket, pool: ExecutorService) {
    while (!socket.isClosed) {
      val client = try { socket.accept() } catch (_: IOException) { break }
      open.add(client)
      try {
        pool.execute { serve(client) }
      } catch (_: Exception) {
        open.remove(client)
        try { client.close() } catch (_: IOException) { /* already closed */ }
      }
    }
  }

  private fun serve(client: Socket) {
    try {
      client.soTimeout = 15000
      val output = BufferedOutputStream(client.getOutputStream(), 32 * 1024)
      val head = readHead(BufferedInputStream(client.getInputStream()))
      if (head != null) respond(head, output)
      output.flush()
    } catch (_: IOException) {
      // the WebView dropped the request (a seek, a reload); nothing to do
    } finally {
      open.remove(client)
      try { client.close() } catch (_: IOException) { /* already closed */ }
    }
  }

  /** The request line and headers, or null when the client sent nothing usable. */
  private fun readHead(input: InputStream): List<String>? {
    val bytes = ByteArrayOutputStream()
    var matched = 0
    while (matched < 4) {
      val next = input.read()
      if (next < 0) return null
      bytes.write(next)
      if (bytes.size() > MAX_HEAD) return null
      matched = if (next == END[matched].code) matched + 1 else if (next == '\r'.code) 1 else 0
    }
    return bytes.toString("ISO-8859-1").split("\r\n").filter { it.isNotEmpty() }
  }

  private fun respond(head: List<String>, output: OutputStream) {
    val request = head.firstOrNull()?.split(' ') ?: return plain(output, 400, "Bad Request", false)
    if (request.size != 3 || !request[2].startsWith("HTTP/1.")) return plain(output, 400, "Bad Request", false)
    val method = request[0]
    val bodyless = method == "HEAD"
    if (method != "GET" && method != "HEAD") return plain(output, 405, "Method Not Allowed", false, "Allow: GET, HEAD")
    val path = assetPath(request[1]) ?: return plain(output, 404, "Not Found", bodyless)
    val asset = source.find(path) ?: return plain(output, 404, "Not Found", bodyless)

    val length = asset.length
    var from = 0L
    var count = length
    var status = "200 OK"
    val extra = ArrayList<String>()
    val wanted = head.drop(1).firstOrNull { it.startsWith("range:", ignoreCase = true) }?.substringAfter(':')?.trim()
    when (val range = wanted?.let { parseRange(it, length) }) {
      null -> Unit
      UNSATISFIABLE -> return plain(output, 416, "Range Not Satisfiable", bodyless, "Content-Range: bytes */$length")
      else -> {
        from = range.first
        count = range.last - range.first + 1
        status = "206 Partial Content"
        extra += "Content-Range: bytes ${range.first}-${range.last}/$length"
      }
    }
    writeHead(output, status, contentType(path), count, extra)
    if (bodyless || count == 0L) return
    asset.open().use { stream ->
      var skip = from
      while (skip > 0) {
        val skipped = stream.skip(skip)
        if (skipped <= 0) {
          if (stream.read() < 0) throw IOException("asset shorter than expected")
          skip -= 1
        } else {
          skip -= skipped
        }
      }
      val buffer = ByteArray(64 * 1024)
      var left = count
      while (left > 0) {
        val read = stream.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
        if (read < 0) break
        output.write(buffer, 0, read)
        left -= read
      }
    }
  }

  private fun plain(output: OutputStream, code: Int, reason: String, bodyless: Boolean, vararg extra: String) {
    val body = "$code $reason\n".toByteArray(Charsets.UTF_8)
    writeHead(output, "$code $reason", "text/plain; charset=utf-8", body.size.toLong(), extra.asList())
    if (!bodyless) output.write(body)
  }

  private fun writeHead(output: OutputStream, status: String, type: String, length: Long, extra: List<String>) {
    val lines = StringBuilder("HTTP/1.1 $status\r\n")
      .append("Content-Type: $type\r\n")
      .append("Content-Length: $length\r\n")
      .append("Accept-Ranges: bytes\r\n")
      .append("Cache-Control: no-cache\r\n")
      .append("X-Content-Type-Options: nosniff\r\n")
      .append("Connection: close\r\n")
    for (line in extra) lines.append(line).append("\r\n")
    output.write(lines.append("\r\n").toString().toByteArray(Charsets.ISO_8859_1))
  }

  companion object {
    private const val END = "\r\n\r\n"
    private const val MAX_HEAD = 16 * 1024
    private val UNSATISFIABLE = LongRange.EMPTY

    /** The asset a request target names, or null if it must not be served. "/" is the start page. */
    fun assetPath(target: String): String? {
      if (!target.startsWith("/")) return null
      val decoded = decode(target.substringBefore('?').substringBefore('#')) ?: return null
      val segments = decoded.split('/').filter { it.isNotEmpty() }
      for (segment in segments) {
        if (segment == "." || segment == ".." || segment.any { it == '\\' || it == ':' || it < ' ' }) return null
      }
      return if (segments.isEmpty()) "index.html" else segments.joinToString("/")
    }

    private fun decode(text: String): String? {
      if ('%' !in text) return text
      val bytes = ByteArrayOutputStream()
      var index = 0
      while (index < text.length) {
        val character = text[index]
        if (character == '%') {
          if (index + 2 >= text.length) return null
          val high = Character.digit(text[index + 1], 16)
          val low = Character.digit(text[index + 2], 16)
          if (high < 0 || low < 0) return null
          bytes.write(high * 16 + low)
          index += 3
        } else {
          val encoded = character.toString().toByteArray(Charsets.UTF_8)
          bytes.write(encoded, 0, encoded.size)
          index += 1
        }
      }
      return bytes.toString("UTF-8")
    }

    /**
     * One byte range of a `length`-byte body. Null means "send everything" (no range, a form we do
     * not serve, or several ranges); UNSATISFIABLE means the range starts past the end.
     */
    fun parseRange(header: String, length: Long): LongRange? {
      if (!header.startsWith("bytes=")) return null
      val spec = header.substring(6).trim()
      if (',' in spec) return null
      val dash = spec.indexOf('-')
      if (dash < 0) return null
      val first = spec.substring(0, dash).trim()
      val last = spec.substring(dash + 1).trim()
      if (first.isEmpty()) {
        val suffix = last.toLongOrNull() ?: return null
        if (suffix <= 0) return UNSATISFIABLE
        if (length == 0L) return UNSATISFIABLE
        return maxOf(0, length - suffix)..(length - 1)
      }
      val start = first.toLongOrNull() ?: return null
      if (start < 0) return null
      // An open end ("100-") runs to the last byte; a written end before the start is not a range at all.
      val end = if (last.isEmpty()) Long.MAX_VALUE else (last.toLongOrNull() ?: return null)
      if (end < start) return null
      if (start >= length) return UNSATISFIABLE
      return start..minOf(end, length - 1)
    }

    fun isUnsatisfiable(range: LongRange?): Boolean = range === UNSATISFIABLE

    fun contentType(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
      "html" -> "text/html; charset=utf-8"
      "js" -> "text/javascript; charset=utf-8"
      "css" -> "text/css; charset=utf-8"
      "json" -> "application/json; charset=utf-8"
      "svg" -> "image/svg+xml"
      "png" -> "image/png"
      "jpg", "jpeg" -> "image/jpeg"
      "webp" -> "image/webp"
      "ico" -> "image/x-icon"
      "mp3" -> "audio/mpeg"
      "wav" -> "audio/wav"
      "woff2" -> "font/woff2"
      "txt", "md" -> "text/plain; charset=utf-8"
      else -> "application/octet-stream"
    }
  }
}
