package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.audio.DrumVoices
import expo.modules.beatlabdrum.detect.DetectorConfig
import expo.modules.beatlabdrum.detect.HitDetector
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HitDetectorTest {
  private class Hit(val zone: Int, val pad: Int, val velocity: Float, val rise: Int, val time: Long)

  private val frameNanos = 10_000_000L

  /** Top-left cell (row, column on the front of the mat) of a 3 x 3 patch inside each of the eight zones. */
  private val spots = listOf(2 to 3, 2 to 13, 2 to 23, 9 to 7, 9 to 21, 18 to 3, 18 to 13, 18 to 23)

  /**
   * Sets a patch of crossing points, given in the canonical view, to `value`. The frame position
   * of a point is written out here, not taken from the code under test.
   */
  private fun press(frame: ByteArray, row: Int, column: Int, value: Int, rows: Int = 3, columns: Int = 3): ByteArray {
    for (y in row until row + rows) for (x in column until column + columns) frame[x * 32 + 21 - y] = value.toByte()
    return frame
  }

  private fun pressZone(frame: ByteArray, zone: Int, value: Int) = press(frame, spots[zone].first, spots[zone].second, value)

  private fun blank() = ByteArray(1024)

  private fun run(detector: HitDetector, frames: List<ByteArray>, start: Long = 0): List<Hit> {
    val hits = ArrayList<Hit>()
    frames.forEachIndexed { index, frame ->
      detector.process(frame, 0, start + index * frameNanos) { zone, pad, velocity, rise, time -> hits += Hit(zone, pad, velocity, rise, time) }
    }
    return hits
  }

  @Test
  fun eachOfTheEightZonesReportsItsOwnPad() {
    assertEquals(8, HitDetector.ZONES)
    for (zone in 0 until 8) {
      val hit = run(HitDetector(), listOf(blank(), blank(), pressZone(blank(), zone, 200))).single()
      assertEquals(zone, hit.zone)
      assertEquals(DetectorConfig.DEFAULT_ZONE_PADS[zone], hit.pad)
      assertEquals(9 * (200 - 8), hit.rise)
    }
    assertEquals(listOf(2, 0, 5, 4, 1, 7, 6, 3), DetectorConfig.DEFAULT_ZONE_PADS)
    assertEquals(DrumVoices.PADS, DetectorConfig.DEFAULT_ZONE_PADS.size)
  }

  @Test
  fun oneStrikeIsOneHitOnTheFrameItAppears() {
    val detector = HitDetector()
    val strike = pressZone(blank(), 0, 180)
    val louder = pressZone(blank(), 0, 240)
    val frames = listOf(blank(), blank(), blank(), strike, louder, strike, blank(), blank())
    val hits = run(detector, frames)
    assertEquals(1, hits.size)
    assertEquals(0, hits[0].zone)
    assertEquals(DrumVoices.RIDE, hits[0].pad)
    assertEquals(3 * frameNanos, hits[0].time)
    assertEquals(9 * (180 - 8), hits[0].rise)
  }

  @Test
  fun harderStrikeIsLouder() {
    val soft = run(HitDetector(), listOf(blank(), blank(), pressZone(blank(), 4, 60))).single()
    val hard = run(HitDetector(), listOf(blank(), blank(), pressZone(blank(), 4, 250))).single()
    assertEquals(4, soft.zone)
    assertTrue(hard.velocity > soft.velocity)
    assertTrue(soft.velocity >= 0.05f && hard.velocity <= 1f)
  }

  @Test
  fun aLoadThatIsAlreadyThereOrGrowsSlowlyDoesNotTrigger() {
    // a whole zone held down from the first frame
    val resting = List(6) { press(blank(), 2, 2, 200, 3, 8) }
    assertEquals(0, run(HitDetector(), resting).size)
    val creeping = (1..40).map { pressZone(blank(), 5, it * 5) }
    assertEquals(0, run(HitDetector(), creeping).size)
  }

  @Test
  fun aStrikeOnTopOfARestingLoadStillTriggers() {
    val resting = press(blank(), 2, 2, 120, 3, 8)
    val struck = pressZone(resting.copyOf(), 3, 220)
    val hits = run(HitDetector(), listOf(resting, resting, resting, struck))
    assertEquals(1, hits.size)
    assertEquals(3, hits[0].zone)
    assertEquals(9 * (220 - 8), hits[0].rise)
  }

  @Test
  fun pressureOutsideTheZonesIsIgnored() {
    val detector = HitDetector()
    // the two rows above the top zones, the row between the top and middle zones, the bottom row
    val between = press(press(press(blank(), 0, 0, 255, 2, 32), 5, 0, 255, 1, 32), 21, 0, 255, 1, 32)
    // and every frame position that has no crossing point at all
    for (index in 0 until 1024) if (index % 32 > 21) between[index] = 255.toByte()
    assertEquals(0, run(detector, listOf(blank(), blank(), between, blank(), between)).size)
    val levels = IntArray(8)
    detector.process(between, 0, 99 * frameNanos) { _, _, _, _, _ -> }
    detector.copyLevels(levels)
    assertArrayEquals(IntArray(8), levels)
  }

  @Test
  fun secondStrikeAfterTheQuietTimeCountsButNotBefore() {
    val strike = pressZone(blank(), 1, 200)
    // 10 ms frames: strike, release, strike again 20 ms later (inside 55 ms), then 80 ms later
    val frames = listOf(blank(), blank(), strike, blank(), strike, blank(), blank(), blank(), blank(), blank(), strike)
    val hits = run(HitDetector(), frames)
    assertEquals(listOf(2 * frameNanos, 10 * frameNanos), hits.map { it.time })
    assertTrue(hits.all { it.zone == 1 })
  }

  @Test
  fun twoZonesStruckTogetherBothCount() {
    val both = pressZone(pressZone(blank(), 0, 200), 7, 170)
    val hits = run(HitDetector(), listOf(blank(), blank(), both))
    assertEquals(setOf(0, 7), hits.map { it.zone }.toSet())
    assertEquals(setOf(DrumVoices.RIDE, DrumVoices.SNARE), hits.map { it.pad }.toSet())
  }

  @Test
  fun weakSpillIntoTheNeighbourIsIgnoredAlsoOneFrameLater() {
    // a strike on the left middle zone, a faint rise in the right one
    val strike = press(blank(), 8, 6, 230, 4, 4)
    val sameFrame = press(strike.copyOf(), 9, 20, 45)
    assertEquals(listOf(3), run(HitDetector(), listOf(blank(), blank(), sameFrame)).map { it.zone })

    // the strike is first seen half-way up, the spill arrives with the next frame
    val early = press(blank(), 8, 6, 110, 4, 4)
    val late = press(press(blank(), 8, 6, 230, 4, 4), 9, 20, 60)
    assertEquals(listOf(3), run(HitDetector(), listOf(blank(), blank(), early, late)).map { it.zone })
  }

  @Test
  fun aZoneThatIsOffReportsNothingAndDoesNotMaskItsNeighbours() {
    val pads = DetectorConfig.DEFAULT_ZONE_PADS.toMutableList().also { it[1] = DetectorConfig.OFF }
    val off = DetectorConfig(zonePads = pads)
    assertEquals(0, run(HitDetector(off), listOf(blank(), blank(), pressZone(blank(), 1, 250))).size)

    // a heavy press on zone 1 and a light strike on zone 2
    val frame = pressZone(press(blank(), 2, 13, 250, 3, 6), 2, 60)
    assertEquals("with zone 1 on, the light strike is spill-over", listOf(1), run(HitDetector(), listOf(blank(), blank(), frame)).map { it.zone })
    val detector = HitDetector(off)
    assertEquals("with zone 1 off, it counts", listOf(2), run(detector, listOf(blank(), blank(), frame)).map { it.zone })
    // the level of a zone that is off is still reported, so the panel can show it
    val levels = IntArray(8)
    detector.copyLevels(levels)
    assertEquals(18 * (250 - 8), levels[1])
    assertEquals(9 * (60 - 8), levels[2])
  }

  @Test
  fun sensitivityMovesTheThreshold() {
    val light = pressZone(blank(), 6, 30)
    val cautious = HitDetector(DetectorConfig().withSensitivity(0.0))
    val eager = HitDetector(DetectorConfig().withSensitivity(1.0))
    assertEquals(0, run(cautious, listOf(blank(), blank(), light)).size)
    assertEquals(1, run(eager, listOf(blank(), blank(), light)).size)
  }

  @Test
  fun theNoiseFloorIsTakenOffEveryReading() {
    assertEquals(8, DetectorConfig().noiseFloor)
    val levels = IntArray(8)
    val cells = intArrayOf(24, 24, 24, 88, 88, 26, 29, 26)

    // a mat that hums at 20 everywhere: what is left of each reading is 20 minus the floor, never less than nothing
    val hum = ByteArray(1024) { 20 }
    for ((floor, left) in listOf(0 to 20, 8 to 12, 20 to 0, 60 to 0)) {
      val detector = HitDetector(DetectorConfig().withNoiseFloor(floor))
      run(detector, listOf(hum))
      detector.copyLevels(levels)
      assertArrayEquals("floor $floor", IntArray(8) { cells[it] * left }, levels)
    }

    // hum that flickers between 12 and 30 looks like strikes until the floor is above it
    val low = ByteArray(1024) { 12 }
    val high = ByteArray(1024) { 30 }
    val flicker = listOf(low, low, high, low, low, low, low, low, low, high)
    assertTrue(run(HitDetector(), flicker).isNotEmpty())
    assertEquals(0, run(HitDetector(DetectorConfig().withNoiseFloor(30)), flicker).size)

    // a strike is measured from the floor up, and still found on top of the hum
    val quiet = DetectorConfig().withNoiseFloor(30)
    assertEquals(9 * (200 - 30), run(HitDetector(quiet), listOf(high, high, pressZone(high.copyOf(), 3, 200))).single().rise)

    // the setting stays inside what a reading can be; with everything taken off nothing is left to trigger
    assertEquals(0, DetectorConfig().withNoiseFloor(-5).noiseFloor)
    assertEquals(255, DetectorConfig().withNoiseFloor(300).noiseFloor)
    assertEquals(0, run(HitDetector(DetectorConfig().withNoiseFloor(255)), listOf(blank(), blank(), pressZone(blank(), 3, 255))).size)
  }

  @Test
  fun theNoiseFloorCanChangeWhileRunning() {
    val detector = HitDetector()
    val hum = ByteArray(1024) { 25 }
    val levels = IntArray(8)
    run(detector, listOf(hum, hum))
    detector.copyLevels(levels)
    assertEquals(88 * (25 - 8), levels[3])
    detector.configure(detector.config.withNoiseFloor(25))
    // the level falls when the floor goes up, which is not a strike
    assertEquals(0, run(detector, listOf(hum, hum), start = 2 * frameNanos).size)
    detector.copyLevels(levels)
    assertArrayEquals(IntArray(8), levels)
    assertEquals(DetectorConfig().threshold, detector.config.threshold)
  }

  @Test
  fun padsCanChangeWhileRunning() {
    val detector = HitDetector()
    run(detector, listOf(blank(), blank()))
    detector.configure(DetectorConfig(zonePads = listOf(7, 6, 5, 4, 3, 2, 1, 0)))
    val hit = run(detector, listOf(pressZone(blank(), 5, 200)), start = 5 * frameNanos).single()
    assertEquals(5, hit.zone)
    assertEquals(2, hit.pad)
  }

  @Test
  fun aFrameIsReadFromItsOffsetInALargerBuffer() {
    val detector = HitDetector()
    val buffer = ByteArray(4 + 1024 + 4) { 0xff.toByte() }
    val hits = ArrayList<Int>()
    for (step in 0 until 3) {
      val frame = if (step == 2) pressZone(blank(), 6, 200) else blank()
      System.arraycopy(frame, 0, buffer, 4, 1024)
      detector.process(buffer, 4, step * frameNanos) { zone, _, _, _, _ -> hits += zone }
    }
    assertEquals(listOf(6), hits)
  }

  @Test
  fun resetNeedsTwoFramesBeforeItTriggersAgain() {
    val detector = HitDetector()
    run(detector, listOf(blank(), blank(), blank()))
    detector.reset()
    val strike = pressZone(blank(), 0, 200)
    assertEquals(0, run(detector, listOf(strike), start = frameNanos * 100).size)
  }
}
