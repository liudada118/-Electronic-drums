package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.protocol.M2P2Parser
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.random.Random

/** The M2P2 decoder against the documented sample and against records built the way the drum builds them. */
class M2P2ParserTest {
  private val uart = byteArrayOf(0xaa.toByte(), 0x55, 0x03, 0x99.toByte())

  private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

  /** The sample of docs/bluetooth-m2p2.md: an all-zero 8-bit frame, CRC 8C2938CD. */
  private val sample = bytes(
    0x4d, 0x32, 0x50, 0x32, 0x01, 0x00, 0x15, 0x00, 0x01, 0x00, 0x00, 0x00, 0xcd, 0x38, 0x29, 0x8c,
    0x03, 0xaa, 0x55, 0x03, 0x99, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00
  )

  /** Literal runs only: the simplest valid PackBits, as in tests/bluetooth-m2p2.test.cjs. */
  private fun record(frame: ByteArray, sequence: Int = 1, crc: Long = M2P2Parser.crc32(frame)): ByteArray {
    val body = ArrayList<Byte>()
    var at = 0
    while (at < frame.size) {
      val count = minOf(128, frame.size - at)
      body.add((count - 1).toByte())
      for (index in 0 until count) body.add(frame[at + index])
      at += count
    }
    val header = ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN)
    header.put(bytes(0x4d, 0x32, 0x50, 0x32, 0x01, 0x00))
    header.putShort(body.size.toShort())
    header.putInt(sequence)
    header.putInt(crc.toInt())
    return header.array() + body.toByteArray()
  }

  private fun frame8(random: Random): ByteArray = uart + ByteArray(1024) { random.nextInt(256).toByte() }

  private class Collected {
    val frames = ArrayList<ByteArray>()
    val widths = ArrayList<Int>()
    val parser = M2P2Parser { frame, width, _ -> frames.add(frame); widths.add(width) }
  }

  @Test
  fun documentedSampleDecodes() {
    val got = Collected()
    got.parser.push(sample)
    assertEquals(1, got.frames.size)
    assertEquals(1028, got.frames[0].size)
    assertArrayEquals(uart + ByteArray(1024), got.frames[0])
    assertEquals(1, got.widths[0])
    assertEquals(0x8c2938cdL, M2P2Parser.crc32(got.frames[0]))
  }

  @Test
  fun recordSplitAcrossNotificationsDecodes() {
    val random = Random(7)
    val frame = frame8(random)
    val wire = record(frame)
    val got = Collected()
    // 20-byte notifications: the default ATT payload.
    var at = 0
    while (at < wire.size) {
      val count = minOf(20, wire.size - at)
      got.parser.push(wire, at, count)
      at += count
    }
    assertEquals(1, got.frames.size)
    assertArrayEquals(frame, got.frames[0])
  }

  @Test
  fun badCrcIsRejectedAndTheNextRecordStillDecodes() {
    val random = Random(11)
    val first = frame8(random)
    val second = frame8(random)
    val got = Collected()
    got.parser.push(record(first, crc = 0x12345678L) + record(second, sequence = 2))
    assertEquals(1, got.frames.size)
    assertArrayEquals(second, got.frames[0])
    assertEquals(1L, got.parser.crcErrors)
  }

  @Test
  fun garbageBeforeARecordIsSkipped() {
    val random = Random(3)
    val frame = frame8(random)
    val got = Collected()
    got.parser.push(bytes(0x00, 0x4d, 0x32, 0x13, 0x37) + record(frame))
    assertEquals(1, got.frames.size)
    assertArrayEquals(frame, got.frames[0])
  }

  @Test
  fun attitudeTailIsKeptAndSixteenBitIsRecognised() {
    val random = Random(5)
    val withTail = frame8(random) + ByteArray(16) { it.toByte() }
    val sixteen = uart + ByteArray(2048) { random.nextInt(256).toByte() }
    val got = Collected()
    got.parser.push(record(withTail) + record(sixteen, sequence = 2))
    assertEquals(listOf(1, 2), got.widths)
    assertEquals(1044, got.frames[0].size)
  }
}
