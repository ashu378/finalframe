/** Promote completed, measured trials together. Keep the registry self-contained for workers. */
const fs = require('node:fs');
const path = require('node:path');
const { qualify } = require('./qualify-model.cjs');

function applyTrials(trials, catalog, previous) {
    const pins = { ...previous },
        winners = new Map();
    for (const trial of trials) {
        const route = catalog.routes.find(
            (row) => row.capability === trial.capability,
        );
        if (!route) throw new Error('Unknown benchmark capability.');
        if (route.model !== trial.baseline.model) continue;
        const result = qualify(trial, catalog);
        if (!result) continue;
        const other = winners.get(result.key);
        if (other && other !== result.pin.model)
            throw new Error(
                'Compare both winning candidates against each other before promotion.',
            );
        winners.set(result.key, result.pin.model);
        const old = previous[result.key];
        pins[result.key] = {
            previous:
                old?.model === result.pin.previous
                    ? old.previous
                    : result.pin.previous,
            model: result.pin.model,
        };
    }
    return pins;
}
if (require.main === module) {
    const folder = 'docs/model-benchmarks';
    const files = fs.existsSync(folder)
        ? fs
              .readdirSync(folder)
              .filter((f) => f.endsWith('.json'))
              .sort()
        : [];
    if (files.length) {
        const registry = 'src/lib/ai/model-registry.ts',
            source = fs.readFileSync(registry, 'utf8');
        const entry =
            /^(const releasedPins: Record<string, \{ previous: string; model: string \}> = )(\{.*\});$/m;
        const line = entry.exec(source);
        if (!line)
            throw new Error(
                'Cannot locate the release manifest in the registry.',
            );
        const read = (name) => JSON.parse(fs.readFileSync(name, 'utf8'));
        const pins = applyTrials(
            files.map((f) => read(path.join(folder, f))),
            read(process.argv[2]),
            JSON.parse(line[2]),
        );
        fs.writeFileSync(
            registry,
            source.replace(entry, () => line[1] + JSON.stringify(pins) + ';'),
        );
    }
} else module.exports = { applyTrials };
