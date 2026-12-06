import { createHash } from 'node:crypto';
import { checkRecut, type FootageIndex, type Recut } from './contract';

export function editMessages(
    index: FootageIndex,
    previous: Recut | null,
    request: string,
) {
    const choices = sourceChoices(index, previous);
    return [
        {
            role: 'system' as const,
            content:
                'Edit the source by selecting entries from choices in playback order. An entry is a possible cut, not a required shot. Each speech entry is a complete utterance. Omit unwanted or duplicate takes. Choose either speech or overlapping scenes as appropriate. For revisions start with the previous entries and preserve settings unless asked to change them. pictureMode must be SOURCE for original picture or CUTAWAY for an explicitly requested visual replacement. pictureSecond is only used for CUTAWAY. When no cutaway is requested, use SOURCE for every cut. Apply the requested horizontal focus to every selected cut. Set trimIn and trimOut to 0 unless asked to shorten a selected entry. focus is horizontal crop from 0 to 1, center 0.5. music is gain from 0 to 0.28. Return JSON only.',
        },
        {
            role: 'user' as const,
            content: JSON.stringify({
                request,
                choices,
                previousSettings: previous && {
                    vertical: previous.vertical,
                    captions: previous.captions,
                    music: previous.music,
                },
                duration: index.duration,
                pauses: index.pauses,
            }),
        },
    ];
}

function sourceChoices(index: FootageIndex, previous: Recut | null) {
    const boundaries = [
        0,
        ...index.changes.filter((t) => t > 0 && t < index.duration),
        index.duration,
    ];
    return [
        ...(previous?.cuts || []).map((cut, i) => ({
            ...cut,
            label: 'Previous cut ' + (i + 1),
        })),
        ...(previous ? [] : index.speech).map((s) => ({
            start: s.start,
            end: s.end,
            visualStart: s.start,
            focus: 0.5,
            label: 'Speech: ' + s.text,
        })),
        ...(previous || index.speech.length ? [] : boundaries.slice(1)).flatMap(
            (end, i) =>
                end - boundaries[i] > 0.1
                    ? [
                          {
                              start: boundaries[i],
                              end,
                              visualStart: boundaries[i],
                              focus: 0.5,
                              label:
                                  'Scene: ' +
                                  (index.visuals?.find(
                                      (v) =>
                                          v.time >= boundaries[i] &&
                                          v.time < end,
                                  )?.candidates[0]?.description ||
                                      'source picture'),
                          },
                      ]
                    : [],
        ),
    ].map((choice, id) => ({ id, ...choice }));
}

export function decisionSchema(index: FootageIndex, previous: Recut | null) {
    return {
        type: 'object',
        additionalProperties: false,
        required: ['cuts', 'captions', 'vertical', 'music'],
        properties: {
            cuts: {
                type: 'array',
                minItems: 1,
                maxItems: 24,
                items: {
                    type: 'object',
                    additionalProperties: false,
                    required: [
                        'choice',
                        'pictureMode',
                        'pictureSecond',
                        'focus',
                        'trimIn',
                        'trimOut',
                    ],
                    properties: {
                        pictureMode: {
                            type: 'string',
                            enum: ['SOURCE', 'CUTAWAY'],
                        },
                        choice: {
                            type: 'integer',
                            enum: sourceChoices(index, previous).map(
                                (c) => c.id,
                            ),
                        },
                        pictureSecond: { type: 'number' },
                        focus: { type: 'number' },
                        trimIn: { type: 'number' },
                        trimOut: { type: 'number' },
                    },
                },
            },
            captions: { type: 'boolean' },
            vertical: { type: 'boolean' },
            music: { type: 'number' },
        },
    };
}

type Decision = {
    cuts: {
        choice: number;
        pictureMode: 'SOURCE' | 'CUTAWAY';
        pictureSecond: number;
        focus: number;
        trimIn: number;
        trimOut: number;
    }[];
    captions: boolean;
    vertical: boolean;
    music: number;
};
// A time explicitly attached to a source cutaway is authoritative. The model
// chooses the affected cut, while the renderer preserves the creator's time.
function requestedPictureSecond(request: string) {
    const matches = Array.from(
        request.matchAll(
            /(?:starting|beginning|cutaway|picture|source)\s+(?:at\s+|from\s+)?(?:source\s+)?(?:seconds?\s+(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:seconds?|s)\b|(\d+):(\d{2}(?:\.\d+)?))/gi,
        ),
    );
    if (matches.length !== 1) return undefined;
    const [, before, after, minutes, seconds] = matches[0];
    return minutes
        ? Number(minutes) * 60 + Number(seconds)
        : Number(before ?? after);
}
export function resolveDecision(
    value: Decision,
    index: FootageIndex,
    previous: Recut | null,
    request: string,
) {
    const specifiedTime = requestedPictureSecond(request);
    const choices = sourceChoices(index, previous);
    if (!Array.isArray(value?.cuts) || value.cuts.length > 24)
        throw new Error('Invalid cut selections.');
    return checkRecut(
        {
            captions: value.captions,
            vertical: value.vertical,
            music: value.music,
            cuts: value.cuts.map((c) => {
                const source = choices[c.choice];
                if (
                    !source ||
                    !['SOURCE', 'CUTAWAY'].includes(c.pictureMode) ||
                    !Number.isInteger(c.choice) ||
                    ![c.trimIn, c.trimOut, c.pictureSecond].every(
                        Number.isFinite,
                    ) ||
                    c.trimIn < 0 ||
                    c.trimOut < 0
                )
                    throw new Error('Invalid source selection.');
                return {
                    start: source.start + c.trimIn,
                    end: source.end - c.trimOut,
                    visualStart:
                        c.pictureMode === 'SOURCE'
                            ? source.visualStart + c.trimIn
                            : (specifiedTime ?? c.pictureSecond),
                    focus: c.focus,
                };
            }),
        },
        index.duration,
    );
}
let inFlight = 0;
export async function localRecut(
    index: FootageIndex,
    previous: Recut | null,
    request: string,
) {
    const address = new URL(process.env.FINALFRAME_LOCAL_EDITOR_URL!);
    if (
        address.protocol !== 'http:' ||
        !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) ||
        address.username ||
        address.password
    )
        throw new Error('Configure a loopback model server on this worker.');
    const model = process.env.FINALFRAME_LOCAL_EDITOR_MODEL;
    if (!model) throw new Error('Configure an exact local editing model.');
    if (inFlight >= 2)
        throw new Error('The editing worker is busy. Please retry shortly.');
    inFlight++;
    try {
        const messages = editMessages(index, previous, request);
        const result = await fetch(new URL('/v1/chat/completions', address), {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(120000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model,
                messages,
                temperature: 0,
                max_tokens: 950,
                chat_template_kwargs: { enable_thinking: false },
                response_format: {
                    type: 'json_schema',
                    json_schema: {
                        name: 'footage_edit',
                        strict: true,
                        schema: decisionSchema(index, previous),
                    },
                },
            }),
        });
        if (!result.ok)
            throw new Error('The local editing model is unavailable.');
        const data = await result.json();
        if (data.model !== model)
            throw new Error('The worker answered with a different model.');
        const edit = resolveDecision(
            JSON.parse(data.choices[0].message.content),
            index,
            previous,
            request,
        );
        const receipt = createHash('sha256')
            .update(JSON.stringify({ model, messages, edit }))
            .digest('hex');
        return { edit, model, receipt };
    } finally {
        inFlight--;
    }
}
