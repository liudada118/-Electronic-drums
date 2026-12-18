import Foundation

/// Where the `AA 55 03 99` marker sits relative to the 1024 pressure bytes. Over Bluetooth every
/// decoded record already starts with the marker, so the setting is accepted and kept for the page
/// but has nothing to choose: frames are always read as PREFIX.
enum FrameMode: String {
  case auto, prefix, suffix
  static func from(_ id: String?) -> FrameMode? { id.flatMap(FrameMode.init(rawValue:)) }
}

protocol DrumSessionListener: AnyObject {
  /// `timeNanos` is the uptime clock when the notification that completed the frame reporting the hit arrived;
  /// `onsetNanos` the same for the frame the hit began on (HitDetector.Sink).
  func session(_ session: DrumSession, hitZone zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: UInt64, onsetNanos: UInt64, sequence: Int)
  /// `frame` is the 1024 bytes in wire order, base64; `levels` is the energy of the eight zones.
  func session(_ session: DrumSession, monitorFrame frame: String, levels: [Int])
}

/// One open Bluetooth connection to the drum: decodes the M2P2 records and reports hits. The iOS
/// counterpart of `DrumSession.kt`, with the USB reader thread replaced by Bluetooth notifications.
///
/// Everything here runs on the module's control queue, which is also where CoreBluetooth delivers
/// the notifications, so a hit reaches the listener with no hand-over.
final class DrumSession {
  private static let monitorIntervalNanos: UInt64 = 80_000_000

  let connectionId: String
  let deviceId: String
  var monitor = false

  private weak var listener: DrumSessionListener?
  private let detector: HitDetector
  private lazy var parser = M2P2Parser { [unowned self] frame in self.onRecord(frame) }
  private var receivedAt: UInt64 = 0
  private var lastMonitor: UInt64 = 0

  private(set) var frames = 0
  private(set) var bytes = 0
  private(set) var hits = 0
  /// Records with two bytes per point: decoded and checked, but the 8-bit detector cannot use them.
  private(set) var sixteenBit = 0

  /// Records that failed their checks, plus the 16-bit ones that cannot be played.
  var rejected: Int { parser.invalidFrames + sixteenBit }
  var droppedBytes: Int { parser.droppedBytes }

  init(config: DetectorConfig, connectionId: String, deviceId: String, listener: DrumSessionListener) {
    detector = HitDetector(config: config)
    self.connectionId = connectionId
    self.deviceId = deviceId
    self.listener = listener
  }

  func configure(_ config: DetectorConfig) {
    detector.configure(config)
  }

  /// One Bluetooth notification. `timeNanos` is when it arrived.
  func accept(_ data: Data, timeNanos: UInt64) {
    receivedAt = timeNanos
    bytes += data.count
    parser.push([UInt8](data))
  }

  private func onRecord(_ record: M2P2Frame) {
    guard record.bytesPerPoint == 1 else {
      sixteenBit += 1
      return
    }
    // The decoded UART frame is AA 55 03 99 followed by the 1024 pressure bytes.
    let pressure = record.uartFrame[M2P2Parser.uartHeader.count..<M2P2Parser.wire]
    frames += 1
    detector.process(pressure, timeNanos: receivedAt) { [unowned self] zone, pad, velocity, rise, time, onset in
      self.hits += 1
      self.listener?.session(self, hitZone: zone, pad: pad, velocity: velocity, rise: rise, timeNanos: time, onsetNanos: onset, sequence: self.hits)
    }
    if monitor && receivedAt &- lastMonitor >= DrumSession.monitorIntervalNanos {
      lastMonitor = receivedAt
      listener?.session(self, monitorFrame: Data(pressure).base64EncodedString(), levels: detector.levels())
    }
  }
}
