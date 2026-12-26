# Studio model review, 26 December 2026

## What changes for creators

| Task | Selection | Limits |
| --- | --- | --- |
| Storyboard and character design | Nano Banana 3 remains first choice. FLUX 3.1 Image and Riverflow 2.7 Pro are additional general image fallbacks. | Only the separately reviewed storyboard models can take a storyboard reference pack. |
| Direction and review | GPT-6.3 Astra and Claude Opus 5.6 join writing and planning fallbacks. Gemini Helium joins visual review fallbacks. | Configured primary models keep their place pending a quality comparison. An override replaces the default list. |
| New shots | Seedance 2.6 and Flash, FLUX 3.1 Video, Muse Video 2 | Use the studio's reviewed capabilities. FLUX 3.1 and Muse require generated audio. A model's maximum shot duration is independent of the episode length. |
| Edit and finish | Aleph 2, FLUX video edit, FLUX upscale, Seedance motion transfer | Aleph accepts a single silent edit request for a 2–15 second clip. Use the reviewed FLUX route to preserve source audio. Upscale V2 requires measured timing at up to 30 fps and up to 60 seconds. |
| Speaking portrait | Avatar IV, Avatar 6 and 6 Turbo | Provide one approved portrait and a recording. The selected recording drives the take. Reference footage of a person is outside this workflow. |
| Voice and sound | Eleven v4 or Voxtral Mini 3.1 for stock narration, Seed Audio 1.5 for approved voice samples or effects | Selecting a stock voice does not create a clone. Retain the original engine for existing voice profiles. |
| Captions | Scribe v3, Voxtral Small 3.1 or Mini 3.0 | A text-only response cannot supply a timed caption track. |
| Original music | Lyria 3 Clip or Lyria 4 | Select the model before requesting a quote. The saved file is measured. Trim the approved section to fit the edit. |

## Release checks

Run `pnpm test:openrouter` for the offline release group. Run `node scripts/release/model-freshness.cjs model-review.json` for a read-only check of the published catalogs and endpoint quotes. The same check runs weekly in Actions. Review any changed or missing version, pricing, input, output or control before updating the baseline. Read the model report even on a failed run.

A catalog pass establishes compatibility. Use paired creative samples and the existing comparison gate before changing a default. Compare performance, speech timing, identity, continuity, sound and adherence to the brief before comparing cost. A model that passed a quote check still needs an approved studio route. Save studio overrides only after checking live catalog records. Preserve explicit disables and quarantines. If pending work exhausts the provider reservation, wait for settlement and reconcile each job before resubmitting.

OpenRouter is the configured gateway. No second gateway or direct ElevenLabs credentials are required by these changes. An outage of the gateway affects all its models. Keep the provider and job ID with every accepted purchase, including during recovery.

## Sources

[OpenRouter video catalog](https://openrouter.ai/api/v1/videos/models), [model catalog](https://openrouter.ai/api/v1/models), [speech](https://openrouter.ai/api/v1/models?output_modalities=speech), [transcription](https://openrouter.ai/api/v1/models?output_modalities=transcription), [audio](https://openrouter.ai/api/v1/models?output_modalities=audio) and [Avatar 6](https://www.heygen.com/docs/models/avatar-6).
