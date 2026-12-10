package expo.modules.beatlabdrum.web

import android.content.res.AssetManager
import java.io.ByteArrayInputStream
import java.io.IOException

/** Reads the pages packed into the APK under `root`. */
class AndroidAssetSource(private val assets: AssetManager, private val root: String) : AssetSource {
  override fun find(path: String): WebAsset? {
    val name = "$root/$path"
    // Stored (uncompressed) files such as the MP3s have a known length and can be read from any offset.
    try {
      val length = assets.openFd(name).use { it.length }
      return WebAsset(length) { assets.openFd(name).createInputStream() }
    } catch (_: IOException) {
      // compressed in the APK, a directory, or missing
    }
    return try {
      val bytes = assets.open(name).use { it.readBytes() }
      WebAsset(bytes.size.toLong()) { ByteArrayInputStream(bytes) }
    } catch (_: IOException) {
      null
    }
  }
}
