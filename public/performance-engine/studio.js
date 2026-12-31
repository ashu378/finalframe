import { compatiblePhoto, isHeicPhoto } from './photo-input.mjs';
import { checkPortrait, decodeVoice, voiceClip, suggestedEnd } from './presenter-check.mjs';

const byId = (id) => document.getElementById(id);
const sound = byId('sound');
let previewUrl,
    downloadUrl,
    enginePromise,
    projectAvailable = false,
    projectUpload;

function updateForm() {
    byId('audio-row').hidden = sound.value !== 'upload';
    byId('script-row').hidden = sound.value !== 'script';
    byId('record-row').hidden = sound.value !== 'record';
    if (sound.value !== 'record' && recorder?.state === 'recording') recorder.stop();
    const photo = byId('photo').files[0];
    byId('result').hidden = true;
    byId('status').textContent = '';
    void inspectPhoto(photo);
    void inspectAudio(sound.value === 'upload' ? byId('audio').files[0] : undefined);
}

let photoState, audioState, reviewed, clipUrl;
const clipPlayer = byId('clip-player');
function syncRender() {
    byId('render').disabled = Boolean(
        !byId('consent').checked ||
        !photoState?.valid ||
        photoState.file !== byId('photo').files[0] ||
        (sound.value === 'upload' && (!audioState?.clip || audioState.clip !== reviewed)) ||
        (sound.value === 'record' &&
            (!recorded || recorded !== reviewed || recorder?.state === 'recording')) ||
        (sound.value === 'script' && (!voicePreview || voicePreview.blob !== reviewed)),
    );
}
async function inspectPhoto(file) {
    syncRender();
    if (file && photoState?.file === file) return;
    const state = (photoState = { file, valid: false });
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    byId('portrait').hidden = true;
    byId('portrait').removeAttribute('src');
    const label = byId('photo-check');
    label.textContent = file ? 'Checking for one front-facing person…' : '';
    if (!file) return;
    try {
        if (!file.size || file.size > 16_000_000) throw Error('Choose a photo under 16 MB.');
        if (isHeicPhoto(file)) label.textContent = 'Converting the photo on this device…';
        state.ready = await compatiblePhoto(file);
        if (state !== photoState) return;
        previewUrl = URL.createObjectURL(state.ready);
        byId('portrait').src = previewUrl;
        byId('portrait').hidden = false;
        label.textContent = 'Checking for one front-facing person…';
        await checkPortrait(state.ready);
        if (state !== photoState) return;
        state.valid = true;
        label.textContent = 'One face detected. Check your eyes and mouth are clearly visible.';
    } catch (e) {
        if (state === photoState) label.textContent = e.message;
    }
    syncRender();
}
function resetClip() {
    clipPlayer.pause();
    clipPlayer.removeAttribute('src');
    clipPlayer.load();
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = undefined;
}
function selectClip() {
    const state = audioState;
    if (!state?.buffer) return;
    state.clip = undefined;
    reviewed = undefined;
    byId('result').hidden = true;
    resetClip();
    try {
        state.clip = voiceClip(
            state.buffer,
            byId('voice-start').valueAsNumber,
            byId('voice-end').valueAsNumber,
        );
        clipPlayer.src = clipUrl = URL.createObjectURL(state.clip);
        byId('voice-check').textContent = 'Play the selected speech through to the end to continue.';
    } catch (e) {
        byId('voice-check').textContent = e.message;
    }
    syncRender();
}
async function inspectAudio(file) {
    if (file && audioState?.file === file) return;
    const state = (audioState = { file });
    resetClip();
    byId('trim-row').hidden = !file;
    syncRender();
    if (!file) return;
    byId('voice-check').textContent = 'Reading your recording…';
    try {
        const buffer = await decodeVoice(file);
        if (state !== audioState) return;
        state.buffer = buffer;
        for (const key of ['voice-start', 'voice-end']) {
            byId(key).max = buffer.duration;
            byId(key).value = key === 'voice-start' ? 0 : suggestedEnd(buffer);
        }
        selectClip();
    } catch (e) {
        if (state === audioState) byId('voice-check').textContent = e.message;
    }
}
for (const key of ['voice-start', 'voice-end']) byId(key).oninput = selectClip;
clipPlayer.onended = () => {
    reviewed = audioState?.clip;
    byId('voice-check').textContent = 'Recording reviewed.';
    syncRender();
};
byId('take-player').onended = () => {
    reviewed = recorded;
    syncRender();
};
byId('script-player').onended = () => {
    reviewed = voicePreview?.blob;
    syncRender();
};

byId('studio').addEventListener('change', (event) => {
    if (event.target !== byId('consent')) byId('consent').checked = false;
    updateForm();
});
byId('cancel').onclick = () => location.reload();

async function loadEngine() {
    const { Engine, checkBrowser } = await import('./engine.js');
    const missing = checkBrowser();
    if (missing.length || !globalThis.AudioEncoder)
        throw Error(
            'This device needs a recent desktop Chrome or Edge with WebGPU, WebCodecs and JSPI. You can watch and download completed films in the gallery.',
        );
    if (!globalThis.ort)
        await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.js';
            script.onload = resolve;
            script.onerror = () =>
                reject(Error('Could not load the video engine. Check your connection and retry.'));
            document.head.append(script);
        });
    const engine = new Engine({
        onStatus: (message) => (byId('status').textContent = message),
        onDownload: (done, total) => {
            if (done)
                byId('status').textContent =
                    'Downloading models · ' + Math.round(done / 1048576) + ' MB';
        },
    });
    await engine.init();
    return engine;
}

async function sample(path) {
    const response = await fetch(path);
    if (!response.ok) throw Error('Could not load the sample. Try again or choose a local file.');
    return response.blob();
}

byId('studio').onsubmit = async (event) => {
    event.preventDefault();
    scriptPlayer.pause();
    const ownAudio = ['upload', 'record'].includes(sound.value);
    const portrait = byId('photo').files[0],
        audio = sound.value === 'record' ? recorded : audioState?.clip;
    byId('result').hidden = true;
    try {
        if (!portrait) throw Error('Choose your portrait first.');
        if (!photoState?.valid || photoState.file !== portrait)
            throw Error('Choose one clear, front-facing portrait before rendering.');
        if (
            (ownAudio && (!audio || reviewed !== audio)) ||
            (sound.value === 'script' &&
                (!voicePreview ||
                    voicePreview.key !== currentVoiceKey() ||
                    voicePreview.blob !== reviewed))
        )
            throw Error('Listen to the selected voice through to the end before rendering.');
        if (!byId('consent').checked)
            throw Error('Confirm permission to use your portrait or recording.');
        if (portrait.size > 16 * 1048576 || (ownAudio && audio.size > 24 * 1048576))
            throw Error('Choose a portrait under 16 MB and a recording under 24 MB.');
        const preparedPortrait = photoState.ready;
        byId('inputs').disabled = true;
        byId('cancel').hidden = false;
        byId('status').textContent = 'Checking the recording…';
        const voice = ownAudio ? audio : voicePreview.blob;
        const context = new AudioContext();
        let duration;
        try {
            duration = (await context.decodeAudioData(await voice.arrayBuffer())).duration;
        } finally {
            await context.close();
        }
        if (duration < 1 || duration > 30.02)
            throw Error(
                sound.value === 'script'
                    ? 'This script is outside the 1–30 second range. Adjust the words and generate again.'
                    : 'Choose a recording between 1 and 30 seconds.',
            );
        byId('status').textContent = 'Starting the rendering engine…';
        enginePromise ??= loadEngine().catch((error) => {
            enginePromise = undefined;
            throw error;
        });
        const engine = await enginePromise;
        await engine.register(preparedPortrait);
        const blob = await engine.speak(voice, { seed: 187, headMotion: 0.38 });
        if (downloadUrl) URL.revokeObjectURL(downloadUrl);
        downloadUrl = URL.createObjectURL(blob);
        byId('player').src = downloadUrl;
        byId('download').href = downloadUrl;
        projectUpload = { blob };
        byId('share-film').hidden = !navigator.canShare?.({
            files: [new File([blob], 'final-frame.mp4', { type: 'video/mp4' })],
        });
        byId('format-download').hidden = true;
        byId('save-project').hidden = !projectAvailable;
        byId('save-project').disabled = false;
        byId('result').hidden = false;
        byId('status').textContent = 'Your speaking video is ready.';
    } catch (error) {
        byId('status').textContent =
            error.message ||
            'The render failed. Try a single, well-lit face and a clear voice recording.';
    } finally {
        byId('cancel').hidden = true;
        byId('inputs').disabled = false;
    }
};

let recorded, recorder, recordingUrl, recordingTimer;
byId('mic').onclick = async () => {
    if (recorder?.state === 'recording') {
        recorder.stop();
        return;
    }
    let stream;
    try {
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
            throw Error('This device can upload an existing voice recording.');
        byId('mic').disabled = true;
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recorder = new MediaRecorder(stream);
        const parts = [];
        recorder.ondataavailable = (e) => {
            if (e.data.size) parts.push(e.data);
        };
        recorder.onstop = () => {
            clearTimeout(recordingTimer);
            stream.getTracks().forEach((track) => track.stop());
            recorded = new Blob(parts, { type: recorder.mimeType });
            if (recordingUrl) URL.revokeObjectURL(recordingUrl);
            recordingUrl = URL.createObjectURL(recorded);
            byId('take-player').src = recordingUrl;
            byId('take-player').hidden = false;
            byId('mic').textContent = 'Record another take';
            syncRender();
            byId('status').textContent = 'Play your recording to the end before rendering.';
        };
        byId('result').hidden = true;
        reviewed = undefined;
        recorder.start();
        recordingTimer = setTimeout(() => {
            if (recorder.state === 'recording') recorder.stop();
        }, 29800);
        byId('render').disabled = true;
        byId('mic').textContent = 'Stop recording';
        byId('status').textContent = 'Recording your voice…';
    } catch (error) {
        stream?.getTracks().forEach((track) => track.stop());
        byId('status').textContent = error.message || 'Could not open the microphone.';
    } finally {
        byId('mic').disabled = false;
    }
};

let voicePreview;
const scriptPlayer = byId('script-player');

function clearVoicePreview() {
    if (!voicePreview) return;
    scriptPlayer.pause();
    scriptPlayer.removeAttribute('src');
    scriptPlayer.load();
    scriptPlayer.hidden = true;
    URL.revokeObjectURL(voicePreview.url);
    voicePreview = undefined;
    byId('result').hidden = true;
    syncRender();
}
function currentVoiceKey() {
    return JSON.stringify([byId('stock-voice').value, byId('script').value.trim()]);
}
byId('script').addEventListener('input', clearVoicePreview);
byId('stock-voice').addEventListener('change', clearVoicePreview);
sound.addEventListener('change', clearVoicePreview);

byId('preview-voice').onclick = async () => {
    byId('inputs').disabled = true;
    try {
        const key = currentVoiceKey();
        if (voicePreview?.key !== key) {
            clearVoicePreview();
            const blob = await synthesize();
            voicePreview = { key, blob, url: URL.createObjectURL(blob) };
        }
        scriptPlayer.src = voicePreview.url;
        scriptPlayer.hidden = false;
        byId('status').textContent = 'Listen through to the end before rendering.';
        await scriptPlayer.play().catch(() => {});
    } catch (error) {
        byId('status').textContent = error.message || 'Could not preview this voice.';
    } finally {
        byId('inputs').disabled = false;
    }
};

async function synthesize() {
    if (voicePreview?.key === currentVoiceKey()) return voicePreview.blob;
    const script = byId('script').value.trim();
    if (!script) throw Error('Enter the words you want the performer to speak.');
    byId('status').textContent = 'Preparing the local stock voice…';
    const worker = new Worker('./speech-worker.js', { type: 'module' });
    try {
        return await new Promise((resolve, reject) => {
            worker.onerror = (event) =>
                reject(Error(event.message || 'Could not start the local speech model.'));
            worker.onmessage = ({ data }) => {
                if (data.status) byId('status').textContent = data.status;
                else if (data.error) reject(Error(data.error));
                else resolve(data.audio);
            };
            worker.postMessage({ script, voice: byId('stock-voice').value });
        });
    } finally {
        worker.terminate();
    }
}

async function loadEnrolledPresenter() {
    byId('inputs').disabled = true;
    try {
        byId('status').textContent = 'Loading your enrolled portrait and recording…';
        const response = await fetch('/api/studio/presenter', {
            cache: 'no-store',
        });
        const profile = await response.json();
        if (!response.ok) throw Error(profile.error);
        const [photo, audio] = await Promise.all([sample(profile.portrait), sample(profile.recording)]);
        for (const [id, blob] of [
            ['photo', photo],
            ['audio', audio],
        ]) {
            const data = new DataTransfer();
            data.items.add(new File([blob], id, { type: blob.type }));
            byId(id).files = data.files;
        }
        projectAvailable = true;
        sound.value = 'upload';
        updateForm();
        byId('status').textContent =
            'Your enrolled files are ready. You can also replace the recording with a new take.';
    } catch (error) {
        byId('status').textContent =
            error.message || 'Could not load your enrolled files. You can choose them from your device.';
    } finally {
        byId('inputs').disabled = false;
    }
}
if (new URL(location.href).searchParams.get('enrolled') === '1') loadEnrolledPresenter();
else updateForm();

async function workspaceRequest(body) {
    const response = await fetch('/api/studio/presenter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Save failed.');
    return data;
}
byId('save-project').onclick = async () => {
    const take = projectUpload;
    if (!projectAvailable || !take || take.saving) return;
    const button = byId('save-project');
    take.saving = true;
    button.disabled = true;
    byId('status').textContent = 'Saving the finished MP4 to your project…';
    try {
        if (!take.receipt) {
            const digest = await crypto.subtle.digest('SHA-256', await take.blob.arrayBuffer());
            const checksum = Array.from(new Uint8Array(digest), (n) =>
                n.toString(16).padStart(2, '0'),
            ).join('');
            const ticket = await workspaceRequest({
                operation: 'begin',
                bytes: take.blob.size,
                checksum,
            });
            const response = await fetch(ticket.uploadUrl, {
                method: 'POST',
                body: take.blob,
                headers: { 'Content-Type': 'video/mp4' },
                credentials: 'omit',
                redirect: 'error',
            });
            if (!response.ok) throw Error('Storage could not receive the film. Try saving again.');
            const { storageId } = await response.json();
            take.receipt = { ticketId: ticket.ticketId, storageId };
        }
        await workspaceRequest({ operation: 'finish', ...take.receipt });
        if (take === projectUpload) byId('status').textContent = 'Saved to your presenter project.';
    } catch (error) {
        if (take === projectUpload) {
            byId('status').textContent = error.message || 'Could not save the film.';
            button.disabled = false;
        }
    } finally {
        take.saving = false;
    }
};

let formattedUrl;
byId('share-film').onclick = async () => {
    if (!projectUpload) return;
    try {
        await navigator.share({
            files: [
                new File([projectUpload.blob], 'final-frame.mp4', {
                    type: 'video/mp4',
                }),
            ],
        });
    } catch (error) {
        if (error.name !== 'AbortError')
            byId('status').textContent = 'Sharing is unavailable. Download the MP4 to your device.';
    }
};
byId('frame-format').onchange = () => {
    byId('format-download').hidden = true;
};
byId('format-film').onclick = async () => {
    const take = projectUpload;
    if (!take) return;
    const button = byId('format-film'),
        select = byId('frame-format'),
        save = byId('format-download');
    button.disabled = true;
    select.disabled = true;
    save.hidden = true;
    let input;
    try {
        const { Input, BlobSource, MP4, Output, Mp4OutputFormat, BufferTarget, Conversion } =
            await import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/dist/bundles/mediabunny.min.mjs');
        const [width, height] = select.value.split('x').map(Number);
        input = new Input({
            formats: [MP4],
            source: new BlobSource(take.blob),
        });
        const target = new BufferTarget();
        const conversion = await Conversion.init({
            input,
            output: new Output({
                format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
                target,
            }),
            video: { width, height, fit: 'contain', codec: 'avc' },
            audio: { codec: 'aac' },
        });
        if (!conversion.isValid || conversion.discardedTracks.length)
            throw Error(
                'This device cannot export this format with sound. Your original MP4 is available above.',
            );
        conversion.onProgress = (p) => {
            if (take === projectUpload)
                byId('status').textContent = 'Formatting the video · ' + Math.round(p * 100) + '%';
        };
        await conversion.execute();
        if (take !== projectUpload) return;
        if (formattedUrl) URL.revokeObjectURL(formattedUrl);
        formattedUrl = URL.createObjectURL(new Blob([target.buffer], { type: 'video/mp4' }));
        save.href = formattedUrl;
        save.download = 'final-frame-' + select.value + '.mp4';
        save.hidden = false;
        byId('status').textContent = 'Your formatted video is ready.';
    } catch (error) {
        if (take === projectUpload)
            byId('status').textContent = error.message || 'Could not format this video.';
    } finally {
        input?.dispose();
        button.disabled = false;
        select.disabled = false;
    }
};
