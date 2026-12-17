import { unified } from "unified";
import type { CompiledPage, CompiledPost } from "./content/types";
import { toc } from "mdast-util-toc";
import { toHtml } from "hast-util-to-html";

import { removePosition } from "unist-util-remove-position";
import { remove } from "unist-util-remove";

import rehypeMathjax from "rehype-mathjax";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { rehypeShikiOnDemand } from "@/libs/rehype-extension/rehype-shiki";
import rehypeSlug from "rehype-slug";
import remarkDirective from "remark-directive";
import remarkDirectiveRehype from "remark-directive-rehype";
import remarkGfm from "remark-gfm";
import remarkGithubAlerts from "remark-github-alerts";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import remarkFrontmatter from "remark-frontmatter";

import { remarkBilibili } from "@/libs/markdown-extension/remark-bilibili";
import { remarkFriendLinks } from "@/libs/markdown-extension/remark-friend-links";
import { remarkChat } from "@/libs/markdown-extension/remark-chat";
import { remarkMeme } from "@/libs/markdown-extension/remark-meme";
import {
	rehypeMathjaxStyle,
	rehypeMathjaxRss,
} from "@/libs/rehype-extension/rehype-mathjax";
import { rehypeTypographyFirstLastChild } from "@/libs/rehype-extension/rehype-typography-first-last-child";
import { rehypeRemoveBreakline } from "@/libs/rehype-extension/rehype-remove-breakline";
import { rehypeListStyle } from "@/libs/rehype-extension/rehype-list-style";
import { rehypeTableStyle } from "@/libs/rehype-extension/rehype-table-style";
import { rehypeCodeStyle } from "@/libs/rehype-extension/rehype-code-style";
import { rehypeHeaderStyle } from "@/libs/rehype-extension/rehype-header-style";
import { rehypeBlockquoteStyle } from "@/libs/rehype-extension/rehype-blockquote-style";
import { rehypeMermaidSource } from "@/libs/rehype-extension/rehype-mermaid";
import { rehypePele } from "@/libs/rehype-extension/rehype-pele";

const markdownPipeline = unified()
	.use(remarkParse)
	.use(remarkFrontmatter, ["yaml"])
	.use(remarkGithubAlerts)
	.use(remarkGfm, { singleTilde: false })
	.use(remarkMath)
	.use(remarkDirective)
	.use(remarkDirectiveRehype)
	.use(remarkBilibili)
	.use(remarkMeme)
	.use(remarkChat)
	.use(remarkFriendLinks);

const remarkRehypePipeline = unified().use(remarkRehype);

const htmlBase = unified()
	.use(rehypeSlug, {})
	.use(rehypeMermaidSource)
	.use(rehypeShikiOnDemand)
	.use(rehypeCodeStyle)
	.use(rehypeTypographyFirstLastChild)
	.use(rehypeRemoveBreakline)
	.use(rehypeTableStyle)
	.use(rehypeListStyle)
	.use(rehypeHeaderStyle)
	.use(rehypeBlockquoteStyle)
	.use(rehypeSanitize, {
		tagNames: [
			"bilibili",
			"friend-links",
			"chat",
			"chat-item",
			"chat-sender",
			"meme",
			"pele-diagram",
			"mjx-container",
			"svg",
			"path",
			"g",
			"defs",
			"shiki-span",
			...(defaultSchema.tagNames ?? []),
		],
		attributes: {
			// HTML Components
			"*": ["noTop", "noBottom", "id"],
			a: ["href"],
			img: ["src", "width", "height", "alt", "inline"],
			code: [["className", /^language-/], "parent"],
			kbd: ["parent"],
			p: ["parent", "first", "last"],
			strong: ["parent"],
			th: ["first", "last"],
			tr: ["last"],
			td: ["first", "last", "parent"],
			ol: ["type", "parent"],
			ul: ["parent"],
			"shiki-span": ["style"],
			// Custom elements
			chat: [],
			"chat-item": ["sender_name", "sender_avatar", "align_right"],
			"chat-sender": ["sender_name", "sender_avatar", "align_right"],
			"pele-diagram": ["data-pele-id"],
			bilibili: ["bvid", "cid"],
			meme: ["group", "mid"],
		},
	})
	.use(rehypeMathjax, {});

const rssPipeline = unified()
	.use(rehypeSlug, {})
	.use(rehypeMathjaxRss)
	.use(rehypeSanitize, {
		attributes: {
			"*": ["id"],
			a: ["href"],
			img: ["src", "width", "height", "alt"],
			code: [["className", /^language-/]],
		},
	});

async function parse(src: string) {
	const mdastTree = await markdownPipeline.run(markdownPipeline.parse(src));
	remove(mdastTree, { type: "yaml" });
	const raw = await remarkRehypePipeline.run(mdastTree);
	removePosition(raw, { force: true });
	return { mdastTree, raw };
}

// StyleX runs in Next, not in the portable Markdown compiler.
export function createCompiler(mathClassName?: string) {
	const htmlPipeline = htmlBase()
		.use(rehypeMathjaxStyle, { className: mathClassName })
		.use(rehypePele);

	return {
		async compilePost(src: string): Promise<CompiledPost> {
			const { mdastTree, raw } = await parse(src);
			const headings = toc(mdastTree, { tight: true, ordered: true }).map;
			// Both branches mutate their input. Never apply page styles to RSS.
			const rss = JSON.parse(JSON.stringify(raw));
			const hastTree = await htmlPipeline.run(raw);
			const rssHtml = toHtml(await rssPipeline.run(rss));
			return { hastTree, toc: headings ?? null, rssHtml };
		},
		async compilePage(src: string): Promise<CompiledPage> {
			const { raw } = await parse(src);
			return { hastTree: await htmlPipeline.run(raw) };
		},
	};
}
