"""Loopback-only HIFIVE integration console; audio never passes through this server."""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from hifive_client import HifiveClient, validate_params

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "web"
ALLOWED_ACTIONS = {"Channel", "ChannelSheet", "SheetMusic", "SearchMusic", "TrafficTrial"}
VERSIONS = {"V4.1.1", "V4.1.2", "V4.2.0"}
STATIC = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
          "/style.css": ("style.css", "text/css")}
APP_ORIGINS = {"http://127.0.0.1:8765", "http://localhost:8765"}
API_METHODS = {"/api/status": "GET", "/api/call": "POST"}


def load_config():
    values = {}
    path = ROOT / ".env.local"
    if path.is_file():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                values[key.strip()] = value.strip().strip('"').strip("'")
    for key in ("HIFIVE_APP_ID", "HIFIVE_SERVER_CODE", "HIFIVE_CLIENT_ID", "HIFIVE_DAILY_LIMIT"):
        if key in os.environ:
            values[key] = os.environ[key]
    values.setdefault("HIFIVE_CLIENT_ID", "beatlab-local-test")
    values.setdefault("HIFIVE_DAILY_LIMIT", "25")
    return values


def china_date():
    return datetime.now(timezone(timedelta(hours=8))).date().isoformat()


def acquire_instance_lock(path):
    """One process owns the usage ledger, even if a different port is requested."""
    path.parent.mkdir(exist_ok=True)
    handle = path.open("a+b")
    if path.stat().st_size == 0:
        handle.write(b"0")
        handle.flush()
    handle.seek(0)
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        raise RuntimeError("联调服务已有实例运行；请使用现有页面或先关闭原进程。") from None
    return handle


class Budget:
    def __init__(self, path, limit):
        self.path = Path(path)
        self.limit = max(1, min(100, int(limit)))
        self.lock = threading.Lock()
        self.last = 0.0
        self.data = {"date": china_date(), "count": 0, "calls": []}
        if self.path.exists():
            # Do not silently reset a broken ledger and over-consume shared quota.
            self.data = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(self.data.get("count"), int):
                raise ValueError("Invalid local usage ledger")

    def _rollover(self):
        if self.data.get("date") != china_date():
            self.data = {"date": china_date(), "count": 0, "calls": []}

    def snapshot(self):
        with self.lock:
            self._rollover()
            return {"date": self.data["date"], "used": self.data["count"], "limit": self.limit,
                    "calls": list(self.data["calls"][-12:])}

    def save(self):
        self.path.parent.mkdir(exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps(self.data, ensure_ascii=False), encoding="utf-8")
        temporary.replace(self.path)

    def reserve(self, action):
        with self.lock:
            self._rollover()
            if self.data["count"] >= self.limit:
                raise ValueError("本工具今日调用上限已到；不要通过重启绕过平台额度。")
            if time.monotonic() - self.last < 1:
                raise ValueError("请间隔至少 1 秒再发送请求。")
            self.last = time.monotonic()
            self.data["count"] += 1
            entry = {"number": self.data["count"], "action": action,
                     "time": datetime.now(timezone(timedelta(hours=8))).strftime("%H:%M:%S"), "code": "请求中"}
            self.data["calls"].append(entry)
            self.data["calls"] = self.data["calls"][-30:]
            self.save()
            return entry

    def finish(self, entry, code, elapsed):
        with self.lock:
            entry.update(code=code, elapsedMs=elapsed)
            self.save()


def redact(value, credentials):
    if isinstance(value, dict):
        return {k: ("[redacted]" if k.lower().replace("_", "") in
                    {"servercode", "secret", "authorization", "appid"} else redact(v, credentials))
                for k, v in value.items()}
    if isinstance(value, list):
        return [redact(item, credentials) for item in value]
    if isinstance(value, str):
        for credential in credentials:
            if credential:
                value = value.replace(credential, "[redacted]")
    return value


class Handler(BaseHTTPRequestHandler):
    server_version = "BeatlabLocal/1.0"

    def log_message(self, *_args):
        pass  # No request bodies, signatures, or media URLs in process logs.

    def local_host(self):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        return self.headers.get("Host") in hosts

    def app_origin(self):
        """Only the existing local App may read these two API responses."""
        origin = self.headers.get("Origin")
        if (self.local_host() and urlsplit(self.path).path in API_METHODS
                and origin in APP_ORIGINS):
            return origin
        return None

    def local_request(self):
        if not self.local_host():
            return False
        port = self.server.server_port
        origin = self.headers.get("Origin")
        return (origin is None or origin in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
                or self.app_origin() is not None)

    def send(self, status, body, mime="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", mime + "; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if urlsplit(self.path).path in API_METHODS:
                self.send_header("Vary", "Origin")
            if self.app_origin():
                self.send_header("Access-Control-Allow-Origin", self.app_origin())
            if self.command == "OPTIONS" and status == 204:
                self.send_header("Access-Control-Allow-Methods", API_METHODS[urlsplit(self.path).path])
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Access-Control-Max-Age", "600")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src https:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_OPTIONS(self):
        path = urlsplit(self.path).path
        if not self.local_request() or not self.headers.get("Origin"):
            return self.send(403, {"error": "仅允许本机 App 或联调台访问"})
        if path not in API_METHODS:
            return self.send(404, {"error": "没有这个接口"})
        requested_headers = {name.strip().lower() for name in
                             self.headers.get("Access-Control-Request-Headers", "").split(",") if name.strip()}
        if (self.headers.get("Access-Control-Request-Method") != API_METHODS[path]
                or not requested_headers.issubset({"content-type"})):
            return self.send(403, {"error": "不支持此跨源请求"})
        return self.send(204, b"")

    def do_GET(self):
        if not self.local_request():
            return self.send(403, {"error": "仅允许本机 App 或联调台访问"})
        path = urlsplit(self.path).path
        if path == "/api/status":
            config = self.server.config
            app_id = config.get("HIFIVE_APP_ID", "")
            return self.send(200, {"configured": bool(app_id and config.get("HIFIVE_SERVER_CODE")),
                                  "appIdMasked": app_id[:4] + "…" + app_id[-4:] if app_id else "未配置",
                                  "gateway": "https://gateway-open.haifanwu.com", "sdk": "4.2.0.2",
                                  "budget": self.server.budget.snapshot()})
        if path in STATIC:
            name, mime = STATIC[path]
            return self.send(200, (PUBLIC / name).read_bytes(), mime)
        return self.send(404, {"error": "没有这个资源"})

    def do_POST(self):
        if not self.local_request():
            return self.send(403, {"error": "仅允许本机 App 或联调台访问"})
        if urlsplit(self.path).path != "/api/call":
            return self.send(404, {"error": "没有这个接口"})
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.send(415, {"error": "请求必须为 JSON"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise ValueError("请求大小不符合要求")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError("请求必须为对象")
            action, params, version = payload.get("action"), payload.get("params", {}), payload.get("version", "V4.2.0")
            if action not in ALLOWED_ACTIONS:
                raise ValueError("联调页仅开放电台、歌单、搜索和试听接口")
            if version not in VERSIONS:
                raise ValueError("不支持这个接口版本")
            validate_params(action, params)
            config = self.server.config
            if not config.get("HIFIVE_APP_ID") or not config.get("HIFIVE_SERVER_CODE"):
                raise ValueError("请在本机 .env.local 配置 AppId 和 ServerCode 后重启")
            client = HifiveClient(config["HIFIVE_APP_ID"], config["HIFIVE_SERVER_CODE"],
                                  config["HIFIVE_CLIENT_ID"], version=version)
        except (ValueError, TypeError, KeyError, json.JSONDecodeError) as error:
            return self.send(400, {"error": str(error)})
        try:
            entry = self.server.budget.reserve(action)
        except ValueError as error:
            return self.send(429, {"error": str(error), "budget": self.server.budget.snapshot()})
        started = time.perf_counter()
        try:
            result = client.call(action, params)
        except Exception:
            elapsed = round((time.perf_counter() - started) * 1000)
            self.server.budget.finish(entry, "网络或 SDK 错误", elapsed)
            return self.send(502, {"error": "网关请求失败，请检查网络、服务状态与配置。未自动重试。",
                                  "budget": self.server.budget.snapshot()})
        elapsed = round((time.perf_counter() - started) * 1000)
        self.server.budget.finish(entry, result.get("code", "无业务码"), elapsed)
        result = redact(result, (config["HIFIVE_APP_ID"], config["HIFIVE_SERVER_CODE"]))
        return self.send(200, {"action": action, "version": version, "elapsedMs": elapsed,
                              "upstream": result, "budget": self.server.budget.snapshot()})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8766)
    args = parser.parse_args()
    instance_lock = acquire_instance_lock(ROOT / ".state" / "instance.lock")
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.config = load_config()
    server.budget = Budget(ROOT / ".state" / "usage.json", server.config["HIFIVE_DAILY_LIMIT"])
    print(f"HIFIVE local console: http://127.0.0.1:{args.port}", flush=True)
    print("Credentials remain on this local server; no audio is cached.", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
