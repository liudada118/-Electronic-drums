package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.web.AssetHttpServer
import expo.modules.beatlabdrum.web.AssetSource
import expo.modules.beatlabdrum.web.WebAsset
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL

class AssetHttpServerTest {
  private val music = ByteArray(200_000) { (it % 251).toByte() }
  private val files = mapOf(
    "index.html" to "<!doctype html><title>BEATLAB</title>".toByteArray(),
    "app.js" to "window.ok = true;".toByteArray(),
    "assets/music/song.mp3" to music,
    "assets/名字 带空格.svg" to "<svg/>".toByteArray(),
    "empty.txt" to ByteArray(0)
  )
  private val asked = ArrayList<String>()
  private val source = AssetSource { path ->
    synchronized(asked) { asked += path }
    files[path]?.let { bytes -> WebAsset(bytes.size.toLong()) { ByteArrayInputStream(bytes) } }
  }
  private lateinit var server: AssetHttpServer
  private var port = 0

  @Before
  fun start() {
    server = AssetHttpServer(source)
    port = server.start(intArrayOf(0))
  }

  @After
  fun stop() {
    server.stop()
  }

  private class Reply(val code: Int, val headers: Map<String, String>, val body: ByteArray)

  private fun request(path: String, method: String = "GET", range: String? = null): Reply {
    val connection = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
    connection.requestMethod = method
    connection.connectTimeout = 5000
    connection.readTimeout = 5000
    if (range != null) connection.setRequestProperty("Range", range)
    val code = connection.responseCode
    val stream = if (code >= 400) connection.errorStream else connection.inputStream
    val body = stream?.use { it.readBytes() } ?: ByteArray(0)
    val headers = connection.headerFields.filterKeys { it != null }.map { it.key.lowercase() to it.value.joinToString(",") }.toMap()
    connection.disconnect()
    return Reply(code, headers, body)
  }

  @Test
  fun servesPagesWithTypesAndLengths() {
    val page = request("/")
    assertEquals(200, page.code)
    assertEquals("text/html; charset=utf-8", page.headers["content-type"])
    assertArrayEquals(files["index.html"], page.body)
    assertEquals("no-cache", page.headers["cache-control"])
    assertEquals("bytes", page.headers["accept-ranges"])

    val script = request("/app.js?v=20261113.1")
    assertEquals(200, script.code)
    assertEquals("text/javascript; charset=utf-8", script.headers["content-type"])
    assertArrayEquals(files["app.js"], script.body)

    val named = request("/assets/%E5%90%8D%E5%AD%97%20%E5%B8%A6%E7%A9%BA%E6%A0%BC.svg")
    assertEquals(200, named.code)
    assertEquals("image/svg+xml", named.headers["content-type"])

    assertEquals(200, request("/empty.txt").code)
  }

  @Test
  fun headHasNoBody() {
    val head = request("/assets/music/song.mp3", method = "HEAD")
    assertEquals(200, head.code)
    assertEquals(music.size.toString(), head.headers["content-length"])
    assertEquals("audio/mpeg", head.headers["content-type"])
    assertEquals(0, head.body.size)
  }

  @Test
  fun byteRangesAllowSeeking() {
    val middle = request("/assets/music/song.mp3", range = "bytes=1000-1999")
    assertEquals(206, middle.code)
    assertEquals("bytes 1000-1999/${music.size}", middle.headers["content-range"])
    assertArrayEquals(music.copyOfRange(1000, 2000), middle.body)

    val tail = request("/assets/music/song.mp3", range = "bytes=199000-")
    assertEquals(206, tail.code)
    assertArrayEquals(music.copyOfRange(199000, music.size), tail.body)

    val suffix = request("/assets/music/song.mp3", range = "bytes=-500")
    assertEquals(206, suffix.code)
    assertArrayEquals(music.copyOfRange(music.size - 500, music.size), suffix.body)

    val clipped = request("/assets/music/song.mp3", range = "bytes=199990-999999")
    assertEquals(206, clipped.code)
    assertEquals(10, clipped.body.size)

    val past = request("/assets/music/song.mp3", range = "bytes=${music.size}-")
    assertEquals(416, past.code)
    assertEquals("bytes */${music.size}", past.headers["content-range"])

    // forms that are not served as ranges fall back to the whole file
    assertEquals(200, request("/assets/music/song.mp3", range = "bytes=0-9,20-29").code)
    assertEquals(200, request("/assets/music/song.mp3", range = "items=0-9").code)
  }

  @Test
  fun refusesAnythingOutsideThePages() {
    assertEquals(404, request("/missing.js").code)
    assertEquals(405, request("/index.html", method = "POST").code)
    assertEquals(405, request("/index.html", method = "DELETE").code)
    for (target in listOf("/../secret", "/a/../../secret", "/%2e%2e/secret", "/..%5csecret", "/c:/windows", "/a%00b", "/%zz")) {
      assertNull("target $target", AssetHttpServer.assetPath(target))
    }
    assertEquals("index.html", AssetHttpServer.assetPath("/"))
    assertEquals("index.html", AssetHttpServer.assetPath("/?source=full"))
    assertEquals("assets/music/song.mp3", AssetHttpServer.assetPath("//assets//music/song.mp3#t=3"))
    assertNull(AssetHttpServer.assetPath("index.html"))
    // a raw request that tries to climb out never reaches the source with ".."
    Socket().use { socket ->
      socket.connect(InetSocketAddress("127.0.0.1", port), 3000)
      socket.getOutputStream().write("GET /../../etc/passwd HTTP/1.1\r\nHost: x\r\n\r\n".toByteArray())
      val reply = socket.getInputStream().readBytes().toString(Charsets.ISO_8859_1)
      assertTrue(reply.startsWith("HTTP/1.1 404"))
    }
    synchronized(asked) { assertTrue(asked.none { ".." in it }) }
  }

  @Test
  fun survivesBrokenRequestsAndKeepsServing() {
    Socket().use { socket ->
      socket.connect(InetSocketAddress("127.0.0.1", port), 3000)
      socket.getOutputStream().write("nonsense\r\n\r\n".toByteArray())
      assertTrue(socket.getInputStream().readBytes().toString(Charsets.ISO_8859_1).startsWith("HTTP/1.1 400"))
    }
    Socket().use { socket ->
      socket.connect(InetSocketAddress("127.0.0.1", port), 3000)
      socket.getOutputStream().write("GET /assets/music/song.mp3 HTTP/1.1\r\n\r\n".toByteArray())
      socket.getInputStream().read(ByteArray(100))
      // closed half-way through the body, like a seek
    }
    assertEquals(200, request("/app.js").code)
  }

  @Test
  fun listensOnLoopbackOnlyAndStops() {
    assertTrue(port in 1..65535)
    assertEquals(port, server.start(intArrayOf(0)))
    server.stop()
    assertEquals(0, server.port)
    val refused = try {
      Socket().use { it.connect(InetSocketAddress("127.0.0.1", port), 1000) }
      false
    } catch (_: Exception) {
      true
    }
    assertTrue(refused)
  }

  @Test
  fun rangeParsing() {
    assertEquals(0L..9L, AssetHttpServer.parseRange("bytes=0-9", 100))
    assertEquals(90L..99L, AssetHttpServer.parseRange("bytes=90-", 100))
    assertEquals(95L..99L, AssetHttpServer.parseRange("bytes=-5", 100))
    assertEquals(0L..99L, AssetHttpServer.parseRange("bytes=-500", 100))
    assertEquals(50L..99L, AssetHttpServer.parseRange("bytes=50-5000", 100))
    assertNull(AssetHttpServer.parseRange("bytes=9-0", 100))
    assertNull(AssetHttpServer.parseRange("bytes=a-b", 100))
    assertNull(AssetHttpServer.parseRange("bytes=5", 100))
    assertTrue(AssetHttpServer.isUnsatisfiable(AssetHttpServer.parseRange("bytes=100-", 100)))
    assertTrue(AssetHttpServer.isUnsatisfiable(AssetHttpServer.parseRange("bytes=-0", 100)))
    assertTrue(AssetHttpServer.isUnsatisfiable(AssetHttpServer.parseRange("bytes=0-", 0)))
  }
}
