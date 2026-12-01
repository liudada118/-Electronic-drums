"""Private integration fixture: no pyserial factory or real COM device is used."""
import argparse
from pathlib import Path
import sys
import threading
import time
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from serve import PreviewServer, PreviewHandler, write_log
from drum_bridge import DrumBridge


class CapturedDrum:
    def __init__(self, **options):
        assert options["port"] == "COM42"
        self.data = (ROOT / "tests/fixtures/drum-pc-idle.bin").read_bytes()
        self.offset = 0
        self.closed = False

    def read(self, size):
        time.sleep(0.01)
        if self.closed:
            raise OSError("mock closed")
        chunk = self.data[self.offset:self.offset + 1028]
        self.offset += len(chunk)
        return chunk

    def close(self):
        self.closed = True


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    server = PreviewServer(("127.0.0.1", args.port), PreviewHandler)
    server.drum_bridge.shutdown()
    server.drum_bridge = DrumBridge(serial_factory=CapturedDrum, list_ports=lambda: [
        SimpleNamespace(device="COM42", description="真鼓数据回放（模拟设备）", vid=0x1A86, pid=0x7523)])
    threading.Thread(target=write_log, daemon=True).start()
    print(f"BEATLAB preview: http://127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
