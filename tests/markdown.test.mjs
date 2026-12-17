import './loader.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { toHtml } from 'hast-util-to-html';
import { selectAll } from 'hast-util-select';

const { createCompiler } = await import('../src/libs/markdown-compiler.ts');
const { compilePost, compilePage } = createCompiler('math-style');

test('post keeps only the TOC, page HAST and final RSS; duplicate anchors survive JSON', async () => {
    const source = '---\ntitle: not body\n---\n## 中文\n\n### Sub\n\n## 中文\n\n$x$\n\n```ts\nconst i = 1;\n```\n';
    const post = JSON.parse(JSON.stringify(await compilePost(source)));
    assert.deepEqual(Object.keys(post).sort(), ['hastTree', 'rssHtml', 'toc']);
    const headings = selectAll('h2,h3', post.hastTree).map(n => n.properties.id);
    assert.deepEqual(headings, ['user-content-中文', 'user-content-sub', 'user-content-中文-1']);
    assert.deepEqual(post.toc.children.map(item => item.children[0].children[0].url), ['#中文', '#中文-1']);
    assert.deepEqual(selectAll('mjx-container > svg', post.hastTree)[0].properties.className, ['math-style']);
    assert.match(toHtml(post.hastTree), /shiki-span/);
    assert.match(post.rssHtml, /\[MathJax Expression\]/);
    assert.doesNotMatch(post.rssHtml, /not body|shiki-span|<svg/);
    assert.equal((await compilePost('no headings')).toc, null);
});

test('page compiles diagrams and extensions without storing article data', async () => {
    const page = await compilePage('## Diagram\n\n```mermaid\ngraph TD\n A --> B\n```\n\n::friend_links');
    assert.deepEqual(Object.keys(page), ['hastTree']);
    assert.equal(selectAll('svg', page.hastTree).length, 1);
    assert.equal(selectAll('friend-links', page.hastTree).length, 1);
});
