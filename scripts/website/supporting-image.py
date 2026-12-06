"""Create an atmospheric, brand-coloured background from the public page brief."""
import hashlib
import io
import json
import os
import sys

import torch
from diffusers import StableDiffusionPipeline

brief = json.load(sys.stdin)
model = os.environ["FINALFRAME_WEBSITE_IMAGE_MODEL_DIR"]
device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
pipe = StableDiffusionPipeline.from_pretrained(
    model, local_files_only=True, torch_dtype=torch.float16 if device == "cuda" else torch.float32
).to(device)
pipe.set_progress_bar_config(disable=True)
seed = int.from_bytes(hashlib.sha256(json.dumps(brief, sort_keys=True).encode()).digest()[:4], "big")
# Keep products, screens, logos and type in their original asset layers.
prompt = ("Abstract editorial studio set, beautifully lit sculptural forms, spacious composition, "
          "tactile materials, controlled lighting, no objects for sale. A campaign backdrop for "
          + brief["brand"][:65] + ". Theme: " + brief["headline"][:110] + ". Accent " + brief["color"][:30])
result = pipe(prompt, negative_prompt="text, letters, logo, watermark, face, people, packaging, screens, clutter",
              width=576, height=320, num_inference_steps=16, guidance_scale=6.5,
              generator=torch.Generator(device="cpu").manual_seed(seed))
if result.nsfw_content_detected and any(result.nsfw_content_detected):
    raise ValueError("Supporting image unavailable")
buf = io.BytesIO()
result.images[0].convert("RGB").save(buf, format="JPEG", quality=88)
sys.stdout.buffer.write(buf.getvalue())
