# Scene studio

Open [the connected example](https://usefinalframe.com/studio/editor?view=map&demo=table-seven), [a new scene list](https://usefinalframe.com/studio/editor?view=scenes) or [Design](https://usefinalframe.com/studio/editor?view=design). Table Seven uses existing footage. Its six ranges and images are extracted locally, so opening the example spends no credits.

## How shots move through the editor

1. Scenes accepts a script with one scene per line, numbered headings or screenplay headings. Prefix a scene with `[8s]` to set its duration. One idea uses an editable three, four or six shot template. This breakdown runs locally.
2. Each row can take its own image, camera direction, dialogue and media. Free canvas takes linked media in library order. Design can split a 2×2 or 3×3 sheet in reading order, or prepare four camera directions from one reference. An angle plan needs generation to create new pictures.
3. Run workflow selects missing images, then missing video takes. It reuses finished shots. Review up to three prices at once. Getting prices sends the selected references to the studio, approves their use in the production and saves the plan. Confirming starts the paid jobs. You can approve one batch at a time or opt into Finish automatically with a total credit ceiling. Check jobs resumes collection after reopening the local project. Review changes before accepting or regenerating outdated takes.
4. Each generated clip uses its selected first frame and requests sound. Manual clips can skip images entirely. Assemble creates normal timeline clips with scene captions and optional voice. Append preserves the existing cut. A rebuild from timeline footage imports the source ranges and timed labels, not all transforms or independent sound tracks. Save the original project before replacing a complex edit.
5. Export encodes the current cut in the browser. Keep the project in this browser. Save a layered design as a separate .ffdesign file before handing a rendered image to Scenes.

## Limits and coverage

The editor currently holds 24 scenes, 48 media files, 512 MB and a five-minute timeline. Local reference uploads for generation are limited to 4 MB. Still quotes use square 1K storyboards with direction for the target video crop. Available video durations depend on the model. Reverse shuttle previews are silent. Native output quality, identity, lip sync and acting still require reviewing the generated takes.

The implementation uses Final Frame's existing authenticated production and quote APIs. Reference behavior came from Fil's [workflow docs](https://fil.design/docs/workflows), [canvas](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/src/backend/WorkspaceCanvas.jsx), [graph](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/server/canvasGraph.js), [image editor](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/src/backend/ImageEditor.jsx) and [video editor](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/src/backend/video/VideoEditor.jsx). The implementation uses native Final Frame project and cost controls. It does not run imported website code or external model scripts.

## Reproducible checks

Run `node tests/production-canvas/run-scene-workflow.cjs` and `node --test tests/production-canvas/run-scene-jobs.cjs`. With a local server, set FF_STUDIO_URL to its origin for `node --test src/app/studio/editor/design/*.test.mjs`. The Playwright specs for scene-workflow, manual-editor, timeline-finishing, review-take and video-canvas cover editing, export and handoff. The job simulator intercepts server actions on loopback only. It is no evidence of a paid provider run.

## Connected studios

- In [Design](https://usefinalframe.com/studio/editor?view=design), choose AI edit and mark a region or pick a full-frame adjustment. Add to Scenes prepares a guide. Get prices transmits the full visible design in that guide. For masked edits the browser combines the returned square image with the full-resolution original and selection, preserving areas outside the mask. The next video uses the composite. The provider is given visual directions and may still paint an unsatisfactory result inside the selection.
- [3D studio](https://usefinalframe.com/studio/editor?view=3d) accepts local static GLB geometry up to 6 MB and 100,000 triangles per file. It uses one editable finish per import and excludes external resources, rigs, embedded motion and textures. Save .ff3d before sending a flattened PNG or silent MP4 to the timeline. Rendering requires WebGL 2 and video encoding needs H.264 WebCodecs support.
- [Website studio](https://usefinalframe.com/studio/editor?view=web) uses local templates and prompt rules. Edit the page directly, save a portable .ffweb project, export a standalone HTML file with embedded images or use its sections in Scenes. The page is not hosted automatically.

## Finishing a production

Choose Produce from prompt or Run workflow. Optional Match first image sends the first selected frame as a common reference when later shots have no specific reference. It cannot guarantee identity. For entirely local footage choose Finish MP4.

Automatic finish is off by default. To opt in, enter a whole-credit limit, review the first quote and approve that limit for the remaining shots. This requires an empty timeline or Append. The editor keeps this approval in memory only. It checks each new batch against that project, outstanding shots, quote expiry and the remaining credit allowance before submitting. Later models and prices may differ. Keep the tab open. Closing ends automatic continuation and leaves already submitted work running. Open the saved edit and choose Check jobs to retrieve it. A reload never renews approval.

The application stores the project on this browser. Budget checks are per run and do not replace account-wide limits on the server. The editor counts quoted credits conservatively, including holds that may later be released. No automatic paid retries occur.

Run the separate budget tests with `node --test tests/production-canvas/run-scene-budget.cjs`. Run the new studio suites with `FF_STUDIO_URL=http://127.0.0.1:3467 node --test --test-concurrency=1 src/app/studio/editor/{design,model3d,web}/*.test.mjs` against a local development server.
