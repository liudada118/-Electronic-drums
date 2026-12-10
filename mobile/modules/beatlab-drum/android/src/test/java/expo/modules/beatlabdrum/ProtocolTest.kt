package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.protocol.FrameMode
import expo.modules.beatlabdrum.protocol.PressureFrameParser
import expo.modules.beatlabdrum.usb.Ch340Baud
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Framing of the pressure stream. The parser cases follow server/protocol.test.ts of the fabric
 * drum workbench, whose FrameParser this one is a port of.
 */
class ProtocolTest {
  private val marker = PressureFrameParser.MARKER
  private val frameSize = PressureFrameParser.FRAME
  private val wireSize = frameSize + marker.size
  private val directions = listOf(FrameMode.PREFIX, FrameMode.SUFFIX)

  private fun payload(value: Int = 17) = ByteArray(frameSize) { value.toByte() }

  private fun encode(data: ByteArray, direction: FrameMode = FrameMode.PREFIX) = PressureFrameParser.encode(data, direction)

  private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

  private class Capture(mode: FrameMode = FrameMode.AUTO) {
    val parser = PressureFrameParser(mode)
    val received = ArrayList<ByteArray>()

    fun push(input: ByteArray, from: Int = 0, to: Int = input.size) {
      val piece = input.copyOfRange(from, to)
      parser.accept(piece, piece.size) { frame, offset ->
        received += frame.copyOfRange(offset, offset + PressureFrameParser.FRAME)
      }
    }
  }

  private fun assertFrames(expected: List<ByteArray>, capture: Capture, message: String = "") {
    assertEquals("$message frame count", expected.size, capture.received.size)
    expected.forEachIndexed { index, frame -> assertArrayEquals("$message frame $index", frame, capture.received[index]) }
  }

  @Test
  fun baudRegistersMatchTheDriverVerifiedOnHardware() {
    assertEquals(Ch340Baud.Registers(0xfa83, 0x04), Ch340Baud.registers(1000000))
    assertEquals(Ch340Baud.Registers(0xf387, 0x00), Ch340Baud.registers(921600))
    assertEquals(Ch340Baud.Registers(0xcc83, 0x08), Ch340Baud.registers(115200))
    assertNull(Ch340Baud.registers(9600))
    assertNull(Ch340Baud.registers(2000000))
  }

  @Test
  fun wireContractIs1024BytesAndTheMarker() {
    assertEquals(1024, frameSize)
    assertArrayEquals(bytes(0xaa, 0x55, 0x03, 0x99), marker)
    val data = payload()
    val pre = encode(data, FrameMode.PREFIX)
    val post = encode(data, FrameMode.SUFFIX)
    assertEquals(1028, pre.size)
    assertArrayEquals(marker, pre.copyOfRange(0, 4))
    assertArrayEquals(data, pre.copyOfRange(4, 1028))
    assertArrayEquals(data, post.copyOfRange(0, 1024))
    assertArrayEquals(marker, post.copyOfRange(1024, 1028))
    for (length in listOf(0, 1, 1023, 1025, 2048)) {
      try {
        encode(ByteArray(length))
        fail("length $length was accepted")
      } catch (_: IllegalArgumentException) {
        // expected
      }
    }
    assertEquals(listOf(FrameMode.AUTO, FrameMode.PREFIX, FrameMode.SUFFIX, null), listOf("auto", "prefix", "suffix", "both").map { FrameMode.from(it) })
  }

  @Test
  fun prefixFrameSplitAnywhereIncludingInsideTheMarker() {
    for (split in listOf(1, 2, 3, 4, 111, 1027)) {
      val capture = Capture(FrameMode.PREFIX)
      val data = payload()
      val wire = encode(data)
      capture.push(wire, 0, split)
      assertEquals("split $split", 0, capture.received.size)
      capture.push(wire, split)
      assertFrames(listOf(data), capture, "split $split")
      assertEquals(0, capture.parser.buffered)
      assertEquals(1L, capture.parser.frames)
      assertEquals(0L, capture.parser.droppedBytes)
      assertEquals(0L, capture.parser.invalidFrames)
    }
  }

  @Test
  fun oneByteAtATimeInEveryMode() {
    for (mode in FrameMode.values()) {
      val capture = Capture(mode)
      val data = payload()
      val wire = encode(data, if (mode == FrameMode.SUFFIX) FrameMode.SUFFIX else FrameMode.PREFIX)
      for (index in wire.indices) capture.push(wire, index, index + 1)
      assertFrames(listOf(data), capture, mode.id)
      assertEquals(1L, capture.parser.frames)
      assertEquals(0, capture.parser.buffered)
    }
  }

  @Test
  fun twoFramesInOneChunkArriveInOrder() {
    for (mode in directions) {
      val capture = Capture(mode)
      val a = payload(1)
      val b = payload(2)
      capture.push(encode(a, mode) + encode(b, mode))
      assertFrames(listOf(a, b), capture, mode.id)
      assertEquals(2L, capture.parser.frames)
      assertEquals(0L, capture.parser.invalidFrames)
      assertEquals(0, capture.parser.buffered)
    }
  }

  @Test
  fun everySplitOfTwoFramesGivesTheSameTwoFrames() {
    for (mode in directions) {
      val first = ByteArray(frameSize) { ((it * 7 + 3) % 200).toByte() }
      val second = ByteArray(frameSize) { ((it * 7 + 4) % 200).toByte() }
      val stream = encode(first, mode) + encode(second, mode)
      for (split in 1 until stream.size) {
        val capture = Capture(mode)
        capture.push(stream, 0, split)
        capture.push(stream, split)
        assertFrames(listOf(first, second), capture, "${mode.id} split $split")
      }
    }
  }

  @Test
  fun prefixFrameIsDeliveredWithoutWaitingForTheNextHeader() {
    val capture = Capture(FrameMode.PREFIX)
    capture.push(encode(payload()))
    assertEquals(1, capture.received.size)
    assertEquals(0, capture.parser.buffered)
    capture.push(marker, 0, 3)
    assertEquals(0L, capture.parser.invalidFrames)
    assertEquals(1, capture.received.size)
  }

  @Test
  fun markerBytesInsideThePressureDataNeverCutAFrame() {
    for (mode in directions) {
      val capture = Capture(mode)
      val data = payload()
      for (position in listOf(0, 7, 211, 998, 1020)) System.arraycopy(marker, 0, data, position, marker.size)
      val wire = encode(payload(1), mode) + encode(data, mode) + encode(payload(2), mode)
      var index = 0
      while (index < wire.size) {
        capture.push(wire, index, minOf(wire.size, index + 13))
        index += 13
      }
      assertFrames(listOf(payload(1), data, payload(2)), capture, mode.id)
      assertEquals(0L, capture.parser.invalidFrames)
      assertEquals(0L, capture.parser.droppedBytes)
    }
  }

  @Test
  fun firstSuffixFrameMayContainTheMarkerToo() {
    val capture = Capture(FrameMode.SUFFIX)
    val data = payload()
    System.arraycopy(marker, 0, data, 17, marker.size)
    val wire = encode(data, FrameMode.SUFFIX)
    capture.push(wire, 0, 400)
    assertEquals(0, capture.received.size)
    capture.push(wire, 400)
    assertFrames(listOf(data), capture)
  }

  @Test
  fun suffixFrameWaitsForTheWholeMarker() {
    for (missing in 1..3) {
      val capture = Capture(FrameMode.SUFFIX)
      val data = payload()
      val wire = encode(data, FrameMode.SUFFIX)
      capture.push(wire, 0, wire.size - missing)
      assertEquals(0, capture.received.size)
      capture.push(wire, wire.size - missing)
      assertFrames(listOf(data), capture, "missing $missing")
      assertEquals(0, capture.parser.buffered)
    }
  }

  @Test
  fun autoRecognisesAStreamThatStartsAtAFrame() {
    for (direction in directions) {
      val capture = Capture()
      assertNull(capture.parser.detected)
      assertNull(capture.parser.effective)
      val data = payload()
      val wire = encode(data, direction)
      capture.push(wire, 0, 2)
      capture.push(wire, 2, 1026)
      capture.push(wire, 1026)
      assertFrames(listOf(data), capture, direction.id)
      assertEquals(FrameMode.AUTO, capture.parser.mode)
      assertEquals(direction, capture.parser.detected)
      assertEquals(direction, capture.parser.effective)
    }
  }

  @Test
  fun autoDropsNoiseInFrontOfTheFirstFrame() {
    for (direction in directions) {
      val capture = Capture()
      val noise = bytes(7, 8, 0xaa, 0x55, 9)
      val data = payload()
      capture.push(noise + encode(data, direction))
      assertFrames(listOf(data), capture, direction.id)
      assertEquals(direction, capture.parser.detected)
      assertEquals(noise.size.toLong(), capture.parser.droppedBytes)
    }
  }

  @Test
  fun autoJoiningAtAMarkerReadsItAsPrefix() {
    // The same bytes are a suffix stream joined right after a frame: the parser reports the
    // interpretation it starts with and does not claim to know the direction.
    val capture = Capture()
    val data = payload()
    capture.push(marker + data + marker)
    assertEquals(FrameMode.PREFIX, capture.parser.detected)
    assertFrames(listOf(data), capture)
    assertEquals(marker.size, capture.parser.buffered)
  }

  @Test
  fun explicitModeIsEffectiveFromTheStart() {
    assertEquals(FrameMode.PREFIX, PressureFrameParser(FrameMode.PREFIX).effective)
    assertEquals(FrameMode.SUFFIX, PressureFrameParser(FrameMode.SUFFIX).effective)
    assertNull(PressureFrameParser(FrameMode.SUFFIX).detected)
  }

  @Test
  fun aMarkerSplitAcrossDiscardedNoiseIsKept() {
    val capture = Capture(FrameMode.PREFIX)
    capture.push(bytes(5, 6, 0xaa, 0x55))
    assertEquals(2L, capture.parser.droppedBytes)
    assertEquals(2, capture.parser.buffered)
    capture.push(marker.copyOfRange(2, 4) + payload())
    assertFrames(listOf(payload()), capture)
    assertEquals(2L, capture.parser.droppedBytes)
  }

  @Test
  fun noiseBetweenFramesCostsNoFrame() {
    for (mode in directions) {
      val capture = Capture(mode)
      val a = payload(1)
      val b = payload(2)
      val noise = bytes(7, 8, 9)
      capture.push(encode(a, mode) + noise + encode(b, mode))
      assertFrames(listOf(a, b), capture, mode.id)
      assertEquals(1L, capture.parser.invalidFrames)
      assertEquals(noise.size.toLong(), capture.parser.droppedBytes)
    }
  }

  @Test
  fun aShortDamagedPrefixFrameDoesNotHideTheNextOne() {
    for (missing in 1..3) {
      for (byteAtATime in listOf(false, true)) {
        val capture = Capture(FrameMode.PREFIX)
        val good = payload(2)
        val corrupt = marker + ByteArray(frameSize - missing) { 1 }
        val wire = corrupt + encode(good)
        // The first 1028 bytes are delivered at once; part of the next marker is inside them.
        capture.push(wire, 0, wireSize)
        assertEquals(1, capture.received.size)
        if (byteAtATime) for (index in wireSize until wire.size) capture.push(wire, index, index + 1)
        else capture.push(wire, wireSize)
        val label = "missing $missing, byte at a time $byteAtATime"
        assertEquals(label, 2, capture.received.size)
        assertArrayEquals(label, good, capture.received[1])
        assertEquals(label, 1L, capture.parser.invalidFrames)
        assertEquals(label, 0L, capture.parser.droppedBytes)
        assertEquals(label, 0, capture.parser.buffered)
      }
    }
  }

  @Test
  fun bytesThatWereAlreadyDeliveredAreNotCountedAsDropped() {
    val capture = Capture(FrameMode.PREFIX)
    val data = payload(1)
    data[frameSize - 1] = 0xaa.toByte()
    capture.push(encode(data))
    capture.push(bytes(0x55))
    capture.push(bytes(0x01))
    capture.push(encode(payload(2)))
    assertFrames(listOf(data, payload(2)), capture)
    assertEquals(1L, capture.parser.invalidFrames)
    assertEquals(2L, capture.parser.droppedBytes)
  }

  @Test
  fun anExtraByteAfterAPrefixFrameDoesNotSkipTheNextHeader() {
    val capture = Capture(FrameMode.PREFIX)
    val a = payload(1)
    val b = payload(2)
    capture.push(encode(a) + bytes(1) + encode(b))
    assertFrames(listOf(a, b), capture)
    assertEquals(1L, capture.parser.invalidFrames)
    assertEquals(1L, capture.parser.droppedBytes)
  }

  @Test
  fun suffixFindsTheRealMarkerAfterAShortDamagedFrame() {
    val capture = Capture(FrameMode.SUFFIX)
    val a = payload(1)
    val b = payload(2)
    capture.push(encode(a, FrameMode.SUFFIX))
    val corrupt = ByteArray(frameSize - 1) { 3 } + marker
    capture.push(corrupt + encode(b, FrameMode.SUFFIX))
    assertFrames(listOf(a, b), capture)
    assertEquals(1L, capture.parser.invalidFrames)
    assertEquals(corrupt.size.toLong(), capture.parser.droppedBytes)
  }

  @Test
  fun incompleteFramesAreHeldBack() {
    for (mode in directions) {
      val capture = Capture(mode)
      val wire = encode(payload(), mode)
      capture.push(wire, 0, wireSize - 1)
      assertEquals(0, capture.received.size)
      assertEquals(0L, capture.parser.frames)
      assertEquals(wireSize - 1, capture.parser.buffered)
      capture.push(wire, wireSize - 1)
      assertFrames(listOf(payload()), capture, mode.id)
    }
  }

  @Test
  fun inputWithoutAnyMarkerIsBoundedAndFullyAccountedFor() {
    for (mode in FrameMode.values()) {
      val capture = Capture(mode)
      val noise = ByteArray(350_000) { 0x12 }
      capture.push(noise)
      assertEquals(0, capture.received.size)
      assertTrue(capture.parser.buffered <= 1027)
      assertEquals(noise.size.toLong(), capture.parser.droppedBytes + capture.parser.buffered)
      val data = payload()
      capture.push(encode(data, if (mode == FrameMode.SUFFIX) FrameMode.SUFFIX else FrameMode.PREFIX))
      if (mode == FrameMode.AUTO) {
        // A marker after a long run without one is read as the end of a frame; noise cannot tell.
        assertEquals(FrameMode.SUFFIX, capture.parser.detected)
      } else {
        assertFrames(listOf(data), capture, mode.id)
        assertEquals(noise.size.toLong(), capture.parser.droppedBytes)
        assertEquals(0, capture.parser.buffered)
      }
    }
  }

  @Test
  fun aLongRunOfFramesIsDeliveredCompletely() {
    for (mode in directions) {
      val capture = Capture(mode)
      val data = payload()
      val wire = encode(data, mode)
      var stream = ByteArray(0)
      repeat(250) { stream += wire }
      capture.push(stream)
      assertEquals(250, capture.received.size)
      assertEquals(250L, capture.parser.frames)
      assertEquals(0L, capture.parser.invalidFrames)
      assertEquals(0L, capture.parser.droppedBytes)
      assertEquals(0, capture.parser.buffered)
      assertTrue(capture.received.all { it.contentEquals(data) })
    }
  }

  @Test
  fun framesKeepTheirBytesWhenReadInUsbSizedPieces() {
    // 128 bytes at a time, as the USB reader does, across many moves of the internal buffer; one
    // stray byte half-way forces a resynchronisation with history in play.
    for (mode in directions) {
      val capture = Capture(mode)
      var stream = ByteArray(0)
      val expected = ArrayList<ByteArray>()
      for (number in 0 until 120) {
        val data = ByteArray(frameSize) { ((it * 31 + number * 17) % 251).toByte() }
        expected += data
        stream += encode(data, mode)
        if (number == 59) stream += bytes(0x42)
      }
      var index = 0
      while (index < stream.size) {
        capture.push(stream, index, minOf(stream.size, index + 128))
        index += 128
      }
      assertFrames(expected, capture, mode.id)
      assertEquals(1L, capture.parser.invalidFrames)
      assertEquals(1L, capture.parser.droppedBytes)
    }
  }

  @Test
  fun resetClearsEverythingAndCanChangeTheMode() {
    val capture = Capture(FrameMode.PREFIX)
    capture.push(encode(payload()) + bytes(1, 2, 3, 0xaa))
    assertEquals(1L, capture.parser.frames)
    assertTrue(capture.parser.droppedBytes > 0)
    assertEquals(1L, capture.parser.invalidFrames)
    capture.parser.reset(FrameMode.SUFFIX)
    assertEquals(FrameMode.SUFFIX, capture.parser.mode)
    assertNull(capture.parser.detected)
    assertEquals(0L, capture.parser.frames)
    assertEquals(0L, capture.parser.droppedBytes)
    assertEquals(0L, capture.parser.invalidFrames)
    assertEquals(0, capture.parser.buffered)
    capture.push(encode(payload(), FrameMode.SUFFIX))
    assertEquals(1L, capture.parser.frames)
    assertEquals(FrameMode.SUFFIX, capture.parser.detected)
    capture.parser.reset()
    assertEquals(FrameMode.SUFFIX, capture.parser.mode)
    assertEquals(0L, capture.parser.frames)
  }

  @Test
  fun changingTheModeDropsAnUnfinishedFrame() {
    val capture = Capture(FrameMode.PREFIX)
    capture.push(marker)
    capture.parser.reset(FrameMode.SUFFIX)
    assertEquals(0, capture.parser.buffered)
    capture.push(encode(payload(), FrameMode.SUFFIX))
    assertFrames(listOf(payload()), capture)
  }

  @Test
  fun emptyInputChangesNothing() {
    val capture = Capture()
    capture.push(ByteArray(0))
    assertEquals(0, capture.parser.buffered)
    assertNull(capture.parser.detected)
    assertEquals(0L, capture.parser.frames)
  }
}
