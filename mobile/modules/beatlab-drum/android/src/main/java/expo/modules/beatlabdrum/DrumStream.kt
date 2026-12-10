package expo.modules.beatlabdrum

import java.io.Closeable

/**
 * The bytes of the drum, however they arrive: a CH340 over USB, or a BLE link on service FFF0.
 * DrumSession only needs a blocking read, so both transports look the same to it.
 */
interface DrumStream : Closeable {
  /** Largest packet the transport delivers at once; a read buffer should be a multiple of it. */
  val packetSize: Int

  /**
   * Bytes read into [buffer], or a negative value when nothing arrived in time or the transfer failed.
   * Blocks for at most [timeoutMs].
   */
  fun read(buffer: ByteArray, timeoutMs: Int): Int
}
