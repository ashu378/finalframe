/** Compare measured results for one capability. Print the winning pin for the release pipeline. */
const fs = require('node:fs');
function compare(input) {
    const [baseline, candidate] = [input.baseline, input.candidate];
    if (
        !baseline?.model ||
        !candidate?.model ||
        baseline.model === candidate.model ||
        !input.capability ||
        !input.criteria?.length
    )
        throw new Error(
            'Select a capability, two different pinned models and its quality criteria.',
        );
    if (
        !Number.isFinite(Date.parse(candidate.released)) ||
        Date.parse(candidate.released) <= Date.parse(baseline.released) ||
        !Number.isFinite(Date.parse(baseline.released))
    )
        throw new Error('A candidate must have a verified newer release date.');
    if (
        !Number.isFinite(input.maxCostUsd) ||
        input.maxCostUsd < 0 ||
        !Number.isFinite(input.maxSeconds) ||
        input.maxSeconds <= 0
    )
        throw new Error('Set a cost and latency budget for this capability.');
    const results = (model) => new Map(model.cases.map((c) => [c.fixture, c]));
    const before = results(baseline),
        after = results(candidate);
    if (
        before.size < 3 ||
        before.size !== after.size ||
        before.size !== baseline.cases.length ||
        after.size !== candidate.cases.length
    )
        throw new Error(
            'Use the same three or more distinct fixtures for both models.',
        );
    let beforeScore = 0,
        afterScore = 0,
        accepted = true;
    for (const [id, base] of before) {
        const next = after.get(id);
        if (
            !next ||
            base.inputSha256 !== next.inputSha256 ||
            ![base.inputSha256, base.outputSha256, next.outputSha256].every(
                (h) => /^[0-9a-f]{64}$/.test(h),
            )
        )
            throw new Error('Fixture inputs and output receipts are required.');
        for (const row of [base, next]) {
            if (
                !Number.isFinite(row.costUsd) ||
                row.costUsd < 0 ||
                !Number.isFinite(row.seconds) ||
                row.seconds <= 0 ||
                typeof row.passed !== 'boolean'
            )
                throw new Error(
                    'Missing measured cost, runtime or pass status.',
                );
            for (const k of input.criteria)
                if (
                    !Number.isFinite(row.scores[k]) ||
                    row.scores[k] < 0 ||
                    row.scores[k] > 5
                )
                    throw new Error('Scores must use the same 0–5 scale.');
        }
        if (
            !next.passed ||
            next.costUsd > input.maxCostUsd ||
            next.seconds > input.maxSeconds
        )
            accepted = false;
        for (const k of input.criteria) {
            if (next.scores[k] < base.scores[k]) accepted = false;
            beforeScore += base.scores[k];
            afterScore += next.scores[k];
        }
    }
    return {
        capability: input.capability,
        winner:
            accepted && afterScore > beforeScore
                ? candidate.model
                : baseline.model,
        cases: before.size,
        beforeScore,
        afterScore,
    };
}
if (require.main === module) {
    const result = compare(
        JSON.parse(fs.readFileSync(process.argv[2], 'utf8')),
    );
    console.log(JSON.stringify(result, null, 2));
} else module.exports = { compare };
