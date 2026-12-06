const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const pathToSkill = path.resolve('src/lib/production/photography-direction.ts');
const moduleCode = ts.transpileModule(fs.readFileSync(pathToSkill, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const skill = {};
new Function('exports', moduleCode)(skill);
assert.match(
    skill.photographyShotSkill(
        'REALISTIC_AI_SKIT',
        '',
        'Kitchen interview',
        true,
    ),
    /skin undertone/,
);
assert.match(
    skill.photographyShotSkill(undefined, 'Documentary portrait', '', false),
    /highlight transitions/,
);
assert.equal(
    skill.photographyShotSkill(
        'AI_PRODUCT_AD',
        'watercolor illustration',
        'Portrait',
        true,
    ),
    '',
);
assert.equal(
    skill.photographyShotSkill(
        'NIGERIAN_CARTOON_COMEDY',
        '',
        'Bakery scene',
        false,
    ),
    '',
);
const films = require('../../src/lib/short-films/catalog.json');
assert.equal(new Set(films.map((f) => f.id)).size, 10);
for (const f of films) {
    assert.ok(f.seconds >= 10 && f.seconds <= 30);
    assert.equal(f.shots.length, 3);
    for (const src of [f.poster, ...f.shots.map((s) => s[2])].filter((s) =>
        s.startsWith('/'),
    ))
        assert.ok(fs.existsSync('public' + src), src);
    assert.ok(fs.existsSync('public/studio/scores/' + f.id + '-music.m4a'));
    if (f.voice)
        assert.ok(fs.existsSync('public/studio/scores/' + f.id + '.m4a'));
}
console.log(
    '10 film recipes, production assets, audio stems and photographic style routing passed.',
);
