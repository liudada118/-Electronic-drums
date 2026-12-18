import CoreBluetooth
import Foundation

/// The drum mat over Bluetooth LE: finds it, connects, and subscribes to its notifications.
///
/// The mat streams M2P2 records on its own on service FFF0, characteristic FFF1; nothing is ever
/// written to it. Every CoreBluetooth callback arrives on `queue`, the module's control queue, so
/// this class needs no locks and must only be called on that queue.
///
/// The central manager is created on first use, not at launch: creating it is what makes iOS ask
/// for Bluetooth permission, and that question should come when the player wants a drum.
///
/// Other JQ sensors (e.g. 16 x 16 pads with an attitude sensor) advertise the same "JQ-" names and
/// the same FFF0 / FFF1 numbers but stream another format. So a peripheral only counts as a drum
/// once its notifications decode as M2P2: one that sends something else is dropped for the rest of
/// the run and the attempt goes on to the next candidate by itself.
///
/// The list is ordered best first: the drum used last, drums used before, those that advertise
/// FFF0, then the strongest signal. The page connects to the first entry by itself, and again when
/// a drum comes back. So a drum that stops advertising (switched off) leaves the list after a few
/// seconds, and a drum that was lost is kept off the list for a moment.
final class DrumBluetooth: NSObject {
  static let service = CBUUID(string: "FFF0")
  static let notify = CBUUID(string: "FFF1")
  /// Advertised names start with this, e.g. "JQ-A4C138C21145".
  static let namePrefix = "JQ-"
  /// The id of the one entry shown before Bluetooth may be used: connecting to it asks for permission.
  static let searchId = "bluetooth"
  /// Drums that connected once, by peripheral identifier, so they are recognised whatever they advertise.
  private static let knownKey = "beatlab.drum.knownPeripherals"
  /// The drum connected last: first on the list whenever it is around.
  private static let lastKey = "beatlab.drum.lastPeripheral"
  /// How long a newly subscribed peripheral has to send one valid M2P2 record.
  private static let verifyTimeout: TimeInterval = 3
  /// This much data without a single valid record: the peripheral speaks another format. A drum
  /// sends a record every 11 ms, 44 – 130 bytes at rest and up to about 1.1 KB while pressed hard;
  /// the first one may arrive cut off.
  private static let verifyBytes = 4096

  /// How long to wait for the permission answer and for Bluetooth to be on.
  private static let readyTimeout: TimeInterval = 60
  /// How long finding, connecting and subscribing may take once Bluetooth is ready.
  private static let linkTimeout: TimeInterval = 12
  /// A drum not heard from for this long is taken off the list.
  private static let staleSeconds: TimeInterval = 6
  /// How long a drum that was lost stays off the list.
  private static let hideAfterLoss: TimeInterval = 1.5

  /// What the page shows about Bluetooth itself.
  enum Adapter: String {
    case unknown, ready, poweredOff, unauthorized, unsupported
  }

  struct Device {
    let id: String
    let name: String
    let peripheral: CBPeripheral
  }

  struct Failure: LocalizedError {
    let code: String
    let message: String
    var errorDescription: String? { message }
  }

  /// Called when the list of drums or the state of Bluetooth changed.
  var onDevicesChanged: (() -> Void)?
  /// One notification from the connected drum and the uptime it arrived at.
  var onData: ((Data, UInt64) -> Void)?
  /// The connected drum went away by itself.
  var onLost: ((String) -> Void)?

  private final class Seen {
    var device: Device
    var lastSeen: DispatchTime
    /// Smoothed, so the order of two drums at a similar distance does not flip on every packet.
    var rssi: Double
    /// Whether its advertisement lists FFF0.
    var advertisesService = false
    init(_ device: Device, rssi: Double) {
      self.device = device
      self.rssi = rssi
      lastSeen = .now()
    }
  }

  private final class Attempt {
    /// The peripheral asked for. Only that one is tried: when it is not a drum or stays silent the
    /// attempt fails. Without one, the best drum found is taken and the next one when it fails.
    var wanted: String?
    let completion: (Result<Device, Failure>) -> Void
    var peripheral: CBPeripheral?
    var readyTimer: DispatchWorkItem?
    var linkTimer: DispatchWorkItem?
    /// Set once notifications are on: the first data must decode as M2P2 before the drum is used.
    var probe: M2P2Parser?
    var probeBytes = 0
    var verifyTimer: DispatchWorkItem?
    /// Peripherals this attempt gave up on (no data), tried again only by a later attempt.
    var skipped = Set<UUID>()
    init(wanted: String?, completion: @escaping (Result<Device, Failure>) -> Void) {
      self.wanted = wanted
      self.completion = completion
    }
  }

  private let queue: DispatchQueue
  private let defaults: UserDefaults
  private var central: CBCentralManager?
  private var found: [UUID: Seen] = [:]
  private var known: Set<String>
  private var last: String?
  /// Peripherals that sent data which is not M2P2 during this run: kept off the list.
  private var notDrums = Set<UUID>()
  /// Scanning goes on, while no drum is connected, from the first time the list is asked for until
  /// the app goes to the background: neither the page nor App.tsx asks for the list again by
  /// itself, so a drum switched on later must still be found.
  private var scanWanted = false
  private var sweep: DispatchSourceTimer?
  /// Right after a drum was lost the list is reported empty for a moment.
  private var hiddenUntil: DispatchTime = .now()

  // The attempt in progress, or the open connection.
  private var attempt: Attempt?
  private var connected: CBPeripheral?
  private var characteristic: CBCharacteristic?
  /// Peripherals this class cancelled itself. Their "disconnected" callback can arrive after a new
  /// attempt on the same drum has begun and must not end it. An entry is cleared when that drum
  /// connects again, so a later real disconnect is never ignored.
  private var cancelled = Set<UUID>()

  init(queue: DispatchQueue, defaults: UserDefaults = .standard) {
    self.queue = queue
    self.defaults = defaults
    known = Set(defaults.stringArray(forKey: DrumBluetooth.knownKey) ?? [])
    last = defaults.string(forKey: DrumBluetooth.lastKey)
    super.init()
  }

  var adapter: Adapter {
    switch CBManager.authorization {
    case .denied, .restricted: return .unauthorized
    case .notDetermined: return .unknown
    default: break
    }
    switch central?.state {
    case .poweredOn: return .ready
    case .poweredOff: return .poweredOff
    case .unauthorized: return .unauthorized
    case .unsupported: return .unsupported
    default: return .unknown
    }
  }

  /// The drums that can be connected now. Before Bluetooth may be used there is one entry,
  /// `searchId`, without permission: connecting to it is what asks for Bluetooth.
  func devices() -> [[String: Any]] {
    if CBManager.authorization == .notDetermined && central == nil {
      return [entry(id: DrumBluetooth.searchId, name: "蓝牙鼓（点“连接鼓”开始搜索）", permitted: false)]
    }
    ensureCentral()
    keepScanning()
    // With the smoothed signal, for the page's list of drums to pick from.
    var list = ranked().map { (device: $0.device, rssi: Optional($0.rssi)) }
    // The drum in use stays on the list, first, even though it no longer advertises.
    if let peripheral = connected, found[peripheral.identifier] == nil {
      list.insert((device: Device(id: peripheral.identifier.uuidString, name: peripheral.name ?? "蓝牙鼓", peripheral: peripheral), rssi: nil), at: 0)
    }
    if DispatchTime.now() < hiddenUntil { return [] }
    return list.map { item in
      var listed = entry(id: item.device.id, name: item.device.name, permitted: true)
      if let rssi = item.rssi, rssi > -100 { listed["rssi"] = Int(rssi.rounded()) }
      return listed
    }
  }

  /// Starts looking for drums now, for the page's list to pick from. The first time, creating the
  /// central manager is what asks the player for Bluetooth.
  func search() {
    ensureCentral()
    keepScanning()
  }

  /// Connects to `deviceId` (a peripheral identifier), or to the first drum that shows up when it
  /// is nil or `searchId`. Completes on the queue once notifications are on.
  func connect(deviceId: String?, completion: @escaping (Result<Device, Failure>) -> Void) {
    cancelAttempt(Failure(code: "ERR_DRUM_SUPERSEDED", message: "已开始新的连接"))
    disconnect()
    var wanted = deviceId == DrumBluetooth.searchId ? nil : deviceId
    // A peripheral already found to be something else: any drum will do.
    if let id = wanted.flatMap(UUID.init(uuidString:)), notDrums.contains(id) { wanted = nil }
    let created = Attempt(wanted: wanted, completion: completion)
    attempt = created
    created.readyTimer = schedule(after: DrumBluetooth.readyTimeout) { [weak self, weak created] in
      guard let self, let created, self.attempt === created, created.linkTimer == nil else { return }
      self.fail(created, Failure(code: "ERR_BLE_PERMISSION", message: "等待蓝牙授权超时，请再点一次“连接鼓”"))
    }
    ensureCentral()
    proceed(created)
  }

  /// Closes the connection, keeping the attempt in progress if there is one. Safe at any time.
  func disconnect() {
    guard let peripheral = connected else { return }
    connected = nil
    if let characteristic, peripheral.state == .connected {
      peripheral.setNotifyValue(false, for: characteristic)
    }
    characteristic = nil
    cancel(peripheral)
    // Look for drums again, so the list stays current for the next connect.
    startScanIfWanted()
  }

  /// Ends the attempt in progress and the open connection.
  func close(reason: String = "连接已取消") {
    cancelAttempt(Failure(code: "ERR_DRUM_CLOSED", message: reason))
    disconnect()
  }

  /// Stops scanning and closes everything, e.g. when the app goes to the background. Scanning
  /// starts again the next time the list is asked for (App.tsx does that when the app is back).
  func shutdown(reason: String) {
    scanWanted = false
    close(reason: reason)
    stopScanning()
  }

  // MARK: private

  private func entry(id: String, name: String, permitted: Bool) -> [String: Any] {
    // vendorId and productId are USB terms; a Bluetooth drum has neither.
    ["id": id, "name": name, "vendorId": 0, "productId": 0, "hasPermission": permitted]
  }

  private func schedule(after seconds: TimeInterval, _ work: @escaping () -> Void) -> DispatchWorkItem {
    let item = DispatchWorkItem(block: work)
    queue.asyncAfter(deadline: .now() + seconds, execute: item)
    return item
  }

  private func ensureCentral() {
    guard central == nil else { return }
    central = CBCentralManager(delegate: self, queue: queue, options: [CBCentralManagerOptionShowPowerAlertKey: true])
  }

  private func cancel(_ peripheral: CBPeripheral) {
    cancelled.insert(peripheral.identifier)
    central?.cancelPeripheralConnection(peripheral)
  }

  /// Scans from now on whenever no drum is connected or being connected, until `shutdown`.
  private func keepScanning() {
    scanWanted = true
    startScanIfWanted()
  }

  private func startScanIfWanted() {
    // Not while a drum is connected, nor once an attempt has picked its drum: scanning beside a
    // connection costs radio time the drum's notifications need.
    guard let central, central.state == .poweredOn, connected == nil, attempt?.peripheral == nil,
          scanWanted || attempt != nil else { return }
    if !central.isScanning {
      // No service filter: the mat is known to advertise its name; whether it lists FFF0 is not.
      // Duplicates are wanted: each advertisement says the drum is still there.
      central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
      // A drum that is already connected to this phone (e.g. by another app) does not advertise.
      for peripheral in central.retrieveConnectedPeripherals(withServices: [DrumBluetooth.service])
        where isDrum(peripheral, advertisement: [:]) {
        remember(peripheral, name: peripheral.name)
      }
    }
    if sweep == nil {
      let timer = DispatchSource.makeTimerSource(queue: queue)
      timer.schedule(deadline: .now() + 1, repeating: 1)
      timer.setEventHandler { [weak self] in self?.sweepStale() }
      sweep = timer
      timer.resume()
    }
  }

  private func stopScanning() {
    sweep?.cancel()
    sweep = nil
    if let central, central.state == .poweredOn, central.isScanning { central.stopScan() }
  }

  /// Takes drums that stopped advertising (switched off, out of range) off the list.
  private func sweepStale() {
    let limit = DispatchTime.now() - DrumBluetooth.staleSeconds
    let stale = found.filter { $0.value.lastSeen < limit && $0.value.device.peripheral !== connected }.map { $0.key }
    guard !stale.isEmpty else { return }
    stale.forEach { found[$0] = nil }
    onDevicesChanged?()
  }

  /// A drum is a peripheral that connected as one before, or whose name starts with "JQ-", unless it
  /// already sent data that is not M2P2. FFF0 in an advertisement is not enough: many generic BLE
  /// modules use that service number.
  private func isDrum(_ peripheral: CBPeripheral, advertisement: [String: Any]) -> Bool {
    if notDrums.contains(peripheral.identifier) { return false }
    if known.contains(peripheral.identifier.uuidString) { return true }
    let local = advertisement[CBAdvertisementDataLocalNameKey] as? String
    return (local ?? peripheral.name)?.hasPrefix(DrumBluetooth.namePrefix) == true
  }

  @discardableResult
  private func remember(_ peripheral: CBPeripheral, name: String?, rssi: NSNumber? = nil, advertisement: [String: Any] = [:]) -> Device {
    // 127 means "not available".
    let reading = rssi.map(\.doubleValue).flatMap { $0 < 0 ? $0 : nil }
    let services = advertisement[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
    if let seen = found[peripheral.identifier] {
      seen.lastSeen = .now()
      if let reading { seen.rssi = seen.rssi * 0.7 + reading * 0.3 }
      if services.contains(DrumBluetooth.service) { seen.advertisesService = true }
      return seen.device
    }
    let device = Device(id: peripheral.identifier.uuidString, name: name ?? peripheral.name ?? "蓝牙鼓", peripheral: peripheral)
    let seen = Seen(device, rssi: reading ?? -100)
    seen.advertisesService = services.contains(DrumBluetooth.service)
    found[peripheral.identifier] = seen
    onDevicesChanged?()
    return device
  }

  /// The drums found, best first: the one used last, those used before, those that advertise FFF0,
  /// then by signal strength (within 6 dB counts as equal, so the order does not flicker), then name.
  private func ranked() -> [Seen] {
    func score(_ seen: Seen) -> (Int, Int, Int, Int) {
      let id = seen.device.id
      return (id == last ? 1 : 0, known.contains(id) ? 1 : 0, seen.advertisesService ? 1 : 0, Int((seen.rssi / 6).rounded()))
    }
    return found.values
      .filter { !notDrums.contains($0.device.peripheral.identifier) }
      .sorted { left, right in
        let (a, b) = (score(left), score(right))
        return a != b ? a > b : left.device.name < right.device.name
      }
  }

  /// Moves an attempt on as far as the current state allows.
  private func proceed(_ current: Attempt) {
    guard attempt === current, let central else { return }
    switch CBManager.authorization {
    case .denied, .restricted:
      return fail(current, Failure(code: "ERR_BLE_PERMISSION", message: "没有蓝牙权限。请到 设置 → BEATLAB 打开“蓝牙”，再点“连接鼓”"))
    default: break
    }
    switch central.state {
    case .poweredOn: break
    case .poweredOff:
      return fail(current, Failure(code: "ERR_BLE_OFF", message: "手机蓝牙已关闭。请在控制中心打开蓝牙，再点“连接鼓”"))
    case .unauthorized:
      return fail(current, Failure(code: "ERR_BLE_PERMISSION", message: "没有蓝牙权限。请到 设置 → BEATLAB 打开“蓝牙”，再点“连接鼓”"))
    case .unsupported:
      return fail(current, Failure(code: "ERR_BLE_UNSUPPORTED", message: "这台设备不支持蓝牙低功耗，只能用触控演奏"))
    default:
      return   // still starting up or asking for permission: centralManagerDidUpdateState comes back here
    }
    // Bluetooth is ready: from now on finding and connecting the drum has its own, shorter limit.
    if current.linkTimer == nil {
      current.readyTimer?.cancel()
      current.linkTimer = schedule(after: DrumBluetooth.linkTimeout) { [weak self, weak current] in
        guard let self, let current, self.attempt === current else { return }
        let message = self.notDrums.isEmpty
          ? "连接蓝牙鼓超时。确认鼓已开机并靠近手机，再点“连接鼓”"
          : "附近只找到其他 JQ 传感器，没有找到鼓。确认鼓已开机并靠近手机，再点“连接鼓”"
        self.fail(current, Failure(code: "ERR_DRUM_CONNECT", message: message))
      }
    }
    if current.peripheral != nil { return }

    var target: CBPeripheral?
    if let wanted = current.wanted, let uuid = UUID(uuidString: wanted) {
      target = found[uuid]?.device.peripheral ?? central.retrievePeripherals(withIdentifiers: [uuid]).first
    }
    if target == nil, current.wanted == nil {
      target = ranked().first { !current.skipped.contains($0.device.peripheral.identifier) }?.device.peripheral
    }
    guard let peripheral = target else {
      // Nothing to connect to yet: look for it; didDiscover comes back here.
      keepScanning()
      return
    }
    current.peripheral = peripheral
    stopScanning()
    peripheral.delegate = self
    central.connect(peripheral, options: nil)
  }

  private func fail(_ current: Attempt, _ failure: Failure) {
    guard attempt === current else { return }
    attempt = nil
    current.readyTimer?.cancel()
    current.linkTimer?.cancel()
    current.verifyTimer?.cancel()
    if let peripheral = current.peripheral { cancel(peripheral) }
    startScanIfWanted()
    current.completion(.failure(failure))
  }

  private func cancelAttempt(_ failure: Failure) {
    if let current = attempt { fail(current, failure) }
  }

  /// Notifications are on: the peripheral is used once its data decodes as M2P2.
  private func verify(_ current: Attempt, _ peripheral: CBPeripheral, _ characteristic: CBCharacteristic) {
    current.probeBytes = 0
    current.probe = M2P2Parser { [weak self, weak current] _ in
      guard let self, let current, self.attempt === current, current.probe != nil else { return }
      current.probe = nil
      current.verifyTimer?.cancel()
      self.succeed(current, peripheral, characteristic)
    }
    current.verifyTimer = schedule(after: DrumBluetooth.verifyTimeout) { [weak self, weak current] in
      guard let self, let current, self.attempt === current, current.peripheral === peripheral, current.probe != nil else { return }
      if current.probeBytes > 0 {
        self.notADrum(current, peripheral)
      } else {
        // Silent: perhaps a drum having a bad moment. Another one is tried now, this one again next time.
        self.tryNext(current, skipping: peripheral, because: "连上了，但鼓没有发数据。请重新打开鼓的电源再试")
      }
    }
  }

  /// Data from the peripheral being checked.
  private func probe(_ current: Attempt, _ peripheral: CBPeripheral, _ value: Data) {
    guard let probe = current.probe else { return }
    current.probeBytes += value.count
    probe.push([UInt8](value))
    if current.probe != nil, current.probeBytes >= DrumBluetooth.verifyBytes, probe.frames == 0 {
      notADrum(current, peripheral)
    }
  }

  /// The peripheral streams another format: off the list for this run, and on to the next drum.
  private func notADrum(_ current: Attempt, _ peripheral: CBPeripheral) {
    let id = peripheral.identifier
    notDrums.insert(id)
    if known.remove(id.uuidString) != nil { defaults.set(Array(known), forKey: DrumBluetooth.knownKey) }
    if last == id.uuidString {
      last = nil
      defaults.removeObject(forKey: DrumBluetooth.lastKey)
    }
    found[id] = nil
    onDevicesChanged?()
    tryNext(current, skipping: peripheral, because: "这个蓝牙设备不是鼓（数据格式不同）。请在列表里选别的鼓")
  }

  /// Gives up on `peripheral` and goes on with the best other drum, or keeps looking for one. A drum
  /// the player picked is the only one tried: then the attempt fails with `reason`.
  private func tryNext(_ current: Attempt, skipping peripheral: CBPeripheral, because reason: String) {
    if current.wanted != nil { return fail(current, Failure(code: "ERR_DRUM_CONNECT", message: reason)) }
    current.skipped.insert(peripheral.identifier)
    current.probe = nil
    current.verifyTimer?.cancel()
    current.verifyTimer = nil
    current.linkTimer?.cancel()
    current.linkTimer = nil
    current.peripheral = nil
    current.wanted = nil
    cancel(peripheral)
    proceed(current)
  }

  private func succeed(_ current: Attempt, _ peripheral: CBPeripheral, _ characteristic: CBCharacteristic) {
    guard attempt === current else { return }
    attempt = nil
    current.readyTimer?.cancel()
    current.linkTimer?.cancel()
    connected = peripheral
    self.characteristic = characteristic
    // A scan that was already running when the attempt picked this drum ends here.
    stopScanning()
    if known.insert(peripheral.identifier.uuidString).inserted {
      defaults.set(Array(known), forKey: DrumBluetooth.knownKey)
    }
    if last != peripheral.identifier.uuidString {
      last = peripheral.identifier.uuidString
      defaults.set(last, forKey: DrumBluetooth.lastKey)
    }
    let device = remember(peripheral, name: found[peripheral.identifier]?.device.name ?? peripheral.name)
    current.completion(.success(device))
  }
}

extension DrumBluetooth: CBCentralManagerDelegate {
  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state == .poweredOn {
      startScanIfWanted()
    } else {
      // Peripheral objects do not survive Bluetooth going off or resetting.
      sweep?.cancel()
      sweep = nil
      found.removeAll()
      cancelled.removeAll()
      if connected != nil {
        connected = nil
        characteristic = nil
        onLost?("手机蓝牙已关闭，鼓已断开")
      }
    }
    if let current = attempt { proceed(current) }
    onDevicesChanged?()
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
    guard isDrum(peripheral, advertisement: advertisementData) else { return }
    remember(peripheral, name: advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name, rssi: RSSI, advertisement: advertisementData)
    if let current = attempt, current.peripheral == nil { proceed(current) }
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard let current = attempt, current.peripheral === peripheral else {
      cancel(peripheral)
      return
    }
    // Any cancel of this drum from before has been dealt with: a disconnect from now on is real.
    cancelled.remove(peripheral.identifier)
    peripheral.discoverServices([DrumBluetooth.service])
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    guard let current = attempt, current.peripheral === peripheral else { return }
    fail(current, Failure(code: "ERR_DRUM_CONNECT", message: "连不上这个鼓：\(error?.localizedDescription ?? "未知原因")。请重新打开鼓的电源再试"))
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    // The answer to a cancel of ours, possibly arriving after a new attempt on this drum began.
    if cancelled.remove(peripheral.identifier) != nil { return }
    if let current = attempt, current.peripheral === peripheral {
      fail(current, Failure(code: "ERR_DRUM_CONNECT", message: "鼓在连接过程中断开了，请再点“连接鼓”"))
      return
    }
    guard connected === peripheral else { return }
    connected = nil
    characteristic = nil
    // Off the list for a moment, so the page sees the drum leave and connects again when it is back.
    found[peripheral.identifier] = nil
    hiddenUntil = .now() + DrumBluetooth.hideAfterLoss
    queue.asyncAfter(deadline: hiddenUntil) { [weak self] in self?.onDevicesChanged?() }
    keepScanning()
    onLost?("鼓的蓝牙连接断了。检查鼓的电量并靠近手机")
  }
}

extension DrumBluetooth: CBPeripheralDelegate {
  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard let current = attempt, current.peripheral === peripheral else { return }
    guard error == nil, let service = peripheral.services?.first(where: { $0.uuid == DrumBluetooth.service }) else {
      return fail(current, Failure(code: "ERR_BLE_SERVICE", message: "这个设备没有鼓的数据服务（FFF0），可能不是传感器鼓"))
    }
    peripheral.discoverCharacteristics([DrumBluetooth.notify], for: service)
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    guard let current = attempt, current.peripheral === peripheral else { return }
    guard error == nil,
          let characteristic = service.characteristics?.first(where: { $0.uuid == DrumBluetooth.notify }),
          characteristic.properties.contains(.notify) || characteristic.properties.contains(.indicate) else {
      return fail(current, Failure(code: "ERR_BLE_SERVICE", message: "这个设备的数据通道（FFF1）不能接收通知"))
    }
    peripheral.setNotifyValue(true, for: characteristic)
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
    guard let current = attempt, current.peripheral === peripheral, characteristic.uuid == DrumBluetooth.notify else { return }
    guard error == nil, characteristic.isNotifying else {
      return fail(current, Failure(code: "ERR_BLE_SERVICE", message: "打不开鼓的数据通知：\(error?.localizedDescription ?? "未知原因")"))
    }
    verify(current, peripheral, characteristic)
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    let now = DispatchTime.now().uptimeNanoseconds
    guard characteristic.uuid == DrumBluetooth.notify, error == nil, let value = characteristic.value else { return }
    if let current = attempt, current.peripheral === peripheral {
      probe(current, peripheral, value)
      return
    }
    guard connected === peripheral else { return }
    onData?(value, now)
  }
}
