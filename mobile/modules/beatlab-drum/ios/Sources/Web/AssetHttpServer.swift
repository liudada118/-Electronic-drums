import Darwin
import Foundation

/// Serves the bundled pages to the WebView on 127.0.0.1 only. The iOS counterpart of
/// `AssetHttpServer.kt`, with the same rules.
///
/// The pages need a real HTTP origin: the music has to be readable by the page's audio graph and
/// seekable (byte ranges), and saved records live in the origin's storage, so the port never
/// changes once chosen. Read-only: GET and HEAD.
///
/// iOS specifics: a listening socket becomes unusable while the app is suspended, so the same port
/// is bound again when the app comes back (`reviveIfNeeded`) or when accepting fails; and an
/// accepted socket inherits the listening socket's non-blocking flag on Darwin, which is cleared
/// for the blocking reads below.
final class AssetHttpServer {
  private let root: URL
  private let acceptQueue = DispatchQueue(label: "beatlab-http-accept")
  private let workers = DispatchQueue(label: "beatlab-http", qos: .userInitiated, attributes: .concurrent)
  private let lock = NSLock()
  private var source: DispatchSourceRead?
  /// The port once chosen; it stays the same through a rebind (the page's origin, and with it its
  /// saved records, depend on it) and is 0 only before `start` and after `stop`.
  private var boundPort = 0
  /// Which listening socket is the current one; an old socket's last events are ignored.
  private var generation = 0
  /// The socket whose closing should be followed by listening again.
  private var relistenAfter: Int?

  init(root: URL) {
    self.root = root
  }

  var port: Int {
    lock.lock(); defer { lock.unlock() }
    return boundPort
  }

  /// Binds the first free port of `candidates` and returns it.
  func start(candidates: [Int]) throws -> Int {
    lock.lock(); defer { lock.unlock() }
    if boundPort != 0 { return boundPort }
    var failure = "no port to listen on"
    for candidate in candidates {
      do {
        try listen(on: candidate)
        return candidate
      } catch {
        failure = "\(error)"
      }
    }
    throw ServerError(message: failure)
  }

  /// Binds the port again if nothing answers on it any more, as after a suspension. Blocks for at
  /// most a fraction of a second; call it off the queues that carry drum hits.
  func reviveIfNeeded() {
    let current = port
    guard current != 0, !AssetHttpServer.answers(port: current) else { return }
    revive()
  }

  /// Listens again on the port chosen before.
  func revive() {
    lock.lock(); defer { lock.unlock() }
    guard boundPort != 0 else { return }
    if let old = source {
      // The new socket can only bind once the old one is closed, which its cancel handler does;
      // listening resumes from there.
      relistenAfter = generation
      source = nil
      old.cancel()
    } else {
      relisten(attempt: 0)
    }
  }

  func stop() {
    lock.lock(); defer { lock.unlock() }
    relistenAfter = nil
    closeListener()
    boundPort = 0
  }

  struct ServerError: Error, CustomStringConvertible {
    let message: String
    var description: String { message }
  }

  // MARK: listening (called with `lock` held)

  private static func loopback(_ port: Int) -> sockaddr_in {
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(UInt16(port).bigEndian)
    address.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
    return address
  }

  private func listen(on port: Int) throws {
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    guard fd >= 0 else { throw ServerError(message: "socket: \(String(cString: strerror(errno)))") }
    var yes: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
    var address = AssetHttpServer.loopback(port)
    let bound = withUnsafePointer(to: &address) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    guard bound == 0, Darwin.listen(fd, 64) == 0 else {
      let reason = String(cString: strerror(errno))
      close(fd)
      throw ServerError(message: "port \(port): \(reason)")
    }
    _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK)

    generation += 1
    let mine = generation
    let created = DispatchSource.makeReadSource(fileDescriptor: fd, queue: acceptQueue)
    created.setEventHandler { [weak self] in self?.acceptAll(fd, generation: mine) }
    // The descriptor is closed here and nowhere else, once the source no longer uses it.
    created.setCancelHandler { [weak self] in
      close(fd)
      self?.closed(generation: mine)
    }
    source = created
    boundPort = port
    created.resume()
  }

  private func closeListener() {
    source?.cancel()
    source = nil
  }

  /// A listening socket has been closed; listen again if that was asked for.
  private func closed(generation mine: Int) {
    lock.lock(); defer { lock.unlock() }
    guard relistenAfter == mine else { return }
    relistenAfter = nil
    relisten(attempt: 0)
  }

  /// Binds the chosen port again, a few times if it is not free yet. Called with `lock` held.
  private func relisten(attempt: Int) {
    guard boundPort != 0, source == nil else { return }
    do {
      try listen(on: boundPort)
    } catch {
      guard attempt < 3 else { return }
      acceptQueue.asyncAfter(deadline: .now() + 0.2) { [weak self] in
        guard let self else { return }
        self.lock.lock(); defer { self.lock.unlock() }
        self.relisten(attempt: attempt + 1)
      }
    }
  }

  /// Whether something accepts connections on the port, within 300 ms.
  private static func answers(port: Int) -> Bool {
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    guard fd >= 0 else { return false }
    defer { close(fd) }
    var yes: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
    _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK)
    var address = loopback(port)
    let result = withUnsafePointer(to: &address) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    if result == 0 { return true }
    guard errno == EINPROGRESS else { return false }
    var waiting = pollfd(fd: fd, events: Int16(POLLOUT), revents: 0)
    guard poll(&waiting, 1, 300) == 1 else { return false }
    var failure: Int32 = 0
    var length = socklen_t(MemoryLayout<Int32>.size)
    getsockopt(fd, SOL_SOCKET, SO_ERROR, &failure, &length)
    return failure == 0
  }

  private func acceptAll(_ fd: Int32, generation mine: Int) {
    while true {
      let client = accept(fd, nil, nil)
      if client < 0 {
        let failure = errno
        if failure == EAGAIN || failure == EWOULDBLOCK || failure == EINTR { return }
        // The socket went bad, as it does after a suspension: listen again on the same port.
        lock.lock()
        let isCurrent = generation == mine && source != nil
        lock.unlock()
        if isCurrent { revive() }
        return
      }
      _ = fcntl(client, F_SETFL, fcntl(client, F_GETFL) & ~O_NONBLOCK)
      var yes: Int32 = 1
      setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
      var timeout = timeval(tv_sec: 15, tv_usec: 0)
      setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
      setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
      workers.async { [weak self] in
        self?.serve(client)
        close(client)
      }
    }
  }

  // MARK: one request

  private func serve(_ fd: Int32) {
    guard let head = readHead(fd) else { return }
    respond(head, fd)
  }

  /// The request line and headers, or nil when the client sent nothing usable.
  private func readHead(_ fd: Int32) -> [String]? {
    var bytes = [UInt8]()
    var matched = 0
    let end: [UInt8] = [13, 10, 13, 10]
    var one: UInt8 = 0
    while matched < 4 {
      let count = recv(fd, &one, 1, 0)
      if count <= 0 { return nil }
      bytes.append(one)
      if bytes.count > AssetHttpServer.maxHead { return nil }
      matched = one == end[matched] ? matched + 1 : (one == 13 ? 1 : 0)
    }
    let text = String(decoding: bytes, as: UTF8.self)
    return text.components(separatedBy: "\r\n").filter { !$0.isEmpty }
  }

  private func respond(_ head: [String], _ fd: Int32) {
    guard let line = head.first?.split(separator: " ", omittingEmptySubsequences: false).map(String.init),
          line.count == 3, line[2].hasPrefix("HTTP/1.") else {
      return plain(fd, 400, "Bad Request", bodyless: false)
    }
    let method = line[0]
    let bodyless = method == "HEAD"
    guard method == "GET" || method == "HEAD" else {
      return plain(fd, 405, "Method Not Allowed", bodyless: false, extra: ["Allow: GET, HEAD"])
    }
    guard let path = AssetHttpServer.assetPath(line[1]) else { return plain(fd, 404, "Not Found", bodyless: bodyless) }
    let file = root.appendingPathComponent(path)
    var isDirectory: ObjCBool = false
    guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isDirectory), !isDirectory.boolValue,
          let attributes = try? FileManager.default.attributesOfItem(atPath: file.path),
          let size = (attributes[.size] as? NSNumber)?.int64Value else {
      return plain(fd, 404, "Not Found", bodyless: bodyless)
    }

    var from: Int64 = 0
    var count = size
    var status = "200 OK"
    var extra: [String] = []
    let wanted = head.dropFirst().first { $0.lowercased().hasPrefix("range:") }
      .map { String($0.dropFirst(6)).trimmingCharacters(in: .whitespaces) }
    switch wanted.map({ AssetHttpServer.parseRange($0, length: size) }) ?? .whole {
    case .whole:
      break
    case .unsatisfiable:
      return plain(fd, 416, "Range Not Satisfiable", bodyless: bodyless, extra: ["Content-Range: bytes */\(size)"])
    case let .range(first, last):
      from = first
      count = last - first + 1
      status = "206 Partial Content"
      extra.append("Content-Range: bytes \(first)-\(last)/\(size)")
    }
    guard writeHead(fd, status, AssetHttpServer.contentType(path), count, extra) else { return }
    if bodyless || count == 0 { return }
    guard let handle = try? FileHandle(forReadingFrom: file) else { return }
    defer { try? handle.close() }
    do {
      try handle.seek(toOffset: UInt64(from))
      var left = count
      while left > 0 {
        guard let chunk = try handle.read(upToCount: Int(min(Int64(64 * 1024), left))), !chunk.isEmpty else { break }
        guard send(fd, [UInt8](chunk)) else { break }
        left -= Int64(chunk.count)
      }
    } catch {
      // the WebView dropped the request (a seek, a reload); nothing to do
    }
  }

  private func plain(_ fd: Int32, _ code: Int, _ reason: String, bodyless: Bool, extra: [String] = []) {
    let body = Array("\(code) \(reason)\n".utf8)
    guard writeHead(fd, "\(code) \(reason)", "text/plain; charset=utf-8", Int64(body.count), extra) else { return }
    if !bodyless { _ = send(fd, body) }
  }

  @discardableResult
  private func writeHead(_ fd: Int32, _ status: String, _ type: String, _ length: Int64, _ extra: [String]) -> Bool {
    var lines = "HTTP/1.1 \(status)\r\n"
    lines += "Content-Type: \(type)\r\n"
    lines += "Content-Length: \(length)\r\n"
    lines += "Accept-Ranges: bytes\r\n"
    lines += "Cache-Control: no-cache\r\n"
    lines += "X-Content-Type-Options: nosniff\r\n"
    lines += "Connection: close\r\n"
    for line in extra { lines += line + "\r\n" }
    lines += "\r\n"
    return send(fd, Array(lines.utf8))
  }

  private func send(_ fd: Int32, _ bytes: [UInt8]) -> Bool {
    var sent = 0
    while sent < bytes.count {
      let result = bytes.withUnsafeBytes { Darwin.send(fd, $0.baseAddress! + sent, bytes.count - sent, 0) }
      if result <= 0 {
        if result < 0 && errno == EINTR { continue }
        return false
      }
      sent += result
    }
    return true
  }

  // MARK: rules shared with the Android server

  private static let maxHead = 16 * 1024

  enum Range: Equatable {
    case whole
    case unsatisfiable
    case range(Int64, Int64)
  }

  /// The file a request target names, or nil if it must not be served. "/" is the start page.
  static func assetPath(_ target: String) -> String? {
    guard target.hasPrefix("/") else { return nil }
    let bare = String(target.prefix { $0 != "?" && $0 != "#" })
    guard let decoded = bare.contains("%") ? bare.removingPercentEncoding : bare else { return nil }
    let segments = decoded.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
    for segment in segments {
      if segment == "." || segment == ".." { return nil }
      if segment.unicodeScalars.contains(where: { $0 == "\\" || $0 == ":" || $0.value < 0x20 }) { return nil }
    }
    return segments.isEmpty ? "index.html" : segments.joined(separator: "/")
  }

  /// One byte range of a `length`-byte body. `.whole` means "send everything" (no range, a form we
  /// do not serve, or several ranges); `.unsatisfiable` means the range starts past the end.
  static func parseRange(_ header: String, length: Int64) -> Range {
    guard header.hasPrefix("bytes=") else { return .whole }
    let spec = header.dropFirst(6).trimmingCharacters(in: .whitespaces)
    if spec.contains(",") { return .whole }
    guard let dash = spec.firstIndex(of: "-") else { return .whole }
    let first = spec[..<dash].trimmingCharacters(in: .whitespaces)
    let last = spec[spec.index(after: dash)...].trimmingCharacters(in: .whitespaces)
    if first.isEmpty {
      guard let suffix = Int64(last) else { return .whole }
      if suffix <= 0 || length == 0 { return .unsatisfiable }
      return .range(max(0, length - suffix), length - 1)
    }
    guard let start = Int64(first), start >= 0 else { return .whole }
    // An open end ("100-") runs to the last byte; a written end before the start is not a range at all.
    let end: Int64
    if last.isEmpty { end = Int64.max } else { guard let value = Int64(last) else { return .whole }; end = value }
    if end < start { return .whole }
    if start >= length { return .unsatisfiable }
    return .range(start, min(end, length - 1))
  }

  static func contentType(_ path: String) -> String {
    switch (path as NSString).pathExtension.lowercased() {
    case "html": return "text/html; charset=utf-8"
    case "js": return "text/javascript; charset=utf-8"
    case "css": return "text/css; charset=utf-8"
    case "json": return "application/json; charset=utf-8"
    case "svg": return "image/svg+xml"
    case "png": return "image/png"
    case "jpg", "jpeg": return "image/jpeg"
    case "webp": return "image/webp"
    case "ico": return "image/x-icon"
    case "mp3": return "audio/mpeg"
    case "wav": return "audio/wav"
    case "woff2": return "font/woff2"
    case "txt", "md": return "text/plain; charset=utf-8"
    default: return "application/octet-stream"
    }
  }
}
