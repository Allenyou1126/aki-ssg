import type { Element, Root, Text } from "hast";
import { fromHtml } from "hast-util-from-html";
import { selectAll } from "hast-util-select";
import { toText } from "hast-util-to-text";
import { render, PeleError } from "pele";
import type { RenderOptions } from "pele";
import { removePosition } from "unist-util-remove-position";

const PELE_OPTIONS = {
	fontFamily: "ChillRoundF",
	fontFamilyMono: "Cascadia Mono",
} satisfies RenderOptions;

function text(value: string): Text {
	return {
		type: "text",
		value,
	};
}

function errorNode(source: string): Element {
	return {
		type: "element",
		tagName: "div",
		properties: {
			className: ["pele-error"],
		},
		children: [
			{
				type: "element",
				tagName: "p",
				properties: {},
				children: [text("图表渲染失败，已回退为源代码。")],
			},
			{
				type: "element",
				tagName: "pre",
				properties: {},
				children: [
					{
						type: "element",
						tagName: "code",
						properties: {
							className: ["language-mermaid"],
							parent: "pre",
						},
						children: [text(source)],
					},
				],
			},
		],
	};
}

function errorMessage(error: unknown): string {
	if (error instanceof PeleError) {
		return `${error.code}: ${error.message}`;
	}
	if (error instanceof Error) {
		return error.message;
	}
	return String(error);
}

export const rehypePele = () => (tree: Root) => {
	selectAll("pele-diagram", tree).forEach((node, index) => {
		const source = toText(node, { whitespace: "pre" });
		const id = String(
			node.properties?.["data-pele-id"] ?? `pele-${index}`,
		);

		try {
			const { svg } = render(source, {
				...PELE_OPTIONS,
				idPrefix: id,
			});
			const fragment = fromHtml(svg, {
				fragment: true,
			});
			removePosition(fragment, { force: true });
			const svgElement = fragment.children.find(
				(child): child is Element =>
					child.type === "element" && child.tagName === "svg",
			);
			if (!svgElement) {
				throw new Error("Pele did not return an <svg> element.");
			}
			node.tagName = svgElement.tagName;
			node.properties = svgElement.properties;
			node.children = svgElement.children;
		} catch (error) {
			console.warn(
				`[rehype-pele] Failed to render ${id}: ${errorMessage(error)}`,
			);
			const fallback = errorNode(source);
			node.tagName = fallback.tagName;
			node.properties = fallback.properties;
			node.children = fallback.children;
		}
	});
};
