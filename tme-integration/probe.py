#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TME 开放平台（直播/语聊 ysd）测试环境联调探针。

只读：取 token、同步曲库、列歌单、查歌曲信息、取播放地址，并检查音频文件。
不调用 reportSongs，不修改任何远端状态，不上传任何数据。

用法：
    python -I probe.py            # 完整一轮
    python -I probe.py --token    # 只验证鉴权

配置写在同一目录的 .env.local（已被 .gitignore 忽略）：
    TME_DOMAIN=https://openapi-pre.tencentmusic.com
    TME_APP_ID=85086692
    TME_APP_SECRET=...
    TME_IDENTITY_ID=beatlab-local-test
    TME_TERMINAL_ID=        # 可选，运营给了值再填
    TME_SCENE_ID=           # 可选
"""

import hashlib
import json
import sys
import time
import uuid
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

BASE = Path(__file__).resolve().parent
OUT = BASE / "output"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BEATLAB-probe/1.0"

SIGN_KEYS = ("appId", "accessToken", "timestamp", "signMethod", "traceId", "source")


def load_env():
    path = BASE / ".env.local"
    if not path.exists():
        sys.exit("缺少 .env.local，请按文件里的说明填写 TME_APP_SECRET")
    cfg = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        cfg[key.strip()] = value.strip()
    for key in ("TME_DOMAIN", "TME_APP_ID", "TME_APP_SECRET"):
        if not cfg.get(key):
            sys.exit(f".env.local 里的 {key} 还没填")
    return cfg


def sign(path, headers, secret, body):
    """按文档 OpenApiSignUtilV2 实现：四个 md5 字节数组依次拼接后再取 md5。"""
    parts = "".join(f"{k}:{headers[k]};" for k in sorted(SIGN_KEYS)
                    if headers.get(k))
    def md5(data):
        return hashlib.md5(data.encode("utf-8")).digest()
    return hashlib.md5(md5(parts) + md5(body) + md5(path) + md5(secret)).hexdigest()


def post(domain, path, body, headers=None, timeout=30):
    request = urllib.request.Request(domain + path, data=body.encode("utf-8"), method="POST")
    request.add_header("Content-Type", "application/json")
    request.add_header("User-Agent", UA)
    for key, value in (headers or {}).items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", "replace")
    except Exception as error:  # DNS, TLS, timeout
        return 0, f"{type(error).__name__}: {error}"


def parse(response_text):
    try:
        return json.loads(response_text)
    except ValueError:
        return None


class Client:
    def __init__(self, cfg):
        self.domain = cfg["TME_DOMAIN"].rstrip("/")
        self.app_id = cfg["TME_APP_ID"]
        self.secret = cfg["TME_APP_SECRET"]
        self.token = None
        self.expire = 0

    def get_token(self):
        body = json.dumps({"appId": self.app_id, "appSecret": self.secret},
                          ensure_ascii=False, separators=(",", ":"))
        status, text = post(self.domain, "/oauth2/token", body)
        data = parse(text) or {}
        token = (data.get("data") or {}).get("accessToken")
        print(f"[token] HTTP {status} code={data.get('code')} msg={data.get('msg')}")
        if not token:
            print(text[:800])
            sys.exit("拿不到 accessToken，后面的接口都调不了")
        self.token = token
        self.expire = int((data.get("data") or {}).get("expire") or 0)
        print(f"[token] 有效 {self.expire} 秒，前缀 {token[:12]}…")
        return token

    def call(self, path, payload, label):
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        headers = {
            "appId": self.app_id,
            "accessToken": self.token,
            "timestamp": datetime.now().strftime("%Y%m%d%H%M%S"),
            "signMethod": "md5",
            "traceId": uuid.uuid4().hex,
            "source": "APP",
        }
        headers["sign"] = sign(path, headers, self.secret, body)
        headers["signVersion"] = "v2"
        status, text = post(self.domain, path, body, headers)
        data = parse(text)
        if data is None:
            print(f"[{label}] HTTP {status} 非 JSON：{text[:300]}")
            return {"_http": status, "_raw": text[:2000]}
        code = data.get("code")
        print(f"[{label}] HTTP {status} code={code} msg={data.get('msg')}")
        time.sleep(0.35)
        return data


def http_headers(url, method="HEAD", extra=None, timeout=30):
    request = urllib.request.Request(url, method=method)
    request.add_header("User-Agent", UA)
    request.add_header("Origin", "http://127.0.0.1:8765")
    for key, value in (extra or {}).items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, dict(response.headers), b""
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), b""
    except Exception as error:
        return 0, {}, f"{type(error).__name__}: {error}".encode()


def range_check(url):
    status, headers, _ = http_headers(url, "GET", {"Range": "bytes=0-1023"})
    return {
        "status": status,
        "content_range": headers.get("Content-Range"),
        "accept_ranges": headers.get("Accept-Ranges"),
        "content_type": headers.get("Content-Type"),
        "content_length": headers.get("Content-Length"),
        "cors": headers.get("Access-Control-Allow-Origin"),
        "etag": headers.get("ETag"),
    }


def download(url, target, limit=30 * 1024 * 1024):
    digest = hashlib.sha256()
    size = 0
    request = urllib.request.Request(url)
    request.add_header("User-Agent", UA)
    with urllib.request.urlopen(request, timeout=90) as response, open(target, "wb") as handle:
        while True:
            chunk = response.read(256 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > limit:
                raise RuntimeError("文件超过 30 MB，停止下载")
            digest.update(chunk)
            handle.write(chunk)
    return size, digest.hexdigest()


# ---- MP3 结构：帧数、采样率、LAME 头里的编码延迟/padding --------------------

BITRATES = {
    (1, 3): [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    (2, 3): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    (2, 2): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    (2, 1): [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
}
SAMPLE_RATES = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}


def mp3_header(data, offset):
    if offset + 4 > len(data) or data[offset] != 0xFF or (data[offset + 1] & 0xE0) != 0xE0:
        return None
    version_bits = (data[offset + 1] >> 3) & 0x3
    layer_bits = (data[offset + 1] >> 1) & 0x3
    bitrate_index = (data[offset + 2] >> 4) & 0xF
    rate_index = (data[offset + 2] >> 2) & 0x3
    padding = (data[offset + 2] >> 1) & 0x1
    mode = (data[offset + 3] >> 6) & 0x3
    if version_bits == 1 or layer_bits == 0 or bitrate_index in (0, 15) or rate_index == 3:
        return None
    version = {3: 1, 2: 2, 0: 2}[version_bits]
    layer = {3: 1, 2: 2, 1: 3}[layer_bits]
    table = BITRATES.get((version, layer)) or BITRATES[(1, 3)]
    bitrate = table[bitrate_index] * 1000
    sample_rate = SAMPLE_RATES[version_bits][rate_index]
    if layer == 3:
        size = 144 * bitrate // sample_rate + padding
        side = (32 if mode != 3 else 17) if version == 1 else (17 if mode != 3 else 9)
    else:
        size = 144 * bitrate // sample_rate + padding
        side = 0
    return {"version": version, "layer": layer, "bitrate": bitrate,
            "sample_rate": sample_rate, "size": size, "side": side, "mode": mode}


def mp3_info(path):
    data = path.read_bytes()
    start = 0
    if data[:3] == b"ID3" and len(data) > 10:
        start = 10 + ((data[6] & 0x7F) << 21 | (data[7] & 0x7F) << 14
                      | (data[8] & 0x7F) << 7 | (data[9] & 0x7F))
    offset = start
    while offset + 4 <= len(data) and mp3_header(data, offset) is None:
        offset += 1
    header = mp3_header(data, offset)
    if not header:
        return {"error": "找不到 MP3 帧头"}
    frames, position, sizes = 0, offset, set()
    while position + 4 <= len(data):
        current = mp3_header(data, position)
        if not current:
            break
        frames += 1
        sizes.add(current["bitrate"])
        position += current["size"]
    first = data[offset:offset + header["size"]]
    info = {
        "first_frame_offset": offset,
        "frames": frames,
        "sample_rate": header["sample_rate"],
        "bitrates": sorted(sizes),
        "duration": round(frames * 1152 / header["sample_rate"], 3),
        "lame": None,
    }
    tag_at = 4 + header["side"]
    if first[tag_at:tag_at + 4] in (b"Xing", b"Info"):
        flags = int.from_bytes(first[tag_at + 4:tag_at + 8], "big")
        cursor = tag_at + 8
        xing_frames = None
        if flags & 1:
            xing_frames = int.from_bytes(first[cursor:cursor + 4], "big")
            cursor += 4
        if flags & 2:
            cursor += 4
        if flags & 4:
            cursor += 100
        if flags & 8:
            cursor += 4
        encoder = first[cursor:cursor + 9]
        if cursor + 24 <= len(first):
            delay = first[cursor + 21] << 4 | first[cursor + 22] >> 4
            padding = (first[cursor + 22] & 0x0F) << 8 | first[cursor + 23]
            info["lame"] = {"encoder": encoder.decode("latin-1", "replace"),
                            "xing_frames": xing_frames,
                            "delay": delay, "padding": padding}
    return info


# ---- 主流程 -----------------------------------------------------------------

def main():
    only_token = "--token" in sys.argv
    cfg = load_env()
    OUT.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    report = {"when": datetime.now().isoformat(timespec="seconds"),
              "domain": cfg["TME_DOMAIN"], "appId": cfg["TME_APP_ID"],
              "identityId": cfg.get("TME_IDENTITY_ID", "beatlab-local-test")}
    client = Client(cfg)
    client.get_token()
    if only_token:
        save(report, stamp)
        return

    # 1. 曲库同步（游标翻页）
    songs, cursor, pages = [], "", 0
    while pages < 5:
        data = client.call("/mcrc-sas/yinsuda/getSongList",
                           {"queryInfo": cursor, "limit": 200}, "曲库同步")
        if data.get("code") != 0:
            report["songListError"] = data
            break
        body = data.get("data") or {}
        songs.extend(body.get("songList") or [])
        pages += 1
        cursor = body.get("nextQueryInfo") or "END"
        if cursor == "END":
            break
    report["catalogCount"] = len(songs)
    report["catalogSample"] = [{k: song.get(k) for k in
                                ("songId", "songName", "status", "duration",
                                 "grantStartTime", "grantedAreaCodes", "copyrightList")}
                               for song in songs[:5]]
    print(f"[曲库同步] 共 {len(songs)} 首（翻了 {pages} 页）")

    # 2. 歌单列表与详情
    page = client.call("/mcrc-sas/yinsuda/querySongListPage",
                       {"offset": 0, "length": 50}, "歌单列表")
    playlists = ((page.get("data") or {}).get("list") or []) if page.get("code") == 0 else []
    report["playlists"] = [{k: item.get(k) for k in ("code", "title", "status")}
                           for item in playlists]
    print(f"[歌单列表] {len(playlists)} 个")
    if playlists:
        first = next((item for item in playlists if item.get("status") == 1), playlists[0])
        detail = client.call("/mcrc-sas/yinsuda/querySongListDetail",
                             {"code": first.get("code")}, "歌单详情")
        body = (detail.get("data") or {}) if detail.get("code") == 0 else {}
        items = body.get("songList") or []
        report["playlistDetail"] = {"code": first.get("code"), "title": body.get("title"),
                                    "count": len(items),
                                    "songIds": [item.get("songId") for item in items[:20]]}
        print(f"[歌单详情] {body.get('title')}：{len(items)} 首")
        known = {song.get("songId") for song in songs}
        songs.extend({"songId": item.get("songId")} for item in items
                     if item.get("songId") not in known)

    # 3. 批量歌曲信息（最多 100 个 ID）
    ids = [song.get("songId") for song in songs if song.get("songId")][:100]
    if ids:
        info = client.call("/mcrc-sas/yinsuda/getSongInfo",
                           {"songIdListStr": ",".join(ids)}, "歌曲信息")
        if info.get("code") == 0:
            listed = ((info.get("data") or {}).get("songList") or [])
            report["songInfoCount"] = len(listed)
            merged = {song.get("songId"): song for song in songs}
            for song in listed:
                merged[song.get("songId")] = {**merged.get(song.get("songId"), {}), **song}
            songs = list(merged.values())
            print(f"[歌曲信息] {len(listed)} 首")

    # 4. 播放地址：同一首取两次，比对文件是否一致
    candidates = [song for song in songs
                  if song.get("status") == 1 and song.get("copyrightList")]
    report["usableSongs"] = len(candidates)
    print(f"[可播候选] {len(candidates)} 首（status=1 且有版权条目）")
    checks = []
    for song in candidates[:2]:
        first = client.call("/mcrc-sas/yinsuda/getSongUrl",
                            {"songId": song["songId"],
                             "identityId": report["identityId"]}, "播放地址 1")
        time.sleep(1.0)
        second = client.call("/mcrc-sas/yinsuda/getSongUrl",
                             {"songId": song["songId"],
                              "identityId": report["identityId"]}, "播放地址 2")
        entry = {"songId": song["songId"], "name": song.get("songName")}
        if first.get("code") == 0 and second.get("code") == 0:
            a = ((first.get("data") or {}).get("mediaList") or [])
            b = ((second.get("data") or {}).get("mediaList") or [])
            entry["mediaTypes"] = [item.get("fileType") for item in a]
            by_type = {item.get("fileType"): item for item in a}
            by_type_b = {item.get("fileType"): item for item in b}
            entry["sameUrlTwice"] = {kind: by_type[kind].get("url") == by_type_b.get(kind, {}).get("url")
                                     for kind in by_type}
            entry["expire"] = {kind: by_type[kind].get("expire") for kind in by_type}
            media = by_type.get("128kmp3") or next(iter(by_type.values()), None)
            if media and media.get("url"):
                url = media["url"]
                entry["range"] = range_check(url)
                target = OUT / f"{song['songId']}.mp3"
                try:
                    size, sha = download(url, target)
                    entry["download"] = {"bytes": size, "sha256": sha}
                    entry["mp3"] = mp3_info(target)
                except Exception as error:
                    entry["download"] = {"error": f"{type(error).__name__}: {error}"}
        else:
            entry["error"] = {"first": first.get("code"), "second": second.get("code")}
        checks.append(entry)
    report["playUrlChecks"] = checks

    save(report, stamp)


def save(report, stamp):
    path = OUT / f"report-{stamp}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n报告：{path}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
