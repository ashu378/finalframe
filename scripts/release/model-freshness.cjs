// Use the same discovery and registry definitions as production. No media jobs are submitted.
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
require.extensions['.ts'] = (mod, f) =>
    mod._compile(
        ts.transpileModule(fs.readFileSync(f, 'utf8'), {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
                esModuleInterop: true,
            },
        }).outputText,
        f,
    );
const {
    LOGICAL_CAPABILITY_REGISTRY,
    REVIEWED_OPERATION_CONTRACTS,
} = require('../../src/lib/ai/model-registry.ts');
const {
    discoverOpenRouterModels,
    discoverOpenRouterVideoModels,
} = require('../../src/lib/ai/model-discovery.ts');

(async () => {
    const opts = {
        force: true,
        staleIfError: false,
        fetch: (url, init) =>
            fetch(url, { ...init, signal: AbortSignal.timeout(25000) }),
    };
    const [chat, images, speech, stt, video, music] = await Promise.all([
        discoverOpenRouterModels(opts),
        ...['image', 'speech', 'transcription'].map((outputModality) =>
            discoverOpenRouterModels({ ...opts, outputModality }),
        ),
        discoverOpenRouterVideoModels(opts),
        discoverOpenRouterModels({ ...opts, outputModality: 'audio' }),
    ]);
    const byTask = {
        image: images,
        tts: speech,
        stt,
        music,
        sfx: speech,
        video_final: video,
        video_preview: video,
    };
    const routes = Object.entries(LOGICAL_CAPABILITY_REGISTRY).map(
        ([capability, { model: config }]) => {
            const rows = byTask[capability] || chat;
            const active = rows.find((m) => m.id === config.id);
            const alternatives = rows
                .filter(
                    (m) =>
                        m.id !== config.id &&
                        (byTask[capability] ||
                            config.inputModalities.every((v) =>
                                m.inputModalities?.includes(v),
                            )),
                )
                .sort(
                    (a, b) =>
                        Number(b.raw?.created || 0) -
                        Number(a.raw?.created || 0),
                )
                .slice(0, 8)
                .map((m) => m.id);
            return {
                capability,
                model: config.id,
                listed: !!active,
                pricing: active?.pricing || active?.pricingSkus,
                alternatives,
            };
        },
    );
    const operations = Object.entries(REVIEWED_OPERATION_CONTRACTS)
        .filter(([, v]) => v.modelId && v.canonicalSlug)
        .map(([operation, v]) => {
            const current = [
                ...video,
                ...images,
                ...speech,
                ...music,
                ...chat,
            ].find((m) => m.id === v.modelId);
            const observed =
                current?.canonicalSlug || current?.raw?.canonical_slug;
            return {
                operation,
                model: v.modelId,
                pinned: v.canonicalSlug,
                observed: observed || null,
                changed: !!observed && observed !== v.canonicalSlug,
            };
        });
    const report = { checkedAt: new Date().toISOString(), routes, operations };
    if (process.argv[2])
        fs.writeFileSync(
            path.resolve(process.argv[2]),
            JSON.stringify(report, null, 2) + '\n',
        );
    console.table(
        routes.map(({ capability, model, listed }) => ({
            capability,
            model,
            listed,
        })),
    );
    if (routes.some((r) => !r.listed) || operations.some((o) => o.changed))
        process.exitCode = 1;
})().catch((e) => {
    console.error('Model catalog check failed:', e.message);
    process.exitCode = 1;
});
