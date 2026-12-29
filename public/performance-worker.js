/* global Vision, importScripts */
// A classic worker keeps synchronous inference off the editor's UI thread.
// Only fixed, same-origin model paths are accepted. No recording is stored.
const base = self.location.origin + '/vision-1.5.0';
let face, hands, body, surface;
async function prepare() {
    importScripts(base + '/vision_bundle.js');
    const files = await Vision.FilesetResolver.forVisionTasks(base);
    const options = (name) => ({
        baseOptions: { modelAssetPath: base + '/' + name + '.task', delegate: 'CPU' },
        runningMode: 'VIDEO',
    });
    face = await Vision.FaceLandmarker.createFromOptions(files, {
        ...options('face_landmarker'),
        numFaces: 2,
        outputFaceBlendshapes: true,
    });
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
        return { points, expression: expressionKeys.map((k) => values[k] ?? 0) };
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
        if (data.init) {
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
