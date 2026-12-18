import './loader.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import test from 'node:test';

const { loadIndex } = await import('../src/libs/content/storage.ts');
const { createRepository } = await import('../src/libs/content/repository.ts');
const { posts, pages } = await import('../src/libs/content/collections.ts');
const tree = { type: 'root', children: [] };
const post = { hastTree: tree, toc: null, rssHtml: 'first' };
const noLinks = () => [];

async function fixture(t, count = 1) {
    const root = await fs.mkdtemp(join(tmpdir(), 'aki-content-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const data = join(root, 'src/data');
    await fs.mkdir(join(root, '.cms-cache'));
    await fs.writeFile(join(root, '.cms-cache/compiler.sha256'), 'a'.repeat(64));
    for (const name of ['posts', 'pages']) await fs.mkdir(join(data, name), { recursive: true });
    for (let i = 1; i <= count; i++) {
        await fs.writeFile(join(data, `posts/${i}.md`), `---\nid: ${i}\ntitle: test\ncreated_at: '2024-01-01'\n---\nfirst`);
    }
    await fs.writeFile(join(data, 'pages/site.md'), '---\nslug: about\ntitle: About\n---\nsecond');
    return root;
}

test('100 posts: index reads no artifacts; cold and warm reads touch only the target', async t => {
    const root = await fixture(t, 100);
    const cache = join(root, '.cms-cache');
    const data = join(root, 'src/data');
    const reads = [];
    const original = fs.readFile;
    t.mock.method(fs, 'readFile', async (file, ...args) => {
        if (String(file).startsWith(root)) reads.push(file.slice(root.length + 1));
        return original(file, ...args);
    });
    syncBuiltinESMExports();
    t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
    const cold = await loadIndex(root, true, noLinks);
    assert.equal(cold.posts.values().length, 100);
    assert.deepEqual(await fs.readdir(join(cache, 'posts')), []);
    const metadata = JSON.parse(await original(join(cache, 'posts.json'), 'utf8'));
    assert.deepEqual(Object.keys(metadata[0]).sort(), ['created_at', 'description', 'draft', 'id', 'modified_at', 'title']);
    reads.length = 0;
    const warm = await loadIndex(root, true, () => assert.fail('rebuilt index'));
    assert.deepEqual(warm.posts.get(1), cold.posts.get(1));
    assert.ok(warm.posts.get(1).data.created_at instanceof Date);
    assert.deepEqual(reads.sort(), ['friend-links', 'manifest', 'pages', 'posts'].map(n => `.cms-cache/${n}.json`));
    reads.length = 0;
    let compiles = 0;
    const get = createRepository(root, true, posts, warm.posts, async () => { compiles++; return post; });
    await assert.rejects(get(101), /101/);
    assert.deepEqual(reads, []);
    assert.deepEqual(await Promise.all([get(1), get(1)]), [post, post]);
    assert.equal(compiles, 1);
    assert.deepEqual([...new Set(reads)].sort(), ['.cms-cache/.integrity/posts/1.json', 'src/data/posts/1.md']);
    reads.length = 0;
    assert.deepEqual(await get(1), post);
    assert.deepEqual(reads, ['.cms-cache/.integrity/posts/1.json', '.cms-cache/posts/1.json']);
    const page = createRepository(root, true, pages, warm.pages, async () => ({ hastTree: tree }));
    await page('about');
    reads.length = 0;
    assert.deepEqual(await page('about'), { hastTree: tree });
    assert.deepEqual(reads, ['.cms-cache/.integrity/pages/about.json', '.cms-cache/pages/about.json']);
    await fs.writeFile(join(cache, 'posts/1.json'), '{bad');
    assert.deepEqual(await get(1), post);
    assert.equal(compiles, 2);
    await fs.writeFile(join(cache, 'posts/1.json'), JSON.stringify({ hastTree: tree }));
    await fs.appendFile(join(data, 'posts/1.md'), 'new');
    await assert.rejects(get(1), /1\.md.*changed/);
});

test('two processes publish one index and compile a shared post only once', async t => {
    const root = await fixture(t);
    const worker = () => promisify(execFile)(process.execPath, ['tests/cache-worker.mjs', root]);
    const results = await Promise.all([worker(), worker()]);
    assert.deepEqual(results.map(r => r.stdout.trim()), ['first', 'first']);
    assert.equal(await fs.readFile(join(root, 'compiled'), 'utf8'), '1');
    assert.deepEqual(await fs.readdir(join(root, '.cms-cache/posts')), ['1.json']);
    await fs.unlink(join(root, '.cms-cache/manifest.json'));
    await Promise.all([worker(), worker()]);
    assert.equal(await fs.readFile(join(root, 'compiled'), 'utf8'), '1');
});

test('full source, compiler inputs and StyleX class determine reuse, not build ID or source name', async t => {
    const root = await fixture(t, 2);
    const cache = join(root, '.cms-cache');
    const file = join(root, 'src/data/posts/1.md');
    const original = await fs.readFile(file, 'utf8');
    const compiled = [];
    async function build(math = 'math-a') {
        await fs.rm(join(cache, 'manifest.json'), {force: true});
        const index = await loadIndex(root, true, noLinks, async () => math);
        const get = createRepository(root, true, posts, index.posts, async text => {
            compiled.push(text.match(/id: (\d+)/)[1]);
            return { ...post, rssHtml: text };
        });
        for (const id of index.posts.keys()) await get(id);
        return index;
    }
    const cold = await build();
    const paths = ['posts/1.json', '.integrity/posts/1.json'];
    const timestamps = () => Promise.all(paths.map(async p => (await fs.stat(join(cache, p), {bigint:true})).mtimeNs));
    const before = await timestamps();
    await fs.utimes(file, 100, 100);
    const warm = await build();
    assert.notEqual(cold.posts.buildId, warm.posts.buildId);
    assert.deepEqual(await timestamps(), before);
    assert.deepEqual(compiled.splice(0), ['2','1']);
    await fs.writeFile(file, original.replace('first', 'other'));
    await build();
    assert.deepEqual(compiled.splice(0), ['1']);
    await fs.writeFile(file, original.replace('first', 'other').replace('title: test', 'title: news'));
    assert.equal((await build()).posts.get(1).data.title, 'news');
    assert.deepEqual(compiled.splice(0), ['1']);
    await fs.rename(file, join(root, 'src/data/posts/renamed.md'));
    await build();
    assert.deepEqual(compiled, []);
    await build('math-b');
    assert.deepEqual(compiled.splice(0), ['2','1']);
    await fs.writeFile(join(cache, 'compiler.sha256'), 'b'.repeat(64));
    await build('math-b');
    await build('math-b');
    assert.deepEqual(compiled, ['2','1']);
});

test('prune only after validation, dropping deleted, draft and re-keyed artifacts and checksums', async t => {
    const root = await fixture(t, 3);
    const cache = join(root, '.cms-cache');
    const index = await loadIndex(root, true, noLinks);
    const get = createRepository(root, true, posts, index.posts, async () => post);
    for (const id of [1,2,3]) await get(id);
    await createRepository(root, true, pages, index.pages, async () => ({hastTree:tree}))('about');
    await fs.writeFile(join(cache,'posts/note.txt'), 'keep');
    await fs.unlink(join(cache,'manifest.json'));
    await fs.unlink(join(root,'src/data/posts/1.md'));
    await fs.writeFile(join(root, 'src/data/posts/2.md'), '---\nid: 2\ntitle: hidden\ncreated_at: 2025-01-01\ndraft: true\n---');
    await fs.writeFile(join(root, 'src/data/pages/site.md'), 'bad');
    await assert.rejects(loadIndex(root,true,noLinks), /site.md/);
    await fs.access(join(cache,'posts/1.json'));
    await fs.writeFile(join(root, 'src/data/pages/site.md'), '---\nslug: new\ntitle: New\n---');
    const next = await loadIndex(root,true,noLinks);
    assert.deepEqual(next.posts.keys(), [3]);
    assert.deepEqual(next.pages.keys(), ['new']);
    assert.deepEqual((await fs.readdir(join(cache,'posts'))).sort(), ['3.json','note.txt']);
    assert.deepEqual(await fs.readdir(join(cache,'.integrity/posts')), ['3.json']);
    for (const path of ['pages','.integrity/pages']) assert.deepEqual(await fs.readdir(join(cache,path)), []);
});

test('interrupted checksum publication and corrupt sidecars never return uncommitted bodies', async t => {
    const root = await fixture(t);
    const record = join(root, '.cms-cache/.integrity/posts/1.json');
    const index = await loadIndex(root,true,noLinks);
    let calls = 0;
    const get = createRepository(root,true,posts,index.posts,async () => ({...post, rssHtml: String(++calls)}));
    const original = fs.rename;
    t.mock.method(fs,'rename',async (from,to) => {
        if (to === record) throw new Error('interrupted publication');
        return original(from,to);
    });
    syncBuiltinESMExports();
    try { await assert.rejects(get(1), /interrupted publication/); }
    finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
    assert.equal((await get(1)).rssHtml,'2');
    await fs.writeFile(record,'{');
    assert.equal((await get(1)).rssHtml,'3');
    const meta = JSON.parse(await fs.readFile(record));
    await fs.writeFile(record,JSON.stringify({...meta,checksum:'bad'}));
    assert.equal((await get(1)).rssHtml,'4');
    assert.equal((await get(1)).rssHtml,'4');
});

test('swaps and damage are rejected but a new snapshot can reuse verified artifacts', async t => {
    const root = await fixture(t, 2);
    const cache = join(root, '.cms-cache');
    const first = join(cache, 'posts/1.json');
    const second = join(cache, 'posts/2.json');
    const compiled = [];
    async function open() {
        const index = await loadIndex(root, true, noLinks);
        return createRepository(root, true, posts, index.posts, async src => {
            const id = src.match(/id: (\d+)/)[1];
            compiled.push(id);
            return { ...post, rssHtml: id };
        });
    }
    const get = await open();
    await get(1);
    await get(2);
    await fs.copyFile(second, first);
    assert.equal((await get(1)).rssHtml, '1');
    await fs.writeFile(first, JSON.stringify({ ...post, hastTree: { type: 'root', children: [null] } }));
    assert.deepEqual((await get(1)).hastTree, tree);
    await get(2);
    assert.deepEqual(compiled, ['1', '2', '1', '1']);
    await fs.unlink(join(cache, 'manifest.json'));
    const reopened = await open();
    await reopened(1);
    assert.deepEqual(compiled, ['1', '2', '1', '1']);
});

test('a failed index writer holds its lock until every pending rename has finished', async t => {
    const root = await fixture(t);
    const cache = join(root, '.cms-cache');
    const original = fs.rename;
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    const failed = Promise.withResolvers();
    t.mock.method(fs, 'rename', async (from, to) => {
        if (to === join(cache, 'posts.json')) {
            started.resolve();
            await release.promise;
        }
        if (to === join(cache, 'pages.json')) {
            await started.promise;
            failed.resolve();
            throw new Error('simulated write failure');
        }
        return original(from, to);
    });
    syncBuiltinESMExports();
    const first = assert.rejects(loadIndex(root, true, noLinks), /simulated write failure/);
    await failed.promise;
    const earlyRelease = await Promise.race([
        first.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 100)),
    ]);
    release.resolve();
    await first;
    t.mock.restoreAll();
    syncBuiltinESMExports();
    assert.equal(earlyRelease, false, 'failed writer returned with another rename still pending');
    assert.equal((await loadIndex(root, true, noLinks)).posts.get(1).data.id, 1);
});

test('failed compilation releases the lock; different keys proceed independently', async t => {
    const root = await fixture(t, 2);
    const index = await loadIndex(root, true, noLinks);
    const { promise, resolve } = Promise.withResolvers();
    const get = createRepository(root, true, posts, index.posts, async src => {
        if (src.includes('id: 1')) await promise;
        return post;
    });
    const first = get(1);
    assert.deepEqual(await get(2), post);
    resolve();
    await first;
    await fs.writeFile(join(root, '.cms-cache/posts/1.json'), 'null');
    let fail = true;
    const retry = createRepository(root, true, posts, index.posts, async () => {
        if (fail) throw new Error('invalid syntax');
        return post;
    });
    await assert.rejects(retry(1), /1\.md.*invalid syntax/);
    fail = false;
    assert.deepEqual(await retry(1), post);
});

test('dev does not use disk cache and detects edits to metadata before loading', async t => {
    const root = await fixture(t);
    await fs.rm(join(root, '.cms-cache'), { recursive: true });
    const index = await loadIndex(root, false, noLinks);
    const file = join(root, 'src/data/posts/1.md');
    await fs.writeFile(file, `---\nid: 2\ntitle: Updated\nmodified_at: '2024-01-01'\n---\nbody`);
    const get = createRepository(root, false, posts, index.posts, async () => post);
    await assert.rejects(get(1), /1\.md.*changed/);
    const next = await loadIndex(root, false, noLinks);
    assert.deepEqual(next.posts.keys(), [2]);
    let attempts = 0;
    const retry = createRepository(root, false, posts, next.posts, async () => {
        if (++attempts === 1) throw new Error('transient');
        return post;
    });
    await assert.rejects(retry(2), /transient/);
    assert.deepEqual(await retry(2), post);
    await retry(2);
    assert.equal(attempts, 2);
    assert.deepEqual(await fs.readdir(root), ['src']);
});
