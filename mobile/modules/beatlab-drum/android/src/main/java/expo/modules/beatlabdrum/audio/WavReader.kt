package expo.modules.beatlabdrum.audio

/** Decoded audio: one array of samples in -1..1 for each channel, all of the same length. */
class Pcm(val sampleRate: Int, val channels: Array<FloatArray>) {
  val frames: Int get() = channels[0].size
}

/**
 * Reads 16-bit PCM RIFF/WAVE files with one or two channels, which is what the bundled drum
 * recordings are. Plain Kotlin, so it runs in unit tests on the files themselves.
 */
object WavReader {
  /** Throws IllegalArgumentException, with the reason, for anything it cannot read. */
  fun read(bytes: ByteArray): Pcm {
    require(bytes.size >= 12 && tag(bytes, 0) == "RIFF" && tag(bytes, 8) == "WAVE") { "not a RIFF/WAVE file" }
    var sampleRate = 0
    var channelCount = 0
    var position = 12
    while (position + 8 <= bytes.size) {
      val id = tag(bytes, position)
      val declared = int32(bytes, position + 4)
      val body = position + 8
      // A size that runs past the end of the file is cut to what is there.
      val size = if (declared < 0 || declared > bytes.size - body) bytes.size - body else declared
      if (id == "fmt ") {
        require(size >= 16) { "format chunk too short" }
        var format = uint16(bytes, body)
        // WAVE_FORMAT_EXTENSIBLE carries the real format in the first two bytes of its sub-format.
        if (format == 0xfffe && size >= 26) format = uint16(bytes, body + 24)
        channelCount = uint16(bytes, body + 2)
        sampleRate = int32(bytes, body + 4)
        val blockAlign = uint16(bytes, body + 12)
        val bits = uint16(bytes, body + 14)
        require(format == 1) { "only uncompressed PCM is supported (format $format)" }
        require(bits == 16) { "only 16-bit samples are supported ($bits)" }
        require(channelCount in 1..2) { "only mono and stereo are supported ($channelCount channels)" }
        require(blockAlign == channelCount * 2) { "unexpected block size $blockAlign" }
        require(sampleRate in 8000..192000) { "unsupported sample rate $sampleRate" }
      } else if (id == "data") {
        require(channelCount > 0) { "audio data before the format chunk" }
        val frames = size / (channelCount * 2)
        require(frames > 0) { "no audio data" }
        val channels = Array(channelCount) { FloatArray(frames) }
        var at = body
        for (frame in 0 until frames) {
          for (channel in 0 until channelCount) {
            val sample = (bytes[at].toInt() and 0xff) or (bytes[at + 1].toInt() shl 8)
            channels[channel][frame] = sample / 32768f
            at += 2
          }
        }
        return Pcm(sampleRate, channels)
      }
      position = body + size + (size and 1)
    }
    throw IllegalArgumentException("no audio data chunk")
  }

  private fun tag(bytes: ByteArray, at: Int) = String(bytes, at, 4, Charsets.ISO_8859_1)

  private fun uint16(bytes: ByteArray, at: Int) = (bytes[at].toInt() and 0xff) or ((bytes[at + 1].toInt() and 0xff) shl 8)

  private fun int32(bytes: ByteArray, at: Int) = uint16(bytes, at) or (uint16(bytes, at + 2) shl 16)
}
