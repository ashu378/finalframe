"""Make original stereo music and sync cues for the speaking-film demonstration shots."""

from pathlib import Path
import sys
import numpy as np
import soundfile as sf

ROOT = Path(sys.argv[1])
RATE = 48000
LENGTH = 20
rng = np.random.default_rng(827)
tracks = (
    "drum-pocket",
    "loud-soft",
    "loop-point",
    "sound-map",
    "one-hand",
    "open-door",
    "last-ferry",
)
out = ROOT / "sound"
out.mkdir(exist_ok=True)

for title in tracks:
    signal = np.zeros((RATE * LENGTH, 2))

    def add(start, tone, gain, pan=0):
        index = round(start * RATE)
        length = min(len(tone), len(signal) - index)
        if index < 0 or length <= 0:
            return
        angle = (pan + 1) * np.pi / 4
        signal[index : index + length] += (
            gain * tone[:length, None] * np.array([np.cos(angle), np.sin(angle)])
        )

    def pluck(start, hz, length, gain, pan=0, decay=4):
        t = np.arange(round(RATE * length)) / RATE
        envelope = (
            np.minimum(1, t / 0.008)
            * np.exp(-decay * t)
            * np.minimum(1, (length - t) / 0.026)
        )
        add(
            start,
            (np.sin(t * hz * 2 * np.pi) + 0.23 * np.sin(t * hz * 4 * np.pi)) * envelope,
            gain,
            pan,
        )

    def tick(start, gain, pan, tail=0.065):
        t = np.arange(int(RATE * tail)) / RATE
        noise = rng.normal(0, 1, len(t))
        add(start, 0.3 * np.diff(noise, prepend=0) * np.exp(-t * 8 / tail), gain, pan)

    if title in ("drum-pocket", "loud-soft", "loop-point"):
        for step in range(33):
            sec = 0.6 * step
            if title == "loud-soft" and 7.7 < sec < 10.4:
                pass
            elif step % 2 == 0:
                t = np.arange(int(0.29 * RATE)) / RATE
                add(
                    sec,
                    np.sin(2 * np.pi * (45 * t + 1.6 * (1 - np.exp(-t * 46))))
                    * np.exp(-t * 15),
                    0.17,
                )
                pluck(
                    sec + 0.01, (73.42, 82.41, 98, 65.41)[(step // 4) % 4], 0.45, 0.085
                )
            if step % 2 == 1:
                tick(
                    sec + (0.045 if title == "drum-pocket" else 0.013), 0.16, 0.16, 0.13
                )
            tick(sec + 0.3, 0.11, -0.34)
            if title != "drum-pocket" and step % 2 == 0:
                pluck(
                    sec + 0.15,
                    (293.66, 329.63, 392, 261.63)[(step // 2) % 4],
                    1.28,
                    0.067,
                    -0.27,
                    2.8,
                )
                pluck(
                    sec + 0.48,
                    (440, 493.88, 587.33, 392)[(step // 2) % 4],
                    1.55,
                    0.05,
                    0.42,
                    2.6,
                )
    elif title == "one-hand":
        tick(10.9, 0.45, 0, 0.095)
        pluck(10.91, 690, 0.07, 0.08, 0, 40)
    elif title == "open-door":
        for hz, amp in ((880, 0.11), (1455, 0.048), (2310, 0.022)):
            pluck(12.55, hz, 2.6, amp, 0.25, 2.1)
    elif title == "last-ferry":
        for start in (3.06, 3.29, 3.48):
            tick(start, 0.15, -0.30, 0.16)
            pluck(start, 627, 0.2, 0.062, -0.30, 17)
    elif title == "sound-map":
        t = np.arange(5 * RATE) / RATE
        rumble = (
            np.sin(2 * np.pi * 55 * t) + 0.4 * np.sin(2 * np.pi * 76 * t)
        ) * np.sin(np.pi * t / 5) ** 2
        add(3.7, rumble, 0.04, -0.78)
        hiss = rng.normal(0, 0.11, len(t)) * np.sin(np.pi * t / 5) ** 3
        add(6.1, hiss, 0.19, 0.81)
        add(
            6.1,
            np.sin(2 * np.pi * (1230 * t + 9 * t * t)) * np.sin(np.pi * t / 5) ** 4,
            0.018,
            0.81,
        )
    signal[-RATE // 3 :] *= np.linspace(1, 0, RATE // 3)[:, None]
    sf.write(out / (title + ".wav"), signal, RATE, subtype="PCM_16")
