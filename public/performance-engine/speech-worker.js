self.onmessage = async ({ data }) => {
    try {
        const { KokoroTTS } = await import(
            'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm'
        );
        const model = await KokoroTTS.from_pretrained(
            'onnx-community/Kokoro-82M-v1.0-ONNX',
            {
                dtype: 'q8',
                device: 'wasm',
                progress_callback: (p) => {
                    if (p.status === 'progress' && p.total > 1000000)
                        self.postMessage({
                            status:
                                'Loading the speech model · ' +
                                Math.round(p.loaded / 1048576) +
                                ' MB',
                        });
                },
            },
        );
        self.postMessage({ status: 'Speaking your script…' });
        const audio = await model.generate(data.script, { voice: data.voice });
        self.postMessage({ audio: audio.toBlob() });
    } catch (error) {
        self.postMessage({
            error:
                error.message ||
                'The stock voice could not finish. You can record the script on this device.',
        });
    }
};
