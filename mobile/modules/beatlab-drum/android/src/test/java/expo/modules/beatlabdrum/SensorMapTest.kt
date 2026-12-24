package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.audio.DrumVoices
import expo.modules.beatlabdrum.detect.DetectorConfig
import expo.modules.beatlabdrum.detect.SensorMap
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SensorMapTest {
  /**
   * Zone of every crossing point, row by row: ZONE_OF_CELL of the pages' drum-sensor.js (the strips of
   * 鼓面改造, 2026-12-22, four columns each over all 22 rows), printed by Node.
   */
  private val expectedZones = List(22) { "00001111222233334444555566667777" }
  private val expectedCounts = List(8) { 88 }

  @Test
  fun cornersCarryTheChannelsOfTheHardwareTable() {
    // front of the mat: top left, top right, bottom left, bottom right
    assertEquals(22, SensorMap.channel(0, 0))
    assertEquals(1014, SensorMap.channel(0, 31))
    assertEquals(1, SensorMap.channel(21, 0))
    assertEquals(993, SensorMap.channel(21, 31))
    assertEquals(21, SensorMap.rawIndex(0, 0))
    assertEquals(1013, SensorMap.rawIndex(0, 31))
    assertEquals(0, SensorMap.rawIndex(21, 0))
    assertEquals(992, SensorMap.rawIndex(21, 31))
  }

  @Test
  fun frameHolds704CrossingPointsAnd320UnusedPositions() {
    assertEquals(22, SensorMap.ROWS)
    assertEquals(32, SensorMap.COLS)
    assertEquals(704, SensorMap.POINTS)
    assertEquals(704, SensorMap.RAW_INDEX.size)
    val used = SensorMap.RAW_INDEX.toSet()
    assertEquals("every crossing point has its own frame position", 704, used.size)
    assertTrue(used.all { it in 0 until SensorMap.RAW_SIZE })
    // A column of the mat is one group of 32 frame bytes; only the first 22 of a group are wired.
    assertTrue(used.all { it % 32 <= 21 })
    val unused = (0 until SensorMap.RAW_SIZE).filter { it !in used }
    assertEquals(320, unused.size)
    assertTrue(unused.all { it % 32 > 21 })
    for (cell in 0 until SensorMap.POINTS) {
      val row = cell / 32
      val column = cell % 32
      assertEquals(column * 32 + 21 - row, SensorMap.RAW_INDEX[cell])
    }
  }

  @Test
  fun zonesMatchThePagesCellForCell() {
    assertEquals(SensorMap.ROWS, expectedZones.size)
    val expected = IntArray(SensorMap.POINTS) { cell ->
      val mark = expectedZones[cell / 32][cell % 32]
      if (mark == '.') -1 else mark - '0'
    }
    assertArrayEquals(expected, SensorMap.ZONE_OF_CELL)
    assertEquals(expectedCounts, (0 until SensorMap.ZONES).map { zone -> SensorMap.ZONE_OF_CELL.count { it == zone } })
    assertEquals(704, SensorMap.ZONE_OF_CELL.count { it >= 0 })
  }

  @Test
  fun noCellBelongsToTwoZonesAndTheFrameOffsetsFollow() {
    for (cell in 0 until SensorMap.POINTS) {
      assertTrue("cell $cell", (0 until SensorMap.ZONES).count { SensorMap.inZone(cell, it) } <= 1)
    }
    assertEquals(expectedCounts, SensorMap.ZONE_RAW.map { it.size })
    for (zone in 0 until SensorMap.ZONES) {
      val cells = (0 until SensorMap.POINTS).filter { SensorMap.ZONE_OF_CELL[it] == zone }
      assertEquals(cells.map { (it % 32) * 32 + 21 - it / 32 }, SensorMap.ZONE_RAW[zone].toList())
    }
  }

  @Test
  fun outlineTestFollowsTheEvenOddRule() {
    val square = doubleArrayOf(1.0, 1.0, 3.0, 1.0, 3.0, 3.0, 1.0, 3.0)
    assertTrue(SensorMap.inPolygon(2.0, 2.0, square))
    assertFalse(SensorMap.inPolygon(0.5, 2.0, square))
    assertFalse(SensorMap.inPolygon(3.5, 2.0, square))
    assertFalse(SensorMap.inPolygon(2.0, 3.5, square))
    // an L shape: the notch is outside
    val notched = doubleArrayOf(0.0, 0.0, 4.0, 0.0, 4.0, 2.0, 2.0, 2.0, 2.0, 4.0, 0.0, 4.0)
    assertTrue(SensorMap.inPolygon(1.0, 3.0, notched))
    assertFalse(SensorMap.inPolygon(3.0, 3.0, notched))
  }

  @Test
  fun descriptionForThePageIsComplete() {
    val surface = SensorMap.describe(DrumVoices.PAD_NAMES, DetectorConfig.DEFAULT_ZONE_PADS.map { DrumVoices.PAD_NAMES[it] })
    assertEquals(setOf("rows", "cols", "pads", "zonePads", "zoneOfCell", "rawIndex"), surface.keys)
    assertEquals(22, surface["rows"])
    assertEquals(32, surface["cols"])
    assertEquals(listOf("crash", "tomHi", "ride", "snare", "tomMid", "hat", "kick", "tomLo"), surface["pads"])
    assertEquals(listOf("ride", "tomLo", "tomMid", "kick", "tomHi", "snare", "crash", "hat"), surface["zonePads"])
    assertEquals(SensorMap.ZONE_OF_CELL.toList(), surface["zoneOfCell"])
    assertEquals(SensorMap.RAW_INDEX.toList(), surface["rawIndex"])
    assertEquals(704, (surface["zoneOfCell"] as List<*>).size)
    assertEquals(704, (surface["rawIndex"] as List<*>).size)
  }
}
