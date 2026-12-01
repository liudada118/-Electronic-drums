"""Timing of the demonstration drum hits against the recording, from a run of measure.cjs.

    python tests/e2e/sync/analyse.py <outDir> <tag>

For every drum hit the app scheduled it finds the instant the drum sound starts in the recorded drum stream
and asks which position of the recording is in the audio graph at that instant.

At normal speed the music stream is the source, sample for sample, so the position is found exactly by
correlating one second of the stream with the source; it is tracked forward from hit to hit (the song only
plays forward), so repeated passages cannot be confused. The error of a hit is that position minus its cue.

At other speeds the browser stretches the audio and the waveform no longer matches; there, strong isolated
attacks of the source are located in the stream instead and compared with where the app believes they are.

Needs numpy and scipy.
"""
import json
import sys

import numpy as np
from scipy import signal as sg

run_dir, tag = sys.argv[1].rstrip('/\\'), sys.argv[2]
meta = json.load(open(run_dir + '/' + tag + '.json', encoding='utf-8'))
rate = float(meta['speed'])
fs = int(meta['sampleRate'])
drums = np.fromfile(run_dir + '/' + tag + '.drums.f32', dtype='<f4').astype(np.float64)
music = np.fromfile(run_dir + '/' + tag + '.music.f32', dtype='<f4').astype(np.float64)
source = np.fromfile(run_dir + '/' + tag + '.source.f32', dtype='<f4').astype(np.float64)
divisor = int(np.gcd(fs, meta['sourceRate']))
source = sg.resample_poly(source, fs // divisor, meta['sourceRate'] // divisor)      # same rate as the streams
drum_start = meta['streams']['drums']['first']
music_start = meta['streams']['music']['first']
hits = sorted(meta['hits'], key=lambda hit: hit['at'])
cues = {}
for note in meta['notes']:
    cues.setdefault(note['pad'], []).append(note['time'])
cues = {pad: np.array(times) for pad, times in cues.items()}
print('%s | speed %s | context %d Hz | music through the audio graph: %s | page problems: %s' % (tag, rate, fs, meta['graph'], meta['problems']))

# The app subtracts this much for the drum bus compressor (BeatAudio.outputDelay); a drum sound is expected
# to start that long after its scheduled time.
OUTPUT_DELAY = 0.006


def drum_onsets():
    """For each scheduled hit: the stream frame at which its sound rises out of what was sounding before."""
    level = np.abs(drums)
    found = []
    for hit in hits:
        frame = int(round(hit['at'] * fs)) - drum_start
        low, high = frame - int(0.004 * fs), frame + int(0.03 * fs)
        if low < int(0.02 * fs) or high > len(drums):
            continue
        before = level[low - int(0.015 * fs):low].max()
        above = np.flatnonzero(level[low:high] > max(2e-4, before * 4))
        if len(above):
            found.append((hit, drum_start + low + int(above[0])))
    return found


onsets = drum_onsets()
delays = np.array([(frame / fs - hit['at']) * 1000 for hit, frame in onsets])
print('  hits scheduled %d, drum onsets found %d; a drum sound starts %.2f ms after its scheduled time (median; app assumes %.1f)' % (
    len(hits), len(onsets), np.median(delays), OUTPUT_DELAY * 1000))

if abs(rate - 1) < 1e-9:
    BLOCK = fs      # one second: long enough to be unambiguous in strummed, repetitive music

    def locate(frame_end, low_s, high_s):
        """Recording position (s) of stream frame `frame_end`, searched between low_s and high_s."""
        start = frame_end - BLOCK - music_start
        if start < 0 or start + BLOCK > len(music):
            return None
        block = music[start:start + BLOCK]
        if np.sqrt(np.mean(block ** 2)) < 3e-4:
            return None
        a, b = max(0, int(round(low_s * fs)) - BLOCK), min(len(source), int(round(high_s * fs)))
        if b - a < BLOCK + 4:
            return None
        cc = sg.correlate(source[a:b], block, mode='valid')
        k = int(np.argmax(cc))
        if cc[k] / (np.linalg.norm(block) * np.linalg.norm(source[a + k:a + k + BLOCK]) + 1e-12) < 0.92:
            return None
        shift = float(k)
        if 0 < k < len(cc) - 1:
            x, y, z = cc[k - 1], cc[k], cc[k + 1]
            shift = k + 0.5 * (x - z) / (x - 2 * y + z)
        return (a + shift + BLOCK) / fs

    rows, last_position, last_frame, lost = [], None, None, 0
    for hit, frame in onsets:
        if last_position is None:
            position = locate(frame, frame / fs - 1.5, frame / fs + 0.2)         # the song started near time 0
        else:
            elapsed = (frame - last_frame) / fs
            position = locate(frame, last_position + elapsed - 0.06, last_position + elapsed + 0.06)
            if position is None:                                                  # a pause lay in between
                position = locate(frame, last_position - 0.05, last_position + elapsed + 0.06)
        if position is None:
            lost += 1
            continue
        last_position, last_frame = position, frame
        times = cues[hit['pad']]
        cue = times[int(np.argmin(np.abs(times - position)))]
        rows.append((frame / fs, cue, (position - cue) * 1000))
    table = np.array(rows)
    error = table[:, 2]
    print('  measured %d hits (%d could not be located, e.g. during silence)' % (len(table), lost))
    print('  drum sound versus its beat of the recording: mean %+.3f ms, std %.3f, worst %+.3f; within 1 ms: %d of %d' % (
        error.mean(), error.std(), error[np.argmax(np.abs(error))], int(np.sum(np.abs(error) <= 1)), len(error)))
    # A pause shows as wall time advancing much more than the cue time.
    breaks = np.flatnonzero(np.diff(table[:, 0]) - np.diff(table[:, 1]) > 0.4)
    bounds = [0] + [int(i) + 1 for i in breaks] + [len(table)]
    for a, b in zip(bounds[:-1], bounds[1:]):
        part = error[a:b]
        print('    cues %.1f-%.1f s (n=%d): mean %+.3f ms, std %.3f, worst %+.3f' % (
            table[a, 1], table[b - 1, 1], b - a, part.mean(), part.std(), part[np.argmax(np.abs(part))]))
else:
    def attacks(x):
        """Times of the steepest rises of the 1.5-9 kHz envelope (0.25 ms resolution) and their strengths."""
        sos = sg.butter(4, [1500, 9000], btype='band', fs=fs, output='sos')
        y = np.abs(sg.sosfiltfilt(sos, x))
        window = sg.windows.hann(int(fs * 0.004) | 1)
        envelope = sg.fftconvolve(y, window / window.sum(), mode='same')
        hop = max(1, int(round(fs * 0.00025)))
        rise = np.diff(envelope[::hop], prepend=envelope[0])
        rise[rise < 0] = 0
        index, _ = sg.find_peaks(rise, height=0.25 * np.percentile(rise, 99.9), distance=int(0.05 * fs / hop))
        index = index[(index > 0) & (index < len(rise) - 1)]
        a, b, c = rise[index - 1], rise[index], rise[index + 1]
        bend = a - 2 * b + c
        offset = np.clip(0.5 * (a - c) / np.where(np.abs(bend) > 1e-18, bend, 1), -0.5, 0.5)
        return (index + offset) * hop / fs, b

    # Where the app believes a recording position T enters the graph: T / rate + belief. The belief follows
    # from the hits it scheduled: hit time + compressor delay - cue / rate.
    used, belief = set(), []
    for note in meta['notes']:
        candidates = [k for k in range(len(hits)) if k not in used and hits[k]['pad'] == note['pad']]
        if not candidates:
            break
        used.add(candidates[0])
        belief.append(hits[candidates[0]]['at'] + OUTPUT_DELAY - note['time'] / rate)
    belief = float(np.median(belief))
    source_times, source_strength = attacks(source)
    stream_times, _ = attacks(music)
    stream_times = stream_times + music_start / fs
    end = (music_start + len(music)) / fs - 0.3
    errors = []
    for i in np.flatnonzero(source_strength > np.percentile(source_strength, 60)):
        t = source_times[i]
        if t < 1 or np.sum(np.abs(source_times - t) < 0.09) > 1:       # not isolated
            continue
        expected = t / rate + belief
        if expected > end:
            break
        near = np.flatnonzero(np.abs(stream_times - expected) < 0.045)
        if len(near) == 1:
            errors.append((stream_times[near[0]] - expected) * 1000)
    errors = np.array(errors)
    if len(errors):
        print('  %d isolated attacks located; the recording is at its believed position %+.2f ms on average (median %+.2f, std %.2f, 5%%..95%%: %+.1f..%+.1f)' % (
            len(errors), errors.mean(), np.median(errors), errors.std(), np.percentile(errors, 5), np.percentile(errors, 95)))
        print('  the mean is what the per-rate constant in sync-player.js corrects; the spread comes from the time stretch and cannot be removed')
    else:
        print('  no isolated attacks could be located')
