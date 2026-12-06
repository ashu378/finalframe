"""Generate the facial performances from the checked-in cast and 20-second voice takes."""

import argparse
import json
from pathlib import Path
from ampixa_talkinghead import Avatar

parser = argparse.ArgumentParser()
parser.add_argument("work", type=Path, help="Directory containing voice/*.wav")
parser.add_argument("--cast", type=Path, default=Path("public/performances/cast"))
args = parser.parse_args()
folder = Path(__file__).resolve().parent
rows = json.loads((folder / "scripts.json").read_text())
dialogue = json.loads((folder / "dialogue.json").read_text())
takes = [(row[3], row[0], row[0], 187 + index) for index, row in enumerate(rows)]
takes += [("customer", slug, slug + "-customer", 287) for slug in dialogue]
output = args.work / "raw"
output.mkdir(parents=True, exist_ok=True)
actor = avatar = None
for identity, recording, name, seed in sorted(takes):
    path = output / (name + ".mp4")
    if path.exists():
        continue
    if identity != actor:
        avatar = Avatar(str(args.cast / (identity + ".jpg")))
        actor = identity
    temporary = path.with_suffix(".working.mp4")
    avatar.speak(
        str(args.work / "voice" / (recording + ".wav")),
        str(temporary),
        head_motion=0.8 if identity == "customer" else 0.85,
        seed=seed,
        gestures="auto",
    )
    temporary.replace(path)
