import Foundation

/// The drum's sensing surface, as the fabric drum workbench defines it (client/src/drum/mapping.ts
/// and layout.ts): 22 rows by 32 columns of crossing points inside a 1024-byte frame, and the eight
/// drum zones of the printed artwork, strips of four columns. A port of `SensorMap.kt`.
///
/// Cells are numbered row * 32 + column in the canonical view (the front of the mat): row 0 at the
/// top, column 0 on the left. The channel table of the hardware counts from one, so the cell at
/// (row, column) is channel column * 32 + 22 - row and sits at that number minus one in the frame.
/// The 320 frame positions whose offset inside a group of 32 is above 21 carry no crossing point.
enum SensorMap {
  static let rows = 22
  static let cols = 32
  static let points = rows * cols
  static let rawSize = 1024
  static let zones = 8

  /// One-based channel number of a crossing point.
  static func channel(row: Int, column: Int) -> Int { column * 32 + 22 - row }

  /// Offset of a crossing point in the 1024-byte frame.
  static func rawIndex(row: Int, column: Int) -> Int { channel(row: row, column: column) - 1 }

  /// Frame offset of every canonical cell.
  static let rawIndexOfCell: [Int] = (0..<points).map { rawIndex(row: $0 / cols, column: $0 % cols) }

  /// The eight zones of the drum side (鼓面改造, 2026-12-22): strips side by side like the keys of the
  /// piano side, as ZONE_COLUMNS in the pages' drum-sensor.js. Zone z is columns 4z to 4z + 3, all 22
  /// rows. Zones 01 ... 08 run left to right on the sensor face, so right to left on the playing side,
  /// where they read hi-hat, crash, snare, high tom, kick, mid tom, floor tom, ride: the order of the
  /// game's lanes.
  private static let shapes: [[Double]] = (0..<zones).map { zone in
    let left = 4.0 * Double(zone)
    let right = left + 4
    return [left, 0, right, 0, right, Double(rows), left, Double(rows)]
  }

  /// Even-odd test of drum-sensor.js inShape(), with the same arithmetic. `points` is x0, y0, x1, y1, ...
  static func inPolygon(x: Double, y: Double, points: [Double]) -> Bool {
    let count = points.count / 2
    var inside = false
    var j = count - 1
    for i in 0..<count {
      let xi = points[i * 2]
      let yi = points[i * 2 + 1]
      let xj = points[j * 2]
      let yj = points[j * 2 + 1]
      if (yi > y) != (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi {
        inside.toggle()
      }
      j = i
    }
    return inside
  }

  /// Whether the centre of a canonical cell lies inside a zone's outline (drum-sensor.js shapeCells()).
  static func inZone(cell: Int, zone: Int) -> Bool {
    inPolygon(x: Double(cell % cols) + 0.5, y: Double(cell / cols) + 0.5, points: shapes[zone])
  }

  /// Zone of every canonical cell, 0-7 (the strips cover the whole surface; -1 would be a cell in no zone).
  static let zoneOfCell: [Int] = (0..<points).map { cell in
    (0..<zones).first { inZone(cell: cell, zone: $0) } ?? -1
  }

  /// Frame offsets of the cells of each zone.
  static let zoneRaw: [[Int]] = (0..<zones).map { zone in
    (0..<points).filter { zoneOfCell[$0] == zone }.map { rawIndexOfCell[$0] }
  }

  /// The back of the mat is a piano: eight keys side by side along the 32 columns, Do at column 0.
  /// Key k (from 0) is columns 4k to 4k + 3, all 22 rows (PIANO_SHAPES of the pages'
  /// drum-sensor.js). Frame offsets of the cells of each key.
  static let keyRaw: [[Int]] = (0..<zones).map { key in
    (0..<points).filter { cell in cell % cols / 4 == key }.map { rawIndexOfCell[$0] }
  }

  /// Frame offsets of the core of each key: its two middle columns, 4k + 1 and 4k + 2, all rows
  /// (PIANO_CORES of drum-sensor.js), where the edge of a press on the next key does not reach.
  static let keyCoreRaw: [[Int]] = (0..<zones).map { key in
    (0..<points).filter { cell in [4 * key + 1, 4 * key + 2].contains(cell % cols) }.map { rawIndexOfCell[$0] }
  }

  /// What the page needs to draw the surface and to place a frame's bytes on it.
  static func describe(pads: [String], zonePads: [String]) -> [String: Any] {
    [
      "rows": rows,
      "cols": cols,
      "pads": pads,
      "zonePads": zonePads,
      "zoneOfCell": zoneOfCell,
      "rawIndex": rawIndexOfCell,
    ]
  }
}
