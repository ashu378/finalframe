# Website films, footage edits and personal presenters

## What a creator can do

| Starting material | Dashboard | Saved result |
| --- | --- | --- |
| A public HTTPS site | Website to video captures the site at desktop and phone widths. Review the copy, preview the film, optionally supply a product GLB, and export. | A 24-second MP4 with music, editable storyboard, source URL and project revision. An alternative hook can reuse the same product and screens. |
| An uploaded video | Edit my video with AI indexes speech, cuts and pauses. Describe a cut, inspect source times, approve the render and request a revision. | An MP4 with the selected source audio, optional captions and music. Earlier edit decisions can be reopened. |
| A portrait and voice sample | My presenter stores the owner's portrait and recording. Export a narrated portrait immediately, or take them to the Director for an ad. The owner can authorize reuse in another owned project. | The narrated portrait uses the original performance. Generating new lines and synchronizing a speaking character use the existing approval, synthesis and production workers. Owner enrollment, approved inputs and available workers are required for that result. |

The captured screen texture and the device geometry are separate. The laptop has a keyboard, hinge and trackpad. The monitor has a stand. Imported product meshes use their actual geometry and materials. A local diffusion worker can add an original campaign background when a site has little imagery. Source screens and supplied products remain separate layers.

## Tutorial decisions

Adil's Higgsfield ad demonstrates why a selected reference, approved product words, low-cost previews and shot-level revisions matter. The detailed chapter analysis is in [the Higgsfield review](HIGGSFIELD-PRODUCT-AD-REVIEW-2026-12-05.md). [Original tutorial](https://www.youtube.com/watch?v=9OCjtX42iVs)

Rourke's *Claude Opus 5.5: How To Make Motion Graphics* moves from brand assets and a storyboard at 2:02–5:58, through animation and sound at 5:58–9:56, to voice, music, Blender and a transition to live footage. Final Frame turns those handoffs into project inputs, an editable storyboard, a product shot and an audio export. These chapter assignments come from the creator's published description. The caption endpoint rate-limited this review. [Original tutorial and chapters](https://www.youtube.com/watch?v=cDb-wPq0Iyk)

Final Frame's proposed reason to choose it over Higgsfield is revision control across a campaign. A creator can keep exact brand screens and a product model, compare hooks, then fix one picture while preserving a signed-off voice edit. The evidence is the paired exports and saved edit decisions. A claim about relative output quality or speed would need the same brief on both products.

## Run the media workers

Use the repository's pinned pnpm version, Node 24, a configured Convex Auth deployment and the ordinary Next app. Deploy the Convex schema and functions alongside the frontend. Keep voice providers and worker settings in their respective server environments. See [.env.local.example](../../.env.local.example).

- Website capture needs Chromium. Set `WEBSITE_CHROME_PATH` or install Playwright's matching browser. Linux workers need a working Chromium sandbox.
- Footage and portrait exports need FFmpeg and ffprobe with H.264, AAC and libass. Set `FFMPEG_PATH` and `FFPROBE_PATH`. Use a Node worker with writable temporary storage and enough time for a five-minute source. Footage input is capped at 64 MiB. Recut exports and narrated portraits are capped at two minutes.
- For timed words, install `scripts/footage/requirements.txt` in a Python environment, pre-cache the faster-whisper model and set `FINALFRAME_ASR_PYTHON` and `FINALFRAME_WHISPER_MODEL`. For speaker labels, provide both sherpa-onnx segmentation and speaker embedding model paths. For shot labels, provide a local CLIP tokenizer and quantized ONNX model in `FINALFRAME_CLIP_DIR`.
- Recut planning normally uses the existing metered structured-planning action. A dedicated local worker can instead serve a pinned instruction model at a loopback OpenAI-compatible chat endpoint. Set `FINALFRAME_LOCAL_EDITOR_URL` and `FINALFRAME_LOCAL_EDITOR_MODEL`. The exact model identifier in the response must match.
- For generated website backgrounds, install `scripts/website/requirements.txt` and set `FINALFRAME_WEBSITE_IMAGE_PYTHON` and `FINALFRAME_WEBSITE_IMAGE_MODEL_DIR`. The tested Diffusers checkpoint is [segmind/tiny-sd at cad0bd7](https://huggingface.co/segmind/tiny-sd/tree/cad0bd7495fa6c4bcca01b19a723dc91627fe84f). Download the verified weights on the worker before serving requests. Generation runs offline.
- Website MP4 export uses the browser's H.264/AAC MediaRecorder. Keep the tab open for the 24-second export. The review bundle includes pre-rendered MP4s for other viewers.

## Verification

Run the following from the checkout.

```sh
pnpm exec tsc --noEmit
node tests/creator-workflows/run-contracts.cjs
node tests/production-edit/run-edit-tests.cjs
node tests/ai/run-model-registry-tests.cjs
pnpm build
```

For browser verification, set `FINALFRAME_REVIEW_ORIGIN`, `FINALFRAME_REVIEW_EMAIL` and `FINALFRAME_REVIEW_PASSWORD` to a dedicated, onboarded review account. Optionally set `FINALFRAME_REVIEW_FOOTAGE` to a short clip with distinct opening and closing lines. Run `node tests/creator-workflows/browser-review.cjs`. It creates ordinary projects in that account and exercises the dashboard.

The scheduled model check queries the live provider catalogs each Monday. Run `node scripts/release/model-freshness.cjs model-review.json` on demand. Compare candidates against the same three or more inputs and retain decoded export evidence. Merge measured trials under `docs/model-benchmarks/*.json`. The workflow applies eligible winners to the release manifest on the default branch, and the next deployment uses those models for new jobs. It requires standard GitHub Actions permission to write that manifest. Operators can also run `node scripts/release/qualify-model.cjs trial.json model-review.json pins.json` and deploy the generated JSON as `FINALFRAME_QUALIFIED_MODEL_PINS`. A candidate must meet the quality, compatibility, latency and cost criteria. Existing job receipts retain their original models.

## Hosted studio

The public studio at `/studio` can render scored films in vertical, square and widescreen formats in the browser. Its example gallery contains actual exports made on the production domain. Personal portrait and recorded-voice overrides stay on the visitor's device. The download is an H.264/AAC MP4. File sharing uses the device share sheet when available.

The Vercel build resolves pinned Linux media tools, tests an H.264/AAC encode and probe, and packages compressed executables for the recut and presenter functions. These functions unpack each tool once per warm instance. A hosted website import without a configured Chrome worker creates clearly labelled desktop and mobile layouts from the public site's own title, imagery and theme. A configured Chromium worker captures original screenshots. Timed transcription, new synthetic dialogue and lip sync still require their respective authenticated providers or model workers.
