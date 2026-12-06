"""Describe candidate source frames with a local CLIP model and a fixed shot vocabulary."""
import json
import os
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from tokenizers import Tokenizer

root = Path(os.environ["FINALFRAME_CLIP_DIR"])
labels = [
    "a presenter speaking to camera", "two people in conversation",
    "hands demonstrating a physical product", "a close-up photograph of a product",
    "a phone displaying an app", "a laptop displaying a website",
    "a desktop software interface", "a title card with text",
    "an outdoor landscape", "a room interior", "an animated character",
]
tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
ids = [row.ids[:77] for row in tokenizer.encode_batch(["a photo of " + s for s in labels])]
tokens = np.full((len(ids), 77), 49407, dtype=np.int64)
mask = np.zeros_like(tokens)
for i, row in enumerate(ids):
    tokens[i, :len(row)] = row
    mask[i, :len(row)] = 1
options = ort.SessionOptions()
options.intra_op_num_threads = 3
model = ort.InferenceSession(str(root / "onnx/model_quantized.onnx"), options,
                             providers=["CPUExecutionProvider"])
inputs = {i.name for i in model.get_inputs()}
outputs = []
for item in json.loads(sys.argv[1]):
    with Image.open(item["file"]) as image:
        # Retain the original composition by letterboxing the full frame.
        frame = ImageOps.pad(image.convert("RGB"), (224, 224), method=Image.Resampling.BICUBIC)
        pixels = np.asarray(frame, dtype=np.float32) / 255.0
    pixels = (pixels - [0.48145466, 0.4578275, 0.40821073]) / [0.26862954, 0.26130258, 0.27577711]
    feed = {"input_ids": tokens, "attention_mask": mask, "pixel_values": pixels.transpose(2, 0, 1)[None].astype(np.float32)}
    raw = model.run(["logits_per_image"], {k: v for k, v in feed.items() if k in inputs})[0][0]
    scores = np.exp(raw - raw.max())
    scores /= scores.sum()
    order = np.argsort(-scores)[:2]
    outputs.append({"time": item["time"], "candidates": [
        {"description": labels[i], "score": round(float(scores[i]), 3)} for i in order
    ]})
print(json.dumps(outputs))
