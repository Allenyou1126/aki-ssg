import './loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';

const { extractFrontmatter, readFrontmatter } = await import('../src/libs/content/frontmatter.ts');
const { loadCollection } = await import('../src/libs/content/loader.ts');
const { posts, pages } = await import('../src/libs/content/collections.ts');
const { createStore } = await import('../src/libs/content/store.ts');

async function fixture(t) {
    const dir = await mkdtemp(join(tmpdir(), 'aki-index-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    for (const name of ['posts', 'pages']) await mkdir(join(dir, name));
    return dir;
}

test('scanner agrees with existing YAML nodes, including fences split across reads', async t => {
    const file = join(await fixture(t), 'sample.md');
    const parser = unified().use(remarkParse).use(remarkFrontmatter, ['yaml']);
    for (const nl of ['\n', '\r', '\r\n']) {
        for (const length of [0, 4060, 4080, 4081, 4082, 4083, 4084, 8192]) {
            const src = ['\ufeff--- \t', 'title: ' + 'a'.repeat(length) + '中文', 'body: |', '  ---', '---\t', '正文', '---'].join(nl);
            await writeFile(file, src);
            const expected = parser.parse(src).children[0].value;
            assert.equal(extractFrontmatter(src), expected);
            assert.equal(await readFrontmatter(file), expected);
        }
    }
    for (const length of [4088, 4089, 4090, 4091]) {
        const yaml = 'x'.repeat(length);
        await writeFile(file, `---\n${yaml}\n---\r\ntext`);
        assert.equal(await readFrontmatter(file), yaml);
    }
    assert.equal(extractFrontmatter('---\ntitle: test\n---'), 'title: test');
    for (const src of [' ---\nx\n---', '---\n---', '---\nx\n----', '---\nx\n...', 'x', '---\nx']) {
        assert.throws(() => extractFrontmatter(src), /frontmatter/i);
    }
});

test('collection index normalizes dates, sorts IDs and excludes production drafts', async t => {
    const dir = await fixture(t);
    for (const id of [0, 2, 10]) {
        await writeFile(join(dir, `posts/${id}.md`), `---\nid: ${id}\ntitle: test\nmodified_at: '2024-01-01'\ndraft: ${id === 2}\n---\n:chat[invalid]`);
    }
    const dev = createStore(posts, await loadCollection(dir, posts, false));
    assert.deepEqual(dev.keys(), [10, 2, 0]);
    assert.equal(dev.get(0).data.created_at.toISOString(), '2024-01-01T00:00:00.000Z');
    assert.equal(dev.get(10).data.description, '暂无描述');
    assert.equal(dev.get(999), undefined);
    const prod = createStore(posts, await loadCollection(dir, posts, true));
    assert.deepEqual(prod.keys(), [10, 0]);
    assert.deepEqual(prod.values(), dev.values().filter(v => !v.draft));
    await writeFile(join(dir, 'posts/bad.md'), `---\nid: 10\ntitle: other\ncreated_at: '2024-01-01'\n---`);
    await assert.rejects(loadCollection(dir, posts, false), /10\.md.*bad\.md/);
    await writeFile(join(dir, 'posts/bad.md'), '---\nid: 11\ntitle: bad\n---');
    await assert.rejects(loadCollection(dir, posts, true), /bad\.md.*created_at/s);
});

test('slug is not a file path; safe names stay readable and collisions fail', async t => {
    const dir = await fixture(t);
    const page = (file, slug) => writeFile(join(dir, `pages/${file}.md`), `---\nslug: '${slug}'\ntitle: Page\n---`);
    await page('a', 'about');
    await page('b', '../escape');
    const [a, b] = await loadCollection(dir, pages, true);
    assert.equal(a.source.artifact, 'about.json');
    assert.equal(a.data.allow_index, false);
    assert.doesNotMatch(b.source.artifact, /[/\\]|\.\./);
    await page('c', 'About');
    await assert.rejects(loadCollection(dir, pages, false), /a\.md.*c\.md/);
});
