#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 TME 的 128k MP3 整理成 BEATLAB 跟练认识的布局。

TME 的文件是 ffmpeg 编码的：开头是一个 ID3v2 标签和一帧 Xing/Info 头（不带音频），
编码延迟写在 LAME 头里（实测 576）。BEATLAB 的暂停对齐（sync-player.js 的 realign）
假定文件是现有曲目的布局：没有 Info 头帧，用 iTunSMPB 声明 528 个采样的延迟。
这里把文件改成同样的布局，播放器不用改：

  1. 去掉原来的 ID3v2 标签和 Xing/Info 头帧，只留音频帧；
  2. 写入 ID3v2.2 的 iTunSMPB 备注，声明 528（与 encode_mp3.py 相同）；
  3. 音频帧原样保留，不重新编码。

浏览器按声明的 528 裁剪时间轴开头（现有曲目实测过的规则）。时间轴的末尾对到原曲
最后一个采样。

和分析用的时间轴的关系（2026-12-09 实测，不是推算）：demucs 解码原始 TME 文件时
没有按 LAME 头裁剪，输出与本文件“不裁剪的解码结果”逐样本对齐（互相关偏移 0）。
所以同一个瞬间，浏览器时间轴比 demucs 输出早 528 个采样（约 11.97 毫秒）：
谱面的时间 = demucs 里量到的时间 - 528 / 44100。换了解码工具要重新量。

用法：python -I prepare_track.py <in.mp3> <out.mp3>
输出一行 JSON：frames / sampleRate / declared / bytes / sha256 等
"""

import hashlib
import json
import sys
from pathlib import Path

BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
RATES = [44100, 48000, 32000, 0]
DECLARED = 528                # 现有曲目声明的延迟，sync-player.js 按它计算


def scan(data):
    """返回 (帧数, 采样率, 头帧序号或 None, 各帧起点/长度, ID3 之后的第一帧位置)。"""
    pos = 0
    if data[:3] == b"ID3":
        pos = 10 + ((data[6] & 0x7F) << 21 | (data[7] & 0x7F) << 14
                    | (data[8] & 0x7F) << 7 | (data[9] & 0x7F))
    frames, rate, tagged, spans = 0, 0, None, []
    while pos + 4 <= len(data):
        header = int.from_bytes(data[pos:pos + 4], "big")
        if (header >> 21) != 0x7FF or ((header >> 19) & 3) != 3 or ((header >> 17) & 3) != 1:
            break
        bitrate = BITRATES[(header >> 12) & 15] * 1000
        this_rate = RATES[(header >> 10) & 3]
        if not bitrate or not this_rate:
            break
        size = 144 * bitrate // this_rate + ((header >> 9) & 1)
        side = 17 if ((header >> 6) & 3) == 3 else 32
        if data[pos + 4 + side:pos + 8 + side] in (b"Xing", b"Info"):
            tagged = frames
        rate = rate or this_rate
        spans.append((pos, size))
        frames += 1
        pos += size
    return frames, rate, tagged, spans


def lame_info(data, spans, index):
    """从 Xing/Info 帧里读编码延迟和 padding。"""
    start, _ = spans[index]
    header = int.from_bytes(data[start:start + 4], "big")
    side = 17 if ((header >> 6) & 3) == 3 else 32
    tag_at = start + 4 + side
    if data[tag_at:tag_at + 4] not in (b"Xing", b"Info"):
        return None
    flags = int.from_bytes(data[tag_at + 4:tag_at + 8], "big")
    cursor = tag_at + 8
    if flags & 1:
        cursor += 4
    if flags & 2:
        cursor += 4
    if flags & 4:
        cursor += 100
    if flags & 8:
        cursor += 4
    if cursor + 24 > len(data):
        return None
    delay = data[cursor + 21] << 4 | data[cursor + 22] >> 4
    padding = (data[cursor + 22] & 0x0F) << 8 | data[cursor + 23]
    return {"delay": delay, "padding": padding,
            "encoder": data[cursor:cursor + 9].decode("latin-1", "replace")}


def gapless_tag(delay, padding, samples):
    text = " 00000000 %08X %08X %016X" % (delay, padding, samples) + " 00000000" * 8
    body = b"\x00eng" + b"iTunSMPB\x00" + text.encode("ascii") + b"\x00"
    frame = b"COM" + len(body).to_bytes(3, "big") + body
    size = len(frame)
    syncsafe = bytes([(size >> 21) & 0x7F, (size >> 14) & 0x7F, (size >> 7) & 0x7F, size & 0x7F])
    return b"ID3\x02\x00\x00" + syncsafe + frame


def main():
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    data = source.read_bytes()
    frames, rate, tagged, spans = scan(data)
    if not frames or not rate:
        sys.exit("找不到 MP3 帧")
    if tagged is None:
        sys.exit("这个文件没有 Xing/Info 头帧，已经是目标布局，直接用原文件即可")
    info = lame_info(data, spans, tagged)
    if not info:
        sys.exit("头帧里读不到 LAME 延迟信息")
    # 只留音频帧：去掉开头的 ID3v2、Xing/Info 头帧，以及最后一帧之后的字节（ID3v1 / APE 等）
    audio = b"".join(data[start:start + size] for index, (start, size) in enumerate(spans)
                     if index != tagged)
    frames -= 1
    total = frames * 1152
    decoder_delay = 529
    music = total - info["delay"] - info["padding"]        # 原曲的采样数
    first = info["delay"] + decoder_delay                  # 不裁剪的解码输出里，原曲从这里开始
    samples = first + music - DECLARED                     # 时间轴对到原曲最后一个采样
    padding = total - DECLARED - samples
    if padding < 0 or samples <= 0:
        sys.exit(f"延迟和 padding 不合理：{info}")
    output = gapless_tag(DECLARED, padding, samples) + audio
    target.write_bytes(output)
    check = scan(output)
    if check[0] != frames or check[2] is not None:
        sys.exit(f"整理后的文件扫描结果不对：{check[0]} 帧，头帧 {check[2]}")
    print(json.dumps({
        "frames": frames,
        "sampleRate": rate,
        "declared": DECLARED,
        "lameDelay": info["delay"],
        "lamePadding": info["padding"],
        "musicStartsAtRawSample": first,
        "playableSeconds": round(samples / rate, 3),
        "bytes": len(output),
        "sha256": hashlib.sha256(output).hexdigest(),
        "encoder": info["encoder"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
