#!/bin/sh
set -eu
# Render the published coffee tasting scene with the LTX-2.3 MLX pipeline.
# Pass the distilled 1.1 model directory, the Gemma directory, and an output MP4.
if [ "$#" -ne 3 ]; then
    echo 'Usage: coffee-tasting.sh MODEL_DIR GEMMA_DIR OUTPUT.mp4' >&2
    exit 2
fi
export LTX2_COMPUTE_DTYPE=float16
exec ltx-2-mlx generate --model "$1" --gemma "$2" --distilled \
 --frame-rate 24 -f 481 -W 640 -H 384 --seed 730 --low-ram \
 --prompt 'A single fixed medium-wide documentary shot at counter height, from one tripod. A woman with shoulder-length dark curls wears a blue linen apron. She stands behind the oak counter in her small sunlit coffee shop. One white espresso cup, black coffee, one saucer. Her whole face, waist, forearms, fingers, and the counter are visible together. Calm room tone. Flat natural lighting. Same woman, same clothing, same shop. The camera remains still.' \
 --segment 'She glances at the espresso. She reaches her right hand down to the handle, closes her fingers around it, and steadily lifts it. Her left hand stays on the counter. Quiet room.' 13 \
 --segment 'She takes one small silent sip, lowers her right hand to the original saucer and sets the cup down. A ceramic clink. Her fingers open. The cup stays on the saucer from now on.' 12 \
 --segment 'With empty hands resting on the counter, she swallows, considers the taste and looks up toward a customer just beside the lens. Her eyebrows lift and a small smile forms. A quiet breath.' 8 \
 --segment 'Looking toward her customer, she speaks naturally and gently, at a conversational pace: "Oh, that is lovely. I get orange first, then a little dark chocolate." Her mouth articulates the line and both hands stay on the counter. Room tone under her voice.' 20 \
 --segment 'Having finished her sentence she watches and listens to the customer beside the lens. Her mouth is relaxed. Both hands rest on the counter, the empty cup remains on its saucer.' 8 \
 -o "$3"
