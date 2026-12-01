"""Native serial is replaced by fakes in every test; no hardware is opened."""

from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import http.client
import json
import threading
import time
from types import SimpleNamespace
import unittest

from drum_bridge import BridgeError, DrumBridge, handle_get, handle_post


PORT = SimpleNamespace(device="COM_TEST", description="Test drums", vid=0x1A86, pid=0x7523)


class FakeSerial:
    def __init__(self, chunks=(), close_gate=None):
        self.chunks = deque(chunks)
        self.closed = threading.Event()
        self.close_gate = close_gate
        self.calls = []

    def read(self, count):
        self.calls.append(("read", threading.get_ident()))
        if self.chunks:
            chunk = self.chunks.popleft()
            if isinstance(chunk, Exception):
                raise chunk
            return chunk
        time.sleep(0.005)
        return b""

    def close(self):
        self.calls.append(("close", threading.get_ident()))
        if self.close_gate:
            self.close_gate.wait(2)
        self.closed.set()


class BridgeTests(unittest.TestCase):
    def bridge(self, native=None, **options):
        native = native or FakeSerial()
        self.factory_calls = []

        def factory(**kwargs):
            self.factory_calls.append((kwargs, threading.get_ident()))
            return native

        bridge = DrumBridge(factory, lambda: [PORT], close_timeout=0.1, **options)
        self.addCleanup(bridge.shutdown)
        return bridge, native

    def assert_error(self, code, function, *args):
        with self.assertRaises(BridgeError) as caught:
            function(*args)
        self.assertEqual(code, caught.exception.code)
        return caught.exception

    def test_listing_does_not_open_hardware(self):
        bridge, _ = self.bridge()
        self.assertEqual(bridge.ports(), [{"path": "COM_TEST", "label": "Test drums",
                                         "usbVendorId": 0x1A86, "usbProductId": 0x7523}])
        self.assertEqual(self.factory_calls, [])

    def test_read_preserves_binary_and_native_calls_have_one_owner(self):
        bridge, native = self.bridge(FakeSerial([b"\x00\xff\x01", b"\x02"]))
        token = bridge.open_port("COM_TEST", 115200)
        data = b""
        while len(data) < 4:
            data += bridge.read_chunk(token)
        self.assertEqual(data, b"\x00\xff\x01\x02")
        bridge.close_port(token)
        self.assertTrue(native.closed.is_set())
        identities = {identity for _, identity in native.calls}
        identities.add(self.factory_calls[0][1])
        self.assertEqual(len(identities), 1)
        self.assertGreater(self.factory_calls[0][0]["timeout"], 0)
        self.assertLessEqual(self.factory_calls[0][0]["timeout"], 0.02)

    def test_other_tab_cannot_close_session_or_open_another(self):
        bridge, native = self.bridge()
        token = bridge.open_port("COM_TEST", 115200)
        self.assert_error("session_invalid", bridge.close_port, "another-tab")
        self.assert_error("session_invalid", bridge.close_port, "另一个标签页")
        self.assertFalse(native.closed.is_set())
        self.assert_error("port_busy", bridge.open_port, "COM_TEST", 115200)
        bridge.close_port(token)
        self.assert_error("session_closed", bridge.read_chunk, token)

    def test_only_listed_ports_and_valid_baud_rates(self):
        bridge, _ = self.bridge()
        self.assert_error("invalid_port", bridge.open_port, "C:\\arbitrary-file", 115200)
        self.assert_error("invalid_baud_rate", bridge.open_port, "COM_TEST", True)
        self.assertEqual(self.factory_calls, [])

    def test_read_failures_are_fatal(self):
        bridge, native = self.bridge()
        token = bridge.open_port("COM_TEST", 115200)
        native.chunks.append(OSError("disconnected"))
        error = self.assert_error("read_failed", bridge.read_chunk, token)
        self.assertEqual(error.status, 410)
        self.assertTrue(native.closed.wait(0.5))

    def test_overflow_does_not_silently_drop_bytes(self):
        bridge, native = self.bridge(max_buffer=8)
        token = bridge.open_port("COM_TEST", 115200)
        native.chunks.append(b"123456789")
        self.assert_error("buffer_overflow", bridge.read_chunk, token)
        self.assertTrue(native.closed.wait(0.5))

    def test_lease_expiry_closes_abandoned_session(self):
        bridge, native = self.bridge(lease_seconds=0.03)
        token = bridge.open_port("COM_TEST", 115200)
        self.assertTrue(native.closed.wait(0.5))
        self.assert_error("lease_expired", bridge.read_chunk, token)

    def test_close_timeout_keeps_new_open_blocked(self):
        gate = threading.Event()
        bridge, native = self.bridge(FakeSerial(close_gate=gate))
        self.addCleanup(gate.set)
        token = bridge.open_port("COM_TEST", 115200)
        self.assert_error("close_timeout", bridge.close_port, token)
        self.assert_error("port_busy", bridge.open_port, "COM_TEST", 115200)
        gate.set()
        self.assertTrue(native.closed.wait(0.5))

    def test_close_failure_does_not_release_ownership(self):
        bridge, native = self.bridge()
        token = bridge.open_port("COM_TEST", 115200)
        native.close = lambda: (_ for _ in ()).throw(OSError("close failed"))
        self.assert_error("close_timeout", bridge.close_port, token)
        self.assert_error("port_busy", bridge.open_port, "COM_TEST", 115200)
        self.assert_error("close_failed", bridge.read_chunk, token)

    def test_shutdown_stops_native_owner(self):
        bridge, native = self.bridge()
        bridge.open_port("COM_TEST", 115200)
        self.assertTrue(bridge.shutdown())
        self.assertTrue(native.closed.is_set())
        self.assert_error("bridge_stopped", bridge.open_port, "COM_TEST", 115200)

    def test_empty_read_is_bounded(self):
        bridge, _ = self.bridge(poll_timeout=0.02)
        token = bridge.open_port("COM_TEST", 115200)
        start = time.monotonic()
        self.assertEqual(bridge.read_chunk(token), b"")
        self.assertLess(time.monotonic() - start, 0.5)

    def test_read_response_is_capped_at_64k(self):
        bridge, native = self.bridge()
        token = bridge.open_port("COM_TEST", 115200)
        with bridge._condition:
            bridge._session.buffer.extend(b"x" * 70000)
        self.assertEqual(len(bridge.read_chunk(token)), 65536)
        self.assertEqual(len(bridge.read_chunk(token)), 4464)

    def test_simultaneous_http_read_is_rejected(self):
        bridge, _ = self.bridge(poll_timeout=0.1)
        token = bridge.open_port("COM_TEST", 115200)
        completed = threading.Event()

        def read():
            bridge.read_chunk(token)
            completed.set()

        thread = threading.Thread(target=read)
        thread.start()
        deadline = time.monotonic() + 0.5
        while time.monotonic() < deadline:
            with bridge._condition:
                if bridge._session.reading:
                    break
            time.sleep(0.001)
        self.assert_error("read_busy", bridge.read_chunk, token)
        self.assertTrue(completed.wait(0.5))
        thread.join()

    def test_open_timeout_blocks_reopen_until_native_cleanup(self):
        gate = threading.Event()
        native = FakeSerial()

        def factory(**kwargs):
            gate.wait(1)
            return native

        bridge = DrumBridge(factory, lambda: [PORT], open_timeout=0.02, close_timeout=0.1)
        self.addCleanup(bridge.shutdown)
        self.addCleanup(gate.set)
        self.assert_error("open_timeout", bridge.open_port, "COM_TEST", 115200)
        self.assert_error("port_busy", bridge.open_port, "COM_TEST", 115200)
        gate.set()
        self.assertTrue(native.closed.wait(0.5))
        self.assertFalse(any(name == "read" for name, _ in native.calls))


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.native = FakeSerial()
        self.bridge = DrumBridge(lambda **kwargs: self.native, lambda: [PORT], close_timeout=0.1)

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if not handle_get(self):
                    self.send_error(404)

            def do_POST(self):
                if not handle_post(self):
                    self.send_error(404)

            def log_message(self, *args):
                pass  # Never log session tokens.

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.drum_bridge = self.bridge
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.origin = "http://127.0.0.1:" + str(self.server.server_port)

    def tearDown(self):
        self.bridge.shutdown()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(1)

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=2)
        actual_headers = {"Origin": self.origin, "Sec-Fetch-Site": "same-origin"}
        if isinstance(body, dict):
            body = json.dumps(body)
            actual_headers["Content-Type"] = "application/json"
        actual_headers.update(headers or {})
        connection.request(method, path, body, actual_headers)
        response = connection.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        connection.close()
        return result

    def test_complete_http_lifecycle(self):
        status, headers, raw = self.request("GET", "/api/drum/ports")
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(raw)["available"])
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        status, _, raw = self.request("POST", "/api/drum/open", {"port": "COM_TEST", "baudRate": 115200})
        self.assertEqual(status, 200)
        token = json.loads(raw)["session"]
        self.native.chunks.append(b"\x00\xffdrum")
        status, headers, data = self.request("GET", "/api/drum/read?session=" + token)
        self.assertEqual((status, data), (200, b"\x00\xffdrum"))
        self.assertEqual(headers["Content-Type"], "application/octet-stream")
        status, _, _ = self.request("POST", "/api/drum/close", {"session": token})
        self.assertEqual(status, 200)
        status, _, raw = self.request("GET", "/api/drum/read?session=" + token)
        self.assertEqual(status, 410)
        self.assertEqual(json.loads(raw)["error"], "session_closed")

    def test_rejects_cross_origin_fetch_and_dns_rebinding(self):
        for headers in ({"Origin": "https://attacker.example"},
                        {"Sec-Fetch-Site": "cross-site"},
                        {"Sec-Fetch-Site": "same-site"},
                        {"Host": "attacker.example:" + str(self.server.server_port)}):
            with self.subTest(headers=headers):
                status, _, _ = self.request("GET", "/api/drum/ports", headers=headers)
                self.assertEqual(status, 403)

    def test_post_requires_json_and_small_complete_object(self):
        cases = [("text", {"Content-Type": "text/plain"}, 415),
                 ("x" * 2049, {"Content-Type": "application/json"}, 413),
                 ("[]", {"Content-Type": "application/json"}, 400),
                 ("{broken", {"Content-Type": "application/json"}, 400)]
        for body, headers, expected in cases:
            with self.subTest(expected=expected):
                status, _, _ = self.request("POST", "/api/drum/open", body, headers)
                self.assertEqual(status, expected)

    def test_post_requires_origin_and_does_not_open_device_on_rejection(self):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=2)
        connection.request("POST", "/api/drum/open", json.dumps({"port": "COM_TEST", "baudRate": 115200}),
                           {"Content-Type": "application/json"})
        response = connection.getresponse()
        self.assertEqual(response.status, 403)
        response.read()
        connection.close()
        self.assertIsNone(self.bridge._session)

    def test_get_without_origin_and_expired_close_response_contract(self):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=2)
        connection.request("GET", "/api/drum/ports", headers={"Sec-Fetch-Site": "same-origin"})
        response = connection.getresponse()
        self.assertEqual(response.status, 200)
        response.read()
        connection.close()
        status, _, raw = self.request("POST", "/api/drum/close", {"session": "gone"})
        self.assertEqual(status, 410)
        self.assertEqual(json.loads(raw)["code"], "session_invalid")

    def test_missing_dependency_returns_503_without_crashing_server(self):
        self.bridge._dependency_error = "pyserial is unavailable."
        status, _, raw = self.request("GET", "/api/drum/ports")
        self.assertEqual(status, 503)
        self.assertEqual(json.loads(raw)["ports"], [])
        self.assertFalse(json.loads(raw)["available"])
        status, _, _ = self.request("GET", "/static-not-found")
        self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main()
