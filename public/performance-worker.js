/* global Vision, importScripts */
// A classic worker keeps synchronous inference off the editor's UI thread.
// Only fixed, same-origin model paths are accepted. No recording is stored.
const base = self.location.origin + '/vision-1.5.0';
let face, hands, body, surface;
async function prepare(portrait = false) {
    importScripts(base + '/vision_bundle.js');
    const files = await Vision.FilesetResolver.forVisionTasks(base);
    // Three tasks share this binary. Even with HTTP caching disabled, a
    // review only needs to download it once. The object URL is worker-local.
    const binary = await fetch(files.wasmBinaryPath, { mode: 'same-origin', redirect: 'error' });
    if (!binary.ok) throw Error('The tracking engine could not load.');
    const url = URL.createObjectURL(await binary.blob());
    try {
        await startTrackers({ ...files, wasmBinaryPath: url }, portrait);
    } finally {
        URL.revokeObjectURL(url);
    }
}
async function startTrackers(files, portrait) {
    const options = (name) => ({
        baseOptions: { modelAssetPath: base + '/' + name + '.task', delegate: 'CPU' },
        runningMode: portrait ? 'IMAGE' : 'VIDEO',
    });
    face = await Vision.FaceLandmarker.createFromOptions(files, {
        ...options('face_landmarker'),
        numFaces: 2,
        outputFaceBlendshapes: true,
    });
    if (portrait) return;
    hands = await Vision.HandLandmarker.createFromOptions(files, {
        ...options('hand_landmarker'),
        numHands: 2,
    });
    body = await Vision.PoseLandmarker.createFromOptions(files, options('pose_landmarker_lite'));
}
const expressionKeys = [
    'browInnerUp',
    'browOuterUpLeft',
    'browOuterUpRight',
    'browDownLeft',
    'browDownRight',
    'cheekSquintLeft',
    'cheekSquintRight',
    'mouthSmileLeft',
    'mouthSmileRight',
    'eyeWideLeft',
    'eyeWideRight',
];
// A small light/dark pattern between the hairline and upper cheeks adds
// appearance information that the generic face mesh does not carry. Align
// with the eyes, ignore the moving mouth and normalize exposure per frame.
let grid;
function contrast(points) {
    const [x, y] = points[33],
        [right, bottom] = points[263];
    const span = Math.hypot(right - x, bottom - y);
    if (span < 32) return;
    grid ??= new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true });
    grid.save();
    grid.clearRect(0, 0, 8, 8);
    grid.translate(4, 4.8);
    grid.scale(7 / span, 7 / span);
    grid.rotate(-Math.atan2(bottom - y, right - x));
    grid.translate(-(x + right) / 2, -(y + bottom) / 2);
    grid.drawImage(surface, 0, 0);
    grid.restore();
    const pixels = grid.getImageData(0, 0, 8, 8).data;
    const cells = [];
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 240) return;
        cells.push(0.25 * pixels[i] + 0.5 * pixels[i + 1] + 0.25 * pixels[i + 2]);
    }
    const mean = cells.reduce((sum, n) => sum + n, 0) / cells.length;
    const deviation = Math.sqrt(cells.reduce((sum, n) => sum + (n - mean) ** 2, 0) / cells.length);
    if (deviation >= 6) return cells.map((v) => Math.max(-2, Math.min(2, (v - mean) / deviation)));
}

function measure(frame, ms, full) {
    const { width: w, height: h } = frame;
    if (!surface || surface.width !== w || surface.height !== h) surface = new OffscreenCanvas(w, h);
    surface.getContext('2d').drawImage(frame, 0, 0);
    // Face and hand meshes have no per-point visibility estimate. Some
    // runtimes fill that optional field with 0. Pose does predict visibility.
    const point = (p) => [p.x * w, p.y * h, 1];
    const result = face.detectForVideo(surface, ms);
    const faces = result.faceLandmarks.map((mesh, i) => {
        const values = Object.fromEntries(
            result.faceBlendshapes[i].categories.map((c) => [c.categoryName, c.score]),
        );
        const points = {};
        for (const n of [
            1, 10, 13, 14, 33, 61, 93, 127, 133, 152, 168, 234, 263, 291, 323, 356, 362, 454,
        ])
            points[n] = point(mesh[n]);
        return {
            points,
            contrast: contrast(points),
            expression: expressionKeys.map((k) => values[k] ?? 0),
        };
    });
    if (!full) return { faces };
    const palms = hands.detectForVideo(surface, ms).landmarks.map((hand) => hand.map(point));
    const skeleton = body
        .detectForVideo(surface, ms)
        .landmarks[0]?.slice(0, 25)
        .map((p) => [p.x * w, p.y * h, p.visibility ?? 0]);
    return { faces, palms, skeleton };
}
self.onmessage = async ({ data }) => {
    try {
        if (data.portrait) {
            await prepare(true);
            const frame = data.image;
            const canvas = new OffscreenCanvas(frame.width, frame.height);
            canvas.getContext('2d').drawImage(frame, 0, 0);
            const result = face.detect(canvas);
            // Only return the measurements needed by the local photo check.
            self.postMessage({ faces: result.faceLandmarks.map(mesh => {
                const points = {};
                for (const id of [1, 10, 13, 14, 33, 61, 133, 152, 168, 234, 263, 291, 362, 454])
                    points[id] = [mesh[id].x * frame.width, mesh[id].y * frame.height];
                return points;
            }) });
        } else if (data.init) {
            await prepare();
            self.postMessage({ ready: true });
        } else self.postMessage(measure(data.image, data.ms, data.full));
    } catch (e) {
        console.warn('Local tracking unavailable', e?.message);
        self.postMessage({ failed: true });
    } finally {
        data.image?.close();
    }
};
