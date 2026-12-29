import {
    accountFields,
    check,
    checkDate,
    InputError,
    isId,
    network,
    postPayload,
    rulePayload,
    type Automation,
    type Channel,
    type Command,
    type QueueItem,
} from './campaign';

type ChannelRow = {
    id: string;
    profileId: string;
    username: string;
    displayName: string;
    status: string;
    platform: string;
    isActive: boolean;
    isEnabled: boolean;
    needsReconnection: boolean;
};
type RemotePost = {
    id: string;
    externalId?: string;
    content: string;
    scheduledFor: string;
    status: string;
    platforms: { username: string; platform: string }[];
};
type RemoteRule = {
    id: string;
    name: string;
    kind: string;
    status: string;
    trigger?: {
        accountId: string;
        type: string;
        filter?: { right?: { keywords?: string[] } };
        postId?: string;
    };
    orTriggers?: { type: string }[];
    graph?: { nodes: { id: string; type: string; config?: { text?: string } }[] };
};
function cleanRule(item: RemoteRule): Automation | null {
    const trigger = item.trigger,
        nodes = item.graph?.nodes ?? [];
    if (
        item.kind !== 'comment' ||
        !item.name.startsWith('Final Frame · ') ||
        !isId(item.id) ||
        !trigger ||
        !isId(trigger.accountId) ||
        !['comment.keyword', 'story.reply'].includes(trigger.type) ||
        !nodes.length ||
        nodes.some((n) => !['messages.send', 'comments.reply'].includes(n.type)) ||
        trigger.filter?.right?.keywords?.length !== 1
    )
        return null;
    return {
        id: item.id,
        name: item.name,
        status: item.status,
        accountId: trigger.accountId,
        scope:
            trigger.type === 'story.reply'
                ? 'Story replies'
                : trigger.postId
                  ? 'Post ' + trigger.postId
                  : item.orTriggers?.some((o) => o.type === 'dm.keyword')
                    ? 'All posts and incoming DMs'
                    : 'All posts',
        keyword: trigger.filter.right.keywords[0],
        reply: nodes.find((n) => n.id === 'reply')?.config?.text ?? '',
        message: nodes.find((n) => n.id === 'dm')?.config?.text ?? '',
    };
}

// All provider calls use a key supplied for this request. No shared key, background
// token store, redirects, error-body forwarding or arbitrary request paths.
export async function socialAction(cmd: Command, key: string, send: typeof fetch = fetch) {
    check(
        cmd && typeof cmd === 'object' && /^[a-f0-9-]{36}$/i.test(cmd.requestId),
        'Invalid request. Reopen Social studio.',
    );
    check(typeof key === 'string' && /^[!-~]{10,512}$/.test(key), 'Enter a valid Zernio API key.');
    async function call<T>(
        path: string,
        method: 'GET' | 'POST' = 'GET',
        data?: unknown,
        suffix = 'main',
    ): Promise<T> {
        const response = await send('https://api.zernio.com/v2/' + path, {
            method,
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(25000),
            headers: {
                Authorization: 'Bearer ' + key,
                Accept: 'application/json',
                ...(method === 'POST'
                    ? { 'Idempotency-Key': 'ff-' + cmd.requestId + '-' + suffix }
                    : {}),
                ...(data ? { 'Content-Type': 'application/json' } : {}),
            },
            body: data ? JSON.stringify(data) : undefined,
        });
        if (!response.ok) {
            if ([401, 403].includes(response.status))
                throw new InputError('Check your Zernio key and its account permissions.');
            if (response.status === 402)
                throw new InputError('Check your Zernio plan or spending limit.');
            if (response.status === 429)
                throw new InputError('Zernio is busy. Check the queue before trying again.');
            throw new InputError(
                'Zernio could not complete this step (' +
                    response.status +
                    '). Check your account, video format and queue before retrying.',
            );
        }
        return (await response.json()) as T;
    }
    async function channelList() {
        const { data } = await call<{ data: ChannelRow[] }>(
            'accounts?category=social&status=connected&limit=100',
        );
        const list: Channel[] = [];
        for (const row of data)
            if (
                row.status === 'connected' &&
                row.isActive &&
                row.isEnabled &&
                !row.needsReconnection &&
                network(row.platform) &&
                isId(row.id) &&
                isId(row.profileId)
            )
                list.push({
                    id: row.id,
                    profileId: row.profileId,
                    platform: row.platform,
                    name: row.username || row.displayName || row.id,
                });
        return list;
    }
    async function verify(a: Channel) {
        accountFields(a);
        check(
            (await channelList()).some(
                (row) =>
                    row.id === a.id &&
                    row.platform === a.platform &&
                    row.profileId === a.profileId &&
                    row.name === a.name,
            ),
            'The selected account changed. Reconnect to confirm the destination.',
        );
    }
    if (cmd.action === 'accounts') return { accounts: await channelList() };
    if (cmd.action === 'queue') {
        const { data } = await call<{ data: RemotePost[] }>('posts?limit=100&sort=created-desc');
        const queue: QueueItem[] = data
            .filter((p) => p.externalId?.startsWith('ff-'))
            .map((p) => ({
                id: p.id,
                status: p.status,
                date: p.scheduledFor,
                summary: (p.content || 'Video').slice(0, 120),
                channel: p.platforms.map((c) => c.platform + ' · ' + c.username).join(', '),
            }));
        return { queue };
    }
    if (cmd.action === 'rules') {
        const { data } = await call<{ data: RemoteRule[] }>(
            'automations?kind=comment&include=graph&limit=100',
        );
        return { rules: data.map(cleanRule).filter((a) => a !== null) };
    }
    if (cmd.action === 'upload') {
        check(
            Number.isSafeInteger(cmd.size) && cmd.size > 0 && cmd.size <= 512 * 1024 * 1024,
            'Choose an MP4 up to 512 MB.',
        );
        const item = await call<{ id: string; uploadUrl: string }>(
            'media/uploads',
            'POST',
            { filename: 'final-frame.mp4', contentType: 'video/mp4', size: cmd.size },
            'upload',
        );
        check(
            /^https:\/\//.test(item.uploadUrl) && /^[\w-]{1,160}$/.test(item.id),
            'Invalid upload ticket.',
        );
        return { uploadId: item.id, uploadUrl: item.uploadUrl };
    }
    check('confirmed' in cmd && cmd.confirmed === true, 'Review and confirm first.');
    if (cmd.action === 'schedule') {
        check(
            typeof cmd.uploadId === 'string' && /^[\w-]{1,160}$/.test(cmd.uploadId),
            'Upload this video again.',
        );
        checkDate(cmd.draft.date);
        await verify(cmd.account);
        const stored = await call<{ status: string; url: string }>(
            'media/uploads/' + cmd.uploadId + '/complete',
            'POST',
            undefined,
            'complete',
        );
        check(
            stored.status === 'completed' && /^https:\/\//.test(stored.url),
            'Upload did not complete.',
        );
        const post = postPayload(cmd.account, cmd.draft, stored.url, cmd.requestId);
        const test = await call<{ valid: boolean; issues: { severity: string; code?: string }[] }>(
            'posts/validations',
            'POST',
            post,
            'preflight',
        );
        check(
            test.valid && !test.issues?.some((i) => i.severity === 'error'),
            'This network rejected the post. Check your caption, format, account permissions and schedule.',
        );
        // Past dates publish immediately at the provider, so recheck after all I/O.
        checkDate(cmd.draft.date);
        const item = await call<RemotePost>('posts', 'POST', post, 'schedule');
        check(!!item.id && !!item.status, 'Open the queue to confirm the result before trying again.');
        return { id: item.id, status: item.status };
    }
    if (cmd.action === 'create') {
        const body = rulePayload(cmd.account, cmd.rule);
        await verify(cmd.account);
        const item = await call<RemoteRule>('automations', 'POST', body, 'create');
        check(
            item.status === 'paused' && isId(item.id),
            'Check the rule status in Zernio before continuing.',
        );
        return { id: item.id, status: item.status };
    }
    if (cmd.action === 'pause' || cmd.action === 'activate') {
        check(isId(cmd.id), 'Choose a rule.');
        const path = 'automations/' + cmd.id;
        const rule = cleanRule(await call<RemoteRule>(path));
        check(
            rule && rule.status === (cmd.action === 'activate' ? 'paused' : 'active'),
            'Refresh the rules and check the current state.',
        );
        const item = await call<RemoteRule>(path + '/' + cmd.action, 'POST');
        return { id: item.id, status: item.status };
    }
    throw new InputError('Unknown action.');
}
