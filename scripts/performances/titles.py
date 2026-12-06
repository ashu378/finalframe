"""Demonstrate moving the actual title from the speaker's face into a clear right-hand margin."""

import os, sys, subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(sys.argv[1])
repo = Path(sys.argv[2])
source = root / "raw/negative-space.mp4"
canvas = Image.new("RGBA", (480, 154), (0, 0, 0, 0))
pen = ImageDraw.Draw(canvas)
font = str(repo / "public/fonts/bricolage-grotesque.ttf")
pen.text(
    (10, 14),
    "THE QUIET",
    font=ImageFont.truetype(font, 57),
    fill="#f3e8ca",
    stroke_width=1,
    stroke_fill="#504d44",
)
pen.text(
    (10, 74),
    "WALL",
    font=ImageFont.truetype(font, 57),
    fill="#f3e8ca",
    stroke_width=1,
    stroke_fill="#504d44",
)
label = root / "title-art.png"
canvas.save(label)
ff = os.environ.get("FFMPEG", "ffmpeg")
output = repo / "public/performances/films/negative-space.mp4"
# Animate the label's position over the continuous performance.
x = "if(lt(t,5),130,130+535*(1-cos(PI*min(1,(t-5)/3)))/2)"
filters = (
    "[0:v]pad=1024:640:0:0:color=0x23342e[screen];[screen][1:v]overlay=x='"
    + x
    + "':y=132:enable='between(t,2,15)'[v]"
)
working = root / "negative-titles.mp4"
subprocess.run(
    [
        ff,
        "-v",
        "error",
        "-y",
        "-i",
        str(source),
        "-i",
        str(label),
        "-filter_complex",
        filters,
        "-map",
        "[v]",
        "-map",
        "0:a",
        "-c:a",
        "aac",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-threads",
        "2",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(working),
    ],
    check=True,
)
import shutil

temp = output.with_suffix(".titles.tmp")
shutil.copyfile(working, temp)
temp.replace(output)
subprocess.run(
    [
        ff,
        "-v",
        "error",
        "-y",
        "-ss",
        "9",
        "-i",
        str(output),
        "-frames:v",
        "1",
        "-q:v",
        "3",
        str(repo / "public/performances/posters/negative-space.jpg"),
    ],
    check=True,
)
