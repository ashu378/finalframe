"""Build 20-second mono dialogue beds and frame-edit timings with stock English Kokoro voices."""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

parser = argparse.ArgumentParser()
parser.add_argument("work", type=Path)
parser.add_argument("model", type=Path)
parser.add_argument("voices", type=Path)
args = parser.parse_args()
folder = Path(__file__).resolve().parent
voice_dir = args.work / "voice"
voice_dir.mkdir(parents=True, exist_ok=True)
kokoro = Kokoro(str(args.model), str(args.voices))
ffmpeg = os.environ.get("FFMPEG", "ffmpeg")
turns = json.loads((folder / "dialogue.json").read_text())
edits = {}
with tempfile.TemporaryDirectory() as temporary:
    take = Path(temporary) / "take.wav"
    for slug, title, kind, cast, voice, script in json.loads(
        (folder / "scripts.json").read_text()
    ):
        dialogue = slug in turns
        cast_lines = turns[slug] if dialogue else [(cast, voice, script)]
        chunks = []
        for actor, stock, line in cast_lines:
            samples, rate = kokoro.create(
                line,
                voice=stock,
                speed=1 if dialogue else 1.02,
                lang="en-gb" if stock.startswith("b") else "en-us",
            )
            audible = np.flatnonzero(abs(samples) > (0.005 if dialogue else 0.006))
            if not audible.size:
                raise ValueError(f"Empty take for {slug}")
            before, after = (
                (1700, 2200) if dialogue else (int(rate * 0.07), int(rate * 0.15))
            )
            chunks.append(
                (actor, samples[max(0, audible[0] - before) : audible[-1] + after])
            )
        tempo = sum(len(a) for _, a in chunks) / (rate * (19.15 if dialogue else 19.35))
        track = np.zeros(320000, np.float32)
        offset = 1900 if dialogue else 3520
        edit = []
        for actor, samples in chunks:
            sf.write(take, samples, rate)
            output = subprocess.check_output(
                [
                    ffmpeg,
                    "-v",
                    "error",
                    "-i",
                    str(take),
                    "-af",
                    f"atempo={tempo:.6f}",
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-f",
                    "f32le",
                    "-",
                ]
            )
            fitted = np.frombuffer(output, dtype="<f4")
            end = min(len(track), offset + len(fitted))
            track[offset:end] = fitted[: end - offset]
            edit.append([actor, offset / 16000, end / 16000])
            offset = end + 1800
        sf.write(voice_dir / (slug + ".wav"), track, 16000)
        if dialogue:
            edits[slug] = edit
(args.work / "dialogue-cuts.json").write_text(json.dumps(edits, indent=2) + "\n")
