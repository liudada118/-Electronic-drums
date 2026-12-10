package expo.modules.beatlabdrum.protocol

/**
 * Decodes the M2P2 record stream the drum sends over Bluetooth (service FFF0, characteristic FFF1).
 * A port of M2P2Parser.swift and of drum-bluetooth.js, kept byte for byte so the three agree.
 *
 * A record is a 16-byte header: "M2P2", 0x01, 0x00, a 16-bit little-endian payload length, a 32-bit
 * little-endian sequence number and a 32-bit little-endian CRC32 of the decoded frame; then the
 * PackBits-coded UART frame. Decoded, it is the same `AA 55 03 99` + 1024 pressure bytes the USB
 * line carries, so the rest of the pipeline is shared.
 *
 * A notification may carry a whole record or part of one: the parser keeps its own buffer.
 */
class M2P2Parser(private val onFrame: (uartFrame: ByteArray, bytesPerPoint: Int, sequence: Long) -> Unit) {
  companion object {
    val MAGIC = byteArrayOf(0x4d, 0x32, 0x50, 0x32)                          // "M2P2"
    val UART_HEADER = byteArrayOf(0xaa.toByte(), 0x55, 0x03, 0x99.toByte())
    const val HEADER_SIZE = 16
    const val POINTS = 1024
    const val WIRE = 4 + POINTS                                               // 1028
    const val MAX_UART = 2104                                                 // 8 or 16 bit points plus the longest tail
    const val MAX_PAYLOAD = 2 * MAX_UART                                      // one command makes at least one byte
    const val MIN_PAYLOAD = 2 * ((WIRE + 127) / 128)                          // the shortest run of repeat commands
    const val MAX_RECORD = HEADER_SIZE + MAX_PAYLOAD
    private val ATTITUDE_LENGTHS = intArrayOf(0, 16, 36, 52)

    private val CRC_TABLE = IntArray(256).also { table ->
      for (index in 0 until 256) {
        var crc = index
        repeat(8) { crc = (crc ushr 1) xor (if (crc and 1 != 0) 0xedb88320.toInt() else 0) }
        table[index] = crc
      }
    }

    /** IEEE CRC32: reflected polynomial 0xEDB88320, initial and final XOR 0xFFFFFFFF. */
    fun crc32(bytes: ByteArray, from: Int = 0, to: Int = bytes.size): Long {
      var crc = -1
      for (index in from until to) crc = (crc ushr 8) xor CRC_TABLE[(crc xor bytes[index].toInt()) and 0xff]
      return (crc.inv().toLong() and 0xffffffffL)
    }
  }

  var frames = 0L; private set
  var invalidFrames = 0L; private set
  var crcErrors = 0L; private set
  var decodeErrors = 0L; private set
  var formatErrors = 0L; private set
  var droppedBytes = 0L; private set

  private val buffer = ByteArray(MAX_RECORD)
  private var start = 0
  private var end = 0
  private val decoded = ByteArray(MAX_UART)

  private val buffered get() = end - start

  fun reset() {
    start = 0
    end = 0
    frames = 0
    invalidFrames = 0
    crcErrors = 0
    decodeErrors = 0
    formatErrors = 0
    droppedBytes = 0
  }

  fun push(bytes: ByteArray, offset: Int = 0, length: Int = bytes.size - offset) {
    var read = offset
    val stop = offset + length
    while (read < stop) {
      if (end == buffer.size) {
        System.arraycopy(buffer, start, buffer, 0, end - start)
        end -= start
        start = 0
      }
      val count = minOf(stop - read, buffer.size - end)
      System.arraycopy(bytes, read, buffer, end, count)
      end += count
      read += count
      parse()
    }
  }

  private fun u8(position: Int) = buffer[position].toInt() and 0xff

  private fun u32(position: Int): Long =
    (u8(position).toLong()) or (u8(position + 1).toLong() shl 8) or
      (u8(position + 2).toLong() shl 16) or (u8(position + 3).toLong() shl 24)

  private fun findMagic(from: Int): Int {
    var at = from
    while (at <= end - MAGIC.size) {
      if (buffer[at] == MAGIC[0] && buffer[at + 1] == MAGIC[1] && buffer[at + 2] == MAGIC[2] && buffer[at + 3] == MAGIC[3]) return at
      at += 1
    }
    return -1
  }

  private fun discardBefore(position: Int) {
    droppedBytes += position - start
    start = position
  }

  private fun reject(kind: String) {
    invalidFrames += 1
    when (kind) {
      "decode" -> decodeErrors += 1
      "crc" -> crcErrors += 1
      else -> formatErrors += 1
    }
    // A real record may begin inside this corrupt one: step over the magic only.
    discardBefore(start + 1)
  }

  /** Fixed unsigned PackBits: a control below 0x80 copies (control + 1) bytes, 0x80 and up repeats one byte (control - 0x7F) times. */
  private fun decode(from: Int, to: Int): Int {
    var read = from
    var written = 0
    while (read < to) {
      val control = u8(read)
      read += 1
      val count = (control and 0x7f) + 1
      if (written + count > MAX_UART) return -1
      if (control < 0x80) {
        if (read + count > to) return -1
        System.arraycopy(buffer, read, decoded, written, count)
        read += count
      } else {
        if (read >= to) return -1
        decoded.fill(buffer[read], written, written + count)
        read += 1
      }
      written += count
    }
    return written
  }

  /** 1 or 2 bytes per point, or 0 when the frame has no shape this drum sends. */
  private fun widthOf(length: Int): Int {
    if (length < UART_HEADER.size) return 0
    for (index in UART_HEADER.indices) if (decoded[index] != UART_HEADER[index]) return 0
    for (width in 1..2) {
      val pressureEnd = UART_HEADER.size + POINTS * width
      if (pressureEnd > length) continue
      if ((length - pressureEnd) in ATTITUDE_LENGTHS) return width
    }
    return 0
  }

  private fun parse() {
    while (buffered > 0) {
      val magic = findMagic(start)
      if (magic < 0) {
        // Nothing that could be a record: keep only the last three bytes, which may begin a magic.
        discardBefore(maxOf(start, end - (MAGIC.size - 1)))
        return
      }
      discardBefore(magic)
      if (buffered < HEADER_SIZE) return

      val version = u8(start + 4)
      val kind = u8(start + 5)
      val size = u8(start + 6) or (u8(start + 7) shl 8)
      if (version != 0x01 || kind != 0x00 || size < MIN_PAYLOAD || size > MAX_PAYLOAD) {
        reject("format")
        continue
      }
      val recordEnd = start + HEADER_SIZE + size
      if (recordEnd > end) return

      val length = decode(start + HEADER_SIZE, recordEnd)
      if (length < 0) {
        reject("decode")
        continue
      }
      if (crc32(decoded, 0, length) != u32(start + 12)) {
        reject("crc")
        continue
      }
      val width = widthOf(length)
      if (width == 0) {
        reject("format")
        continue
      }
      val sequence = u32(start + 8)
      start = recordEnd
      frames += 1
      onFrame(decoded.copyOf(length), width, sequence)
    }
  }
}
