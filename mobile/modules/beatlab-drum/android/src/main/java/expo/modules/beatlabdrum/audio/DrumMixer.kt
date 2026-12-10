package expo.modules.beatlabdrum.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.os.Build
import android.os.Process
import expo.modules.beatlabdrum.R
import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.math.roundToInt

/**
 * Plays drum hits through one always-running stereo AudioTrack in low-latency mode.
 * A hit is picked up at the next block (a few milliseconds) and mixed in from its first sample.
 */
class DrumMixer(private val context: Context) {
  private class Trigger(val pad: Int, val velocity: Float, val detectNanos: Long)

  private val triggers = ConcurrentLinkedQueue<Trigger>()
  private var thread: Thread? = null
  private var mixer: VoiceMixer? = null
  private var bank: VoiceBank? = null
  private var bankRate = 0
  @Volatile private var running = false
  @Volatile private var kit = DrumVoices.STUDIO
  @Volatile private var volume = 0.68f

  @Volatile var sampleRate = 0; private set
  @Volatile var blockFrames = 0; private set
  @Volatile var bufferFrames = 0; private set
  @Volatile var lowLatency = false; private set
  @Volatile var underruns = 0; private set
  /** How many of the eight studio pads play their recording; the rest use a synthesised stand-in. -1 before the sounds are prepared. */
  @Volatile var samplePads = -1; private set
  /** Estimated time from handing samples to the system until they are played, in ms; -1 if unknown. */
  @Volatile var outputLatencyMs = -1.0; private set
  /** Time from the USB read that completed a hit's frame to its samples being handed over, in ms. */
  @Volatile var lastHandOverMs = -1.0; private set
  @Volatile var maxHandOverMs = -1.0; private set

  val isRunning: Boolean get() = running

  fun setKit(index: Int) {
    kit = index
    mixer?.kit = index
  }

  fun setVolume(value: Float) {
    volume = value.coerceIn(0f, 1f)
    mixer?.volume = volume
  }

  /** Hits that arrive while the output is stopped are dropped, never played late. */
  fun trigger(pad: Int, velocity: Float, detectNanos: Long) {
    if (running) triggers.add(Trigger(pad, velocity, detectNanos))
  }

  fun resetHandOverMax() {
    maxHandOverMs = -1.0
  }

  /**
   * Reads the recordings and prepares every voice for the device's output rate, so that the first
   * connection does not have to wait for it. start() does the same when this was not called.
   */
  @Synchronized
  fun prepare() {
    voicesFor(outputRate())
  }

  @Synchronized
  fun start(): Boolean {
    if (running) return true
    val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val rate = outputRate()
    val native = manager.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)?.toIntOrNull()?.takeIf { it in 16..8192 } ?: 192
    val minimum = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT)
    if (minimum <= 0) return false
    val track = try {
      val builder = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setSampleRate(rate)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .build()
        )
        .setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(minimum)
      if (Build.VERSION.SDK_INT >= 26) builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
      builder.build()
    } catch (_: Exception) {
      return false
    }
    if (track.state != AudioTrack.STATE_INITIALIZED) {
      track.release()
      return false
    }
    // Mix in blocks no longer than 5 ms so a hit never waits long for the next one.
    val block = if (native <= rate / 200) native else rate / 400
    val capacity = track.bufferCapacityInFrames
    track.setBufferSizeInFrames(minOf(capacity, maxOf(native, block) * 2))

    val voices = VoiceMixer(voicesFor(rate).voices)
    voices.kit = kit
    voices.volume = volume
    mixer = voices
    sampleRate = rate
    blockFrames = block
    bufferFrames = track.bufferSizeInFrames
    lowLatency = Build.VERSION.SDK_INT >= 26 && track.performanceMode == AudioTrack.PERFORMANCE_MODE_LOW_LATENCY
    underruns = 0
    outputLatencyMs = -1.0
    lastHandOverMs = -1.0
    maxHandOverMs = -1.0
    triggers.clear()
    running = true
    thread = Thread({ run(track, voices, rate, block, native, capacity) }, "beatlab-audio").also { it.start() }
    return true
  }

  @Synchronized
  fun stop() {
    if (!running) return
    running = false
    thread?.join(800)
    thread = null
    mixer = null
    triggers.clear()
  }

  private fun outputRate(): Int {
    val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    return manager.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toIntOrNull()?.takeIf { it in 8000..192000 } ?: 48000
  }

  /** The prepared voices are kept: the recordings are only read and resampled again when the output rate changes. */
  private fun voicesFor(rate: Int): VoiceBank {
    bank?.takeIf { bankRate == rate }?.let { return it }
    val created = DrumVoices.render(rate) { pad -> recording(DrumVoices.STUDIO_FILES[pad]) }
    bank = created
    bankRate = rate
    samplePads = created.samplePads
    return created
  }

  private fun recording(file: String): ByteArray? {
    val id = when (file) {
      "crash_01" -> R.raw.crash_01
      "tom_01" -> R.raw.tom_01
      "ride_01" -> R.raw.ride_01
      "snare_01" -> R.raw.snare_01
      "tom_02" -> R.raw.tom_02
      "hihat_closed" -> R.raw.hihat_closed
      "kick_01" -> R.raw.kick_01
      "tom_03" -> R.raw.tom_03
      else -> return null
    }
    return try {
      context.resources.openRawResource(id).use { it.readBytes() }
    } catch (_: Exception) {
      null
    }
  }

  private fun run(track: AudioTrack, voices: VoiceMixer, rate: Int, block: Int, native: Int, capacity: Int) {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    val mixed = FloatArray(block * 2)
    val stereo = ShortArray(block * 2)
    val stamp = AudioTimestamp()
    var written = 0L
    var sinceCheck = 0
    var seenUnderruns = 0
    try {
      track.play()
      while (running) {
        var trigger = triggers.poll()
        val handOver = System.nanoTime()
        while (trigger != null) {
          voices.start(trigger.pad, trigger.velocity)
          if (trigger.detectNanos != 0L) {
            val waited = (handOver - trigger.detectNanos) / 1e6
            lastHandOverMs = waited
            if (waited > maxHandOverMs) maxHandOverMs = waited
          }
          trigger = triggers.poll()
        }
        voices.mix(mixed, block)
        for (index in stereo.indices) {
          stereo[index] = (mixed[index] * 32767f).roundToInt().coerceIn(-32768, 32767).toShort()
        }
        if (track.write(stereo, 0, stereo.size) < 0) break
        written += block
        sinceCheck += block
        if (sinceCheck >= rate / 2) {
          sinceCheck = 0
          if (track.getTimestamp(stamp)) {
            val played = stamp.framePosition + (System.nanoTime() - stamp.nanoTime) * rate / 1e9
            val ahead = written - played
            if (ahead >= 0 && ahead < rate) outputLatencyMs = ahead * 1000.0 / rate
          }
          // A buffer that runs dry clicks; give it one more block each time that happens.
          val count = track.underrunCount
          if (count > seenUnderruns) {
            seenUnderruns = count
            track.setBufferSizeInFrames(minOf(capacity, track.bufferSizeInFrames + native))
            bufferFrames = track.bufferSizeInFrames
          }
          underruns = count
        }
      }
    } catch (_: Exception) {
      // the output device went away; stop quietly, start() can be called again
    } finally {
      running = false
      try {
        track.pause()
        track.flush()
      } catch (_: Exception) {
        // already stopped
      }
      track.release()
    }
  }
}
