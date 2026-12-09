"""Build the public gallery only when all 30 exported masters and captions are present."""

from pathlib import Path
import argparse, json, hashlib

parser = argparse.ArgumentParser()
parser.add_argument("work", type=Path)
args = parser.parse_args()
folder = Path(__file__).resolve().parent
repo = folder.parent.parent
media = repo / "public/performances"


def read(path):
    return json.loads(path.read_text())


rows = read(folder / "scripts.json")
dialogue = read(folder / "dialogue.json")
credits = read(folder / "credits.json")
checks = {d["id"]: d for d in read(args.work / "export-checks.json")}
gallery = []
labels = {
    "soup-ticket": "Illustrated comedy",
    "one-hand": "Animated product assembly",
    "clay-foot": "3D craft explainer",
    "drum-pocket": "Beat sequencing lesson",
    "studio-tour": "Pottery studio vignette",
    "sound-map": "Stereo field explainer",
    "closing-time": "Campaign ad",
    "taste-test": "Creator product review",
    "handoff": "Software walkthrough",
    "turntable": "3D product film",
}
for slug, title, category, cast, voice, text in rows:
    file = media / "films" / (slug + ".mp4")
    assert checks[slug]["sha256"] == hashlib.sha256(file.read_bytes()).hexdigest(), slug
    assert (media / "posters" / (slug + ".jpg")).stat().st_size and (
        media / "captions" / (slug + ".vtt")
    ).read_text().startswith("WEBVTT"), slug
    if slug in dialogue:
        text = " ".join(line[2] for line in dialogue[slug])
    record = dict(
        id=slug, title=title, category=labels.get(slug, category), script=text
    )
    if slug in credits:
        record["credit"] = credits[slug]
    gallery.append(record)
order = [
    "late-order",
    "turntable",
    "shape-motion",
    "last-ferry",
    "one-hand",
    "launch-day",
    "soup-ticket",
    "loud-soft",
]
gallery.sort(key=lambda x: order.index(x["id"]) if x["id"] in order else len(order))
assert len(gallery) == len(set(r["id"] for r in gallery)) == 30
(repo / "src/app/studio/performances.json").write_text(
    json.dumps(gallery, indent=2, ensure_ascii=False) + "\n"
)
