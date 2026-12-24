package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.audio.DrumVoices
import expo.modules.beatlabdrum.detect.DetectorConfig
import expo.modules.beatlabdrum.detect.HitDetector
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HitDetectorTest {
  private class Hit(val zone: Int, val pad: Int, val velocity: Float, val rise: Int, val time: Long, val onset: Long)

  private val frameNanos = 10_000_000L

  /**
   * Top-left cell (row, column on the front of the mat) of a 3 x 3 patch inside each of the eight zones: the
   * strips are four columns wide (zone z is columns 4z to 4z + 3), the patches at different heights.
   */
  private val spots = listOf(9 to 0, 4 to 4, 12 to 8, 7 to 12, 14 to 16, 3 to 20, 10 to 24, 16 to 28)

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
  private fun quiet(count: Int) = List(count) { blank() }

  /** A strike held for two frames on `zone` after four quiet frames, then quiet again (HITLAB reports it 30 ms in). */
  private fun strikeOn(zone: Int, value: Int = 200) = quiet(4) + List(2) { pressZone(blank(), zone, value) } + quiet(6)

  private fun run(detector: HitDetector, frames: List<ByteArray>, start: Long = 0): List<Hit> {
    val hits = ArrayList<Hit>()
    frames.forEachIndexed { index, frame ->
      detector.process(frame, 0, start + index * frameNanos) { zone, pad, velocity, rise, time, onset -> hits += Hit(zone, pad, velocity, rise, time, onset) }
    }
    return hits
  }

  @Test
  fun eachOfTheEightZonesReportsItsOwnPadOnceWithTheTimeItBegan() {
    assertEquals(8, HitDetector.ZONES)
    for (zone in 0 until 8) {
      val hit = run(HitDetector(), strikeOn(zone)).single()
      assertEquals(zone, hit.zone)
      assertEquals(DetectorConfig.DEFAULT_ZONE_PADS[zone], hit.pad)
      assertEquals(9 * (200 - 8), hit.rise)
      assertEquals("began on the fifth frame", 4 * frameNanos, hit.onset)
      assertEquals("reported once its peak was looked for", 7 * frameNanos, hit.time)
      assertEquals(0.97f, hit.velocity, 1e-6f)
    }
    assertEquals(listOf(2, 7, 4, 6, 1, 3, 0, 5), DetectorConfig.DEFAULT_ZONE_PADS)
    assertEquals(DrumVoices.PADS, DetectorConfig.DEFAULT_ZONE_PADS.size)
  }

  @Test
  fun harderStrikeIsLouder() {
    val soft = run(HitDetector(), strikeOn(4, 30)).single()
    val hard = run(HitDetector(), strikeOn(4, 250)).single()
    assertEquals(4, soft.zone)
    assertTrue(hard.velocity > soft.velocity)
    assertTrue(soft.velocity >= 0.05f && hard.velocity <= 1f)
    // HITLAB's velocity: 100 x^0.7 of the pressure added over 1800, out of 100
    assertEquals(Math.round(100 * Math.pow(9.0 * (30 - 8) / 1800, 0.7)) / 100f, soft.velocity, 1e-6f)
  }

  @Test
  fun aLoadThatIsAlreadyThereOrGrowsSlowlyDoesNotTrigger() {
    assertEquals(0, run(HitDetector(), List(20) { press(blank(), 2, 2, 200, 3, 8) }).size)
    assertEquals(0, run(HitDetector(), quiet(4) + (1..60).map { pressZone(blank(), 5, it + 8) }).size)
  }

  @Test
  fun aStrikeOnTopOfARestingLoadStillTriggers() {
    val resting = press(blank(), 2, 2, 120, 3, 8)
    val struck = pressZone(resting.copyOf(), 3, 220)
    val hits = run(HitDetector(), List(5) { resting } + listOf(struck, struck) + List(4) { resting })
    assertEquals(1, hits.size)
    assertEquals(3, hits[0].zone)
    assertEquals(5 * frameNanos, hits[0].onset)
  }

  @Test
  fun pressureFarFromTheZonesIsIgnored() {
    val detector = HitDetector()
    // every frame position that has no crossing point at all
    val nowhere = blank()
    for (index in 0 until 1024) if (index % 32 > 21) nowhere[index] = 255.toByte()
    assertEquals(0, run(detector, quiet(4) + listOf(nowhere, nowhere) + quiet(6)).size)
    val levels = IntArray(8)
    detector.copyLevels(levels)
    assertArrayEquals(IntArray(8), levels)
  }

  @Test
  fun secondStrikeAfterTheQuietTimeCountsButNotBefore() {
    val held = pressZone(blank(), 1, 120)
    val again = pressZone(blank(), 1, 230)
    // held down, struck again 50 ms after the first strike began
    val frames = quiet(4) + List(5) { held } + listOf(again, again) + quiet(8)
    assertEquals(listOf(4 * frameNanos, 9 * frameNanos), run(HitDetector(), frames).map { it.onset })
    assertEquals(listOf(4 * frameNanos), run(HitDetector(DetectorConfig(retriggerNanos = 60_000_000L)), frames).map { it.onset })
    assertEquals(30_000_000L, DetectorConfig().retriggerNanos)
  }

  @Test
  fun twoZonesStruckTogetherBothCount() {
    val both = pressZone(pressZone(blank(), 0, 200), 7, 170)
    val hits = run(HitDetector(), quiet(4) + listOf(both, both) + quiet(6))
    assertEquals(setOf(0, 7), hits.map { it.zone }.toSet())
    assertEquals(setOf(DrumVoices.RIDE, DrumVoices.HAT), hits.map { it.pad }.toSet())
  }

  @Test
  fun aZoneThatIsOffReportsNothingAndItsLevelIsStillShown() {
    val pads = DetectorConfig.DEFAULT_ZONE_PADS.toMutableList().also { it[1] = DetectorConfig.OFF }
    val detector = HitDetector(DetectorConfig(zonePads = pads))
    assertEquals(0, run(detector, strikeOn(1, 250)).size)
    assertEquals(listOf(2), run(HitDetector(DetectorConfig(zonePads = pads)), strikeOn(2, 60)).map { it.zone })
    val levels = IntArray(8)
    detector.process(pressZone(blank(), 1, 250), 0, 99 * frameNanos) { _, _, _, _, _, _ -> }
    detector.copyLevels(levels)
    assertEquals(9 * (250 - 8), levels[1])
  }

  @Test
  fun sensitivitySetsHowFarOnePointMustRise() {
    assertEquals(listOf(5, 4, 3, 2, 1, 1), listOf(0.0, 0.2, 0.4, 0.6, 0.8, 1.0).map { DetectorConfig.stepsFor(it) })
    assertEquals(2, DetectorConfig().steps)
    fun light(rise: Int) = quiet(4) + List(2) { pressZone(blank(), 6, 8 + rise) } + quiet(6)
    for ((sensitivity, steps) in listOf(0.0 to 5, 0.4 to 3, 0.6 to 2, 1.0 to 1)) {
      val config = DetectorConfig().withSensitivity(sensitivity)
      assertEquals("sensitivity $sensitivity", 1, run(HitDetector(config), light(steps)).size)
      if (steps > 1) assertEquals("sensitivity $sensitivity", 0, run(HitDetector(config), light(steps - 1)).size)
    }
  }

  @Test
  fun theNoiseFloorIsTakenOffEveryReading() {
    assertEquals(8, DetectorConfig().noiseFloor)
    val levels = IntArray(8)
    val cells = IntArray(8) { 88 }
    val hum = ByteArray(1024) { 20 }
    for ((floor, left) in listOf(0 to 20, 8 to 12, 20 to 0, 60 to 0)) {
      val detector = HitDetector(DetectorConfig().withNoiseFloor(floor))
      run(detector, listOf(hum))
      detector.copyLevels(levels)
      assertArrayEquals("floor $floor", IntArray(8) { cells[it] * left }, levels)
    }
    // a few points that flicker between 0 and 6 at rest start strikes until the floor is above them
    val flicker = (0 until 40).map { if (it > 4 && it % 6 == 0) press(blank(), 3, 24, 6, 1, 2) else blank() }
    assertTrue(run(HitDetector(DetectorConfig().withNoiseFloor(0)), flicker).isNotEmpty())
    assertEquals(0, run(HitDetector(), flicker).size)
    // the setting stays inside what a reading can be; with everything taken off nothing is left to trigger
    assertEquals(0, DetectorConfig().withNoiseFloor(-5).noiseFloor)
    assertEquals(255, DetectorConfig().withNoiseFloor(300).noiseFloor)
    assertEquals(0, run(HitDetector(DetectorConfig().withNoiseFloor(255)), strikeOn(3, 255)).size)
  }

  @Test
  fun padsCanChangeWhileRunning() {
    val detector = HitDetector()
    run(detector, quiet(4))
    detector.configure(DetectorConfig(zonePads = listOf(7, 6, 5, 4, 3, 2, 1, 0)))
    val hit = run(detector, listOf(pressZone(blank(), 5, 200), pressZone(blank(), 5, 200)) + quiet(5), start = 4 * frameNanos).single()
    assertEquals(5, hit.zone)
    assertEquals(2, hit.pad)
  }

  @Test
  fun aFrameIsReadFromItsOffsetInALargerBuffer() {
    val detector = HitDetector()
    val buffer = ByteArray(4 + 1024 + 4) { 0xff.toByte() }
    val hits = ArrayList<Int>()
    strikeOn(6).forEachIndexed { step, frame ->
      System.arraycopy(frame, 0, buffer, 4, 1024)
      detector.process(buffer, 4, step * frameNanos) { zone, _, _, _, _, _ -> hits += zone }
    }
    assertEquals(listOf(6), hits)
  }

  @Test
  fun framesThatArriveTogetherAreNotAGap() {
    // the reader stalled for 70 ms after the first frame of a strike; the rest of it comes in one burst
    val detector = HitDetector()
    val frames = quiet(4) + List(2) { pressZone(blank(), 0, 200) } + quiet(8)
    val hits = ArrayList<Long>()
    frames.forEachIndexed { index, frame ->
      val time = if (index <= 4) index * frameNanos else 110_000_000L + index * 10_000L
      detector.process(frame, 0, time) { _, _, _, _, _, onset -> hits += onset }
    }
    assertEquals(listOf(4 * frameNanos), hits)
  }

  @Test
  fun aStrikeUnderWayAtAResetPlaysOnlyOnceLetGo() {
    val detector = HitDetector()
    run(detector, quiet(5))
    detector.reset()
    assertEquals(0, run(detector, listOf(pressZone(blank(), 0, 200), pressZone(blank(), 0, 220)) + quiet(6), start = frameNanos * 100).size)
    assertEquals(1, run(detector, strikeOn(0), start = frameNanos * 200).size)
  }
}
