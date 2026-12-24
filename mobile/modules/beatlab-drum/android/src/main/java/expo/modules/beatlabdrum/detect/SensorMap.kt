package expo.modules.beatlabdrum.detect

/**
 * The drum's sensing surface, as the fabric drum workbench defines it (client/src/drum/mapping.ts
 * and layout.ts): 22 rows by 32 columns of crossing points inside a 1024-byte frame, and the eight
 * drum zones of the printed artwork, strips of four columns.
 *
 * Cells are numbered row * 32 + column in the canonical view (the front of the mat): row 0 at the
 * top, column 0 on the left. The channel table of the hardware counts from one, so the cell at
 * (row, column) is channel column * 32 + 22 - row and sits at that number minus one in the frame.
 * The four corners are channels 22, 1014 (top) and 1, 993 (bottom). The 320 frame positions whose
 * offset inside a group of 32 is above 21 carry no crossing point and are never read.
 */
object SensorMap {
  const val ROWS = 22
  const val COLS = 32
  const val POINTS = ROWS * COLS
  const val RAW_SIZE = 1024
  const val ZONES = 8

  /** One-based channel number of a crossing point. */
  fun channel(row: Int, column: Int): Int = column * 32 + 22 - row

  /** Offset of a crossing point in the 1024-byte frame. */
  fun rawIndex(row: Int, column: Int): Int = channel(row, column) - 1

  /** Frame offset of every canonical cell. */
  val RAW_INDEX: IntArray = IntArray(POINTS) { rawIndex(it / COLS, it % COLS) }

  /**
   * The eight zones of the drum side (鼓面改造, 2026-12-22): strips side by side like the keys of the
   * piano side, as ZONE_COLUMNS in the pages' drum-sensor.js. Zone z is columns 4z to 4z + 3, all 22
   * rows. Zones 01 ... 08 run left to right on the sensor face, so right to left on the playing side,
   * where they read hi-hat, crash, snare, high tom, kick, mid tom, floor tom, ride: the order of the
   * game's lanes.
   */
  private val SHAPES: Array<DoubleArray> = Array(ZONES) { zone ->
    val left = 4.0 * zone
    val right = 4.0 * zone + 4
    doubleArrayOf(left, 0.0, right, 0.0, right, ROWS.toDouble(), left, ROWS.toDouble())
  }

  /** Even-odd test of drum-sensor.js inShape(), with the same arithmetic. `points` is x0, y0, x1, y1, ... */
  fun inPolygon(x: Double, y: Double, points: DoubleArray): Boolean {
    val count = points.size / 2
    var inside = false
    var j = count - 1
    for (i in 0 until count) {
      val xi = points[i * 2]
      val yi = points[i * 2 + 1]
      val xj = points[j * 2]
      val yj = points[j * 2 + 1]
      if ((yi > y) != (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
      j = i
    }
    return inside
  }

  /** Whether the centre of a canonical cell lies inside a zone's outline (drum-sensor.js shapeCells()). */
  fun inZone(cell: Int, zone: Int): Boolean = inPolygon((cell % COLS) + 0.5, (cell / COLS) + 0.5, SHAPES[zone])

  /** Zone of every canonical cell, 0-7 (the strips cover the whole surface; -1 would be a cell in no zone). */
  val ZONE_OF_CELL: IntArray = IntArray(POINTS) { cell -> (0 until ZONES).firstOrNull { inZone(cell, it) } ?: -1 }

  /** Frame offsets of the cells of each zone. */
  val ZONE_RAW: Array<IntArray> = Array(ZONES) { zone ->
    (0 until POINTS).filter { ZONE_OF_CELL[it] == zone }.map { RAW_INDEX[it] }.toIntArray()
  }

  /**
   * The back of the mat is a piano: eight keys side by side along the 32 columns, Do at column 0.
   * Key k (from 0) is columns 4k to 4k + 3, all 22 rows (PIANO_SHAPES of the pages' drum-sensor.js).
   * Frame offsets of the cells of each key.
   */
  val KEY_RAW: Array<IntArray> = Array(ZONES) { key ->
    (0 until POINTS).filter { (it % COLS) / 4 == key }.map { RAW_INDEX[it] }.toIntArray()
  }

  /**
   * Frame offsets of the core of each key: its two middle columns, 4k + 1 and 4k + 2, all rows
   * (PIANO_CORES of drum-sensor.js), where the edge of a press on the next key does not reach.
   */
  val KEY_CORE_RAW: Array<IntArray> = Array(ZONES) { key ->
    (0 until POINTS).filter { it % COLS == 4 * key + 1 || it % COLS == 4 * key + 2 }.map { RAW_INDEX[it] }.toIntArray()
  }

  /** What the page needs to draw the surface and to place a frame's bytes on it. */
  fun describe(pads: List<String>, zonePads: List<String>): Map<String, Any> = mapOf(
    "rows" to ROWS,
    "cols" to COLS,
    "pads" to pads,
    "zonePads" to zonePads,
    "zoneOfCell" to ZONE_OF_CELL.toList(),
    "rawIndex" to RAW_INDEX.toList()
  )
}
