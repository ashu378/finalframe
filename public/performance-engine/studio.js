const byId = id => document.getElementById(id);
const face = byId('face'), sound = byId('sound');
let previewUrl, downloadUrl, enginePromise;

function updateForm() {
    const ownFace = face.value === 'custom', ownSound = sound.value === 'upload';
    byId('photo-row').hidden = !ownFace;
    byId('audio-row').hidden = !ownSound;
    byId('consent-row').hidden = !(ownFace || ownSound);
    byId('sample-text').hidden = ownSound;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const photo = byId('photo').files[0];
    previewUrl = ownFace && photo ? URL.createObjectURL(photo) : '';
    byId('portrait').hidden = ownFace && !previewUrl;
    if (!byId('portrait').hidden) byId('portrait').src = previewUrl || '/performances/cast/' + face.value + '.jpg';
    byId('result').hidden = true;
    byId('status').textContent = '';
}

byId('studio').addEventListener('change', updateForm);
byId('cancel').onclick = () => location.reload();

async function loadEngine() {
    const { Engine, checkBrowser } = await import('./engine.js');
    const missing = checkBrowser();
    if (missing.length || !globalThis.AudioEncoder) throw Error('This device needs a recent desktop Chrome or Edge with WebGPU, WebCodecs and JSPI. You can watch and download completed films in the gallery.');
    if (!globalThis.ort) await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.js';
        script.onload = resolve; script.onerror = () => reject(Error('Could not load the video engine. Check your connection and retry.'));
        document.head.append(script);
    });
    const engine = new Engine({onStatus: message => byId('status').textContent = message,
        onDownload: (done, total) => { if (done) byId('status').textContent = 'Downloading models · ' + Math.round(done / 1048576) + ' MB'; }});
    await engine.init();
    return engine;
}

async function sample(path) {
    const response = await fetch(path);
    if (!response.ok) throw Error('Could not load the sample. Try again or choose a local file.');
    return response.blob();
}

byId('studio').onsubmit = async event => {
    event.preventDefault();
    const ownFace = face.value === 'custom', ownAudio = sound.value === 'upload';
    const portrait = byId('photo').files[0], audio = byId('audio').files[0];
    byId('result').hidden = true;
    try {
        if (ownFace && !portrait) throw Error('Choose your portrait first.');
        if (ownAudio && !audio) throw Error('Choose your voice recording first.');
        if ((ownFace || ownAudio) && !byId('consent').checked) throw Error('Confirm permission to use your portrait or recording.');
        if ((ownFace && portrait.size > 16 * 1048576) || (ownAudio && audio.size > 24 * 1048576)) throw Error('Choose a portrait under 16 MB and a recording under 24 MB.');
        byId('inputs').disabled = true;
        byId('cancel').hidden = false;
        byId('status').textContent = 'Checking the recording…';
        const [photo, voice] = await Promise.all([ownFace ? portrait : sample('/performances/cast/' + face.value + '.jpg'), ownAudio ? audio : sample('/performances/audio/room-tone.wav')]);
        const context = new AudioContext();
        let duration;
        try { duration = (await context.decodeAudioData(await voice.arrayBuffer())).duration; }
        finally { await context.close(); }
        if (duration < 1 || duration > 30.02) throw Error('Choose a recording between 1 and 30 seconds.');
        byId('status').textContent = 'Starting the rendering engine…';
        enginePromise ??= loadEngine().catch(error => { enginePromise = undefined; throw error; });
        const engine = await enginePromise;
        await engine.register(photo);
        const blob = await engine.speak(voice, {seed: 187, headMotion: 0.85});
        if (downloadUrl) URL.revokeObjectURL(downloadUrl);
        downloadUrl = URL.createObjectURL(blob);
        byId('player').src = downloadUrl;
        byId('download').href = downloadUrl;
        byId('result').hidden = false;
        byId('status').textContent = 'Your speaking video is ready.';
    } catch (error) {
        byId('status').textContent = error.message || 'The render failed. Try a single, well-lit face and a clear voice recording.';
    } finally {
        byId('cancel').hidden = true;
        byId('inputs').disabled = false;
    }
};
