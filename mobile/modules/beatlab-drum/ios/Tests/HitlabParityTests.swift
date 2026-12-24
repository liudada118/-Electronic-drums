import XCTest
@testable import BeatlabDrumCore

/// The iOS port of HITLAB against HITLAB's own file: the same generated frames go through hitlab-algorithm.js
/// (samples/hitlab-golden.txt, made by the pages' copy with BeatSensor's zones) and through HitlabAlgorithm here.
/// A port of HitlabParityTest.kt, with the same generator and the same golden file.
final class HitlabParityTests: XCTestCase {
  /// Where the generated strikes land: inside each of the eight strips (zone z is columns 4z to 4z + 3), then
  /// two spots across the edge between two strips.
  private let spots = [(9, 0), (4, 4), (12, 8), (7, 12), (14, 16), (3, 20), (10, 24), (16, 28), (10, 6), (11, 18)]

  /// MINSTD, exact in 64-bit integers; the same generator as the golden file.
  private struct Lcg {
    var seed: Int64
    mutating func next() -> Int64 {
      seed = seed * 48271 % 2_147_483_647
      return seed
    }
  }

  private func frames(_ seedStart: Int64, _ count: Int) -> [[Int]] {
    var rng = Lcg(seed: seedStart)
    var out: [[Int]] = []
    var hold: Int64 = 0, zoneRow: Int64 = 0, zoneCol: Int64 = 0, value: Int64 = 0, size: Int64 = 0
    for index in 0..<count {
      var cells = [Int](repeating: 0, count: 704)
      if hold == 0 && rng.next() % 100 < 12 {
        let spot = spots[Int(rng.next() % 10)]
        zoneRow = Int64(spot.0) + rng.next() % 2
        zoneCol = Int64(spot.1) + rng.next() % 3
        value = 15 + rng.next() % 240
        size = 1 + rng.next() % 3
        hold = 1 + rng.next() % 5
      }
      if hold > 0 {
        for r in 0..<Int(size) {
          for c in 0..<Int(size) {
            let row = Int(zoneRow) + r, col = Int(zoneCol) + c
            if row < 22 && col < 32 { cells[row * 32 + col] = Int(max(1, value - Int64((r + c) * 9))) }
          }
        }
        value = max(1, value - 25 - rng.next() % 40)
        hold -= 1
      }
      if index >= 81 && index < 400 {
        cells[4 * 32 + 1] = Int(60 + rng.next() % 6)
        cells[5 * 32 + 1] = Int(40 + rng.next() % 4)
      }
      if rng.next() % 100 < 20 {
        let at = Int(rng.next() % 704)
        cells[at] = Int(rng.next() % 12)
      }
      out.append(cells)
    }
    return out
  }

  private func timeOf(_ index: Int) -> Double {
    if index == 300 { return Double(index) * 10.28 + 100 }
    return Double(index) * 10.28 + (index > 300 ? 200 : 0) + (index % 97 == 50 ? 35 : 0)
  }

  /// HITLAB's round1, with Math.round of JavaScript.
  private func round1(_ value: Double) -> Double { HitlabAlgorithm.jsRound(value * 10) / 10 }

  /// A number as JavaScript writes it: no ".0" on whole numbers.
  private func js(_ value: Double) -> String {
    value == value.rounded(.down) && abs(value) < 1e15 ? String(Int64(value)) : String(value)
  }

  func testTheIosPortGivesTheStrikesOfHitlabItself() throws {
    let url = try XCTUnwrap(Bundle.module.url(forResource: "hitlab-golden", withExtension: "txt", subdirectory: "samples"))
    let expected = try String(contentsOf: url, encoding: .utf8)
      .split(separator: "\n").map(String.init).filter { !$0.isEmpty && !$0.hasPrefix("#") }
    XCTAssertGreaterThan(expected.count, 300)
    let zoneCells = (0..<8).map { zone in (0..<704).filter { SensorMap.zoneOfCell[$0] == zone } }
    var actual: [String] = []
    for seed: Int64 in [1, 7, 2026] {
      var config = HitlabAlgorithm.Config()
      config.quantizationSteps = seed == 7 ? 1 : 2
      config.minRetriggerMs = seed == 2026 ? 45 : 30
      let algorithm = HitlabAlgorithm(zoneCells: zoneCells, config: config)
      for (index, cells) in frames(seed, 700).enumerated() {
        for hit in algorithm.process(cells, time: timeOf(index)) {
          let parts = [String(seed), String(index), String(hit.zone), String(hit.velocity), js(round1(hit.increment)),
                       js(round1(hit.onsetMs)), js(round1(hit.latencyMs)), String(hit.peakSum), js(round1(hit.row)), js(round1(hit.column))]
          actual.append(parts.joined(separator: " "))
        }
      }
    }
    XCTAssertEqual(actual.count, expected.count)
    for (index, (want, got)) in zip(expected, actual).enumerated() {
      let w = want.split(separator: " "), g = got.split(separator: " ")
      XCTAssertEqual(w.prefix(8).joined(separator: " "), g.prefix(8).joined(separator: " "), "line \(index)")
      for k in 8...9 {
        XCTAssertLessThanOrEqual(abs((Double(w[k]) ?? .nan) - (Double(g[k]) ?? .nan)), 0.1001, "line \(index) column \(k)")
      }
    }
  }
}
