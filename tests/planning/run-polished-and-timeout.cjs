const assert = require('node:assert/strict');
const { fixture, load } = require('../recipes/backend-fixture.cjs');

async function checkPolicy() {
  const ctx = fixture(), now = Date.now();
  const model = {
    _id: 'video', modelId: 'test/current', studioExternalId: 'studio', provider: 'openrouter',
    available: true, lastSeenAt: now, reviewedAt: now, supportsTextToVideo: true,
    supportedDurations: [6], supportedResolutions: ['720p', '1080p'], supportedAspectRatios: ['16:9'],
    supportedParameters: [], pricingSkus: { 'per-video-second': .01 },
  };
  ctx.put('videoModelCatalog', model);
  const input = { videoType: 'CINEMATIC_FILM', qualityTier: 'PREMIUM' };
  const check = (changes = {}) => ctx.call('planningVideo', 'constraints', {
    input: { ...input, ...changes }, projectId: 'project', outputPreset: 'LANDSCAPE', durationSeconds: 60, asOf: now,
  });
  const fails = pattern => assert.rejects(check(), e => e.data?.code === 'SHOT_NOT_SUPPORTED' && pattern.test(e.data.message));
  const policy = { ...input, _id: 'policy', studioExternalId: 'studio', path: 'AI_VIDEO', preferredModelIds: [model.modelId] };
  await fails(/approved video model/);
  ctx.put('videoRoutePolicies', policy);
  await fails(/spending cap/);
  policy.maxCostUsd = 1;
  const disabled = 'google/veo-3.1';
  ctx.put('videoModelCatalog', { ...model, _id: 'disabled', modelId: disabled });
  ctx.put('videoRoutePolicies', { ...policy, preferredModelIds: [disabled] });
  await fails(/enabled and reviewed/);
  assert.equal((await check({ qualityTier: 'STANDARD' })).options[0].suggestedShotSeconds.length, 10);
  assert.equal((await check({ videoType: 'MOTION_GRAPHICS' })).mode, 'RENDERER');
  ctx.put('videoRoutePolicies', policy);
  ctx.put('videoModelCatalog', { ...model, reviewedAt: undefined });
  await fails(/enabled and reviewed/);
  ctx.put('videoModelCatalog', model);
  assert.equal((await check()).options[0].suggestedShotSeconds.length, 10);
  console.log('PASS Polished distinguishes missing policy, cap, disabled and unreviewed models. Valid 60-second routes still work.');
}

async function checkTimeout() {
  process.env.FINALFRAME_PAID_TEST_RUN = 'offline';
  process.env.OPENROUTER_API_KEY = 'offline-only';
  const ctx = fixture();
  ctx.put('providerBudgets', { _id: 'budget', key: 'offline', status: 'ACTIVE', allowedStudioExternalIds: ['studio'], limitMicros: 1000000, spentMicros: 0, reservedMicros: 0 });
  const registry = load('src/lib/ai/model-registry.ts');
  load('src/lib/ai/model-discovery.ts').discoverOpenRouterModels = async () =>
    ['STRUCTURED_PLANNING', 'AI_BRAIN'].map(capability => ({
      id: registry.getModelForCapability(capability).id, inputModalities: ['text'], outputModalities: ['text'],
      supportedParameters: ['structured_outputs'], contextLength: 100000, pricing: { input: .000001, output: .000002 },
    }));
  const timer = global.setTimeout, fetch = global.fetch, deadlines = [], posts = [];
  let expire;
  try {
    global.setTimeout = (callback, delay) => { deadlines.push(delay); expire = callback; return 1; };
    global.fetch = async (_, init) => {
      posts.push(JSON.parse(init.body));
      return { ok: true, headers: new Headers(), json: async () => {
        if (posts.length === 1) {
          expire();
          assert.equal(init.signal.aborted, true);
          throw new TypeError('private response details');
        }
        return { choices: [{ message: { content: 'ok' } }] };
      }};
    };
    const send = capability => ctx.runAction('providerText.execute', { capability, projectId: 'project', messages: [{ role: 'user', content: 'Plan a film' }] });
    for (let i = 0; i < 2; i++) await assert.rejects(send('STRUCTURED_PLANNING'), e => e.data?.code === 'PLANNING_TIMEOUT' && !e.data.message.includes('private'));
    assert.equal(posts.length, 1);
    assert.deepEqual(posts[0].provider.max_price, { prompt: 1, completion: 2 });
    const receipt = [...ctx.rows.values()].find(row => row._table === 'providerTextRequests');
    assert.equal(receipt.errorCode, 'REQUEST_TIMEOUT');
    assert.equal(receipt.status, 'RECONCILIATION_REQUIRED');
    assert.ok(ctx.rows.get('budget').spentMicros + ctx.rows.get('budget').reservedMicros > 0);
    assert.equal((await send('AI_BRAIN')).content, 'ok');
    assert.deepEqual(deadlines, [240000, 120000]);
  } finally { global.setTimeout = timer; global.fetch = fetch; }
  console.log('PASS Aborted response bodies preserve price limits, reconciliation and duplicate protection. Only structured planning gets 240 seconds.');
}
checkPolicy().then(checkTimeout).catch(error => { console.error(error); process.exitCode = 1; });
