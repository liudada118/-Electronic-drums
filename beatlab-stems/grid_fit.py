"""Fit a beat grid to a separated song and show how well it holds along the recording.

Usage: python grid_fit.py <name> <bpm> [window_beats]
Reads output/htdemucs/<name>/onsets.npz (written by analyze_beats.py). Prints:
  - the phase of the beat grid (where beat 0 falls, in seconds), from the whole song;
  - per window of `window_beats` beats (default 32): how far the onsets sit from the grid (ms),
    so a drift (wrong BPM) shows as a slope and a tempo change as a step;
  - how strong kick and snare are on each beat of a 4-beat bar for the four possible bar starts,
    to tell which beat is beat 1 (kick on 1 and 3, snare on 2 and 4 in most pop songs);
  - where the drums start and stop.
"""
import sys
import numpy as np


def circular_offset(times, strength, period, phase, half):
    """Strength-weighted mean distance of the onsets from the nearest grid line within +/-half s."""
    offset = ((times - phase + period / 2) % period) - period / 2
    near = np.abs(offset) < half
    weight = strength[near]
    if weight.sum() <= 0:
        return None, 0.0
    return float(np.average(offset[near], weights=weight)), float(weight.sum())


def main():
    name, bpm = sys.argv[1], float(sys.argv[2])
    window = int(sys.argv[3]) if len(sys.argv) > 3 else 32
    data = np.load(f'output/htdemucs/{name}/onsets.npz')
    times = data['times']
    kick, snare = data['kick'], data['snare'] + data['crack']
    total = data['kick'] + data['snare'] + data['crack'] + data['cymbal']
    period = 60 / bpm

    # Whole-song phase: fold, take the strongest bin, then refine with a weighted mean around it.
    bins = 96
    position = (times % period) / period
    histogram = np.bincount((position * bins).astype(int) % bins, weights=total, minlength=bins)
    smooth = histogram + 0.5 * (np.roll(histogram, 1) + np.roll(histogram, -1))
    phase = int(np.argmax(smooth)) / bins * period
    for _ in range(3):
        shift, _ = circular_offset(times, total, period, phase, 0.04)
        if shift is None:
            break
        phase += shift
    phase %= period
    print(f'{name}: {bpm} BPM, beat period {period * 1000:.3f} ms, grid phase {phase:.4f} s')

    # Where the drums play: a beat counts as active when its onsets are above a quiet floor.
    level = np.convolve(total, np.ones(40) / 40, mode='same')
    floor = np.percentile(level, 99) * 0.08
    active = times[level > floor]
    first, last = (float(active[0]), float(active[-1])) if len(active) else (0.0, 0.0)
    print(f'drum activity from {first:.2f} s to {last:.2f} s')

    print(f'\nper {window} beats: mean onset offset from the grid (ms) and onset weight')
    start = phase
    while start < times[-1]:
        end = start + window * period
        inside = (times >= start - period / 2) & (times < end - period / 2)
        offset, weight = circular_offset(times[inside], total[inside], period, phase, 0.04)
        beat = int(round((start - phase) / period))
        text = '   —' if offset is None else f'{offset * 1000:+7.2f}'
        print(f'  beats {beat:4d}-{beat + window - 1:4d}  {start:7.2f}s  {text}  weight {weight:7.1f}')
        start = end

    # Which beat of the bar is beat 1: strength on each beat for the four possible bar starts.
    beats = np.arange(int((times[-1] - phase) / period) + 1) * period + phase

    def strength_at(curve, at):
        index = np.searchsorted(times, at)
        a, e = max(0, index - 6), min(len(curve), index + 9)    # -30 ms .. +45 ms
        return float(curve[a:e].max()) if e > a else 0.0
    k = np.array([strength_at(kick, at) for at in beats])
    s = np.array([strength_at(snare, at) for at in beats])
    print('\nkick / snare strength by beat of the bar, for each choice of where bar 1 starts')
    for start_beat in range(4):
        index = (np.arange(len(beats)) - start_beat) % 4
        kicks = [k[index == b].mean() for b in range(4)]
        snares = [s[index == b].mean() for b in range(4)]
        score = kicks[0] + kicks[2] - kicks[1] - kicks[3] + snares[1] + snares[3] - snares[0] - snares[2]
        print(f'  bar starts on beat {start_beat} ({phase + start_beat * period:.4f} s):'
              f'  kick {" ".join(f"{v:.2f}" for v in kicks)}   snare {" ".join(f"{v:.2f}" for v in snares)}'
              f'   score {score:+.3f}')


if __name__ == '__main__':
    main()
