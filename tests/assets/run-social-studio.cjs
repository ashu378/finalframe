const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const { postPayload, rulePayload, reminder, scheduledInstant, networks } = load(
    'src/lib/social/campaign.ts',
);
const { socialAction } = load('src/lib/social/zernio.ts');
const key = 'mock-secret-in-tests-only',
    uuid = crypto.randomUUID(),
    id = '1'.repeat(24),
    profileId = '2'.repeat(24);
const account = { platform: 'instagram', name: 'Demo', id, profileId };
const channel = {
    ...account,
    status: 'connected',
    username: account.name,
    isActive: true,
    isEnabled: true,
    accessToken: 'never disclose',
};
const rule = {
    keyword: 'GUIDE',
    message: 'Here is the guide.',
    reply: 'Check your inbox.',
    incoming: true,
    story: false,
    postId: '',
};
const draft = {
    date: new Date(Date.now() + 3600_000).toISOString(),
    title: 'Sample',
    text: 'Caption',
    visibility: 'private',
    audience: 'general',
    synthetic: true,
};
const date = scheduledInstant('2030-01-01T12:00', true);
assert.equal(date, '2030-01-01T11:00:00.000Z');
assert.equal(scheduledInstant('2028-13-99T02:11', true), '');
assert(!reminder('a\nBEGIN:VEVENT', 'b\nEND:VEVENT', new Date(date), 'ab').includes('a\nBEGIN'));
for (const platform of Object.keys(networks)) {
    const post = postPayload({ ...account, platform }, draft, 'https://example.invalid/media', uuid);
    assert.equal(post.platforms[0].accountId, id);
    assert.equal(post.scheduledFor, draft.date);
    assert.equal(post.publishNow, undefined);
    if (platform === 'tiktok') assert.equal(post.platforms[0].platformOptions.draft, true);
    if (platform === 'youtube') assert.equal(post.platforms[0].platformOptions.visibility, 'private');
}
assert.throws(() => postPayload(account, { ...draft, date: '2020-01-01T12:00:00.000Z' }, '', uuid));
assert.throws(() => rulePayload(account, { ...rule, keyword: '' }));
assert.throws(() => rulePayload({ ...account, platform: 'youtube' }, rule));
assert.throws(() => rulePayload(account, { ...rule, story: true }));
const base = rulePayload(account, rule);
assert.equal(base.status, 'paused');
assert.equal(base.trigger.filter.right.mode, 'word');
assert.equal(base.orTriggers[0].type, 'dm.keyword');
assert.deepEqual(
    rulePayload({ ...account, platform: 'youtube' }, { ...rule, incoming: false }).graph.nodes.map(
        (n) => n.id,
    ),
    ['reply'],
);
let valid = true;
const calls = [];
async function provider(url, init) {
    assert(url.startsWith('https://api.zernio.com/v2/'));
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, 'Bearer ' + key);
    const endpoint = new URL(url).pathname.slice(4);
    calls.push([endpoint, init]);
    const v =
        endpoint === 'accounts'
            ? { data: [channel] }
            : endpoint === 'media/uploads'
              ? { id: 'upload', uploadUrl: 'https://example.invalid/tmp' }
              : endpoint === 'media/uploads/upload/complete'
                ? { status: 'completed', url: 'https://example.invalid/file' }
                : endpoint === 'posts/validations'
                  ? { valid, issues: [] }
                  : endpoint === 'posts'
                    ? { id, status: 'scheduled' }
                    : endpoint === 'automations'
                      ? { id, status: 'paused' }
                      : endpoint === 'automations/' + id
                        ? { ...base, kind: 'comment', id }
                        : endpoint === 'automations/' + id + '/activate'
                          ? { status: 'active', id }
                          : null;
    assert(v);
    return Response.json(v);
}
const send = (c) => socialAction({ ...c, requestId: uuid }, key, provider);
(async () => {
    assert.deepEqual(await send({ action: 'accounts' }), { accounts: [account] });
    const request = { action: 'schedule', draft, account, uploadId: 'upload', confirmed: true };
    await assert.rejects(send({ ...request, confirmed: false }));
    await assert.rejects(send({ ...request, uploadId: '../../test' }));
    assert.equal(calls.length, 1);
    await assert.rejects(send({ ...request, account: { ...account, name: 'wrong owner' } }));
    valid = false;
    await assert.rejects(send(request));
    assert(!calls.some(([path]) => path === 'posts'));
    valid = true;
    assert.equal((await send(request)).status, 'scheduled');
    const posted = calls.at(-1)[1];
    assert(!posted.body.includes(key));
    assert.equal(posted.headers['Idempotency-Key'], 'ff-' + uuid + '-schedule');
    assert.equal((await send({ action: 'create', account, rule, confirmed: true })).status, 'paused');
    assert.equal((await send({ action: 'activate', id, confirmed: true })).status, 'active');
    await assert.rejects(
        socialAction(
            { action: 'accounts', requestId: uuid },
            key,
            async () => new Response(key, { status: 401 }),
        ),
        (e) => !e.message.includes(key),
    );
    console.log(
        'PASS seven platforms, schedule safety, timezones, no live calls, consent, account binding, validation, redaction and paused keyword rules.',
    );
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
