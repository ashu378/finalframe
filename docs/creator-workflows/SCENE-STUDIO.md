# Scene studio

Open [the connected example](https://usefinalframe.com/studio/editor?view=map&demo=table-seven), [a new scene list](https://usefinalframe.com/studio/editor?view=scenes) or [Design](https://usefinalframe.com/studio/editor?view=design). Table Seven uses existing footage. Its six ranges and images are extracted locally, so opening the example spends no credits.

## How shots move through the editor

1. Scenes accepts a script with one scene per line, numbered headings or screenplay headings. Prefix a scene with `[8s]` to set its duration. One idea uses an editable three, four or six shot template. This breakdown runs locally.
2. Each row can take its own image, camera direction, dialogue and media. Free canvas takes linked media in library order. Design can split a 2×2 or 3×3 sheet in reading order, or prepare four camera directions from one reference. An angle plan needs generation to create new pictures.
3. Run workflow selects missing images, then missing video takes. It reuses finished shots. Review up to three prices at once. Getting prices sends the selected references to the studio, approves their use in the production and saves the plan. Confirming starts the paid jobs. Check jobs resumes collection after reopening the local project. Review changes before accepting or regenerating outdated takes.
4. Each generated clip uses its selected first frame and requests sound. Manual clips can skip images entirely. Assemble creates normal timeline clips with scene captions and optional voice. Append preserves the existing cut. A rebuild from timeline footage imports the source ranges and timed labels, not all transforms or independent sound tracks. Save the original project before replacing a complex edit.
5. Export encodes the current cut in the browser. Keep the project in this browser. Save a layered design as a separate .ffdesign file before handing a rendered image to Scenes.

## Limits and coverage

The editor currently holds 24 scenes, 48 media files, 512 MB and a five-minute timeline. Local reference uploads for generation are limited to 4 MB. Still quotes use square 1K storyboards with direction for the target video crop. Available video durations depend on the model. Reverse shuttle previews are silent. Native output quality, identity, lip sync and acting still require reviewing the generated takes.

The implementation uses Final Frame's existing authenticated production and quote APIs. Reference behavior came from Fil's [workflow docs](https://fil.design/docs/workflows), [canvas](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/src/backend/WorkspaceCanvas.jsx), [graph](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/server/canvasGraph.js), [image editor](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/src/backend/ImageEditor.jsx) and [video editor](https://github.com/MengTo/fil/blob/53af51c67eea6170bdc29c83d1f4c2921d472086/src/backend/video/VideoEditor.jsx). This independent implementation covers the scene path. Pixel masks and layer extraction are local edits. They do not offer pixel-locked generative inpainting. Fil's general-purpose code, web and 3D authoring tools are outside this implementation.

## Reproducible checks

Run `node tests/production-canvas/run-scene-workflow.cjs` and `node --test tests/production-canvas/run-scene-jobs.cjs`. With a local server, set FF_STUDIO_URL to its origin for `node --test src/app/studio/editor/design/*.test.mjs`. The Playwright specs for scene-workflow, manual-editor, timeline-finishing, review-take and video-canvas cover editing, export and handoff. The job simulator intercepts server actions on loopback only. It is no evidence of a paid provider run.
