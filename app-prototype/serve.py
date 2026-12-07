"""Loopback preview server with byte ranges for the bundled full-length music."""
from __future__ import annotations

import argparse
from datetime import timezone
from email.utils import parsedate_to_datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import queue
import re
import sys
import threading
from urllib.parse import unquote, urlsplit

from drum_bridge import DrumBridge, handle_get as handle_drum_get, handle_post as handle_drum_post


ROOT = Path(__file__).resolve().parent
# Win32 maps these names (with any extension, in any directory) to devices: CON blocks a worker forever,
# COMn opens a serial port. Segments ending in a dot or space are silently renamed by Win32 as well.
RESERVED = re.compile(r"(?i)(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])")


LOG = queue.Queue(maxsize=256)


def write_log():
    while True:
        line = LOG.get()
        try:
            sys.stderr.write(line)
            sys.stderr.flush()
        except (OSError, ValueError, AttributeError):
            pass  # closed pipe or no console: keep serving


class PreviewHandler(SimpleHTTPRequestHandler):
    root = ROOT
    # Windows' mimetypes knows no .webp or .woff2; the drum mat artwork is served as image/webp and the
    # theme's font (assets/fonts) as font/woff2.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".webp": "image/webp", ".woff2": "font/woff2"}

    def do_GET(self):
        if handle_drum_get(self):
            return
        super().do_GET()

    def do_POST(self):
        if handle_drum_post(self):
            return
        self.send_error(404, "Unknown local API")

    def do_HEAD(self):
        if urlsplit(self.path).path.startswith("/api/drum/"):
            self.send_error(405, "Use GET for the local drum API")
            return
        super().do_HEAD()

    def log_message(self, format, *args):
        # A connected drum is read about 20 times a second: a line for each would flood the window. Failed reads still show.
        if getattr(self, "path", "").startswith("/api/drum/read") and args[1:2] == ("200",):
            return
        # A console in selection mode or an unread pipe blocks writers; requests must not wait for the log.
        message = re.sub(r"[\x00-\x1f\x7f-\x9f]", "?", format % args)
        message = re.sub(r"(/api/drum/read)\?[^\s\"]+", r"\1?[session]", message)
        try:
            LOG.put_nowait(f"{self.address_string()} - - [{self.log_date_time_string()}] {message}\n")
        except queue.Full:
            pass

    def end_headers(self):
        if getattr(self, "_remaining", None) is None:
            # Pages, scripts and styles are revalidated on every load, so an edited file shows up on reload.
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def __init__(self, *args, **kwargs):
        # The HTTP caller and command line cannot select another directory.
        super().__init__(*args, directory=str(self.root), **kwargs)

    def safe_path(self, request_path):
        parsed = urlsplit(request_path)
        path = unquote(parsed.path, errors="strict")
        if (parsed.scheme or parsed.netloc or "\x00" in path or "\\" in path
                or ":" in path or ".." in path.split("/")):
            raise ValueError("Invalid local path")
        if len(path) > 1024:  # resolve() on Windows is quadratic in the number of segments
            raise ValueError("Path too long")
        for part in filter(None, path.split("/")):
            if part != "." and (part[-1] in ". " or RESERVED.fullmatch(part.partition(".")[0].rstrip(" "))):
                raise ValueError("Reserved or non-canonical name")
        target = (self.root / path.lstrip("/")).resolve()
        if not target.is_relative_to(self.root.resolve()):
            raise ValueError("Path outside preview directory")
        return target

    def translate_path(self, path):
        return str(self.safe_path(path))

    def send_head(self):
        self._remaining = None
        try:
            path = self.safe_path(self.path)
            # SimpleHTTPRequestHandler follows directory index files itself.
            if path.is_dir():
                for name in ("index.html", "index.htm"):
                    candidate = path / name
                    if candidate.is_file():
                        if not candidate.resolve().is_relative_to(self.root.resolve()):
                            raise ValueError("Index outside preview directory")
                        break
        except (ValueError, OSError, UnicodeError):
            self.send_error(403, "Path is outside this preview")
            return None

        if path.is_file() and urlsplit(self.path).path.endswith("/"):
            self.send_error(404, "File not found")
            return None
        if path.suffix.lower() != ".mp3" or not path.is_file():
            return super().send_head()
        try:
            stream = path.open("rb")
        except OSError:
            self.send_error(404, "File not found")
            return None

        try:
            stat = os.fstat(stream.fileno())
            size = stat.st_size
            start, end = 0, size - 1
            range_header = self.headers.get("Range")
            if_range = self.headers.get("If-Range")
            if range_header and if_range:
                # No ETag is emitted; only a current Last-Modified date can match.
                try:
                    date = parsedate_to_datetime(if_range)
                    if date.tzinfo is None:
                        date = date.replace(tzinfo=timezone.utc)
                    if int(stat.st_mtime) != int(date.timestamp()):
                        range_header = None
                except (TypeError, ValueError, OverflowError):
                    range_header = None

            if range_header:
                unit, _, spec = range_header.strip().partition("=")
                match = re.fullmatch(r"([0-9]*)-([0-9]*)", spec) if unit.lower() == "bytes" else None
                # Digits beyond 18 cannot matter for a local file; cap them so int() never sees a huge literal.
                first, last = ((int(text[-18:]) if len(text.lstrip("0")) <= 18 else 10 ** 18) if text else None
                               for text in (match.groups() if match else ("", "")))
                if (first is None and last is None) or (first is not None and last is not None and last < first):
                    range_header = None  # other unit, several ranges or malformed: serve the whole file
            if range_header:
                if first is not None:
                    start, end = first, size - 1 if last is None else min(last, size - 1)
                    valid = start < size
                else:
                    valid = last > 0 and size > 0
                    start = max(0, size - last)
                if not valid:
                    stream.close()
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return None

            self._remaining = max(0, end - start + 1)
            self.send_response(206 if range_header else 200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(self._remaining))
            self.send_header("Last-Modified", self.date_time_string(stat.st_mtime))
            if range_header:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            stream.seek(start)
            return stream
        except Exception:
            stream.close()
            raise

    def copyfile(self, source, outputfile):
        try:
            if self._remaining is None:
                return super().copyfile(source, outputfile)
            remaining = self._remaining
            while remaining:
                chunk = source.read(min(64 * 1024, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except ConnectionError:
            # Switching songs or leaving the page may cancel a media request (WinError 10053 / 10054).
            pass

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass  # the client went away before or while we answered


class PreviewServer(ThreadingHTTPServer):
    # With SO_REUSEADDR Windows lets two processes bind the same port; only one of them ever gets requests.
    allow_reuse_address = os.name != "nt"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.drum_bridge = DrumBridge()

    def server_close(self):
        if hasattr(self, "drum_bridge"):
            self.drum_bridge.shutdown()
        super().server_close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    try:
        server = PreviewServer(("127.0.0.1", args.port), PreviewHandler)
    except (OSError, OverflowError) as error:
        raise SystemExit(f"BEATLAB 预览未能在 127.0.0.1:{args.port} 启动。这个端口很可能已经有一个预览在运行，"
                         f"请先关闭它，或用 --port 指定另一个端口。系统提示：{error}")
    threading.Thread(target=write_log, daemon=True).start()
    print(f"BEATLAB preview: http://127.0.0.1:{server.server_address[1]}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("BEATLAB preview stopped.", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
