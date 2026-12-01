"""Bar-by-bar picture of a separated song on a known beat grid.

Usage: python drum_tab.py <name> <start of bar 1 in seconds> <bar:bpm[:beats][,bar:bpm[:beats]...]>
  e.g. python drum_tab.py tianwailaiwu 0.82 1:68,23:67.7,33:68,46:68:2,47:67.7:4
  A row sets the tempo, and optionally the number of beats in a bar, from that bar on.
Reads output/htdemucs/<name>/drums.wav and no_drums.wav (both on the same timeline).
Prints, per beat of the bar, how much the harmony changes and how strong the bass enters (to check
beat 1), then one line per bar: a letter for each sixteenth saying what the drum track does there,
and how far the hits on the beats start from the grid, measured on the waveform.
"""
import sys
import numpy as np
import soundfile as sf


def stft_power(mono, sr, window, hop):
    frames = 1 + (len(mono) - window) // hop
    win = np.hanning(window).astype(np.float32)
    out = np.empty((frames, window // 2 + 1), dtype=np.float32)
    step = 2000
    for start in range(0, frames, step):
        count = min(step, frames - start)
        index = (np.arange(count)[:, None] + start) * hop + np.arange(window)[None, :]
        out[start:start + count] = np.abs(np.fft.rfft(mono[index] * win, axis=1)) ** 2
    return out


def bar_grid(first, segments, total):
    """Start time and number of beats of every bar (index 0 is bar 1) up to the end of the recording."""
    starts, counts, bar, at, beats = [], [], 1, first, 4
    while at < total:
        for from_bar, tempo, count in segments:
            if from_bar <= bar:
                bpm = tempo
                beats = count or beats
        starts.append(at)
        counts.append(beats)
        at += beats * 60 / bpm
        bar += 1
    starts.append(at)
    return np.array(starts), counts


def main():
    name, first = sys.argv[1], float(sys.argv[2])
    segments = []
    for part in sys.argv[3].split(','):
        fields = part.split(':')
        segments.append((int(fields[0]), float(fields[1]), int(fields[2]) if len(fields) > 2 else 0))
    segments.sort()
    regions = [tuple(int(v) for v in r.split('-')) for r in sys.argv[4].split(',')] if len(sys.argv) > 4 else []
    base = f'output/htdemucs/{name}'
    drums, sr = sf.read(f'{base}/drums.wav', dtype='float32')
    rest, _ = sf.read(f'{base}/no_drums.wav', dtype='float32')
    total = len(drums) / sr
    starts, counts = bar_grid(first, segments, total)
    bars = len(starts) - 1
    print(f'bar 1 starts at {first:.4f} s, tempo map {segments}, {bars} bars, last bar starts at {starts[-2]:.3f} s')
    slot = lambda bar, sixteenth: starts[bar] + (starts[bar + 1] - starts[bar]) * sixteenth / (4 * counts[bar])

    # ---- beat 1 check: harmony change and bass entry, per beat of the bar
    hop, window = 1024, 8192
    power = stft_power(rest.mean(axis=1), sr, window, hop)
    freqs = np.fft.rfftfreq(window, 1 / sr)
    keep = (freqs >= 65) & (freqs < 2000)
    pitch = np.round(12 * np.log2(freqs[keep] / 440.0)).astype(int) % 12
    chroma_frames = np.stack([power[:, keep][:, pitch == p].sum(axis=1) for p in range(12)], axis=1).astype(np.float64)
    bass_frames = power[:, (freqs >= 35) & (freqs < 160)].sum(axis=1)
    frame_time = (np.arange(power.shape[0]) * hop + window / 2) / sr
    del power
    change, bass = np.zeros((bars, 4)), np.zeros((bars, 4))
    previous = None
    for bar in range(bars):
        for b in range(counts[bar]):
            a, e = slot(bar, 4 * b), slot(bar, 4 * b + 4)
            inside = (frame_time >= a) & (frame_time < e)
            if not inside.any():
                continue
            chroma = chroma_frames[inside].mean(axis=0)
            chroma /= np.linalg.norm(chroma) + 1e-12
            if previous is not None:
                change[bar, b] = 1 - float(chroma @ previous)
            previous = chroma
            span = (e - a) * 0.4
            after = (frame_time >= a) & (frame_time < a + span)
            before = (frame_time >= a - span) & (frame_time < a)
            if after.any() and before.any():
                bass[bar, b] = max(0.0, np.log1p(bass_frames[after].mean()) - np.log1p(bass_frames[before].mean()))
    for low, high in regions or [(1, bars)]:
        rows = [bar for bar in range(low - 1, min(high, bars)) if counts[bar] == 4]
        print(f'\nbars {low}-{high}, per beat of the bar:   harmony change   bass entry')
        for b in range(4):
            print(f'  beat {b + 1}:  {change[rows, b].mean():.4f}   {bass[rows, b].mean():.4f}')

    # ---- drum tab: sixteenth slots
    mono = drums.mean(axis=1)
    dh, dw = 220, 1024                       # 5 ms hop
    dp = stft_power(mono, sr, dw, dh)
    dfreq = np.fft.rfftfreq(dw, 1 / sr)
    dtime = (np.arange(dp.shape[0]) * dh + dw / 2) / sr

    def level(lo, hi):
        e = dp[:, (dfreq >= lo) & (dfreq < hi)].sum(axis=1).astype(np.float64)
        return np.log1p(e / (np.percentile(e, 99) + 1e-12) * 50)
    curves = [level(35, 110), level(150, 450), level(2000, 7000), level(8000, 16000)]

    def rise(curve, at):
        """How much the band rises at `at`: peak just after against the level just before."""
        after = (dtime >= at - 0.03) & (dtime < at + 0.045)
        before = (dtime >= at - 0.10) & (dtime < at - 0.04)
        if not after.any() or not before.any():
            return 0.0
        return float(curve[after].max() - np.median(curve[before]))

    r = np.array([[[rise(curve, slot(bar, s)) if s < 4 * counts[bar] else 0.0 for curve in curves]
                   for s in range(16)] for bar in range(bars)])
    np.save(f'{base}/slots.npy', r)
    n = r / (np.percentile(r.reshape(-1, 4), 97, axis=0) + 1e-9)

    def letter(v):
        lo_, mid_, hi_, top_ = v
        if lo_ > 0.45 and hi_ > 0.45:
            return 'B'            # low and high together: kick with snare / crash, or a tom
        if lo_ > 0.45:
            return 'K'
        if hi_ > 0.45 or mid_ > 0.6:
            return 'S'
        if lo_ > 0.25:
            return 'k'
        if hi_ > 0.25:
            return 's'
        if top_ > 0.35:
            return 'h'
        return '.'

    # ---- where a hit starts on the waveform, against the grid
    envelope = np.abs(mono)
    loud = np.percentile(envelope, 99.9)

    def onset(at):
        a, e = int((at - 0.05) * sr), int((at + 0.05) * sr)
        if a < 0 or e > len(envelope):
            return None
        piece = envelope[a:e]
        # 1 ms running maximum, so that a single zero crossing does not count as silence
        width = sr // 1000
        padded = np.concatenate([np.zeros(width - 1, dtype=piece.dtype), piece])
        smooth = np.max(np.lib.stride_tricks.sliding_window_view(padded, width), axis=1)
        peak = smooth.max()
        if peak < 0.2 * loud:
            return None
        before = smooth[:int(0.02 * sr)].max()
        if before > 0.5 * peak:
            return None           # something is already sounding: no clean start to measure
        index = int(np.argmax(smooth >= 0.25 * peak))
        return (a + index) / sr - at

    rms_frames = dp.sum(axis=1)
    print('\nbar  start    1...2...3...4...   level   cymbal  | hit start minus grid on beats 1 2 3 4 [ms]')
    for bar in range(bars):
        cells = ''.join(letter(n[bar, i]) if i < 4 * counts[bar] else ' ' for i in range(16))
        inside = (dtime >= starts[bar]) & (dtime < starts[bar + 1])
        loudness = 10 * np.log10(rms_frames[inside].mean() + 1e-12) if inside.any() else -99
        offsets = [onset(slot(bar, 4 * b)) for b in range(counts[bar])]
        text = ' '.join('  .  ' if o is None else f'{o * 1000:+5.1f}' for o in offsets)
        print(f'{bar + 1:3d}  {starts[bar]:7.3f}  {cells}  {loudness:5.1f}  {np.mean(n[bar, :, 3]):5.2f}  | {text}')


if __name__ == '__main__':
    main()
