const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, file) =>
    module._compile(
        ts.transpileModule(fs.readFileSync(file, 'utf8'), {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
                esModuleInterop: true,
            },
        }).outputText,
        file,
    );
const {
    websiteUrl,
    publicAddress,
} = require('../../src/lib/website/public-page.ts');
for (const address of [
    '127.0.0.1',
    '10.1.1.1',
    '169.254.169.254',
    '::ffff:127.0.0.1',
    '::1',
    'fc00::1',
    'ff02::1',
    '0.0.0.0',
])
    assert.equal(publicAddress(address), false);
assert(publicAddress('1.1.1.1'));
for (const url of [
    'file:///test',
    'http://example.com',
    'https://name:secret@example.com',
    'https://127.0.0.1',
    'https://[::1]',
    'https://example.com:8443',
])
    assert.throws(() => websiteUrl(url));
assert.equal(
    websiteUrl('https://example.com/product#ref').href,
    'https://example.com/product',
);
const {
    checkRecut,
    captionsForCut,
} = require('../../src/lib/footage/contract.ts');
const edit = {
    cuts: [{ start: 3, end: 5, visualStart: 6, focus: 0.5 }],
    music: 0,
    vertical: true,
    captions: true,
};
assert.equal(checkRecut(edit, 9), edit);
for (const c of [
    { end: 2 },
    { visualStart: 8 },
    { focus: 1.2 },
    { start: NaN },
])
    assert.throws(() =>
        checkRecut({ ...edit, cuts: [{ ...edit.cuts[0], ...c }] }, 9),
    );
assert.deepEqual(
    captionsForCut(edit.cuts, [{ start: 3.5, end: 4, text: 'Original line' }]),
    [{ start: 0.5, end: 1, text: 'Original line' }],
);
const { parseWebsiteDraft } = require('../../src/lib/website/draft.ts');
const web = {
    version: 1,
    scenes: [
        {
            source: 'https://example.com',
            brand: 'Test',
            headline: 'Start',
            description: '',
            callToAction: 'Try',
            color: '#333',
            font: 'Arial',
            desktop: 'YQ==',
            mobile: 'Yg==',
        },
    ],
    copy: { opening: 'Start', feature: 'Feature', ending: 'Try' },
};
assert.deepEqual(parseWebsiteDraft(web), web);
assert.throws(() =>
    parseWebsiteDraft({ ...web, scenes: [{ ...web.scenes[0], logo: 1234 }] }),
);
assert.throws(() =>
    parseWebsiteDraft({
        ...web,
        scenes: [{ ...web.scenes[0], source: 'javascript:void(0)' }],
    }),
);
console.log(
    'PASS public resource boundaries, capture draft validation, source edit bounds, independent picture timing and caption rebasing.',
);
const { compare } = require('../../scripts/release/compare-models.cjs');
const cases = [1, 2, 3].map((n) => ({
    fixture: String(n),
    inputSha256: String(n).repeat(64),
    outputSha256: 'a'.repeat(64),
    seconds: 3,
    costUsd: 0.02,
    passed: true,
    scores: { quality: 4 },
}));
const trial = {
    capability: 'editor',
    criteria: ['quality'],
    maxCostUsd: 0.05,
    maxSeconds: 10,
    baseline: { model: 'older', released: '2026-01-01', cases },
    candidate: {
        model: 'newer',
        released: '2026-02-01',
        cases: cases.map((c) => ({ ...c, scores: { quality: 5 } })),
    },
};
assert.equal(compare(trial).winner, 'newer');
trial.candidate.cases[1].passed = false;
assert.equal(compare(trial).winner, 'older');
console.log('PASS model promotion comparison rejects a failed fixture.');
const { resolveDecision } = require('../../src/lib/footage/planner.ts');
const source = {
    duration: 10,
    hasAudio: true,
    transcription: 'timed',
    pauses: [],
    changes: [],
    speech: [{ start: 2, end: 5, text: 'Hello.' }],
};
const decision = {
    cuts: [
        {
            choice: 0,
            pictureMode: 'SOURCE',
            pictureSecond: 0,
            focus: 0.5,
            trimIn: 0,
            trimOut: 0,
        },
    ],
    captions: true,
    vertical: true,
    music: 0.1,
};
const chosen = resolveDecision(
    decision,
    source,
    null,
    'Keep the introduction.',
);
assert.deepEqual(chosen.cuts, [
    { start: 2, end: 5, visualStart: 2, focus: 0.5 },
]);
const changes = {
    ...decision,
    cuts: [{ ...decision.cuts[0], pictureMode: 'CUTAWAY', pictureSecond: 1 }],
};
assert.deepEqual(
    resolveDecision(
        changes,
        source,
        chosen,
        'Use a cutaway starting at source second 0.4.',
    ).cuts,
    [{ ...chosen.cuts[0], visualStart: 0.4 }],
);
assert.throws(() =>
    resolveDecision(
        { ...changes, cuts: [{ ...changes.cuts[0], choice: 30 }] },
        source,
        chosen,
        'Replace the picture.',
    ),
);
assert.throws(() =>
    resolveDecision(
        changes,
        source,
        chosen,
        'Use a cutaway starting at source second 9.',
    ),
);
console.log(
    'PASS source selections and explicit revision timing preserve original dialogue.',
);
const { applyTrials } = require('../../scripts/release/apply-model-trials.cjs');
const candidateTrial = {
    ...trial,
    capability: 'planner',
    baseline: { ...trial.baseline, model: 'vendor/old' },
    candidate: {
        ...trial.candidate,
        model: 'vendor/new',
        contractPassed: true,
        exportPassed: true,
        cases: cases.map((c) => ({ ...c, scores: { quality: 5 } })),
    },
};
const catalog = {
    checkedAt: new Date().toISOString(),
    routes: [
        {
            capability: 'planner',
            model: 'vendor/old',
            listed: true,
            alternatives: ['vendor/new'],
        },
    ],
};
assert.deepEqual(applyTrials([candidateTrial], catalog, {}), {
    OPENROUTER_PLANNER_MODEL: { previous: 'vendor/old', model: 'vendor/new' },
});
assert.deepEqual(
    applyTrials(
        [candidateTrial],
        {
            ...catalog,
            routes: [{ ...catalog.routes[0], model: 'vendor/next' }],
        },
        {},
    ),
    {},
);
console.log(
    'PASS scheduled promotion applies a qualified winner only against its tested baseline.',
);
