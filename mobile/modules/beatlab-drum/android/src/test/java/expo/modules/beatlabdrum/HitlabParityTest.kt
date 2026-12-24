package expo.modules.beatlabdrum

import expo.modules.beatlabdrum.detect.HitDetector
import expo.modules.beatlabdrum.detect.SensorMap
import expo.modules.beatlabdrum.detect.HitlabAlgorithm
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Android port of HITLAB against HITLAB's own file: the same generated frames go through
 * hitlab-algorithm.js (golden: hitlab-golden.txt, made by the pages' copy with BeatSensor's zones) and through
 * HitlabAlgorithm here, and every strike has to agree in zone, velocity, impulse, onset, latency, peak, row and
 * column. HitlabParityTests.swift checks the iOS port against the same file.
 */
class HitlabParityTest {
  /**
   * Where the generated strikes land: inside each of the eight strips (zone z is columns 4z to 4z + 3), then two
   * spots across the edge between two strips.
   */
  private val spots = listOf(9 to 0, 4 to 4, 12 to 8, 7 to 12, 14 to 16, 3 to 20, 10 to 24, 16 to 28, 10 to 6, 11 to 18)

  /** MINSTD, exact in doubles; the same generator as the golden file. */
  private class Lcg(private var seed: Long) {
    fun next(): Long {
      seed = seed * 48271 % 2147483647
      return seed
    }
  }

  private fun frames(seedStart: Long, count: Int): List<IntArray> {
    val rng = Lcg(seedStart)
    val out = ArrayList<IntArray>(count)
    var hold = 0L; var zoneRow = 0L; var zoneCol = 0L; var value = 0L; var size = 0L
    for (index in 0 until count) {
      val cells = IntArray(704)
      if (hold == 0L && rng.next() % 100 < 12) {
        val spot = spots[(rng.next() % 10).toInt()]
        zoneRow = spot.first + rng.next() % 2
        zoneCol = spot.second + rng.next() % 3
        value = 15 + rng.next() % 240
        size = 1 + rng.next() % 3
        hold = 1 + rng.next() % 5
      }
      if (hold > 0) {
        for (r in 0 until size.toInt()) for (c in 0 until size.toInt()) {
          val row = (zoneRow + r).toInt(); val col = (zoneCol + c).toInt()
          if (row < 22 && col < 32) cells[row * 32 + col] = maxOf(1L, value - (r + c) * 9L).toInt()
        }
        value = maxOf(1L, value - 25 - rng.next() % 40)
        hold -= 1
      }
      if (index in 81 until 400) { cells[4 * 32 + 1] = (60 + rng.next() % 6).toInt(); cells[5 * 32 + 1] = (40 + rng.next() % 4).toInt() }
      if (rng.next() % 100 < 20) cells[(rng.next() % 704).toInt()] = (rng.next() % 12).toInt()
      out.add(cells)
    }
    return out
  }

  private fun timeOf(index: Int): Double {
    if (index == 300) return index * 10.28 + 100
    return index * 10.28 + (if (index > 300) 200 else 0) + (if (index % 97 == 50) 35 else 0)
  }

  private fun golden(): List<Array<String>> {
    val text = checkNotNull(javaClass.getResourceAsStream("/hitlab-golden.txt")) { "hitlab-golden.txt is missing from the test resources" }
      .bufferedReader().readText()
    return text.lines().filter { it.isNotBlank() && !it.startsWith("#") }.map { it.split(" ").toTypedArray() }
  }

  @Test
  fun theAndroidPortGivesTheStrikesOfHitlabItself() {
    val expected = golden()
    assertTrue(expected.size > 300)
    val zoneCells = Array(8) { zone -> (0 until 704).filter { SensorMap.ZONE_OF_CELL[it] == zone }.toIntArray() }
    val actual = ArrayList<String>()
    for (seed in longArrayOf(1, 7, 2026)) {
      val algorithm = HitlabAlgorithm(zoneCells, HitlabAlgorithm.Config(quantizationSteps = if (seed == 7L) 1.0 else 2.0, minRetriggerMs = if (seed == 2026L) 45.0 else 30.0))
      frames(seed, 700).forEachIndexed { index, cells ->
        for (hit in algorithm.process(cells, timeOf(index))) {
          actual.add(listOf(seed, index, hit.zone, hit.velocity, js(round1(hit.increment)), js(round1(hit.onsetMs)), js(round1(hit.latencyMs)), hit.peakSum, js(round1(hit.row)), js(round1(hit.column))).joinToString(" "))
        }
      }
    }
    assertEquals(expected.size, actual.size)
    for (i in expected.indices) {
      val want = expected[i]; val got = actual[i].split(" ")
      // strings for the exact columns; floats to a tenth either way for row and column (the last bit of hypot/pow)
      assertEquals("line $i (${want.take(8)})", want.take(8).joinToString(" "), got.take(8).joinToString(" "))
      for (k in 8..9) assertTrue("line $i column $k: ${want[k]} vs ${got[k]}", Math.abs(want[k].toDouble() - got[k].toDouble()) <= 0.1001)
    }
  }

  /** HITLAB's round1, with Math.round of JavaScript. */
  private fun round1(value: Double): Double = HitlabAlgorithm.jsRound(value * 10) / 10

  /** A number as JavaScript writes it: no ".0" on whole numbers. */
  private fun js(value: Double): String = if (value == Math.floor(value) && Math.abs(value) < 1e15) value.toLong().toString() else value.toString()
}
