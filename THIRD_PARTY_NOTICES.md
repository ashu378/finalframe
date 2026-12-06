# Third-party notices

FinalFrame uses the following open-source visual packages for the UI redesign:

- **[@designcodeio/threeui](https://github.com/MengTo/threeui) v1.2.0** — MIT License. Community components used by the ambient visual layer include Predictive Arc, Structure Flow, Diagnostics Panel, and Performance Gauges. The package ships its own asset and font notices in `node_modules/@designcodeio/threeui/`.
- **[three](https://github.com/mrdoob/three.js) v0.165.0** — MIT License. Used as the peer runtime for ThreeUI.
- **three v0.128.0** — MIT License. ThreeUI uses this compatibility runtime internally for selected Community shaders.

No ThreeUI Pro source or premium assets are included. The upstream license text is available in the installed package at `node_modules/@designcodeio/threeui/LICENSE` and in the linked repositories above.

## Short film studio

The short film editor uses [Mediabunny](https://github.com/Vanilagy/mediabunny) for browser-based MP4 encoding and muxing. The example narration was rendered with the [Kokoro-82M stock voice model](https://huggingface.co/hexgrad/Kokoro-82M) through [Kokoro ONNX](https://github.com/thewh1teagle/kokoro-onnx). The scores were composed for these examples. The coffee, travel, pottery and Morning Carry photographs were made with OpenAI image generation.

The hosted recut and portrait functions use the [BtbN FFmpeg builds](https://github.com/BtbN/FFmpeg-Builds) distributed by [ffmpeg-npm](https://github.com/seansongx/ffmpeg-npm). The pinned packages include their GPL license and upstream build information.
