"""Encodes a 16-bit stereo WAV as the kind of MP3 the BEATLAB guided mode expects.

Usage: python encode_mp3.py <in.wav> <out.mp3> [kbps]

The app keeps drum cues aligned after a pause by counting MP3 frames (sync-player.js). Its rule was
measured on the two bundled songs, which are constant-bitrate 44.1 kHz files without a Xing/Info
frame and with an iTunes gapless note (ID3v2.2 comment "iTunSMPB") that declares 528 samples of
encoder delay. Chromium trims the start of the timeline by that amount, and the rule counts on it.
This writes the same layout, checks it, and reports the frame count for full-tracks-data.js and how
much later than in the WAV a moment of the music is on the browser's timeline.
"""
import sys
import numpy as np
import soundfile as sf
import lameenc

BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
RATES = [44100, 48000, 32000, 0]
DECLARED_DELAY = 528          # what the bundled files declare and sync-player.js assumes


def scan(data):
    """(frames, sample rate, index of a Xing/Info frame or None, bytes after the last frame, frame spans)."""
    pos = 0
    if data[:3] == b'ID3':
        pos = 10 + ((data[6] & 0x7f) << 21 | (data[7] & 0x7f) << 14 | (data[8] & 0x7f) << 7 | (data[9] & 0x7f))
    frames, rate, tagged, spans = 0, 0, None, []
    while pos + 4 <= len(data):
        h = int.from_bytes(data[pos:pos + 4], 'big')
        if (h >> 21) != 0x7ff or ((h >> 19) & 3) != 3 or ((h >> 17) & 3) != 1:
            break
        bitrate, this_rate = BITRATES[(h >> 12) & 15] * 1000, RATES[(h >> 10) & 3]
        if not bitrate or not this_rate:
            break
        size = 144 * bitrate // this_rate + ((h >> 9) & 1)
        side = 17 if ((h >> 6) & 3) == 3 else 32
        if data[pos + 4 + side:pos + 8 + side] in (b'Xing', b'Info'):
            tagged = frames
        rate = rate or this_rate
        spans.append((pos, size))
        frames += 1
        pos += size
    return frames, rate, tagged, len(data) - pos, spans


def gapless_tag(delay, padding, samples):
    """ID3v2.2 tag with one comment frame, laid out as iTunes writes it."""
    text = ' 00000000 %08X %08X %016X' % (delay, padding, samples) + ' 00000000' * 8
    body = b'\x00eng' + b'iTunSMPB\x00' + text.encode('ascii') + b'\x00'
    frame = b'COM' + len(body).to_bytes(3, 'big') + body
    size = len(frame)
    syncsafe = bytes([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f])
    return b'ID3\x02\x00\x00' + syncsafe + frame


def main():
    source, target = sys.argv[1], sys.argv[2]
    kbps = int(sys.argv[3]) if len(sys.argv) > 3 else 256
    pcm, rate = sf.read(source, dtype='int16')
    if rate != 44100 or pcm.ndim != 2 or pcm.shape[1] != 2:
        raise SystemExit(f'expected 44.1 kHz stereo, got {rate} Hz {pcm.shape}')
    encoder = lameenc.Encoder()
    encoder.set_bit_rate(kbps)
    encoder.set_in_sample_rate(rate)
    encoder.set_channels(2)
    encoder.set_quality(2)
    data = bytes(encoder.encode(pcm.tobytes())) + bytes(encoder.flush())
    frames, out_rate, tagged, trailing, spans = scan(data)
    if tagged is not None:
        # The header frame carries no audio; without it the file is plain frames from the first byte.
        start, size = spans[tagged]
        data = data[:start] + data[start + size:]
        print(f'removed the Xing/Info header frame (frame {tagged}, {size} bytes)')
        frames, out_rate, tagged, trailing, spans = scan(data)
    if tagged is not None or trailing or out_rate != 44100:
        raise SystemExit(f'unexpected layout: header frame {tagged}, {trailing} bytes after the last frame, {out_rate} Hz')

    # How many samples later the audio leaves a decoder that trims nothing (encoder plus decoder delay).
    with open(target, 'wb') as handle:
        handle.write(data)
    decoded, _ = sf.read(target, dtype='float32')
    reference = pcm[:, 0].astype(np.float32) / 32768
    a = reference[rate * 20:rate * 40]
    lag = max(range(0, 3000), key=lambda shift: float(np.dot(a, decoded[rate * 20 + shift:rate * 40 + shift, 0])))
    total = frames * 1152
    if len(decoded) != total or lag < DECLARED_DELAY:
        raise SystemExit(f'unexpected decode: {len(decoded)} samples for {frames} frames, lag {lag}')

    # The timeline starts DECLARED_DELAY samples into the decoded stream and ends where the WAV ends.
    padding = max(0, total - (lag + len(pcm)))
    samples = total - DECLARED_DELAY - padding
    data = gapless_tag(DECLARED_DELAY, padding, samples) + data
    with open(target, 'wb') as handle:
        handle.write(data)
    check = scan(data)
    if check[0] != frames or check[2] is not None or check[3]:
        raise SystemExit('the tagged file does not scan as expected')
    shift = lag - DECLARED_DELAY
    print(f'{target}: {len(data)} bytes, {kbps} kbps, {frames} frames, {out_rate} Hz')
    print(f'gapless note: delay {DECLARED_DELAY}, padding {padding}, {samples} samples ({samples / rate:.3f} s playable)')
    print(f'a moment at T seconds of the WAV is at T + {shift / rate:.5f} s ({shift} samples) on the browser timeline')


if __name__ == '__main__':
    main()
