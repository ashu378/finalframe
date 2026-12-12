/** Observable story beats, not a claim that a provider obeyed its prompt. */
export type StoryAction = { id: string; subject: string; action: string; startSeconds: number; endSeconds: number; beforeSeconds: number | null };
export type StoryActionObservation = { actionId: string; proof?: string; result: 'PASS' | 'FAIL'; observedStartSeconds: number | null; observedEndSeconds: number | null; evidence: string };
// The director marks actions that need a specific kind of evidence. Ordinary
// story actions and retained, unmarked plans keep the existing review form.
const proofRules = {
    use: {
        proof: 'USE_VISIBLE',
        label: 'I saw the product in use from start to finish.',
        guidance: 'Describe the contact or interaction and how the object or screen changed. A drawing, a label or a shot of the finished result alone cannot demonstrate physical use.',
    },
    result: {
        proof: 'RESULT_VISIBLE',
        label: 'I saw the promised result on the same product.',
        guidance: 'Identify what changed and the detail that connects this result to the demonstration.',
    },
    speech: {
        proof: 'SPEECH_ALIGNED',
        label: 'I heard the line and saw the correct speaker deliver it in sync.',
        guidance: 'Play at normal speed with sound. Use the first cut for separately recorded lines. Name a word, how the mouth moved and how the expression matched the voice. Check for repeated nods and hand movement through the cut.',
    },
    link: {
        proof: 'TRANSITION_VISIBLE',
        label: 'I could follow the movement from one space into the next.',
        guidance: 'Describe the exit, the crossing and the arrival. Check that faces, props and the direction of movement stay consistent.',
    },
    reaction: {
        proof: 'REACTION_VISIBLE',
        label: 'I saw the character respond naturally to the cue.',
        guidance: 'Describe the cue and what changed in the face, gaze or posture. Check that the eyeline and location still make sense.',
    },
} as const;

export function actionProofRule(id: string) {
    const kind = /^(use|result|speech|link|reaction)-/i.exec(id)?.[1].toLowerCase();
    return kind ? proofRules[kind as keyof typeof proofRules] : null;
}

export function parseStoryActions(value: unknown, durationSeconds: number): StoryAction[] {
    if (value === undefined) return []; // Retained plans remain readable.
    if (!Array.isArray(value) || value.length > 16) throw new Error('Use at most 16 visible story actions per shot.');
    const ids = new Set<string>();
    return value.map(item => {
        if (!item || typeof item !== 'object') throw new Error('Describe each visible story action.');
        const a = item as StoryAction;
        for (const [name, max] of [['id', 64], ['subject', 200], ['action', 1000]] as const) if (typeof a[name] !== 'string' || !a[name].trim() || a[name].length > max) throw new Error('Give each story action an ID, subject and visible action.');
        if (ids.has(a.id)) throw new Error('Story action IDs must be unique.'); ids.add(a.id);
        if (!Number.isFinite(durationSeconds) || !Number.isFinite(a.startSeconds) || !Number.isFinite(a.endSeconds) || a.startSeconds < 0 || a.endSeconds <= a.startSeconds || a.endSeconds > durationSeconds) throw new Error('Story action timing must fit inside its shot.');
        if (a.beforeSeconds !== null && (!Number.isFinite(a.beforeSeconds) || a.beforeSeconds <= a.startSeconds || a.beforeSeconds > durationSeconds)) throw new Error('The action must be visible before its story deadline.');
        return {id:a.id,subject:a.subject,action:a.action,startSeconds:a.startSeconds,endSeconds:a.endSeconds,beforeSeconds:a.beforeSeconds};
    });
}
export function validateStoryActionObservations(actions: StoryAction[], observations: StoryActionObservation[]) {
    if (observations.length !== actions.length || new Set(observations.map(o => o.actionId)).size !== actions.length) throw new Error('Review every required story action exactly once.');
    const usedEvidence = new Set<string>();
    for (const a of actions) {
        const o = observations.find(o => o.actionId === a.id);
        if (!o || !['PASS','FAIL'].includes(o.result) || typeof o.evidence !== 'string' || o.evidence.trim().length < 12 || o.evidence.length > 2000) throw new Error('Describe what you saw for each action, including missing actions.');
        const rule = actionProofRule(a.id);
        if (rule && o.result === 'PASS') {
            if (o.proof !== rule.proof) throw new Error(rule.guidance);
            const note = o.evidence.trim().toLowerCase().replace(/\s+/g, ' ');
            if (usedEvidence.has(note)) throw new Error('Describe the distinct evidence for each action.');
            usedEvidence.add(note);
        } else if (o.proof !== undefined) throw new Error('Only confirm evidence for a visible, passing action.');
        if (o.result === 'PASS' && (typeof o.observedStartSeconds !== 'number' || typeof o.observedEndSeconds !== 'number' || !Number.isFinite(o.observedStartSeconds) || !Number.isFinite(o.observedEndSeconds) || o.observedStartSeconds < a.startSeconds || o.observedEndSeconds > a.endSeconds || o.observedEndSeconds <= o.observedStartSeconds || a.beforeSeconds !== null && o.observedStartSeconds >= a.beforeSeconds)) throw new Error('A passing action needs observed timing inside its required window and before its story deadline.');
    }
    return observations.every(o => o.result === 'PASS');
}
export function storyActionPrompt(actions: StoryAction[]) {
    return actions.length ? '\nRequired visible story actions (dialogue alone does not satisfy these):\n' + actions.map(a => `${a.id}: ${a.subject}: ${a.action} Visible between ${a.startSeconds}s and ${a.endSeconds}s${a.beforeSeconds === null ? '' : `; must begin BEFORE ${a.beforeSeconds}s`}.`).join('\n') : '';
}

/** Exact renderer frames. A split is harmless only if both source time and
 * edit time stay continuous throughout the witnessed movement. A freeze
 * doesn't extend the number of real frames. Never treat a graphic as video. */
export type StoryCutItem = {
    kind: string;
    assetId?: string;
    shotVersionId?: string;
    startFrame: number;
    durationInFrames: number;
    trimStartInFrames?: number;
    holdAfterFrame?: number;
    opacity?: number;
    volume?: number;
};
export type StoryCutAudio = {
    role?: string;
    sourceAudioRestoration?: unknown;
    startFrame: number;
    durationInFrames: number;
    volume?: number;
};

export function cutRetainsActions(
    observations: readonly StoryActionObservation[],
    items: readonly StoryCutItem[],
    assetId: string,
    fps: number,
    sound?: {native: boolean; tracks: readonly StoryCutAudio[]},
) {
    if (!Number.isFinite(fps) || fps <= 0) return false;
    const ranges = items.flatMap(item => {
        if (item.kind !== 'video' || item.assetId !== assetId || (item.opacity ?? 1) <= 0) return [];
        const start = item.trimStartInFrames ?? 0;
        const duration = Math.min(item.durationInFrames, item.holdAfterFrame ?? item.durationInFrames);
        if (![start, duration, item.startFrame].every(Number.isSafeInteger) || start < 0 || duration <= 0 || item.startFrame < 0) return [];
        return [{ start, end: start + duration, offset: item.startFrame - start }];
    }).sort((a, b) => a.offset - b.offset || a.start - b.start);
    const spans: typeof ranges = [];
    for (const range of ranges) {
        const last = spans[spans.length - 1];
        if (last && last.offset === range.offset && last.end >= range.start) last.end = Math.max(last.end, range.end);
        else spans.push(range);
    }
    // This is a timing check only. A real person still verifies the words
    // against the face. A music bed cannot stand in for removed dialogue.
    const voices = [
        ...(sound?.native ? items.filter(item => item.kind === 'video' && item.assetId === assetId) : []),
        ...(sound?.tracks.filter(t => t.role === 'dialogue' || t.sourceAudioRestoration) ?? []),
    ].filter(t => (t.volume ?? 1) > 0).sort((a,b) => a.startFrame - b.startFrame);
    function hasSpeech(start: number, end: number) {
        let through = start;
        for (const voice of voices) {
            if (voice.startFrame > through) break;
            through = Math.max(through, voice.startFrame + voice.durationInFrames);
            if (through >= end) return true;
        }
        return false;
    }
    let previousStart = -1;
    const ordered = [...observations].sort((a, b) => Number(a.observedStartSeconds) - Number(b.observedStartSeconds));
    for (const o of ordered) {
        if (o.result !== 'PASS' || o.observedStartSeconds === null || o.observedEndSeconds === null) return false;
        const start = Math.floor(o.observedStartSeconds * fps + 1e-7);
        const end = Math.max(start + 1, Math.ceil(o.observedEndSeconds * fps - 1e-7));
        // Choose the earliest occurrence in edit order. Repeats or additional
        // cutaways are fine if the complete sequence is still present.
        const span = spans.find(s => s.start <= start && s.end >= end && s.offset + start >= previousStart &&
            (o.proof !== 'SPEECH_ALIGNED' || hasSpeech(s.offset + start, s.offset + end)));
        if (!span) return false;
        previousStart = span.offset + start;
    }
    return true;
}
