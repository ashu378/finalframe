import {
    type Project,
    type Item,
    type Asset,
    uid,
    item,
    check,
    frame,
    duration,
    fps,
    putMedia,
} from './model';
import type { CanvasRequest, CanvasKind } from './production/types';

import type { RetouchPlan } from '@/app/studio/editor/design/retouch';
export type Take = {
    protectedFrom?: string;
    labels?: Item[];
    media: string;
    remote?: string;
    offset?: number;
    length?: number;
    input?: string;
    id: string;
};
export type Shot = {
    labelModel?: File;
    labelFinish?: 'auto' | 'chilled' | 'original';
    id: string;
    text: string;
    camera: string;
    seconds: number;
    caption: string;
    image: Take[];
    video: Take[];
    reference?: Take;
    retouch?: Omit<RetouchPlan, 'reference'> & { guide: Take };
    pending?: { kind: CanvasKind; id: string; input: string };
};
export type Story = {
    matchFirst?: boolean;
    script: string;
    look: string;
    shots: Shot[];
    projectId?: string;
    voice?: string;
    reference?: Take;
};
export const maxScenes = 24;
export const films = [
    {
        name: 'Short film',
        look: 'Natural skin texture and practical light. Keep the same cast, wardrobe, locations and eyelines. Understated, conversational acting.',
        script: 'At a café in Douala, a visitor in a tan shirt asks the barista for a flat white without coffee.\nThe barista in a red apron pauses and asks, “Decaf?”\nHe glances at the children’s menu. “Just warm milk.”',
    },
    {
        name: 'Launch film',
        look: 'Precise tabletop camera moves, natural reflections. Keep the product shape, materials and branding identical in every shot.',
        script: 'A black coffee pouch sits beside a hand grinder at sunrise.\nFresh grounds tumble into the paper filter as the kettle steams.\nA cup fills in close-up. End on the original pouch beside the cup.',
    },
    {
        name: 'Creator ad',
        look: 'Candid phone footage with natural indoor light. One creator speaks to the lens, with restrained gestures. Cut to real product use.',
        script: 'At her front door, a creator checks three pockets for her keys.\nShe shows how the clip on her leather bag keeps her keys within reach.\nShe unclips them in one continuous motion and heads out.',
    },
    {
        name: 'Explainer',
        look: 'Clear documentary coverage. Show the actual process and consistent materials. Leave room for added titles.',
        script: 'A farmer turns ripe cocoa pods in a basket at the edge of the field.\nThe opened pods reveal white beans inside.\nA worker spreads fermented brown beans across a drying rack.',
    },
];
export const cameraFor = (i: number) =>
    [
        'Wide establishing shot. Let the action enter the frame.',
        'Medium shot at eye level. Follow the subject gently.',
        'Close-up of the detail that changes the story.',
        'Reverse angle. Hold the reaction before the cut.',
        'A slow lateral move reveals the result.',
        'Locked final composition. Leave a beat at the end.',
    ][i % 6];
export function shot(text = '', i = 0): Shot {
    return { id: uid(), text, camera: cameraFor(i), seconds: 5, caption: '', image: [], video: [] };
}
export function story(script = ''): Story {
    return { script, look: films[0].look, shots: [] };
}
export function breakdown(script: string): Shot[] {
    const clean = script.trim().replace(/\r\n?/g, '\n');
    if (!clean) throw Error('Write a script or choose a starting point.');
    const heading = /^(?=(?:scene|shot|plan|scène)\s*\d+\b|(?:INT|EXT|INT\/EXT)\.\s|\d+[.)]\s)/im;
    // One explicit heading can contain several directions, even across lines.
    // Only infer cuts from prose when the writer hasn't specified the shots.
    const explicit = heading.test(clean);
    let parts = explicit ? clean.split(heading) : clean.split(/\n\s*\n/);
    if (!explicit && parts.length === 1) parts = clean.split('\n');
    if (!explicit && parts.length === 1 && !/^\[\d{1,2}s\]/i.test(clean))
        parts = clean.split(/(?<=[.!?。！？])\s+(?=[\p{Lu}\d“"'])/u);
    const list = parts.map((x) => x.trim()).filter(Boolean);
    if (list.length > maxScenes)
        throw Error('Use up to ' + maxScenes + ' scenes. Separate longer scenes with a blank line.');
    return list.map((v, i) => {
        const line = v.replace(/^(?:(?:scene|shot|plan|scène)\s*\d+\s*[-:.–)]\s*|\d+[.)]\s+)/i, '');
        const seconds = /^\[(\d{1,2})s\]\s*/i.exec(line);
        const s = shot(seconds ? line.slice(seconds[0].length) : line, i);
        if (!s.text.trim() || s.text.length > 950)
            throw Error(
                'Use 1–950 characters in scene ' + (i + 1) + '. Split long scenes with a blank line.',
            );
        if (seconds) s.seconds = Math.min(15, Math.max(1, Number(seconds[1])));
        return s;
    });
}
// A short creative brief can guide several shots without copying dialogue into every take.
export function coverage(idea: string, count: number): Shot[] {
    const subject = idea.trim();
    if (!subject || subject.length > 640)
        throw Error('Use a short idea of up to 640 characters, or choose Script for longer text.');
    const beats = [
        'Establish the main subject in its setting just before the action begins.',
        'Show the first action and what motivates it. Hold on the subject.',
        'Isolate the object or detail that makes this idea distinctive.',
        'Show the consequence of that action from the other side.',
        'Reveal the result in context with one controlled camera move.',
        'End with a clear view of the result and let the motion settle.',
    ];
    const order = count === 3 ? [0, 1, 5] : count === 4 ? [0, 1, 2, 5] : [0, 1, 2, 3, 4, 5];
    return order.map((i) =>
        shot(
            'Brief: ' + subject + '\nThis shot only: ' + beats[i] + (i !== 1 ? ' No dialogue.' : ''),
            i,
        ),
    );
}
// Connected assets follow the order in the project media bin. A single photo can
// also act as a shared identity reference for the remaining shots.
export function linkedStory(p: Project, prompt: string, files: File[]): Story {
    const st = p.story ?? story();
    const linked = p.media.filter((a) => files.includes(a.file));
    const images = linked.filter((a) => a.kind === 'image'),
        videos = linked.filter((a) => a.kind === 'video');
    const voice = linked.find((a) => a.kind === 'audio');
    const script = prompt.trim() || 'Animate this frame naturally.';
    const parts = breakdown(script);
    const count = Math.max(parts.length, images.length, videos.length);
    if (st.shots.length + count > maxScenes) throw Error('Use up to ' + maxScenes + ' scenes.');
    const added = Array.from({ length: count }, (_, i) => {
        const q =
            parts[i] ??
            shot(
                parts.length === 1 ? parts[0].text : 'Continue the action in the connected footage.',
                i,
            );
        const image = images[i],
            video = videos[i];
        return {
            ...q,
            image: image ? [{ id: uid(), media: image.id }] : [],
            video: video ? [{ id: uid(), media: video.id }] : [],
            reference: !image && images.length === 1 ? { id: uid(), media: images[0].id } : undefined,
        };
    });
    return {
        ...st,
        script: [st.script, ...added.map((q) => q.text)].filter(Boolean).join('\n'),
        shots: [...st.shots, ...added],
        voice: st.voice ?? voice?.id,
    };
}
export function pick(s: Shot, kind: CanvasKind, take: Take): Shot {
    return { ...s, [kind]: [take, ...s[kind].filter((t) => t.id !== take.id)] };
}
export function updateShot(p: Project, id: string, modify: (s: Shot) => Shot): Project {
    if (!p.story?.shots.some((s) => s.id === id)) throw Error('This scene no longer exists.');
    return {
        ...p,
        story: { ...p.story, shots: p.story.shots.map((s) => (s.id === id ? modify(s) : s)) },
    };
}
export function assetFor(p: Project, take?: Take) {
    return p.media.find((m) => m.id === take?.media);
}
export function inputFor(p: Project, s: Shot, kind: CanvasKind) {
    if (kind === 'video') return s.image[0];
    const root = p.story?.shots[0];
    const linked = p.story?.matchFirst && root && root.id !== s.id ? root.image[0] : undefined;
    return s.retouch?.guide || s.reference || p.story?.reference || linked;
}
export function needsFirst(p: Project, s: Shot) {
    const st = p.story,
        root = st?.shots[0];
    return !!(
        st?.matchFirst &&
        root &&
        root.id !== s.id &&
        !s.retouch &&
        !s.reference &&
        !st.reference &&
        (!root.image.length || outdated(p, root, 'image'))
    );
}
export function signature(p: Project, s: Shot, k: CanvasKind) {
    return JSON.stringify([
        p.format,
        p.story?.look,
        s.text,
        s.camera,
        k === 'video' ? s.seconds : 0,
        inputFor(p, s, k)?.id,
    ]);
}
export function outdated(p: Project, s: Shot, kind: CanvasKind): boolean {
    if (kind === 'image' && s.retouch) return true;
    const take = s[kind][0];
    return !!take?.input && take.input !== signature(p, s, kind);
}
export function requestFor(p: Project, s: Shot, kind: CanvasKind): CanvasRequest {
    const st = p.story!;
    const n = st.shots.indexOf(s) + 1;
    if (s.pending) throw Error('Check the existing job first.');
    if (!s.text.trim()) throw Error('Describe scene ' + n + ' first.');
    const ref = inputFor(p, s, kind);
    if (kind === 'video' && (!ref || outdated(p, s, 'image')))
        throw Error('Choose the current image for scene ' + n + ' first.');
    if (kind === 'image' && needsFirst(p, s))
        throw Error('Finish the first image before matching the next scenes.');
    const image = assetFor(p, ref);
    if (ref && image?.kind !== 'image') throw Error('Reconnect the reference image.');
    if (!ref?.remote && image && image.file.size > 4000000)
        throw Error('Use a reference under 4 MB. Try a JPEG export from Design.');
    if (kind === 'image' && s.retouch) {
        if (!image || s.retouch.guide.media !== image.id)
            throw Error('Reconnect the retouch guide in Design.');
        return {
            kind,
            sceneId: s.id,
            title: 'Retouch · ' + s.retouch.name.slice(0, 55),
            prompt: s.retouch.instruction,
            aspectRatio: '1:1',
            durationSeconds: s.seconds,
            projectTitle: p.name,
            projectId: st.projectId,
            referenceFile: image.file,
        };
    }
    const goal =
        kind === 'image'
            ? ref
                ? 'Make one first frame from the reference. Preserve its subject, colors, style and text except where instructed. Compose for the crop.'
                : 'Make a single first frame in the requested style. No contact sheet or added typography. Compose for the crop.'
            : 'Animate the chosen first frame as one continuous live shot. Preserve identity, lighting and screen direction. Use synchronized natural sound and perform any quoted dialogue exactly. No extra gestures or text.';
    const ratio = ({ wide: '16:9', vertical: '9:16', square: '1:1' } as const)[p.format];
    const prompt = [goal, 'Frame ' + ratio + '.', st.look.trim(), s.text.trim(), s.camera.trim()]
        .filter(Boolean)
        .join('\n');
    if (prompt.length > 1800) throw Error('Shorten the scene direction before getting a price.');
    return {
        kind,
        sceneId: s.id,
        title: 'Scene ' + n + ' · ' + s.text.slice(0, 55),
        prompt,
        durationSeconds: s.seconds,
        aspectRatio: ratio,
        projectTitle: p.name,
        projectId: st.projectId,
        ...(ref?.remote
            ? { firstFrameAssetId: ref.remote }
            : image
              ? { referenceFile: image.file }
              : {}),
    };
}
// Keep the exact local first-frame model alongside the image. Only the
// flattened image and regular scene directions enter the provider request.
export function productScene(p: Project, image: Asset, model: File) {
    const format =
        image.width === image.height ? 'square' : image.width > image.height ? 'wide' : 'vertical';
    const st = p.story ?? story();
    if (st.shots.some((s) => s.pending)) throw Error('Collect the queued scenes first.');
    if (st.shots.length >= maxScenes) throw Error('Use up to 24 scenes.');
    if ((p.items.length || st.shots.length) && format !== p.format)
        throw Error('Match the 3D frame to this edit’s ' + p.format + ' format first.');
    const q = shot(
        'Film a product reveal. Let the light move across the set. Keep the packaging and lettering intact. If water splashes, let it cross the front and back, leave droplets on contact and clear the label for the final shot.',
    );
    q.camera =
        'A gentle push in. Keep the entire product visible, label facing the camera throughout.';
    q.labelModel = model;
    q.image = [{ id: uid(), media: image.id }];
    return check({
        ...p,
        format,
        story: {
            ...st,
            look: st.shots.length
                ? st.look
                : 'Premium tabletop commercial with realistic reflections, material texture and natural sound.',
            script: [st.script, q.text].filter(Boolean).join('\n'),
            shots: [...st.shots, q],
        },
    });
}
export function protectedTake(
    p: Project,
    id: string,
    original: Take,
    corrected: Asset,
    model: File,
) {
    const current = p.story?.shots.find((q) => q.id === id)?.video[0];
    if (current?.id !== original.id || original.protectedFrom || corrected.kind !== 'video')
        throw Error('Select the original video take first.');
    const take: Take = {
        id: uid(),
        media: corrected.id,
        protectedFrom: original.id,
        input: original.input,
        offset: original.offset,
        length: original.length,
        labels: original.labels,
    };
    return check(
        updateShot(putMedia(p, [corrected], false), id, (q) =>
            pick({ ...q, labelModel: model }, 'video', take),
        ),
    );
}
export function attachRetouch(p: Project, guide: Asset, plan: RetouchPlan, id?: string): Project {
    const st = p.story ?? story();
    if (st.shots.some((q) => q.pending))
        throw Error('Collect current jobs before changing a reference.');
    if (!id && st.shots.length >= maxScenes) throw Error('Use up to 24 scenes.');
    if (
        guide.kind !== 'image' ||
        guide.file.size > 4000000 ||
        !plan.instruction.trim() ||
        plan.instruction.length > 1800
    )
        throw Error('Use a smaller guide or shorter edit instructions.');
    const edit = {
        guide: { id: uid(), media: guide.id },
        name: plan.name,
        original: plan.original,
        mask: plan.mask,
        instruction: plan.instruction,
    };
    if (id) return updateShot(p, id, (s) => ({ ...s, retouch: edit }));
    const q = shot(
        'Animate the edited image naturally. Preserve the subject, design and framing.',
        st.shots.length,
    );
    return {
        ...p,
        story: {
            ...st,
            script: [st.script, q.text].filter(Boolean).join('\n'),
            shots: [...st.shots, { ...q, retouch: edit }],
        },
    };
}
export function connectResult(
    p: Project,
    id: string,
    kind: CanvasKind,
    m: Asset,
    input?: string,
    remote?: string,
) {
    if (m.kind !== kind) throw Error('Choose a matching ' + kind + ' file.');
    const source = p.media.some((a) => a.id === m.id) ? p : putMedia(p, [m], false);
    return updateShot(source, id, (s) => {
        if (kind === 'image' && s.retouch) {
            // The stored provider image is only a square proposal. Video must use the
            // actual finished local composite. Keep the old takes for comparison.
            const old = s.video.map((t) => (t.input ? t : { ...t, input: 'previous frame' }));
            return pick({ ...s, retouch: undefined, video: old, pending: undefined }, kind, {
                id: uid(),
                media: m.id,
            });
        }
        const take = { id: uid(), media: m.id, remote, input };
        return pick({ ...s, pending: undefined }, kind, take);
    });
}
export function missing(p: Project, kind: CanvasKind) {
    return p.story!.shots.filter(
        (s) =>
            !s.pending &&
            (!s[kind].length || outdated(p, s, kind)) &&
            (kind === 'image' || (s.image.length && !outdated(p, s, 'image'))),
    );
}
export function selectedLength(p: Project, s: Shot) {
    const take = s.video[0],
        m = assetFor(p, take);
    if (!m || m.kind !== 'video' || outdated(p, s, 'video') || outdated(p, s, 'image')) return 0;
    return (
        Math.floor(Math.min(m.duration - (take.offset || 0), take.length ?? s.seconds) * fps + 0.0001) /
        fps
    );
}
export function assemble(p: Project, append = false): Project {
    const st = p.story;
    if (!st?.shots.length) throw Error('Add a scene first.');
    if (p.locked.length) throw Error('Unlock the timeline before assembling scenes.');
    const items: Item[] = append ? p.items.slice() : [];
    let at = append ? duration(p) : 0;
    const start = at;
    for (const [i, s] of st.shots.entries()) {
        const take = s.video[0],
            m = assetFor(p, take);
        const length = selectedLength(p, s);
        if (!m || length < 1 / fps || s.pending)
            throw Error('Choose a finished video for scene ' + (i + 1) + '.');
        items.push({ ...item('Video', at, m), length, offset: take.offset ?? 0, fit: 'fill' });
        for (const label of take.labels ?? []) {
            if (label.start >= length || (label.lane === 'Captions' && s.caption.trim())) continue;
            items.push({
                ...label,
                id: uid(),
                start: frame(at + label.start),
                length: Math.min(label.length, frame(length - label.start)),
            });
        }
        if (s.caption.trim())
            items.push({ ...item('Captions', at, undefined, s.caption.trim()), length });
        at = frame(at + length);
    }
    if (st.voice) {
        const voice = p.media.find((m) => m.id === st.voice && m.audio);
        if (!voice) throw Error('Choose a voice recording again.');
        const clip = item('Voice', start, voice);
        items.push({ ...clip, length: Math.min(clip.length, frame(at - start)) });
        for (const c of items) if (c.lane === 'Video' && c.start >= start) c.volume = 0.18;
    }
    return check({
        ...p,
        items,
        hidden: p.hidden.filter((l) => !['Video', 'Voice', 'Captions'].includes(l)),
    });
}
export function removeSource(st: Story | undefined, media: string): Story | undefined {
    if (!st) return;
    const keep = (t: Take) => t.media !== media;
    return {
        ...st,
        reference: st.reference?.media === media ? undefined : st.reference,
        voice: st.voice === media ? undefined : st.voice,
        shots: st.shots.map((s) => ({
            ...s,
            retouch: s.retouch?.guide.media === media ? undefined : s.retouch,
            reference: s.reference?.media === media ? undefined : s.reference,
            image: s.image.filter(keep),
            video: s.video.filter(keep),
        })),
    };
}
export function fromTimeline(p: Project): Story {
    const clips = p.items.filter((c) => c.lane === 'Video').sort((a, b) => a.start - b.start);
    const shots = clips.flatMap((c) => {
        const m = p.media.find((a) => a.id === c.asset);
        if (!m || m.kind !== 'video') return [];
        const count = clips.length === 1 ? Math.min(12, Math.max(1, Math.round(c.length / 10))) : 1;
        return Array.from({ length: count }, (_, i) => {
            const a = frame(c.start + (i * c.length) / count),
                b = frame(c.start + ((i + 1) * c.length) / count);
            const labels = p.items
                .filter(
                    (l) =>
                        (l.lane === 'Captions' || l.lane === 'Titles') &&
                        !p.hidden.includes(l.lane) &&
                        l.start < b &&
                        l.start + l.length > a,
                )
                .map((l) => ({
                    ...l,
                    start: frame(Math.max(l.start - a, 0) * c.rate),
                    length: frame((Math.min(l.start + l.length, b) - Math.max(l.start, a)) * c.rate),
                }))
                .filter((l) => l.length > 0);
            const lines = p.items
                .filter(
                    (l) =>
                        l.lane === 'Captions' &&
                        !p.hidden.includes(l.lane) &&
                        l.start >= a &&
                        l.start < b,
                )
                .sort((x, y) => x.start - y.start)
                .map((l) => l.text)
                .join(' ');
            const text =
                lines || 'Continue the action from ' + m.file.name + ' at ' + a.toFixed(1) + 's.';
            return {
                ...shot(text, i),
                seconds: Math.max(1, Math.min(15, Math.round((b - a) * c.rate))),
                video: [
                    {
                        labels,
                        media: m.id,
                        offset: c.offset + (a - c.start) * c.rate,
                        length: (b - a) * c.rate,
                        id: uid(),
                    },
                ],
            };
        });
    });
    if (!shots.length || shots.length > maxScenes)
        throw Error('Choose a timeline containing 1–24 video clips.');
    return { ...story(shots.map((s) => s.text).join('\n')), shots };
}
