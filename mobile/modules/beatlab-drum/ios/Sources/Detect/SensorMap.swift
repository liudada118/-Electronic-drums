import Foundation

/// The drum's sensing surface, as the fabric drum workbench defines it (client/src/drum/mapping.ts
/// and layout.ts): 22 rows by 32 columns of crossing points inside a 1024-byte frame, and the eight
/// default drum zones of the printed artwork. A port of `SensorMap.kt`.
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

  /// Outlines of the eight zones in sensing coordinates (x along the 32 columns, y down the 22
  /// rows), copied from SHAPES in layout.ts. Zone order: top row left to right, the two large
  /// middle zones, bottom row left to right.
  private static let shapes: [[Double]] = [
    [1.8, 1.6, 10.2, 1.6, 10.2, 4.6, 4.3, 4.6, 4.3, 5.3, 1.8, 5.3],
    [12.0, 1.6, 20.3, 1.6, 20.3, 4.6, 18.6, 4.6, 18.6, 5.3, 13.6, 5.3, 13.6, 4.6, 12.0, 4.6],
    [22.2, 1.6, 30.5, 1.6, 30.5, 5.3, 28.2, 5.3, 28.2, 4.6, 22.2, 4.6],
    [
      6.0, 6.2, 12.0, 6.2, 12.0, 7.2, 13.1, 7.2, 13.1, 8.2, 14.2, 8.2, 14.2, 13.9, 13.1, 13.9, 13.1, 14.9, 12.0, 14.9,
      12.0, 15.9, 6.0, 15.9, 6.0, 14.9, 4.9, 14.9, 4.9, 13.9, 3.8, 13.9, 3.8, 8.2, 4.9, 8.2, 4.9, 7.2, 6.0, 7.2,
    ],
    [
      20.3, 6.2, 26.3, 6.2, 26.3, 7.2, 27.4, 7.2, 27.4, 8.2, 28.5, 8.2, 28.5, 13.9, 27.4, 13.9, 27.4, 14.9, 26.3, 14.9,
      26.3, 15.9, 20.3, 15.9, 20.3, 14.9, 19.2, 14.9, 19.2, 13.9, 18.1, 13.9, 18.1, 8.2, 19.2, 8.2, 19.2, 7.2, 20.3, 7.2,
    ],
    [1.8, 17.1, 4.3, 17.1, 4.3, 17.8, 10.2, 17.8, 10.2, 20.6, 1.8, 20.6],
    [13.5, 17.1, 18.5, 17.1, 18.5, 17.8, 20.3, 17.8, 20.3, 20.6, 11.9, 20.6, 11.9, 17.8, 13.5, 17.8],
    [28.2, 17.1, 30.5, 17.1, 30.5, 20.6, 22.1, 20.6, 22.1, 17.8, 28.2, 17.8],
  ]

  /// Even-odd test of mapping.ts inShape(), with the same arithmetic. `points` is x0, y0, x1, y1, ...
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

  /// Whether the centre of a canonical cell lies inside a zone's outline (mapping.ts shapeCells()).
  static func inZone(cell: Int, zone: Int) -> Bool {
    inPolygon(x: Double(cell % cols) + 0.5, y: Double(cell / cols) + 0.5, points: shapes[zone])
  }

  /// Zone of every canonical cell, 0-7, or -1 for a cell that belongs to no zone.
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
