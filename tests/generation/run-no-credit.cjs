const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const checks = [
    'generation/run-two-tab-purchases',
    'generation/run-approved-budget-cap',
    'generation/run-worker-contracts',
    'generation/run-video-interruption',
    'generation/run-accepted-source-recovery',
    'generation/run-video-input-billing-fence',
    'generation/run-image-recovery',
    'generation/run-music-recovery',
    'generation/run-sfx-recovery',
    'render-heartbeat/run-heartbeat-contracts',
    'render-heartbeat/run-recovery-contracts',
    'render-heartbeat/run-upload-renewal',
    'generation/run-audio-review',
    'generation/run-transcript-source-certificates',
    'generation/run-sfx-ui',
    'character-setup/run-image-estimate',
    'recipes/run-recipe-backend',
    'recipes/run-rejected-submission-reuse',
    'recipes/run-director-cut',
    'recipes/run-recipe-ui',
    'assets/run-video-preview-ui',
    'assets/run-local-edit',
    'assets/run-auto-edit',
    'assets/run-performance',
    'planning/run-shot-direction',
    'recipes/run-director-first-cut-ui',
];
for (const file of checks) {
    const child = spawnSync(
        process.execPath,
        ['--require', path.join(__dirname, 'offline-only.cjs'), 'tests/' + file + '.cjs'],
        {
            cwd: root,
            stdio: 'inherit',
            env: { PATH: process.env.PATH, TMPDIR: require('node:os').tmpdir(), NODE_ENV: 'test' },
        },
    );
    if (child.error) throw child.error;
    if (child.status !== 0) process.exit(child.status ?? 1);
}
console.log(
    'PASS ' + checks.length + ' offline suites. No provider keys, network or live generation.',
);
