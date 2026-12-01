"""Loopback-only, input-only serial bridge for the local preview server.

One worker owns the native serial handle from construction through close. HTTP
requests only control its lease or drain its bounded byte buffer. Importing this
module, listing ports, and creating DrumBridge never open a serial device.
"""

import ipaddress
import json
import secrets
import threading
import time
from urllib.parse import parse_qs, urlsplit


class BridgeError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


class _Session:
    def __init__(self, path, baud_rate, now):
        self.token = secrets.token_urlsafe(32)
        self.path, self.baud_rate = path, baud_rate
        self.last_seen = now
        self.stop = threading.Event()
        self.ready = threading.Event()
        self.done = threading.Event()
        self.buffer = bytearray()
        self.error = None
        self.reading = False
        self.thread = None


class DrumBridge:
    def __init__(self, serial_factory=None, list_ports=None, *, lease_seconds=15,
                 read_timeout=0.01, poll_timeout=0.15, close_timeout=2,
                 open_timeout=3, max_buffer=256 * 1024):
        self._dependency_error = None
        if serial_factory is None or list_ports is None:
            try:
                import serial
                from serial.tools import list_ports as serial_ports
                serial_factory = serial_factory or serial.Serial
                list_ports = list_ports or serial_ports.comports
            except ImportError:
                self._dependency_error = "pyserial is unavailable in this Python environment."
        self._factory, self._list_ports = serial_factory, list_ports
        self._lease = lease_seconds
        self._read_timeout, self._poll_timeout = read_timeout, poll_timeout
        self._close_timeout, self._open_timeout = close_timeout, open_timeout
        self._max_buffer = max_buffer
        self._condition = threading.Condition()
        self._session = None
        self._closed = False

    def ports(self):
        if self._dependency_error:
            raise BridgeError(503, "dependency_missing", self._dependency_error)
        try:
            return [{"path": port.device,
                     "label": port.description or port.device,
                     "usbVendorId": port.vid,
                     "usbProductId": port.pid}
                    for port in self._list_ports()]
        except Exception as error:
            raise BridgeError(503, "ports_unavailable", "Unable to enumerate serial ports.") from error

    def open_port(self, path, baud_rate):
        if not isinstance(path, str) or not path or len(path) > 256:
            raise BridgeError(400, "invalid_port", "Select a listed serial port.")
        if type(baud_rate) is not int or not 1 <= baud_rate <= 0x7fffffff:
            raise BridgeError(400, "invalid_baud_rate", "baudRate must be a positive integer.")
        if path not in {port["path"] for port in self.ports()}:
            raise BridgeError(400, "invalid_port", "The selected port is no longer available.")
        with self._condition:
            if self._closed:
                raise BridgeError(503, "bridge_stopped", "The serial bridge is shutting down.")
            if self._session and not self._session.done.is_set():
                raise BridgeError(409, "port_busy", "A serial session is already active or still closing.")
            session = _Session(path, baud_rate, time.monotonic())
            self._session = session
            session.thread = threading.Thread(target=self._run, args=(session,),
                                              name="drum-serial-reader", daemon=True)
            session.thread.start()
        if not session.ready.wait(self._open_timeout):
            session.stop.set()
            raise BridgeError(503, "open_timeout", "Opening timed out; wait for native cleanup before reconnecting.")
        with self._condition:
            if session.error:
                raise BridgeError(503, *session.error)
            if session.stop.is_set() or session.done.is_set():
                raise BridgeError(503, "session_closed", "The serial session closed while opening.")
            return session.token

    def _fail(self, session, code, message):
        with self._condition:
            if session.error is None:
                session.error = (code, message)
            session.buffer.clear()
            session.stop.set()
            self._condition.notify_all()

    def _run(self, session):
        native = None
        try:
            # pyserial's finite timeout differs from Chromium's special Windows
            # MAXDWORD read mode. No assertion is made that it fixes a driver bug.
            native = self._factory(port=session.path, baudrate=session.baud_rate,
                                   timeout=self._read_timeout,
                                   write_timeout=self._read_timeout)
            session.ready.set()
            while not session.stop.is_set():
                with self._condition:
                    expired = time.monotonic() - session.last_seen > self._lease
                if expired:
                    self._fail(session, "lease_expired", "The client stopped polling; the serial session expired.")
                    break
                data = native.read(4096)
                if not data:
                    continue
                with self._condition:
                    if session.stop.is_set():
                        break
                    if len(session.buffer) + len(data) > self._max_buffer:
                        self._fail(session, "buffer_overflow", "The client could not keep up; reconnect the serial session.")
                        break
                    session.buffer.extend(data)
                    self._condition.notify_all()
        except Exception:
            code = "read_failed" if native is not None else "open_failed"
            message = ("The serial device disconnected or a native read failed."
                       if native is not None else "Unable to open the serial port; it may be busy or disconnected.")
            self._fail(session, code, message)
        finally:
            session.ready.set()
            if native is not None:
                try:
                    native.close()
                except Exception:
                    self._fail(session, "close_failed", "Native serial close failed; restart the local server before reconnecting.")
                    # A failed close leaves ownership uncertain: block new opens.
                    return
            with self._condition:
                session.done.set()
                self._condition.notify_all()

    def _owned_session(self, token):
        session = self._session
        if (not isinstance(token, str) or not token.isascii() or len(token) > 128
                or not session or not secrets.compare_digest(session.token, token)):
            raise BridgeError(410, "session_invalid", "This serial session is no longer available.")
        return session

    def read_chunk(self, token):
        with self._condition:
            session = self._owned_session(token)
            if session.reading:
                raise BridgeError(409, "read_busy", "Only one read request per session is allowed.")
            session.reading = True
            session.last_seen = time.monotonic()
            try:
                self._condition.wait_for(
                    lambda: session.buffer or session.error or session.stop.is_set() or session.done.is_set(),
                    timeout=self._poll_timeout)
                if session.error:
                    raise BridgeError(410, *session.error)
                if session.stop.is_set() or session.done.is_set():
                    raise BridgeError(410, "session_closed", "The serial session is closed.")
                chunk = bytes(session.buffer[:65536])
                del session.buffer[:len(chunk)]
                return chunk
            finally:
                session.reading = False

    def close_port(self, token):
        with self._condition:
            session = self._owned_session(token)
            session.stop.set()
            session.buffer.clear()
            self._condition.notify_all()
        if not session.done.wait(self._close_timeout):
            raise BridgeError(503, "close_timeout", "Native serial cleanup has not completed; reconnect remains blocked.")

    def shutdown(self):
        with self._condition:
            self._closed = True
            session = self._session
            if session:
                session.stop.set()
            self._condition.notify_all()
        return not session or session.done.wait(self._close_timeout)

    @staticmethod
    def _guard(handler, *, post=False):
        try:
            if not ipaddress.ip_address(handler.client_address[0]).is_loopback:
                raise ValueError()
            hosts = handler.headers.get_all("Host", [])
            if len(hosts) != 1:
                raise ValueError()
            host = urlsplit("http://" + hosts[0])
            hostname = host.hostname
            if (not hostname or host.username is not None or host.password is not None or host.path or host.query or host.fragment
                    or (host.port or 80) != handler.server.server_address[1]):
                raise ValueError()
            if hostname != "localhost" and not ipaddress.ip_address(hostname).is_loopback:
                raise ValueError()
            fetch_site = handler.headers.get("Sec-Fetch-Site")
            if fetch_site not in (None, "same-origin", "none"):
                raise ValueError()
            origins = handler.headers.get_all("Origin", [])
            if (post and len(origins) != 1) or len(origins) > 1:
                raise ValueError()
            if origins:
                origin = urlsplit(origins[0])
                if (origin.scheme != "http" or origin.hostname != hostname
                        or (origin.port or 80) != (host.port or 80)
                        or origin.username is not None or origin.password is not None or origin.path or origin.query or origin.fragment):
                    raise ValueError()
        except (ValueError, TypeError):
            raise BridgeError(403, "forbidden_origin", "Serial API requests must come from this loopback origin.")

    @staticmethod
    def _body(handler):
        if handler.headers.get_content_type() != "application/json":
            raise BridgeError(415, "json_required", "Send application/json.")
        lengths = handler.headers.get_all("Content-Length", [])
        if handler.headers.get("Transfer-Encoding") or len(lengths) != 1:
            raise BridgeError(400, "invalid_body", "A single Content-Length is required.")
        try:
            length = int(lengths[0])
        except ValueError:
            raise BridgeError(400, "invalid_body", "Content-Length must be an integer.")
        if not 0 < length <= 2048:
            raise BridgeError(413, "body_too_large", "JSON body must contain at most 2048 bytes.")
        connection = handler.connection
        previous_timeout = connection.gettimeout()
        try:
            connection.settimeout(2)
            data = handler.rfile.read(length)
            if len(data) != length:
                raise ValueError()
            value = json.loads(data.decode("utf-8"))
            if not isinstance(value, dict):
                raise ValueError()
            return value
        except (ValueError, UnicodeError, TimeoutError):
            raise BridgeError(400, "invalid_body", "A complete JSON object is required.")
        finally:
            connection.settimeout(previous_timeout)

    @staticmethod
    def _send(handler, status, value, *, binary=False):
        data = value if binary else json.dumps(value, ensure_ascii=False).encode("utf-8")
        handler.send_response(status)
        handler.send_header("Content-Type", "application/octet-stream" if binary else "application/json; charset=utf-8")
        handler.send_header("Content-Length", str(len(data)))
        handler.send_header("Cache-Control", "no-store")
        handler.send_header("X-Content-Type-Options", "nosniff")
        handler.end_headers()
        try:
            handler.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass  # The abandoned session's lease will clean up the native handle.

    def handle_get(self, handler):
        request = urlsplit(handler.path)
        if not request.path.startswith("/api/drum/"):
            return False
        try:
            self._guard(handler)
            if request.path == "/api/drum/ports":
                self._send(handler, 200, {"available": True, "ports": self.ports()})
            elif request.path == "/api/drum/read":
                query = parse_qs(request.query)
                tokens = query.get("session", [])
                if len(tokens) != 1:
                    raise BridgeError(400, "invalid_session", "Provide one session token.")
                self._send(handler, 200, self.read_chunk(tokens[0]), binary=True)
            else:
                raise BridgeError(404, "not_found", "Unknown serial API route.")
        except BridgeError as error:
            value = {"error": error.code, "code": error.code, "message": error.message}
            if request.path == "/api/drum/ports":
                value.update(available=False, ports=[])
            self._send(handler, error.status, value)
        return True

    def handle_post(self, handler):
        request = urlsplit(handler.path)
        if not request.path.startswith("/api/drum/"):
            return False
        try:
            self._guard(handler, post=True)
            body = self._body(handler)
            if request.path == "/api/drum/open":
                token = self.open_port(body.get("port"), body.get("baudRate"))
                self._send(handler, 200, {"session": token})
            elif request.path == "/api/drum/close":
                self.close_port(body.get("session"))
                self._send(handler, 200, {"closed": True})
            else:
                raise BridgeError(404, "not_found", "Unknown serial API route.")
        except BridgeError as error:
            # Rejected bodies may remain unread; never reuse this connection.
            handler.close_connection = True
            self._send(handler, error.status, {"error": error.code, "code": error.code, "message": error.message})
        return True


def handle_get(handler):
    return handler.server.drum_bridge.handle_get(handler)


def handle_post(handler):
    return handler.server.drum_bridge.handle_post(handler)
