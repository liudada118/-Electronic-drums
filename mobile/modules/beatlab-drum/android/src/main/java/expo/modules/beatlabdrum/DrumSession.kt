package expo.modules.beatlabdrum

import android.os.Process
import android.util.Base64
import expo.modules.beatlabdrum.detect.DetectorConfig
import expo.modules.beatlabdrum.detect.HitDetector
import expo.modules.beatlabdrum.detect.HitSink
import expo.modules.beatlabdrum.protocol.FrameMode
import expo.modules.beatlabdrum.protocol.FrameSink
import expo.modules.beatlabdrum.protocol.PressureFrameParser

/**
 * One open connection to the drum: reads the serial stream, cuts it into frames and reports hits.
 * Everything here runs on the reader thread, so a hit reaches the listener with no hand-over.
 */
class DrumSession(
  val stream: DrumStream,
  config: DetectorConfig,
  frameMode: FrameMode,
  val connectionId: String,
  val deviceId: String,
  private val listener: Listener,
  /** "usb" or "bluetooth": what the page shows in its device panel. */
  val source: String = "usb"
) {
  interface Listener {
    /**
     * `timeNanos` is System.nanoTime() when the read that completed the frame reporting the hit returned; `onsetNanos`
     * the same for the frame the hit began on (HitSink).
     */
    fun onHit(session: DrumSession, zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: Long, onsetNanos: Long, sequence: Long)
    /** `frame` is the 1024 bytes in wire order, base64; `levels` is the energy of the eight zones. */
    fun onMonitor(session: DrumSession, frame: String, levels: IntArray)
    /** The reader stopped by itself; `message` says why. Not called after close(). */
    fun onFailed(session: DrumSession, message: String)
  }

  private val parser = PressureFrameParser(frameMode)
  private val detector = HitDetector(config)
  private val levels = IntArray(HitDetector.ZONES)
  private val frameSink = FrameSink { frame, offset -> onFrame(frame, offset) }
  private val hitSink = HitSink { zone, pad, velocity, rise, timeNanos, onsetNanos ->
    hits += 1
    listener.onHit(this, zone, pad, velocity, rise, timeNanos, onsetNanos, hits)
  }
  private var thread: Thread? = null
  private var lastMonitor = 0L
  private var readTime = 0L
  // The parser starts counting again when the frame mode changes; these keep the connection's totals.
  private var rejectedBefore = 0L
  private var droppedBefore = 0L
  @Volatile private var running = false
  @Volatile private var wantedMode = frameMode
  @Volatile var monitor = false

  @Volatile var frames = 0L; private set
  /** Times an expected frame boundary was missing. */
  @Volatile var rejected = 0L; private set
  /** Bytes thrown away while looking for a frame boundary. */
  @Volatile var droppedBytes = 0L; private set
  @Volatile var bytes = 0L; private set
  @Volatile var hits = 0L; private set
  /** PREFIX or SUFFIX as frames are being read now; null while AUTO has not seen a marker. */
  @Volatile var effectiveMode: FrameMode? = if (frameMode == FrameMode.AUTO) null else frameMode
    private set

  fun configure(config: DetectorConfig) {
    detector.configure(config)
  }

  /** Takes effect before the next bytes are read: the unfinished frame and the detector's history are dropped. */
  fun setFrameMode(mode: FrameMode) {
    wantedMode = mode
  }

  fun start() {
    running = true
    thread = Thread({ read() }, "beatlab-usb").also { it.start() }
  }

  /** Stops reading and releases the device. Safe to call more than once and from the listener. */
  fun close() {
    running = false
    val reader = thread
    thread = null
    if (reader != null && reader !== Thread.currentThread()) reader.join(600)
    stream.close()
  }

  private fun read() {
    Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
    // Four packets (128 bytes, about 1.3 ms of data at 1 000 000 baud): small enough that a frame is
    // seen as soon as its last bytes are in, large enough to keep the number of transfers down.
    val chunk = ByteArray(stream.packetSize.coerceIn(8, 512) * 4)
    var failures = 0
    while (running) {
      val started = System.nanoTime()
      val count = stream.read(chunk, READ_TIMEOUT_MS)
      readTime = System.nanoTime()
      if (!running) break
      val mode = wantedMode
      if (mode != parser.mode) {
        rejectedBefore += parser.invalidFrames
        droppedBefore += parser.droppedBytes
        parser.reset(mode)
        detector.reset()
        effectiveMode = parser.effective
      }
      if (count > 0) {
        failures = 0
        bytes += count
        parser.accept(chunk, count, frameSink)
        rejected = rejectedBefore + parser.invalidFrames
        droppedBytes = droppedBefore + parser.droppedBytes
        effectiveMode = parser.effective
      } else if (count < 0 && readTime - started < READ_TIMEOUT_MS * 500_000L) {
        // Came back well before the timeout: the transfer failed, it did not just find no data.
        if (++failures >= 5) {
          running = false
          listener.onFailed(this, "读不到鼓的数据，连接可能已断开")
          return
        }
        try { Thread.sleep(5) } catch (_: InterruptedException) { return }
      } else {
        failures = 0
      }
    }
  }

  private fun onFrame(frame: ByteArray, offset: Int) {
    frames += 1
    detector.process(frame, offset, readTime, hitSink)
    if (monitor && readTime - lastMonitor >= MONITOR_INTERVAL_NANOS) {
      lastMonitor = readTime
      detector.copyLevels(levels)
      listener.onMonitor(this, Base64.encodeToString(frame, offset, PressureFrameParser.FRAME, Base64.NO_WRAP), levels.copyOf())
    }
  }

  companion object {
    private const val READ_TIMEOUT_MS = 200
    private const val MONITOR_INTERVAL_NANOS = 80_000_000L
  }
}
