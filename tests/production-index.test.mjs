import './loader.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const { loadIndex } = await import('../src/libs/content/storage.ts');
const { getProductionIndex } = await import('../src/libs/content/production-index.ts');
const noLinks = () => [];

async function fixture(t, name = 'A') {
    const root = await fs.mkdtemp(join(tmpdir(), 'aki-prod-index-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const cache = join(root, '.cms-cache');
    const manifest = join(cache, 'manifest.json');
    const writeSources = async title => {
        await fs.writeFile(join(root, 'src/data/posts/test.md'),
            `---\nid: 1\ntitle: ${title}\ncreated_at: '2025-01-01'\n---\n:chat[invalid]`);
        await fs.writeFile(join(root, 'src/data/pages/test.md'),
            `---\nslug: about\ntitle: ${title}\n---\nbody`);
    };
    for (const dir of ['posts', 'pages']) await fs.mkdir(join(root, 'src/data', dir), { recursive: true });
    await writeSources(name);
    return { root, cache, manifest, writeSources };
}

// Observe actual I/O and interleave atomic replacements with specific reads.
function observe(t, method, intercept) {
    const original = fs[method];
    t.mock.method(fs, method, (path, ...args) => intercept(path, () => original(path, ...args)));
    syncBuiltinESMExports();
    t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
}

test('100 concurrent and 100 serial callers share a single restore, including across module instances', async t => {
    const { root, cache } = await fixture(t);
    await loadIndex(root, true, noLinks);
    const { getProductionIndex: other } = await import('../src/libs/content/production-index.ts?second.ts');
    const reads = [];
    observe(t, 'readFile', (path, read) => {
        if (path.startsWith(root)) reads.push(path);
        return read();
    });
    const tasks = Array.from({ length: 100 }, (_, i) => i % 2
        ? getProductionIndex(root, noLinks) : other(`${root}/.`, noLinks));
    const indexes = await Promise.all(tasks);
    assert.ok(indexes.every(index => index === indexes[0]));
    for (let i = 0; i < 100; i++) assert.equal(await getProductionIndex(root, noLinks), indexes[0]);
    assert.deepEqual(reads.sort(), ['friend-links', 'manifest', 'pages', 'posts'].map(n => join(cache, `${n}.json`)));
});

test('independent roots, first publication and manifest deletion keep snapshots separate', async t => {
    const a = await fixture(t);
    const b = await fixture(t, 'B');
    const [one, two] = await Promise.all([a, b].map(({root}) => getProductionIndex(root, noLinks)));
    assert.equal(one.posts.get(1).data.title, 'A');
    assert.equal(two.posts.get(1).data.title, 'B');
    assert.equal(one.posts.buildId, JSON.parse(await fs.readFile(a.manifest)).buildId);
    await a.writeSources('C');
    await fs.unlink(a.manifest);
    const fresh = await Promise.all(Array.from({ length: 100 }, () => getProductionIndex(a.root, noLinks)));
    assert.ok(fresh.every(index => index === fresh[0]));
    assert.notEqual(fresh[0].posts.buildId, one.posts.buildId);
    assert.equal(fresh[0].pages.get('about').data.title, 'C');
    assert.equal(one.pages.get('about').data.title, 'A');
    assert.equal(await getProductionIndex(b.root, noLinks), two);
});

async function replaceSnapshot(from, to) {
    for (const file of ['posts.json', 'pages.json', 'friend-links.json', 'manifest.json']) {
        const tmp = join(to.cache, `${file}.tmp`);
        await fs.copyFile(join(from.cache, file), tmp);
        await fs.rename(tmp, join(to.cache, file));
    }
}

test('same-size atomic replacement invalidates a hot snapshot without mutating it', async t => {
    const a = await fixture(t);
    const b = await fixture(t, 'B');
    const old = await getProductionIndex(a.root, noLinks);
    const next = await loadIndex(b.root, true, noLinks);
    assert.equal((await fs.stat(a.manifest)).size, (await fs.stat(b.manifest)).size);
    await replaceSnapshot(b, a);
    const fresh = await getProductionIndex(a.root, noLinks);
    assert.equal(fresh.posts.buildId, next.posts.buildId);
    assert.equal(fresh.posts.get(1).data.title, 'B');
    assert.equal(old.posts.get(1).data.title, 'A');
});

test('a caller after replacement does not share an earlier stalled hot stat', async t => {
    const a = await fixture(t);
    const b = await fixture(t, 'B');
    await getProductionIndex(a.root, noLinks);
    const expected = await loadIndex(b.root, true, noLinks);
    const sampled = Promise.withResolvers();
    const release = Promise.withResolvers();
    let stalled = false;
    observe(t, 'stat', async (path, read) => {
        const result = await read();
        if (path === a.manifest && !stalled) {
            stalled = true;
            sampled.resolve();
            await release.promise;
        }
        return result;
    });
    const previous = getProductionIndex(a.root, noLinks);
    await sampled.promise;
    await replaceSnapshot(b, a);
    const current = getProductionIndex(a.root, noLinks);
    release.resolve();
    await previous;
    const fresh = await current;
    assert.equal(fresh.posts.buildId, expected.posts.buildId);
    assert.equal(fresh.posts.get(1).data.title, 'B');
    assert.equal(await getProductionIndex(a.root, noLinks), fresh);
});

test('a manifest replaced just after first publication cannot label the old index as current', async t => {
    const a = await fixture(t);
    const b = await fixture(t, 'B');
    const expected = await loadIndex(b.root, true, noLinks);
    let replaced = false;
    observe(t, 'stat', async (path, read) => {
        // The first stat misses. Replace the first successfully published manifest
        // before the cache sees its identity, forcing a build ID check.
        const result = await read();
        if (path !== a.manifest || replaced) return result;
        replaced = true;
        await replaceSnapshot(b, a);
        return read();
    });
    const fresh = await getProductionIndex(a.root, noLinks);
    assert.equal(fresh.posts.buildId, expected.posts.buildId);
    assert.equal(fresh.pages.get('about').data.title, 'B');
    assert.equal(await getProductionIndex(a.root, noLinks), fresh);
});

test('deletion during first publication verification retries the missing manifest', async t => {
    const a = await fixture(t);
    let removed = false;
    observe(t, 'readFile', async (path, read) => {
        if (path === a.manifest && !removed) {
            const exists = await fs.stat(path).then(() => true, () => false);
            if (exists) {
                removed = true;
                await fs.unlink(path);
            }
        }
        return read();
    });
    const fresh = await getProductionIndex(a.root, noLinks);
    assert.ok(removed);
    assert.equal(fresh.posts.buildId, JSON.parse(await fs.readFile(a.manifest)).buildId);
});

test('replacement halfway through restore retries once and coalesces waiters', async t => {
    const a = await fixture(t);
    const b = await fixture(t, 'B');
    await loadIndex(a.root, true, noLinks);
    const expected = await loadIndex(b.root, true, noLinks);
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    let reads = 0;
    observe(t, 'readFile', async (path, read) => {
        const data = await read();
        if (path === join(a.cache, 'posts.json') && ++reads === 1) {
            started.resolve();
            await gate.promise;
        }
        return data;
    });
    const original = getProductionIndex(a.root, noLinks);
    await started.promise;
    await replaceSnapshot(b, a);
    const waiter = getProductionIndex(a.root, noLinks);
    gate.resolve();
    const latest = await waiter;
    assert.equal(await original, latest);
    assert.equal(latest.posts.buildId, expected.posts.buildId);
    assert.equal(latest.pages.buildId, expected.pages.buildId);
    assert.equal(latest.posts.get(1).data.title, 'B');
    assert.equal(latest.pages.get('about').data.title, 'B');
    assert.equal(reads, 2);
});

test('unstable manifest fails after one retry, and a later caller can recover', async t => {
    const a = await fixture(t);
    await loadIndex(a.root, true, noLinks);
    let reads = 0;
    observe(t, 'readFile', async (path, read) => {
        const data = await read();
        if (path === a.manifest && ++reads <= 2) {
            await fs.writeFile(`${path}.tmp`, data);
            await fs.rename(`${path}.tmp`, path);
        }
        return data;
    });
    await assert.rejects(getProductionIndex(a.root, noLinks), /manifest\.json/);
    assert.equal(reads, 2);
    assert.equal((await getProductionIndex(a.root, noLinks)).posts.get(1).data.title, 'A');
});

test('a failed initial scan or incompatible manifest is not memoized', async t => {
    const { root, manifest } = await fixture(t);
    await assert.rejects(getProductionIndex(root, () => { throw new Error('no links'); }), /no links/);
    const first = await getProductionIndex(root, noLinks);
    await fs.writeFile(manifest, '{"version":-1}');
    await assert.rejects(getProductionIndex(root, noLinks), /Incompatible/);
    await fs.unlink(manifest);
    assert.notEqual((await getProductionIndex(root, noLinks)).posts.buildId, first.posts.buildId);
});

test('production CMS warm queries never reread the index or expose shared mutable records', async t => {
    const { root, manifest } = await fixture(t);
    const cwd = process.cwd();
    const env = process.env.NODE_ENV;
    process.chdir(root);
    process.env.NODE_ENV = 'production';
    t.after(() => {
        process.chdir(cwd);
        if (env === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = env;
    });
    const { initCMS } = await import('../src/libs/content-management.ts');
    const first = await initCMS();
    const expected = structuredClone({
        posts: first.getPosts(), pages: first.getPages(), links: first.getFriendLinks(),
    });
    const reads = [];
    const checks = [];
    observe(t, 'readFile', (path, read) => {
        if (path.startsWith(root)) reads.push(path);
        return read();
    });
    observe(t, 'stat', (path, read) => {
        if (path === manifest) checks.push(path);
        return read();
    });
    const second = await initCMS();
    assert.deepEqual(reads, []);
    assert.equal(checks.length, 1);
    first.getPost(1).title = 'mutated';
    first.getPost(1).created_at.setFullYear(2000);
    first.getPosts()[0].description = 'mutated';
    first.getPostsByPage(1)[0].modified_at.setFullYear(1990);
    first.getPostsByPage(1)[0].id = 7;
    first.getPage('about').slug = 'mutated';
    first.getPages()[0].title = 'mutated';
    first.getFriendLinks()[0].title = 'mutated';
    first.getFriendLinks().pop();
    first.getPosts().pop();
    first.getPages().pop();
    for (const cms of [first, second, await initCMS()]) {
        assert.deepEqual(cms.getPost(1), expected.posts[0]);
        assert.deepEqual(cms.getPosts(), expected.posts);
        assert.deepEqual(cms.getPostsByPage(1), expected.posts);
        assert.deepEqual(cms.getPage('about'), expected.pages[0]);
        assert.deepEqual(cms.getPages(), expected.pages);
        assert.deepEqual(cms.getFriendLinks(), expected.links);
        assert.equal(cms.getPost(7), undefined);
        assert.equal(cms.getPage('mutated'), undefined);
    }
    assert.deepEqual(reads, []);
});
