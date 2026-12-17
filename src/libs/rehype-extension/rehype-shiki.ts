import rehypeShiki from "@shikijs/rehype";
import type { Root } from "hast";
import {
	bundledLanguages,
	isSpecialLang,
	type BundledLanguage,
	type LanguageInput,
} from "shiki";
import { unified, type Plugin } from "unified";
import { visit } from "unist-util-visit";

export const rehypeShikiOnDemand: Plugin<[], Root> = () => async (tree, file) => {
	// Aliases such as ts and typescript share the same grammar loader.
	const grammars = new Set<LanguageInput>();
	let hasSpecialLang = false;
	visit(tree, "element", (node) => {
		if (node.tagName !== "pre") return;
		const code = node.children[0];
		if (code?.type !== "element" || code.tagName !== "code") return;
		const classes = code.properties.className;
		if (!Array.isArray(classes)) return;
		const label = classes.find(
			(c) => typeof c === "string" && c.startsWith("language-"),
		);
		if (typeof label !== "string") return;
		const lang = label.slice("language-".length);
		if (Object.hasOwn(bundledLanguages, lang)) {
			grammars.add(bundledLanguages[lang as BundledLanguage]);
		} else if (isSpecialLang(lang)) {
			// Shiki handles text and ANSI without a grammar.
			hasSpecialLang = true;
		}
	});
	if (!grammars.size && !hasSpecialLang) return;

	// The plugin shares Shiki's singleton highlighter, not the per-document options.
	return unified()
		.use(rehypeShiki, { theme: "night-owl", langs: [...grammars] })
		.run(tree, file);
};
