# Reviewing a replacement gallery film

1. Play the entire edited MP4 with its actual soundtrack. Check the speaking character and listener, the mouth timing, hands touching props, and the sound of each contact. Check who and what is visible either side of every cut. Use the review notes for the film. The original list of affected titles is in `review-queue.json`.
2. Run a full-film audiovisual review on the exact exported file. The evidence records the reviewer, observations, heard dialogue or effects, defects, verdict and SHA-256. A file marked HOLD stays outside the gallery. An audio track being present does not establish that the dialogue or effects are right.
3. Run real-time browser playback to the end with captions enabled. Verify the caption timing and compare the decoded audio, played duration and frame count with the master. To measure the actual output as well, run the following from the repository root with Chrome installed.

   ```sh
   node scripts/performances/remasters/check-sound.cjs ./sound-reviews ./exports/witness.mp4
   ```

   The command samples the audio output throughout playback. Its JSON report identifies the exact file. The cut-timing lesson deliberately includes two silent passages so the viewer can compare the picture edits.
4. Promote the approved MP4, captions, poster and thumbnail together into a versioned directory. Record the revision, duration, credits and transcript in `catalog.json`. A new edit changes the hash and needs a fresh review.
5. Run `python3 scripts/performances/remasters/verify.py` before release. After deployment, open each changed film on the public site, play it to the end and check the downloadable MP4 and captions against the approved files.
