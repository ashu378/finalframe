"""Finish checked performances, keeping dialogue on the original frame clock."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess

SOURCE = Path(__file__).resolve().parent
EDIT = {
    "one-hand": (4.7, "one-hand"),
    "clay-foot": (4.5, "clay-foot"),
    "turntable": (4.2, "turntable"),
    "offcut": (7.1, "offcut"),
    "small-print": (6, "small-print"),
    "prototype": (4.0, "prototype"),
    "colour-pass": (4.0, "colour-pass"),
    "taste-test": (4.4, "taste-test"),
    "night-shift": (7.5, "night-counter"),
    "studio-tour": (5.6, "studio-tour"),
    "last-ferry": (4.7, "last-ferry"),
    "witness": (5.7, "witness"),
    "launch-day": (5.6, "launch-day"),
    "handoff": (4.9, "handoff"),
    "shape-motion": (3.6, "shape-motion"),
    "drum-pocket": (5.6, "drum-pocket"),
    "loud-soft": (6, "loud-soft"),
    "loop-point": (6, "loop-point"),
    "dirty-audio": (4.4, "dirty-audio"),
    "sound-map": (4.4, "sound-map"),
    "closing-time": (6, "closing-time"),
    "open-door": (6.4, "alley-walk"),
    "first-cut": (3.8, "eyeline-cup"),
}
WIDE = {"witness", "last-ferry", "second-take"}
VERTICAL = {"late-order", "soup-ticket", "pitch-clock", "first-cut", "open-door"}
SCORED = {
    "drum-pocket",
    "loud-soft",
    "loop-point",
    "sound-map",
    "one-hand",
    "open-door",
    "last-ferry",
}


def read(path):
    return json.loads(path.read_text())


def checked(tool, args):
    return subprocess.check_output([tool, "-v", "error", *map(str, args)])


def finish(row, root, dest, cuts):
    slug = row[0]
    ffmpeg, ffprobe = os.environ.get("FFMPEG", "ffmpeg"), os.environ.get(
        "FFPROBE", "ffprobe"
    )
    raw = root / "raw" / (slug + ".mp4")
    if not raw.exists():
        return
    for performance in ([slug, slug + "-customer"] if slug in cuts else [slug]):
        q = root / "quality" / (performance + ".json")
        if not q.exists():
            return
        metrics = read(q)
        if abs(metrics["bestShiftFrames"]) > 1 or metrics["confidence"] < 3:
            raise ValueError(f"{performance} needs another lip-sync review: {metrics}")
    output = dest / "films" / (slug + ".mp4")
    poster = dest / "posters" / (slug + ".jpg")
    inputs = ["-i", raw, "-i", root / "voice" / (slug + ".wav")]
    width, height = map(
        int,
        checked(
            ffprobe,
            [
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0",
                raw,
            ],
        )
        .decode()
        .strip()
        .split(","),
    )
    filters = []
    if not output.exists():
        # The explicit rounded cuts share one 25-fps clock across both actors.
        if slug in cuts:
            inputs += ["-i", root / "raw" / (slug + "-customer.mp4")]
            turns = cuts[slug]
            refs = []
            for i, (who, start, _) in enumerate(turns):
                first = 0 if i == 0 else round(start * 25)
                end = 500 if i == len(turns) - 1 else round(turns[i + 1][1] * 25)
                source = 0 if who == "barista" else 2
                filters.append(
                    f"[{source}:v]trim=start_frame={first}:end_frame={end},setpts=PTS-STARTPTS[s{i}]"
                )
                refs.append(f"[s{i}]")
            filters.append("".join(refs) + f"concat=n={len(refs)}:v=1:a=0[scene]")
        elif slug in EDIT:
            start, key = EDIT[slug]
            insert = root / "inserts" / (key + ".mp4")
            if not insert.exists():
                return
            inputs += ["-i", insert]
            insert_frames = 100 if key in ("alley-walk", "eyeline-cup") else 175
            start_frame = round(start * 25)
            end_frame = start_frame + insert_frames
            # Fill the performance frame with live cutaway footage, preserving its aspect.
            fitting = (
                f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x172520"
                if key in ("sound-map", "eyeline-cup", "alley-walk")
                else f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}"
            )
            filters += [
                f"[0:v]trim=end_frame={start_frame},setpts=PTS-STARTPTS[opening]",
                f"[2:v]fps=25,trim=end_frame={insert_frames},{fitting},setsar=1,setpts=PTS-STARTPTS[insert]",
                f"[0:v]trim=start_frame={end_frame},setpts=PTS-STARTPTS[end]",
                "[opening][insert][end]concat=n=3:v=1:a=0[scene]",
            ]
        else:
            filters.append("[0:v]null[scene]")
        framing = (
            "crop=iw:trunc(iw*9/16/2)*2:0:ih*.06"
            if slug in WIDE
            else "crop=trunc(ih*9/16/2)*2:ih" if slug in VERTICAL else "null"
        )
        filters.append("[scene]" + framing + ",setsar=1,format=yuv420p[picture]")
        if slug in SCORED:
            idx = len(inputs) // 2
            inputs += ["-i", root / "sound" / (slug + ".wav")]
            filters.append(
                f"[1:a]aresample=48000,pan=stereo|c0=c0|c1=c0[voice];[voice][{idx}:a]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:latency=1[sound]"
            )
        else:
            filters.append("[1:a]aresample=48000[sound]")
        tmp = output.with_suffix(".partial.mp4")
        checked(
            ffmpeg,
            [
                "-y",
                *inputs,
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[picture]",
                "-map",
                "[sound]",
                "-t",
                "20",
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                "18",
                "-threads",
                "2",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                tmp,
            ],
        )
        tmp.replace(output)
    if not poster.exists():
        checked(
            ffmpeg,
            ["-y", "-ss", "2.4", "-i", output, "-frames:v", "1", "-q:v", "3", poster],
        )
    probe = json.loads(
        checked(ffprobe, ["-show_streams", "-show_format", "-of", "json", output])
    )
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    audio = next(s for s in probe["streams"] if s["codec_type"] == "audio")
    if (
        video["codec_name"],
        video["nb_frames"],
        video["r_frame_rate"],
        audio["codec_name"],
    ) != ("h264", "500", "25/1", "aac") or abs(
        float(probe["format"]["duration"]) - 20
    ) > 0.001:
        raise ValueError(f"Invalid final streams for {slug}")
    return dict(
        id=slug,
        seconds=20,
        frames=500,
        width=video["width"],
        height=video["height"],
        sha256=hashlib.sha256(output.read_bytes()).hexdigest(),
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("work", type=Path)
    cli.add_argument("public", type=Path)
    args = cli.parse_args()
    for folder in ("films", "posters"):
        (args.public / folder).mkdir(parents=True, exist_ok=True)
    cuts = read(args.work / "dialogue-cuts.json")
    results = [
        r
        for row in read(SOURCE / "scripts.json")
        if (r := finish(row, args.work, args.public, cuts))
    ]
    (args.work / "export-checks.json").write_text(json.dumps(results, indent=2))
    print(f"{len(results)} finished and verified")
