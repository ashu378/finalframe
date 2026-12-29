// The tracker runs in an isolated worker. Only transient movement measurements
// are used here. No face crops, embeddings, names or recordings are saved.
export const rate = 16;
export type Point = [number, number, number];
export type Detection = {
    faces: { points: Record<number, Point>; contrast?: number[]; expression: number[] }[];
    palms?: Point[][];
    skeleton?: Point[];
};
type Face = {
    x: number;
    y: number;
    scale: number;
    mouth: number;
    expression: number[];
    yaw: number;
    pitch: number;
    shape: number[];
    contrast?: number[];
    frontal: boolean;
};
type Limb = { x: number; y: number; span: number; side?: number; fingers?: number[] };
export type Sample = {
    at: number;
    cut: boolean;
    audio: number;
    speaking: boolean;
    face?: Face;
    multiple: boolean;
    torso?: Limb;
    hands?: Limb[];
    wrists?: Limb[];
};
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const visible = (p: Point, w: number, h: number) =>
    p[2] > 0.6 && p[0] > 0 && p[0] < w && p[1] > 0 && p[1] < h;
export function signal(d: Detection, w: number, h: number) {
    let face: Face | undefined;
    if (d.faces.length === 1) {
        const { points: p, expression } = d.faces[0];
        const scale = distance(p[33], p[263]);
        const yaw = (distance(p[33], p[1]) - distance(p[263], p[1])) / scale;
        const pitch = distance(p[168], p[1]) / scale;
        if (scale >= 18 && [13, 14, 33, 263, 61, 291].every((i) => visible(p[i], w, h))) {
            const ratio = (i: number, j: number) => distance(p[i], p[j]) / scale;
            face = {
                x: p[1][0],
                y: p[1][1],
                scale,
                yaw,
                pitch,
                frontal: Math.abs(yaw) < 0.22 && pitch > 0.2 && pitch < 0.6 && scale >= 32,
                mouth: ratio(13, 14),
                expression,
                contrast: d.faces[0].contrast,
                shape: [
                    ratio(133, 362),
                    ratio(234, 454),
                    ratio(127, 356),
                    ratio(93, 323),
                    ratio(168, 10),
                    pitch,
                ],
            };
        }
    }
    const hands = d.palms?.flatMap((p) => {
        const span = distance(p[0], p[9]);
        if (span < 10 || ![0, 5, 9, 17].every((i) => visible(p[i], w, h))) return [];
        return [
            {
                x: p[0][0],
                y: p[0][1],
                span,
                fingers: [4, 8, 12, 16, 20].map((t) => distance(p[0], p[t]) / span),
            },
        ];
    });
    const p = d.skeleton;
    const wrists: Limb[] = [];
    let torso: Limb | undefined;
    if (p && visible(p[11], w, h) && visible(p[12], w, h)) {
        const span = distance(p[11], p[12]);
        if (span >= 36 && p[11][2] > 0.8 && p[12][2] > 0.8) {
            torso = { x: (p[11][0] + p[12][0]) / 2, y: (p[11][1] + p[12][1]) / 2, span };
            for (const i of [15, 16]) {
                if (visible(p[i], w, h) && p[i][2] > 0.8 && p[i - 2][2] > 0.65)
                    wrists.push({ x: p[i][0], y: p[i][1], span, side: i });
            }
        }
    }
    return { face, multiple: d.faces.length > 1, hands, torso, wrists: d.palms ? wrists : undefined };
}

export const categories = [
    'Lip timing',
    'Expression & head',
    'Hands & body',
    'Character continuity',
] as const;
export type Category = (typeof categories)[number];
export type Alert = { at: number; type: Category; note: string };
export type PerformanceReport = {
    findings: Alert[];
    frames: number;
    multiple: number;
    face: number;
    hand: number;
    pose: number;
    shoulders: number;
    speech: number;
    comparisons: number;
    expressive: number;
    shots: number;
    tracked: number;
};
const avg = (v: number[]) => v.reduce((n, x) => n + x, 0) / v.length;
const range = (v: number[]) => Math.max(...v) - Math.min(...v);
const middle = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const rms = (a: number[], b: number[]) => Math.sqrt(avg(a.map((v, i) => (v - b[i]) ** 2)));
const delta = (a: Limb, b: Limb) => Math.hypot(a.x - b.x, a.y - b.y) / Math.max(a.span, b.span);
const elapsed = (n: number) => Math.round(n * rate);

// Signed offset of the best mouth/voice envelope alignment. Require one
// stable visible face, voice energy, changing mouth shape and improvement over
// the near-zero alignment. A peak is evidence of drift, never proof of words.
export function alignment(mouth: number[], sound: number[]) {
    if (
        mouth.length !== sound.length ||
        mouth.length < elapsed(1.8) ||
        range(mouth) < 0.045 ||
        range(sound) < 9
    )
        return;
    const score = (lag: number) => {
        const x = [],
            y = [];
        for (let i = 0; i < mouth.length; i++) {
            if (i + lag < 0 || i + lag >= sound.length) continue;
            x.push(mouth[i]);
            y.push(sound[i + lag]);
        }
        const a = avg(x),
            b = avg(y);
        let aa = 0,
            bb = 0,
            ab = 0;
        for (let i = 0; i < x.length; i++) {
            aa += (x[i] - a) ** 2;
            bb += (y[i] - b) ** 2;
            ab += (x[i] - a) * (y[i] - b);
        }
        return ab / Math.sqrt(Math.max(aa * bb, 1e-10));
    };
    const near = Math.max(score(-1), score(0), score(1), score(2));
    const scores = Array.from({ length: 17 }, (_, i) => ({ offset: i - 8, confidence: score(i - 8) }));
    const best = scores.sort((a, b) => b.confidence - a.confidence)[0];
    return { ...best, improvement: best.confidence - near };
}

function reversals(values: number[], minimum: number, maxGap: number) {
    let last = values[0],
        low = last,
        high = last,
        direction = 0,
        turns = 0,
        lastTurn = 0;
    for (let i = 1; i < values.length; i++) {
        const x = values[i];
        if (!direction) {
            low = Math.min(x, low);
            high = Math.max(x, high);
            if (high - low < minimum) continue;
            direction = x === high ? 1 : -1;
            last = x;
            lastTurn = i;
        } else if (direction && (x - last) * direction > 0) last = x;
        else if (direction && Math.abs(x - last) >= minimum) {
            turns = i - lastTurn <= maxGap ? turns + 1 : 0;
            last = x;
            direction *= -1;
            lastTurn = i;
        }
        if (turns >= 4) return true;
    }
    return false;
}
// Short generated loops can repeat a subtle gesture without ever crossing
// the head-shake threshold. Compare at least 2.5 cycles, require two changing
// signals and reject static holds and smooth camera moves.
function repeatedPerformance(faces: Face[]) {
    const scale = middle(faces.map((f) => f.scale));
    const signals = [
        faces.map((f) => f.x / scale),
        faces.map((f) => f.y / scale),
        faces.map((f) => f.yaw),
        faces.map((f) => f.pitch),
        faces.map((f) => f.mouth),
        ...faces[0].expression.map((_, i) => faces.map((f) => f.expression[i])),
    ].filter((v, i) => range(v) > (i < 5 ? 0.04 : 0.14));
    if (signals.length < 2) return false;
    const error = (v: number[], lag: number) => {
        let sum = 0;
        for (let i = lag; i < v.length; i++) sum += (v[i] - v[i - lag]) ** 2;
        return sum / (v.length - lag);
    };
    for (let lag = 6; lag <= faces.length / 2.5; lag++) {
        let matches = 0;
        for (const v of signals) {
            const half = error(v, Math.round(lag / 2));
            if (half < 0.0002 || error(v, lag) > 0.25 * half) continue;
            const second = Math.min(error(v, 2 * lag - 1), error(v, 2 * lag), error(v, 2 * lag + 1));
            if (second < 0.35 * half && ++matches >= 2) return true;
        }
    }
    return false;
}
function snap(a: Limb[], b: Limb[], c: Limb[], limit: number) {
    // Never assume a stable hand order across frames.
    if (!a.length || a.length !== b.length || a.length !== c.length) return false;
    return b.some((mid) => {
        const closest = (items: Limb[]) =>
            mid.side != null
                ? items.find((p) => p.side === mid.side)
                : items.reduce((x, y) => (delta(x, mid) < delta(y, mid) ? x : y));
        const left = closest(a),
            right = closest(c);
        if (!left || !right || delta(left, right) > limit * 0.5) return false;
        if (Math.min(delta(left, mid), delta(right, mid)) > limit) return true;
        return (
            left.fingers &&
            mid.fingers &&
            right.fingers &&
            rms(left.fingers, right.fingers) < 0.18 &&
            Math.min(rms(left.fingers, mid.fingers), rms(mid.fingers, right.fingers)) > 0.52
        );
    });
}
function baseline(faces: Face[]) {
    const contrast = faces.flatMap((f) => (f.contrast ? [f.contrast] : []));
    return {
        shape: faces[0].shape.map((_, i) => middle(faces.map((f) => f.shape[i]))),
        contrast:
            contrast.length >= 5
                ? contrast[0].map((_, i) => middle(contrast.map((v) => v[i])))
                : undefined,
    };
}
export function analyse(samples: Sample[], onePresenter = false): PerformanceReport {
    const findings: Alert[] = [];
    const offsets: { at: number; offset: number; confidence: number }[] = [];
    const report: PerformanceReport = {
        findings,
        frames: samples.length,
        face: 0,
        hand: 0,
        pose: 0,
        shoulders: 0,
        multiple: 0,
        speech: 0,
        comparisons: 0,
        expressive: 0,
        shots: 0,
        tracked: 0,
    };
    const flag = (at: number, type: Category, note: string) => {
        if (!findings.some((f) => f.type === type && Math.abs(f.at - at) < 1.7))
            findings.push({ at, type, note });
    };
    let presenter: ReturnType<typeof baseline> | undefined;
    let shot: Sample[] = [];
    function processShot() {
        if (!shot.length) return;
        report.shots++;
        const limbs = shot.filter((s) => s.hands);
        for (let i = 1; i < limbs.length - 1; i++) {
            const [a, b, c] = limbs.slice(i - 1, i + 2);
            if (c.at - a.at > 0.28) continue;
            if (a.torso && b.torso && c.torso && snap([a.torso], [b.torso], [c.torso], 0.26))
                flag(
                    b.at,
                    categories[2],
                    'The upper body jumps and returns. Check shoulder movement and camera shake.',
                );
            if (snap(a.hands!, b.hands!, c.hands!, 1.2))
                flag(
                    b.at,
                    categories[2],
                    'Hand position or finger shape jumps and returns. Check the gesture.',
                );
            if (snap(a.wrists!, b.wrists!, c.wrists!, 0.45))
                flag(
                    b.at,
                    categories[2],
                    'Wrist snaps relative to shoulder width. Check body movement.',
                );
        }
        let track: Sample[] = [];
        let base: ReturnType<typeof baseline> | undefined;
        function evaluate() {
            if (!track.length) return;
            const faces = track.map((s) => s.face!);
            // Compare medians in similar front-facing poses. Adjacent shots may
            // show other cast members unless the creator specifies a solo lead.
            for (let i = 0; i < faces.length; i += rate) {
                const frontal = faces.slice(i, i + rate).filter((f) => f.frontal);
                if (frontal.length < 6) continue;
                const current = baseline(frontal);
                report.tracked++;
                const reference = onePresenter ? presenter : base;
                if (reference) {
                    report.comparisons++;
                    const geometry = rms(current.shape, reference.shape);
                    const tone =
                        current.contrast && reference.contrast
                            ? rms(current.contrast, reference.contrast)
                            : 0;
                    // Brightness by itself cannot flag a character change. Require
                    // both shape and pattern differences for subtle changes.
                    if (geometry > 0.085 || (geometry > 0.04 && tone > 0.6))
                        flag(
                            track[i].at,
                            categories[3],
                            'Frontal appearance changed. Compare the character, camera angle and lighting.',
                        );
                } else if (onePresenter) presenter = current;
                else base = current;
            }
            for (let i = 0; i < track.length; i += 2 * rate) {
                const window = track.slice(i, i + rate * 3);
                if (window.length < rate * 1.25) break;
                const f = window.map((s) => s.face!);
                const mouth = f.map((p) => p.mouth);
                const at = window[0].at;
                if (window.length >= 2 * rate) {
                    report.expressive++;
                    if (
                        reversals(
                            f.map((p) => p.yaw),
                            0.14,
                            10,
                        ) ||
                        reversals(
                            f.map((p) => p.pitch),
                            0.07,
                            10,
                        )
                    )
                        flag(
                            at,
                            categories[1],
                            'Several fast head reversals. Check repeated nodding or shaking.',
                        );
                    else if (repeatedPerformance(f))
                        flag(
                            at,
                            categories[1],
                            'A short movement repeats in a loop. Check head motion and expression.',
                        );
                    const variation = Math.max(
                        ...f[0].expression.map((_, j) => range(f.map((p) => p.expression[j]))),
                    );
                    if (variation < 0.055 && range(mouth) > 0.075)
                        flag(
                            at,
                            categories[1],
                            'Mouth moves but brows, cheeks and eyes barely change. Check the delivery.',
                        );
                }
                const db = window.map((s) => s.audio);
                if (
                    Math.max(...db) < -47 ||
                    window.filter((s) => s.speaking && s.audio > -48).length < rate * 0.7
                )
                    continue;
                if (range(mouth) < 0.028) {
                    if (
                        window.filter((s) => s.speaking && s.audio > -42).length >= rate &&
                        window.some((s) => s.speaking && s.audio > -32)
                    )
                        flag(
                            at,
                            categories[0],
                            'Sound with little visible mouth movement. Check for offscreen speech or a missed line.',
                        );
                    continue;
                }
                const lag = alignment(mouth, db);
                if (!lag) continue;
                report.speech++;
                if (Math.abs(lag.offset) >= 4 && lag.confidence > 0.56 && lag.improvement > 0.24)
                    offsets.push({ at, offset: lag.offset, confidence: lag.confidence });
            }
        }
        for (const s of shot) {
            const prev = track.at(-1)?.face;
            if (
                !s.face ||
                (prev &&
                    (Math.hypot(s.face.x - prev.x, s.face.y - prev.y) > prev.scale * 0.65 ||
                        Math.abs(s.face.scale / prev.scale - 1) > 0.32))
            ) {
                evaluate();
                track = [];
            }
            if (s.face) track.push(s);
        }
        evaluate();
    }
    for (const s of samples) {
        if (s.cut) {
            processShot();
            shot = [];
        }
        shot.push(s);
        if (s.face) report.face++;
        if (s.multiple) report.multiple++;
        if (s.hands?.length) report.hand++;
        if (s.wrists?.length) report.pose++;
        if (s.torso) report.shoulders++;
    }
    processShot();
    // Avoid interpreting one weak peak as an exact offset. Mouth opening
    // can precede sound even in a perfectly timed human performance.
    for (const candidate of offsets) {
        const repeated = offsets.some(
            (other) =>
                other !== candidate &&
                Math.abs(other.at - candidate.at) < 12 &&
                Math.abs(other.offset - candidate.offset) <= 2,
        );
        if (repeated || candidate.confidence > 0.76)
            flag(
                candidate.at,
                categories[0],
                candidate.offset > 0
                    ? 'Sound may lag behind the mouth. Replay with sound.'
                    : 'Mouth movement may lag behind the sound. Replay with sound.',
            );
    }
    findings.sort((a, b) => a.at - b.at);
    return report;
}
