import './loader.mjs';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

const { loadIndex } = await import('../src/libs/content/storage.ts');
const { createRepository } = await import('../src/libs/content/repository.ts');
const { posts } = await import('../src/libs/content/collections.ts');
const root = process.argv[2];
const index = await loadIndex(root, true, () => []);
const get = createRepository(root, true, posts, index.posts, async source => {
    await appendFile(join(root, 'compiled'), '1');
    await setTimeout(100);
    return { hastTree: { type: 'root', children: [] }, toc: null, rssHtml: source.slice(-5) };
});
console.log((await get(1)).rssHtml);
