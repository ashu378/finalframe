import { compatiblePhoto } from './photo-input.mjs';

// Shared by the signed-in presenter, production workspace and standalone studio.
// Compare geometry in pixels so a portrait aspect ratio cannot skew the angles.
export function portraitIssue(faces, width, height) {
    if (!faces.length)
        return 'No clear face found. Use a well-lit photo with your eyes and mouth visible.';
    if (faces.length > 1)
        return 'More than one face detected. Choose a new photo of just you, looking into the camera.';
    const p = faces[0];
    if (!Object.values(p).every(([x, y]) => x > 0 && x < width && y > 0 && y < height))
        return 'Part of your face is outside the frame. Include your whole face and shoulders.';
    const distance = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
    const span = distance(33, 263);
    if (span < Math.max(62, Math.min(width, height) * 0.17))
        return 'Your face is too small. Move closer and frame yourself from the chest up.';
    const yaw = Math.abs(distance(33, 1) - distance(263, 1)) / span;
    const pitch = distance(168, 1) / span;
    if (yaw > 0.32 || pitch < 0.18 || pitch > 0.6 || Math.abs(p[33][1] - p[263][1]) > 0.21 * span)
        return 'Face the camera straight on. Keep the lens at eye level and your head upright.';
    if (distance(61, 291) < 0.29 * span || distance(13, 14) > 0.16 * span)
        return 'Choose a photo with your mouth relaxed, unobstructed and nearly closed.';
    return '';
}

// A slow first model download can stall. Retry only worker errors, never a face decision.
async function detectFaces(image, w, h) {
    for (let attempt = 0; attempt < 2; attempt++) {
        // Each transfer consumes its bitmap. Keep the original open until both attempts finish.
        const bitmap = await createImageBitmap(image, {
            resizeWidth: w,
            resizeHeight: h,
            resizeQuality: 'high',
        });
        let worker, timer;
        try {
            worker = new Worker('/performance-worker.js?v=3');
            return await new Promise((resolve, reject) => {
                const stop = () => reject(Error('Face detector failed'));
                timer = setTimeout(stop, 180000);
                worker.onerror = worker.onmessageerror = stop;
                worker.onmessage = ({ data }) =>
                    Array.isArray(data?.faces) ? resolve(data.faces) : stop();
                worker.postMessage({ portrait: true, image: bitmap }, [bitmap]);
            });
        } catch {
            // The next attempt starts after cleanup.
        } finally {
            clearTimeout(timer);
            worker?.terminate();
            bitmap.close();
        }
    }
    throw Error('Photo check unavailable. Check your connection and try again.');
}

export async function checkPortrait(file) {
    if (!file.size || file.size > 16_000_000) throw Error('Choose a photo under 16 MB.');
    file = await compatiblePhoto(file);
    const image = await createImageBitmap(file).catch(() => {
        throw Error('Choose a readable HEIC, HEIF, JPEG, PNG or WebP portrait.');
    });
    try {
        const { width, height } = image;
        if (Math.min(width, height) < 384)
            throw Error('Use a sharper photo at least 384 pixels on each side.');
        const scale = Math.min(1, 1024 / Math.max(width, height));
        const w = Math.round(width * scale),
            h = Math.round(height * scale);
        const faces = await detectFaces(image, w, h);
        const issue = portraitIssue(faces, w, h);
        if (issue) throw Error(issue);
        return { width, height, centerX: faces[0][1][0] / w, centerY: faces[0][1][1] / h };
    } finally {
        image.close();
    }
}

export function portraitFrame({ width, height, centerX, centerY }, choice) {
    const format =
        choice || (width / height > 1.3 ? 'LANDSCAPE' : width / height < 0.8 ? 'VERTICAL' : 'SQUARE');
    const [a, b] = format === 'LANDSCAPE' ? [16, 9] : format === 'VERTICAL' ? [9, 16] : [1, 1];
    const unit = Math.floor(Math.min(width / a, height / b, 1920 / Math.max(a, b)));
    const w = unit * a,
        h = unit * b;
    const sourceW = Math.min(width, (height * a) / b),
        sourceH = Math.min(height, (width * b) / a);
    const x = Math.max(0, Math.min(width - sourceW, centerX * width - sourceW * 0.5));
    const y = Math.max(0, Math.min(height - sourceH, centerY * height - sourceH * 0.44));
    return { format, w, h, x, y, sourceW, sourceH };
}
export async function preparePortrait(source, choice) {
    if (!source.size || source.size > 16_000_000) throw Error('Choose a photo under 16 MB.');
    const file = await compatiblePhoto(source);
    // Validate the uncropped original first. Never remove a bystander to pass the check.
    const original = await checkPortrait(file);
    const { format, w, h, x, y, sourceW, sourceH } = portraitFrame(original, choice);
    if (Math.min(w, h) < 384) throw Error('Choose a larger photo or a different video shape.');
    if (
        w === original.width &&
        h === original.height &&
        ['image/jpeg', 'image/png'].includes(file.type) &&
        file.size < 3500000
    )
        return { file, format, adjusted: source !== file };
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const bitmap = await createImageBitmap(file);
    try {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, x, y, sourceW, sourceH, 0, 0, w, h);
        const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
        if (!jpeg) throw Error('Could not prepare this portrait. Try a JPEG.');
        const prepared = new File([jpeg], 'Presenter.jpg', { type: 'image/jpeg' });
        await checkPortrait(prepared);
        return { file: prepared, format, adjusted: true };
    } finally {
        bitmap.close();
    }
}

export async function decodeVoice(file) {
    if (!file.size || file.size > 15 * 1024 * 1024) throw Error('Choose a recording up to 15 MiB.');
    const ctx = new OfflineAudioContext(1, 1, 32000);
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
        throw Error('Could not read this recording. Try a WAV, MP3 or M4A file.');
    });
    if (buffer.duration < 1) throw Error('Choose at least one second of speech.');
    return buffer;
}

// Keep the original timing, accent and pitch. Convert only the chosen range to mono PCM.
export function voiceClip(buffer, start, end) {
    const rate = buffer.sampleRate;
    const first = Math.round(start * rate),
        last = Math.round(end * rate),
        n = last - first;
    if (!Number.isFinite(n) || first < 0 || last > buffer.length || n < rate || n > rate * 30)
        throw Error('Choose between 1 and 30 seconds of speech within your recording.');
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const data = new DataView(new ArrayBuffer(44 + 2 * n));
    const label = (at, text) => [...text].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
    label(0, 'RIFF');
    data.setUint32(4, 36 + 2 * n, true);
    label(8, 'WAVEfmt ');
    data.setUint32(16, 16, true);
    data.setUint16(20, 1, true);
    data.setUint16(22, 1, true);
    data.setUint32(24, rate, true);
    data.setUint32(28, 2 * rate, true);
    data.setUint16(32, 2, true);
    data.setUint16(34, 16, true);
    label(36, 'data');
    data.setUint32(40, n * 2, true);
    let power = 0,
        clipped = 0;
    for (let i = 0; i < n; i++) {
        let v = 0;
        for (const channel of channels) v += channel[first + i] / channels.length;
        power += v * v;
        if (Math.abs(v) >= 0.999) clipped++;
        data.setInt16(44 + 2 * i, Math.round(32767 * Math.min(1, Math.max(-1, v))), true);
    }
    if (!Number.isFinite(power) || power / n < 0.00001)
        throw Error(
            'This section is silent or too quiet. Select clear speech or record closer to the microphone.',
        );
    if (clipped / n > 0.01)
        throw Error(
            'This section sounds overloaded. Choose a quieter take or move the microphone further away.',
        );
    return new File([data], 'Voice reference.wav', { type: 'audio/wav' });
}

// Suggest a quiet cut between phrases. Never shorten an in-range recording.
export function suggestedEnd(buffer) {
    if (buffer.duration <= 30) return buffer.duration;
    const data = buffer.getChannelData(0),
        rate = buffer.sampleRate;
    let best = Infinity,
        end = 30;
    for (let cs = 2000; cs <= 2990; cs += 5) {
        let energy = 0;
        const mid = Math.round((cs * rate) / 100),
            margin = Math.floor(rate * 0.1);
        for (let i = mid - margin; i < mid + margin; i++) {
            const high = data[i] - 0.88 * data[i - 1];
            energy += high * high;
        }
        if (energy <= best) {
            best = energy;
            end = cs / 100;
        }
    }
    return end;
}
