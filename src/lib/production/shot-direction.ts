import type { CreateIntent, DirectorPlan, DirectorShotPlan } from '../types/database';
import type { StoryAction } from './story-actions';

/** The planner can suggest blocking, never asset IDs or authority to spend.
 * Only the editable prompts and timed actions travel to a generation job. */
export const SHOT_DIRECTION_VERSION = 'SHOT_DIRECTION_V1';

type Intent = Pick<CreateIntent, 'creatorIntent' | 'ugcBrief' | 'mode' | 'videoType' | 'presenter' | 'prompt' | 'script'>;
type BeatShot = {
    durationSeconds: number;
    storyActions?: StoryAction[];
    dialogueSegments?: DirectorShotPlan['dialogueSegments'];
    audioPolicy?: string;
    operation?: string;
};
type ProviderShot = DirectorShotPlan & BeatShot & {
    entrance?: 'ESTABLISH' | 'MATCH' | 'TRAVEL' | 'CUT';
    closingState?: string;
};

/** The short-form entry point can carry the entire product brief in plain text.
 * Be conservative about inferring a physical demo from an ad. Never turn a
 * software walkthrough or brand reveal into instructions to manipulate props. */
function asksForProductUse(intent: Partial<Intent>) {
    const description = [intent.prompt, intent.script, intent.ugcBrief?.mainBenefit, intent.ugcBrief?.delivery]
        .filter(v => typeof v === 'string').join(' ').toLowerCase();
    const ad = intent.mode === 'AD' || intent.creatorIntent?.videoKind === 'ADVERTISEMENT' ||
        intent.videoType === 'PRODUCT_SAAS_LAUNCH' || !!intent.ugcBrief || /\b(ugc|ad|advert|advertisement|commercial)\b/.test(description);
    if (!ad || /\b(app|software|saas|website|screen recording|logo only|branding only|title cards only|graphics only)\b/.test(description))
        return false;
    if (/\b(no|without|avoid|skip|never|do not|don['’]t)\b[^.?!]{0,36}\b(demo\w*|show\w*|using|open\w*|clos\w*|zip\w*|interaction|hands?|product use)\b/.test(description))
        return false;
    const manipulation = /\b((un)?zip(s|ping|ped)?|unbox(es|ing)?|pour(s|ing)?|rub(s|bing)?|spray(s|ing)?|fasten(s|ing)?|assembl(es?|ing)|unscrew(s|ing)?|squeez(es?|ing)|apply(ing)?|applies|wear(s|ing)?|try(ing)? on|tries on)\b/;
    const placement = /\b(put|place|insert|drop|pack|slip|tuck|slide)\w*\b[^.!?]{0,64}\b(in|into|inside|onto)\b/;
    const demonstrate = /\b(demonstrat(e|es|ing|ion)|product demo|hands.on|in action|in use|how to use|show\w* how)\b/;
    return manipulation.test(description) || placement.test(description) || demonstrate.test(description);
}

function performanceNeeds(intent: Partial<Intent>) {
    const kind = intent.creatorIntent?.videoKind;
    const speech = intent.ugcBrief?.speechMode;
    const generating = intent.mode !== 'FOOTAGE' && (!intent.creatorIntent || intent.creatorIntent.path === 'CREATE_VIDEO')
        && kind !== 'MOTION_GRAPHICS' && intent.videoType !== 'MOTION_GRAPHICS';
    return {
        generating,
        demonstrate: generating && (intent.ugcBrief?.format === 'DEMONSTRATION' || kind === 'PRODUCT_DEMO' || asksForProductUse(intent)),
        address: generating && (speech === 'ON_CAMERA' || !speech && kind === 'TALKING_HEAD'),
        silent: speech === 'NONE' || speech === 'VOICEOVER',
    };
}

/** Send only relevant instructions. Keep creator content out of the system role. */
export function coverageInstructions(intent: Intent): string {
    const { generating, demonstrate, address } = performanceNeeds(intent);
    const kind = intent.creatorIntent?.videoKind;
    const rules = [
        'For each generated shot use entrance ESTABLISH for the opening, MATCH for consecutive action, TRAVEL for a move through connected spaces, or CUT for a distinct setup. Write closingState as a brief visible tableau (positions, gaze, hands and prop state). For graphics and source edits use CUT and empty closingState.',
        'Use unique timed storyActions IDs within each shot. Prefix with speech- for visible spoken words, reaction- for a response, use- for hands operating an object or a UI interaction, result- for the visible outcome, link- for a spatial transition, action- for other movement. Keep subject names identical to the character list. Offscreen audio never counts as visible speech.',
    ];
    if (!generating) return rules.join(' ');
    rules.push(
        'Before dividing into shots, write the whole playable script in bible.story.script. Give each character a stable appearance and speaking register, each product its physical details, and each location fixed landmarks. Keep character descriptions under 220 characters. Limit scene.visualDirection to the layout, light and screen direction that hold across the scene.',
        'Keep the relevant references, entrance and closing state consistent. For TRAVEL include a link- action crossing a visible landmark. For CUT orient us immediately, using a landmark or explicit change of time. Avoid a new location just to fill the duration.',
        'For visible speech, put exact words and delivery in the shot prompt and schedule each speech- window over the actual line. Separate the listener’s response from the speaker. For requested original dialogue without an assigned voice or recording, select GENERATE audio on a nativeSoundSeconds duration from the matching option. Keep bound dialogue, selected voices and supplied performances on their approved paths. Use SILENT for a separately prepared ON_CAMERA lip-sync take and plan the recording for review.',
    );
    rules.push(
        'Direct the cut before writing the prompts. Mark the exact changing thought behind each line, its first and last audible syllable, a physical listening cue and the moment of reaction. Identify offscreen dialogue in the prompt and never assign that audio to a visible mouth.',
        'Use the fewest continuous setups that cover the action at supported lengths. For original visible dialogue choose native sound from the compatible options, let the speaker finish, then cut on a look, movement or change of intention. Keep a short natural tail where the shot allows. Put insert shots in gaps, never over a required mouth or a product contact.',
        'Write compact, chronological storyActions. Name a visible behaviour, not just an emotion. Use the shot prompt for exact words and indicate who stays silent. Preserve supplied text, accent, location and pronunciation. Keep intentional pauses and user-specified camera moves.',
    );
    if (intent.creatorIntent?.visualStyle.id === 'REALISTIC') rules.push(
        'Choose a motivated light source and stable exposure for each location. Preserve natural skin texture and complexion. Stage ordinary weight shifts instead of repetitive nods or finger flourishes. Give a prop one physically continuous path. Keep only motivated location sound beneath dialogue, synchronizing any contact sound to the visible contact.',
    );
    if (intent.presenter) rules.push(
        'The enrolled portrait and selected voice belong to the same performer. Keep their proportions and vocal identity. Never substitute an invented performer, accent or generic voice. Reserve each visible line for the reviewed portrait and approved speech track.',
    );
    if (kind === 'ADVERTISEMENT' || intent.mode === 'AD') rules.push('When the value of an advertised product depends on using it, include a use- action and a later result-. Preserve any requested format and respect a brief for an announcement without a demonstration.');
    if (demonstrate) rules.push(
        'A demonstration requires FOOTAGE. Allocate a timed use- action for each essential step and a distinct result- after the last use. Show the starting state, uninterrupted contact and changed state at a readable scale. A presenter holding the product, a title card or an icon cannot stand in for the operation.',
        'For example, for a zip pouch show fingers placing keys inside, then pulling the slider until the teeth meet, then the same closed pouch being retrieved. Apply only the steps that prove this product’s actual benefit.',
    );
    if (address) rules.push('Require at least one speech- action with the visible speaker addressing the lens. Keep the mouth in view until the last syllable. Place product close-ups between lines or under an intentional audio bridge.');
    if (kind === 'COMEDY_SKIT' || kind === 'CINEMATIC' || intent.videoType === 'ANIMATED_COMEDY_2D' || intent.videoType === 'CINEMATIC_FILM') {
        rules.push('Stage an immediate want, resistance, a turn that changes what someone does, and a visible consequence. Give the listener a timed reaction- at the turn in a conversation. Let silence convey a decision through behaviour. Avoid spending the opening on travel when the conflict can start earlier.');
    }
    if (intent.creatorIntent?.visualStyle.id === '2D_CARTOON' || intent.videoType === 'ANIMATED_COMEDY_2D') {
        rules.push('For 2D comedy, use original recurring characters with distinct silhouettes, expressive brows and jaw shapes. Stage anticipation, a readable full-body pose change, a deliberately held reaction and a payoff. Design layered backgrounds, contact shadows and consistent line weight. Let the voice performance determine pose and mouth timing.');
    }
    return rules.join(' ');
}

// Give the video model the same timing the editor and review grid receive.
// Never insert another script, turn a voice reference into native dialogue,
// or truncate a creator's words to make room for additional direction.
function performanceScore(shot: ProviderShot, intent: Intent) {
    const actions = [...(shot.storyActions ?? [])].sort((a, b) => a.startSeconds - b.startSeconds);
    if (!actions.length) return [];
    const speech = actions.filter(a => a.id.startsWith('speech-'));
    const native = shot.audioPolicy === 'GENERATE';
    const direct = performanceNeeds(intent).address;
    const animated = intent.creatorIntent?.visualStyle.id === '2D_CARTOON' || intent.videoType === 'ANIMATED_COMEDY_2D';
    const pad = (seconds: number) => Number(seconds.toFixed(3)) + 's';
    const cues = actions.map(a => {
        const line = a.id.startsWith('speech-');
        const kind = line ? 'speaks' : a.id.startsWith('reaction-') ? 'reacts' :
            a.id.startsWith('use-') ? 'contact' : a.id.startsWith('result-') ? 'result' : 'movement';
        const time = pad(a.startSeconds) + '–' + pad(a.endSeconds);
        const deadline = a.beforeSeconds != null ? ' before ' + pad(a.beforeSeconds) : '';
        // Lines live in the approved script. Avoid echoing quotations as a second utterance.
        return time + ' ' + a.subject + ' (' + kind + ')' + deadline +
            (line || shot.prompt.includes(a.action) ? '' : ' ' + a.action);
    });
    const end = speech.reduce((latest, a) => Math.max(latest, a.endSeconds), 0);
    const tail = end > 0 && shot.durationSeconds - end >= .25 &&
        !actions.some(a => a.endSeconds > end);
    return [
        'Blocking in seconds from the start of this shot. These are cues, never spoken text or graphics.\n' + cues.join('\n'),
        speech.length && (direct
            ? 'Address the lens. Leave the lips visible to the final consonant. Let the eyes change before the next thought.'
            : 'Keep the established eyeline and speaker positions. Each response follows the cue that triggered it.'),
        speech.length && !native && 'Keep the performance timed to the separately prepared speech. Do not invent sound or extra words.',
        tail && 'From ' + pad(end) + ' to the cut stay with the natural reaction, without repeating the line.',
        actions.some(a => a.id.startsWith('reaction-')) && (animated
            ? 'Anticipation, one clear change of pose, then a readable hold. Keep the model sheet proportions.'
            : 'Let the listener register the cue first, then change expression once. No reflexive smile or head bob.'),
        actions.some(a => a.id.startsWith('use-')) && native &&
            'Time the prop sound to actual contact, with believable weight and distance. Keep it below the dialogue.',
        actions.some(a => a.id.startsWith('result-')) && 'Hold the changed state in focus long enough to see what worked.',
        intent.creatorIntent?.visualStyle.id === 'REALISTIC' &&
            'Preserve skin texture and natural contrast under the established light. Keep gestures economical and motivated.',
    ].filter((value): value is string => typeof value === 'string');
}

export class ShotDirectionError extends Error {}

/** Compile once, before preview and approval. No hidden rewrite on dispatch.
 * The previous closing state is a staging instruction, never a claim that a
 * prior take or its final frame has actually been supplied to the provider. */
export function directShots(plan: DirectorPlan, intent: Intent): DirectorPlan {
    if (plan.visualProductionMode !== 'FOOTAGE' || !performanceNeeds(intent).generating) return plan;
    const sorted = <T extends { orderIndex: number }>(items: T[]) => [...items].sort((a, b) => a.orderIndex - b.orderIndex);
    const output = structuredClone(plan);
    let previous = '';
    for (const sequence of sorted(output.sequences)) for (const scene of sorted(sequence.scenes)) {
        for (const shot of sorted(scene.shots) as ProviderShot[]) {
            const { entrance, closingState } = shot;
            delete shot.entrance;
            delete shot.closingState;
            if (shot.operation !== 'GENERATE') { previous = ''; continue; }
            if (!entrance || !['ESTABLISH','CUT','MATCH','TRAVEL'].includes(entrance) || !closingState?.trim())
                throw new ShotDirectionError('The director omitted the position of the cast or objects at a cut. Plan the opening and closing frames before generating footage.');
            const actions = shot.storyActions ?? [];
            if (entrance === 'TRAVEL' && !actions.some(a => a.id.startsWith('link-')))
                throw new ShotDirectionError('The move between locations needs a timed action showing how the cast reaches the next space.');
            const continuity = (entrance === 'MATCH' || entrance === 'TRAVEL') && previous;
            const names = new Set(actions.map(action => action.subject.trim().toLowerCase()));
            const cast = output.bible.characters.filter(c => typeof c.name === 'string' && names.has(c.name.trim().toLowerCase())
                && typeof c.description === 'string' && c.description.length <= 220).slice(0, 4);
            const speech = actions.some(a => a.id.startsWith('speech-'));
            const use = actions.some(a => a.id.startsWith('use-'));
            const score = performanceScore(shot, intent);
            shot.prompt = [
                shot.prompt,
                scene.visualDirection && 'Set and light. ' + scene.visualDirection,
                shot.camera && 'Camera. ' + [shot.camera.angle, shot.camera.lens, shot.camera.movement].filter(Boolean).join(', '),
                ...cast.map(c => String(c.name) + ' — ' + String(c.description)),
                continuity && 'Match this opening state from the previous shot. ' + previous,
                entrance === 'TRAVEL' && 'Track the crossing continuously. Keep the exit and destination spatially connected.',
                use && 'Show contact through release without losing the object, contact point or hand behind a cut. Preserve scale, grip and the resulting state.',
                speech && 'Only the named speaker articulates each line. Match expression and breath to the thought. Keep the listener attentive, with a quiet mouth. No repeated nods.',
                speech && shot.audioPolicy === 'GENERATE' && 'Record the scripted lines in sync with the visible speaker. Keep the same vocal register, accent and room tone. No additional speech.',
                'Closing frame. ' + closingState.trim(),
            ].filter(Boolean).join('\n');
            for (const cue of score) {
                if (shot.prompt.length + cue.length + 1 <= 4000) shot.prompt += '\n' + cue;
            }
            previous = closingState.trim();
        }
    }
    return output;
}

/** Validate the timed contract again on the actual editable draft, in playback
 * order. Observing the result in the purchased take remains a separate check. */
export function coverageProblem(intent: Partial<Intent>, shots: BeatShot[], graphicsOnly: boolean): string | undefined {
    const needs = performanceNeeds(intent);
    if (!needs.generating) return;
    if (graphicsOnly) {
        if (needs.address || needs.demonstrate) return 'The brief calls for an on-camera performance or demonstration. Graphics alone cannot show the required footage.';
        return;
    }
    let offset = 0, lastUseEnd = -1, resultStart = -1, speaker = false, reaction = false;
    const speakers = new Set<string>();
    for (const shot of shots) {
        const actions = shot.storyActions ?? [];
        const speech = actions.filter(a => a.id.startsWith('speech-'));
        if (speech.length && needs.silent) return 'The plan adds visible speech to a voiceover-only or speech-free brief. Keep the performance off camera.';
        if (speech.length && shot.operation === 'GENERATE' && shot.audioPolicy !== 'GENERATE' && !shot.dialogueSegments?.length &&
            !intent.presenter && intent.mode !== 'VOICE' && !['ON_CAMERA', 'KEEP_ORIGINAL'].includes(intent.ugcBrief?.speechMode ?? ''))
            return 'The proposed speaker has no voice track. Choose a take with generated dialogue, use an approved voice or set up an on-camera recording.';
        if (speech.length && needs.address && shot.dialogueSegments?.some(line =>
            !speech.some(a => a.startSeconds <= line.startSeconds && a.endSeconds + .001 >= line.startSeconds + line.durationSeconds)))
            return 'The visible speaking window needs to cover the entire approved line, including the final syllable.';
        for (const beat of actions) {
            if (beat.id.startsWith('speech-')) { speaker = true; speakers.add(beat.subject.trim().toLowerCase()); }
            if (beat.id.startsWith('reaction-')) reaction = true;
            if (beat.id.startsWith('use-')) lastUseEnd = Math.max(lastUseEnd, offset + beat.endSeconds);
            if (beat.id.startsWith('result-')) resultStart = Math.max(resultStart, offset + beat.startSeconds);
        }
        offset += shot.durationSeconds;
    }
    const adInUse = (intent.creatorIntent?.videoKind === 'ADVERTISEMENT' || intent.mode === 'AD') && lastUseEnd >= 0;
    if ((needs.demonstrate || adInUse) && (lastUseEnd < 0 || resultStart + .001 < lastUseEnd))
        return 'The director needs to show the product in use and then show the result. Give the interaction and its outcome separate timed actions before making footage.';
    if (needs.address && !speaker)
        return 'The on-camera brief needs a timed speaking action with a visible performer. A voiceover alone cannot satisfy it.';
    if (speakers.size > 1 && !reaction && ['COMEDY_SKIT', 'CINEMATIC'].includes(intent.creatorIntent?.videoKind ?? ''))
        return 'A conversation needs a timed reaction showing how the listener responds to what they heard.';
}
