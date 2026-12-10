package expo.modules.beatlabdrum.protocol

/** Receives one complete frame; `frame[offset until offset + PressureFrameParser.FRAME]` is valid only during the call. */
fun interface FrameSink {
  fun onFrame(frame: ByteArray, offset: Int)
}

/** Where the AA 55 03 99 marker sits relative to the 1024 pressure bytes. */
enum class FrameMode(val id: String) {
  AUTO("auto"),
  PREFIX("prefix"),
  SUFFIX("suffix");

  companion object {
    fun from(id: String?): FrameMode? = values().firstOrNull { it.id == id }
  }
}

/**
 * Stream parser for exactly 1024 pressure bytes and the AA 55 03 99 marker, without remapping.
 * Port of FrameParser in the fabric drum workbench (client/src/drum/protocol.ts).
 *
 * The frame length is fixed, so a marker pattern inside the pressure data never cuts a frame.
 * AUTO is a start-up guess, not a proof of the wire direction: a first marker with fewer than 1024
 * bytes before it selects PREFIX, one with at least 1024 bytes before it selects SUFFIX and uses the
 * last 1024 of them. Joining a continuous marker/data/marker/data stream half-way is ambiguous;
 * choose an explicit mode when the direction is known. `detected` is the interpretation in use
 * until the next reset.
 *
 * The protocol has no length field, checksum or sequence number. A PREFIX frame is delivered as
 * soon as its 1024 bytes are in; a damaged boundary that follows cannot take that back.
 * `invalidFrames` counts the times an expected boundary was missing, not physical frames lost.
 * `droppedBytes` counts input that was thrown away, never data or markers that were consumed.
 */
class PressureFrameParser(mode: FrameMode = FrameMode.AUTO) {
  private val buffer = ByteArray(CAPACITY)
  private var start = 0
  private var end = 0
  // At most three bytes that were already consumed are kept in front of `start`: a marker can begin
  // in them when a damaged PREFIX frame ended at the wrong byte.
  private var history = 0
  private var synchronized = false

  var mode: FrameMode = mode
    private set

  /** PREFIX or SUFFIX once known, null before that. */
  var detected: FrameMode? = null
    private set

  /** Complete frames delivered since the last reset. */
  var frames = 0L
    private set

  var droppedBytes = 0L
    private set

  var invalidFrames = 0L
    private set

  /** Input that has not been consumed yet; never more than 1027 bytes between two calls. */
  val buffered: Int get() = end - start

  /** The direction frames are being read in: the explicit mode, or what AUTO has settled on. */
  val effective: FrameMode? get() = if (mode == FrameMode.AUTO) detected else mode

  fun reset(mode: FrameMode = this.mode) {
    this.mode = mode
    start = 0
    end = 0
    history = 0
    synchronized = false
    detected = null
    frames = 0
    droppedBytes = 0
    invalidFrames = 0
  }

  fun accept(bytes: ByteArray, count: Int, sink: FrameSink) {
    var offset = 0
    while (offset < count) {
      if (end == buffer.size) {
        // Keep the overlap history as well as the unread bytes.
        val from = start - history
        System.arraycopy(buffer, from, buffer, 0, end - from)
        end -= from
        start = history
      }
      val length = minOf(count - offset, buffer.size - end)
      System.arraycopy(bytes, offset, buffer, end, length)
      end += length
      offset += length
      // parse() always drains complete frames and noise, so the buffer cannot fill up for good.
      parse(sink)
    }
  }

  private fun markerAt(position: Int): Boolean {
    if (position < 0 || position + MARKER.size > end) return false
    for (index in MARKER.indices) if (buffer[position + index] != MARKER[index]) return false
    return true
  }

  private fun findMarker(from: Int): Int {
    for (position in from..end - MARKER.size) if (markerAt(position)) return position
    return -1
  }

  /** Whether the `length` bytes at `position` are the first bytes of a marker. */
  private fun markerStartsAt(position: Int, length: Int): Boolean {
    for (index in 0 until length) if (buffer[position + index] != MARKER[index]) return false
    return true
  }

  /** How many bytes at the very end of the input could be the beginning of a marker. */
  private fun partialMarkerLength(from: Int): Int {
    var length = minOf(MARKER.size - 1, end - from)
    while (length > 0) {
      if (markerStartsAt(end - length, length)) return length
      length--
    }
    return 0
  }

  private fun discardBefore(position: Int) {
    // A marker that is found again may begin in the overlap history; those bytes were consumed
    // already and are not counted as dropped.
    droppedBytes += maxOf(0, position - start)
    start = position
    history = 0
  }

  private fun emit(payloadStart: Int, next: Int, direction: FrameMode, sink: FrameSink) {
    start = next
    history = if (direction == FrameMode.PREFIX) MARKER.size - 1 else 0
    synchronized = true
    detected = direction
    frames++
    sink.onFrame(buffer, payloadStart)
  }

  private fun parse(sink: FrameSink) {
    while (buffered > 0) {
      var direction = effective
      if (direction == null) {
        val marker = findMarker(start)
        if (marker < 0) {
          // AUTO needs the bytes in front of a marker as well as a marker that is still arriving.
          discardBefore(maxOf(start, end - (WIRE - 1)))
          return
        }
        if (marker - start >= FRAME) {
          direction = FrameMode.SUFFIX
          discardBefore(marker - FRAME)
        } else {
          direction = FrameMode.PREFIX
          discardBefore(marker)
        }
        detected = direction
      }

      if (direction == FrameMode.PREFIX) {
        if (!markerAt(start)) {
          // The expected header is still arriving and correct so far: not an error.
          if (buffered < MARKER.size && markerStartsAt(start, buffered)) return
          val searchFrom = start - history
          if (synchronized) {
            invalidFrames++
            synchronized = false
          }
          val marker = findMarker(searchFrom)
          if (marker < 0) {
            val keepFrom = end - partialMarkerLength(searchFrom)
            if (keepFrom < start) {
              // The marker being awaited reaches back into bytes that were delivered already.
              // They stay borrowed, so they are not counted as dropped if it turns out not to be one.
              history = start - keepFrom
            } else {
              discardBefore(keepFrom)
            }
            return
          }
          // Search from the real unread position; never skip an assumed 1028-byte damaged frame.
          discardBefore(marker)
        }
        detected = FrameMode.PREFIX
        if (buffered < WIRE) return
        // Neither search inside the payload nor wait for the next header.
        emit(start + MARKER.size, start + WIRE, FrameMode.PREFIX, sink)
      } else {
        if (buffered < WIRE) return
        val boundary = start + FRAME
        if (!markerAt(boundary)) {
          if (synchronized) {
            invalidFrames++
            synchronized = false
          }
          // The fixed boundary comes first. Without it, take the 1024 bytes in front of the next
          // marker; an earlier marker pattern may be pressure data, so never cut there.
          val marker = findMarker(boundary)
          if (marker < 0) {
            discardBefore(maxOf(start, end - (WIRE - 1)))
            return
          }
          discardBefore(marker - FRAME)
        }
        emit(start, start + WIRE, FrameMode.SUFFIX, sink)
      }
    }
  }

  companion object {
    const val FRAME = 1024
    val MARKER = byteArrayOf(0xaa.toByte(), 0x55, 0x03, 0x99.toByte())
    private val WIRE = FRAME + MARKER.size
    /** Much more than the 1030 bytes that can be waiting, so the buffer is seldom moved. */
    private const val CAPACITY = 16384

    fun encode(data: ByteArray, direction: FrameMode): ByteArray {
      require(data.size == FRAME) { "Expected $FRAME pressure bytes, received ${data.size}" }
      require(direction != FrameMode.AUTO) { "A frame is encoded as PREFIX or SUFFIX" }
      return if (direction == FrameMode.PREFIX) MARKER + data else data + MARKER
    }
  }
}
