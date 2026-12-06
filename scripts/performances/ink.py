"""Ink a moving two-performer comedy frame by frame; motion and timing come from the filmed takes."""

import argparse, os, subprocess
import cv2
import numpy as np
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("source", type=Path)
p.add_argument("output", type=Path)
args = p.parse_args()
cap = cv2.VideoCapture(str(args.source))
width, height = (
    int(cap.get(key)) for key in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT)
)
ffmpeg = os.environ.get("FFMPEG", "ffmpeg")
encoder = subprocess.Popen(
    [
        ffmpeg,
        "-v",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{width}x{height}",
        "-r",
        "25",
        "-i",
        "-",
        "-i",
        str(args.source),
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-crf",
        "17",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        str(args.output),
    ],
    stdin=subprocess.PIPE,
)
# Quantize luminance separately so every skin tone retains its own chroma.
while True:
    ok, frame = cap.read()
    if not ok:
        break
    flat = cv2.bilateralFilter(frame, 7, 47, 20)
    lab = cv2.cvtColor(flat, cv2.COLOR_BGR2LAB)
    lum = lab[:, :, 0].astype("float32")
    levels = np.clip(np.round(lum / 19) * 19, 0, 255)
    lab[:, :, 0] = (lum * 0.2 + levels * 0.8).astype("uint8")
    color = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR).astype("float32")
    edges = cv2.Canny(flat, 76, 128)
    ink = cv2.GaussianBlur(edges, (3, 3), 0.56).astype("float32") / 255
    color = color * (1 - 0.77 * ink[:, :, None]) + np.array(
        [22, 28, 36], np.float32
    ) * (0.77 * ink[:, :, None])
    color = color * np.array([0.96, 0.99, 1.03], dtype=np.float32)
    encoder.stdin.write(np.clip(color, 0, 255).astype("uint8").tobytes())
encoder.stdin.close()
cap.release()
if encoder.wait():
    raise SystemExit("Encoder failed")
