import './loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { syncDevIndex, createDevState } = await import('../src/libs/content/dev-store.ts');
const { createRepository } = await import('../src/libs/content/repository.ts');
const { posts } = await import('../src/libs/content/collections.ts');
const { digest } = await import('../src/libs/content/loader.ts');
const data = (id) => `id: ${id}\ntitle: title${id}\ncreated_at: '2025-01-01'`;
const header = (id, body = 'a') => ({
    frontmatter: data(id),
    digest: digest(`---\n${data(id)}\n---\n${body}`),
});
const source = (id, body = 'a') => `---\n${data(id)}\n---\n${body}`;
const path = (i) => `/src/data/posts/${i}.md`;
const sync = (state, entries, compiler = 'v1', schema = 's1') =>
    syncDevIndex(state, entries, {}, compiler, schema);
const result = (rssHtml) => ({ hastTree: { type: 'root', children: [] }, toc: null, rssHtml });

test('100 posts: unchanged records skip parsing; body edit reuses metadata; bad batches never publish', () => {
    const state = createDevState();
    const entries = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [path(i), header(i)]));
    const initial = sync(state, entries);
    assert.deepEqual(
        initial.posts.keys(),
        Array.from({ length: 100 }, (_, i) => 99 - i),
    );
    assert.equal(sync(state, structuredClone(entries)).posts, initial.posts);
    const edited = sync(state, { ...entries, [path(1)]: header(1, 'b') });
    assert.equal(edited.posts.get(1).data, initial.posts.get(1).data);
    assert.notEqual(edited.posts.get(1).source.digest, initial.posts.get(1).source.digest);
    assert.equal(edited.posts.get(2), initial.posts.get(2));
    assert.throws(() => sync(state, { ...entries, [path(1)]: header(2) }), /Conflicting/);
    assert.throws(
        () => sync(state, { ...entries, [path(1)]: { frontmatter: 'id: bad', digest: 'bad' } }),
        /1\.md/,
    );
    const next = sync(state, { [path(1)]: header(2), [path(2)]: header(1) });
    assert.deepEqual(next.posts.keys(), [2, 1]);
    assert.equal(next.posts.get(1).source.file, '2.md');
    assert.equal(initial.posts.get(1).source.file, '1.md');
    assert.equal(next.posts.get(2).source.file, '1.md');
    const updated = sync(state, { [path(2)]: header(1) }, 'v1', 's2');
    assert.notEqual(updated.posts.get(1).data, next.posts.get(1).data);
});

async function fixture(t, capacity = 32, bytes = 32 * 1024 * 1024) {
    const root = await mkdtemp(join(tmpdir(), 'aki-dev-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'src/data/posts'), { recursive: true });
    const put = (id, body) => writeFile(join(root, path(id)), source(id, body));
    const entries = {};
    for (const i of [1, 2, 3]) {
        entries[path(i)] = header(i);
        await put(i, 'a');
    }
    const state = createDevState(capacity, bytes);
    const calls = [];
    function request(version = 'v1', compile = async (text) => result(text)) {
        const index = sync(state, { ...entries }, version);
        return createRepository(
            root,
            false,
            posts,
            index.posts,
            async (text) => {
                calls.push(text.split('\n')[1]);
                return compile(text);
            },
            index.cache,
        );
    }
    return { request, put, calls, entries };
}

test('requests share hot data, coalesce builds, skip RSS insertions and invalidate on compiler changes', async (t) => {
    const { request, calls } = await fixture(t, 2);
    await Promise.all([request()(1), request()(1)]);
    await request()(2);
    await request()(1);
    await request()(3, false);
    await request()(2);
    assert.deepEqual(calls, ['id: 1', 'id: 2', 'id: 3']);
    await request()(3);
    await request()(2);
    await request()(1);
    assert.deepEqual(calls.slice(3), ['id: 3', 'id: 1']);
    await request('v2')(1);
    assert.equal(calls.length, 6);
});

test('oversized entries and failed requests are never retained', async (t) => {
    const { request, calls } = await fixture(t, 2, 10);
    await assert.rejects(
        request('v1', async () => {
            throw Error('invalid');
        })(1),
        /invalid/,
    );
    await request()(1);
    await request()(1);
    assert.equal(calls.length, 3);
});

test('an edit during compilation cannot repopulate an evicted revision or overwrite a newer one', async (t) => {
    const { request, put, calls, entries } = await fixture(t, 1);
    const started = Promise.withResolvers(),
        release = Promise.withResolvers();
    const old = request('v1', async () => {
        started.resolve();
        await release.promise;
        return result('old');
    })(1);
    await started.promise;
    await put(1, 'b');
    entries[path(1)] = header(1, 'b');
    const current = await request()(1);
    release.resolve();
    await old;
    assert.equal((await request()(1)).rssHtml, source(1, 'b'));
    assert.equal(current.rssHtml, source(1, 'b'));
    assert.equal(calls.length, 2);
    await put(2, 'z');
    await assert.rejects(request()(2), /changed/);
});
