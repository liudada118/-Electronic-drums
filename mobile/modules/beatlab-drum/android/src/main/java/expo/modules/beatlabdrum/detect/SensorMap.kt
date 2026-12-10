package expo.modules.beatlabdrum.detect

/**
 * The drum's sensing surface, as the fabric drum workbench defines it (client/src/drum/mapping.ts
 * and layout.ts): 22 rows by 32 columns of crossing points inside a 1024-byte frame, and the eight
 * default drum zones of the printed artwork.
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
   * Outlines of the eight zones in sensing coordinates (x along the 32 columns, y down the 22
   * rows), copied from SHAPES in layout.ts. Zone order: top row left to right, the two large
   * middle zones, bottom row left to right.
   */
  private val SHAPES: Array<DoubleArray> = arrayOf(
    doubleArrayOf(1.8, 1.6, 10.2, 1.6, 10.2, 4.6, 4.3, 4.6, 4.3, 5.3, 1.8, 5.3),
    doubleArrayOf(12.0, 1.6, 20.3, 1.6, 20.3, 4.6, 18.6, 4.6, 18.6, 5.3, 13.6, 5.3, 13.6, 4.6, 12.0, 4.6),
    doubleArrayOf(22.2, 1.6, 30.5, 1.6, 30.5, 5.3, 28.2, 5.3, 28.2, 4.6, 22.2, 4.6),
    doubleArrayOf(
      6.0, 6.2, 12.0, 6.2, 12.0, 7.2, 13.1, 7.2, 13.1, 8.2, 14.2, 8.2, 14.2, 13.9, 13.1, 13.9, 13.1, 14.9, 12.0, 14.9,
      12.0, 15.9, 6.0, 15.9, 6.0, 14.9, 4.9, 14.9, 4.9, 13.9, 3.8, 13.9, 3.8, 8.2, 4.9, 8.2, 4.9, 7.2, 6.0, 7.2
    ),
    doubleArrayOf(
      20.3, 6.2, 26.3, 6.2, 26.3, 7.2, 27.4, 7.2, 27.4, 8.2, 28.5, 8.2, 28.5, 13.9, 27.4, 13.9, 27.4, 14.9, 26.3, 14.9,
      26.3, 15.9, 20.3, 15.9, 20.3, 14.9, 19.2, 14.9, 19.2, 13.9, 18.1, 13.9, 18.1, 8.2, 19.2, 8.2, 19.2, 7.2, 20.3, 7.2
    ),
    doubleArrayOf(1.8, 17.1, 4.3, 17.1, 4.3, 17.8, 10.2, 17.8, 10.2, 20.6, 1.8, 20.6),
    doubleArrayOf(13.5, 17.1, 18.5, 17.1, 18.5, 17.8, 20.3, 17.8, 20.3, 20.6, 11.9, 20.6, 11.9, 17.8, 13.5, 17.8),
    doubleArrayOf(28.2, 17.1, 30.5, 17.1, 30.5, 20.6, 22.1, 20.6, 22.1, 17.8, 28.2, 17.8)
  )

  /** Even-odd test of mapping.ts inShape(), with the same arithmetic. `points` is x0, y0, x1, y1, ... */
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

  /** Whether the centre of a canonical cell lies inside a zone's outline (mapping.ts shapeCells()). */
  fun inZone(cell: Int, zone: Int): Boolean = inPolygon((cell % COLS) + 0.5, (cell / COLS) + 0.5, SHAPES[zone])

  /** Zone of every canonical cell, 0-7, or -1 for a cell that belongs to no zone. */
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
