export const networks = {
    instagram: 'Instagram',
    youtube: 'YouTube',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    linkedin: 'LinkedIn',
    threads: 'Threads',
    twitter: 'X',
};
export type Network = keyof typeof networks;
export interface Channel {
    id: string;
    platform: Network;
    profileId: string;
    name: string;
}
export const network = (n: unknown): n is Network => typeof n === 'string' && Object.hasOwn(networks, n);
export const direct = (n: Network) => n === 'instagram' || n === 'facebook';
export const supportsReplies = (n: Network) => n !== 'twitter';
export type Visibility = 'public' | 'unlisted' | 'private';
export type Draft = {
    title: string;
    text: string;
    date: string;
    visibility: Visibility;
    audience: 'kids' | 'general' | '';
    synthetic: boolean;
};
export type Rule = {
    keyword: string;
    message: string;
    reply: string;
    incoming: boolean;
    story: boolean;
    postId: string;
};
export type QueueItem = { id: string; summary: string; status: string; date: string; channel: string };
export type Automation = {
    id: string;
    name: string;
    status: string;
    scope: string;
    keyword: string;
    message: string;
    reply: string;
    accountId: string;
};
export type RequestData =
    | { action: 'accounts' | 'queue' | 'rules' }
    | { action: 'upload'; size: number }
    | { action: 'schedule'; account: Channel; draft: Draft; uploadId: string; confirmed: true }
    | { action: 'create'; rule: Rule; account: Channel; confirmed: true }
    | { action: 'activate' | 'pause'; id: string; confirmed: true };
export type Command = RequestData & { requestId: string };
export class InputError extends Error {}
export function check(value: unknown, message: string): asserts value {
    if (!value) throw new InputError(message);
}
export function isId(id: unknown): id is string {
    return typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
}
export function accountFields(a: Channel) {
    check(a && isId(a.id) && isId(a.profileId) && network(a.platform), 'Choose a connected account.');
    return { accountId: a.id, profileId: a.profileId };
}
export function checkDate(date: string) {
    const time = Date.parse(date);
    check(
        typeof date === 'string' &&
            Number.isFinite(time) &&
            new Date(time).toISOString() === date &&
            time > Date.now() + 120000,
        'Choose a time more than two minutes from now.',
    );
}
export function postPayload(account: Channel, draft: Draft, url: string, requestId: string) {
    const { accountId } = accountFields(account);
    const { platform } = account;
    checkDate(draft.date);
    check(
        typeof draft.text === 'string' && draft.text.trim() && draft.text.length <= 5000,
        'Write a caption of up to 5,000 characters.',
    );
    check(
        typeof draft.title === 'string' &&
            draft.title.length <= 100 &&
            typeof draft.synthetic === 'boolean',
        'Check the title and AI disclosure.',
    );
    const ai = draft.synthetic;
    const options: Record<string, unknown> = {};
    if (platform === 'youtube') {
        check(
            draft.title.trim() &&
                ['general', 'kids'].includes(draft.audience) &&
                ['private', 'unlisted', 'public'].includes(draft.visibility),
            'Select a YouTube audience, visibility and title.',
        );
        Object.assign(options, {
            title: draft.title,
            visibility: draft.visibility,
            madeForKids: draft.audience === 'kids',
            containsSyntheticMedia: ai,
        });
    } else if (platform === 'tiktok') {
        // No creator privacy or interaction preferences may be assumed.
        Object.assign(options, { draft: true, videoMadeWithAi: ai, autoAddMusic: false });
    } else if (platform === 'twitter') options.madeWithAi = ai;
    else if (platform !== 'linkedin') options.isAiGenerated = ai;
    return {
        content: draft.text,
        externalId: 'ff-' + requestId,
        scheduledFor: draft.date,
        timezone: 'UTC',
        mediaItems: [{ type: 'video', url }],
        platforms: [
            { platform, accountId, ...(platform === 'linkedin' ? {} : { platformOptions: options }) },
        ],
    };
}
export function rulePayload(account: Channel, rule: Rule) {
    const target = accountFields(account);
    const dm = direct(account.platform);
    check(supportsReplies(account.platform), 'Keyword replies are unavailable for this network.');
    check(
        typeof rule.keyword === 'string' && /^[\p{L}\p{N}_-]{2,40}$/u.test(rule.keyword),
        'Use one keyword of 2 to 40 letters or numbers.',
    );
    check(
        typeof rule.incoming === 'boolean' &&
            typeof rule.story === 'boolean' &&
            typeof rule.postId === 'string',
        'Choose a trigger.',
    );
    check(!rule.story || account.platform === 'instagram', 'Story replies need an Instagram account.');
    check(
        !rule.incoming || (dm && !rule.story && !rule.postId),
        'Inbox replies are only available for account-wide comments on Instagram or Facebook.',
    );
    check(!rule.postId || (!rule.story && isId(rule.postId)), 'Enter a valid scheduled post ID.');
    check(
        typeof rule.message === 'string' && rule.message.length <= 750 && (!dm || rule.message.trim()),
        'Add a direct message of up to 750 characters.',
    );
    check(
        typeof rule.reply === 'string' && rule.reply.length <= 280 && (dm || rule.reply.trim()),
        'Write a public reply of up to 280 characters.',
    );
    const filter = (field: string) => ({
        left: { var: field },
        op: 'matches_text',
        right: { keywords: [rule.keyword], mode: 'word' },
    });
    const publicReply = !!rule.reply.trim() && !rule.story;
    return {
        name: 'Final Frame · ' + rule.keyword,
        status: 'paused',
        trigger: {
            ...target,
            type: rule.story ? 'story.reply' : 'comment.keyword',
            entry: [dm ? 'dm' : 'reply'],
            filter: filter(rule.story ? 'message.text' : 'comment.text'),
            ...(rule.postId ? { postId: rule.postId } : {}),
        },
        ...(rule.incoming
            ? { orTriggers: [{ type: 'dm.keyword', filter: filter('message.text'), entry: ['dm'] }] }
            : {}),
        graph: {
            nodes: [
                ...(dm
                    ? [
                          {
                              id: 'dm',
                              type: 'messages.send',
                              config: { via: 'trigger', text: rule.message.trim() },
                          },
                      ]
                    : []),
                ...(publicReply
                    ? [
                          {
                              id: 'reply',
                              type: 'comments.reply',
                              config: {
                                  text: rule.reply.trim(),
                                  publicReplyPolicy: dm ? 'after_dm' : 'always',
                                  secondsAfterTrigger: 0,
                              },
                          },
                      ]
                    : []),
            ],
            edges: dm && publicReply ? [{ source: 'dm', target: 'reply', sourceHandle: 'sent' }] : [],
        },
    };
}

export function makeCaption(net: Network, title: string, lines: string[]) {
    const body = [...new Set(lines.map((x) => x.trim()).filter(Boolean))];
    const short = net === 'twitter' || net === 'threads' || net === 'tiktok';
    const lead = title.trim();
    return [lead, ...body.filter((x) => x !== lead).slice(0, short ? 1 : net === 'youtube' ? 6 : 3)]
        .filter(Boolean)
        .join(short ? '\n' : '\n\n');
}

export function reminder(name: string, text: string, start: Date, id: string) {
    const encode = (x: string) =>
        x
            .replace(/\\/g, '\\\\')
            .replace(/\r\n?|\n/g, '\\n')
            .replace(/([,;])/g, '\\$1');
    const stamp = (d: Date) =>
        d
            .toISOString()
            .replace(/[-:]/g, '')
            .replace(/\.\d+Z$/, 'Z');
    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Final Frame//Post reminder//EN',
        'BEGIN:VEVENT',
        'UID:' + id + '@usefinalframe.com',
        'DTSTAMP:' + stamp(new Date()),
        'DTSTART:' + stamp(start),
        'DURATION:PT15M',
        'SUMMARY:' + encode(name),
        'DESCRIPTION:' + encode(text),
        'BEGIN:VALARM',
        'TRIGGER:-PT10M',
        'ACTION:DISPLAY',
        'DESCRIPTION:Prepare post',
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
    ].join('\r\n');
}

// Cameroon uses UTC+01:00 year-round. Reject skipped clock times on the device.
export function scheduledInstant(input: string, cameroon: boolean) {
    if (!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/.test(input)) return '';
    const date = new Date(input + (cameroon ? ':00+01:00' : ''));
    if (!Number.isFinite(date.getTime())) return '';
    const offset = cameroon ? 60 : -date.getTimezoneOffset();
    if (new Date(date.getTime() + offset * 60000).toISOString().slice(0, 16) !== input) return '';
    return date.toISOString();
}
