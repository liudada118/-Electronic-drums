"""Beat grid and drum onsets of a separated song.

Usage: python analyze_beats.py <name> [bpm_low bpm_high]
Reads output/htdemucs/<name>/drums.wav and no_drums.wav, prints the tempo that fits the whole
recording, how far the beat drifts from that grid along the song, and where kick / snare / cymbal
onsets fall inside the bar. Saves the band onset curves to output/htdemucs/<name>/onsets.npz.
"""
import sys
import numpy as np
import soundfile as sf

FPS = 200          # onset curve frames per second (5 ms)
WINDOW = 1024


def band_onsets(mono, sr):
    hop = sr // FPS
    frames = 1 + (len(mono) - WINDOW) // hop
    window = np.hanning(WINDOW).astype(np.float32)
    freqs = np.fft.rfftfreq(WINDOW, 1 / sr)
    bands = {'kick': (30, 120), 'snare': (180, 450), 'crack': (1500, 5000), 'cymbal': (7000, 16000)}
    masks = {name: (freqs >= lo) & (freqs < hi) for name, (lo, hi) in bands.items()}
    energy = {name: np.zeros(frames, dtype=np.float64) for name in bands}
    step = 4000
    for start in range(0, frames, step):
        count = min(step, frames - start)
        index = (np.arange(count)[:, None] + start) * hop + np.arange(WINDOW)[None, :]
        power = np.abs(np.fft.rfft(mono[index] * window, axis=1)) ** 2
        for name, mask in masks.items():
            energy[name][start:start + count] = power[:, mask].sum(axis=1)
    onsets = {}
    for name, e in energy.items():
        level = np.log1p(e / (np.percentile(e, 95) + 1e-12) * 100)
        onsets[name] = np.maximum(np.diff(level, prepend=level[0]), 0)
    # time of frame i: centre of its window
    times = (np.arange(frames) * hop + WINDOW / 2) / sr
    return times, onsets, energy


def fold_score(times, strength, period, bins=48):
    phase = (times % period) / period
    hist = np.bincount((phase * bins).astype(int) % bins, weights=strength, minlength=bins)
    # smooth over neighbouring bins so that a peak split across two bins is not penalised
    smooth = hist + 0.5 * (np.roll(hist, 1) + np.roll(hist, -1))
    best = int(np.argmax(smooth))
    return smooth[best] / (strength.sum() + 1e-12), best / bins * period


def refine_phase(times, strength, period, around, half=0.03):
    """Weighted circular mean of the onsets within +/-half seconds of the grid at `around`."""
    offset = ((times - around + period / 2) % period) - period / 2
    near = np.abs(offset) < half
    if strength[near].sum() <= 0:
        return around, 0.0
    return around + float(np.average(offset[near], weights=strength[near])), float(strength[near].sum())


def main():
    name = sys.argv[1]
    low = float(sys.argv[2]) if len(sys.argv) > 2 else 55.0
    high = float(sys.argv[3]) if len(sys.argv) > 3 else 190.0
    base = f'output/htdemucs/{name}'
    drums, sr = sf.read(f'{base}/drums.wav', dtype='float32')
    mono = drums.mean(axis=1)
    print(f'drums.wav: {len(mono) / sr:.3f} s at {sr} Hz')
    times, onsets, energy = band_onsets(mono, sr)
    total = onsets['kick'] + onsets['snare'] + onsets['crack'] + onsets['cymbal']
    np.savez_compressed(f'{base}/onsets.npz', times=times, **onsets)

    # coarse: eighth-note period fits best when the beat is right
    print('\ncoarse tempo search (fit of the whole recording to one beat period):')
    coarse = []
    for bpm in np.arange(low, high, 0.05):
        score, _ = fold_score(times, total, 60 / bpm)
        coarse.append((score, bpm))
    coarse.sort(reverse=True)
    shown = []
    for score, bpm in coarse:
        if all(abs(bpm - other) > 1.5 for other in shown):
            shown.append(bpm)
            print(f'  {bpm:7.2f} BPM  score {score:.4f}')
        if len(shown) == 6:
            break

    for centre in shown[:3]:
        best = max(((fold_score(times, total, 60 / bpm, bins=96)[0], bpm)
                    for bpm in np.arange(centre - 0.3, centre + 0.3, 0.0005)), key=lambda item: item[0])
        print(f'  refined near {centre:.2f}: {best[1]:.4f} BPM (score {best[0]:.4f})')


if __name__ == '__main__':
    main()
