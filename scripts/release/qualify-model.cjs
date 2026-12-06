/** Emit an atomic runtime pin manifest from measured candidates and the current provider catalog. */
const fs = require('node:fs'),
    path = require('node:path');
const { compare } = require('./compare-models.cjs');
const setting = {
    director: 'OPENROUTER_PLANNER_MODEL',
    orchestrator: 'OPENROUTER_AI_BRAIN_MODEL',
    vision_qc: 'OPENROUTER_VALIDATION_MODEL',
    planner: 'OPENROUTER_PLANNER_MODEL',
    writer: 'OPENROUTER_AI_BRAIN_MODEL',
    validator: 'OPENROUTER_VALIDATOR_MODEL',
    image: 'OPENROUTER_IMAGE_MODEL',
    video_final: 'OPENROUTER_VIDEO_FINAL_MODEL',
    video_preview: 'OPENROUTER_VIDEO_PREVIEW_MODEL',
    tts: 'OPENROUTER_TTS_MODEL',
    stt: 'OPENROUTER_TRANSCRIPTION_MODEL',
    music: 'OPENROUTER_MUSIC_MODEL',
    sfx: 'OPENROUTER_SFX_MODEL',
};
function qualify(trial, catalog) {
    const result = compare(trial),
        key = setting[trial.capability];
    if (!key) throw new Error('Unknown route.');
    if (result.winner === trial.baseline.model) return null;
    const route = catalog.routes.find((r) => r.capability === trial.capability);
    if (
        !route ||
        !route.listed ||
        route.model !== trial.baseline.model ||
        !route.alternatives.includes(result.winner)
    )
        throw new Error(
            'Refresh the catalog and compare the currently pinned route.',
        );
    if (
        !Number.isFinite(Date.parse(catalog.checkedAt)) ||
        Math.abs(Date.now() - Date.parse(catalog.checkedAt)) > 7 * 86400000
    )
        throw new Error('A current catalog is required.');
    if (
        !/^[a-z0-9-]+\/[a-z0-9._:-]+$/i.test(result.winner) ||
        /auto|:free$|:latest$/i.test(result.winner)
    )
        throw new Error('Use a fixed provider model.');
    if (!trial.candidate.contractPassed || !trial.candidate.exportPassed)
        throw new Error(
            'A candidate needs a compatible operation test and a decoded final export.',
        );
    return { key, pin: { previous: route.model, model: result.winner } };
}
if (require.main === module) {
    const [trialPath, catalogPath, manifestPath] = process.argv.slice(2);
    if (!trialPath || !catalogPath || !manifestPath)
        throw new Error(
            'Supply the benchmark, catalog review and output JSON manifest.',
        );
    const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
    const trial = read(trialPath),
        catalog = read(catalogPath);
    const current = catalog.routes.find(
        (route) => route.capability === trial.capability,
    );
    if (current && current.model !== trial.baseline.model) {
        console.log('Comparison applies to an earlier baseline.');
        process.exit(0);
    }
    const result = qualify(trial, catalog);
    if (result) {
        const manifest = fs.existsSync(manifestPath) ? read(manifestPath) : {};
        const prior = manifest[result.key];
        manifest[result.key] = {
            ...result.pin,
            previous:
                prior?.model === result.pin.previous
                    ? prior.previous
                    : result.pin.previous,
        };
        const tmp = path.resolve(manifestPath) + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(manifest));
        fs.renameSync(tmp, manifestPath);
    }
    console.log(
        result ? 'Qualified ' + result.pin.model : 'Current model retained',
    );
} else module.exports = { qualify };
