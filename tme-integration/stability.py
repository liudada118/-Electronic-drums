#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""验证两件事：同一首歌两次取到的文件是否相同；双音轨 MKV 里装了什么。

只读，不调用上报接口。用法：
    python -I stability.py 0001UkFo2FqRC0 000duNEa3uzePf
"""

import hashlib
import json
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import probe  # 复用签名、配置和请求函数

OUT = probe.OUT


def fetch(url, timeout=120):
    request = urllib.request.Request(url)
    request.add_header("User-Agent", probe.UA)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read(), dict(response.headers)


def mkv_codecs(data):
    """MKV 的 TrackEntry 里每个音轨写一次 CodecID；统计出现次数即可看出有几条轨道。"""
    return {codec: data.count(codec.encode()) for codec in
            ("A_MPEG/L3", "A_AAC", "A_OPUS", "V_MPEG4/ISO/AVC")}


def main():
    cfg = probe.load_env()
    OUT.mkdir(exist_ok=True)
    client = probe.Client(cfg)
    client.get_token()
    ids = sys.argv[1:] or ["0001UkFo2FqRC0", "000duNEa3uzePf"]
    for song_id in ids:
        print(f"\n=== {song_id}")
        first = client.call("/mcrc-sas/yinsuda/getSongUrl",
                            {"songId": song_id, "identityId": cfg.get("TME_IDENTITY_ID", "beatlab-local-test")},
                            "地址 A")
        second = client.call("/mcrc-sas/yinsuda/getSongUrl",
                             {"songId": song_id, "identityId": cfg.get("TME_IDENTITY_ID", "beatlab-local-test")},
                             "地址 B")
        list_a = ((first.get("data") or {}).get("mediaList") or [])
        list_b = ((second.get("data") or {}).get("mediaList") or [])
        by_a = {item.get("fileType"): item for item in list_a}
        by_b = {item.get("fileType"): item for item in list_b}
        for kind, media in by_a.items():
            other = by_b.get(kind)
            if not media.get("url") or not other or not other.get("url"):
                continue
            path_a = media["url"].split("?", 1)[0]
            path_b = other["url"].split("?", 1)[0]
            blob_a, head_a = fetch(media["url"])
            time.sleep(0.5)
            blob_b, head_b = fetch(other["url"])
            same_bytes = hashlib.sha256(blob_a).digest() == hashlib.sha256(blob_b).digest()
            print(f"[{kind}] 同一路径={path_a == path_b} 同一文件={same_bytes} "
                  f"大小={len(blob_a)}/{len(blob_b)} ETag={head_a.get('ETag')}/{head_b.get('ETag')}")
            suffix = ".mkv" if "mkv" in kind else ".mp3"
            target = OUT / f"{song_id}-{kind.replace('/', '_')}{suffix}"
            target.write_bytes(blob_a)
            if "mkv" in kind:
                print(f"   MKV 魔数={blob_a[:4].hex()}（1a45dfa3 为 Matroska）"
                      f" 编码出现次数={json.dumps(mkv_codecs(blob_a))}")
        print("   报告时间:", datetime.now().isoformat(timespec="seconds"))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
