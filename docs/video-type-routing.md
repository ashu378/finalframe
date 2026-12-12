# Video type routing

FinalFrame assigns each new project one of eight stable production types: 2D comedy, realistic skit/UGC, product/SaaS launch, motion graphics, explainer/story, cinematic film, music video, or social cutdown. New shot-generation jobs carry the type, requested task, output ratio, duration, optional resolution, project reference IDs, audio IDs, finish tier, chosen route, route reason, catalog/config version, and cost estimate. They retain the project asset IDs; signed media URLs are resolved server-side only when the worker runs.

## Safe activation

The feature flag is off by default. Keep `NEXT_PUBLIC_FF_VIDEO_TYPE_ROUTING=false` until an administrator has refreshed the video catalog, reviewed each model's supported controls, and saved route preferences. Enabling the flag without route policies intentionally causes generation to stop with a safe explanation instead of falling back to an unreviewed model.

In **Admin → Video routing**:

1. Refresh the OpenRouter video catalog.
2. Review availability, text-to-video, image-reference, first/last-frame, and audio-output support. Duration, resolution, aspect-ratio, supported output sizes, pricing SKUs, and provider passthrough facts come from OpenRouter's video catalog and are checked again against the live catalog before every new route.
3. Rank the models for each style and finish using representative footage. The first compatible choice wins, including for Preview. Premium requires at least one approved choice and a per-shot cap. Review older multi-select settings once, since they were stored in alphabetical order.
4. Keep a model out of a route if its catalog facts or supported controls are unclear.
5. Enable the feature flag only in the target environment after reviewing the policies.

## Choosing the route

Review sample takes against the actual format before ranking models. For UGC, check the real product interaction, hand contact and voice sync. For a drama, check eyelines, reactions, speech, identity and continuity into the next shot. Record the usable take count, the total cost including rejects and the footage used for the comparison. Keep the model with the best accepted results first. Price is a tiebreaker.

The router checks native controls, shot timing, reference semantics and measurable cost before ranking. Exact timing takes priority over generating a longer clip for a silent edit. Preview and Standard use the configured finish profile when a studio preference cannot run. Remaining compatible routes are compared by native output size, then a verified size certificate and then cost. Premium stays inside its ranked set. The runtime registry and studio controls still govern eligibility. A model appearing in the live catalog does not activate it.

For new footage with an unspecified resolution, Standard targets 720p and Premium targets 1080p then 720p where supported. Preview retains the draft default. An explicit generation resolution always wins. These are production settings, not quality measurements. A higher pixel count alone does not establish better acting or more accurate products.

## Supported request boundary

Text-to-video and image-to-video can route when the selected model supports every requested duration, aspect ratio, resolution, reference image, and first/last frame. Uploaded audio remains project-owned and is not sent as a video-model input; add it as a music/audio track in the editor for assembly. Audio generation is explicitly disabled unless requested. Per-second and resolution-specific catalog rates are estimated directly; per-video-token rates use the closest catalog output size matching the request and OpenRouter's published token formula. Routes without a usable price/size estimate fail closed, and the estimate is not a guaranteed provider quote.

The shared OpenRouter video request currently has no verified portable contract for editing an existing video or extending it, so those tasks and video-reference inputs are rejected before provider submission. They must remain unavailable until a provider-specific request mapping and tests are added. Voice cloning and lip sync are separate capabilities and are not implied by video audio output.

Motion graphics, exact titles, charts, product UI, and logos use renderer compositing. The renderer now supports `kinetic-title`, `brand-card`, `feature-callout`, and `end-card`; graphic clips can store their template ID and exact text in timeline clip metadata. Logo images are resolved from project assets during assembly, not from generated footage.

## Cost and failure behavior

Cost ceilings apply to one shot. Missing prices fail closed. The stricter studio or request cap is applied to the highest-ranked compatible route. An over-cap result stops before purchase, including on a longer silent edit. Choose a different finish or revise the cap explicitly and obtain a fresh estimate. Resolution-specific OpenRouter pricing SKUs are used where available. A dynamically selected model is submitted without an implicit fallback. Once OpenRouter accepts the request, FinalFrame records its provider job ID before polling and will not automatically submit a second provider job after a later failure.

No paid generation is part of the static test suite. The controlled provider samples from the implementation plan require a separate development key and a verifiable $10 phase limit; skip them until that isolation and cap are confirmed. The real MP4 render remains owner-run.
