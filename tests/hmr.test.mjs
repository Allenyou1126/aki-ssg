import './loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const { default: loader } = await import('../src/libs/content/markdown-index-loader.mjs');

test('Turbopack gets just YAML and a full-source revision, including same-size body edits', async () => {
    const yaml = 'id: 9\r\ntitle: 你好';
    const source = `\ufeff---\r\n${yaml}\r\n---\r\nsecret-body`;
    const outputs = [];
    for (const text of [source, source.replace('body', 'edit')]) {
        const code = loader.call({ resourcePath: 'article.md' }, text);
        assert.ok(!code.includes('secret-'));
        const mod = await import(`data:text/javascript,${encodeURIComponent(code)}`);
        assert.deepEqual(mod.default, {
            frontmatter: yaml,
            digest: createHash('sha256').update(text).digest('hex'),
        });
        outputs.push(mod.default.digest);
    }
    assert.notEqual(...outputs);
    assert.throws(() => loader.call({ resourcePath: 'bad.md' }, '---\ninvalid'), /bad.md.*frontmatter/i);
});
