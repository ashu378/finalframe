import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPage, examples, fromPrompt, move, linkAllowed, sceneScript } from './site.ts';
test('prompt templates infer topic, style, name and optional sections', () => {
    for (const [, prompt] of examples) {
        const p = checkPage(fromPrompt(prompt));
        assert.equal(p.name, prompt.match(/“(.+?)”/)[1]);
        assert.ok(p.sections[0].image);
    }
    const bakery = fromPrompt(
        'An editorial bakery website for “Lina” in Lagos with FAQ and contact hi@lina.test. Accent #2bcabe',
    );
    assert.equal(bakery.name, 'Lina');
    assert.equal(bakery.accent, '#2bcabe');
    assert.equal(bakery.font, 'Editorial');
    assert.ok(bakery.sections[0].label.includes('Lagos'));
    assert.equal(bakery.sections.at(-2).kind, 'FAQ');
    assert.equal(bakery.sections.at(-1).link, 'mailto:hi@lina.test');
    assert.throws(() => fromPrompt(' '));
});
test('section ordering is immutable and maps to one non-empty bounded scene per line', () => {
    const page = fromPrompt(examples[0][1]);
    const after = move(page, page.sections[1].id, 0);
    assert.equal(page.sections[0].kind, 'Hero');
    assert.equal(after.sections[0].kind, 'Story');
    after.sections[0].body = 'A long text.\n'.repeat(110);
    const script = sceneScript(after).split('\n');
    assert.equal(script.length, page.sections.length);
    assert.ok(script.every((line) => line.trim().length && line.length <= 950));
    assert.ok(script[0].startsWith(after.sections[0].title));
});
test('projects and links reject untrusted URLs, styles, section IDs and malformed assets', () => {
    const page = fromPrompt(examples[0][1]);
    const section = page.sections[0];
    for (const value of [
        'javascript:alert(1)',
        'data:text/html,',
        '//remote.example',
        'https://user:password@site.test',
        'http:\\evil',
        'mailto:<script>',
    ])
        assert.equal(linkAllowed(value), false);
    for (const value of ['https://example.com', 'mailto:hi@test.me', '#next', 'tel:+123456789'])
        assert.equal(linkAllowed(value), true);
    for (const patch of [
        { accent: 'red;display:none' },
        { assets: [{ id: 'asset-1', name: 'a', src: 'data:image/svg+xml;base64,PHN2Zz4=' }] },
        { sections: [section, section] },
        { sections: [{ ...section, id: '"><script>' }] },
        { sections: [{ ...section, image: 'https://evil.example' }] },
        { sections: [{ ...section, size: '1px;opacity:0' }] },
    ])
        assert.throws(() => checkPage({ ...page, ...patch }));
});
