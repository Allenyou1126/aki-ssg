import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const script = resolve('src/utils/prebuild.mjs');
const run = (cwd, ...args) => promisify(execFile)(process.execPath, [script, ...args], { cwd });

async function project(t) {
    const root = await fs.mkdtemp(join(tmpdir(), 'aki-prebuild-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const path = name => join(root, name);
    async function put(name, text = name) {
        await fs.mkdir(dirname(path(name)), { recursive: true });
        await fs.writeFile(path(name), text);
    }
    for (const name of ['src/libs/markdown-compiler.ts', 'src/libs/content/compiler.ts', 'src/libs/content/collections.ts',
        'src/libs/markdown-extension/remark-chat.ts', 'src/libs/rehype-extension/rehype-pele.ts',
        'patches/rehype-mathjax.patch', 'pnpm-lock.yaml', 'next.config.ts', 'pnpm-workspace.yaml']) {
        await put(name);
    }
    async function fingerprint() {
        await run(root);
        return (await fs.readFile(path('.cms-cache/compiler.sha256'), 'utf8')).trim();
    }
    return { root, path, put, fingerprint };
}

test('prebuild invalidates the index but keeps committed artifacts and removes stale CMS work', async t => {
    const { root, path, put } = await project(t);
    const keep = ['posts/1.json', '.integrity/posts/1.json', 'pages/about.json', '.integrity/pages/about.json'];
    const discard = ['manifest.json', `.integrity/${'b'.repeat(64)}`, 'pages/about.json.12345678-1234-1234-1234-123456789abc.tmp'];
    for (const file of [...keep, ...discard]) await put(`.cms-cache/${file}`, '');
    for (const dir of ['manifest.json.lock','posts/1.json.lock']) await fs.mkdir(path(`.cms-cache/${dir}`));
    await run(root);
    for (const file of keep) assert.equal(await fs.readFile(path(`.cms-cache/${file}`), 'utf8'), '');
    for (const file of [...discard, 'manifest.json.lock', 'posts/1.json.lock']) {
        await assert.rejects(fs.stat(path(`.cms-cache/${file}`)), { code: 'ENOENT' });
    }
    await run(root, '--clean');
    await assert.rejects(fs.stat(path('.cms-cache')), { code: 'ENOENT' });
});

test('compiler fingerprint ignores checkout paths, mtimes and presentation but tracks plugins and dependencies', async t => {
    const a = await project(t);
    const b = await project(t);
    const first = await a.fingerprint();
    assert.match(first, /^[a-f0-9]{64}$/);
    assert.equal(first, await b.fingerprint());
    await fs.utimes(a.path('src/libs/markdown-compiler.ts'), 10, 10);
    await a.put('src/libs/markdown-extension/extended-markdown-components.ts');
    await a.put('src/app/layout.tsx');
    await a.put('src/data/site-config.ts');
    assert.equal(first, await a.fingerprint());
    for (const file of ['src/libs/markdown-compiler.ts', 'src/libs/content/compiler.ts', 'src/libs/content/collections.ts',
        'src/libs/markdown-extension/remark-chat.ts', 'src/libs/rehype-extension/rehype-pele.ts',
        'patches/rehype-mathjax.patch', 'pnpm-lock.yaml', 'next.config.ts']) {
        await a.put(file, 'changed');
        assert.notEqual(await a.fingerprint(), first, file);
        await a.put(file);
    }
    await a.put('src/libs/markdown-extension/remark-new.ts');
    assert.notEqual(await a.fingerprint(), first);
    await fs.unlink(a.path('src/libs/markdown-extension/remark-new.ts'));
    assert.equal(await a.fingerprint(), first);
});

test('prebuild refuses linked cache directories, including a nested integrity directory', async t => {
    const { root, path, put } = await project(t);
    await put('outside/manifest.json', 'untouched');
    await fs.symlink(path('outside'), path('.cms-cache'), 'dir');
    await assert.rejects(run(root), /not a directory|symlink/i);
    await fs.unlink(path('.cms-cache'));
    await fs.mkdir(path('.cms-cache/.integrity'), { recursive: true });
    await fs.symlink(path('outside'), path('.cms-cache/.integrity/pages'), 'dir');
    await assert.rejects(run(root), /not a directory|symlink/i);
    assert.equal(await fs.readFile(path('outside/manifest.json'), 'utf8'), 'untouched');
});
