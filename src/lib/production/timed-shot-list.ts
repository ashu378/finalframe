import type { CreateIntent, DirectorPlan } from '../types/database';
import { parseStoryActions } from './story-actions';
import { directShots, ShotDirectionError } from './shot-direction';

function invalid(message: string): never { throw new ShotDirectionError(message); }

/** Authored text only. Never import controls, resource IDs, approvals or a
 * provider receipt from a script. Referenced cast use the normal binding flow.
 * A text audition generates a new performer without sending an identity. */
export function timedShotPlan(intent: CreateIntent, title: string, aspectRatio: string): DirectorPlan {
    const { creatorIntent, script } = intent;
    if (intent.mode !== 'SCRIPT' || creatorIntent?.path !== 'CREATE_VIDEO' || creatorIntent.videoKind !== 'CINEMATIC'
        || !intent.timedShotList || typeof script !== 'string' || !script.trim() || script.length > 24000)
        invalid('Use a cinematic script with a timed shot list of up to 24,000 characters.');
    if (intent.presenter || intent.ugcBrief || intent.inputAssetIds.length || intent.prompt)
        invalid('Timed shots start from text. Remove media, presenters and product details or switch to assisted planning.');
    const [info, ...blocks] = script.trim().replace(/\r\n?/g, '\n').split(/\n[ \t]*\n(?:[ \t]*\n)*/);
    const headers = info.split('\n').map(l => l.trim());
    const setting = /^Setting:\s*(.+)$/i.exec(headers.pop() ?? '')?.[1].trim();
    if (!setting || setting.length > 700 || !headers.length || headers.length > 8 || !blocks.length || blocks.length > 60)
        invalid('Start with one to eight Cast or Audition lines and a Setting line. Separate shots with a blank line.');
    const names = new Set<string>();
    const roles = headers.map(line => {
        const match = /^(Cast|Audition):\s*([^|]+)\|\s*(.+)$/i.exec(line);
        const name = match?.[2].trim(), description = match?.[3].trim();
        if (!name || !description || name.length > 80 || description.length > 220 || names.has(name.toLowerCase()))
            invalid('Give each role a distinct name and a description up to 220 characters, like “Cast: Ada | Woman in a red dress”.');
        names.add(name.toLowerCase());
        return { name, description, audition: /^Audition:/i.test(line) };
    });
    const audition = roles[0].audition;
    if (roles.some(r => r.audition !== audition)) invalid('Choose either a text audition or a referenced cast for this list.');
    if (audition && intent.continuityBibleId) invalid('A text audition needs a project without an existing character guide. Use Cast for a returning character.');
    const style = creatorIntent.visualStyle;
    const visualStyle = [style.id.replaceAll('_', ' ').toLowerCase(), style.notes].filter(Boolean).join('. ');
    const used = new Set<string>();
    let total = 0;
    const shots = blocks.map((block, index) => {
        const [header, description, ...beats] = block.split('\n').map(line => line.trim());
        const match = /^(\d{1,2})\s*s\s*\|\s*(.+)$/i.exec(header);
        const durationSeconds = Number(match?.[1]), label = match?.[2].trim();
        const shot = 'Shot ' + (index + 1);
        if (!label || label.length > 120 || !durationSeconds || durationSeconds > 30 || !description || description.length > 1500 || !beats.length || beats.length > 16)
            invalid(shot + ' needs a header like “6s | The call”, a description and one to sixteen timed actions. Use at most 30 seconds per shot.');
        const actions = beats.map((line, i) => {
            const parsed = /^(\d{1,2}(?:\.\d{1,3})?)\s*[-–]\s*(\d{1,2}(?:\.\d{1,3})?)\s+(.+?)\s+(speaks|reacts|moves):\s*(.+)$/i.exec(line);
            if (!parsed) invalid(shot + ' needs one action per line, like “0-4 Ada speaks: Hello.” or “4-6 Ada reacts: A quiet breath.”');
            const [, from, to, person, verb, action] = parsed;
            const role = roles.find(r => r.name.toLowerCase() === person.trim().toLowerCase());
            if (!role) invalid(shot + ' uses an undeclared role. Use the name from the Cast or Audition line.');
            const startSeconds = Number(from), endSeconds = Number(to);
            if (startSeconds >= endSeconds || endSeconds > durationSeconds || action.length > 1000)
                invalid(shot + ' needs each action inside the shot, with a positive duration and at most 1,000 characters.');
            used.add(role.name);
            const kind = verb.toLowerCase() === 'speaks' ? 'speech' : verb.toLowerCase() === 'reacts' ? 'reaction' : 'action';
            return { id: kind + '-' + (i + 1), subject: role.name, action, startSeconds, endSeconds, beforeSeconds: null };
        });
        const storyActions = parseStoryActions(actions, durationSeconds);
        total += durationSeconds;
        const visible = roles.filter(r => actions.some(a => a.subject === r.name));
        return {
            title: label, durationSeconds, orderIndex: index, requiredAssetIds: [],
            prompt: [description, ...(audition ? visible.map(r => r.name + ' — original fictional performer. ' + r.description) : []),
                ...beats.map(line => line.replace(/^(\d+(?:\.\d+)?\s*[-–]\s*\d+(?:\.\d+)?)/, '$1s'))].join('\n'),
            storyActions, aspectRatio, operation: 'GENERATE', audioPolicy: 'GENERATE' as const,
            resourceBindings: [], dialogueSegments: [],
            entrance: index ? 'CUT' : 'ESTABLISH', closingState: 'Finish the last timed action naturally within the shot.',
        };
    });
    if (total !== intent.requestedDurationSeconds || total < 4 || total > 60)
        invalid('Match the shot lengths to the selected duration, between 4 and 60 seconds in total.');
    if (roles.some(r => !used.has(r.name))) invalid('Each listed role needs a visible action. Put offscreen voices in the shot description.');
    const note = audition ? 'Text-only audition. No face or voice reference is attached. Appearance and voice may change between takes.'
        : 'Approve a character reference and assign it to the relevant shots before generation.';
    const visualDirection = setting + ' Visual style: ' + visualStyle;
    return directShots({
        workflow: intent.workflow ?? 'SOCIAL', visualProductionMode: 'FOOTAGE', graphicCards: [],
        summary: shots.length + ' timed shots with generated sound. ' + note,
        assumptions: [note], questions: [], operations: [{ operation: 'VIDEO_GENERATION', quantity: total, unit: 'second', qualityTier: intent.qualityTier ?? 'STANDARD' }],
        bible: {
            projectContext: { title, duration: total, language: intent.language ?? 'en' },
            characters: audition ? [] : roles.map(({name, description}) => ({name, description})),
            locations: [{name: 'Setting', description: setting}], products: [],
            style: { visualStyle }, story: { script },
        },
        sequences: [{ title, description: setting, orderIndex: 0, scenes: [
            { title, visualDirection, purpose: 'Perform the supplied script in order with the specified timing.', orderIndex: 0, shots },
        ] }],
    }, intent);
}
